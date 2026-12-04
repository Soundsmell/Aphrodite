import { spawnSync } from 'node:child_process';
import path from 'node:path';

/**
 * electron-builder hook: patch the MSI TextStyle table after packaging.
 *
 * WiX's default assisted UI uses Tahoma 8pt, which looks thin and poorly
 * anti-aliased on Windows 11. The MSI database is a binary format, so the
 * small ANSI-safe TextStyle rows are patched with Windows Installer COM.
 */
export default async function patchMsiArtifacts(buildResult) {
  const script = path.resolve(process.cwd(), 'scripts/patch-msi-font.ps1');
  const artifacts = buildResult?.artifactPaths ?? [];

  for (const artifact of artifacts) {
    if (!artifact.toLowerCase().endsWith('.msi')) continue;

    const result = spawnSync(
      'powershell',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-MsiPath', artifact],
      { stdio: 'inherit', env: process.env }
    );

    if (result.error) throw result.error;
    if (result.status !== 0) {
      throw new Error(`[patch-msi-font] powershell exited with code ${result.status}`);
    }
  }

  return [];
}
