package service

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"runtime"
	"strings"
	"sync"
	"time"

	"github.com/askable/askable/app/entitlement"
	"github.com/askable/askable/app/eventbus"
	"github.com/askable/askable/engine/model"
	"github.com/askable/askable/engine/proxy"
	"github.com/askable/askable/engine/rules"
)

// BillingPlan describes an in-app purchasable subscription plan from billing-service.
type BillingPlan struct {
	ID           string `json:"id"`
	ProductID    string `json:"productId"`
	Tier         string `json:"tier"`
	Name         string `json:"name"`
	BillingCycle string `json:"billingCycle"`
	PriceCents   int64  `json:"priceCents"`
	Currency     string `json:"currency"`
	DurationDays int    `json:"durationDays"`
	MaxDevices   int    `json:"maxDevices"`
	Active       bool   `json:"active"`
}

// BillingOrder describes a pending or completed in-app subscription order.
type BillingOrder struct {
	ID          string `json:"id"`
	Subject     string `json:"subject"`
	ProductID   string `json:"productId"`
	PlanID      string `json:"planId"`
	AmountCents int64  `json:"amountCents"`
	Currency    string `json:"currency"`
	Provider    string `json:"provider"`
	Status      string `json:"status"`
	ExpiresAt   string `json:"expiresAt"`
	PaidAt      string `json:"paidAt,omitempty"`
	CreatedAt   string `json:"createdAt"`
}

// BillingDeviceSeat describes a device bound to the user's Askable subscription.
type BillingDeviceSeat struct {
	Subject    string `json:"subject"`
	ProductID  string `json:"productId"`
	DeviceID   string `json:"deviceId"`
	DeviceName string `json:"deviceName,omitempty"`
	Platform   string `json:"platform,omitempty"`
	LastSeenAt string `json:"lastSeenAt"`
	CreatedAt  string `json:"createdAt"`
	Current    bool   `json:"current"`
}

// BillingTrialStatus is the billing-service view of trial eligibility.
type BillingTrialStatus struct {
	Eligible      bool   `json:"eligible"`
	Active        bool   `json:"active"`
	Reason        string `json:"reason,omitempty"`
	ReasonText    string `json:"reasonText,omitempty"`
	Plan          string `json:"plan,omitempty"`
	Source        string `json:"source,omitempty"`
	DeviceID      string `json:"deviceId,omitempty"`
	RemainingDays int    `json:"remainingDays"`
}

// EntitlementService exposes read-only subscription plan, feature flags, and quota usage to the UI.
type EntitlementService struct {
	mgr      *entitlement.Manager
	bus      *eventbus.Bus
	rewrite  *rules.RewriteEngine
	proxySrv *proxy.Server
	ws       *WorkspaceService
	auth     *AuthService
	client   *http.Client

	trialMu sync.Mutex
	trial   BillingTrialStatus
	trialAt time.Time
}

// NewEntitlementService constructs an EntitlementService.
func NewEntitlementService(
	mgr *entitlement.Manager,
	bus *eventbus.Bus,
	rewrite *rules.RewriteEngine,
	proxySrv *proxy.Server,
	ws *WorkspaceService,
	auth *AuthService,
) *EntitlementService {
	return &EntitlementService{
		mgr:      mgr,
		bus:      bus,
		rewrite:  rewrite,
		proxySrv: proxySrv,
		ws:       ws,
		auth:     auth,
		client:   &http.Client{Timeout: 12 * time.Second},
	}
}

// GetSnapshot returns the active subscription snapshot and current resource usage counts.
func (s *EntitlementService) GetSnapshot() entitlement.Snapshot {
	if s == nil || s.mgr == nil {
		return entitlement.NewManager("").Snapshot(nil)
	}
	snap := s.mgr.Snapshot(s.collectUsage())
	loggedIn := s.auth != nil && strings.TrimSpace(s.auth.AccessToken()) != ""
	if !loggedIn {
		s.trialMu.Lock()
		s.trial = BillingTrialStatus{}
		s.trialAt = time.Time{}
		s.trialMu.Unlock()
		return snap
	}
	s.trialMu.Lock()
	trial := s.trial
	fresh := !s.trialAt.IsZero() && time.Since(s.trialAt) < 20*time.Second
	s.trialMu.Unlock()
	if !fresh {
		if next, err := s.GetTrialStatus(); err == nil {
			trial = next
		} else if trial.ReasonText == "" {
			trial.ReasonText = "暂时无法确认试用资格"
		}
	}
	snap.TrialEligible = trial.Eligible
	snap.TrialReason = trial.ReasonText
	return snap
}

// EmitUpdated broadcasts the latest entitlement snapshot to frontend listeners.
func (s *EntitlementService) EmitUpdated() {
	if s == nil || s.bus == nil {
		return
	}
	s.bus.Emit("entitlement:updated", s.GetSnapshot())
}

func (s *EntitlementService) collectUsage() map[string]int {
	usage := map[string]int{}
	if s.rewrite != nil {
		cfg := s.rewrite.GetConfig()
		active := 0
		for _, r := range cfg.Rules {
			if r.IsEnabled {
				active++
			}
		}
		usage[entitlement.QuotaRewriteActiveRules] = active
	}
	if s.proxySrv != nil && s.proxySrv.Interception() != nil {
		ic := s.proxySrv.Interception().GetConfig()
		usage[entitlement.QuotaGatewayActiveRules] = countEnabledGateway(ic.GatewayRules)
		usage[entitlement.QuotaMirrorActiveRules] = countEnabledMirror(ic.MirrorRules)
		usage[entitlement.QuotaBreakpointActiveRules] = countEnabledBreakpoint(ic.BreakpointRules)
		usage[entitlement.QuotaScriptActiveRules] = countEnabledScripts(ic.ScriptRules)
		customSSL := 0
		for _, p := range ic.SSLProxyProfiles {
			if !p.Locked && p.ID != "ssl_bypass_apple" {
				customSSL++
			}
		}
		usage[entitlement.QuotaSSLCustomProfiles] = customSSL
	}
	if s.ws != nil {
		if items, err := s.ws.ListCollections(); err == nil {
			usage[entitlement.QuotaCollectionItems] = len(items)
		}
		if folders, err := s.ws.ListCollectionFolders(); err == nil {
			usage[entitlement.QuotaCollectionFolders] = len(folders)
		}
		if envs, err := s.ws.ListEnvironments(); err == nil {
			usage[entitlement.QuotaEnvCount] = len(envs)
		}
		if specs, err := s.ws.ListSpecs(); err == nil {
			usage[entitlement.QuotaGrpcProtoFiles] = len(specs)
		}
	}
	return usage
}

func countEnabledGateway(rules []model.GatewayRule) int {
	n := 0
	for _, r := range rules {
		if r.Enabled {
			n++
		}
	}
	return n
}

func countEnabledMirror(rules []model.MirrorRule) int {
	n := 0
	for _, r := range rules {
		if r.Enabled {
			n++
		}
	}
	return n
}

func countEnabledBreakpoint(rules []model.BreakpointRule) int {
	n := 0
	for _, r := range rules {
		if r.Enabled {
			n++
		}
	}
	return n
}

func countEnabledScripts(rules []model.ScriptRule) int {
	n := 0
	for _, r := range rules {
		if r.Enabled {
			n++
		}
	}
	return n
}

func (s *EntitlementService) billingBaseAndToken(requireAuth bool) (string, string, error) {
	if s.auth == nil {
		return "", "", errors.New("auth service unavailable")
	}
	base := strings.TrimRight(s.auth.BillingOrigin(), "/")
	if base == "" {
		return "", "", errors.New("billing origin not configured")
	}
	tok := strings.TrimSpace(s.auth.AccessToken())
	if requireAuth && tok == "" {
		return "", "", errors.New("请先登录拾光账号")
	}
	return base, tok, nil
}

// GetTrialStatus fetches whether the signed-in account can start a Pro trial on this device.
func (s *EntitlementService) GetTrialStatus() (BillingTrialStatus, error) {
	base, tok, err := s.billingBaseAndToken(true)
	if err != nil {
		return BillingTrialStatus{}, err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	endpoint := base + "/v1/trials?productId=askable&deviceId=" + url.QueryEscape(entitlement.DeviceID())
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return BillingTrialStatus{}, err
	}
	req.Header.Set("Authorization", "Bearer "+tok)
	resp, err := s.client.Do(req)
	if err != nil {
		return BillingTrialStatus{}, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return BillingTrialStatus{}, fmt.Errorf("trial status HTTP %d", resp.StatusCode)
	}
	var out BillingTrialStatus
	if err := json.NewDecoder(io.LimitReader(resp.Body, 64<<10)).Decode(&out); err != nil {
		return BillingTrialStatus{}, err
	}
	s.trialMu.Lock()
	s.trial = out
	s.trialAt = time.Now()
	s.trialMu.Unlock()
	return out, nil
}

// StartTrial claims the one-time 30-day Pro trial and refreshes the desktop license.
func (s *EntitlementService) StartTrial() (entitlement.Snapshot, error) {
	base, tok, err := s.billingBaseAndToken(true)
	if err != nil {
		return entitlement.Snapshot{}, err
	}
	hostName, _ := os.Hostname()
	body, _ := json.Marshal(map[string]string{
		"productId":  "askable",
		"deviceId":   entitlement.DeviceID(),
		"deviceName": hostName,
		"platform":   runtime.GOOS,
	})
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, base+"/v1/trials", bytes.NewReader(body))
	if err != nil {
		return entitlement.Snapshot{}, err
	}
	req.Header.Set("Authorization", "Bearer "+tok)
	req.Header.Set("Content-Type", "application/json")
	resp, err := s.client.Do(req)
	if err != nil {
		return entitlement.Snapshot{}, err
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 64<<10))
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		var fail struct {
			ReasonText string `json:"reasonText"`
			Error      string `json:"error"`
		}
		_ = json.Unmarshal(raw, &fail)
		if fail.ReasonText != "" {
			return entitlement.Snapshot{}, errors.New(fail.ReasonText)
		}
		if fail.Error != "" {
			return entitlement.Snapshot{}, errors.New(fail.Error)
		}
		return entitlement.Snapshot{}, fmt.Errorf("start trial HTTP %d", resp.StatusCode)
	}
	var status BillingTrialStatus
	if err := json.Unmarshal(raw, &status); err != nil {
		return entitlement.Snapshot{}, err
	}
	s.trialMu.Lock()
	s.trial = status
	s.trialAt = time.Now()
	s.trialMu.Unlock()
	if s.auth != nil {
		// Trial is already activated server-side; refresh best-effort without reporting a false failure.
		_, _ = s.auth.RefreshUserInfo()
	}
	s.EmitUpdated()
	return s.GetSnapshot(), nil
}

// ListPlans fetches purchasable Askable plans from billing-service.
func (s *EntitlementService) ListPlans() ([]BillingPlan, error) {
	base, _, err := s.billingBaseAndToken(false)
	if err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, base+"/v1/plans?productId=askable", nil)
	if err != nil {
		return nil, err
	}
	resp, err := s.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("plans HTTP %d", resp.StatusCode)
	}
	var out struct {
		Plans []BillingPlan `json:"plans"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 512<<10)).Decode(&out); err != nil {
		return nil, err
	}
	return out.Plans, nil
}

// CreateOrder creates an in-app subscription order on billing-service.
func (s *EntitlementService) CreateOrder(planID, provider string) (BillingOrder, error) {
	base, tok, err := s.billingBaseAndToken(true)
	if err != nil {
		return BillingOrder{}, err
	}
	body, _ := json.Marshal(map[string]string{
		"planId":   strings.TrimSpace(planID),
		"provider": strings.TrimSpace(provider),
	})
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, base+"/v1/orders", bytes.NewReader(body))
	if err != nil {
		return BillingOrder{}, err
	}
	req.Header.Set("Authorization", "Bearer "+tok)
	req.Header.Set("Content-Type", "application/json")
	resp, err := s.client.Do(req)
	if err != nil {
		return BillingOrder{}, err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return BillingOrder{}, fmt.Errorf("create order HTTP %d", resp.StatusCode)
	}
	var out BillingOrder
	if err := json.NewDecoder(io.LimitReader(resp.Body, 256<<10)).Decode(&out); err != nil {
		return BillingOrder{}, err
	}
	return out, nil
}

// GetOrder checks the status of an in-app subscription order.
func (s *EntitlementService) GetOrder(orderID string) (BillingOrder, error) {
	base, tok, err := s.billingBaseAndToken(true)
	if err != nil {
		return BillingOrder{}, err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, base+"/v1/orders/"+url.PathEscape(strings.TrimSpace(orderID)), nil)
	if err != nil {
		return BillingOrder{}, err
	}
	req.Header.Set("Authorization", "Bearer "+tok)
	resp, err := s.client.Do(req)
	if err != nil {
		return BillingOrder{}, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return BillingOrder{}, fmt.Errorf("get order HTTP %d", resp.StatusCode)
	}
	var out BillingOrder
	if err := json.NewDecoder(io.LimitReader(resp.Body, 256<<10)).Decode(&out); err != nil {
		return BillingOrder{}, err
	}
	return out, nil
}

// ListDevices returns devices currently bound to the signed-in user's Askable subscription.
func (s *EntitlementService) ListDevices() ([]BillingDeviceSeat, error) {
	base, tok, err := s.billingBaseAndToken(true)
	if err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, base+"/v1/devices?productId=askable", nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+tok)
	resp, err := s.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("devices HTTP %d", resp.StatusCode)
	}
	var out struct {
		Devices []BillingDeviceSeat `json:"devices"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 256<<10)).Decode(&out); err != nil {
		return nil, err
	}
	curID := entitlement.DeviceID()
	for i := range out.Devices {
		out.Devices[i].Current = out.Devices[i].DeviceID == curID
	}
	return out.Devices, nil
}

// RemoveDevice revokes a bound device seat from the user's Askable subscription.
func (s *EntitlementService) RemoveDevice(deviceID string) error {
	base, tok, err := s.billingBaseAndToken(true)
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodDelete, base+"/v1/devices/"+url.PathEscape(strings.TrimSpace(deviceID))+"?productId=askable", nil)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+tok)
	resp, err := s.client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("remove device HTTP %d", resp.StatusCode)
	}
	return nil
}
