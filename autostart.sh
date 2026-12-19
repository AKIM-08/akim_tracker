#!/usr/bin/env bash
# Start the 1% better server automatically when you log in (systemd user service).
# Usage: ./autostart.sh          turn on (and start it now)
#        ./autostart.sh off      turn off (and stop it now)
#        ./autostart.sh status   show whether it is running
# Port: 8000, or PORT=8123 ./autostart.sh
set -euo pipefail

NAME="one-percent-better"
PORT="${PORT:-8000}"
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
UNIT_DIR="$HOME/.config/systemd/user"
UNIT="$UNIT_DIR/$NAME.service"

# Inside a Flatpak (e.g. the VS Code terminal) systemctl lives on the host.
host() { if [ -f /.flatpak-info ]; then flatpak-spawn --host "$@"; else "$@"; fi; }

case "${1:-on}" in
  on)
    mkdir -p "$UNIT_DIR"
    cat > "$UNIT" <<EOF
[Unit]
Description=1%% better (local web app on http://localhost:$PORT)

[Service]
ExecStart=/usr/bin/env python3 -m http.server $PORT --bind 127.0.0.1 --directory "$DIR"
Restart=on-failure
RestartSec=3

[Install]
WantedBy=default.target
EOF
    host systemctl --user daemon-reload
    host systemctl --user enable "$NAME.service"
    echo "On: 1% better starts when you log in, at http://localhost:$PORT/"
    if python3 -c "import socket,sys; s=socket.socket(); sys.exit(s.connect_ex(('127.0.0.1', $PORT)) != 0)" \
       && ! host systemctl --user is-active --quiet "$NAME.service"; then
      echo "Port $PORT is busy right now (maybe ./start.sh). Stop it and run this again to start the service now."
    else
      host systemctl --user restart "$NAME.service"
      echo "Running now."
    fi
    ;;
  off)
    host systemctl --user disable --now "$NAME.service" 2>/dev/null || true
    rm -f "$UNIT"
    host systemctl --user daemon-reload
    echo "Off: it no longer starts when you log in."
    ;;
  status)
    host systemctl --user status "$NAME.service" --no-pager || true
    ;;
  *) echo "Usage: $0 [on|off|status]" >&2; exit 1 ;;
esac
