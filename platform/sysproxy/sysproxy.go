package sysproxy

// Manager abstracts OS-level HTTP/HTTPS system proxy configuration.
type Manager interface {
	Enable(host string, port int) error
	Disable() error
	IsEnabled(host string, port int) bool
}
