//go:build !darwin

package procinfo

// enrichDarwinProcessInfo is the shared fallback used by Self() on non-Darwin.
// On Darwin the real implementation lives in appbundle_darwin*.go.
func enrichDarwinProcessInfo(pid int, fallbackName string) Info {
	return Info{
		AppName: fallbackName,
		AppID:   "askable",
		PID:     pid,
	}
}
