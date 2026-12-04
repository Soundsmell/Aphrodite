import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const electronDir = path.join(rootDir, 'node_modules', 'electron');
const pathTxt = path.join(electronDir, 'path.txt');
const installScript = path.join(electronDir, 'install.js');

if (!fs.existsSync(electronDir) || !fs.existsSync(installScript)) {
  console.log('[ensure-electron] Electron package not present yet, skipping.');
  process.exit(0);
}

let binaryExists = false;
if (fs.existsSync(pathTxt)) {
  const relBinary = fs.readFileSync(pathTxt, 'utf8').trim();
  const absBinary = path.join(electronDir, 'dist', relBinary);
  if (relBinary && fs.existsSync(absBinary)) {
    binaryExists = true;
  }
}

if (binaryExists) {
  console.log('[ensure-electron] castLabs Electron binary already installed.');
  process.exit(0);
}

console.log('[ensure-electron] Installing castLabs Electron (+wvcus) binary...');
const res = spawnSync(process.execPath, [installScript], {
  cwd: electronDir,
  stdio: 'inherit',
  env: process.env
});

if (res.status !== 0) {
  console.error('[ensure-electron] Failed to install castLabs Electron binary.');
  process.exit(res.status ?? 1);
}
