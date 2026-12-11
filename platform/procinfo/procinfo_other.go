//go:build !darwin

package procinfo

import "net"

type fallbackResolver struct{}

// NewResolver creates a basic process resolver for non-macOS platforms.
func NewResolver() Resolver {
	return &fallbackResolver{}
}

func (r *fallbackResolver) Resolve(clientAddr string) Info {
	host, _, err := net.SplitHostPort(clientAddr)
	if err == nil {
		ip := net.ParseIP(host)
		if ip != nil && !ip.IsLoopback() {
			return Info{AppName: "Remote (" + host + ")", AppID: "remote:" + host}
		}
	}
	return Info{AppName: "Local Process", AppID: "local"}
}
