# Direct database access (shared pooler)

One Supavisor for all projects, with user names as on Supabase Cloud. Off until the panel owner
switches it on: `POST /api/system/pooler` `{"enabled": true}`. `GET` returns the ports and the
certificate.

    host 127.0.0.1   port 15432 (session mode)   port 16543 (transaction mode)
    user postgres.<project>   password: the project's database password   TLS required

It is published on the host's loopback address only. Opening it further is a separate decision.

- **Session mode** keeps one server connection per client: prepared statements and session settings
  work, and at most one client per pooled connection (15 by default) is connected at once.
- **Transaction mode** takes many more clients but does not support named prepared statements.
- The certificate is self-signed for `localhost`; a public name needs a real one.

The pooler is never attached to a project's network: it holds the way into every project's
database and has internal ports besides the client ones. Each project has a relay
(`smbt-relay-<project>`) that listens only on the pooler's private network and forwards to that
project's database. Keep it that way.

## Pool size

`POST /api/system/pooler` `{"project": "<slug>", "poolSize": 30}` (1 to 70, default 15). Open
clients of that project reconnect. In session mode it is the number of clients connected at once.
What has to fit in it:

- web processes times their pool size, plus one spare set while a release replaces them;
- background workers and scheduled jobs times their pool size;
- migrations, which hold a session while they run;
- your own dumps, backups and admin tools that go through the pooler.

All of it, with the platform's own services (API, sign-in, storage, realtime, Studio), shares the
database's 100 connections.

`{"enabled": false}` removes the containers. After rebuilding the platform, switch it on again.
