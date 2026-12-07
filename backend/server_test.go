package main

import (
	"io"
	"net"
	"testing"
	"time"

	"github.com/labstack/echo/v4"
)

// Issue #229: the server's own timeouts are the short values of
// doc/server.md; the upload and download handlers extend theirs.
func TestNewHTTPServer_TimeoutsAreTheShortValues(t *testing.T) {
	s := newHTTPServer(echo.New(), "127.0.0.1:0")
	tests := []struct {
		name string
		got  time.Duration
		want time.Duration
	}{
		{"read header", s.ReadHeaderTimeout, 10 * time.Second},
		{"read", s.ReadTimeout, time.Minute},
		{"write", s.WriteTimeout, 2 * time.Minute},
		{"idle", s.IdleTimeout, 2 * time.Minute},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if tt.got != tt.want {
				t.Errorf("%s timeout = %v, want %v", tt.name, tt.got, tt.want)
			}
		})
	}
}

// Issue #229: a client that never finishes its headers is cut off. The
// timeout is shortened here; newHTTPServer sets 10 s.
func TestNewHTTPServer_DisconnectsAClientThatNeverFinishesItsHeaders(t *testing.T) {
	e := echo.New()
	s := newHTTPServer(e, "")
	s.ReadHeaderTimeout = 200 * time.Millisecond

	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	go s.Serve(l)
	t.Cleanup(func() { s.Close() })

	conn, err := net.Dial("tcp", l.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	// The request line and one header, never the blank line that ends them.
	if _, err := conn.Write([]byte("GET / HTTP/1.1\r\nHost: localhost\r\n")); err != nil {
		t.Fatal(err)
	}

	// The server closes the connection (after, maybe, a 408): reading ends
	// with EOF well before the test's own limit.
	conn.SetReadDeadline(time.Now().Add(5 * time.Second))
	if _, err := io.ReadAll(conn); err != nil {
		t.Fatalf("the connection was still open after 5 s: %v", err)
	}
}
