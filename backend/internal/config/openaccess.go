package config

import (
	"net"
	"strconv"
	"strings"
)

// OpenAccessOutcome says whether the server may start with the account state
// and listen address it has (#228).
type OpenAccessOutcome int

const (
	// OpenAccessStart: start, nothing to say.
	OpenAccessStart OpenAccessOutcome = iota
	// OpenAccessWarn: start, and log OpenAccess.Message on every start.
	OpenAccessWarn
	// OpenAccessRefuse: print OpenAccess.Message and exit with status 1.
	OpenAccessRefuse
)

// OpenAccess is the decision of Server.CheckOpenAccess. Message is the warning line
// for OpenAccessWarn, the refusal text for OpenAccessRefuse, and empty for
// OpenAccessStart.
type OpenAccess struct {
	Outcome OpenAccessOutcome
	Message string
}

// listensOnLoopback reports whether host is a loopback address
// (127.0.0.0/8 or ::1). "", 0.0.0.0 and :: are every interface, so they are
// not. Anything that is not an IP address is not loopback either.
func listensOnLoopback(host string) bool {
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}

// listensOnEveryInterface reports whether host is "", 0.0.0.0 or ::.
func listensOnEveryInterface(host string) bool {
	if host == "" {
		return true
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsUnspecified()
}

// CheckOpenAccess applies the "refuse to start" rule of doc/server.md: with
// no account and a host that is not loopback, the server refuses to start,
// unless AllowOpenAccess is set, in which case it starts with a warning. The
// warning names the listen address, host:port.
func (s Server) CheckOpenAccess(hasAccount bool) OpenAccess {
	if hasAccount || listensOnLoopback(s.Host) {
		return OpenAccess{Outcome: OpenAccessStart}
	}
	everyInterface := listensOnEveryInterface(s.Host)
	if s.AllowOpenAccess {
		reached := net.JoinHostPort(s.Host, strconv.Itoa(s.Port))
		if everyInterface {
			reached = "port " + strconv.Itoa(s.Port) + " on every interface"
		}
		return OpenAccess{
			Outcome: OpenAccessWarn,
			Message: "warning: no account and server.allow_open_access is on: anyone who reaches " + reached + " can use this OpenMaintenance",
		}
	}
	address := s.Host
	if everyInterface {
		address = "every interface"
	}
	return OpenAccess{
		Outcome: OpenAccessRefuse,
		Message: strings.Join([]string{
			"OpenMaintenance has no account, and it listens on " + address + ": anyone who reaches it could read and change all the data.",
			"Choose one:",
			"  1. create an account:  openmaintenance account add <username> --admin",
			"  2. listen on this machine only:  server.host: 127.0.0.1 in config.yaml",
			"  3. stay open on purpose:  server.allow_open_access: true in config.yaml",
		}, "\n"),
	}
}
