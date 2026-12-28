# Moving an application to this platform, and back

`scripts/move/move.py` moves one application's database and files between two Supabase-shaped projects,
for example from a hosted project to one here. Run it with `--help` for the config format.

| Step | Command |
|---|---|
| Look before touching anything | `preflight` |
| Stop writes on the old side | `freeze` |
| Copy | `copy` |
| Compare rows and files | `verify` |
| Way back | `freeze --reverse`, `copy --reverse`, `verify --reverse`, `unfreeze` |

`copy` replaces what is on the receiving side. It carries: your schemas, row rules, functions, grants,
triggers and policies on the sign-in and storage tables, users with password hashes, identities and
sessions, files, realtime publications and vault secrets.

Not carried, set up by hand: sign-in providers and their secrets, SMTP and email templates, redirect
addresses, edge functions, scheduled jobs.

Things an application has to handle:

- The new project has new API keys, and a new address unless you keep a hostname of your own.
- supabase-js names the stored session after the first label of the host. Before the switch, pin it to
  **today's** name, `sb-<first label of the old host>-auth-token` (`storageKey`, and `cookieOptions.name`
  for server clients). A new name of your own signs everyone out just the same.
- Access tokens already issued are refused until refreshed.
- Set `"rewrite_urls": true` if your tables hold full file addresses.

## Rehearse first

`scripts/move/rehearse.py` fills a throwaway project with invented data (`seed`) and then uses either
side the way an application would (`check`): old passwords and sessions, row rules, revoked tables,
files, triggers, vault, stored addresses. Never point it at real data.

A rehearsal with a **copy of real data** (only with the data owner's yes) goes into a project that cannot
send mail or call out: SMTP emptied (new projects get the platform's), no auth hooks, no edge functions,
no `pg_net`, no sign-in providers.
