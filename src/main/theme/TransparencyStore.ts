import type { WebContents, WebContentsView } from 'electron';
import { getHostname } from '@shared/utils/url';
import type { LocalStateStore } from '../storage/LocalStateStore';

function buildTransparentCss(isDark: boolean): string {
  return `
:root {
  color-scheme: ${isDark ? 'dark' : 'light'} !important;
}
html, body, ytd-app, ytd-page-manager, #app, #root, #__next {
  background: transparent !important;
  background-color: transparent !important;
}
`;
}

export class TransparencyStore {
  private readonly insertedCssKeys = new Map<number, string>();
  private readonly cssQueues = new Map<number, Promise<void>>();

  constructor(
    private readonly stateStore: LocalStateStore,
    private readonly isEffectiveDark: () => boolean = () => true
  ) {}

  isHostnameTransparent(url: string): boolean {
    const hostname = getHostname(url);
    if (!hostname) return false;
    const sites = this.stateStore.getTransparentSites();
    return Object.hasOwn(sites, hostname) && Boolean(sites[hostname]);
  }

  clearStaleKey(webContentsId: number): void {
    this.insertedCssKeys.delete(webContentsId);
  }

  cleanup(webContentsId: number): void {
    this.insertedCssKeys.delete(webContentsId);
    this.cssQueues.delete(webContentsId);
  }

  toggleHostname(url: string): boolean | null {
    const hostname = getHostname(url);
    if (!hostname) return null;
    const next = !this.isHostnameTransparent(url);
    this.stateStore.setTransparentSite(hostname, next);
    return next;
  }

  applyBackgroundSync(view: WebContentsView, url: string): boolean {
    const enabled = this.isHostnameTransparent(url);
    const opaqueBg = this.isEffectiveDark() ? '#14161b' : '#ffffff';
    view.setBackgroundColor(enabled ? '#00000000' : opaqueBg);
    return enabled;
  }

  async syncCss(webContents: WebContents, url: string): Promise<boolean> {
    const enabled = this.isHostnameTransparent(url);
    const wcId = webContents.id;
    const previous = this.cssQueues.get(wcId) ?? Promise.resolve();
    const task = previous
      .catch(() => {})
      .then(async () => {
        if (webContents.isDestroyed()) return;
        if (enabled) await this.insertCss(webContents);
        else await this.removeCss(webContents);
      });
    this.cssQueues.set(wcId, task);
    try {
      await task;
    } finally {
      if (this.cssQueues.get(wcId) === task) this.cssQueues.delete(wcId);
    }
    return enabled;
  }

  async applyToView(
    webContents: WebContents,
    view: WebContentsView,
    url: string
  ): Promise<boolean> {
    this.applyBackgroundSync(view, url);
    return this.syncCss(webContents, url);
  }

  async reapplyOpenTabs(
    tabs: Iterable<{ wc: WebContents; view: WebContentsView; url: string }>
  ): Promise<void> {
    await Promise.all(
      Array.from(tabs)
        .filter((tab) => !tab.wc.isDestroyed())
        .map((tab) => this.applyToView(tab.wc, tab.view, tab.url))
    );
  }

  private async insertCss(webContents: WebContents): Promise<void> {
    if (webContents.isDestroyed()) return;
    const wcId = webContents.id;
    await this.removeCss(webContents);
    if (webContents.isDestroyed()) return;
    try {
      const css = buildTransparentCss(this.isEffectiveDark());
      const key = await webContents.insertCSS(css, { cssOrigin: 'user' });
      if (webContents.isDestroyed()) {
        this.insertedCssKeys.delete(wcId);
        return;
      }
      const prevKey = this.insertedCssKeys.get(wcId);
      if (prevKey && prevKey !== key) {
        try {
          await webContents.removeInsertedCSS(prevKey);
        } catch {
          // Ignore stale key
        }
      }
      this.insertedCssKeys.set(wcId, key);
    } catch {
      // Ignore if frame is mid-navigation
    }
  }

  private async removeCss(webContents: WebContents): Promise<void> {
    if (webContents.isDestroyed()) return;
    const existingKey = this.insertedCssKeys.get(webContents.id);
    if (!existingKey) return;
    this.insertedCssKeys.delete(webContents.id);
    try {
      await webContents.removeInsertedCSS(existingKey);
    } catch {
      // Ignore stale key
    }
  }
}
