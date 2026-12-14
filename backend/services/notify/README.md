# Vymera `notify` service

Part of the Vymera messenger backend. See `../../README.md` and `../../deploy/README.md` for architecture.

- `routes/`     — Express routers mounted by the API gateway (`backend/server.js`)
- `controllers/`— request handlers
- `services/`   — domain helpers (only where needed)

Shared code (db, middleware, models, lib) lives in `backend/shared/`.
