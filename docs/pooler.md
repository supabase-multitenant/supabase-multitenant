# Direct database access (shared pooler)

One Supavisor for all projects, with user names as on Supabase Cloud. Off until the panel owner
switches it on: `POST /api/system/pooler` `{"enabled": true}`. `GET` returns the ports and the
certificate.

    host 127.0.0.1   port 15432 (session mode)   port 16543 (transaction mode)
    user postgres.<project>   password: the project's database password   TLS required

It is published on the host's loopback address only. Opening it further is a separate decision.

- **Session mode** keeps one server connection per client: prepared statements and session settings
  work, and at most 15 clients per project are connected at once.
- **Transaction mode** takes many more clients but does not support named prepared statements.
- The certificate is self-signed for `localhost`; a public name needs a real one.

The pooler is never attached to a project's network. Its image carries a public cluster cookie, so
tenant code must not reach it. Each project has a relay (`smbt-relay-<project>`) that listens only
on the pooler's private network and forwards to that project's database. Keep it that way.

`{"enabled": false}` removes the containers. After rebuilding the platform, switch it on again.
