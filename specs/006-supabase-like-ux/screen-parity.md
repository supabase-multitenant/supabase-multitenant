# Screen-by-screen parity with supabase.com

Checked 2026-12-12 against the owner's screenshots in `../design-supabase-multitenant/` (outside this repo) and the pages in `src/app`.

| Cloud screen | Ours | State | Missing |
|---|---|---|---|
| Home page | `/` | matches | Request a demo (not needed) |
| Login | `/auth/login` | matches | GitHub/Google show only when configured (#146); ChatGPT/SSO (#65) |
| Organizations | `/organizations` | matches | |
| Account menu | top bar | partial | Account page, timezone, feature previews, changelog; ⌘K search is decorative (#56) |
| New organization | dialog | matches | |
| Org → Projects | `/org/[id]` | matches | row menu, usage side panel |
| New project | dialog | partial | GitHub repo (#63); region picker removed (one server, #117) |
| Org → Team | `/org/[id]/team` | partial | member/role filters, MFA column (#135) |
| Org → Integrations | none | missing (sidebar entry removed) | GitHub (#63), Vercel |
| Org → Usage | `/org/[id]/usage` | covered | measured per project and totals; no charts |
| Org → Billing | none | not wanted | self-hosted, nothing to pay |
| Org → Settings: General | `/org/[id]/settings` | matches | |
| Org → Settings: Security, SSO | none | missing | MFA enforcement (#135), SSO (#65) |
| Org → Settings: OAuth Apps | none | missing | platform API tokens cover automation today |
| Org → Settings: Audit Logs | `/org/[id]/audit` | matches | log drains, legal documents (not needed) |
| Project overview | `/project/[id]` | partial | request charts, compute/last-migration tiles, direct-connection and ORM snippets (#54) |
| Project → Table/SQL editor, Database, Auth, Storage, Functions, Realtime | Studio (per project) plus panel cards | covered | Advisors, Observability charts |
| Direct connection string | none | missing | databases are not reachable from outside (#164) |

## Order

1. Direct database connection (#164).
2. Team page: member/role filters and MFA column (needs MFA, #135).
3. Account page and working ⌘K search (#56).
4. GitHub connection (#63) and OAuth sign-in once credentials exist (#146).
5. Request charts on the project overview (#54).
