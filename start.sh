#!/usr/bin/env bash
set -euo pipefail

# morpheFlow launcher for Linux / macOS.
# Runs detached in the background by default and opens http://127.0.0.1:5173.
# Flags: --foreground (stay attached to terminal), --stop (stop a running instance).

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$DIR"

APP_URL="http://127.0.0.1:5173"
SHUTDOWN_URL="http://127.0.0.1:5174/api/system/shutdown"

open_url() {
  local url="$1"
  if [ -n "${MF_NO_BROWSER:-}" ]; then
    return 0
  fi
  if command -v xdg-open >/dev/null 2>&1; then
    xdg-open "$url" >/dev/null 2>&1 &
  elif command -v open >/dev/null 2>&1; then
    open "$url"
  fi
}

notify_error() {
  local msg="$1"
  echo "$msg" >&2
  if [ ! -t 1 ]; then
    if command -v zenity >/dev/null 2>&1; then
      zenity --error --title="morpheFlow" --text="$msg" >/dev/null 2>&1 || true
    elif command -v kdialog >/dev/null 2>&1; then
      kdialog --error "$msg" --title "morpheFlow" >/dev/null 2>&1 || true
    elif command -v osascript >/dev/null 2>&1; then
      osascript -e "display alert \"morpheFlow\" message \"$msg\" as critical" >/dev/null 2>&1 || true
    fi
  fi
}

if [ "${1:-}" = "--stop" ]; then
  if curl -fsS -X POST "$SHUTDOWN_URL" >/dev/null 2>&1; then
    echo "Stopped morpheFlow."
  else
    echo "morpheFlow is not running."
  fi
  exit 0
fi

if curl -fsS --max-time 1 "$APP_URL" >/dev/null 2>&1; then
  open_url "$APP_URL"
  exit 0
fi

if ! command -v node >/dev/null 2>&1; then
  notify_error "Node.js is not installed. Install Node.js 22+ from https://nodejs.org and try again."
  exit 1
fi

mkdir -p logs

if [ ! -d node_modules ]; then
  if [ "${1:-}" = "--foreground" ]; then
    echo "First run: installing dependencies..."
    npm install
  else
    if ! npm install >logs/launcher.log 2>&1; then
      notify_error "First-run npm install failed. Check logs/launcher.log for details."
      exit 1
    fi
  fi
fi

if [ "${1:-}" = "--foreground" ]; then
  (
    for _ in $(seq 1 40); do
      if curl -fsS --max-time 1 "$APP_URL" >/dev/null 2>&1; then
        open_url "$APP_URL"
        exit 0
      fi
      sleep 0.5
    done
  ) &
  echo "Starting morpheFlow at $APP_URL (Ctrl+C to stop)"
  exec npm run dev
fi

nohup npm run dev >>logs/launcher.log 2>&1 </dev/null &
for _ in $(seq 1 40); do
  if curl -fsS --max-time 1 "$APP_URL" >/dev/null 2>&1; then
    open_url "$APP_URL"
    exit 0
  fi
  sleep 0.5
done

notify_error "morpheFlow started in the background, but $APP_URL did not respond in time. Check logs/launcher.log."
exit 1
