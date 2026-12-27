package handlers

import (
	"database/sql"
	"sync"
	"time"

	"github.com/vtellier/OpenMaintenance/internal/accounts"
	"github.com/vtellier/OpenMaintenance/internal/clientip"
	"github.com/vtellier/OpenMaintenance/internal/generated"
	"github.com/vtellier/OpenMaintenance/internal/updater"
)

type Handler struct {
	DB            *sql.DB
	Version       string
	BaseDir       string // directory that contains the files/ tree
	BackupEnabled bool
	BackupPath    string // absolute path to the backup directory
	BackupKeep    int
	Updates       *updater.Checker // checks GitHub for a newer release
	Now           func() time.Time // the clock; nil means time.Now (tests set it)

	// AllowInsecureSignIn accepts a password over plain HTTP from a public
	// address (config.yaml: auth.allow_insecure_sign_in).
	AllowInsecureSignIn bool

	// TrustedProxies are the proxies whose X-Forwarded-For is believed
	// (config.yaml: server.trusted_proxies). The zero value trusts none.
	TrustedProxies clientip.Trusted

	// Hostnames are the names the instance answers to
	// (config.yaml: server.hostnames). The first one tells the second
	// factor's issuer, so two instances look different in an app.
	Hostnames []string

	// MCPDisabled turns /mcp off (config.yaml: mcp.enabled: false).
	MCPDisabled bool

	tokenRate tokenRate

	// equipmentEdits is held while the metadata of an equipment is read,
	// completed and written, so that two edits at once both apply.
	equipmentEdits sync.Mutex

	guessOnce sync.Once
	guesses   *accounts.GuessLimiter

	// linkGuesses counts the invalid tokens sent to the link routes (set-password
	// now, invites with #226), per client IP, apart from the sign-in counters.
	linkOnce    sync.Once
	linkGuesses *accounts.GuessLimiter
}

var _ generated.ServerInterface = (*Handler)(nil)
