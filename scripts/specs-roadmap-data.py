#!/usr/bin/env python3
"""Regenerate the visual roadmap's embedded data from specs/, ISSUES.md and issue-map.json.

The page is a single self-contained HTML file, so its data lives in an inline JSON block marked
`<script id="roadmap-data" type="application/json">`. This script rebuilds that block from the
files:

- specs/*/spec.md      -> each spec's title and every user story (number, name, priority)
- ISSUES.md            -> per-spec open / closed / built-but-open issue counts
- issue-map.json       -> the built flags the counts are drawn from

Story statuses and notes are curated below: whether a story is built is a judgement about the
code, not something a file records yet. The script fails if a spec gains or loses a story without
the curated table being updated, so the page cannot silently fall out of date.

Run: python3 scripts/specs-roadmap-data.py
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SPECS = ROOT / "specs"
PAGE = SPECS / "000-wayfinding" / "visual-roadmap-all-specs" / "index.html"
START = '<script id="roadmap-data" type="application/json">'
END = "</script>"

PRODUCT = "Supabase Multitenant"
SUBTITLE = "every milestone spec, its user stories, and what is actually built"

AREAS = [
    "Foundations & decisions",
    "Auth & users",
    "Panel UX & admin",
    "Platform plane",
    "Cloud parity",
    "Migration",
    "Quality & release",
    "Ideas",
]

STATUSES = {
    "live": "Live",
    "part": "Built, issue open",
    "wait": "Waits on the owner",
    "block": "Blocked by a bug",
    "draft": "Not started",
    "super": "Parked",
}

# spec id -> (area index, spec status, note)
SPEC_META = {
    "001": (6, "part", "Standing ledger. Gateway fault isolation and the public-grant restore fix are live; #163 and #161 are open."),
    "002": (0, "part", "ADR-0001 and ADR-0003 accepted; ADR-0002 still Proposed."),
    "003": (1, "part", "Auth.js v5 is in production. validateSession is a thin shim now; #31/#32 still open."),
    "004": (1, "part", "7 of 9 issues closed. Invitations lack email delivery; sessions cannot be revoked."),
    "005": (0, "wait", "Every story waits on the ADR-0002 sign-off (#69): A or A-then-C."),
    "006": (2, "part", "Organizations, org pages, project page, landing and login are built; 22 issues still open."),
    "007": (2, "part", "/admin exists for system admins. No disable-user UI, no new-project defaults."),
    "008": (6, "part", "#113 shipped and verified on prod. Security review, release and docs are open."),
    "009": (5, "wait", "Mechanics proven on synthetic data only. The real move needs the owner's go-ahead."),
    "010": (3, "part", "Phase 0 closed, phase 1 in production, phase 4 mostly built. Phases 2, 3, 5, 6 open."),
    "011": (4, "part", "P0s closed. #146, #147, #150, #151, #154 are built but open; #148 only works at creation."),
    "012": (1, "draft", "Nothing started. The system admin area exists; it has no second factor yet."),
    "013": (7, "super", "Parked ideas. #144 phase 1 (bring your own AI key) is built."),
}

# (spec, story number) -> (status, note). Every parsed story must appear here.
STORY_STATUS = {
    ("001", 1): ("draft", "Nothing built: the 4 ghost rows remain and there is no reconciler (#161)."),
    ("001", 2): ("draft", "#163 open: every storage upload fails; root cause unknown."),
    ("001", 3): ("draft", "#106 silent webhook 200, #108 panel 503 window after redeploy."),
    ("001", 4): ("draft", "#75 crash-loop history, #78 Prisma Migrate; still db push."),
    ("001", 5): ("draft", "#74 Next.js 15 to 16; Dependabot PRs waiting."),
    ("001", 6): ("part", "Ongoing: #77, #104, #105 closed and recorded in the spec."),
    ("002", 1): ("wait", "ADR-0002 is Proposed (#69). ADR-0001 and ADR-0003 are Accepted."),
    ("002", 2): ("part", "#21 open on GitHub; the spike landed and Auth.js is in production."),
    ("002", 3): ("part", "#70 open; PR template, CHANGELOG and labels are in the repo."),
    ("003", 1): ("part", "#25 and #29 built: bcrypt credentials kept, admin migrated."),
    ("003", 2): ("part", "Routes migrated; #31 (validateSession shim) and #32 (tests) open."),
    ("003", 3): ("part", "#26 built. #110 code complete and deployed, needs Google credentials."),
    ("003", 4): ("part", "#27 built: httpOnly cookie plus a configurable parent domain."),
    ("004", 1): ("live", "#33, #34, #35, #40 closed; the RBAC matrix test passes."),
    ("004", 2): ("live", "#36, #37, #39 closed; team page and audit rows exist."),
    ("004", 3): ("part", "#38: invitations built; delivery is copy-the-link until #155."),
    ("004", 4): ("draft", "#76: no sessionVersion in the schema yet."),
    ("005", 1): ("wait", "#41, #45: no registry table; blocked on ADR-0002."),
    ("005", 2): ("wait", "#42, #43: bootstrap design depends on the ADR."),
    ("005", 3): ("wait", "#44, #46: A or A-then-C decides where the panel reads from."),
    ("005", 4): ("wait", "#47: tests follow the chosen design."),
    ("006", 1): ("part", "#48, #83, #84 built, issues open."),
    ("006", 2): ("part", "Built; the visual parity checklist (#58) is still owed."),
    ("006", 3): ("part", "#53, #87 built; #117 region fix sits in open PR #162."),
    ("006", 4): ("part", "#54 built, #88 closed; live metrics are still thin."),
    ("006", 5): ("part", "Auth providers, logs, usage, backups and AI settings exist; #55 open."),
    ("006", 6): ("part", "#56, #57, #79-#82 built, issues open."),
    ("007", 1): ("part", "/admin lists accounts, orgs and projects; #59 open (no live health)."),
    ("007", 2): ("draft", "#61: no disable-user UI yet."),
    ("007", 3): ("part", "#60: panel domain setting exists; new-project defaults do not."),
    ("008", 1): ("live", "#113 closed. Repair tightened 15/15 files; rerun tightened 0."),
    ("008", 2): ("draft", "#62: the security review has not been run."),
    ("008", 3): ("part", "scripts/e2e-platform.py has 41 platform steps; browser path #72 open."),
    ("008", 4): ("draft", "#73, #114, #115 open."),
    ("008", 5): ("draft", "#71, #116 open."),
    ("009", 1): ("part", "#90-#92 mechanics proven on synthetic data; #101 closed."),
    ("009", 2): ("block", "#163 blocks storage verification; #93, #94, #96 open."),
    ("009", 3): ("live", "#97 closed: scripts/migration-verify.py passes on a restored copy and names a deliberate break."),
    ("009", 4): ("wait", "The real move needs the owner's go-ahead (#98-#100)."),
    ("009", 5): ("draft", "#107 WAL archiving, #102 image pinning open."),
    ("009", 6): ("draft", "#103 open."),
    ("010", 1): ("part", "#118, #123 open; #119 closed (boundary invariant)."),
    ("010", 2): ("part", "In production; per-tenant fault isolation shipped in 0daee48. #120 open."),
    ("010", 3): ("draft", "#121 open: pooler and imgproxy still per project."),
    ("010", 4): ("part", "#125 open: no isolation suite yet; #165 (admin socket only) is fixed, tested and closed."),
    ("010", 5): ("draft", "#122 open, deliberately last."),
    ("010", 6): ("part", "#126 pause/resume and #127 export/import built, issues open."),
    ("010", 7): ("draft", "#124 open: the four legacy projects still run the old layout."),
    ("011", 1): ("live", "#145 and #160 closed."),
    ("011", 2): ("part", "#146 built; closing needs one live provider round trip."),
    ("011", 3): ("part", "#147 built; #155 open; #109 closed."),
    ("011", 4): ("part", "#148: creation-time opt-in works; existing projects cannot gain a service."),
    ("011", 5): ("part", "#150 built; #160 closed."),
    ("011", 6): ("part", "#151 and #154 built, issues open."),
    ("011", 7): ("draft", "#149 open."),
    ("011", 8): ("draft", "#152 open."),
    ("011", 9): ("draft", "#153 open."),
    ("011", 10): ("block", "#156 open; every upload fails with #163."),
    ("011", 11): ("draft", "#157, #158, #159 open."),
    ("011", 12): ("draft", "#164 open: no external connection string yet."),
    ("012", 1): ("draft", "#133, #141 open."),
    ("012", 2): ("draft", "#135, #139 open."),
    ("012", 3): ("draft", "#136 open."),
    ("012", 4): ("draft", "#137, #138 open."),
    ("012", 5): ("draft", "#134 open."),
    ("012", 6): ("draft", "#142 open."),
    ("012", 7): ("draft", "#140 open."),
    ("012", 8): ("draft", "#143 open, deferred."),
    ("013", 1): ("part", "#144 phase 1 built (0d15fd3); phase 2 open."),
    ("013", 2): ("super", "#63 parked."),
    ("013", 3): ("super", "#64 parked; #154 measures usage, #140 would add limits."),
    ("013", 4): ("super", "#65 parked and deferred."),
    ("013", 5): ("super", "#67 parked."),
}

WAITING = [
    {
        "title": "ADR-0002 sign-off",
        "detail": "Accept A (the panel database is the system DB) or A then C (mirror a registry). "
                  "Spec 005 cannot be planned until this is decided.",
        "ref": "#69",
        "spec": "005-system-db-and-registry",
    },
    {
        "title": "The real All0e migration",
        "detail": "The trial move proved password hashes, RLS, definer functions and checksums on "
                  "synthetic data. Moving real users needs the owner's explicit go-ahead.",
        "ref": "spec 009",
        "spec": "009-cloud-to-self-hosted-migration",
    },
    {
        "title": "Close the built-but-open issues",
        "detail": "33 issues are built and deployed but still open on GitHub. Closing them is a "
                  "decision for the owner after review; ISSUES.md lists them.",
        "ref": "ISSUES.md",
        "spec": "000-wayfinding",
    },
]

# The wayfinding map's order of work, as spec ids with the step they belong to.
ORDER = [
    ("011", "P1 parity: OAuth round trip, auth mail, service opt-in, backups"),
    ("009", "Migration: harness, runbook, then All0e when the owner says go"),
    ("010", "Shared plane: phases 2, 3, 5, 6"),
    ("001", "Ledger: #161 ghost rows, #163 storage upload"),
    ("002", "Converge milestones 1-6 and close what is built"),
    ("003", "Converge the Auth.js issues"),
    ("004", "Converge RBAC; finish invitation mail and revocation"),
    ("005", "System DB, once ADR-0002 is signed"),
    ("006", "Panel UX parity checklist"),
    ("007", "Admin: disable users, new-project defaults"),
]

SPEC_LINE = re.compile(r"^# Feature Specification:\s*(.+?)\s*$", re.M)
STORY_LINE = re.compile(r"^### User Story (\d+)\s*[-—]\s*(.+?)\s*$", re.M)
PRIORITY = re.compile(r"\(Priority:\s*(P\d)([^)]*)\)")
PRIORITY_OLD = re.compile(r"\((P\d)\)\s*$")
ISSUE_ROW = re.compile(
    r"^\| \[#(\d+)\]\([^)]+\) \| ((?:[^|\\]|\\.)*) \| (open|closed) \| ((?:[^|\\]|\\.)*) "
    r"\| ((?:[^|\\]|\\.)*) \| ([0-9]{3}-[a-z0-9-]+) \| ([^|]*?) \|$"
)


def parse_spec(path: Path) -> tuple[str, list[dict]]:
    text = path.read_text()
    title = SPEC_LINE.search(text)
    if not title:
        sys.exit(f"specs-roadmap: no '# Feature Specification:' line in {path}")
    stories = []
    for number, heading in STORY_LINE.findall(text):
        priority = PRIORITY.search(heading) or PRIORITY_OLD.search(heading)
        name = PRIORITY.sub("", heading)
        name = PRIORITY_OLD.sub("", name)
        name = name.strip().rstrip("-").strip()
        stories.append(
            {
                "n": f"US{number}",
                "name": name,
                "prio": priority.group(1) if priority else "",
            }
        )
    return title.group(1), stories


def issue_counts() -> tuple[dict[str, dict[str, int]], dict[int, dict]]:
    """Per spec: open / closed / built-open counts, parsed from the generated index."""
    index = (SPECS / "ISSUES.md").read_text()
    # Only the per-spec section: the "Built, still open" table above it repeats issues.
    marker = "\n## By spec\n"
    if marker in index:
        index = index.split(marker, 1)[1]
    counts: dict[str, dict[str, int]] = {}
    for line in index.splitlines():
        match = ISSUE_ROW.match(line)
        if not match:
            continue
        state, spec = match.group(3), match.group(6)
        entry = counts.setdefault(spec, {"open": 0, "closed": 0, "builtOpen": 0})
        entry[state] += 1
    mapping = json.loads((SPECS / "issue-map.json").read_text())["issues"]
    built_open = {int(n) for n, e in mapping.items() if e.get("built")}
    for number, entry in mapping.items():
        if int(number) in built_open:
            spec = entry["spec"]
            counts.setdefault(spec, {"open": 0, "closed": 0, "builtOpen": 0})["builtOpen"] += 1
    return counts, {int(n): e for n, e in mapping.items()}


def build() -> dict:
    counts, mapping = issue_counts()
    specs = []
    for path in sorted(SPECS.iterdir()):
        if not path.is_dir() or not path.name[:3].isdigit():
            continue
        spec_id = path.name[:3]
        if spec_id not in SPEC_META:
            continue
        title, stories = parse_spec(path / "spec.md")
        area, status, note = SPEC_META[spec_id]
        out_stories = []
        for story in stories:
            key = (spec_id, int(story["n"][2:]))
            if key not in STORY_STATUS:
                sys.exit(f"specs-roadmap: {spec_id} {story['n']} has no curated status ({story['name']})")
            story_status, story_note = STORY_STATUS[key]
            out_stories.append({**story, "status": story_status, "note": story_note})
        known = {number for (s, number) in STORY_STATUS if s == spec_id}
        missing = known - {int(s["n"][2:]) for s in out_stories}
        if missing:
            sys.exit(f"specs-roadmap: {spec_id} is missing stories {sorted(missing)} that have curated status")
        c = counts.get(path.name, {"open": 0, "closed": 0, "builtOpen": 0})
        specs.append(
            {
                "id": spec_id,
                "dir": path.name,
                "title": title,
                "area": area,
                "status": status,
                "note": note,
                "open": c["open"],
                "closed": c["closed"],
                "stories": out_stories,
            }
        )
    return {
        "product": PRODUCT,
        "subtitle": SUBTITLE,
        "areas": AREAS,
        "statuses": STATUSES,
        "specs": specs,
        "waiting": WAITING,
        "order": [{"id": i, "step": step + 1, "detail": detail} for step, (i, detail) in enumerate(ORDER)],
        "generatedFrom": "specs/*/spec.md, specs/ISSUES.md and specs/issue-map.json",
        "issues": len(mapping),
    }


def main() -> None:
    data = build()
    page = PAGE.read_text()
    start = page.index(START) + len(START)
    end = page.index(END, start)
    payload = "\n" + json.dumps(data, indent=1, ensure_ascii=False) + "\n"
    page = page[:start] + payload + page[end:]
    PAGE.write_text(page)
    print(f"specs-roadmap: wrote {PAGE.relative_to(ROOT)} ({len(data['specs'])} specs, "
          f"{sum(len(s['stories']) for s in data['specs'])} stories)")


if __name__ == "__main__":
    main()
