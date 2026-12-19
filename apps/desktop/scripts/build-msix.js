const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const desktopDir = path.join(__dirname, '..');
const repoRoot = path.join(desktopDir, '..', '..');
const distDir = path.join(desktopDir, 'dist');
const outDir = path.join(repoRoot, 'releases', 'windows');
const version = require('../package.json').version;

function run(command, args) {
  const result = spawnSync(command, args, {
    cwd: desktopDir,
    stdio: 'inherit',
    shell: true,
    env: {
      ...process.env,
      CSC_IDENTITY_AUTO_DISCOVERY: 'false',
    },
  });
  if (result.status !== 0) {
    process.exit(result.status || 1);
  }
}

fs.mkdirSync(outDir, { recursive: true });

run('npx', ['electron-builder', '--win', 'appx', '--x64']);

const candidates = fs.readdirSync(distDir).filter((name) =>
  name.toLowerCase().endsWith('.appx') || name.toLowerCase().endsWith('.msix')
);
if (!candidates.length) {
  console.error('No AppX/MSIX artifact found in', distDir);
  process.exit(1);
}

const source = path.join(distDir, candidates.sort().slice(-1)[0]);
const msixName = `Vymera-${version}-x64.msix`;
const dest = path.join(outDir, msixName);
fs.copyFileSync(source, dest);

const installNote = `Vymera for Windows
==================

Package: ${msixName}
Web client: https://api.vymera.app/web/
Login: same as Vymera Web — scan the QR code with the phone app
       (Profile → Linked Devices → Link a device).

This MSIX uses a DEVELOPMENT identity so it can be built before
Partner Center values exist:

  Package/Identity Name : Vymera.Desktop.Dev
  Publisher             : CN=VymeraDesktopDevelopment
  Publisher display name: Vymera Development Identity
  Application Id        : Vymera
  Version               : ${version}.0

Do not submit this development package to the Microsoft Store.
Reserve the real identity in Partner Center, paste those three
values into apps/desktop/package.json (appx.identityName,
appx.publisher, appx.publisherDisplayName), then rebuild:

  cd apps/desktop
  npm run dist:msix

The rebuilt file is written to releases/windows.

Microsoft Store upload
----------------------
1. Open https://partner.microsoft.com/dashboard
2. Create the app (or open the reserved Vymera listing).
3. Product management → Product identity — copy:
     Package/Identity/Name
     Package/Identity/Publisher
     Package/Properties/PublisherDisplayName
4. After rebuilding with those values, open the submission
   and upload the new .msix from releases/windows.
5. Store signing is done by Microsoft. Do not send passwords
   or certificates in chat.

Local sideload of a Store-unsigned package needs a trusted
signature. For day-to-day testing, run:

  cd apps/desktop
  npm start
`;

fs.writeFileSync(path.join(outDir, 'INSTALL.txt'), installNote);
fs.writeFileSync(path.join(outDir, 'PARTNER_CENTER.txt'), `Reserve these exact values only if you intentionally keep the
development identity. For a real Store listing, reserve a new
name and replace the development values before upload.

Development identity currently baked into the MSIX
-------------------------------------------------
Package/Identity Name              Vymera.Desktop.Dev
Package/Identity Publisher         CN=VymeraDesktopDevelopment
Package/Properties/PublisherDisplayName
                                   Vymera Development Identity

Suggested Store listing values (you choose the reserved name)
-------------------------------------------------------------
App name                           Vymera
Publisher display name             Alphabetin Consulting & IT Services Pvt Ltd
Package/Identity Publisher         (assigned by Partner Center — CN=GUID)
Package/Identity Name              (assigned by Partner Center)

Paste Partner Center values into:
  apps/desktop/package.json
    build.appx.identityName
    build.appx.publisher
    build.appx.publisherDisplayName
`);

console.log('Wrote', dest);
