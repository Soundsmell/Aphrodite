import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { clipboard, WebContentsView } from 'electron';
import { SHORTCUT_ACTIONS, type OverlayMode } from '@shared/types/settings';
import { matchesShortcut } from '@shared/utils/shortcuts';
import type { EssentialItem, TabState } from '@shared/types/tab';
import {
  getHostname,
  INTERNAL_SETTINGS_URL,
  isAllowedBrowserTabUrl,
  isInternalSettingsUrl,
  isSafeNavigationUrl,
  resolveInputToUrl
} from '@shared/utils/url';
import type { BlockerService } from '../adblock/BlockerService';
import type { ExtensionManager } from '../extensions/ExtensionManager';
import type { WebDeviceBridge } from '../hardware/WebDeviceBridge';
import {
  siteZoomKey,
  type LocalStateStore,
  type StoredSessionSnapshot,
  type StoredSessionTab
} from '../storage/LocalStateStore';
import type { TransparencyStore } from '../theme/TransparencyStore';
import type { ViewCoordinator } from '../window/ViewCoordinator';
import { getRendererEntry } from '../window/WindowManager';

interface InternalTab {
  state: TabState;
  view: WebContentsView | null;
  isInternalSettings: boolean;
  lastActiveAt: number;
  hasDirtyForm: boolean;
  pendingZoomRestore: number | null;
  lastZoomOrigin: string;
  loadGeneration: number;
  urlGeneration: number;
}

export interface TabManagerOptions {
  stateStore: LocalStateStore;
  transparencyStore: TransparencyStore;
  viewCoordinator: ViewCoordinator;
  browserSession: Electron.Session;
  isIncognito: boolean;
  getOverlayMode: () => OverlayMode;
  onOpenOverlay: (mode: Exclude<OverlayMode, 'none'>) => void;
  onCloseOverlay: () => void;
  onCycleSidebar: () => void;
  onOpenNewWindow: () => void;
  onOpenIncognito: () => void;
  onToggleFullscreen: () => void;
  onBroadcast: () => void;
}

export class TabManager {
  private readonly tabs = new Map<string, InternalTab>();
  private readonly tabOrder: string[] = [];
  private readonly tabIdByWcId = new Map<number, string>();
  private readonly internalSettingsWcIds = new Set<number>();
  private readonly closedTabStack: Array<{ url: string; title: string; favicon: string }> = [];
  private activeTabId: string | null = null;
  private shortcutCaptureEnabled = false;
  private blockerService: BlockerService | null = null;
  private extensionManager: ExtensionManager | null = null;
  private webDeviceBridge: WebDeviceBridge | null = null;

  private readonly stateStore: LocalStateStore;
  private readonly transparencyStore: TransparencyStore;
  private readonly viewCoordinator: ViewCoordinator;
  private readonly browserSession: Electron.Session;
  private readonly isIncognito: boolean;
  private readonly getOverlayMode: () => OverlayMode;
  private readonly onOpenOverlay: (mode: Exclude<OverlayMode, 'none'>) => void;
  private readonly onCloseOverlay: () => void;
  private readonly onCycleSidebar: () => void;
  private readonly onOpenNewWindow: () => void;
  private readonly onOpenIncognito: () => void;
  private readonly onToggleFullscreen: () => void;
  private readonly onBroadcast: () => void;

  constructor(opts: TabManagerOptions) {
    this.stateStore = opts.stateStore;
    this.transparencyStore = opts.transparencyStore;
    this.viewCoordinator = opts.viewCoordinator;
    this.browserSession = opts.browserSession;
    this.isIncognito = opts.isIncognito;
    this.getOverlayMode = opts.getOverlayMode;
    this.onOpenOverlay = opts.onOpenOverlay;
    this.onCloseOverlay = opts.onCloseOverlay;
    this.onCycleSidebar = opts.onCycleSidebar;
    this.onOpenNewWindow = opts.onOpenNewWindow;
    this.onOpenIncognito = opts.onOpenIncognito;
    this.onToggleFullscreen = opts.onToggleFullscreen;
    this.onBroadcast = opts.onBroadcast;
  }

  setIntegrations(
    blockerService: BlockerService,
    extensionManager: ExtensionManager | null,
    webDeviceBridge: WebDeviceBridge
  ): void {
    this.blockerService = blockerService;
    this.extensionManager = extensionManager;
    this.webDeviceBridge = webDeviceBridge;
  }

  private getLiveTabByWcId(wcId: number): InternalTab | null {
    const tabId = this.tabIdByWcId.get(wcId);
    if (!tabId) return null;
    const tab = this.tabs.get(tabId);
    if (tab?.view && !tab.view.webContents.isDestroyed() && tab.view.webContents.id === wcId) {
      return tab;
    }
    this.tabIdByWcId.delete(wcId);
    return null;
  }

  isInternalSettingsWebContents(wcId: number): boolean {
    return this.internalSettingsWcIds.has(wcId);
  }

  getInternalSettingsWebContents(): Electron.WebContents[] {
    const list: Electron.WebContents[] = [];
    for (const tab of this.tabs.values()) {
      if (tab.isInternalSettings && tab.view && !tab.view.webContents.isDestroyed()) {
        list.push(tab.view.webContents);
      }
    }
    return list;
  }

  getTabUrlByWcId(wcId: number): string | undefined {
    return this.getLiveTabByWcId(wcId)?.state.url;
  }

  getTabViewByWcId(wcId: number): WebContentsView | null {
    return this.getLiveTabByWcId(wcId)?.view ?? null;
  }

  markFormDirtyByWcId(wcId: number, dirty: boolean): void {
    const tab = this.getLiveTabByWcId(wcId);
    if (tab) tab.hasDirtyForm = dirty;
  }

  getTabWebContents(tabId: string): Electron.WebContents | null {
    const view = this.tabs.get(tabId)?.view;
    return view && !view.webContents.isDestroyed() ? view.webContents : null;
  }

  switchTabByWebContents(wc: Electron.WebContents): void {
    const tab = this.getLiveTabByWcId(wc.id);
    if (tab) this.switchTab(tab.state.id);
  }

  async closeTabByWebContents(wc: Electron.WebContents): Promise<void> {
    const tab = this.getLiveTabByWcId(wc.id);
    if (tab) await this.closeTab(tab.state.id);
  }

  getTabs(): TabState[] {
    return this.tabOrder
      .map((id) => this.tabs.get(id)?.state)
      .filter((t): t is TabState => Boolean(t));
  }

  getActiveTabId(): string | null {
    return this.activeTabId;
  }

  getActiveTab(): InternalTab | null {
    if (!this.activeTabId) return null;
    return this.tabs.get(this.activeTabId) ?? null;
  }

  getTabState(tabId: string): TabState | null {
    return this.tabs.get(tabId)?.state ?? null;
  }

  disposeAll(): void {
    const entries = Array.from(this.tabs.values());
    this.tabs.clear();
    this.tabOrder.length = 0;
    this.tabIdByWcId.clear();
    this.activeTabId = null;
    for (const target of entries) {
      this.destroyTabResources(target);
    }
  }

  handleAcceleratorInput(
    event: Electron.Event,
    input: Electron.Input,
    targetWc?: Electron.WebContents
  ): void {
    if (input.type !== 'keyDown') return;
    if (
      this.shortcutCaptureEnabled &&
      targetWc &&
      this.isInternalSettingsWebContents(targetWc.id)
    ) {
      return;
    }
    const ctrl = input.control || input.meta;
    const key = input.key.toLowerCase();
    const bindings = this.stateStore.getSettings().shortcutBindings;
    const action = SHORTCUT_ACTIONS.find(
      (candidate) =>
        candidate !== 'googleAi' &&
        candidate !== 'gemini' &&
        matchesShortcut(input, bindings[candidate])
    );

    if (action) {
      if (action === 'closeTab' && !this.activeTabId) return;
      if (action === 'bookmark' && (!this.activeTabId || this.isIncognito)) return;
      event.preventDefault();
      if (action === 'newTab') this.onOpenOverlay('command-new');
      else if (action === 'addressBar') {
        this.onOpenOverlay(this.activeTabId ? 'command-edit' : 'command-new');
      } else if (action === 'toggleSidebar') this.onCycleSidebar();
      else if (action === 'reopenClosedTab') void this.reopenClosedTab();
      else if (action === 'closeTab' && this.activeTabId) void this.closeTab(this.activeTabId);
      else if (action === 'nextTab') this.cycleTabs(1);
      else if (action === 'previousTab') this.cycleTabs(-1);
      else if (action === 'bookmark') {
        this.toggleActiveBookmark();
      }
      return;
    }

    if (ctrl && input.shift && key === 'n') {
      event.preventDefault();
      this.onOpenIncognito();
    } else if (ctrl && !input.shift && key === 'n') {
      event.preventDefault();
      this.onOpenNewWindow();
    } else if (ctrl && input.shift && key === 'd' && this.activeTabId) {
      event.preventDefault();
      void this.duplicateTab(this.activeTabId);
    } else if (ctrl && !input.shift && !input.alt && /^[1-9]$/.test(key)) {
      const target = this.getShortcutTabId(Number(key));
      if (target) {
        event.preventDefault();
        this.switchTab(target);
      }
    } else if (ctrl && key === ',') {
      event.preventDefault();
      this.onCloseOverlay();
      void this.openSettingsTab();
    } else if (ctrl && (key === 'pagedown' || key === 'pageup')) {
      event.preventDefault();
      this.cycleTabs(key === 'pageup' ? -1 : 1);
    } else if (key === 'f5' || (ctrl && key === 'r')) {
      if (this.activeTabId) {
        event.preventDefault();
        this.reload();
      }
    } else if (input.alt && !ctrl && key === 't') {
      if (this.activeTabId) {
        event.preventDefault();
        void this.toggleActiveSiteTransparency();
      }
    } else if (key === 'f11') {
      event.preventDefault();
      this.onToggleFullscreen();
    } else if (key === 'f12' && targetWc) {
      event.preventDefault();
      targetWc.toggleDevTools();
    } else if (key === 'escape' && this.getOverlayMode() !== 'none') {
      event.preventDefault();
      this.onCloseOverlay();
    }
  }

  setShortcutCapture(enabled: boolean): void {
    this.shortcutCaptureEnabled = enabled;
  }

  syncAllTabsAppearance(): void {
    void this.transparencyStore.reapplyOpenTabs(
      Array.from(this.tabs.values())
        .filter((t): t is InternalTab & { view: WebContentsView } => Boolean(t.view))
        .map((t) => ({
          wc: t.view.webContents,
          view: t.view,
          url: t.state.url
        }))
    );
  }

  async openSettingsTab(): Promise<string> {
    const existing = this.tabOrder.find((id) => this.tabs.get(id)?.isInternalSettings);
    if (existing) {
      this.switchTab(existing);
      return existing;
    }

    const id = randomUUID();
    const view = new WebContentsView({
      webPreferences: {
        preload: join(__dirname, '../preload/shell.cjs'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false
      }
    });

    const wcId = view.webContents.id;
    this.tabIdByWcId.set(wcId, id);
    this.internalSettingsWcIds.add(wcId);
    view.setBackgroundColor('#00000000');

    const state: TabState = {
      id,
      url: INTERNAL_SETTINGS_URL,
      title: '설정',
      favicon: '',
      isLoading: false,
      loadingProgress: 0,
      canGoBack: false,
      canGoForward: false,
      isAudioPlaying: false,
      isMuted: false,
      isEssential: false,
      isTransparentSite: true,
      isAdblockWhitelisted: false,
      isSleeping: false,
      isBookmarked: false,
      zoomFactor: 1,
      themeColor: null
    };

    const internal: InternalTab = {
      state,
      view,
      isInternalSettings: true,
      lastActiveAt: Date.now(),
      hasDirtyForm: false,
      pendingZoomRestore: null,
      lastZoomOrigin: '',
      loadGeneration: 0,
      urlGeneration: 0
    };
    this.tabs.set(id, internal);
    this.tabOrder.push(id);

    const wc = view.webContents;
    wc.setWindowOpenHandler(({ url }) => {
      if (isAllowedBrowserTabUrl(url)) {
        void this.createTab(url, true);
      }
      return { action: 'deny' };
    });
    wc.on('will-navigate', (event, url) => {
      const target = getRendererEntry('settings');
      const allowedPrefix =
        target.type === 'url' ? target.value : `file:///${target.value.replace(/\\/g, '/')}`;
      if (!url.toLowerCase().startsWith(allowedPrefix.toLowerCase())) {
        event.preventDefault();
        if (isAllowedBrowserTabUrl(url)) {
          void this.createTab(url, true);
        }
      }
    });
    wc.once('destroyed', () => {
      this.internalSettingsWcIds.delete(wcId);
    });
    wc.on('before-input-event', (event, input) => {
      this.handleAcceleratorInput(event, input, wc);
    });

    this.switchTab(id);

    try {
      const entry = getRendererEntry('settings');
      if (entry.type === 'url') {
        await wc.loadURL(entry.value);
      } else {
        await wc.loadFile(entry.value);
      }
    } catch (err) {
      console.warn('[TabManager] Failed to load settings tab:', err);
    }

    return id;
  }

  private createWebViewForTab(tab: InternalTab): WebContentsView {
    const view = new WebContentsView({
      webPreferences: {
        session: this.browserSession,
        preload: join(__dirname, '../preload/webview.cjs'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false
      }
    });
    tab.view = view;
    this.tabIdByWcId.set(view.webContents.id, tab.state.id);
    tab.hasDirtyForm = false;
    if (tab.state.isMuted) {
      view.webContents.setAudioMuted(true);
    }
    this.transparencyStore.applyBackgroundSync(view, tab.state.url);
    this.attachWebContentsListeners(tab);
    if (!this.isIncognito) {
      this.extensionManager?.addTab(view.webContents);
    }
    return view;
  }

  private buildWebTabState(
    id: string,
    resolved: string,
    storedZoom: number | null,
    restored?: StoredSessionTab
  ): TabState {
    const host = getHostname(resolved);
    return {
      id,
      url: resolved,
      title: restored?.title || host || resolved,
      favicon:
        restored?.favicon ||
        (host ? `https://www.google.com/s2/favicons?domain=${host}&sz=64` : ''),
      isLoading: !restored,
      loadingProgress: restored ? 0 : 0.05,
      canGoBack: false,
      canGoForward: false,
      isAudioPlaying: false,
      isMuted: restored?.isMuted ?? false,
      isEssential: this.isUrlEssential(resolved),
      isTransparentSite: this.transparencyStore.isHostnameTransparent(resolved),
      isAdblockWhitelisted: this.blockerService?.isUrlWhitelisted(resolved) ?? false,
      isSleeping: Boolean(restored),
      isBookmarked: !this.isIncognito && this.stateStore.isBookmarked(resolved),
      zoomFactor: storedZoom ?? 1,
      themeColor: null
    };
  }

  async createTab(
    rawUrl: string,
    activate = true,
    options?: { autoActivateIfEmpty?: boolean }
  ): Promise<string> {
    const resolved = resolveInputToUrl(
      rawUrl,
      this.stateStore.getSettings().searchEngine,
      this.stateStore.getSettings().customSearchEngineUrl
    );
    if (!resolved) {
      this.onOpenOverlay('command-new');
      return '';
    }

    if (isInternalSettingsUrl(resolved)) {
      return this.openSettingsTab();
    }

    const id = randomUUID();
    const storedZoom =
      !this.isIncognito && this.stateStore.getSettings().rememberSiteZoom
        ? this.stateStore.getSiteZoom(resolved)
        : null;
    const state = this.buildWebTabState(id, resolved, storedZoom);

    const internal: InternalTab = {
      state,
      view: null,
      isInternalSettings: false,
      lastActiveAt: Date.now(),
      hasDirtyForm: false,
      pendingZoomRestore: storedZoom,
      lastZoomOrigin: siteZoomKey(resolved),
      loadGeneration: 0,
      urlGeneration: 0
    };
    this.tabs.set(id, internal);
    this.tabOrder.push(id);

    this.createWebViewForTab(internal);

    if (activate || (options?.autoActivateIfEmpty !== false && !this.activeTabId)) {
      this.switchTab(id);
    } else {
      this.onBroadcast();
    }

    void this.loadTabUrl(internal, resolved);

    return id;
  }

  restoreSession(snapshot: StoredSessionSnapshot): void {
    if (this.tabOrder.length > 0 || snapshot.tabs.length === 0) return;

    const now = Date.now();
    for (const entry of snapshot.tabs) {
      const id = randomUUID();
      const internal: InternalTab = {
        state: this.buildWebTabState(id, entry.url, entry.zoomFactor, entry),
        view: null,
        isInternalSettings: false,
        lastActiveAt: now,
        hasDirtyForm: false,
        pendingZoomRestore: null,
        lastZoomOrigin: siteZoomKey(entry.url),
        loadGeneration: 0,
        urlGeneration: 0
      };
      this.tabs.set(id, internal);
      this.tabOrder.push(id);
    }

    const activeIndex = Math.max(0, Math.min(this.tabOrder.length - 1, snapshot.activeIndex));
    this.switchTab(this.tabOrder[activeIndex]);
  }

  switchTab(tabId: string): void {
    const target = this.tabs.get(tabId);
    if (!target) return;

    const prev = this.getActiveTab();
    if (prev && prev.state.id !== tabId) {
      prev.lastActiveAt = Date.now();
    }

    this.activeTabId = tabId;
    target.lastActiveAt = Date.now();

    let wokeSleepingTab = false;
    if (!target.isInternalSettings && (target.state.isSleeping || !target.view)) {
      wokeSleepingTab = true;
      target.state.isSleeping = false;
      target.pendingZoomRestore =
        Math.abs(target.state.zoomFactor - 1) > 0.01 ? target.state.zoomFactor : null;
      this.createWebViewForTab(target);
    }

    if (target.view && !target.isInternalSettings && !this.isIncognito) {
      this.extensionManager?.selectTab(target.view.webContents);
    }

    this.viewCoordinator.setActiveTabView(
      target.view,
      this.stateStore.getSettings(),
      this.getOverlayMode()
    );

    if (wokeSleepingTab) {
      void this.loadTabUrl(target, target.state.url);
    }

    if (this.getOverlayMode() === 'none') {
      this.viewCoordinator.focusActiveTabOrShell();
    }
    this.onBroadcast();
  }

  sleepTab(tabId: string): boolean {
    const target = this.tabs.get(tabId);
    if (!target) return false;
    if (
      tabId === this.activeTabId ||
      target.isInternalSettings ||
      target.state.isSleeping ||
      target.state.isLoading ||
      target.state.isAudioPlaying ||
      target.hasDirtyForm ||
      !target.view
    ) {
      return false;
    }

    if (this.webDeviceBridge?.hasOriginGrant(target.state.url, this.browserSession)) {
      return false;
    }

    target.state.isSleeping = true;
    target.state.isAudioPlaying = false;
    target.state.isLoading = false;
    target.state.loadingProgress = 0;
    this.destroyTabResources(target);
    this.onBroadcast();
    return true;
  }

  sleepIdleTabs(maxIdleMs: number): void {
    const now = Date.now();
    for (const id of this.tabOrder) {
      const target = this.tabs.get(id);
      if (!target) continue;
      if (now - target.lastActiveAt >= maxIdleMs) {
        this.sleepTab(id);
      }
    }
  }

  async closeTab(tabId: string): Promise<void> {
    const idx = this.tabOrder.indexOf(tabId);
    const target = this.tabs.get(tabId);
    if (idx === -1 || !target) return;

    this.tabOrder.splice(idx, 1);
    this.tabs.delete(tabId);

    if (
      !target.isInternalSettings &&
      target.state.url &&
      isAllowedBrowserTabUrl(target.state.url)
    ) {
      this.closedTabStack.unshift({
        url: target.state.url,
        title: target.state.title,
        favicon: target.state.favicon
      });
      if (this.closedTabStack.length > 20) {
        this.closedTabStack.length = 20;
      }
    }

    let switched = false;
    if (this.activeTabId === tabId) {
      if (this.tabOrder.length > 0) {
        const nextIdx = Math.min(idx, this.tabOrder.length - 1);
        this.switchTab(this.tabOrder[nextIdx]);
        switched = true;
      } else {
        this.activeTabId = null;
        this.viewCoordinator.setActiveTabView(
          null,
          this.stateStore.getSettings(),
          this.getOverlayMode()
        );
      }
    }

    this.destroyTabResources(target);
    if (!switched) {
      this.onBroadcast();
    }
  }

  getClosedTabCount(): number {
    return this.closedTabStack.length;
  }

  getClosedTabs(): Array<{ url: string; title: string; favicon: string }> {
    return this.closedTabStack.slice(0, 10);
  }

  async reopenClosedTab(url?: string): Promise<void> {
    let entry: { url: string; title: string; favicon: string } | undefined;
    if (url) {
      const index = this.closedTabStack.findIndex((item) => item.url === url);
      if (index === -1) return;
      entry = this.closedTabStack.splice(index, 1)[0];
    } else {
      entry = this.closedTabStack.shift();
    }
    if (!entry) return;
    await this.createTab(entry.url, true);
  }

  copyTabUrl(tabId: string): void {
    const tab = this.tabs.get(tabId);
    if (!tab || tab.isInternalSettings) return;
    clipboard.writeText(tab.state.url);
  }

  async closeOtherTabs(tabId: string): Promise<void> {
    for (const id of this.tabOrder.filter((candidate) => candidate !== tabId)) {
      await this.closeTab(id);
    }
  }

  async closeTabsToRight(tabId: string): Promise<void> {
    const index = this.tabOrder.indexOf(tabId);
    if (index === -1) return;
    for (const id of this.tabOrder.slice(index + 1)) {
      await this.closeTab(id);
    }
  }

  async duplicateTab(tabId: string): Promise<void> {
    const tab = this.tabs.get(tabId);
    if (!tab || tab.isInternalSettings) {
      if (tab?.isInternalSettings) await this.openSettingsTab();
      return;
    }
    await this.createTab(tab.state.url, true);
  }

  moveTab(tabId: string, toIndex: number): void {
    const from = this.tabOrder.indexOf(tabId);
    if (from === -1) return;
    const clamped = Math.max(0, Math.min(this.tabOrder.length - 1, Math.round(toIndex)));
    if (from === clamped) return;
    const [id] = this.tabOrder.splice(from, 1);
    this.tabOrder.splice(clamped, 0, id);
    this.onBroadcast();
  }

  private destroyTabResources(target: InternalTab): void {
    const view = target.view;
    target.view = null;
    if (!view) return;

    const wc = view.webContents;
    const wcId = wc.id;
    this.tabIdByWcId.delete(wcId);
    this.internalSettingsWcIds.delete(wcId);
    if (target.isInternalSettings && this.internalSettingsWcIds.size === 0) {
      this.shortcutCaptureEnabled = false;
    }
    this.transparencyStore.cleanup(wcId);
    if (!target.isInternalSettings && !this.isIncognito) {
      this.extensionManager?.removeTab(wc);
    }
    this.viewCoordinator.detachTabView(view);

    try {
      if (!wc.isDestroyed()) {
        wc.removeAllListeners();
        wc.close({ waitForBeforeUnload: false });
      }
    } catch {
      // Ignore cleanup
    }
  }

  toggleMuteTab(tabId: string): void {
    const tab = this.tabs.get(tabId);
    if (!tab || !tab.view) return;
    const nextMuted = !tab.state.isMuted;
    tab.view.webContents.setAudioMuted(nextMuted);
    tab.state.isMuted = nextMuted;
    this.onBroadcast();
  }

  async openEssential(item: EssentialItem): Promise<void> {
    if (!item || typeof item.url !== 'string' || !isSafeNavigationUrl(item.url)) {
      return;
    }
    const existing = this.tabOrder.find((id) => {
      const t = this.tabs.get(id);
      if (!t) return false;
      const h1 = getHostname(t.state.url);
      const h2 = getHostname(item.url);
      return Boolean(h1 && h2 && h1 === h2);
    });

    if (existing) {
      this.switchTab(existing);
    } else {
      await this.createTab(item.url, true);
    }
  }

  togglePinEssential(tabId: string): void {
    const tab = this.tabs.get(tabId);
    if (!tab || tab.isInternalSettings) return;

    const essentials = [...this.stateStore.getEssentials()];
    const host = getHostname(tab.state.url);
    const existingIdx = essentials.findIndex((e) =>
      host ? getHostname(e.url) === host : e.url === tab.state.url
    );

    if (existingIdx >= 0) {
      essentials.splice(existingIdx, 1);
    } else {
      essentials.push({
        id: `ess-${randomUUID().slice(0, 8)}`,
        url: tab.state.url,
        title: tab.state.title || host || tab.state.url,
        favicon:
          tab.state.favicon ||
          (host ? `https://www.google.com/s2/favicons?domain=${host}&sz=64` : '')
      });
    }

    this.stateStore.setEssentials(essentials);
    this.syncEssentialFlags();
    this.onBroadcast();
  }

  removeEssentialById(essentialId: string): void {
    const next = this.stateStore.getEssentials().filter((e) => e.id !== essentialId);
    this.stateStore.setEssentials(next);
    this.syncEssentialFlags();
    this.onBroadcast();
  }

  toggleActiveBookmark(): void {
    if (this.isIncognito) return;
    const active = this.getActiveTab();
    if (!active || active.isInternalSettings) return;
    this.stateStore.toggleBookmark({
      url: active.state.url,
      title: active.state.title,
      favicon: active.state.favicon
    });
    this.syncBookmarkFlags();
    this.onBroadcast();
  }

  syncBookmarkFlags(): void {
    for (const tab of this.tabs.values()) {
      tab.state.isBookmarked =
        !this.isIncognito && !tab.isInternalSettings && this.stateStore.isBookmarked(tab.state.url);
    }
  }

  private waitForGeminiPageReady(wc: Electron.WebContents, timeoutMs = 20_000): Promise<void> {
    if (wc.isDestroyed()) {
      return Promise.reject(new Error('Gemini 탭이 닫혔습니다.'));
    }
    const currentUrl = wc.getURL();
    const currentHost = getHostname(currentUrl);
    if (currentHost === 'accounts.google.com') {
      return Promise.reject(new Error('Gemini 웹에 먼저 로그인해 주세요. (설정 > 검색 > 로그인 확인)'));
    }
    if (!wc.isLoading() && currentHost === 'gemini.google.com') {
      return Promise.resolve();
    }

    return new Promise((resolve, reject) => {
      let timer: NodeJS.Timeout | null = null;
      const cleanup = () => {
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        wc.off('did-finish-load', onLoad);
        wc.off('did-navigate', onNavigate);
        wc.off('did-fail-load', onFail);
        wc.off('destroyed', onDestroyed);
      };
      const checkLoginRedirect = (navUrl: string) => {
        if (getHostname(navUrl) === 'accounts.google.com') {
          cleanup();
          reject(new Error('Gemini 웹에 먼저 로그인해 주세요. (설정 > 검색 > 로그인 확인)'));
          return true;
        }
        return false;
      };
      const onNavigate = (_event: Electron.Event, url: string) => {
        checkLoginRedirect(url);
      };
      const onLoad = () => {
        if (wc.isDestroyed()) return;
        const url = wc.getURL();
        if (checkLoginRedirect(url)) return;
        if (getHostname(url) === 'gemini.google.com') {
          cleanup();
          resolve();
        }
      };
      const onFail = (_event: Electron.Event, errorCode: number, _desc: string, _url: string, isMainFrame: boolean) => {
        if (!isMainFrame || errorCode === -3) return;
        cleanup();
        reject(new Error('Gemini 페이지를 불러오지 못했습니다.'));
      };
      const onDestroyed = () => {
        cleanup();
        reject(new Error('Gemini 탭이 닫혔습니다.'));
      };
      timer = setTimeout(() => {
        cleanup();
        if (!wc.isDestroyed() && getHostname(wc.getURL()) === 'gemini.google.com') {
          resolve();
        } else {
          reject(new Error('Gemini 웹 페이지 응답 시간이 초과되었습니다.'));
        }
      }, timeoutMs);
      wc.on('did-navigate', onNavigate);
      wc.on('did-finish-load', onLoad);
      wc.on('did-fail-load', onFail);
      wc.once('destroyed', onDestroyed);
    });
  }

  async askGeminiWeb(rawPrompt: string): Promise<string> {
    const prompt = rawPrompt.trim().slice(0, 32_000);
    if (!prompt) throw new Error('질문을 입력해 주세요.');

    let reusableTab = this.tabOrder
      .map((id) => this.tabs.get(id))
      .find(
        (t): t is InternalTab =>
          Boolean(
            t &&
              !t.isInternalSettings &&
              !t.state.isSleeping &&
              t.view &&
              !t.view.webContents.isDestroyed() &&
              getHostname(t.state.url) === 'gemini.google.com'
          )
      );

    let tabId = reusableTab?.state.id;
    if (!tabId) {
      tabId = await this.createTab('https://gemini.google.com/app', false, {
        autoActivateIfEmpty: false
      });
      reusableTab = this.tabs.get(tabId);
    }

    const view = reusableTab?.view;
    const wc = view?.webContents;
    if (!view || !wc || wc.isDestroyed()) {
      throw new Error('Gemini 탭을 열지 못했습니다.');
    }

    // Ensure background views have non-zero layout bounds so DOM visibility checks pass.
    if (tabId !== this.activeTabId) {
      const bounds = view.getBounds();
      if (bounds.width < 320 || bounds.height < 240) {
        view.setBounds({ x: 0, y: 0, width: 1024, height: 768 });
      }
    }

    await this.waitForGeminiPageReady(wc);
    if (wc.isDestroyed()) {
      throw new Error('Gemini 탭이 닫혔습니다.');
    }

    const serializedPrompt = JSON.stringify(prompt);
    try {
      return await wc.executeJavaScript(`(async () => {
        if (location.hostname === 'accounts.google.com') {
          throw new Error('Gemini 웹에 먼저 로그인해 주세요. (설정 > 검색 > 로그인 확인)');
        }
        const prompt = ${serializedPrompt};
        const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
        const visible = (element) => {
          if (!element) return false;
          if (element.getClientRects().length > 0) return true;
          const style = getComputedStyle(element);
          return style.display !== 'none' && style.visibility !== 'hidden';
        };
        const findEditor = () => Array.from(document.querySelectorAll(
          'rich-textarea .ql-editor[contenteditable="true"], .ql-editor[contenteditable="true"][role="textbox"], div[contenteditable="true"][role="textbox"]'
        )).find(visible);
        const listResponses = () => Array.from(document.querySelectorAll(
          '.model-response-text, message-content, [data-message-author-role="model"]'
        )).filter(visible);

        let editor = null;
        for (let attempt = 0; attempt < 200 && !editor; attempt += 1) {
          if (location.hostname === 'accounts.google.com') {
            throw new Error('Gemini 웹에 먼저 로그인해 주세요. (설정 > 검색 > 로그인 확인)');
          }
          editor = findEditor();
          if (!editor) await sleep(100);
        }
        if (!editor) {
          throw new Error('Gemini 웹 로그인과 입력란을 확인한 후 다시 시도해 주세요.');
        }

        const initialResponses = listResponses();
        const initialCount = initialResponses.length;
        const previousLastText = initialCount > 0
          ? (initialResponses[initialCount - 1].innerText || '').trim()
          : '';

        editor.focus();
        document.execCommand('insertText', false, prompt);
        editor.dispatchEvent(new Event('input', { bubbles: true }));
        editor.dispatchEvent(new Event('change', { bubbles: true }));

        let sendButton = null;
        for (let attempt = 0; attempt < 50 && !sendButton; attempt += 1) {
          sendButton = Array.from(document.querySelectorAll('button.send-button, button[aria-label]')).find((button) => {
            const label = button.getAttribute('aria-label') || '';
            return !button.disabled && visible(button) &&
              (button.classList.contains('send-button') || /send|전송|제출/i.test(label) || label.includes('보내기'));
          });
          if (!sendButton) await sleep(100);
        }
        if (!sendButton) throw new Error('Gemini 전송 버튼을 찾지 못했습니다.');
        sendButton.click();

        let latestAnswer = '';
        let stableSince = 0;
        const startedAt = Date.now();
        while (Date.now() - startedAt < 60000) {
          const responses = listResponses();
          const lastEl = responses.length > 0 ? responses[responses.length - 1] : null;
          const rawAnswer = lastEl ? (lastEl.innerText || '').trim() : '';
          const hasNewResponse =
            responses.length > initialCount ||
            (rawAnswer.length > 0 && rawAnswer !== previousLastText);
          const answer = hasNewResponse ? rawAnswer : '';

          if (answer && answer === latestAnswer) {
            if (stableSince && Date.now() - stableSince >= 1600) return answer;
          } else {
            latestAnswer = answer;
            stableSince = answer ? Date.now() : 0;
          }
          await sleep(300);
        }
        if (latestAnswer) return latestAnswer;
        throw new Error('Gemini 답변을 가져오지 못했습니다. Gemini 탭을 확인해 주세요.');
      })()`);
    } catch (error) {
      if (wc.isDestroyed()) {
        throw new Error('Gemini 탭이 닫혔습니다.');
      }
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes('Gemini')) throw new Error(message);
      throw new Error('Gemini 웹에서 답변을 가져오지 못했습니다. 로그인 상태를 확인해 주세요.');
    }
  }

  async navigateActive(rawInput: string, forceNewTab = false): Promise<void> {
    const resolved = resolveInputToUrl(
      rawInput,
      this.stateStore.getSettings().searchEngine,
      this.stateStore.getSettings().customSearchEngineUrl
    );
    if (!resolved) return;

    if (isInternalSettingsUrl(resolved)) {
      await this.openSettingsTab();
      return;
    }

    const active = this.getActiveTab();
    if (forceNewTab || !active || active.isInternalSettings) {
      await this.createTab(resolved, true);
      return;
    }

    if (active.state.isSleeping || !active.view) {
      active.state.isSleeping = false;
      active.pendingZoomRestore =
        Math.abs(active.state.zoomFactor - 1) > 0.01 ? active.state.zoomFactor : null;
      this.createWebViewForTab(active);
      this.viewCoordinator.setActiveTabView(
        active.view,
        this.stateStore.getSettings(),
        this.getOverlayMode()
      );
    }

    active.state.url = resolved;
    active.state.isLoading = true;
    active.state.loadingProgress = 0.05;
    active.state.isEssential = this.isUrlEssential(resolved);
    active.state.isTransparentSite = active.view
      ? this.transparencyStore.applyBackgroundSync(active.view, resolved)
      : false;
    active.state.isAdblockWhitelisted = this.blockerService?.isUrlWhitelisted(resolved) ?? false;
    active.state.isBookmarked = !this.isIncognito && this.stateStore.isBookmarked(resolved);
    this.onBroadcast();

    void this.loadTabUrl(active, resolved);
  }

  adjustActiveZoom(action: 'in' | 'out' | 'reset'): void {
    const active = this.getActiveTab();
    if (!active || active.isInternalSettings || !active.view) return;
    const wc = active.view.webContents;
    if (wc.isDestroyed()) return;

    const current = wc.getZoomFactor();
    const next =
      action === 'reset'
        ? 1
        : action === 'in'
          ? Math.min(2.5, Number((current + 0.1).toFixed(2)))
          : Math.max(0.5, Number((current - 0.1).toFixed(2)));
    wc.setZoomFactor(next);
    active.state.zoomFactor = next;
    active.pendingZoomRestore = null;
    active.lastZoomOrigin = siteZoomKey(active.state.url);
    if (!this.isIncognito && this.stateStore.getSettings().rememberSiteZoom) {
      this.stateStore.setSiteZoom(active.state.url, next);
    }
    this.onBroadcast();
  }

  toggleSiteAdblockForTab(tabId: string): void {
    const target = this.tabs.get(tabId);
    if (!target || target.isInternalSettings || !this.blockerService) return;
    this.blockerService.toggleHostnameWhitelist(target.state.url);
    this.syncAdblockWhitelistFlags();
    target.view?.webContents.reload();
    this.onBroadcast();
  }

  toggleActiveSiteAdblock(): void {
    const active = this.getActiveTab();
    if (!active) return;
    this.toggleSiteAdblockForTab(active.state.id);
  }

  syncAdblockWhitelistFlags(): void {
    if (!this.blockerService) return;
    for (const tab of this.tabs.values()) {
      tab.state.isAdblockWhitelisted = tab.isInternalSettings
        ? false
        : this.blockerService.isUrlWhitelisted(tab.state.url);
    }
  }

  goBack(): void {
    const active = this.getActiveTab();
    if (active?.view?.webContents.navigationHistory.canGoBack()) {
      active.view.webContents.navigationHistory.goBack();
    }
  }

  goForward(): void {
    const active = this.getActiveTab();
    if (active?.view?.webContents.navigationHistory.canGoForward()) {
      active.view.webContents.navigationHistory.goForward();
    }
  }

  reload(): void {
    const active = this.getActiveTab();
    if (!active?.view) return;
    if (active.state.isLoading) {
      active.view.webContents.stop();
    } else {
      active.state.isLoading = true;
      active.state.loadingProgress = 0.05;
      this.onBroadcast();
      active.view.webContents.reload();
    }
  }

  async toggleActiveSiteTransparency(): Promise<void> {
    const active = this.getActiveTab();
    if (!active) return;
    await this.toggleSiteTransparencyForTab(active.state.id);
  }

  async toggleSiteTransparencyForTab(tabId: string): Promise<void> {
    const target = this.tabs.get(tabId);
    if (!target || target.isInternalSettings) return;
    const next = this.transparencyStore.toggleHostname(target.state.url);
    if (next === null) return;

    const targetHost = getHostname(target.state.url);
    for (const tab of this.tabs.values()) {
      if (getHostname(tab.state.url) === targetHost) {
        if (tab.view) {
          const view = tab.view;
          const url = tab.state.url;
          const generation = tab.urlGeneration;
          const isTransparentSite = await this.transparencyStore.applyToView(
            view.webContents,
            view,
            url
          );
          if (
            tab.view === view &&
            tab.state.url === url &&
            tab.urlGeneration === generation &&
            !view.webContents.isDestroyed()
          ) {
            tab.state.isTransparentSite = isTransparentSite;
          }
        } else {
          tab.state.isTransparentSite = this.transparencyStore.isHostnameTransparent(tab.state.url);
        }
      }
    }
    this.onBroadcast();
  }

  private isUrlEssential(url: string): boolean {
    const host = getHostname(url);
    return this.stateStore.getEssentials().some((e) =>
      host ? getHostname(e.url) === host : e.url === url
    );
  }

  private syncEssentialFlags(): void {
    for (const tab of this.tabs.values()) {
      tab.state.isEssential = this.isUrlEssential(tab.state.url);
    }
  }

  private async loadTabUrl(tab: InternalTab, url: string): Promise<void> {
    const view = tab.view;
    if (!view) return;
    const generation = ++tab.loadGeneration;
    tab.urlGeneration += 1;
    const webContents = view.webContents;
    tab.state.url = url;
    tab.state.isLoading = true;
    tab.state.loadingProgress = Math.max(0.05, tab.state.loadingProgress);
    tab.state.isEssential = this.isUrlEssential(url);
    tab.state.isTransparentSite = this.transparencyStore.applyBackgroundSync(view, url);

    try {
      if (
        generation !== tab.loadGeneration ||
        webContents.isDestroyed() ||
        tab.view !== view
      ) {
        return;
      }
      await webContents.loadURL(url);
    } catch (err: unknown) {
      const code = (err as { errno?: number; code?: string } | null)?.errno;
      const msg = String(err ?? '');
      if (code === -3 || msg.includes('ERR_ABORTED')) {
        return;
      }
      if (
        generation !== tab.loadGeneration ||
        webContents.isDestroyed() ||
        tab.view !== view
      ) {
        return;
      }
      console.warn('[TabManager] loadURL error:', url, err);
      tab.state.isLoading = false;
      tab.state.loadingProgress = 0;
      this.onBroadcast();
    }
  }

  private attachWebContentsListeners(tab: InternalTab): void {
    const view = tab.view;
    if (!view) return;
    const wc = view.webContents;
    const wcId = wc.id;

    wc.setWindowOpenHandler(({ url }) => {
      if (isAllowedBrowserTabUrl(url)) {
        void this.createTab(url, true);
      }
      return { action: 'deny' };
    });

    wc.on('will-navigate', (event, url) => {
      if (!isAllowedBrowserTabUrl(url)) {
        event.preventDefault();
      }
    });

    wc.on('will-redirect', (event, url) => {
      if (!isAllowedBrowserTabUrl(url)) {
        event.preventDefault();
      }
    });

    wc.once('destroyed', () => {
      this.transparencyStore.cleanup(wcId);
    });

    wc.on('did-start-navigation', (_event, _url, isInPlace, isMainFrame) => {
      if (!isMainFrame || tab.view !== view || wc.isDestroyed()) return;
      tab.urlGeneration += 1;
      if (!isInPlace) {
        tab.state.isLoading = true;
        tab.state.loadingProgress = 0.12;
        this.onBroadcast();
      }
    });

    wc.on('did-start-loading', () => {
      if (!tab.state.isLoading) tab.state.loadingProgress = 0.08;
      tab.state.isLoading = true;
      tab.state.loadingProgress = Math.max(0.08, tab.state.loadingProgress);
      this.onBroadcast();
    });

    const finishLoading = () => {
      if (tab.view !== view || wc.isDestroyed()) return;
      tab.state.isLoading = false;
      tab.state.loadingProgress = 1;
      this.syncNavFlags(tab);
      this.onBroadcast();
    };

    wc.on('did-stop-loading', finishLoading);
    // did-stop-loading can remain pending on pages with long-lived subresources.
    // The main-frame load event is a completed navigation for browser UI purposes.
    wc.on('did-finish-load', finishLoading);

    wc.on('did-fail-load', (_event, errorCode, _errorDesc, _validatedUrl, isMainFrame) => {
      if (!isMainFrame || errorCode === -3) return;
      tab.state.isLoading = false;
      tab.state.loadingProgress = 0;
      this.syncNavFlags(tab);
      this.onBroadcast();
    });

    wc.on('dom-ready', () => {
      tab.state.loadingProgress = Math.max(0.72, tab.state.loadingProgress);
      this.onBroadcast();
      if (tab.pendingZoomRestore !== null) {
        const restore = tab.pendingZoomRestore;
        tab.pendingZoomRestore = null;
        wc.setZoomFactor(restore);
        tab.state.zoomFactor = restore;
      }
      void this.transparencyStore.syncCss(wc, tab.state.url);
    });

    const onUrlChange = async (url: string) => {
      const generation = ++tab.urlGeneration;
      tab.state.url = url;
      tab.state.isEssential = this.isUrlEssential(url);
      const isTransparentSite = await this.transparencyStore.applyToView(wc, view, url);
      // Ignore stale CSS completion after another navigation or tab teardown.
      if (
        generation !== tab.urlGeneration ||
        wc.isDestroyed() ||
        tab.view !== view
      ) {
        return;
      }
      tab.state.isTransparentSite = isTransparentSite;
      tab.state.isAdblockWhitelisted = this.blockerService?.isUrlWhitelisted(url) ?? false;
      tab.state.isBookmarked = !this.isIncognito && this.stateStore.isBookmarked(url);
      tab.state.zoomFactor = tab.pendingZoomRestore ?? Number(wc.getZoomFactor().toFixed(2));
      this.syncNavFlags(tab);
      if (!this.isIncognito) {
        this.stateStore.recordHistory({
          url,
          title: tab.state.title,
          favicon: tab.state.favicon
        });
      }
      this.onBroadcast();
    };

    wc.on('did-frame-finish-load', (_event, isMainFrame) => {
      if (!isMainFrame) return;
      tab.state.loadingProgress = Math.max(0.9, tab.state.loadingProgress);
      this.onBroadcast();
    });

    wc.on('did-navigate', (_event, url) => {
      tab.state.themeColor = null;
      tab.state.loadingProgress = Math.max(0.42, tab.state.loadingProgress);
      tab.hasDirtyForm = false;
      this.transparencyStore.clearStaleKey(wcId);

      const nextOrigin = siteZoomKey(url);
      if (tab.pendingZoomRestore !== null) {
        wc.setZoomFactor(tab.pendingZoomRestore);
        tab.state.zoomFactor = tab.pendingZoomRestore;
        tab.lastZoomOrigin = nextOrigin;
      } else if (nextOrigin !== tab.lastZoomOrigin) {
        const savedZoom =
          !this.isIncognito && this.stateStore.getSettings().rememberSiteZoom
            ? this.stateStore.getSiteZoom(url)
            : null;
        const targetZoom = savedZoom ?? 1;
        tab.lastZoomOrigin = nextOrigin;
        tab.pendingZoomRestore = targetZoom;
        wc.setZoomFactor(targetZoom);
        tab.state.zoomFactor = targetZoom;
      }

      void onUrlChange(url);
    });
    wc.on('did-navigate-in-page', (_event, url, isMainFrame) => {
      if (!isMainFrame) return;
      void onUrlChange(url);
    });

    wc.on('did-change-theme-color', (_event, color) => {
      const nextColor = typeof color === 'string' && color.trim() ? color.trim() : null;
      if (tab.state.themeColor !== nextColor) {
        tab.state.themeColor = nextColor;
        this.onBroadcast();
      }
    });

    wc.on('page-title-updated', (_event, title) => {
      tab.state.title = title || getHostname(tab.state.url) || tab.state.url;
      if (!this.isIncognito) {
        this.stateStore.updateHistoryMetadata({
          url: tab.state.url,
          title: tab.state.title
        });
      }
      this.onBroadcast();
    });

    wc.on('page-favicon-updated', (_event, favicons) => {
      if (favicons.length > 0) {
        tab.state.favicon = favicons[0];
        if (!this.isIncognito) {
          this.stateStore.updateHistoryMetadata({
            url: tab.state.url,
            favicon: tab.state.favicon
          });
        }
        this.onBroadcast();
      }
    });

    wc.on('media-started-playing', () => {
      tab.state.isAudioPlaying = true;
      this.onBroadcast();
    });

    wc.on('media-paused', () => {
      tab.state.isAudioPlaying = false;
      this.onBroadcast();
    });

    wc.on('before-input-event', (event, input) => {
      this.handleAcceleratorInput(event, input, wc);
    });
  }

  private getShortcutTabId(shortcut: number): string | null {
    if (this.tabOrder.length === 0) return null;
    const index = shortcut === 9 ? this.tabOrder.length - 1 : shortcut - 1;
    return this.tabOrder[index] ?? null;
  }

  private cycleTabs(delta: number): void {
    if (this.tabOrder.length <= 1 || !this.activeTabId) return;
    const idx = this.tabOrder.indexOf(this.activeTabId);
    const next = (idx + delta + this.tabOrder.length) % this.tabOrder.length;
    this.switchTab(this.tabOrder[next]);
  }

  private syncNavFlags(tab: InternalTab): void {
    if (!tab.view) return;
    const history = tab.view.webContents.navigationHistory;
    tab.state.canGoBack = history.canGoBack();
    tab.state.canGoForward = history.canGoForward();
  }
}
