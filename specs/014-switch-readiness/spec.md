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

Open: limits per project; creation time and memory; a realtime subscription end to end; recovery
after a reboot; upgrade with a way back; direct database connection; own domain with TLS.

## 5. The switch

Open.

## Before paying clients

Second factor, second host or a written recovery plan, load test, audit log review.
