# Vymera for Windows

Desktop shell for **Vymera Web** (`https://api.vymera.app/web/`). It does not
ship a second chat UI. Login is the existing QR pairing flow: open Vymera on
the phone, go to **Profile → Linked Devices → Link a device**, and scan the
code.

## Run locally

```bash
cd apps/desktop
npm install
npm start
```

## Build the Microsoft Store package

```bash
cd apps/desktop
npm run dist:msix
```

The MSIX and install notes are written to `releases/windows`.

The checked-in Store identity is a **development** identity. Before a Partner
Center upload, reserve the real Package Name, Publisher, and
PublisherDisplayName, paste them into `package.json` under `build.appx`, and
rebuild. See `releases/windows/PARTNER_CENTER.txt` after a build.
