# Vymera Messenger

Vymera is **India's first open-source, end-to-end encrypted messaging platform** — a WhatsApp-style messenger with 1:1 and group chat, channels, status updates, voice/video calls (LiveKit), built by **Alphabetin Consulting & IT Services Pvt. Ltd.**, an Indian company.

It ships as a React Native mobile app, a WhatsApp-Web-style web/desktop client, and a modular Node.js backend. The admin panel **and its backend APIs** (`/api/admin/*`) are kept **private** in a separate repository/service — not included in this public repo — to reduce attack surface. Everything else is open for inspection, audit, self-hosting and contribution.

> **Note:** Vymera is in active development. APIs and schemas may change between releases.

## Repository layout

This is a monorepo:

```
vymera-messenger/
├── backend/                  # Node.js + Express + Socket.IO API server
│   ├── services/             # Domain services (see below)
│   │   ├── core/             # Auth, OTP, users, profile, support, metrics, search
│   │   ├── chat/             # 1:1 chats, messages, broadcast, backups
│   │   ├── groups/           # Groups, channels, status updates
│   │   ├── calls/            # Call signaling + LiveKit integration
│   │   ├── media/            # Uploads, E2EE media, KMS
│   │   └── notify/           # Push notifications (Expo / FCM)
│   ├── shared/               # db, lib, middleware, models used by all services
│   ├── socket/               # Socket.IO hub: presence, typing, call signaling
│   └── server.js             # Gateway — mounts every service router
├── apps/
│   ├── mobile/               # React Native (Expo) Android/iOS app
│   ├── web client            # see apps/desktop/renderer (served at /web)
│   ├── desktop/              # Windows desktop shell around Vymera Web
│   └── admin/                # Admin dashboard — PRIVATE, not in this public repo
├── website/                  # Public marketing/legal site (static HTML)
├── deploy/                   # PM2 + nginx deployment templates
└── docs/                     # Setup & operations docs
```

## Services & subdomains

The backend is organized so each domain can be extracted into its own deployable
service (separate PM2 process) behind a load balancer. Planned public endpoints:

| Subdomain            | Service  | Responsibility                                  |
|----------------------|----------|-------------------------------------------------|
| `chat.vymera.app`    | chat     | Messages, chats, typing/receipts over sockets   |
| `call.vymera.app`    | calls    | Call signaling, LiveKit room tokens             |
| `notify.vymera.app`  | notify   | Push notifications, alert queue                 |
| `user.vymera.app`    | core     | Login, signup, OTP, profile                     |
| `media.vymera.app`   | media    | Encrypted photo/video/file uploads, KMS         |
| `group.vymera.app`   | groups   | Group chat, channels, status                    |
| `admin.vymera.app`   | —        | Admin dashboard — PRIVATE (separate private repo/service, not in this repo) |

Presence/typing is intentionally part of the socket hub (`backend/socket/`), not a
separate service — splitting it would break socket affinity.

See `deploy/` for PM2 process configs and nginx reverse-proxy templates.

## Quick start

### Backend

```bash
cd backend
cp .env.example .env        # fill in values
npm install
npm run db:init             # create SQLite schema (or configure MySQL)
npm run dev                 # http://localhost:5000
```

### Mobile

```bash
cd apps/mobile
npm install
npx expo start
```

### Admin

The admin dashboard and its backend API (`/api/admin/*`) are **private** and
intentionally not part of this repository. They live in a separate private
service/repo and are routed by nginx — see the note above.

## Configuration

All secrets come from environment variables — see `backend/.env.example`.
Never commit `.env` files, keystores, or database files.

## Community

Developers and users are invited to join the project:

- **GitHub Discussions** — questions, ideas and community chat: <https://github.com/Alphabetin-open-source/vymera-messenger/discussions>
- **GitHub Issues** — bug reports and feature requests
- **Contributing** — see [CONTRIBUTING.md](CONTRIBUTING.md)

Please follow the [Community Guidelines](website/community-guidelines.html) and
[Developer Terms](website/developer-terms.html) when participating.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Bug reports and pull requests welcome.

## License

Vymera is dual-licensed: you may use it under **either** the MIT License or the
Apache License 2.0, at your option. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
Third-party licenses are listed in [LICENSES.md](LICENSES.md).
