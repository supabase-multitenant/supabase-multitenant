# Security

This project is now [MultiBasy](https://github.com/multibasy/multibasy). Report a vulnerability
there, through GitHub's "Report a vulnerability" button on that repository, not here.

## GHSA-g6vx-h5pm-7r9v

Restoring a backup could let a person allowed to upload and restore backups of one project write
and overwrite files outside that project, and a restored database dump could run as the
database's superuser. A few other steps run as that superuser without pinning which schema came
first, which a project's own user could otherwise turn to their own code running in its place.
Full advisory: <https://github.com/multibasy/multibasy/security/advisories/GHSA-g6vx-h5pm-7r9v>.

Affects this repository's `main` branch, which was never tagged as a release and carries the same
restore code as MultiBasy before its 0.1.2. It does not affect v1.0.0, which has no backup or
restore of any kind. v1.1.0 has a database restore, but no way to upload one and no storage backup
or restore at all, so the vector that needs an upload is ruled out for it; its restore also runs as
`postgres`, not a superuser.

If you are running `main`, or a build from it, from before this notice: move to
[MultiBasy](https://github.com/multibasy/multibasy) 0.1.2 or later. This repository will not
receive its own fix.
