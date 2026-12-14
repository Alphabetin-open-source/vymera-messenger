# Contributing to Vymera

Thanks for your interest! Vymera is dual-licensed (MIT OR Apache-2.0) and
community contributions are welcome.

## Ground rules

- **Never commit secrets.** No `.env` files, API keys, tokens, keystores,
  `vymera.db`, or `secrets/` directories. Use `.env.example` as the template.
- **Keep services isolated.** Work inside the service directory that owns the
  feature (`backend/services/<name>/`). Don't edit another service's
  controllers/routes unless the change genuinely crosses domains — and if it
  does, prefer adding a helper to `backend/shared/`.
- **Follow existing style.** Match the surrounding code (CommonJS, Express
  routers, `pool.execute` parameterized queries — never string-concatenate
  user input into SQL).
- Mobile is React Native + Expo; admin is Vite + React; backend is
  Express + Socket.IO.

## Workflow

1. Fork the repo and create a branch: `git checkout -b fix/my-change`.
2. Backend changes: `cd backend && npm test` (Jest) and boot the server
   (`npm run dev`) to smoke-test.
3. Mobile changes: `cd apps/mobile && npm test` — the Jest suite must stay green.
4. Open a PR describing the problem and the fix. Link any related issue.

## Reporting bugs

Use GitHub Issues. Include: platform (Android/iOS/Web/Desktop), app version,
steps to reproduce, and logs if relevant. **Do not paste passwords, tokens,
or private keys into issues.**

## Security issues

Please report vulnerabilities privately to the maintainers rather than opening
a public issue.
