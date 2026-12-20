//go:build darwin && !cgo

package procinfo

import (
	"os"
	"os/exec"
	"strings"
)

func lookupPortDarwin(port string) Info {
	out, err := exec.Command("lsof", "-nP", "-iTCP:"+port, "-F", "pcn").Output()
	if err != nil {
		return Info{AppName: "Local Process", AppID: "local"}
	}
	pid, cmd := parseLsofDarwinOutput(string(out), port, os.Getpid())
	if cmd == "" {
		return Info{AppName: "Local Process", AppID: "local"}
	}
	// lsof escapes spaces as \x20
	cmd = strings.ReplaceAll(cmd, `\x20`, " ")
	return enrichDarwinProcessInfo(pid, cmd)
}
