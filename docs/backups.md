# Project backups, restore and retention

Self-hosting means owning the durability story. These are the primitives that make a
self-hosted stack safe to put real data in — and that the cloud → self-hosted migration
rides on.

## What is backed up

| Kind | Mechanism | Artifact |
| --- | --- | --- |
| `database` | `pg_dump -Fc` streamed out of the project's `<slug>-db` container | `<slug>_database_<stamp>.dump` |
| `storage` | `tar czf` of the project's storage volume | `<slug>_storage_<stamp>.tar.gz` |

Artifacts live in `<DATA_PATH>/backups/<slug>/` — deliberately **outside** `projects/`, so a
backup survives its project being deleted or re-provisioned. That is also what lets a dump be
restored into a *new* project.

Every artifact records its size and a sha256 in the panel database (`project_backups`).

### Dump scope

The default scope is the **application schema only** (`public`). Platform-managed schemas
(`auth`, `storage`, `realtime`, …) are opt-in via the `schemas` option, because dumping them
into a fresh project clashes with the roles and objects that project's own init scripts
create. For a full platform move, request them explicitly — see #92 (auth migration).

## Retention

Default policy: **keep the 7 most recent backups per kind**.

```ts
DEFAULT_RETENTION = { keep: 7 }            // optionally add maxAgeDays
```

Two rules, either of which prunes: the oldest beyond `keep` are removed, and (if
`maxAgeDays` is set) nothing older than that survives. Retention is applied immediately after
every backup, so a schedule cannot grow without bound.

## Taking a backup

```bash
# the caller must be able to access the project (owner, or org owner/member)
curl -b cookies.txt -X POST \
  https://<panel>/api/projects/<projectId>/backups \
  -H 'Content-Type: application/json' \
  -d '{"kind":"database"}'
```

`kind` is `database` or `storage`. Responses include the file name, size and sha256, plus how
many old backups retention pruned.

Other endpoints:

| Method + path | Purpose |
| --- | --- |
| `GET /api/projects/<id>/backups` | list backups + total footprint |
| `GET /api/projects/<id>/backups/<backupId>` | one backup |
| `DELETE /api/projects/<id>/backups/<backupId>` | remove artifact + record |
| `POST /api/projects/<id>/backups/<backupId>/restore` | restore (see below) |
| `POST /api/system/backups/run` | back up **all** active projects (cron entry point) |

## Restoring

```bash
# restore into a DIFFERENT (fresh) project — the migration path
curl -b cookies.txt -X POST \
  https://<panel>/api/projects/<sourceProjectId>/backups/<backupId>/restore \
  -H 'Content-Type: application/json' \
  -d '{"targetProjectId":"<freshProjectId>"}'
```

Guards (a rejected guard is a `409`, not a server error):

- the backup must be `completed`;
- the target project must be `active`;
- restoring over a target that already has tables in `public` requires `"overwrite": true`;
- a `storage` archive cannot be restored as a database.

Pass `"targetProjectId"` omitted to restore a project **into itself** (disaster recovery);
that needs `overwrite` once the project has data.

## Scheduling

`POST /api/system/backups/run` backs up every `active` project and applies retention. It
accepts either an authenticated panel session or a shared token for unattended callers:

```bash
# on the host, e.g. /etc/cron.d/supabase-multitenant-backups
0 3 * * *  curl -fsS -X POST -H "x-backup-token: $BACKUP_CRON_TOKEN" \
             https://<panel>/api/system/backups/run \
             -H 'Content-Type: application/json' -d '{"includeStorage":true}'
```

Set `BACKUP_CRON_TOKEN` in the panel's environment. Both the token and `includeStorage` are
opt-in — with neither set the endpoint requires a session and backs up databases only.

Failures are isolated per project: one broken project cannot stop the others, and the
response lists the outcome for each (`207` when any failed).

## Restore drill — executed 2026-09-10

Per the ticket, the restore was not assumed but **executed once end to end**, against a
running deployment.

| Step | Result |
| --- | --- |
| Seed the source database | `drill_items`, 250 rows, index, jsonb payload — fingerprint `edf23aa1a1f55c1229550fa3f644e26c` |
| Back up via the API | `playgroundsb1-1788963289601_database_20260910T144247Z.dump`, 6 037 bytes, sha256 recorded |
| Provision a **fresh** project | `drill-restore-164259-1789051379623` — 11 containers, all healthy, all slug-namespaced |
| Confirm the target is empty | `public` tables: **0** |
| Restore via the API | HTTP 200, `tables now: 1`, `restoreCount` incremented, `lastRestoredAt` stamped |
| Verify the data | target fingerprint `edf23aa1a1f55c1229550fa3f644e26c` — **identical**; 250 rows |
| Verify schema objects | `drill_items_label_idx` present |
| Verify sequence state | next insert returned id **251** (not 1) — sequence values survived the restore |

The same run proved two projects can run side by side, which is the precondition for the
migration dry run (#99).

Storage was verified separately: an object placed in the source volume
(`drill-bucket/probe.txt` → `hello-from-drill`) came back out of the archive
`playgroundsb1-…_storage_…tar.gz` byte-identical.

## The platform vault

The per-project dumps above are for undoing a mistake inside a project. They hold the `public`,
`auth` and `storage` schemas and no grants. To rebuild after losing the machine, use the vault
(`src/lib/vault.ts`): one encrypted [restic](https://restic.net) repository, a snapshot every
`BACKUP_INTERVAL_HOURS`, keeping 14 daily and 8 weekly. It holds, for every project, a physical
database copy (`pg_basebackup`) and the database's own keys, the project directory with its secrets
and stored files (with extended attributes), and the panel's database and secrets.

| Setting | Meaning |
| --- | --- |
| `BACKUP_VAULT_REPOSITORY` | any restic repository; default `/data/backup-vault` |
| `BACKUP_VAULT_KEY` | the key; generated into `/data/shared/backup-vault.key` when empty |
| `AWS_*`, `B2_*` | credentials for an S3 or Backblaze repository |

**Keep a copy of the key somewhere else.** It is not inside the vault.

Run one now: `POST /api/system/backups/run` with `{"vault": true}` (panel owner).

### Rebuilding

    restic -r <repository> restore latest --target /restore
    scripts/vault-restore-project.sh /restore <slug> /data/projects/<slug>

The panel: create the database named in `vault-staging/panel/panel.env`, then
`pg_restore --no-owner` `vault-staging/panel/panel.dump` into it and start the panel with those
secrets.

### Changes the vault makes inside a running database

To take a physical copy it adds one line to `/etc/postgresql/pg_hba.conf` (local socket only) and
reloads the configuration; no restart. Undo, per project:

    docker exec <slug>-db sed -i '/^local replication supabase_admin trust$/d' /etc/postgresql/pg_hba.conf
    docker exec <slug>-db psql -U supabase_admin -d postgres -c 'select pg_reload_conf()'

The next snapshot adds it again, so set `BACKUP_SCHEDULER_DISABLED=1` first to make the undo stick.
The line is also gone after the container is recreated.

### Point-in-time recovery

Off until switched on per project:
`POST /api/system/backups/run` with `{"pitr": "<slug>", "enabled": true}` (panel owner). A
`<slug>-walreceiver` container streams the write-ahead log out of the running database; it is
shipped to the vault every `BACKUP_CHECK_MINUTES` (default 15), which is how much can be lost with
the machine. Needs one vault snapshot taken after it was switched on.

It adds a loopback-only replication rule, the slot `smbt_wal` and a 2 GB cap on the log the slot may
hold back. `{"enabled": false}` removes all of them and the container.

To restore to a moment, restore the platform snapshot **and** the newest log snapshot, then run the
script with `RECOVER_TO`:

    restic -r <repository> restore latest --tag platform --target /restore
    restic -r <repository> restore latest --tag wal --target /restore
    RECOVER_TO='2026-01-31 14:05:00+00' scripts/vault-restore-project.sh /restore <slug> <new dir>

### Drills of point-in-time recovery and a remote repository, 2026-12-28

A new project had it switched on, a row written, the time noted, the row deleted and another
written. The copy built from the vault at that time held the first row only. Switching it off left
no rule, slot or container.

Against a throwaway S3-compatible server: snapshot copy and a direct backup, `restic check
--read-data` clean, and the restored platform snapshot identical file for file to the local one.

### Rebuilding the whole platform on a new machine

Needs Docker with compose, GNU tar, restic, a checkout of this repository, the repository address
and the vault key:

    restic -r <repository> restore latest --tag platform --target /restore
    sudo scripts/vault-restore-platform.sh /restore

It brings up each project's database and core services, the panel with its data and secrets, and
the shared gateway, on the machine's own Docker. Then sign in to the panel, call
`POST /api/gateway/sync`, and deploy each project to start its optional services. Public host names,
TLS and DNS are the reverse proxy's job and are not part of it.

### Restore drill, 2026-12-28

A copy of a scratch project was built from the vault alone and run next to the original.

| Check | Result |
| --- | --- |
| Sign in with an existing password | token issued |
| Open a stored file | same bytes, `text/csv` |
| A custom schema, a revoked grant, a publication | all as in the original |
| Users, roles, tables, grants, pgsodium key | identical counts and key |
| Panel database into an empty Postgres | users, organizations, projects, settings counts identical; the only errors were grants to the panel's database role, which the empty server lacked |

## Not covered yet

- **Off-host copy.** The repository is a setting, but no outside target is chosen yet.
- **Point-in-time recovery after a database restart** is handled by code but not yet exercised.
- **A whole-platform rebuild on a second machine**, including the gateway and routes.
- **Alerts** for a failed or missing backup.
