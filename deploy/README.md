# Vymera deployment

## Current architecture (Phase 1)

`backend/server.js` is the API gateway. It mounts every service router
(`backend/services/*/routes`) plus the Socket.IO hub (`backend/socket/`).
Run it under PM2 in cluster mode:

```bash
cd backend && npm ci --omit=dev
cp .env.example .env   # fill in secrets
node shared/db/sqlite-setup.js   # or configure MySQL
pm2 start ../deploy/pm2/ecosystem.config.cjs
pm2 save && pm2 startup
```

Nginx terminates TLS and proxies to `127.0.0.1:5000`. See
`deploy/nginx/vymera.conf` for the subdomain template — initially all
subdomains can point at the same upstream; split them as services are
extracted.

## Service layout

| Directory            | Owns                                                  | Subdomain            |
|----------------------|-------------------------------------------------------|----------------------|
| `services/core`      | auth, OTP, users, profile, admin, support, metrics    | user/admin.vymera.app|
| `services/chat`      | 1:1 chats, messages, broadcast, chat backups          | chat.vymera.app      |
| `services/groups`    | groups, channels, status                              | group.vymera.app     |
| `services/calls`     | call signaling, LiveKit                               | call.vymera.app      |
| `services/media`     | uploads, encrypted media, KMS                         | media.vymera.app     |
| `services/notify`    | push notifications, alert queue                       | notify.vymera.app    |
| `socket/`            | presence, typing, call signaling relay (shared hub)   | —                    |
| `shared/`            | db, lib, middleware, models — used by all services    | —                    |

A developer working on messages only needs `services/chat/` (plus
`shared/` contracts). Routes, controllers and service helpers for each
domain live together in that directory.

## Phase 2 — splitting into separate PM2 processes

The code is already partitioned; extraction steps per service:

1. Add `services/<name>/server.js` — a thin Express app that applies
   `shared/middleware` and mounts only that service's `routes/`.
2. Move service-specific socket events into the socket hub behind an
   internal HTTP/Redis channel, or let the service own its namespace.
3. Socket.IO: the hub must remain a single process (or use the Redis
   adapter + sticky sessions). Do **not** run per-service socket servers
   unless clients connect to per-service subdomains.
4. Database: all services currently share the same DB (SQLite or MySQL).
   Keep it shared until a service genuinely needs its own store —
   cross-service joins (e.g. message → user profile) depend on it.
5. Push/notify is called by other services; expose it as an internal
   endpoint or keep `services/notify` as a library + worker process.

Uncomment the matching blocks in `deploy/pm2/ecosystem.config.cjs` and
point each subdomain at its port in `deploy/nginx/vymera.conf`.

## Secrets

Never commit `.env`, keystores, `vymera.db`, or `secrets/`. See
`backend/.env.example` for the full variable list.
