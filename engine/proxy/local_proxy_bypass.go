package proxy

import (
	"strings"

	"github.com/askable/askable/platform/procinfo"
)

var localProxyProcessNames = map[string]struct{}{
	"clash-verge":  {},
	"verge-mihomo": {},
	"mihomo":       {},
	"clashx":       {},
	"clash":        {},
	"surge":        {},
	"sing-box":     {},
	"v2ray":        {},
	"xray":         {},
	"shadowrocket": {},
	"quantumult":   {},
	"loon":         {},
	"nekoray":      {},
	"hiddify":      {},
	"tailscaled":   {},
}

var localProxyCompoundNames = []string{
	"clash-verge",
	"clash verge",
	"verge-mihomo",
	"sing-box",
}

// Developer CLI tools that may reside under /usr/bin or Windows System32 and must stay capturable.
var capturableCLITools = map[string]struct{}{
	"curl":       {},
	"wget":       {},
	"git":        {},
	"ssh":        {},
	"python":     {},
	"python3":    {},
	"node":       {},
	"go":         {},
	"ruby":       {},
	"php":        {},
	"java":       {},
	"javaw":      {},
	"winget":     {},
	"powershell": {},
	"pwsh":       {},
	"cmd":        {},
	"nc":         {},
	"ncat":       {},
	"http":       {},
	"xh":         {},
	"grpcurl":    {},
}

// Known OS background daemons/services across macOS, Windows, and Linux that should
// always be tunneled transparently without MITM interception or capture noise.
var systemBackgroundNames = map[string]struct{}{
	// macOS daemons / XPC services
	"com.apple.geod":           {},
	"geod":                     {},
	"geodmachservicebridge":    {},
	"communicationtrustd":      {},
	"nsurlsessiond":            {},
	"nsurlstoraged":            {},
	"trustd":                   {},
	"ocspd":                    {},
	"apsd":                     {},
	"cloudd":                   {},
	"bird":                     {},
	"akd":                      {},
	"accountsd":                {},
	"sharingd":                 {},
	"rapportd":                 {},
	"routined":                 {},
	"assistantd":               {},
	"suggestd":                 {},
	"triald":                   {},
	"biomed":                   {},
	"mobileassetd":             {},
	"softwareupdated":          {},
	"storedownloadd":           {},
	"appstored":                {},
	"assetcachelocatorservice": {},
	"analyticsd":               {},
	"symptomsd":                {},
	"locationd":                {},
	"timed":                    {},
	"usermanagerd":             {},
	"mdnsresponder":            {},
	"configd":                  {},
	"airportd":                 {},
	"securityd":                {},
	"syspolicyd":               {},
	"amfid":                    {},
	"containermanagerd":        {},
	"lsd":                      {},
	"coreauthd":                {},
	"askpermissiond":           {},
	"familycircled":            {},
	"parsecd":                  {},
	"commerce":                 {},
	"passd":                    {},
	"itunescloudd":             {},
	"mediaanalysisd":           {},
	"photolibraryd":            {},
	"cloudphotod":              {},
	"identityservicesd":        {},
	"imagent":                  {},
	"callservicesd":            {},
	"findmydeviced":            {},
	"fmfd":                     {},
	"sosd":                     {},
	"coreduetd":                {},
	"dasd":                     {},
	"duetexpertd":              {},
	"knowledge-agent":          {},
	"contextstored":            {},
	"calaccessd":               {},
	"remindd":                  {},
	"screentimeagent":          {},
	"usagetrackingagent":       {},
	"ctkd":                     {},
	"swcd":                     {},
	"mobileactivationd":        {},
	"osanalyticshelper":        {},
	"diagnostics_agent":        {},
	"crashreporter":            {},
	"submitdiaginfo":           {},
	"spindump":                 {},
	"tailspind":                {},
	"logd":                     {},
	"syslogd":                  {},
	"opendirectoryd":           {},

	// Windows OS background services & system processes
	"svchost":               {},
	"system":                {},
	"services":              {},
	"lsass":                 {},
	"wininit":               {},
	"winlogon":              {},
	"csrss":                 {},
	"smss":                  {},
	"spoolsv":               {},
	"taskhostw":             {},
	"sihost":                {},
	"backgroundtaskhost":    {},
	"runtimebroker":         {},
	"searchindexer":         {},
	"searchprotocolhost":    {},
	"searchhost":            {},
	"smartscreen":           {},
	"securityhealthservice": {},
	"securityhealthsystray": {},
	"msmpeng":               {},
	"nissrv":                {},
	"mpdefendercoreservice": {},
	"tiworker":              {},
	"trustedinstaller":      {},
	"wuauclt":               {},
	"usoclient":             {},
	"mousocoreworker":       {},
	"compattelrunner":       {},
	"devicecensus":          {},
	"wermgr":                {},
	"werfault":              {},
	"dashost":               {},
	"dllhost":               {},
	"audiodg":               {},
	"fontdrvhost":           {},
	"ctfmon":                {},
	"dosvc":                 {},

	// Linux OS background daemons
	"systemd-resolved":      {},
	"systemd-timesyncd":     {},
	"systemd-networkd":      {},
	"systemd-journald":      {},
	"networkmanager":        {},
	"nm-dispatcher":         {},
	"nm-connectivity-check": {},
	"dhclient":              {},
	"wpa_supplicant":        {},
	"avahi-daemon":          {},
	"packagekitd":           {},
	"unattended-upgrade":    {},
	"apt-helper":            {},
	"snapd":                 {},
	"flatpak-system-helper": {},
	"fwupd":                 {},
	"geoclue":               {},
	"gsd-housekeeping":      {},
	"gvfsd-http":            {},
	"tracker-miner-fs":      {},
	"polkitd":               {},
	"chronyd":               {},
	"ntpd":                  {},
	"rsyslogd":              {},
	"cupsd":                 {},
}

var systemBackgroundPathPrefixes = []string{
	// macOS daemon / framework / libexec locations (explicitly excludes WebKit & GUI .app bundles)
	"/system/library/privateframeworks/",
	"/system/cryptexes/os/system/library/privateframeworks/",
	"/usr/libexec/",
	"/system/cryptexes/os/usr/libexec/",
	"/usr/sbin/",
	"/sbin/",
	"/system/library/sandbox/",
	"/system/library/assets",

	// Linux daemon locations
	"/usr/lib/systemd/",
	"/lib/systemd/",
}

var systemBackgroundPathSubstrings = []string{
	// Windows OS servicing, Defender, and shell background locations (handles any drive letter)
	":/windows/servicing/",
	":/windows/winsxs/",
	":/programdata/microsoft/windows defender/",
	":/windows/systemapps/microsoft.windows.search",
	":/windows/systemapps/shellexperiencehost",
	":/windows/systemapps/microsoftwindows.client.",
}

// shouldSilentBypassProcess reports whether traffic from info belongs to a local
// proxy core or an OS background daemon and must bypass MITM/gateway/capture.
func shouldSilentBypassProcess(info procinfo.Info) bool {
	return isLocalProxyProcess(info) || isSystemBackgroundProcess(info)
}

func normalizeProcessToken(raw string) string {
	norm := strings.ToLower(strings.TrimSpace(raw))
	norm = strings.TrimSuffix(norm, ".app")
	norm = strings.TrimSuffix(norm, ".exe")
	if norm == "." {
		return ""
	}
	return norm
}

func normalizeProcessPath(raw string) string {
	norm := strings.ToLower(strings.TrimSpace(raw))
	return strings.ReplaceAll(norm, "\\", "/")
}

func baseNameFromAnyPath(raw string) string {
	norm := normalizeProcessPath(raw)
	if norm == "" {
		return ""
	}
	if idx := strings.LastIndex(norm, "/"); idx >= 0 {
		return norm[idx+1:]
	}
	return norm
}

// isLocalProxyProcess reports whether info belongs to a local proxy/VPN core
// whose self-check traffic uses bundled roots and should bypass MITM capture.
func isLocalProxyProcess(info procinfo.Info) bool {
	candidates := []string{
		info.AppName,
		info.AppID,
		baseNameFromAnyPath(info.AppPath),
	}
	for _, raw := range candidates {
		norm := normalizeProcessToken(raw)
		if norm == "" {
			continue
		}
		if _, ok := localProxyProcessNames[norm]; ok {
			return true
		}
		for _, compound := range localProxyCompoundNames {
			if strings.Contains(norm, compound) {
				return true
			}
		}
		for _, tok := range strings.FieldsFunc(norm, func(r rune) bool {
			return r == '.' || r == '-' || r == '_' || r == ' '
		}) {
			if _, ok := localProxyProcessNames[tok]; ok {
				return true
			}
		}
	}
	return false
}

// isSystemBackgroundProcess reports whether info belongs to an OS background daemon/service
// across macOS, Windows, or Linux whose requests should not be MITM-intercepted or recorded.
func isSystemBackgroundProcess(info procinfo.Info) bool {
	execPath := normalizeProcessPath(info.AppPath)
	baseNorm := normalizeProcessToken(baseNameFromAnyPath(execPath))
	appNameNorm := normalizeProcessToken(info.AppName)
	appIDNorm := normalizeProcessToken(info.AppID)

	// Never suppress developer CLI tools or WebKit browser networking helpers.
	for _, cand := range []string{baseNorm, appNameNorm, appIDNorm} {
		if cand == "" {
			continue
		}
		if _, isCLI := capturableCLITools[cand]; isCLI {
			return false
		}
	}
	if strings.Contains(execPath, "/webkit.framework/") || strings.Contains(appIDNorm, "com.apple.webkit") {
		return false
	}

	// User-facing GUI .app bundles (e.g. Safari, Weather, Chrome) are never OS background daemons
	// unless matched by isLocalProxyProcess.
	if strings.HasSuffix(execPath, ".app") || strings.HasPrefix(execPath, "/applications/") || strings.HasPrefix(execPath, "/system/applications/") || strings.HasPrefix(execPath, "/system/volumes/preboot/cryptexes/app/system/applications/") {
		return false
	}

	for _, cand := range []string{appNameNorm, appIDNorm, baseNorm} {
		if cand == "" {
			continue
		}
		if _, ok := systemBackgroundNames[cand]; ok {
			return true
		}
	}

	if execPath == "" {
		return false
	}
	// Strip .app if path sits inside an .xpc service under /System/Library/CoreServices/
	if strings.HasPrefix(execPath, "/system/library/coreservices/") && strings.Contains(execPath, ".xpc/") {
		return true
	}
	for _, prefix := range systemBackgroundPathPrefixes {
		if strings.HasPrefix(execPath, prefix) {
			return true
		}
	}
	for _, sub := range systemBackgroundPathSubstrings {
		if strings.Contains(execPath, sub) {
			return true
		}
	}
	return false
}
