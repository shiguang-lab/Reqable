package procinfo

// Info describes a local client application owning a network connection.
type Info struct {
	AppName string
	AppID   string
	AppPath string
	AppIcon string
	PID     int
}

// Resolver maps a client TCP socket address (ip:port) to an owning local process.
type Resolver interface {
	Resolve(clientAddr string) Info
}
