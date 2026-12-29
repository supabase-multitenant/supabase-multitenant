# Parity with Supabase Cloud — feature list

Cloud features as documented at <https://supabase.com/docs> on 2026-12-29, against this deployment.

**Works** = run against the deployed panel on 2026-12-29 on a throwaway project unless a date or spec says
otherwise. **Partly** = some of it works. **Missing** = not there. **Not checked** = believed present,
not run, so it does not count yet.

A gap is closed only when the panel does it and the result is observable from a browser. Today's run was
through APIs and containers; the browser walk is a separate step.

## Auth

New projects run gotrue 2.200.0, on which the sign-in settings were proven; older projects keep 2.196.0.

| Feature | State | What was run or seen |
|---|---|---|
| Email + password, admin create user | Works | sign-in 200 |
| Magic link, email OTP | Works | link generated and its code verified (no mail sent) |
| SMTP per project | Works | own server from Configure. New projects use the platform's mail only as Cloud's built-in mail ([source](https://supabase.com/docs/guides/auth/auth-smtp)): to members of the organization, 2 an hour, both lifted by an own server (test VM, 2026-12-29). Projects set up earlier are as they were |
| Email templates and subjects | Works | all six sign-in mails seen arriving in the test VM 2026-12-29, in Configure and by API. Bodies are served by a small server inside the project, so mail does not depend on the panel |
| Social providers in the panel | Works | every provider the auth service knows, with callback URL and copy button; walked in a browser 2026-12-29. No real provider round trip (needs the app owner's own provider apps) |
| Sign in with Claude | Works | a custom OIDC preset, as Cloud's own guide does it; reaches Anthropic's sign-in page. No round trip without the owner's Claude OAuth app |
| Custom OAuth / OIDC providers | Works | add, edit, turn off and on, remove; Claude preset; sign-in proven against a throwaway OIDC server, same user after an edit |
| Redirect URL allow list | Works | URL configuration card; listed address accepted, foreign one falls back to the site URL |
| Anonymous sign-in | Works | switch in Configure → Sign-in settings; anonymous sign-up 200 in the test VM |
| Phone sign-in, SMS providers | Partly | five providers settable; sign-in and number change proven with test numbers. No SMS was ever sent through a real provider |
| MFA: TOTP | Works | factor enrolled |
| MFA: phone | Works | enrol, challenge and verify to a two-factor session in the test VM; the code was captured by the send-SMS hook. Real SMS delivery not proven |
| Passkeys (experimental on Cloud) | Missing | `passkey_disabled`; upstream has a self-hosted setup |
| SAML SSO | Missing | `saml_enabled: false`; upstream has a self-hosted setup |
| Supabase as an OAuth 2.1 server | Missing | `feature_disabled`; upstream has a self-hosted setup |
| Web3 sign-in | Missing | `web3_provider_disabled` |
| Third-party auth (Clerk, Firebase, Auth0, Cognito, WorkOS) | Missing | no settings; empty key set |
| Auth hooks | Partly | all six run as database functions in the test VM (the MFA one ends the session when it rejects). HTTPS hooks not run |
| Password rules, session lifetimes, stop sign-ups | Works | weak and short passwords refused, a 60 s session expired, sign-up refused (test VM). The leaked-password check was not run: it asks an outside service |
| Rate limits | Works | new projects are born with Cloud's defaults on ([source](https://supabase.com/docs/guides/auth/rate-limits)); older projects have none until switched on. Proven on the live route 2026-12-29: outside addresses counted apart from a refused one, forged address headers no help. Everything calling from the server itself or its LAN shares one address, unless the app names its visitor: `Sb-Forwarded-For`, a switch per project, off by default as on Cloud, honoured only with the secret key ([source](https://supabase.com/docs/guides/auth/rate-limits/ip-forwarding)); two visitors counted apart, other keys ignored (live, 2026-12-29) |
| CAPTCHA | Partly | hCaptcha and Turnstile settable; a call without a token is refused. No real token tried: needs a provider account |
| Security notification mails | Works | all seven switchable with own text; each seen arriving in the test VM |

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
| Point-in-time recovery | Works | from the Backups page: restore in place to a moment, both back and forward again; the replaced data directory is kept. Stored files are not restored, as on Cloud (test VM, 2026-12-30) |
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
