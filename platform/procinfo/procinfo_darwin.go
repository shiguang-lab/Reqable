//go:build darwin

package procinfo

import (
	"strconv"
	"strings"
)

// NewResolver returns a macOS socket-to-process resolver backed by libproc (cgo) or lsof fallback.
func NewResolver() Resolver {
	return newPortCacheResolver(lookupPortDarwin)
}

func parseLsofDarwinOutput(out, port string, selfPID int) (int, string) {
	var preferredPID int
	var preferredCmd string
	var selfCmd string
	var selfHasClientSocket bool
	var curPID int
	var curCmd string
	var curHasClientSocket bool
	clientPrefix := ":" + port + "->"

	flush := func() {
		if curPID <= 0 || curCmd == "" {
			return
		}
		if curPID == selfPID {
			if selfCmd == "" {
				selfCmd = curCmd
			}
			if curHasClientSocket {
				selfHasClientSocket = true
			}
			return
		}
		if curHasClientSocket && curCmd != "lsof" && preferredPID == 0 {
			preferredPID = curPID
			preferredCmd = curCmd
		}
	}

	for _, line := range strings.Split(out, "\n") {
		switch {
		case strings.HasPrefix(line, "p"):
			flush()
			curPID, _ = strconv.Atoi(line[1:])
			curCmd = ""
			curHasClientSocket = false
		case strings.HasPrefix(line, "c"):
			curCmd = strings.TrimSpace(line[1:])
		case strings.HasPrefix(line, "n"):
			if strings.Contains(line[1:], clientPrefix) {
				curHasClientSocket = true
			}
		}
	}
	flush()

	if preferredPID != 0 && preferredCmd != "" {
		return preferredPID, preferredCmd
	}
	// Only attribute to self when Askable itself initiated the client socket;
	// if only the proxy server-side socket appears (external client already closed),
	// fall back to Local Process rather than misattributing to Askable.
	if selfHasClientSocket && selfCmd != "" {
		return selfPID, selfCmd
	}
	return 0, ""
}
