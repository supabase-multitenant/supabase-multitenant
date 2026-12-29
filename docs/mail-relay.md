# The platform mail relay

Projects that send through the platform's SMTP account do not get that account. They send to
`smbt-mail:2525`, a small relay (`scripts/mail-relay.mjs`, container `smbt-mail-relay`) on their
private network, with a name and password of their own.

- The relay alone holds the account, in `/data/shared/mail-relay/config.json` (mode 600), written by the panel.
- It serves only projects the panel marked (`PLATFORM_MAIL`, not editable by members).
- `members`: recipients are the organization's members, 2 mails an hour. `all`: a project that used
  the account before the limit existed, not limited.
- It sets the sender to the platform's address whatever the project wrote.
- A project with its own SMTP server is dropped from the rules when the setting is saved.

A project that still has the platform account in its `.env` moves to the relay on its next deploy.
The panel recreates the relay container when its image changes.
