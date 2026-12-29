# 014 Switch readiness

Ready to switch a real application over means every point below is proven by a real run, with the
result recorded. Steps are finished in order.

## 1. Security

Proven 2026-12-28: see "Verified isolation" in [012](../012-tenancy-security-hardening/spec.md).

## 2. Backups that survive the loss of the host

| Point | State | Proof, 2026-12-28 |
|---|---|---|
| Encrypted project database, sign-in data and files | proven | project rebuilt from the vault alone: existing password signs in, stored file opens |
| Panel database, roles and project secrets | proven | same rows in the rebuilt panel |
| Whole platform on a second machine | proven | virtual machine with its own Docker, from vault and key only, about 5.5 minutes: panel owner and a project user sign in with existing passwords, file opens, data API answers |
| Point-in-time recovery | proven | restored to a chosen moment, also one after a database restart |
| Remote repository | proven against a throwaway S3 server | restored files identical to the local ones |
| **Copy outside the host** | **open** | waits for the owner's choice of target and a copy of the vault key |

After a database restart the log receiver is replaced at the next scheduler pass (15 minutes); the
slot holds the log meanwhile. Details: [docs/backups.md](../../docs/backups.md).

## 3. Knowing when it breaks

| Point | State | Proof, 2026-12-28 |
|---|---|---|
| Checks per project and for the host | proven | stopped a service of a throwaway project: one message per fault, none repeated, one when over |
| **Sending the message** | **open** | dry run; waits for the owner's address and approval |
| **Noticing that the host is down** | **open** | needs a check from outside; owner's decision |
| Realtime of the affected project | proven | a channel join succeeds; data API, sign-in, storage and Studio unchanged, database not restarted |
| New projects not born that way | proven | the password repair covers `supabase_admin`, runs on deploy and before added services start, and writes to the audit log |

Cause of the realtime fault: that database kept another password than the project's configuration
for `supabase_admin`; an earlier repair realigned only `postgres`, and realtime, added later, was
the first to use the other role. Details: [docs/alerts.md](../../docs/alerts.md).

Audit log gap: the repair of `project101` was run once from the host, shortly before 2026-12-28 15:27 UTC,
before the panel release that records such repairs was deployed. It changed the `supabase_admin`
password to the already configured one and has no audit-log row.

## 4. Running it

| Point | State | Proof, 2026-12-28, on throwaway projects |
|---|---|---|
| Creation time and memory | measured | 54 s until healthy, 48 s more for storage, realtime and functions; idle about 420 MB, 830 MB with all services |
| Realtime subscription | proven | row changes arrive through the gateway; an anonymous listener gets only the rows its access rule allows |
| Limits per project | proven for new projects | memory and CPU caps; under 67 clients plus three large sorts no process was killed |
| Reboot | proven in a virtual machine | rebuilt platform rebooted: 25 containers back in the same states, sign-in, file and data API work |
| Upgrade with a way back | proven | older versions and back; a version that fails its health check is reverted by itself, data intact |
| Limits on existing projects | proven | the three test projects, one at a time: recreated once, image versions unchanged, sign-in, data API, stored file, Studio, realtime row events and log stream as before; nothing above 40 % of its cap at rest |
| Direct database connection | proven on loopback | shared pooler, `postgres.<project>`: session mode with verified TLS from psql and Node, named prepared statements; plaintext and another project's password refused; unreachable from a project's containers |
| **Upgrade to a version newer than today's core** | **open** | only older-and-back and two failing versions are tested; prove on a throwaway when the core next moves |
| **Database cap settable per project** | **open** | 2 GB may be too small for a large application; decide from its real load before the switch |
| **Direct database from outside the host** | **open** | needs the owner's yes, a real certificate, and a pool size decided from real load (now 15 per project) |
| **Own domain with TLS** | **open** | name choice and DNS are the owner's |

What the database cap costs: a query that needs more than the cap has processes killed, the project
refuses connections for about 20 seconds and recovers by itself. The alert checks report it.

Upgrade (`POST /api/projects/{id}/upgrade`, panel owner) takes a vault copy first. What it cannot
undo: schema changes a newer auth, storage or realtime made in the database stay after going back;
if the older version cannot work with them, restore from that copy. A database major upgrade is
refused. The reboot proof covers the platform's own containers, not Coolify or the reverse proxy.

## 5. The switch

Open.

## Before paying clients

Second factor, second host or a written recovery plan, load test, audit log review.

**Copy outside the host: postponed by the owner on 2026-12-29, still open.** Backups stay local until then.

**Upgrade to newer than the core, 2026-12-29:** a throwaway project's auth service went from v2.196.0 to
v2.200.0 through the upgrade route: healthy, no rollback, users and custom providers kept, browser sign-in works.

## 6. Moving an application (step 5)

Tool `scripts/move/move.py`, how to use it in `docs/move.md`. Rehearsed on 2026-12-28 with invented data:
two throwaway projects, the old side reached like a hosted one (`postgres` over TLS through the pooler),
53 tables, 155 000 rows (174 MB), 400 users, 220 files.

| Proven | Result |
|---|---|
| Move, verify, use the new side, move back | all checks pass on each side; rows and files identical |
| Writes made after the switch | carried back |
| Frozen side | writes, sign-ins and uploads refused; writable again after unfreeze |
| Downtime, freeze to verified, same host | 1 min 40 s to 2 min 30 s each way, over several runs |

Not proven: a real hosted source (rights of its `postgres` role, copy over the internet), real OAuth
round trips, custom sign-in providers.

Found and fixed by the rehearsal: a project's `postgres` could not `create schema`; unfreezing must not
need table ownership; a vault secret's id is part of its encryption; emptying `public` must not hand back
revoked access.

### A change inside project databases, and its undo

A deploy now runs `grant create on database <db> to postgres, dashboard_user`, as hosted Supabase has it.
New projects get it at once. Applied on 2026-12-28 to the three existing test projects, one at a time, each
checked by creating a schema as `postgres` in a rolled-back transaction. Undo, as `supabase_admin`:
`revoke create on database <db> from postgres, dashboard_user;`
