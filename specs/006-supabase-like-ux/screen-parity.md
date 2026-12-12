# Screen-by-screen parity with supabase.com

Checked 2026-12-12 against the owner's screenshots in `../design-supabase-multitenant/` (outside this repo) and the pages in `src/app`.

| Cloud screen | Ours | State | Missing |
|---|---|---|---|
| Home page | `/` | matches | Request a demo (not needed) |
| Login | `/auth/login` | matches | GitHub/Google show only when configured (#146); ChatGPT/SSO (#65) |
| Organizations | `/organizations` | matches | |
| Account menu | top bar | partial | Account page, timezone, feature previews, changelog; ⌘K search is decorative (#56) |
| New organization | dialog | matches | |
| Org → Projects | `/org/[id]` | partial | status filter, sort, grid/list toggle, row menu, usage panel (#52) |
| New project | dialog | **partial, misleading** | **the three Security checkboxes are not sent to the server**; region has no effect (#117); GitHub repo (#63); password generator/strength |
| Org → Team | `/org/[id]/team` | partial | member/role filters, MFA column (#135) |
| Org → Integrations | none | missing | GitHub (#63), Vercel |
| Org → Usage | none | missing | org-wide totals; per-project usage exists (#64, #154) |
| Org → Billing | none | not wanted | self-hosted, nothing to pay |
| Org → Settings: General | none | missing UI | rename/delete API exists (`PATCH`/`DELETE /api/organizations/[orgId]`) |
| Org → Settings: Security, SSO | none | missing | MFA enforcement (#135), SSO (#65) |
| Org → Settings: OAuth Apps | none | missing | platform API tokens cover automation today |
| Org → Settings: Audit Logs | `/org/[id]/audit` | matches | log drains, legal documents (not needed) |
| Project overview | `/project/[id]` | partial | left sidebar, status/compute/last-backup tiles, Connect dialog with framework/ORM/direct-connection snippets, request charts (#54) |
| Project → Table/SQL editor, Database, Auth, Storage, Functions, Realtime | Studio (per project) plus panel cards | covered | Advisors, Observability charts |
| Direct connection string | none | missing | databases are not reachable from outside (#164) |

## Order

1. New project: apply the Security checkboxes or remove them (FR-003: no control that does nothing).
2. Org settings page (rename, delete) — the API already exists.
3. Project page: sidebar layout, status tiles, Connect dialog.
4. Projects list: status filter and sort. Org usage page.
5. Direct database connection (#164).
