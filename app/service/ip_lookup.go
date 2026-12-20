package service

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"
)

// IPLookupResult holds geographic and network attribution details for an IP or host.
type IPLookupResult struct {
	Query       string  `json:"query"`
	IP          string  `json:"ip"`
	Domain      string  `json:"domain,omitempty"`
	Found       bool    `json:"found"`
	Reason      string  `json:"reason,omitempty"`
	Country     string  `json:"country,omitempty"`
	CountryCode string  `json:"countryCode,omitempty"`
	Region      string  `json:"region,omitempty"`
	City        string  `json:"city,omitempty"`
	ISP         string  `json:"isp,omitempty"`
	Org         string  `json:"org,omitempty"`
	AS          string  `json:"as,omitempty"`
	Timezone    string  `json:"timezone,omitempty"`
	Lat         float64 `json:"lat,omitempty"`
	Lon         float64 `json:"lon,omitempty"`
}

var (
	_, rfc2544Net, _ = net.ParseCIDR("198.18.0.0/15")
	_, cgnatNet, _   = net.ParseCIDR("100.64.0.0/10")
)

func directHTTPClient(timeout time.Duration) *http.Client {
	return &http.Client{
		Timeout: timeout,
		Transport: &http.Transport{
			Proxy: nil,
		},
	}
}

func isReservedOrPrivateIP(ip net.IP) bool {
	if ip == nil {
		return true
	}
	if ip.IsLoopback() || ip.IsPrivate() || ip.IsLinkLocalUnicast() || ip.IsLinkLocalMulticast() || ip.IsMulticast() || ip.IsUnspecified() {
		return true
	}
	if ip4 := ip.To4(); ip4 != nil {
		if rfc2544Net != nil && rfc2544Net.Contains(ip4) {
			return true
		}
		if cgnatNet != nil && cgnatNet.Contains(ip4) {
			return true
		}
	}
	return false
}

func extractLookupHost(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}
	if strings.Contains(s, "://") {
		if u, err := url.Parse(s); err == nil && u.Hostname() != "" {
			return u.Hostname()
		}
	}
	if h, _, err := net.SplitHostPort(s); err == nil && h != "" {
		return strings.Trim(h, "[]")
	}
	return strings.Trim(s, "[]")
}

// CurrentPublicIP returns the machine's current public egress IP address.
func (s *ToolboxService) CurrentPublicIP() (string, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	client := directHTTPClient(4 * time.Second)

	if ip, err := fetchIPFromIpAPI(ctx, client); err == nil && ip != "" {
		return ip, nil
	}
	for _, endpoint := range []string{"https://api.ipify.org", "https://ipinfo.io/ip"} {
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
		if err != nil {
			continue
		}
		resp, err := client.Do(req)
		if err != nil {
			continue
		}
		body, rErr := io.ReadAll(io.LimitReader(resp.Body, 128))
		_ = resp.Body.Close()
		if rErr == nil && resp.StatusCode == http.StatusOK {
			txt := strings.TrimSpace(string(body))
			if net.ParseIP(txt) != nil {
				return txt, nil
			}
		}
	}
	return "", fmt.Errorf("无法获取当前公网 IP")
}

func fetchIPFromIpAPI(ctx context.Context, client *http.Client) (string, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "http://ip-api.com/json/?fields=status,query", nil)
	if err != nil {
		return "", err
	}
	resp, err := client.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("status %d", resp.StatusCode)
	}
	var data struct {
		Status string `json:"status"`
		Query  string `json:"query"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 4096)).Decode(&data); err != nil {
		return "", err
	}
	if data.Status != "success" || net.ParseIP(strings.TrimSpace(data.Query)) == nil {
		return "", fmt.Errorf("lookup failed")
	}
	return strings.TrimSpace(data.Query), nil
}

// LookupIP resolves an IP address or domain and queries public GeoIP metadata.
func (s *ToolboxService) LookupIP(target string) IPLookupResult {
	query := strings.TrimSpace(target)
	host := extractLookupHost(query)
	if host == "" {
		return IPLookupResult{Query: query, Found: false, Reason: "请输入 IP 地址或域名"}
	}

	var domain string
	ip := net.ParseIP(host)
	if ip == nil {
		domain = host
		ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		ips, err := net.DefaultResolver.LookupIP(ctx, "ip", host)
		cancel()
		if err != nil || len(ips) == 0 {
			return IPLookupResult{Query: query, Domain: domain, Found: false, Reason: "无法解析该域名"}
		}
		for _, cand := range ips {
			if cand.To4() != nil {
				ip = cand
				break
			}
		}
		if ip == nil {
			ip = ips[0]
		}
	}

	ipStr := ip.String()
	if isReservedOrPrivateIP(ip) {
		return IPLookupResult{
			Query:  query,
			IP:     ipStr,
			Domain: domain,
			Found:  false,
			Reason: "私有或保留 IP 地址",
		}
	}

	ctx, cancel := context.WithTimeout(context.Background(), 6*time.Second)
	defer cancel()
	client := directHTTPClient(5 * time.Second)

	if res, err := queryIpAPI(ctx, client, ipStr); err == nil && res.Found {
		res.Query = query
		res.Domain = domain
		return res
	}
	if res, err := queryIpWhoIs(ctx, client, ipStr); err == nil && res.Found {
		res.Query = query
		res.Domain = domain
		return res
	}
	if res, err := queryIpInfo(ctx, client, ipStr); err == nil && res.Found {
		res.Query = query
		res.Domain = domain
		return res
	}

	return IPLookupResult{
		Query:  query,
		IP:     ipStr,
		Domain: domain,
		Found:  false,
		Reason: "未查询到结果",
	}
}

func queryIpAPI(ctx context.Context, client *http.Client, ip string) (IPLookupResult, error) {
	endpoint := fmt.Sprintf("http://ip-api.com/json/%s?lang=zh-CN&fields=status,message,country,countryCode,regionName,city,isp,org,as,timezone,lat,lon,query", url.PathEscape(ip))
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return IPLookupResult{}, err
	}
	resp, err := client.Do(req)
	if err != nil {
		return IPLookupResult{}, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return IPLookupResult{}, fmt.Errorf("http %d", resp.StatusCode)
	}
	var payload struct {
		Status      string  `json:"status"`
		Message     string  `json:"message"`
		Country     string  `json:"country"`
		CountryCode string  `json:"countryCode"`
		RegionName  string  `json:"regionName"`
		City        string  `json:"city"`
		ISP         string  `json:"isp"`
		Org         string  `json:"org"`
		AS          string  `json:"as"`
		Timezone    string  `json:"timezone"`
		Lat         float64 `json:"lat"`
		Lon         float64 `json:"lon"`
		Query       string  `json:"query"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 16*1024)).Decode(&payload); err != nil {
		return IPLookupResult{}, err
	}
	if payload.Status != "success" {
		return IPLookupResult{IP: ip, Found: false, Reason: payload.Message}, nil
	}
	return IPLookupResult{
		IP:          nonEmptyOr(payload.Query, ip),
		Found:       true,
		Country:     payload.Country,
		CountryCode: payload.CountryCode,
		Region:      payload.RegionName,
		City:        payload.City,
		ISP:         payload.ISP,
		Org:         payload.Org,
		AS:          payload.AS,
		Timezone:    payload.Timezone,
		Lat:         payload.Lat,
		Lon:         payload.Lon,
	}, nil
}

func queryIpWhoIs(ctx context.Context, client *http.Client, ip string) (IPLookupResult, error) {
	endpoint := fmt.Sprintf("https://ipwho.is/%s?lang=zh-CN", url.PathEscape(ip))
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return IPLookupResult{}, err
	}
	resp, err := client.Do(req)
	if err != nil {
		return IPLookupResult{}, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return IPLookupResult{}, fmt.Errorf("http %d", resp.StatusCode)
	}
	var payload struct {
		Success     bool    `json:"success"`
		Message     string  `json:"message"`
		IP          string  `json:"ip"`
		Country     string  `json:"country"`
		CountryCode string  `json:"country_code"`
		Region      string  `json:"region"`
		City        string  `json:"city"`
		Latitude    float64 `json:"latitude"`
		Longitude   float64 `json:"longitude"`
		Connection  struct {
			ASN int    `json:"asn"`
			Org string `json:"org"`
			ISP string `json:"isp"`
		} `json:"connection"`
		Timezone struct {
			ID string `json:"id"`
		} `json:"timezone"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 16*1024)).Decode(&payload); err != nil {
		return IPLookupResult{}, err
	}
	if !payload.Success {
		return IPLookupResult{IP: ip, Found: false, Reason: payload.Message}, nil
	}
	asStr := ""
	if payload.Connection.ASN > 0 {
		asStr = fmt.Sprintf("AS%d", payload.Connection.ASN)
	}
	return IPLookupResult{
		IP:          nonEmptyOr(payload.IP, ip),
		Found:       true,
		Country:     payload.Country,
		CountryCode: payload.CountryCode,
		Region:      payload.Region,
		City:        payload.City,
		ISP:         payload.Connection.ISP,
		Org:         payload.Connection.Org,
		AS:          asStr,
		Timezone:    payload.Timezone.ID,
		Lat:         payload.Latitude,
		Lon:         payload.Longitude,
	}, nil
}

func queryIpInfo(ctx context.Context, client *http.Client, ip string) (IPLookupResult, error) {
	endpoint := fmt.Sprintf("https://ipinfo.io/%s/json", url.PathEscape(ip))
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return IPLookupResult{}, err
	}
	resp, err := client.Do(req)
	if err != nil {
		return IPLookupResult{}, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return IPLookupResult{}, fmt.Errorf("http %d", resp.StatusCode)
	}
	var payload struct {
		IP       string `json:"ip"`
		City     string `json:"city"`
		Region   string `json:"region"`
		Country  string `json:"country"`
		Org      string `json:"org"`
		Timezone string `json:"timezone"`
		Bogon    bool   `json:"bogon"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 16*1024)).Decode(&payload); err != nil {
		return IPLookupResult{}, err
	}
	if payload.Bogon {
		return IPLookupResult{IP: ip, Found: false}, nil
	}
	return IPLookupResult{
		IP:          nonEmptyOr(payload.IP, ip),
		Found:       true,
		CountryCode: payload.Country,
		Country:     payload.Country,
		Region:      payload.Region,
		City:        payload.City,
		Org:         payload.Org,
		Timezone:    payload.Timezone,
	}, nil
}

func nonEmptyOr(val, fallback string) string {
	if strings.TrimSpace(val) != "" {
		return val
	}
	return fallback
}
