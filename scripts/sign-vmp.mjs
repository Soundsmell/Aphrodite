import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const localPython = path.join(
  projectRoot,
  '.vmp-venv',
  process.platform === 'win32' ? 'Scripts' : 'bin',
  process.platform === 'win32' ? 'python.exe' : 'python'
);
const pythonCommand =
  process.env.APHRODITE_VMP_PYTHON || (fs.existsSync(localPython) ? localPython : 'python');

export function hasCastlabsEvsInstalled() {
  const probe = spawnSync(pythonCommand, ['-m', 'castlabs_evs.vmp', '--help'], {
    stdio: 'ignore',
    env: process.env
  });
  return probe.status === 0;
}

function isVmpRequired() {
  // npm propagates npm_lifecycle_event to electron-builder and its hooks.
  // `dist:win` and CI builds must never silently produce an unsigned DRM installer.
  return (
    process.env.APHRODITE_REQUIRE_VMP === '1' ||
    process.env.npm_lifecycle_event === 'dist:win' ||
    (process.env.CI === 'true' && process.env.APHRODITE_ALLOW_UNSIGNED_VMP !== '1')
  );
}

function verifySignature(targetDir, executableName, signingStartedAt) {
  const signaturePath = path.join(targetDir, `${executableName}.sig`);
  if (!fs.existsSync(signaturePath)) {
    throw new Error(`[sign-vmp] Missing Widevine VMP signature: ${signaturePath}`);
  }

  // Reject a stale signature copied with the original Electron binary. Allow
  // two seconds for filesystem timestamp granularity on Windows.
  const { mtimeMs } = fs.statSync(signaturePath);
  if (mtimeMs + 2000 < signingStartedAt) {
    throw new Error(`[sign-vmp] Widevine VMP signature was not refreshed: ${signaturePath}`);
  }
  console.log(`[sign-vmp] Widevine VMP signature verified: ${executableName}.sig`);
}

/**
 * Signs packaged Aphrodite output with castlabs-evs Widevine VMP (.sig)
 * so streaming services such as Laftel accept CDM license requests.
 *
 * Works both as an electron-builder `afterSign(context)` hook and as a CLI:
 *   node scripts/sign-vmp.mjs <appOutDir>
 */
export function signPackageWithCastlabsEvs(targetDir, executableName = 'Aphrodite.exe') {
  if (!targetDir || !fs.existsSync(targetDir)) {
    throw new Error(`[sign-vmp] Target directory does not exist: ${targetDir}`);
  }

  const signingStartedAt = Date.now();
  console.log(`[sign-vmp] Signing package directory via castlabs-evs: ${targetDir}`);
  const evsArgs =
    process.env.EVS_ACCOUNT && process.env.EVS_PASSWORD
      ? [
          '-m',
          'castlabs_evs.vmp',
          '-n',
          'sign-pkg',
          '-A',
          process.env.EVS_ACCOUNT,
          '-P',
          process.env.EVS_PASSWORD,
          targetDir
        ]
      : ['-m', 'castlabs_evs.vmp', '-n', 'sign-pkg', targetDir];
  const result = spawnSync(pythonCommand, evsArgs, {
    stdio: 'inherit',
    env: process.env
  });

  if (result.error) {
    throw new Error(`[sign-vmp] Failed to launch python castlabs_evs: ${result.error.message}`);
  }
  if (result.status !== 0) {
    throw new Error(
      `[sign-vmp] castlabs-evs exited with code ${result.status}. Run "python -m castlabs_evs.vmp sign-pkg <appOutDir>" once interactively to configure the account.`
    );
  }

  verifySignature(targetDir, executableName, signingStartedAt);
}

export default async function afterSign(context) {
  const targetDir = context?.appOutDir;
  if (!targetDir || context?.electronPlatformName !== 'win32') return;

  const executableName = `${context.packager.appInfo.productFilename}.exe`;
  if (!hasCastlabsEvsInstalled()) {
    if (isVmpRequired()) {
      throw new Error(
        '[sign-vmp] Production packaging requires the python module "castlabs_evs" and a configured account.'
      );
    }
    console.log(
      '[sign-vmp] castlabs-evs not installed; skipping VMP re-sign during local build (run "npm run sign:vmp" after "pip install castlabs-evs" for production VMP).'
    );
    return;
  }

  signPackageWithCastlabsEvs(targetDir, executableName);
}

const isCli =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isCli) {
  const cliTarget = process.argv[2] ? path.resolve(process.argv[2]) : path.resolve('dist/win-unpacked');
  try {
    signPackageWithCastlabsEvs(cliTarget);
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}
