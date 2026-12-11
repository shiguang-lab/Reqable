//go:build darwin && !cgo

package procinfo

import "strings"

func enrichDarwinProcessInfo(pid int, fallbackName string) Info {
	return Info{
		AppName: fallbackName,
		AppID:   strings.ToLower(fallbackName),
		PID:     pid,
	}
}
