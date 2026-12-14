// Some environments export ELECTRON_RUN_AS_NODE=1 which makes the Electron
// binary behave like plain Node (no app/ipcMain). Strip it before spawning.
delete process.env.ELECTRON_RUN_AS_NODE;
const { spawn } = require('child_process');
const electron = require('electron'); // resolves to the binary path

const child = spawn(electron, ['.'], { stdio: 'inherit' });
child.on('close', (code) => process.exit(code ?? 0));
