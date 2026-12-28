#!/bin/sh
# Rebuild the whole platform on a NEW machine from a restored vault snapshot.
#
#   restic -r <repository> restore latest --tag platform --target /restore
#   sudo scripts/vault-restore-platform.sh /restore
#
# Needs Docker with compose, GNU tar, and a checkout of this repository (run from it). Refuses to
# run where /data/projects exists. Afterwards: sign in as the panel owner and call
# POST /api/gateway/sync, then deploy each project once to start its optional services.
set -eu

restored=$(cd "$1" && pwd)
repo=$(cd "$(dirname "$0")/.." && pwd)
secrets="$restored/data/vault-staging/panel/panel.env"
gateway_ip=10.0.2.1
value() { sed -n "s/^$1=//p" "$secrets"; }

[ -f "$secrets" ] || { echo "no panel secrets under $restored" >&2; exit 1; }
[ ! -e /data/projects ] || { echo "/data/projects exists: this is not a new machine" >&2; exit 1; }

# The address the panel uses for the gateway's published ports. It must still exist after a reboot,
# before the gateway starts, so it is a Docker network's own address rather than one added by hand.
ip -4 addr show | grep -q "inet $gateway_ip/" ||
  docker network create --subnet "${gateway_ip%.*}.0/24" --gateway "$gateway_ip" smbt-gateway-address >/dev/null

mkdir -p /data/projects
tar --xattrs --xattrs-include='user.*' -C "$restored/data/shared" -cf - . |
  { mkdir -p /data/shared && tar --xattrs --xattrs-include='user.*' -C /data/shared -xf -; }

[ -f "$restored/data/core/docker/docker-compose.yml" ] || { echo "no core compose files in the snapshot" >&2; exit 1; }
mkdir -p /data/core
cp -a "$restored/data/core/docker" /data/core/docker

for dir in "$restored"/data/projects/*/; do
  slug=$(basename "$dir")
  echo "== project $slug"
  # A deleted project can leave an empty directory behind.
  [ -f "$dir/docker/docker-compose.yml" ] || continue
  # A project that had no database copy was not running, so it is not started now either.
  idle=1
  [ ! -f "$restored/data/vault-staging/projects/$slug/base.tar" ] || idle=
  NO_START=$idle "$repo/scripts/vault-restore-project.sh" "$restored" "$slug" "/data/projects/$slug" ||
    echo "!! $slug did not start; continuing" >&2
done

echo "== panel"
url=$(value DATABASE_URL)
user=$(printf '%s' "$url" | sed -n 's#^postgresql://\([^:]*\):.*#\1#p')
env_file=/data/shared/panel-restore.env
umask 077
{ cat "$secrets"; echo "SERVICE_USER_POSTGRES=$user"; } >"$env_file"
override=/data/shared/panel-restore.compose.yml
cat >"$override" <<EOF
services:
  panel:
    env_file: [$env_file]
    ports: ["127.0.0.1:3000:3000"]
EOF
compose() {
  docker compose -p smbt-panel --env-file "$env_file" -f "$repo/docker-compose.yml" -f "$override" "$@"
}
compose up -d --wait db
# Roles first; "already exists" for the database's main role is expected.
compose exec -T db psql -q -U "$user" -d supabase_multitenant <"$restored/data/vault-staging/panel/roles.sql"
compose exec -T db pg_restore -U "$user" -d supabase_multitenant --clean --if-exists --no-owner \
  <"$restored/data/vault-staging/panel/panel.dump"
compose up -d --build panel

echo "== shared gateway"
docker network inspect supabase-multitenant-network >/dev/null 2>&1 ||
  docker network create supabase-multitenant-network >/dev/null
install -d -o 101 -g 101 -m 700 /data/shared/gateway/admin
docker run -d --name smbt-shared-gateway --restart unless-stopped \
  --network supabase-multitenant-network \
  -v /data/shared/gateway/envoy:/etc/envoy -v /data/shared/gateway/admin:/run/envoy-admin \
  -p "$gateway_ip:11130-11149:8100-8119" \
  envoyproxy/envoy:v1.39.1 --config-path /etc/envoy/envoy.yaml --log-level warn
