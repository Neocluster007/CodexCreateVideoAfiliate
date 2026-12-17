#!/usr/bin/env bash
# Ubuntu user session only. Keep the server and queue independent of the terminal.
set -euo pipefail
cd "$(dirname "$0")"
unit=ai-content-factory.service
if systemctl --user is-active --quiet "$unit"; then
  echo "AI Content Factory is already running at http://127.0.0.1:8765/"
  exit 0
fi
if curl --max-time 2 -fs http://127.0.0.1:8765/ >/dev/null; then
  echo "Port 8765 is already serving HTTP outside $unit. No second server started." >&2
  exit 1
fi
options=()
for key in PATH DISPLAY XAUTHORITY WAYLAND_DISPLAY XDG_RUNTIME_DIR CODEX_HOME AICF_DATA AICF_CODEX; do
  if [[ -n "${!key:-}" ]]; then
    options+=("--setenv=$key=${!key}")
  fi
done
systemd-run --user --collect --unit="$unit" --working-directory="$PWD" \
  "${options[@]}" /bin/bash "$PWD/start.sh"
for attempt in {1..90}; do
  if ! systemctl --user is-active --quiet "$unit"; then break; fi
  if curl --max-time 2 -fs http://127.0.0.1:8765/ >/dev/null && systemctl --user is-active --quiet "$unit"; then
    echo "AI Content Factory  http://127.0.0.1:8765/"
    exit 0
  fi
  sleep 1
done
echo "Check logs with journalctl --user -u $unit -n 40" >&2
exit 1
