.PHONY: generate-openapi build build-backend build-backend-linux-amd64 build-backend-linux-arm64 build-backend-darwin-arm64 build-backend-windows-amd64 check-cgo smoke-test build-frontend copy-frontend install-oapi-codegen dev test-backend vet-backend fmt-check-backend static-placeholder seed vulncheck audit-frontend check-docs

# Named after the latest v[0-9]* release tag, so other tags (pre-react, or a
# vnext that starts with v) never name a build and the update check can
# compare it (#197). Same as getVersion() in frontend/vite.config.ts.
VERSION := $(shell git describe --tags --match 'v[0-9]*' --always --dirty 2>/dev/null || echo "dev")

GOBIN := $(shell go env GOPATH)/bin
OAPI_CODEGEN := $(GOBIN)/oapi-codegen

# The image decoders read files members upload (#363): they are built with
# the noasm tag everywhere — every target below, CI, the Playwright configs —
# so their assembly is never compiled and Go's bounds checks cover all of the
# decoding. Keep the tag on every go build, test, vet and run of this project.
GOFLAGS_TAGS := -tags noasm

install-oapi-codegen:
	@if [ ! -f "$(OAPI_CODEGEN)" ]; then \
		echo "Installing oapi-codegen v1.16.3..."; \
		go install github.com/deepmap/oapi-codegen/cmd/oapi-codegen@v1.16.3; \
	fi

generate-openapi: install-oapi-codegen
	mkdir -p backend/internal/generated
	$(OAPI_CODEGEN) -generate types,server -package generated backend/api/openapi.yaml > backend/internal/generated/openapi.gen.go

build-backend-linux-amd64:
	cd backend && GOOS=linux GOARCH=amd64 CGO_ENABLED=1 go build $(GOFLAGS_TAGS) -ldflags "-X main.Version=$(VERSION)" -o bin/openmaintenance-$(VERSION) .
	cd backend/bin && ln -sf openmaintenance-$(VERSION) openmaintenance

# The arm64 targets build natively, on an arm64 runner (ubuntu-24.04-arm,
# macos-15): go-sqlite3 needs cgo, and a cross build would need a C
# cross-compiler for each. Raspberry Pi needs a 64-bit OS (#20); macOS is
# Apple Silicon only, and its binary is unsigned (#12).
build-backend-linux-arm64:
	cd backend && GOOS=linux GOARCH=arm64 CGO_ENABLED=1 go build $(GOFLAGS_TAGS) -ldflags "-X main.Version=$(VERSION)" -o bin/openmaintenance-$(VERSION) .
	cd backend/bin && ln -sf openmaintenance-$(VERSION) openmaintenance

build-backend-darwin-arm64:
	cd backend && GOOS=darwin GOARCH=arm64 CGO_ENABLED=1 go build $(GOFLAGS_TAGS) -ldflags "-X main.Version=$(VERSION)" -o bin/openmaintenance-$(VERSION) .
	cd backend/bin && ln -sf openmaintenance-$(VERSION) openmaintenance

build-backend-windows-amd64:
	cd backend && GOOS=windows GOARCH=amd64 CGO_ENABLED=1 CC=x86_64-w64-mingw32-gcc go build $(GOFLAGS_TAGS) -ldflags "-X main.Version=$(VERSION)" -o bin/openmaintenance-$(VERSION).exe .
	cp backend/bin/openmaintenance-$(VERSION).exe backend/bin/openmaintenance.exe

build-backend: build-backend-linux-amd64

# mattn/go-sqlite3 needs cgo: a binary built without it compiles a stub that
# refuses to open any database at startup. Fail when BIN was built that way.
check-cgo:
	@test -n "$(BIN)" || { echo "usage: make check-cgo BIN=<binary>"; exit 1; }
	@info=$$(go version -m "$(BIN)") || { echo "$(BIN): cannot read its Go build info"; exit 1; }; \
	printf '%s\n' "$$info" | grep -qE '^[[:space:]]+build[[:space:]]+CGO_ENABLED=1$$' || { \
		echo "$(BIN) was built with CGO_ENABLED=0: go-sqlite3 will not work"; \
		exit 1; \
	}
	@echo "$(BIN): built with cgo"

# Starts BIN on loopback with a throwaway directory and asks it for its
# version. For binaries the machine can run: not the Windows one on Linux.
smoke-test:
	@test -n "$(BIN)" || { echo "usage: make smoke-test BIN=<binary>"; exit 1; }
	scripts/smoke-test.sh "$(BIN)"

build-frontend:
	cd frontend && pnpm run build

copy-frontend:
	rm -rf backend/static
	cp -r frontend/dist backend/static

build: build-frontend copy-frontend build-backend

# The main package embeds backend/static (//go:embed), so anything that
# compiles it — go build, go vet, go test ./... — needs that directory to hold
# at least one file. It is a build artifact (see copy-frontend) and is absent
# from a fresh clone or CI checkout, so drop in a placeholder when
# backend/static has no index.html.
static-placeholder:
	@if [ ! -f backend/static/index.html ]; then \
		mkdir -p backend/static; \
		echo '<!doctype html><title>OpenMaintenance</title>' > backend/static/index.html; \
	fi

# ./... rather than ./tests/... so in-package tests (e.g. internal/updater)
# actually run.
test-backend: static-placeholder
	cd backend && go test $(GOFLAGS_TAGS) ./...

vet-backend: static-placeholder
	cd backend && go vet $(GOFLAGS_TAGS) ./...

fmt-check-backend:
	@unformatted=$$(gofmt -l backend) || exit 1; \
	if [ -n "$$unformatted" ]; then \
		echo "These files are not gofmt-formatted (run: gofmt -w <file>):"; \
		echo "$$unformatted"; \
		exit 1; \
	fi

# Populate a *running* backend with a realistic demo dataset (overdue /
# incomplete / due-soon / OK statuses). Start the backend first. Override the target with
# OM_BASE_URL=http://host:port for a remote instance.
seed:
	cd backend && go run $(GOFLAGS_TAGS) ./cmd/seed

dev:
	@echo "Starting backend on :3001 and frontend on :5173 ..."
	cd backend && go run $(GOFLAGS_TAGS) . &
	cd frontend && pnpm dev --host

# Dependency checks (#232), the same commands as CI. A finding fails them
# unless .github/vulnerability-waivers.txt waives its advisory.
vulncheck:
	cd backend && go run $(GOFLAGS_TAGS) ./cmd/vulncheck

audit-frontend:
	cd frontend && node scripts/audit-check.mjs

# Fails when a tracked Markdown file names a file, a heading, a make target or a
# pnpm script that does not exist (#301).
check-docs:
	node frontend/scripts/docs-check.mjs
