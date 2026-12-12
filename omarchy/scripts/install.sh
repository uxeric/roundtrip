#!/usr/bin/env bash
# Install Roundtrip as an Omarchy plugin:
#   1. a systemd user unit that runs server.js from this project folder on
#      port 29417, started at boot (linger is on) and restarted if it dies;
#   2. the eric.roundtrip shell plugin (service + bar widget), copied into
#      ~/.config/omarchy/plugins. The shell's watcher does not follow
#      symlinks, so it is a real copy. Rerun this after editing the QML.
set -euo pipefail

omarchy_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
project="$(cd "$omarchy_dir/.." && pwd)"
id="eric.roundtrip"
port=29417
config="${XDG_CONFIG_HOME:-$HOME/.config}"
dest="$config/omarchy/plugins/$id"
unit_dir="$config/systemd/user"
unit="eric-roundtrip.service"
state="${XDG_STATE_HOME:-$HOME/.local/state}/roundtrip"

if [[ -L "$dest" ]]; then
  echo "roundtrip: $dest is a symlink; replace it with a real directory" >&2
  exit 1
fi

mkdir -p "$unit_dir" "$state"

cat > "$unit_dir/$unit" << UNIT
[Unit]
Description=Roundtrip network map (http://127.0.0.1:$port)
RequiresMountsFor=$project

[Service]
Type=simple
WorkingDirectory=$project
Environment=PORT=$port
Environment=HOST=127.0.0.1
# Node comes from mise; the rest (nmap, ip, ss, tailscale, docker) from /usr/bin.
Environment=PATH=%h/.local/share/mise/shims:%h/.local/bin:/usr/local/bin:/usr/bin
ExecStart=%h/.local/share/mise/shims/node server.js
Restart=on-failure
RestartSec=5
StandardOutput=journal
StandardError=journal

[Install]
WantedBy=default.target
UNIT

systemctl --user daemon-reload
systemctl --user enable "$unit"
systemctl --user restart "$unit"

ready=0
for _ in $(seq 1 40); do
  if curl -sf -m 1 "http://127.0.0.1:$port/api/summary" >/dev/null; then ready=1; break; fi
  sleep 0.25
done
if [[ $ready -ne 1 ]]; then
  echo "roundtrip: server did not answer on 127.0.0.1:$port" >&2
  echo "roundtrip: journalctl --user -u $unit -n 40 --no-pager" >&2
  exit 1
fi
echo "roundtrip: server answering on http://127.0.0.1:$port"

# Stage outside the plugins folder: a sibling folder there loads as a plugin.
stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT
install -m 0644 "$omarchy_dir/manifest.json" "$omarchy_dir/Service.qml" "$omarchy_dir/BarWidget.qml" "$stage/"
mkdir -p "$stage/i18n"
install -m 0644 "$omarchy_dir"/i18n/*.json "$stage/i18n/"
omarchy plugin validate "$stage"

mkdir -p "$dest/i18n"
install -m 0644 "$stage"/*.qml "$stage/manifest.json" "$dest/"
install -m 0644 "$stage"/i18n/*.json "$dest/i18n/"

omarchy-shell shell rescanPlugins || true

found=0
for _ in $(seq 1 15); do
  if omarchy plugin list --json | jq -e --arg id "$id" '.[] | select(.id == $id)' >/dev/null; then found=1; break; fi
  sleep 0.4
done
if [[ $found -ne 1 ]]; then
  echo "roundtrip: the shell has not discovered $id yet; run omarchy-shell shell rescanPlugins and rerun" >&2
  exit 1
fi

if omarchy plugin list --json | jq -e --arg id "$id" '.[] | select(.id == $id and .enabled == true)' >/dev/null; then
  echo "roundtrip: $id already enabled"
else
  omarchy plugin enable "$id" right
fi
