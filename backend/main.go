package main

import (
	"context"
	"embed"
	"fmt"
	"io"
	"io/fs"
	"log"
	"net/http"
	"os"
	"regexp"
	"time"

	"github.com/labstack/echo/v4"
	"github.com/labstack/echo/v4/middleware"
	_ "github.com/mattn/go-sqlite3"
	"github.com/vtellier/OpenMaintenance/internal/cli"
	"github.com/vtellier/OpenMaintenance/internal/config"
	"github.com/vtellier/OpenMaintenance/internal/db"
	"github.com/vtellier/OpenMaintenance/internal/filestore"
	"github.com/vtellier/OpenMaintenance/internal/handlers"
	"github.com/vtellier/OpenMaintenance/internal/spa"
	"github.com/vtellier/OpenMaintenance/internal/updater"
)

// Version is injected at build time via -ldflags "-X main.Version=..."
var Version = "dev"

//go:embed static
var staticFiles embed.FS

// apiBaseURL is where the API is mounted; the web UI's catch-all leaves it alone.
const apiBaseURL = "/api"

// runCommand runs an account command and returns the exit status. It opens
// the database as the server does, but backs it up only when it migrates it.
func runCommand(cmd cli.Command, cfg *config.Config) int {
	database, err := db.OpenForCommand(cfg.Database.Path, Version, db.BackupConfig{
		Enabled: cfg.Backup.Enabled,
		Path:    cfg.Backup.Path,
		Keep:    cfg.Backup.Keep,
	})
	if err == nil {
		err = cli.Execute(cmd, database, cfg.Server.Port, cfg.Server.Hostnames, time.Now(), os.Stdout)
		database.Close()
	}
	if err != nil {
		fmt.Fprintf(os.Stderr, "openmaintenance: %v\n", err)
		return 1
	}
	return 0
}

// checkOpenAccess applies the refuse-to-start rule (#228) and returns the exit
// status: 0 to start, 1 to refuse, with the message on stderr. With the
// opt-in, the server starts and the warning goes to the log. The database is
// only read.
func checkOpenAccess(cfg *config.Config, stderr io.Writer) int {
	hasAccount, err := db.HasAccount(cfg.Database.Path)
	if err != nil {
		fmt.Fprintf(stderr, "openmaintenance: %v\n", err)
		return 1
	}
	rule := cfg.Server.CheckOpenAccess(hasAccount)
	switch rule.Outcome {
	case config.OpenAccessRefuse:
		fmt.Fprintln(stderr, rule.Message)
		return 1
	case config.OpenAccessWarn:
		log.Print(rule.Message)
	}
	return 0
}

// useMiddleware registers what runs before every route: the request log, the
// panic recovery, the host check and CORS. The log is written to logOut.
func useMiddleware(e *echo.Echo, srv config.Server, logOut io.Writer) {
	// The request log (and c.RealIP) read the client IP through the trusted
	// proxies only. Without this, Echo believes any client's X-Forwarded-For.
	e.IPExtractor = srv.TrustedProxySet.ClientIP

	logger := middleware.DefaultLoggerConfig
	logger.Output = redactTokens{logOut}
	e.Use(middleware.LoggerWithConfig(logger))
	// Before everything that can answer (Recover, the host check's 421, the
	// body limit, the sign-in gate, the API, the web UI's files), so every
	// response carries them, error answers included (#230).
	e.Use(securityHeadersMiddleware)
	// After the log and the security headers, so a panic below (the host check, CORS, the API)
	// is logged as a 500 and answers the generic body (#229).
	e.HTTPErrorHandler = handlers.HTTPErrorHandler
	e.Use(middleware.Recover())
	// Registered before the CORS rule, the API and the web UI's files, so it
	// covers every path (#227).
	if srv.CheckHost {
		e.Use(srv.HostChecker.Middleware())
	}
	e.Use(middleware.CORSWithConfig(middleware.CORSConfig{
		AllowOrigins: []string{"http://localhost:3000", "http://127.0.0.1:5173", "http://localhost:5173", "http://127.0.0.1:5174", "http://localhost:5174"},
		AllowMethods: []string{echo.GET, echo.POST, echo.PUT, echo.DELETE},
	}))
}

// accessToken is what an access token looks like, anywhere in a line. An
// address is logged as it was sent, so the percent-encoded forms count too.
var accessToken = regexp.MustCompile(`(?i:omt(?:_|%5f))[A-Za-z0-9_%-]{20,}`)

// redactTokens keeps a token that a client put where it does not belong (the
// address, the user agent) out of the request log.
type redactTokens struct{ out io.Writer }

func (r redactTokens) Write(line []byte) (int, error) {
	if _, err := r.out.Write(accessToken.ReplaceAll(line, []byte(db.TokenPrefix+"[redacted]"))); err != nil {
		return 0, err
	}
	return len(line), nil
}

// securityHeaders is the table of doc/server.md, "Security headers" (#230).
var securityHeaders = [...][2]string{
	{"Content-Security-Policy", "default-src 'self'; style-src-elem 'self' 'sha256-rg2BpwZ4T9EADaas/dlxn0KsISPDXXIabE9pnJ++3UQ='; style-src-attr 'unsafe-inline'; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"},
	{"X-Content-Type-Options", "nosniff"},
	{"X-Frame-Options", "DENY"},
	{"Referrer-Policy", "same-origin"},
	{"Cross-Origin-Opener-Policy", "same-origin"},
}

// securityHeadersMiddleware sets the security headers on every response.
func securityHeadersMiddleware(next echo.HandlerFunc) echo.HandlerFunc {
	return func(c echo.Context) error {
		h := c.Response().Header()
		for _, kv := range securityHeaders {
			h.Set(kv[0], kv[1])
		}
		return next(c)
	}
}

// newHTTPServer is the server Echo runs on: the short timeouts of
// doc/server.md (#229). The upload and download handlers extend their own
// deadline, so a slow client holds a connection for long only where a large
// file justifies it.
func newHTTPServer(e *echo.Echo, addr string) *http.Server {
	return &http.Server{
		Addr:              addr,
		Handler:           e,
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       time.Minute,
		WriteTimeout:      2 * time.Minute,
		IdleTimeout:       2 * time.Minute,
	}
}

func main() {
	// Parse before anything is opened: an argument that is not a command
	// prints the usage and exits, without touching config.yaml or the database.
	cmd, err := cli.Parse(os.Args[1:])
	if err != nil {
		fmt.Fprint(os.Stderr, cli.Usage)
		os.Exit(2)
	}

	cfg, err := config.Load()
	if err != nil {
		log.Fatal(err)
	}

	if cmd.Kind != cli.Serve {
		os.Exit(runCommand(cmd, cfg))
	}

	// Before anything is written, no backup and no migration: a server that
	// has no account and is reachable does not start (#228).
	if code := checkOpenAccess(cfg, os.Stderr); code != 0 {
		os.Exit(code)
	}

	database, err := db.InitDB(cfg.Database.Path, Version, db.BackupConfig{
		Enabled: cfg.Backup.Enabled,
		Path:    cfg.Backup.Path,
		Keep:    cfg.Backup.Keep,
	})
	if err != nil {
		log.Fatal(err)
	}
	defer database.Close()

	baseDir, err := filestore.BaseDir(cfg.Database.Path)
	if err != nil {
		log.Fatal(err)
	}
	if err := filestore.EnsureFilesDir(baseDir); err != nil {
		log.Fatal(err)
	}

	log.Printf("OpenMaintenance %s — db=%s listening on %s", Version, cfg.Database.Path, cfg.Server.ListenAddress())

	e := echo.New()
	e.HideBanner = true
	useMiddleware(e, cfg.Server, os.Stdout)

	sub, err := fs.Sub(staticFiles, "static")
	if err != nil {
		log.Fatal(err)
	}
	spa.Register(e, sub, apiBaseURL)

	// The checker reports the current version right away, even before the
	// startup check below has heard back from GitHub.
	updates := updater.NewChecker(Version, nil)
	h := &handlers.Handler{
		DB:            database,
		Version:       Version,
		BaseDir:       baseDir,
		BackupEnabled: cfg.Backup.Enabled,
		BackupPath:    cfg.Backup.Path,
		BackupKeep:    cfg.Backup.Keep,
		Updates:       updates,

		AllowInsecureSignIn: cfg.Auth.AllowInsecureSignIn,
		TrustedProxies:      cfg.Server.TrustedProxySet,
		Hostnames:           cfg.Server.Hostnames,
		MCPDisabled:         !cfg.MCP.Enabled,
	}
	handlers.Register(e, h, apiBaseURL)

	go updates.Check(context.Background())

	log.Fatal(e.StartServer(newHTTPServer(e, cfg.Server.ListenAddress())))
}
