package daemon

import (
	"fmt"
	"net/netip"
	"os"

	yaml "go.yaml.in/yaml/v3"
)

type Config struct {
	Database string `json:"database" yaml:"database"`
	// TrustedProxies lists the CIDR prefixes of reverse proxies in front of
	// reef-pi, such as 127.0.0.1/32 for nginx on the Pi itself. For requests
	// from them, the client address is read from X-Forwarded-For, so sign-in
	// limits apply per client instead of to the proxy as a whole.
	TrustedProxies []string `json:"trusted_proxies" yaml:"trusted_proxies"`
}

var DefaultConfig = Config{
	Database: "reef-pi.db",
}

func ParseConfig(filename string) (Config, error) {
	c := DefaultConfig
	content, err := os.ReadFile(filename)
	if err != nil {
		return c, fmt.Errorf("read config %q: %w", filename, err)
	}
	if err := yaml.Unmarshal(content, &c); err != nil {
		return c, fmt.Errorf("parse config %q: %w", filename, err)
	}
	for _, p := range c.TrustedProxies {
		if _, err := netip.ParsePrefix(p); err != nil {
			return c, fmt.Errorf("config %q: trusted_proxies: %w", filename, err)
		}
	}
	return c, nil
}
