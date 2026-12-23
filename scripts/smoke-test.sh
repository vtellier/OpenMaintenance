#!/usr/bin/env bash
# Starts a built binary and calls GET /api/version, the one route that answers
# without a session. Used by the pipeline (#12, #20) on every build its runner
# can execute: linux-amd64, linux-arm64 and darwin-arm64.
#
#   scripts/smoke-test.sh <binary> [port]      (or: make smoke-test BIN=<binary>)
#
# The binary reads config.yaml from its own directory, so it is copied into a
# throwaway directory with a config of its own: loopback only (without a host,
# an install with no account refuses to start, #228), no backups, its own
# database. The binary is stopped by PID, and the directory deleted, on exit.
# Fails when the binary exits early, does not answer within 30 s, or answers
# anything but 2xx with a version.
#
# Portable to the macOS runner: bash 3.2, BSD mktemp, no GNU-only options.
set -euo pipefail

bin=${1:-}
port=${2:-${OM_SMOKE_PORT:-3299}}
url="http://127.0.0.1:$port"

fail() {
  echo "smoke-test: $*" >&2
  exit 1
}

[ -n "$bin" ] || fail "usage: scripts/smoke-test.sh <binary> [port]"
[ -f "$bin" ] || fail "$bin: no such file"

if (exec 3<>"/dev/tcp/127.0.0.1/$port") 2>/dev/null; then
  fail "something already listens on port $port; pass another port"
fi

run_dir=$(mktemp -d "${TMPDIR:-/tmp}/om-smoke.XXXXXX")
pid=
stop() {
  if [ -n "$pid" ]; then
    kill "$pid" 2>/dev/null || true
    wait "$pid" 2>/dev/null || true
  fi
  rm -rf "$run_dir"
}
trap stop EXIT
trap 'exit 130' INT TERM

cp -L "$bin" "$run_dir/openmaintenance"
chmod +x "$run_dir/openmaintenance"
cat >"$run_dir/config.yaml" <<CONFIG
# Written by scripts/smoke-test.sh for one run.
server:
  host: 127.0.0.1
  port: $port
database:
  path: ./maintenance.db
backup:
  enabled: false
  path: ./backups
  keep: 0
CONFIG

"$run_dir/openmaintenance" >"$run_dir/server.log" 2>&1 &
pid=$!

answer=
for _ in $(seq 1 150); do
  if ! kill -0 "$pid" 2>/dev/null; then
    cat "$run_dir/server.log" >&2 || true
    fail "$bin exited before answering on $url"
  fi
  # -f turns a non-2xx answer into a failure of curl, so it is retried until
  # the deadline, then reported below.
  if answer=$(curl -fsS --max-time 2 "$url/api/version" 2>/dev/null); then
    break
  fi
  answer=
  sleep 0.2
done
if [ -z "$answer" ]; then
  cat "$run_dir/server.log" >&2 || true
  fail "$bin gave no 2xx answer on $url/api/version within 30 s"
fi
case "$answer" in
  *'"version"'*) ;;
  *) fail "$url/api/version answered $answer, which holds no version" ;;
esac
kill -0 "$pid" 2>/dev/null || { cat "$run_dir/server.log" >&2; fail "$bin crashed after answering"; }
echo "smoke-test: $bin answered $answer"
