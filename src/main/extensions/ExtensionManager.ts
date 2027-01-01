import fs from 'node:fs';
import path from 'node:path';
import { app, session, type BrowserWindow } from 'electron';
import { ElectronChromeExtensions } from 'electron-chrome-extensions';
import { installChromeWebStore, uninstallExtension } from 'electron-chrome-web-store';
import type { InstalledExtensionInfo } from '@shared/types/settings';

function readExtensionIconDataUrl(ext: Electron.Extension): string {
  try {
    const manifest = ext.manifest as {
      icons?: Record<string, string>;
      action?: { default_icon?: string | Record<string, string> };
      browser_action?: { default_icon?: string | Record<string, string> };
    };
    const actionIcon = manifest.action?.default_icon ?? manifest.browser_action?.default_icon;
    let relPath: string | undefined;
    if (typeof actionIcon === 'string') {
      relPath = actionIcon;
    } else if (actionIcon && typeof actionIcon === 'object') {
      const keys = Object.keys(actionIcon).sort((a, b) => Number(b) - Number(a));
      relPath = actionIcon[keys[0]];
    } else if (manifest.icons && typeof manifest.icons === 'object') {
      const keys = Object.keys(manifest.icons).sort((a, b) => Number(b) - Number(a));
      relPath = manifest.icons[keys[0]];
    }
    if (!relPath) return '';

    const baseDir = path.resolve(ext.path);
    const resolved = path.resolve(baseDir, relPath.replace(/^\/+/, ''));
    const rel = path.relative(baseDir, resolved);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel) || !fs.existsSync(resolved)) {
      return '';
    }
    const extName = path.extname(resolved).toLowerCase();
    const mime =
      extName === '.svg'
        ? 'image/svg+xml'
        : extName === '.jpg' || extName === '.jpeg'
          ? 'image/jpeg'
          : extName === '.webp'
            ? 'image/webp'
            : 'image/png';
    const bytes = fs.readFileSync(resolved);
    if (bytes.byteLength > 131_072) return '';
    return `data:${mime};base64,${bytes.toString('base64')}`;
  } catch {
    return '';
  }
}

export class ExtensionManager {
  private readonly extensionsDir: string;
  private chromeExtensions: ElectronChromeExtensions | null = null;
  private initialized = false;
  private extensionInfoCache: InstalledExtensionInfo[] | null = null;
  private readonly pendingTabs = new Set<Electron.WebContents>();
  private pendingSelectedTab: Electron.WebContents | null = null;

  constructor(
    private readonly getWindow: () => BrowserWindow,
    private readonly tabBridge: {
      createTab: (url: string, activate: boolean) => Promise<string>;
      switchTabByWc: (wc: Electron.WebContents) => void;
      closeTabByWc: (wc: Electron.WebContents) => Promise<void>;
      getWebContentsByTabId: (tabId: string) => Electron.WebContents | null;
    },
    private readonly onExtensionsChanged: () => void
  ) {
    this.extensionsDir = path.join(app.getPath('userData'), 'Extensions');
  }

  async initialize(enableWebStore = true): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;

    const ses = session.defaultSession;

    try {
      await fs.promises.mkdir(this.extensionsDir, { recursive: true });
      ElectronChromeExtensions.handleCRXProtocol(ses);

      this.chromeExtensions = new ElectronChromeExtensions({
        session: ses,
        createTab: async (details) => {
          const url = details.url || 'about:blank';
          const tabId = await this.tabBridge.createTab(url, details.active !== false);
          const wc = this.tabBridge.getWebContentsByTabId(tabId);
          if (!wc) {
            throw new Error('Failed to create extension tab');
          }
          return [wc, this.getWindow()];
        },
        selectTab: (tab) => {
          this.tabBridge.switchTabByWc(tab);
        },
        removeTab: (tab) => {
          void this.tabBridge.closeTabByWc(tab);
        }
      });

      // Register tabs opened before background extension initialization finished.
      for (const wc of this.pendingTabs) {
        if (!wc.isDestroyed()) {
          this.addTab(wc);
        }
      }
      this.pendingTabs.clear();
      if (this.pendingSelectedTab && !this.pendingSelectedTab.isDestroyed()) {
        this.selectTab(this.pendingSelectedTab);
      }
      this.pendingSelectedTab = null;

      const extApi = ses.extensions;
      const handleExtensionsChanged = () => {
        this.extensionInfoCache = null;
        this.onExtensionsChanged();
      };
      extApi?.on?.('extension-loaded', handleExtensionsChanged);
      extApi?.on?.('extension-unloaded', handleExtensionsChanged);

      if (enableWebStore) {
        await installChromeWebStore({
          session: ses,
          extensionsPath: this.extensionsDir,
          loadExtensions: true,
          allowUnpackedExtensions: false,
          autoUpdate: false
        });
        this.extensionInfoCache = null;
        this.onExtensionsChanged();
      }
    } catch (err) {
      console.warn('[ExtensionManager] Initialization warning:', err);
    }
  }

  addTab(wc: Electron.WebContents): void {
    if (!this.chromeExtensions) {
      if (!wc.isDestroyed()) {
        this.pendingTabs.add(wc);
        wc.once('destroyed', () => {
          this.pendingTabs.delete(wc);
          if (this.pendingSelectedTab === wc) this.pendingSelectedTab = null;
        });
      }
      return;
    }
    try {
      this.chromeExtensions.addTab(wc, this.getWindow());
    } catch {
      // Ignore if already tracked or destroyed
    }
  }

  selectTab(wc: Electron.WebContents): void {
    if (!this.chromeExtensions) {
      if (!wc.isDestroyed()) {
        this.pendingSelectedTab = wc;
      }
      return;
    }
    try {
      this.chromeExtensions.selectTab(wc);
    } catch {
      // Ignore
    }
  }

  removeTab(wc: Electron.WebContents): void {
    this.pendingTabs.delete(wc);
    if (this.pendingSelectedTab === wc) {
      this.pendingSelectedTab = null;
    }
    try {
      this.chromeExtensions?.removeTab(wc);
    } catch {
      // Ignore
    }
  }

  getExtensions(): InstalledExtensionInfo[] {
    if (this.extensionInfoCache) return this.extensionInfoCache;

    const ses = session.defaultSession;
    const rawList = ses.extensions?.getAllExtensions?.() ?? [];
    this.extensionInfoCache = rawList.map((ext) => {
      const manifest = ext.manifest as {
        action?: { default_popup?: string };
        browser_action?: { default_popup?: string };
        options_page?: string;
        options_ui?: { page?: string };
      };
      const popup = manifest.action?.default_popup ?? manifest.browser_action?.default_popup;
      const optionsPage = manifest.options_page ?? manifest.options_ui?.page;
      return {
        id: ext.id,
        name: ext.name,
        version: ext.version,
        iconDataUrl: readExtensionIconDataUrl(ext),
        hasPopup: Boolean(popup),
        optionsUrl: optionsPage ? new URL(optionsPage, ext.url).href : null
      };
    });
    return this.extensionInfoCache;
  }

  async activateExtensionAction(
    senderEvent: Electron.IpcMainInvokeEvent,
    extensionId: string,
    anchorRect: { x: number; y: number; width: number; height: number },
    eventType: 'click' | 'contextmenu'
  ): Promise<void> {
    const api = (
      this.chromeExtensions as unknown as {
        api?: {
          browserAction?: {
            activate: (
              sender: { type: 'frame'; sender: Electron.WebContents },
              details: unknown
            ) => void;
          };
        };
      } | null
    )?.api;

    if (api?.browserAction) {
      try {
        api.browserAction.activate(
          { type: 'frame', sender: senderEvent.sender },
          {
            eventType,
            extensionId,
            tabId: -1,
            alignment: 'bottom right',
            anchorRect
          }
        );
        return;
      } catch {
        // Fallback when no tracked web tab is currently active (e.g. showcase or settings tab)
      }
    }

    const found = this.getExtensions().find((e) => e.id === extensionId);
    if (found?.optionsUrl) {
      await this.tabBridge.createTab(found.optionsUrl, true);
    }
  }

  async uninstall(extensionId: string): Promise<void> {
    try {
      await uninstallExtension(extensionId, {
        session: session.defaultSession,
        extensionsPath: this.extensionsDir
      });
      this.extensionInfoCache = null;
      this.onExtensionsChanged();
    } catch (err) {
      console.warn('[ExtensionManager] Failed to uninstall extension:', extensionId, err);
    }
  }
}
