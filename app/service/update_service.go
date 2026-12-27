package service

import (
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"

	"github.com/askable/askable/app/version"
)

const updateCheckInterval = 10 * time.Minute

// UpdateStatus is the in-app update state shown by the desktop UI.
type UpdateStatus struct {
	Phase      string `json:"phase"`
	Current    string `json:"current"`
	Latest     string `json:"latest,omitempty"`
	Notes      string `json:"notes,omitempty"`
	Download   string `json:"download,omitempty"`
	SHA256       string `json:"sha256,omitempty"`
	Signature    string `json:"signature,omitempty"`
	SignatureKid string `json:"signatureKid,omitempty"`
	Platform     string `json:"platform,omitempty"`
	Arch         string `json:"arch,omitempty"`
	Percent      int    `json:"percent"`
	Message    string `json:"message"`
	CanInstall bool   `json:"canInstall"`
	Prompt     bool   `json:"prompt"`
}

type updateRuntime struct {
	mu           sync.Mutex
	status       UpdateStatus
	dismissed    string
	downloading  bool
	installing   bool
	canInstall   bool
	canInstallOK bool
	stopCh       chan struct{}
}

func (s *CloudService) updateDir() string {
	if s.store != nil {
		return filepath.Join(s.store.DataDir(), "updates")
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return filepath.Join(os.TempDir(), "askable-updates")
	}
	return filepath.Join(home, ".askable", "updates")
}

func (s *CloudService) promptsEnabled() bool {
	if s.settings == nil {
		return true
	}
	channel := strings.TrimSpace(s.settings.GetPrefs().UpdateChannel)
	return channel != "none"
}

// GetUpdateStatus returns the current in-app update state.
func (s *CloudService) GetUpdateStatus() UpdateStatus {
	s.ensureUpdateRuntime()
	s.updates.mu.Lock()
	defer s.updates.mu.Unlock()
	status := s.updates.status
	if status.Phase == "" {
		status.Phase = "idle"
		status.Current = version.Version
	}
	return status
}

func (s *CloudService) ensureUpdateRuntime() {
	if s.updates != nil {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.updates == nil {
		s.updates = &updateRuntime{status: UpdateStatus{Phase: "idle", Current: version.Version}}
	}
}

func (s *CloudService) cachedCanInstall() bool {
	s.ensureUpdateRuntime()
	s.updates.mu.Lock()
	if s.updates.canInstallOK {
		v := s.updates.canInstall
		s.updates.mu.Unlock()
		return v
	}
	s.updates.mu.Unlock()
	_, _, err := currentInstallTarget()
	v := err == nil
	s.updates.mu.Lock()
	s.updates.canInstall = v
	s.updates.canInstallOK = true
	s.updates.mu.Unlock()
	return v
}

func (s *CloudService) setUpdateStatus(status UpdateStatus) {
	s.ensureUpdateRuntime()
	if status.Current == "" {
		status.Current = version.Version
	}
	status.CanInstall = s.cachedCanInstall()
	s.updates.mu.Lock()
	s.updates.status = status
	s.updates.mu.Unlock()
	if s.bus != nil {
		s.bus.Emit("update:status", status)
	}
}

func (s *CloudService) startUpdateLoop() {
	s.ensureUpdateRuntime()
	s.updates.mu.Lock()
	if s.updates.stopCh != nil {
		s.updates.mu.Unlock()
		return
	}
	stop := make(chan struct{})
	s.updates.stopCh = stop
	s.updates.mu.Unlock()
	go func() {
		select {
		case <-stop:
			return
		default:
		}
		s.autoCheckUpdate()
		ticker := time.NewTicker(updateCheckInterval)
		defer ticker.Stop()
		for {
			select {
			case <-stop:
				return
			case <-ticker.C:
				s.autoCheckUpdate()
			}
		}
	}()
}

func (s *CloudService) stopUpdateLoop() {
	if s.updates == nil {
		return
	}
	s.updates.mu.Lock()
	stop := s.updates.stopCh
	s.updates.stopCh = nil
	s.updates.mu.Unlock()
	if stop != nil {
		close(stop)
	}
}

func (s *CloudService) autoCheckUpdate() {
	if !s.promptsEnabled() {
		return
	}
	s.ensureUpdateRuntime()
	s.updates.mu.Lock()
	busy := s.updates.downloading || s.updates.installing
	phase := s.updates.status.Phase
	s.updates.mu.Unlock()
	if busy || phase == "installing" {
		return
	}
	info := s.CheckUpdate()
	if info.UpdateAvailable {
		_ = s.DownloadUpdate()
	}
}

func (s *CloudService) applyCheckResult(info UpdateInfo, manual bool) {
	s.ensureUpdateRuntime()
	s.updates.mu.Lock()
	phase := s.updates.status.Phase
	latest := s.updates.status.Latest
	downloading := s.updates.downloading
	s.updates.mu.Unlock()
	if downloading || phase == "downloaded" || phase == "installing" {
		if info.Latest == "" || info.Latest == latest {
			return
		}
	}
	status := UpdateStatus{
		Current:  info.Current,
		Latest:   info.Latest,
		Notes:    info.Notes,
		Download:     info.Download,
		SHA256:       info.SHA256,
		Signature:    info.Signature,
		SignatureKid: info.SignatureKid,
		Platform:     info.Platform,
		Arch:         info.Arch,
		Message:      info.Message,
	}
	switch {
	case info.UpdateAvailable && info.Latest != "":
		status.Phase = "available"
	case info.Error:
		status.Phase = "error"
	default:
		status.Phase = "current"
	}
	if manual && status.Phase == "available" {
		status.Prompt = true
	}
	s.setUpdateStatus(status)
}

// DownloadUpdate fetches, verifies, and stages the newer desktop package.
func (s *CloudService) DownloadUpdate() UpdateStatus {
	s.ensureUpdateRuntime()
	s.updates.mu.Lock()
	if s.updates.downloading || s.updates.installing {
		status := s.updates.status
		s.updates.mu.Unlock()
		return status
	}
	status := s.updates.status
	staged := status.Latest
	downloaded := status.Phase == "downloaded" && staged != ""
	s.updates.mu.Unlock()
	if downloaded || status.Download == "" || status.Latest == "" {
		info := s.CheckUpdate()
		if !info.UpdateAvailable {
			return s.GetUpdateStatus()
		}
		if downloaded && info.Latest == staged {
			return s.GetUpdateStatus()
		}
	}
	s.updates.mu.Lock()
	if s.updates.downloading || s.updates.installing {
		status = s.updates.status
		s.updates.mu.Unlock()
		return status
	}
	status = s.updates.status
	if status.Download == "" || status.Latest == "" {
		s.updates.mu.Unlock()
		return s.GetUpdateStatus()
	}
	s.updates.downloading = true
	status.Phase = "downloading"
	status.Percent = 0
	status.Message = "正在下载更新 " + status.Latest + "。"
	status.Prompt = false
	s.updates.status = status
	s.updates.mu.Unlock()
	s.emitUpdateStatus()

	err := s.stageUpdate(status)
	s.updates.mu.Lock()
	s.updates.downloading = false
	s.updates.mu.Unlock()
	if err != nil {
		failed := s.GetUpdateStatus()
		failed.Phase = "error"
		failed.Message = err.Error()
		failed.Prompt = s.promptsEnabled() && s.updatesDismissed() != failed.Latest
		s.setUpdateStatus(failed)
		return failed
	}
	ready := s.GetUpdateStatus()
	ready.Phase = "downloaded"
	ready.Percent = 100
	ready.Message = "新版本 " + ready.Latest + " 已下载，重启后安装。"
	ready.Prompt = s.promptsEnabled() && s.updatesDismissed() != ready.Latest
	s.setUpdateStatus(ready)
	return ready
}

func (s *CloudService) updatesDismissed() string {
	s.ensureUpdateRuntime()
	s.updates.mu.Lock()
	defer s.updates.mu.Unlock()
	return s.updates.dismissed
}

func (s *CloudService) emitUpdateStatus() {
	status := s.GetUpdateStatus()
	if s.bus != nil {
		s.bus.Emit("update:status", status)
	}
}

func (s *CloudService) stageUpdate(status UpdateStatus) error {
	if err := allowedUpdateURL(status.Download); err != nil {
		return err
	}
	dir, err := safeUpdateSubdir(s.updateDir(), status.Latest)
	if err != nil {
		return err
	}
	name := filepath.Base(status.Download)
	if name == "" || name == "." || name == "/" || name == ".." {
		name = "Askable-update"
	}
	archive := filepath.Join(dir, name)
	client := &http.Client{Timeout: 10 * time.Minute}
	if err := downloadUpdateFile(client, status.Download, archive, func(percent int) {
		next := s.GetUpdateStatus()
		next.Phase = "downloading"
		next.Percent = percent
		next.Message = fmt.Sprintf("正在下载更新 %s（%d%%）。", status.Latest, percent)
		s.setUpdateStatus(next)
	}); err != nil {
		return err
	}
	if err := verifyUpdateSHA256(archive, status.SHA256); err != nil {
		return err
	}
	sigPlat := strings.TrimSpace(status.Platform)
	if sigPlat == "" {
		sigPlat = runtime.GOOS
	}
	sigArch := strings.TrimSpace(status.Arch)
	if sigArch == "" {
		sigArch = runtime.GOARCH
	}
	if sigPlat != runtime.GOOS || (sigArch != runtime.GOARCH && sigArch != "any") {
		return fmt.Errorf("更新包平台不匹配")
	}
	if err := verifyUpdateSignature(status.Latest, sigPlat, sigArch, status.SHA256, status.Signature, status.SignatureKid); err != nil {
		return err
	}
	staging := filepath.Join(dir, "staging")
	if err := extractUpdateArchive(archive, staging); err != nil {
		return err
	}
	if _, err := stagedUpdatePayload(staging); err != nil {
		return err
	}
	return nil
}

// DismissUpdatePrompt hides the automatic update dialog for the current version.
func (s *CloudService) DismissUpdatePrompt() UpdateStatus {
	s.ensureUpdateRuntime()
	status := s.GetUpdateStatus()
	s.updates.mu.Lock()
	s.updates.dismissed = status.Latest
	s.updates.mu.Unlock()
	status.Prompt = false
	s.setUpdateStatus(status)
	return status
}

// InstallUpdate replaces the installed app and relaunches it.
func (s *CloudService) InstallUpdate() (UpdateStatus, error) {
	s.ensureUpdateRuntime()
	s.updates.mu.Lock()
	if s.updates.installing || s.updates.downloading {
		status := s.updates.status
		s.updates.mu.Unlock()
		return status, fmt.Errorf("更新任务正在进行中")
	}
	status := s.updates.status
	if status.Phase != "downloaded" || status.Latest == "" {
		s.updates.mu.Unlock()
		return status, fmt.Errorf("更新尚未下载完成")
	}
	s.updates.installing = true
	s.updates.mu.Unlock()
	resetInstalling := func() {
		s.updates.mu.Lock()
		s.updates.installing = false
		s.updates.mu.Unlock()
	}

	target, kind, err := currentInstallTarget()
	if err != nil {
		resetInstalling()
		status.Phase = "error"
		status.Message = err.Error()
		status.CanInstall = false
		s.setUpdateStatus(status)
		return status, err
	}
	updateDir, err := safeUpdateSubdir(s.updateDir(), status.Latest)
	if err != nil {
		resetInstalling()
		return status, err
	}
	staging := filepath.Join(updateDir, "staging")
	payload, err := stagedUpdatePayload(staging)
	if err != nil {
		resetInstalling()
		return status, err
	}
	script, args, err := writeInstallHelper(updateDir, target, payload, kind, os.Getpid())
	if err != nil {
		resetInstalling()
		return status, err
	}
	if runtime.GOOS == "windows" {
		err = startDetached(script, args)
	} else {
		err = startDetached("/bin/sh", append([]string{script}, args...))
	}
	if err != nil {
		resetInstalling()
		return status, fmt.Errorf("无法启动安装程序：%w", err)
	}
	status.Phase = "installing"
	status.Message = "正在重启并安装 " + status.Latest + "。"
	status.Prompt = true
	s.setUpdateStatus(status)
	go func() {
		time.Sleep(400 * time.Millisecond)
		if app := applicationGet(); app != nil {
			app.Quit()
		}
	}()
	return status, nil
}
