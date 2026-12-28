#!/bin/sh
# Rebuild one project from a restored vault snapshot.
#
#   restic -r <repository> restore latest --target /restore
#   scripts/vault-restore-project.sh /restore <slug> <new project dir> [name]
#
# Run as root, where `docker compose`, GNU tar and the directory paths are the Docker host's (the
# panel image works, with the socket and both directories mounted at the same paths). `name`
# renames the copy so that it can run next to the original; leave it out on a new machine.
# It starts the database, Auth, the data API and storage. It never touches an existing directory.
#
# Point in time: also restore the newest `wal` snapshot into the same place
# (`restic restore latest --tag wal --target /restore`) and set RECOVER_TO='2026-01-31 14:05:00+00'.
set -eu

restored=$1 slug=$2 target=$3 name=${4:-$2}
source_dir="$restored/data/projects/$slug"
copy="$restored/data/vault-staging/projects/$slug"
data=/data/projects

[ -d "$source_dir" ] || { echo "no project $slug in this snapshot" >&2; exit 1; }
[ ! -e "$target" ] || { echo "$target already exists" >&2; exit 1; }
if docker ps -a --format '{{.Names}}' | grep -qx "$name-db"; then
  echo "a container named $name-db already exists" >&2
  exit 1
fi

mkdir -p "$target"
tar --xattrs --xattrs-include='user.*' -C "$source_dir" -cf - . |
  tar --xattrs --xattrs-include='user.*' -C "$target" -xf -
compose="$target/docker"
[ "$name" = "$slug" ] || sed -i "s/$slug/$name/g" "$compose/docker-compose.yml"

# A project that was stopped has no physical copy: its data directory is already in the snapshot.
if [ -f "$copy/base.tar" ]; then
  rm -rf "$compose/volumes/db/data"
  mkdir -p "$compose/volumes/db/data"
  tar -C "$compose/volumes/db/data" -xf "$copy/base.tar"
  uid=$(docker run --rm --entrypoint id "$(sed -n '/^  db:/,/image:/s/.*image: *//p' "$compose/docker-compose.yml")" -u postgres)
  if [ -n "${RECOVER_TO:-}" ]; then
    [ -d "$restored/data/wal/$slug" ] || { echo "no write-ahead log for $slug" >&2; exit 1; }
    cp -r "$restored/data/wal/$slug" "$compose/volumes/db/data/wal_replay"
    touch "$compose/volumes/db/data/recovery.signal"
    cat >>"$compose/volumes/db/data/postgresql.auto.conf" <<EOF
restore_command = 'cp /var/lib/postgresql/data/wal_replay/%f %p 2>/dev/null || cp /var/lib/postgresql/data/wal_replay/%f.partial %p'
recovery_target_time = '$RECOVER_TO'
recovery_target_action = 'promote'
EOF
  fi
  chown -R "$uid" "$compose/volumes/db/data"
  chmod 700 "$compose/volumes/db/data"
fi

# The database's own keys (pgsodium), also saved for projects that were stopped.
if [ -f "$copy/db-config.tar" ]; then
  docker volume create --label "com.docker.compose.project=$name" \
    --label com.docker.compose.volume=db-config "${name}_db-config" >/dev/null
  docker run --rm -i -v "${name}_db-config:/to" --entrypoint tar \
    "$(sed -n '/^  db:/,/image:/s/.*image: *//p' "$compose/docker-compose.yml")" \
    -C /to -xf - <"$copy/db-config.tar"
fi

# NO_START: put the files in place only, for a project that was not running.
[ -z "${NO_START:-}" ] || exit 0

cd "$compose"
# Not every project has every service.
docker compose -p "$name" up -d $(docker compose -p "$name" config --services | grep -xE 'db|auth|rest|storage|imgproxy')
