#!/usr/bin/env bash
# Serve 1% better on http://localhost:$PORT and open it in the default browser.
# Usage: ./start.sh            (port 8000)
#        PORT=8123 ./start.sh
# Stop the server with Ctrl+C. If it is already running, the page is just opened.
set -euo pipefail

PORT="${PORT:-8000}"
URL="http://localhost:${PORT}/"
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# Exit 0 if this app is being served on $PORT.
is_up() {
  python3 - "$PORT" <<'EOF' 2>/dev/null
import sys, urllib.request
try:
    with urllib.request.urlopen(f"http://127.0.0.1:{sys.argv[1]}/manifest.webmanifest", timeout=1) as r:
        sys.exit(0 if "1% better".encode() in r.read() else 1)
except Exception:
    sys.exit(1)
EOF
}

open_page() {
  if command -v xdg-open >/dev/null; then xdg-open "$URL" >/dev/null 2>&1 &
  else echo "Open $URL in your browser."; fi
}

if is_up; then
  echo "1% better is already running at $URL"
  open_page
  exit 0
fi

if python3 -c "import socket,sys; s=socket.socket(); sys.exit(s.connect_ex(('127.0.0.1', int(sys.argv[1]))) != 0)" "$PORT"; then
  echo "Port $PORT is used by another program. Try: PORT=8123 $0" >&2
  exit 1
fi

# Only this machine can reach it (127.0.0.1), not others on your network.
python3 -m http.server "$PORT" --bind 127.0.0.1 --directory "$DIR" >/dev/null 2>&1 &
SERVER=$!
trap 'kill "$SERVER" 2>/dev/null; echo; echo "Server stopped."' EXIT INT TERM

for _ in $(seq 1 50); do is_up && break; sleep 0.1; done
if ! is_up; then echo "The server did not start." >&2; exit 1; fi

echo "1% better is running at $URL — press Ctrl+C to stop."
open_page
wait "$SERVER"
