# Alerts

`scripts/alerts/alert-check.py` runs on the host every 5 minutes from a systemd user timer, outside
the panel. **It is a dry run**: it writes what it would send to
`~/.local/share/sbmt-alerts/alerts.log` and contains no sending code.

It checks, for each active project: every container, a database query, sign-in, data API, storage
and a realtime channel join. For the platform: panel and its database, shared gateway, containers
that keep restarting, processes killed for lack of memory, disk (85 %), available memory (10 %), a failed or old backup, and for
point-in-time recovery the log stream, the size the slot holds back and the last shipment.

A problem is reported once when seen twice in a row, and once more when it has been gone twice.

It cannot report that the host itself is down. That needs a check from outside, which is not set up.

Install: `SBMT_PANEL_URL=... scripts/alerts/install.sh`. Remove:
`systemctl --user disable --now sbmt-alerts.timer`.
