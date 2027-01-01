import fs from 'node:fs';
import path from 'node:path';
import { app, net, session } from 'electron';
import { ElectronBlocker, fromElectronDetails } from '@ghostery/adblocker-electron';
import type { BrowserSettings } from '@shared/types/settings';
import { getHostname } from '@shared/utils/url';
import type { LocalStateStore } from '../storage/LocalStateStore';
import {
  CORE_NETWORK_RULES,
  GENERIC_COSMETIC_CSS,
  YOUTUBE_COSMETIC_CSS,
  YOUTUBE_SCRIPTLET_SOURCE
} from './ScriptletCache';

const YOUTUBE_HOST_RE = /(^|\.)youtube\.com$|(^|\.)youtu\.be$|(^|\.)youtube-nocookie\.com$/i;

// Never let cosmetic/network filter lists interfere with an account flow.
// Blocking a single GSI/telemetry subresource here makes Google show the
// generic "browser may not be secure" error instead of the login form.
const LOGIN_FLOW_HOSTS = new Set([
  'accounts.google.com',
  'accounts.youtube.com',
  'myaccount.google.com',
  'login.microsoftonline.com',
  'login.live.com',
  'appleid.apple.com',
  'id.naver.com',
  'nid.naver.com',
  'kauth.kakao.com',
  'accounts.kakao.com',
  'logins.daum.net'
]);

function fastHostname(url: string): string | null {
  let start: number;
  if (url.startsWith('https://')) {
    start = 8;
  } else if (url.startsWith('http://')) {
    start = 7;
  } else if (url.startsWith('wss://')) {
    start = 6;
  } else if (url.startsWith('ws://')) {
    start = 5;
  } else {
    return null;
  }

  const len = url.length;
  let end = len;
  for (let i = start; i < len; i += 1) {
    const ch = url.charCodeAt(i);
    if (ch === 47 /* / */ || ch === 58 /* : */ || ch === 63 /* ? */ || ch === 35 /* # */) {
      end = i;
      break;
    }
    if (ch === 64 /* @ */ || ch === 91 /* [ */) {
      return getHostname(url);
    }
  }
  if (end <= start) return null;
  return url.slice(start, end).toLowerCase();
}

function isLoginFlowUrl(url: string): boolean {
  const host = fastHostname(url);
  return Boolean(host && LOGIN_FLOW_HOSTS.has(host));
}

export interface SyncScriptletPayload {
  css: string;
  script: string;
}

export class BlockerService {
  private readonly cachePath: string;
  private readonly attachedSessions = new WeakSet<Electron.Session>();
  private blocker: ElectronBlocker | null = null;
  private blockedCount = 0;
  private engineReady = false;
  private updating = false;
  private engineGeneration = 0;
  private statsBroadcastTimer: NodeJS.Timeout | null = null;

  private cachedAdblockEnabled = true;
  private cachedYoutubeScriptletEnabled = true;
  private cachedWhitelist = new Set<string>();
  private lastSettingsRef: BrowserSettings | null = null;

  constructor(
    private readonly stateStore: LocalStateStore,
    private readonly resolveTabUrl: (webContentsId: number) => string | undefined,
    private readonly isUiWebContents: (webContentsId: number) => boolean,
    private readonly onStateChange: () => void
  ) {
    this.cachePath = path.join(app.getPath('userData'), 'adblock-engine.bin');
    this.syncSettings();
  }

  syncSettings(): void {
    const settings = this.stateStore.getSettings();
    this.lastSettingsRef = settings;
    this.cachedAdblockEnabled = settings.adblockEnabled;
    this.cachedYoutubeScriptletEnabled = settings.youtubeScriptletEnabled;
    this.cachedWhitelist = new Set(settings.adblockWhitelist.map((host) => host.toLowerCase()));
  }

  private ensureSettingsSynced(): void {
    if (this.stateStore.getSettings() !== this.lastSettingsRef) {
      this.syncSettings();
    }
  }

  getBlockedCount(): number {
    return this.blockedCount;
  }

  isEngineReady(): boolean {
    return this.engineReady;
  }

  dispose(): void {
    if (this.statsBroadcastTimer) {
      clearTimeout(this.statsBroadcastTimer);
      this.statsBroadcastTimer = null;
    }
  }

  private bumpBlockedCount(): void {
    this.blockedCount += 1;
    if (this.statsBroadcastTimer) return;
    this.statsBroadcastTimer = setTimeout(() => {
      this.statsBroadcastTimer = null;
      this.onStateChange();
    }, 1500);
  }

  initialize(): void {
    this.syncSettings();
    // 1. Synchronously parse tiny instant core engine so blocking works from millisecond 0
    // without blocking cold startup on disk reads or large binary deserialization.
    try {
      this.blocker = ElectronBlocker.parse(CORE_NETWORK_RULES, {
        loadCosmeticFilters: false,
        loadNetworkFilters: true,
        enableMutationObserver: false
      });
      this.engineReady = true;
    } catch (err) {
      console.warn('[BlockerService] Failed to parse core adblock rules:', err);
      this.blocker = null;
      this.engineReady = false;
    }

    this.attachToSession(session.defaultSession);
  }

  /**
   * Asynchronously upgrade from `CORE_NETWORK_RULES` to the cached full engine
   * (`adblock-engine.bin`) in the background after the window is already visible.
   */
  async loadCachedEngineAsync(): Promise<void> {
    const gen = this.engineGeneration;
    let bytes: Buffer;
    try {
      bytes = await fs.promises.readFile(this.cachePath);
    } catch (err: unknown) {
      const code = (err as { code?: string } | null)?.code;
      if (code !== 'ENOENT') {
        console.warn('[BlockerService] Failed to read cached adblock engine:', err);
      }
      return;
    }

    try {
      const deserialized = ElectronBlocker.deserialize(new Uint8Array(bytes));
      if (this.engineGeneration === gen && !this.updating) {
        this.blocker = deserialized;
        this.engineReady = true;
        this.onStateChange();
      }
    } catch (err) {
      console.warn('[BlockerService] Failed to deserialize cached adblock engine:', err);
    }
  }

  attachToSession(ses: Electron.Session): void {
    if (this.attachedSessions.has(ses)) return;
    this.attachedSessions.add(ses);
    this.attachSessionHooks(ses);
  }

  private attachSessionHooks(ses: Electron.Session): void {
    ses.webRequest.onBeforeRequest(
      { urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] },
      (details, callback) => {
        this.ensureSettingsSynced();
        const blocker = this.blocker;
        if (!blocker || !this.cachedAdblockEnabled) {
          callback({});
          return;
        }

        if (details.resourceType === 'mainFrame') {
          callback({});
          return;
        }

        if (typeof details.webContentsId === 'number' && this.isUiWebContents(details.webContentsId)) {
          callback({});
          return;
        }

        const url = details.url;
        if (!url || isLoginFlowUrl(url)) {
          callback({});
          return;
        }

        if (this.cachedWhitelist.size > 0) {
          const pageUrl =
            (typeof details.webContentsId === 'number'
              ? this.resolveTabUrl(details.webContentsId)
              : undefined) ||
            details.referrer ||
            url;

          if (this.isUrlWhitelisted(pageUrl)) {
            callback({});
            return;
          }
        }

        try {
          const req = fromElectronDetails(details);
          if (blocker.config.guessRequestTypeFromUrl && req.type === 'other') {
            req.guessTypeOfRequest();
          }
          const { redirect, match } = blocker.match(req);
          if (redirect) {
            this.bumpBlockedCount();
            callback({ redirectURL: redirect.dataUrl });
            return;
          }
          if (match) {
            this.bumpBlockedCount();
            callback({ cancel: true });
            return;
          }
        } catch {
          // Never break web requests on parser edge cases
        }

        callback({});
      }
    );

    ses.webRequest.onHeadersReceived(
      { urls: ['http://*/*', 'https://*/*'], types: ['mainFrame', 'subFrame'] },
      (details, callback) => {
        this.ensureSettingsSynced();
        const blocker = this.blocker;
        if (!blocker || !this.cachedAdblockEnabled) {
          callback({});
          return;
        }

        if (typeof details.webContentsId === 'number' && this.isUiWebContents(details.webContentsId)) {
          callback({});
          return;
        }

        if (isLoginFlowUrl(details.url)) {
          callback({});
          return;
        }

        if (this.cachedWhitelist.size > 0) {
          const pageUrl =
            (typeof details.webContentsId === 'number'
              ? this.resolveTabUrl(details.webContentsId)
              : undefined) || details.url;

          if (this.isUrlWhitelisted(pageUrl)) {
            callback({});
            return;
          }
        }

        try {
          const rawCsp = blocker.getCSPDirectives(fromElectronDetails(details));
          if (!rawCsp) {
            callback({});
            return;
          }
          const policies = rawCsp.split(';').map((csp) => csp.trim());
          const responseHeaders = { ...(details.responseHeaders ?? {}) };
          for (const [name, values] of Object.entries(responseHeaders)) {
            if (name.toLowerCase() === 'content-security-policy') {
              policies.push(...values);
              delete responseHeaders[name];
            }
          }
          responseHeaders['content-security-policy'] = [policies.join(';')];
          callback({ responseHeaders });
          return;
        } catch {
          // Fallback to unmodified headers
        }

        callback({});
      }
    );
  }

  isHostnameWhitelisted(hostname: string | null): boolean {
    if (!hostname) return false;
    this.ensureSettingsSynced();
    if (this.cachedWhitelist.size === 0) return false;
    return this.cachedWhitelist.has(hostname.toLowerCase());
  }

  isUrlWhitelisted(url: string): boolean {
    this.ensureSettingsSynced();
    if (this.cachedWhitelist.size === 0) return false;
    return this.isHostnameWhitelisted(fastHostname(url));
  }

  toggleHostnameWhitelist(url: string): boolean | null {
    const host = fastHostname(url);
    if (!host) return null;
    const settings = this.stateStore.getSettings();
    const exists = settings.adblockWhitelist.includes(host);
    const next = exists
      ? settings.adblockWhitelist.filter((h) => h !== host)
      : [...settings.adblockWhitelist, host];
    this.stateStore.updateSettings({ adblockWhitelist: next });
    this.syncSettings();
    return !exists;
  }

  getSyncScriptletsForUrl(rawUrl: string, topPageUrl?: string): SyncScriptletPayload {
    this.ensureSettingsSynced();
    if (
      !this.cachedAdblockEnabled ||
      isLoginFlowUrl(rawUrl) ||
      (topPageUrl && isLoginFlowUrl(topPageUrl)) ||
      (topPageUrl && this.isUrlWhitelisted(topPageUrl)) ||
      this.isUrlWhitelisted(rawUrl)
    ) {
      return { css: '', script: '' };
    }

    const host = fastHostname(rawUrl);
    if (host && YOUTUBE_HOST_RE.test(host)) {
      return {
        css: YOUTUBE_COSMETIC_CSS,
        script: this.cachedYoutubeScriptletEnabled ? YOUTUBE_SCRIPTLET_SOURCE : ''
      };
    }

    return {
      css: GENERIC_COSMETIC_CSS,
      script: ''
    };
  }

  async updateFilters(): Promise<boolean> {
    if (this.updating) return false;
    this.updating = true;
    try {
      const fetchAdapter = ((input: string | URL | Request, init?: RequestInit) =>
        net.fetch(input.toString(), init as Parameters<typeof net.fetch>[1])) as unknown as typeof fetch;

      const fullEngine = await ElectronBlocker.fromPrebuiltAdsAndTracking(fetchAdapter, {
        path: this.cachePath,
        read: (p) => fs.promises.readFile(p),
        write: (p, data) => fs.promises.writeFile(p, data)
      });

      this.engineGeneration += 1;
      this.blocker = fullEngine;
      this.engineReady = true;
      this.onStateChange();
      return true;
    } catch (err) {
      console.warn('[BlockerService] Failed to download remote filter update:', err);
      return false;
    } finally {
      this.updating = false;
    }
  }
}
