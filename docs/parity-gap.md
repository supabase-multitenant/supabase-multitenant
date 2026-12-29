# Parity with Supabase Cloud — feature list

Cloud features as documented at <https://supabase.com/docs> on 2026-12-29, against this deployment.

**Works** = run against the deployed panel on 2026-12-29 on a throwaway project unless a date or spec says
otherwise. **Partly** = some of it works. **Missing** = not there. **Not checked** = believed present,
not run, so it does not count yet.

A gap is closed only when the panel does it and the result is observable from a browser. Today's run was
through APIs and containers; the browser walk is a separate step.

## Auth

| Feature | State | What was run or seen |
|---|---|---|
| Email + password, admin create user | Works | sign-in 200 |
| Magic link, email OTP | Works | link generated and its code verified (no mail sent) |
| SMTP per project | Partly | settings page fields reach the service; new projects get the platform's; no mail sent today |
| Email templates and subjects | Works | the six sign-in mails, in Configure and by API; delivery seen in the test VM 2026-12-29. Security notification mails (password changed and the like): not offered |
| Social providers in the panel | Works | every provider the auth service knows, with callback URL and copy button; walked in a browser 2026-12-29. No real provider round trip (needs the app owner's own provider apps) |
| Sign in with Claude | Works | a custom OIDC preset, as Cloud's own guide does it; reaches Anthropic's sign-in page. No round trip without the owner's Claude OAuth app |
| Custom OAuth / OIDC providers | Works | add, edit, turn off and on, remove; Claude preset; sign-in proven against a throwaway OIDC server, same user after an edit |
| Redirect URL allow list | Works | URL configuration card; listed address accepted, foreign one falls back to the site URL |
| Anonymous sign-in | Missing | `anonymous_provider_disabled`, no switch |
| Phone sign-in, SMS providers | Missing | no provider settings |
| MFA: TOTP | Works | factor enrolled |
| MFA: phone | Missing | `mfa_phone_enroll_not_enabled` |
| Passkeys (experimental on Cloud) | Missing | `passkey_disabled`; upstream has a self-hosted setup |
| SAML SSO | Missing | `saml_enabled: false`; upstream has a self-hosted setup |
| Supabase as an OAuth 2.1 server | Missing | `feature_disabled`; upstream has a self-hosted setup |
| Web3 sign-in | Missing | `web3_provider_disabled` |
| Third-party auth (Clerk, Firebase, Auth0, Cognito, WorkOS) | Missing | no settings; empty key set |
| Auth hooks | Missing | no settings |
| Rate limits, session lifetimes, password rules, CAPTCHA | Missing | no settings (token lifetime is settable) |

## API keys and data API

| Feature | State | What was run or seen |
|---|---|---|
| REST API | Works | read through the gateway |
| `anon` / `service_role` keys, rotation | Partly | keys work; rotation route exists, not run today |
| `sb_publishable_…` / `sb_secret_…` keys (Cloud deprecates the old ones early 2027) | Works | new projects start with them; existing ones turn them on in Configure; replace, remove, create. One of each per project (Cloud allows several). Proven in the test VM 2026-12-29; no live project switched yet |
| JWT signing keys (asymmetric, JWKS) | Partly | ES256, published at the JWKS URL; sessions from before stay valid. Turn on for an existing live project: proven in the VM only |
| Rotate the signing key without signing everyone out (standby, rotate, revoke) | Missing | real apps use it on Cloud; with step 8 |
| Several secret keys per project | Missing | one of each kind today; with step 8 |
| GraphQL | Partly | endpoint answers; `pg_graphql` must be enabled per project; no query run after enabling |

## Database

| Feature | State | What was run or seen |
|---|---|---|
| Table editor, SQL editor, roles, row rules (Studio) | Not checked | Studio is served per project; browser walk pending |
| Advisors (security, performance) | Not checked | Studio |
| Extensions | Works | 24 of Cloud's common ones install; `plv8`, `timescaledb` are not in the Postgres 17 image |
| Cron (`pg_cron`) | Works | new projects; older ones turn it on in Configure (database restarts). Job created and run from Studio in the test VM 2026-12-29. No live project switched |
| Queues (`pgmq`) | Partly | create and send work in SQL; exposing them over the API not run |
| Database webhooks | Works | delivery seen on a new project 2026-12-29. Projects created earlier queue calls and never send them until scheduled jobs are turned on for them |
| Vault | Works | secret created as `postgres` |
| Migrations with the official CLI | Works | `supabase db push` and `migration list --db-url`, CLI 3.8.0, from this host |
| Pooler, session and transaction mode | Partly | TLS, on this host only (owner's limit); named prepared statements fail in transaction mode (spec 014) |
| Direct connection from outside | Missing | no public port (owner's decision), [#164](https://github.com/supabase-multitenant/supabase-multitenant/issues/164) |
| Postgres settings, network restrictions, SSL enforcement | Missing | [#157](https://github.com/supabase-multitenant/supabase-multitenant/issues/157) |

## Storage

| Feature | State | What was run or seen |
|---|---|---|
| Buckets, upload, public and signed URLs, row rules | Works | upload and signed URL 200; rules proven in spec 014 |
| Image transformations | Works | resized PNG returned |
| Resumable upload (TUS) | Partly | upload created (201); not completed |
| S3 protocol | Missing | no S3 access keys configured |
| Object versioning, lifecycle rules | Not checked | |
| Vector and analytics buckets (alpha on Cloud) | Missing | |
| CDN | Not possible | one server, no edge network; a third-party CDN in front would be an outside account |

## Realtime

| Feature | State | What was run or seen |
|---|---|---|
| Database changes, broadcast, presence | Works | all three received by supabase-js |
| Private channels (authorization), limits settings | Not checked | |

## Edge Functions

| Feature | State | What was run or seen |
|---|---|---|
| Invoke | **Partly** | the default function of a new project answers 401: it wants the new keys, which are empty |
| Deploy and edit in the panel, secrets | Not checked | page exists |
| Logs | Works | panel logs, per service (issue #151) |
| Deploy with the official CLI | Missing | needs the Management API |
| Schedules | Works | `pg_cron` + `pg_net` calling a function, set up with SQL or Studio → Cron |
| Regional invocation | Not possible | one region |

## Platform

| Feature | State | What was run or seen |
|---|---|---|
| Organizations, members, roles, custom roles | Works | in the panel; role matrix in tests |
| Access tokens | Works | platform API used for this run |
| Backups: daily, now, download, restore, import | Works | issue #127 acceptance run |
| Point-in-time recovery | Partly | proven from the command line (spec 014); nothing to click |
| Copy of backups outside the host | Postponed | owner, 2026-12-29 |
| Pause and resume | Partly | works; a paused host does not say it is paused, [#126](https://github.com/supabase-multitenant/supabase-multitenant/issues/126) |
| Logs explorer | Partly | panel page with service, severity, search; no Studio explorer, no log drains |
| Usage and reports | Partly | panel usage page; no history graphs, no metrics endpoint |
| Compute size per project | Missing | fixed caps at creation; upgrade route changes them, no page |
| Version upgrade | Partly | route with automatic rollback (spec 014), no page |
| Custom domains | Not checked | page exists; needs a real domain |
| Audit log | Partly | recorded and served by API, [#159](https://github.com/supabase-multitenant/supabase-multitenant/issues/159) |
| Panel sign-in: MFA, SAML | Missing | password, Google, GitHub |
| Management API (`api.supabase.com` compatible) | Missing | our `/api/platform` has its own shape |
| MCP server | Partly | Studio's `/api/mcp` lists tools inside the project network; no way in from outside |
| Branching | Missing | [#158](https://github.com/supabase-multitenant/supabase-multitenant/issues/158) |
| Read replicas | Missing | on one server a replica shares the same disk and CPUs: no protection, little speed |
| Billing, plans, multiple regions | Out of scope | self-hosted, one host |

## Order of work

1. OAuth: every provider settable, redirect URL list, callback shown, custom OIDC proven end to end.
2. New API keys and JWT signing keys (also repairs the default function).
3. `pg_cron`, then function schedules.
4. Auth settings: anonymous, phone and SMS, templates, hooks, rate limits, sessions, passwords, CAPTCHA.
5. Panel pages: point-in-time restore, compute size per project, usage against caps, log search gaps.
6. Database settings; webhooks, queues and GraphQL proven or fixed.
7. Storage S3 keys, resumable upload completed.
8. Passkeys, OAuth server, SAML, third-party auth, signing key rotation without sign-out, several secret keys.
9. CLI and MCP: the part of the Management API they need.
10. Branching.

## Moving from a hosted project

`scripts/move/move.py` moves database, users, sessions and files, see [move.md](move.md) and
`specs/014-switch-readiness/spec.md` section 6. Proven with invented data only. Still open there: no export
bundle with a manifest (#90), sign-in providers and the JWT secret are not carried (#92), a signed URL on
a moved file not run (#93), edge functions not carried (#94), no row event on a moved table (#96).

## Found on a fresh install (test VM, 2026-12-29), open

- Nothing creates the shared gateway on a new machine, and Envoy crash-loops without a config, so the
  first project cannot be routed until both are done by hand (`docs/project-birth.md` §9).
- `docker-compose.yml` does not pass `SHARED_GATEWAY_BASIC_AUTH` to the panel.
- "Manage Project" lists `localhost` addresses and shows the database password in clear.
