import fs from 'node:fs';
import path from 'node:path';
import { app, net, session } from 'electron';
import { ElectronBlocker, fromElectronDetails } from '@ghostery/adblocker-electron';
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

function isLoginFlowUrl(url: string): boolean {
  const host = getHostname(url);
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
  private statsBroadcastTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly stateStore: LocalStateStore,
    private readonly resolveTabUrl: (webContentsId: number) => string | undefined,
    private readonly isUiWebContents: (webContentsId: number) => boolean,
    private readonly onStateChange: () => void
  ) {
    this.cachePath = path.join(app.getPath('userData'), 'adblock-engine.bin');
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
    // 1. Synchronously load instant core engine so blocking works from millisecond 0
    try {
      if (fs.existsSync(this.cachePath)) {
        const bytes = fs.readFileSync(this.cachePath);
        this.blocker = ElectronBlocker.deserialize(new Uint8Array(bytes));
      } else {
        this.blocker = ElectronBlocker.parse(CORE_NETWORK_RULES, {
          loadCosmeticFilters: false,
          loadNetworkFilters: true,
          enableMutationObserver: false
        });
      }
      this.engineReady = true;
    } catch (err) {
      console.warn('[BlockerService] Failed to parse initial adblock rules:', err);
      this.blocker = ElectronBlocker.parse(CORE_NETWORK_RULES, {
        loadCosmeticFilters: false,
        loadNetworkFilters: true,
        enableMutationObserver: false
      });
      this.engineReady = true;
    }

    this.attachToSession(session.defaultSession);
  }

  attachToSession(ses: Electron.Session): void {
    if (this.attachedSessions.has(ses)) return;
    this.attachedSessions.add(ses);
    this.attachSessionHooks(ses);
  }

  private attachSessionHooks(ses: Electron.Session): void {
    ses.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (details, callback) => {
      if (!this.blocker || !this.stateStore.getSettings().adblockEnabled) {
        callback({});
        return;
      }

      if (typeof details.webContentsId === 'number' && this.isUiWebContents(details.webContentsId)) {
        callback({});
        return;
      }

      const url = details.url || '';
      if (
        url.startsWith('chrome-extension://') ||
        url.startsWith('aphrodite-media://') ||
        url.startsWith('devtools://') ||
        url.startsWith('file://')
      ) {
        callback({});
        return;
      }

      if (details.resourceType === 'mainFrame' || isLoginFlowUrl(url)) {
        callback({});
        return;
      }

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

      try {
        const req = fromElectronDetails(details);
        if (this.blocker.config.guessRequestTypeFromUrl && req.type === 'other') {
          req.guessTypeOfRequest();
        }
        const { redirect, match } = this.blocker.match(req);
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
    });

    ses.webRequest.onHeadersReceived({ urls: ['<all_urls>'] }, (details, callback) => {
      if (!this.blocker || !this.stateStore.getSettings().adblockEnabled) {
        callback({});
        return;
      }

      if (typeof details.webContentsId === 'number' && this.isUiWebContents(details.webContentsId)) {
        callback({});
        return;
      }

      if (
        (details.resourceType !== 'mainFrame' && details.resourceType !== 'subFrame') ||
        isLoginFlowUrl(details.url)
      ) {
        callback({});
        return;
      }

      const pageUrl =
        (typeof details.webContentsId === 'number'
          ? this.resolveTabUrl(details.webContentsId)
          : undefined) || details.url;

      if (this.isUrlWhitelisted(pageUrl)) {
        callback({});
        return;
      }

      try {
        const rawCsp = this.blocker.getCSPDirectives(fromElectronDetails(details));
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
    });
  }

  isHostnameWhitelisted(hostname: string | null): boolean {
    if (!hostname) return false;
    const norm = hostname.toLowerCase();
    return this.stateStore.getSettings().adblockWhitelist.includes(norm);
  }

  isUrlWhitelisted(url: string): boolean {
    return this.isHostnameWhitelisted(getHostname(url));
  }

  toggleHostnameWhitelist(url: string): boolean | null {
    const host = getHostname(url);
    if (!host) return null;
    const settings = this.stateStore.getSettings();
    const exists = settings.adblockWhitelist.includes(host);
    const next = exists
      ? settings.adblockWhitelist.filter((h) => h !== host)
      : [...settings.adblockWhitelist, host];
    this.stateStore.updateSettings({ adblockWhitelist: next });
    return !exists;
  }

  getSyncScriptletsForUrl(rawUrl: string, topPageUrl?: string): SyncScriptletPayload {
    const settings = this.stateStore.getSettings();
    if (
      !settings.adblockEnabled ||
      (topPageUrl && this.isUrlWhitelisted(topPageUrl)) ||
      this.isUrlWhitelisted(rawUrl)
    ) {
      return { css: '', script: '' };
    }

    const host = getHostname(rawUrl);
    if (host && YOUTUBE_HOST_RE.test(host)) {
      return {
        css: YOUTUBE_COSMETIC_CSS,
        script: settings.youtubeScriptletEnabled ? YOUTUBE_SCRIPTLET_SOURCE : ''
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
