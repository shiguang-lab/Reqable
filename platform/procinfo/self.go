package procinfo

import (
	"os"
	"path/filepath"
)

// Self returns application identity for the current process (Askable itself).
// Used when synthesizing capture rows for replay / composer traffic that did
// not arrive through the proxy socket resolver.
func Self() Info {
	pid := os.Getpid()
	name := filepath.Base(os.Args[0])
	if name == "" || name == "." {
		name = "Askable"
	}
	return enrichDarwinProcessInfo(pid, name)
}
