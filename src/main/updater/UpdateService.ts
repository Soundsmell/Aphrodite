import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { app, net } from 'electron';
import type { UpdateStatus } from '@shared/types/settings';

export const SILENT_NSIS_UPDATE_ARGS = ['--updated', '--force-run', '/S'] as const;

const DEFAULT_FEED_URL = 'https://api.github.com/repos/Soundsmell/Aphrodite/releases/latest';
const INSTALLER_ASSET_RE = /^Aphrodite-Setup-.*\.exe$/i;
const CHECKSUM_ASSET_NAME = 'SHA256SUMS.txt';
const INITIAL_CHECK_DELAY_MS = 6_000;
const PERIODIC_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
const PROGRESS_BROADCAST_INTERVAL_MS = 100;

interface GitHubReleaseAsset {
  name?: unknown;
  browser_download_url?: unknown;
  size?: unknown;
}

interface GitHubReleasePayload {
  tag_name?: unknown;
  name?: unknown;
  body?: unknown;
  html_url?: unknown;
  assets?: unknown;
}

interface ValidatedAsset {
  name: string;
  url: string;
  size: number;
}

interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
}

function parseSemver(raw: string): ParsedSemver | null {
  const cleaned = raw.trim().replace(/^v/i, '');
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(cleaned);
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ? match[4].split('.') : []
  };
}

function compareSemver(aRaw: string, bRaw: string): number {
  const a = parseSemver(aRaw);
  const b = parseSemver(bRaw);
  if (!a || !b) {
    return aRaw.replace(/^v/i, '').localeCompare(bRaw.replace(/^v/i, ''), undefined, {
      numeric: true,
      sensitivity: 'base'
    });
  }
  if (a.major !== b.major) return a.major - b.major;
  if (a.minor !== b.minor) return a.minor - b.minor;
  if (a.patch !== b.patch) return a.patch - b.patch;

  if (a.prerelease.length === 0 && b.prerelease.length === 0) return 0;
  if (a.prerelease.length === 0) return 1;
  if (b.prerelease.length === 0) return -1;

  const len = Math.max(a.prerelease.length, b.prerelease.length);
  for (let i = 0; i < len; i += 1) {
    const partA = a.prerelease[i];
    const partB = b.prerelease[i];
    if (partA === undefined) return -1;
    if (partB === undefined) return 1;
    const numA = /^\d+$/.test(partA) ? Number(partA) : null;
    const numB = /^\d+$/.test(partB) ? Number(partB) : null;
    if (numA !== null && numB !== null) {
      if (numA !== numB) return numA - numB;
    } else if (numA !== null) {
      return -1;
    } else if (numB !== null) {
      return 1;
    } else {
      const cmp = partA.localeCompare(partB);
      if (cmp !== 0) return cmp;
    }
  }
  return 0;
}

function isLoopbackHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === '127.0.0.1' || lower === 'localhost' || lower === '::1' || lower === '[::1]';
}

function parseChecksumLine(content: string, targetFileName: string): string | null {
  const targetLower = targetFileName.toLowerCase();
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const match = /^([0-9a-fA-F]{64})\s+[* ]?(.+)$/.exec(line);
    if (!match) continue;
    const fileName = path.basename(match[2].trim()).toLowerCase();
    if (fileName === targetLower) {
      return match[1].toLowerCase();
    }
  }
  return null;
}

export class UpdateService {
  private status: UpdateStatus;
  private feedUrlOverride: string | null = null;
  private dryRunInstall = false;
  private pendingInstallerAsset: ValidatedAsset | null = null;
  private pendingChecksumAsset: ValidatedAsset | null = null;
  private downloadedInstallerPath: string | null = null;
  private initialTimer: NodeJS.Timeout | null = null;
  private periodicTimer: NodeJS.Timeout | null = null;
  private activeCheckPromise: Promise<UpdateStatus> | null = null;
  private activeDownloadPromise: Promise<UpdateStatus> | null = null;
  private disposed = false;

  constructor(
    private readonly getAutoCheckEnabled: () => boolean,
    private readonly onStatusChanged: () => void,
    private readonly isSmokeTest = false
  ) {
    this.status = {
      phase: 'idle',
      currentVersion: app.getVersion(),
      latestVersion: null,
      releaseName: null,
      releaseNotes: null,
      releaseUrl: null,
      downloadedBytes: 0,
      totalBytes: 0,
      errorMessage: null,
      checkedAt: null
    };
  }

  getStatus(): UpdateStatus {
    return { ...this.status };
  }

  getSilentInstallArgs(): readonly string[] {
    return SILENT_NSIS_UPDATE_ARGS;
  }

  setFeedUrlForTest(url: string | null): void {
    if (app.isPackaged) return;
    this.feedUrlOverride = url;
  }

  setDryRunInstallForTest(enabled: boolean): void {
    if (app.isPackaged) return;
    this.dryRunInstall = enabled;
  }

  startBackgroundChecks(): void {
    if (!app.isPackaged || this.isSmokeTest || this.disposed) return;
    this.disposeTimers();

    this.initialTimer = setTimeout(() => {
      this.initialTimer = null;
      if (!this.disposed && this.getAutoCheckEnabled()) {
        void this.checkForUpdates();
      }
    }, INITIAL_CHECK_DELAY_MS);

    this.periodicTimer = setInterval(() => {
      if (!this.disposed && this.getAutoCheckEnabled()) {
        void this.checkForUpdates();
      }
    }, PERIODIC_CHECK_INTERVAL_MS);
  }

  dispose(): void {
    this.disposed = true;
    this.disposeTimers();
  }

  private disposeTimers(): void {
    if (this.initialTimer) {
      clearTimeout(this.initialTimer);
      this.initialTimer = null;
    }
    if (this.periodicTimer) {
      clearInterval(this.periodicTimer);
      this.periodicTimer = null;
    }
  }

  private resolveFeedUrl(): string {
    if (!app.isPackaged) {
      if (this.feedUrlOverride) return this.feedUrlOverride;
      const envUrl = process.env.APHRODITE_UPDATE_FEED_URL?.trim();
      if (envUrl) return envUrl;
    }
    return DEFAULT_FEED_URL;
  }

  private getAllowedTestFeedOrigin(): string | null {
    if (app.isPackaged) return null;
    const feedUrl = this.resolveFeedUrl();
    if (feedUrl === DEFAULT_FEED_URL) return null;
    try {
      const parsed = new URL(feedUrl);
      if ((parsed.protocol === 'http:' || parsed.protocol === 'https:') && isLoopbackHost(parsed.hostname)) {
        return parsed.origin;
      }
    } catch {
      return null;
    }
    return null;
  }

  private isAllowedAssetUrl(rawUrl: string): boolean {
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return false;
    }

    if (!app.isPackaged) {
      const testOrigin = this.getAllowedTestFeedOrigin();
      if (testOrigin && parsed.origin === testOrigin) {
        return true;
      }
    }

    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (host === 'github.com') {
      return parsed.pathname.toLowerCase().startsWith('/soundsmell/aphrodite/');
    }
    if (host === 'githubusercontent.com' || host.endsWith('.githubusercontent.com')) {
      return true;
    }
    return false;
  }

  private isAllowedReleasePageUrl(rawUrl: string): boolean {
    try {
      const parsed = new URL(rawUrl);
      if (!app.isPackaged) {
        const testOrigin = this.getAllowedTestFeedOrigin();
        if (testOrigin && parsed.origin === testOrigin) return true;
      }
      return (
        parsed.protocol === 'https:' &&
        parsed.hostname.toLowerCase() === 'github.com' &&
        parsed.pathname.toLowerCase().startsWith('/soundsmell/aphrodite/')
      );
    } catch {
      return false;
    }
  }

  private setStatus(patch: Partial<UpdateStatus>, broadcast = true): void {
    this.status = { ...this.status, ...patch };
    if (broadcast && !this.disposed) {
      this.onStatusChanged();
    }
  }

  async checkForUpdates(): Promise<UpdateStatus> {
    if (this.activeCheckPromise) return this.activeCheckPromise;
    if (this.status.phase === 'downloading') return this.getStatus();

    this.activeCheckPromise = this.performCheck().finally(() => {
      this.activeCheckPromise = null;
    });
    return this.activeCheckPromise;
  }

  private async performCheck(): Promise<UpdateStatus> {
    const previousLatestVersion = this.status.latestVersion;
    this.setStatus({
      phase: 'checking',
      currentVersion: app.getVersion(),
      errorMessage: null
    });

    try {
      const feedUrl = this.resolveFeedUrl();
      const response = await net.fetch(feedUrl, {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': `Aphrodite/${app.getVersion()}`
        },
        signal: AbortSignal.timeout(15_000)
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status} ${response.statusText}`.trim());
      }

      const payload = (await response.json()) as GitHubReleasePayload;
      if (!payload || typeof payload !== 'object' || typeof payload.tag_name !== 'string') {
        throw new Error('Invalid release payload');
      }

      const latestVersion = payload.tag_name.trim().replace(/^v/i, '');
      const releaseName =
        typeof payload.name === 'string' && payload.name.trim()
          ? payload.name.trim()
          : payload.tag_name.trim();
      const releaseNotes = typeof payload.body === 'string' ? payload.body : null;
      const releaseUrl =
        typeof payload.html_url === 'string' && this.isAllowedReleasePageUrl(payload.html_url)
          ? payload.html_url
          : null;

      if (previousLatestVersion && previousLatestVersion !== latestVersion) {
        this.downloadedInstallerPath = null;
      }

      const rawAssets = Array.isArray(payload.assets)
        ? (payload.assets as GitHubReleaseAsset[])
        : [];
      let installerAsset: ValidatedAsset | null = null;
      let checksumAsset: ValidatedAsset | null = null;

      for (const rawAsset of rawAssets) {
        if (!rawAsset || typeof rawAsset !== 'object') continue;
        const name = typeof rawAsset.name === 'string' ? path.basename(rawAsset.name.trim()) : '';
        const url =
          typeof rawAsset.browser_download_url === 'string'
            ? rawAsset.browser_download_url.trim()
            : '';
        const size =
          typeof rawAsset.size === 'number' && Number.isFinite(rawAsset.size) && rawAsset.size >= 0
            ? rawAsset.size
            : 0;
        if (!name || !url || !this.isAllowedAssetUrl(url)) continue;

        if (!installerAsset && INSTALLER_ASSET_RE.test(name)) {
          installerAsset = { name, url, size };
        } else if (!checksumAsset && name === CHECKSUM_ASSET_NAME) {
          checksumAsset = { name, url, size };
        }
      }

      const currentVersion = app.getVersion();
      const isNewer = compareSemver(latestVersion, currentVersion) > 0;
      const checkedAt = Date.now();

      if (!isNewer) {
        this.pendingInstallerAsset = null;
        this.pendingChecksumAsset = null;
        this.downloadedInstallerPath = null;
        this.setStatus({
          phase: 'up-to-date',
          currentVersion,
          latestVersion,
          releaseName,
          releaseNotes,
          releaseUrl,
          downloadedBytes: 0,
          totalBytes: 0,
          errorMessage: null,
          checkedAt
        });
        return this.getStatus();
      }

      if (!installerAsset) {
        this.pendingInstallerAsset = null;
        this.pendingChecksumAsset = null;
        this.setStatus({
          phase: 'error',
          currentVersion,
          latestVersion,
          releaseName,
          releaseNotes,
          releaseUrl,
          downloadedBytes: 0,
          totalBytes: 0,
          errorMessage: 'Windows installer asset not found in release',
          checkedAt
        });
        return this.getStatus();
      }

      this.pendingInstallerAsset = installerAsset;
      this.pendingChecksumAsset = checksumAsset;

      const alreadyDownloaded =
        this.downloadedInstallerPath !== null &&
        path.basename(this.downloadedInstallerPath) === installerAsset.name &&
        fs.existsSync(this.downloadedInstallerPath);

      this.setStatus({
        phase: alreadyDownloaded ? 'downloaded' : 'available',
        currentVersion,
        latestVersion,
        releaseName,
        releaseNotes,
        releaseUrl,
        downloadedBytes: alreadyDownloaded ? installerAsset.size : 0,
        totalBytes: installerAsset.size,
        errorMessage: null,
        checkedAt
      });
      return this.getStatus();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to check for updates';
      this.setStatus({
        phase: 'error',
        errorMessage: message,
        checkedAt: Date.now()
      });
      return this.getStatus();
    }
  }

  async downloadUpdate(): Promise<UpdateStatus> {
    if (this.activeDownloadPromise) return this.activeDownloadPromise;
    if (
      this.status.phase === 'downloaded' &&
      this.downloadedInstallerPath &&
      fs.existsSync(this.downloadedInstallerPath)
    ) {
      return this.getStatus();
    }
    if (!this.pendingInstallerAsset) {
      this.setStatus({
        phase: 'error',
        errorMessage: 'No downloadable update available'
      });
      return this.getStatus();
    }

    this.activeDownloadPromise = this.performDownload(
      this.pendingInstallerAsset,
      this.pendingChecksumAsset
    ).finally(() => {
      this.activeDownloadPromise = null;
    });
    return this.activeDownloadPromise;
  }

  private async performDownload(
    asset: ValidatedAsset,
    checksumAsset: ValidatedAsset | null
  ): Promise<UpdateStatus> {
    const updaterDir = path.join(app.getPath('temp'), 'aphrodite-updater');
    const safeName = path.basename(asset.name);
    const partPath = path.join(updaterDir, `${safeName}.part`);
    const finalPath = path.join(updaterDir, safeName);

    this.setStatus({
      phase: 'downloading',
      downloadedBytes: 0,
      totalBytes: asset.size,
      errorMessage: null
    });

    try {
      await fs.promises.mkdir(updaterDir, { recursive: true });
      await fs.promises.rm(partPath, { force: true });

      const response = await net.fetch(asset.url, {
        redirect: 'follow',
        headers: {
          'User-Agent': `Aphrodite/${app.getVersion()}`
        }
      });

      if (!response.ok || !response.body) {
        throw new Error(`Download failed: HTTP ${response.status}`);
      }

      const contentLengthHeader = Number(response.headers.get('content-length') ?? '0');
      const totalBytes =
        asset.size > 0
          ? asset.size
          : Number.isFinite(contentLengthHeader) && contentLengthHeader > 0
            ? contentLengthHeader
            : 0;

      if (totalBytes !== this.status.totalBytes) {
        this.setStatus({ totalBytes }, false);
      }

      const hash = createHash('sha256');
      const writeStream = fs.createWriteStream(partPath);
      const reader = response.body.getReader();
      let downloadedBytes = 0;
      let lastBroadcastAt = 0;

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!value || value.byteLength === 0) continue;

          hash.update(value);
          downloadedBytes += value.byteLength;

          if (!writeStream.write(value)) {
            await new Promise<void>((resolve, reject) => {
              writeStream.once('drain', resolve);
              writeStream.once('error', reject);
            });
          }

          const now = Date.now();
          if (now - lastBroadcastAt >= PROGRESS_BROADCAST_INTERVAL_MS) {
            lastBroadcastAt = now;
            this.setStatus({ downloadedBytes, totalBytes });
          }
        }

        await new Promise<void>((resolve, reject) => {
          writeStream.once('finish', resolve);
          writeStream.once('error', reject);
          writeStream.end();
        });
      } catch (streamErr) {
        writeStream.destroy();
        await fs.promises.rm(partPath, { force: true }).catch(() => {});
        throw streamErr;
      }

      const actualSha256 = hash.digest('hex').toLowerCase();

      if (checksumAsset) {
        const expectedSha256 = await this.fetchExpectedChecksum(checksumAsset.url, safeName);
        if (!expectedSha256 || expectedSha256 !== actualSha256) {
          await fs.promises.rm(partPath, { force: true }).catch(() => {});
          throw new Error('SHA-256 verification failed');
        }
      }

      await fs.promises.rm(finalPath, { force: true }).catch(() => {});
      await fs.promises.rename(partPath, finalPath);
      this.downloadedInstallerPath = finalPath;

      this.setStatus({
        phase: 'downloaded',
        downloadedBytes,
        totalBytes: totalBytes || downloadedBytes,
        errorMessage: null
      });
      return this.getStatus();
    } catch (err) {
      await fs.promises.rm(partPath, { force: true }).catch(() => {});
      const message = err instanceof Error ? err.message : 'Download failed';
      this.setStatus({
        phase: 'error',
        errorMessage: message
      });
      return this.getStatus();
    }
  }

  private async fetchExpectedChecksum(checksumUrl: string, assetName: string): Promise<string | null> {
    try {
      const response = await net.fetch(checksumUrl, {
        redirect: 'follow',
        headers: {
          'User-Agent': `Aphrodite/${app.getVersion()}`
        },
        signal: AbortSignal.timeout(15_000)
      });
      if (!response.ok) return null;
      const text = await response.text();
      return parseChecksumLine(text, assetName);
    } catch {
      return null;
    }
  }

  installUpdate(): boolean {
    if (
      this.status.phase !== 'downloaded' ||
      !this.downloadedInstallerPath ||
      !fs.existsSync(this.downloadedInstallerPath)
    ) {
      return false;
    }

    if (this.dryRunInstall && !app.isPackaged) {
      return true;
    }

    const child = spawn(this.downloadedInstallerPath, [...SILENT_NSIS_UPDATE_ARGS], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true
    });
    child.unref();
    app.quit();
    return true;
  }
}
