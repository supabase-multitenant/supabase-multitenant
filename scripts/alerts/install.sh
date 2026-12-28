#!/bin/sh
# Install the checks as a user timer on the host (needs docker access and lingering enabled).
#   SBMT_PANEL_URL=https://panel.example.com scripts/alerts/install.sh
# Undo: systemctl --user disable --now sbmt-alerts.timer, then remove the files listed below.
set -eu
src=$(cd "$(dirname "$0")" && pwd)
home="$HOME/.local/share/sbmt-alerts"
units="$HOME/.config/systemd/user"
mkdir -p "$home" "$units"
chmod 700 "$home"
printf 'SBMT_PANEL_URL=%s\n' "${SBMT_PANEL_URL:?set SBMT_PANEL_URL}" >"$home/env"
cp "$src/alert-check.py" "$home/"
cp "$src/sbmt-alerts.service" "$src/sbmt-alerts.timer" "$units/"
systemctl --user daemon-reload
systemctl --user enable --now sbmt-alerts.timer
