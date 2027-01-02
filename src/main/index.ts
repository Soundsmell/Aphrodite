import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { app, nativeTheme, session } from 'electron';
import { getAcceptLanguageForLocale, resolveAppLanguage } from '@shared/i18n';
import { IPC_CHANNELS } from '@shared/ipc/channels';
import type {
  BrowserSnapshot,
  OverlayMode,
  ResolvedLanguage,
  SnapshotAudience
} from '@shared/types/settings';
import { extractLaunchUrlFromArgv, isInternalSettingsUrl } from '@shared/utils/url';
import { WINDOWS_CHROME_UA } from '@shared/utils/userAgent';
import { BlockerService } from './adblock/BlockerService';
import { DownloadManager } from './downloads/DownloadManager';
import { ExtensionManager } from './extensions/ExtensionManager';
import { WebDeviceBridge } from './hardware/WebDeviceBridge';
import { registerIpcHandlers } from './ipc/registerIpcHandlers';
import { WidevineService } from './media/WidevineService';
import { PasswordVault } from './security/PasswordVault';
import { SiteDataManager } from './privacy/SiteDataManager';
import { SitePermissionManager } from './privacy/SitePermissionManager';
import { LocalStateStore, readHardwareAccelerationFlagSync } from './storage/LocalStateStore';
import { TabManager } from './tabs/TabManager';
import { TabSleeper } from './tabs/TabSleeper';
import { TransparencyStore } from './theme/TransparencyStore';
import type { AppCoordinatorContext, BrowserInstance } from './types';
import { UpdateService } from './updater/UpdateService';
import { ViewCoordinator } from './window/ViewCoordinator';
import { WindowManager } from './window/WindowManager';

app.setAppUserModelId('com.aphrodite.browser');

// Must be set before app.whenReady(): service workers, popups and the first
// navigation otherwise fall back to Electron's default `... Electron/45 ...` UA.
app.userAgentFallback = WINDOWS_CHROME_UA;
app.commandLine.appendSwitch('disable-blink-features', 'AutomationControlled');

const isSmokeTest = !app.isPackaged && process.argv.includes('--smoke-test');
const smokeUserDataDir = isSmokeTest
  ? join(app.getPath('temp'), `aphrodite-smoke-${Date.now()}`)
  : null;

if (smokeUserDataDir) {
  app.setPath('userData', smokeUserDataDir);
}

const initialHardwareAccel = isSmokeTest
  ? true
  : readHardwareAccelerationFlagSync(app.getPath('userData'));
if (initialHardwareAccel) {
  app.commandLine.appendSwitch('force_high_performance_gpu');
  app.commandLine.appendSwitch('enable-gpu-rasterization');
  app.commandLine.appendSwitch('enable-zero-copy');
  app.commandLine.appendSwitch('enable-quic');
  app.commandLine.appendSwitch('enable-features', 'CanvasOopRasterization,BackForwardCache');
} else {
  app.disableHardwareAcceleration();
}

const gotLock = isSmokeTest ? true : app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  const instances = new Map<number, BrowserInstance>();
  let primaryInstanceId: number | null = null;
  let lastNormalInstanceId: number | null = null;

  let stateStore!: LocalStateStore;
  let transparencyStore!: TransparencyStore;
  let blockerService!: BlockerService;
  let webDeviceBridge!: WebDeviceBridge;
  let extensionManager!: ExtensionManager;
  let passwordVault!: PasswordVault;
  let siteDataManager!: SiteDataManager;
  let sitePermissionManager!: SitePermissionManager;
  let downloadManager!: DownloadManager;
  let updateService!: UpdateService;
  let tabSleeper!: TabSleeper;
  let lastTabAppearanceKey = '';
  let disposeIpcHandlers: (() => void) | null = null;
  let isQuitting = false;
  let quitFlushStarted = false;
  let quitFlushComplete = false;
  const pendingBroadcastTimers = new Map<number, NodeJS.Timeout>();
  const lastTabCountByInstance = new Map<number, number>();
  const dockNeedsSyncByInstance = new Set<number>();

  function computeEffectiveDark(): boolean {
    const scheme = stateStore.getSettings().theme.colorScheme;
    if (scheme === 'dark') return true;
    if (scheme === 'light') return false;
    return nativeTheme.shouldUseDarkColors;
  }

  function resolveCurrentLanguage(): ResolvedLanguage {
    return resolveAppLanguage(stateStore.getSettings().language, app.getLocale());
  }

  function applyAcceptLanguageToSession(targetSession: Electron.Session): void {
    const acceptLang = getAcceptLanguageForLocale(resolveCurrentLanguage());
    targetSession.setUserAgent(WINDOWS_CHROME_UA, acceptLang);
  }

  function applyAcceptLanguage(): void {
    applyAcceptLanguageToSession(session.defaultSession);
    for (const inst of instances.values()) {
      if (inst.isIncognito) {
        applyAcceptLanguageToSession(inst.browserSession);
      }
    }
  }

  function getAllTabUrls(wcId: number): string | undefined {
    for (const inst of instances.values()) {
      const url = inst.tabManager.getTabUrlByWcId(wcId);
      if (url) return url;
    }
    return undefined;
  }

  function isAnyUiWebContents(wcId: number): boolean {
    for (const inst of instances.values()) {
      const shellId = !inst.windowManager.win.isDestroyed() ? inst.windowManager.win.webContents.id : -1;
      const overlayId = !inst.viewCoordinator.overlayView.webContents.isDestroyed()
        ? inst.viewCoordinator.overlayView.webContents.id
        : -1;
      const dockId = !inst.viewCoordinator.dockView.webContents.isDestroyed()
        ? inst.viewCoordinator.dockView.webContents.id
        : -1;
      if (
        wcId === shellId ||
        wcId === overlayId ||
        wcId === dockId ||
        inst.tabManager.isInternalSettingsWebContents(wcId)
      ) {
        return true;
      }
    }
    return false;
  }

  function resolveInstanceByWebviewWc(wcId: number): BrowserInstance | null {
    for (const inst of instances.values()) {
      if (inst.tabManager.getTabViewByWcId(wcId)) {
        return inst;
      }
    }
    return null;
  }

  function findNormalInstance(): BrowserInstance | null {
    if (lastNormalInstanceId !== null && instances.has(lastNormalInstanceId)) {
      const inst = instances.get(lastNormalInstanceId)!;
      if (!inst.isIncognito && !inst.windowManager.win.isDestroyed()) return inst;
    }
    if (primaryInstanceId !== null && instances.has(primaryInstanceId)) {
      const inst = instances.get(primaryInstanceId)!;
      if (!inst.isIncognito && !inst.windowManager.win.isDestroyed()) return inst;
    }
    for (const inst of instances.values()) {
      if (!inst.isIncognito && !inst.windowManager.win.isDestroyed()) return inst;
    }
    return null;
  }

  function getAnyInstance(): BrowserInstance | null {
    return findNormalInstance() ?? instances.values().next().value ?? null;
  }

  function findBestSessionOwner(): BrowserInstance | null {
    const preferred = findNormalInstance();
    const countWebTabs = (inst: BrowserInstance) =>
      inst.tabManager.getTabs().filter((tab) => !isInternalSettingsUrl(tab.url)).length;
    if (preferred && countWebTabs(preferred) > 0) return preferred;

    let best = preferred;
    let bestCount = preferred ? countWebTabs(preferred) : 0;
    for (const inst of instances.values()) {
      if (inst.isIncognito || inst.windowManager.win.isDestroyed()) continue;
      const count = countWebTabs(inst);
      if (count > bestCount) {
        best = inst;
        bestCount = count;
      }
    }
    return best;
  }

  function saveSession(inst: BrowserInstance): void {
    if (inst.isIncognito || !stateStore.getSettings().restoreSessionOnStartup) return;
    const webTabs = inst.tabManager.getTabs().filter((tab) => !isInternalSettingsUrl(tab.url));
    const activeIndex = Math.max(
      0,
      webTabs.findIndex((tab) => tab.id === inst.tabManager.getActiveTabId())
    );
    stateStore.saveSessionSnapshot({
      tabs: webTabs.map((tab) => ({
        url: tab.url,
        title: tab.title,
        favicon: tab.favicon,
        isMuted: tab.isMuted,
        zoomFactor: tab.zoomFactor
      })),
      activeIndex
    });
  }

  function syncAllWindowsAppearance(): void {
    const settings = stateStore.getSettings();
    const isDark = computeEffectiveDark();
    nativeTheme.themeSource = settings.theme.colorScheme;

    // Page-level transparency CSS only depends on the effective color scheme.
    // Re-injecting it for every opacity/radius slider tick forces every open
    // tab to rebuild its stylesheet for no visual change.
    const tabAppearanceKey = isDark ? 'dark' : 'light';
    const refreshTabCss = tabAppearanceKey !== lastTabAppearanceKey;
    lastTabAppearanceKey = tabAppearanceKey;

    for (const inst of instances.values()) {
      inst.windowManager.applyBackdrop(settings.theme.material, isDark);
      if (refreshTabCss) {
        inst.tabManager.syncAllTabsAppearance();
      }
      inst.viewCoordinator.layout(
        settings,
        inst.overlayMode,
        inst.windowManager.isFullscreen()
      );
    }
  }

  function buildSnapshot(
    inst: BrowserInstance,
    audience: SnapshotAudience = 'full',
    precomputedTabs?: ReturnType<TabManager['getTabs']>
  ): BrowserSnapshot {
    const settings = stateStore.getSettings();
    const mode = inst.overlayMode;
    const effectiveAudience: SnapshotAudience =
      audience === 'overlay' && mode === 'settings-modal' ? 'full' : audience;
    const isFull = effectiveAudience === 'full' || effectiveAudience === 'settings';
    const isDock = effectiveAudience === 'dock';
    const isCommandOverlay =
      effectiveAudience === 'overlay' && (mode === 'command-new' || mode === 'command-edit');
    const includeBookmarks = isFull || isCommandOverlay;
    const includeHistory = isFull || isCommandOverlay;
    const includeDownloads =
      isFull ||
      effectiveAudience === 'shell' ||
      (effectiveAudience === 'overlay' && (mode === 'downloads' || mode === 'quick-settings'));
    const includeExtensions = isFull || effectiveAudience === 'shell';
    const includeCredentials =
      isFull ||
      (effectiveAudience === 'overlay' &&
        (mode === 'password-prompt' || mode === 'autofill-picker'));
    const includeDevices = isFull || (effectiveAudience === 'overlay' && mode === 'device-picker');

    return {
      tabs: precomputedTabs ?? inst.tabManager.getTabs(),
      activeTabId: inst.tabManager.getActiveTabId(),
      essentials: stateStore.getEssentials(),
      settings,
      overlayMode: inst.overlayMode,
      commandSeed: effectiveAudience === 'overlay' ? inst.commandSeed : null,
      topBarScrollPhase: inst.viewCoordinator.getTopBarScrollPhase(),
      dockHoverOpen: isDock || isFull || effectiveAudience === 'overlay'
        ? inst.viewCoordinator.getDockHoverOpen()
        : false,
      dockEdgeRevealed: inst.viewCoordinator.getDockEdgeRevealed(),
      isMaximized: inst.windowManager.isMaximized(),
      isWindowFocused: inst.windowManager.isWindowFocused(),
      isIncognito: inst.isIncognito,
      effectiveDark: computeEffectiveDark(),
      isGpuPaused: inst.windowManager.isGpuPaused(),
      isHtmlFullscreen: inst.windowManager.getIsHtmlFullscreen(),
      isFullscreen: inst.windowManager.isFullscreen(),
      adblockBlockedCount: isFull ? blockerService?.getBlockedCount() ?? 0 : 0,
      adblockEngineReady: isFull ? blockerService?.isEngineReady() ?? false : false,
      extensions: includeExtensions && !inst.isIncognito ? extensionManager?.getExtensions() ?? [] : [],
      devicePermissions: includeDevices ? stateStore.getDevicePermissions() : [],
      pendingDevicePicker:
        includeDevices ? webDeviceBridge?.getPendingSelection(inst.id) ?? null : null,
      bookmarks: includeBookmarks ? stateStore.getBookmarks() : [],
      bookmarkFolders: includeBookmarks ? stateStore.getBookmarkFolders() : [],
      history: includeHistory && !inst.isIncognito ? stateStore.getHistory() : [],
      downloads: includeDownloads ? downloadManager?.getDownloads(inst.sessionTag) ?? [] : [],
      savedCredentials:
        includeCredentials && !inst.isIncognito ? passwordVault?.listMetadata() ?? [] : [],
      pendingPasswordPrompt:
        includeCredentials && !inst.isIncognito
          ? passwordVault?.getPendingPrompt(inst.id) ?? null
          : null,
      pendingAutofill:
        includeCredentials && inst.pendingAutofill
          ? {
              origin: inst.pendingAutofill.origin,
              anchorRect: inst.pendingAutofill.anchorRect,
              candidates: inst.pendingAutofill.candidates
            }
          : null,
      resolvedLanguage: resolveCurrentLanguage(),
      updateStatus: updateService.getStatus(),
      systemInfo: isFull
        ? {
            appVersion: app.getVersion(),
            electronVersion: process.versions.electron ?? '',
            chromeVersion: process.versions.chrome ?? '',
            widevineReady: WidevineService.isReady(),
            hardwareAccelerationActive: initialHardwareAccel,
            hardwareAccelerationPendingRestart: settings.hardwareAcceleration !== initialHardwareAccel
          }
        : {
            appVersion: '',
            electronVersion: '',
            chromeVersion: '',
            widevineReady: false,
            hardwareAccelerationActive: false,
            hardwareAccelerationPendingRestart: false
          }
    };
  }

  function sendSnapshot(inst: BrowserInstance, includeOverlay: boolean): void {
    if (inst.windowManager.win.isDestroyed()) return;

    // One keyboard/mouse tick can produce many tab events. Each renderer gets
    // only the fields it can actually display, and the full payload is built
    // once even when several settings tabs are open.
    const shellWc = inst.windowManager.win.webContents;
    const tabs = inst.tabManager.getTabs();
    const settings = stateStore.getSettings();
    const essentials = stateStore.getEssentials();
    inst.viewCoordinator.setDockItemCounts(
      tabs.length,
      settings.essentialsEnabled ? essentials.length : 0
    );

    const prevTabCount = lastTabCountByInstance.get(inst.id);
    const transitionedZero =
      prevTabCount === undefined
        ? tabs.length === 0
        : (prevTabCount === 0) !== (tabs.length === 0);
    lastTabCountByInstance.set(inst.id, tabs.length);

    if (!shellWc.isDestroyed()) {
      shellWc.send(IPC_CHANNELS.SNAPSHOT_UPDATE, buildSnapshot(inst, 'shell', tabs));
    }

    const dockWc = inst.viewCoordinator.dockView.webContents;
    if (!dockWc.isDestroyed()) {
      if (inst.viewCoordinator.isDockVisible()) {
        dockNeedsSyncByInstance.delete(inst.id);
        dockWc.send(IPC_CHANNELS.SNAPSHOT_UPDATE, buildSnapshot(inst, 'dock', tabs));
      } else {
        dockNeedsSyncByInstance.add(inst.id);
      }
    }

    if (includeOverlay || transitionedZero) {
      const overlayWc = inst.viewCoordinator.overlayView.webContents;
      if (!overlayWc.isDestroyed()) {
        overlayWc.send(IPC_CHANNELS.SNAPSHOT_UPDATE, buildSnapshot(inst, 'overlay', tabs));
      }
    }

    const settingWcs = inst.tabManager
      .getInternalSettingsWebContents()
      .filter((wc) => !wc.isDestroyed());
    if (settingWcs.length > 0) {
      const fullSnapshot = buildSnapshot(inst, 'full', tabs);
      for (const wc of settingWcs) {
        wc.send(IPC_CHANNELS.SNAPSHOT_UPDATE, fullSnapshot);
      }
    }
  }

  function broadcastToInstance(inst: BrowserInstance): void {
    if (inst.windowManager.win.isDestroyed()) return;
    if (pendingBroadcastTimers.has(inst.id)) return;
    const timer = setTimeout(() => {
      pendingBroadcastTimers.delete(inst.id);
      if (inst.windowManager.win.isDestroyed()) return;
      sendSnapshot(inst, inst.overlayMode !== 'none');
    }, 16);
    pendingBroadcastTimers.set(inst.id, timer);
  }

  function broadcastAllInstances(): void {
    for (const inst of instances.values()) {
      broadcastToInstance(inst);
    }
  }

  function cancelScheduledBroadcast(instId: number): void {
    const timer = pendingBroadcastTimers.get(instId);
    if (timer) {
      clearTimeout(timer);
      pendingBroadcastTimers.delete(instId);
    }
  }

  function setOverlayMode(inst: BrowserInstance, next: OverlayMode): void {
    if (inst.overlayMode === 'settings-modal' && next !== 'settings-modal') {
      inst.tabManager.setShortcutCapture(false);
    }
    if (inst.overlayMode === 'device-picker' && next !== 'device-picker') {
      webDeviceBridge?.cancelPendingForInstance(inst.id, false);
    }
    if (inst.overlayMode === 'password-prompt' && next !== 'password-prompt') {
      void passwordVault?.resolveSavePrompt(inst.id, false);
    }
    if (next !== 'autofill-picker') {
      inst.pendingAutofill = null;
    }
    if (next === 'none') {
      inst.commandSeed = null;
    }

    inst.overlayMode = next;
    inst.viewCoordinator.layout(
      stateStore.getSettings(),
      inst.overlayMode,
      inst.windowManager.isFullscreen()
    );

    // Deliver overlay transitions synchronously (both open and close) so the
    // expanded overlayView never flashes an empty click-swallowing frame before
    // the 16ms debounced broadcast arrives.
    const overlayWc = inst.viewCoordinator.overlayView.webContents;
    if (!overlayWc.isDestroyed()) {
      overlayWc.send(IPC_CHANNELS.SNAPSHOT_UPDATE, buildSnapshot(inst, 'overlay'));
    }
    if (dockNeedsSyncByInstance.has(inst.id) && inst.viewCoordinator.isDockVisible()) {
      const dockWc = inst.viewCoordinator.dockView.webContents;
      if (!dockWc.isDestroyed()) {
        dockNeedsSyncByInstance.delete(inst.id);
        dockWc.send(IPC_CHANNELS.SNAPSHOT_UPDATE, buildSnapshot(inst, 'dock'));
      }
    }
    inst.commandSeed = null;

    if (inst.windowManager.isWindowFocused()) {
      if (inst.overlayMode === 'none') {
        inst.viewCoordinator.focusActiveTabOrShell();
      } else if (inst.overlayMode !== 'autofill-picker') {
        inst.viewCoordinator.focusOverlay();
      }
    }
    broadcastToInstance(inst);
  }

  function cycleSidebarMode(_inst: BrowserInstance): void {
    const currentMode = stateStore.getSettings().sidebarMode;
    const nextMode = currentMode === 'expanded' ? 'compact' : 'expanded';
    stateStore.updateSettings({ sidebarMode: nextMode });
    for (const item of instances.values()) {
      item.viewCoordinator.setDockHoverOpen(false);
      if (item.overlayMode === 'hover-sidebar') {
        setOverlayMode(item, 'none');
        continue;
      }
      item.viewCoordinator.layout(
        stateStore.getSettings(),
        item.overlayMode,
        item.windowManager.isFullscreen()
      );
      broadcastToInstance(item);
    }
  }

  async function createBrowserInstance(isIncognito: boolean): Promise<BrowserInstance> {
    const sessionTag = isIncognito ? `incognito-${randomUUID()}` : 'default';
    const browserSession = isIncognito
      ? session.fromPartition(sessionTag, { cache: true })
      : session.defaultSession;

    if (isIncognito) {
      applyAcceptLanguageToSession(browserSession);
      WidevineService.configureSession(browserSession, sitePermissionManager);
      blockerService.attachToSession(browserSession);
      downloadManager.attachToSession(browserSession, sessionTag);
      webDeviceBridge.attachToSession(browserSession, true);
    }

    let instRef!: BrowserInstance;

    const windowManager = new WindowManager(
      stateStore.getSettings().theme.material,
      computeEffectiveDark(),
      () => broadcastToInstance(instRef),
      () =>
        instRef?.viewCoordinator.layout(
          stateStore.getSettings(),
          instRef.overlayMode,
          windowManager.isFullscreen()
        )
    );

    const viewCoordinator = new ViewCoordinator(
      windowManager.win,
      () => {
        if (instRef && !instRef.windowManager.win.isDestroyed()) {
          sendSnapshot(instRef, true);
        }
      },
      () => {
        if (instRef && !instRef.windowManager.win.isDestroyed()) {
          sendSnapshot(instRef, instRef.overlayMode !== 'none');
        }
      }
    );

    const tabManager = new TabManager({
      stateStore,
      transparencyStore,
      viewCoordinator,
      browserSession,
      isIncognito,
      getOverlayMode: () => instRef.overlayMode,
      onOpenOverlay: (mode) => setOverlayMode(instRef, mode),
      onCloseOverlay: () => setOverlayMode(instRef, 'none'),
      onCycleSidebar: () => cycleSidebarMode(instRef),
      onOpenNewWindow: () => {
        void createBrowserInstance(false);
      },
      onOpenIncognito: () => {
        void createBrowserInstance(true);
      },
      onToggleFullscreen: () => {
        windowManager.toggleFullscreen();
      },
      onBroadcast: () => broadcastToInstance(instRef)
    });

    tabManager.setIntegrations(blockerService, isIncognito ? null : extensionManager, webDeviceBridge);

    instRef = {
      id: windowManager.win.id,
      sessionTag,
      isIncognito,
      browserSession,
      windowManager,
      viewCoordinator,
      tabManager,
      overlayMode: 'none',
      commandSeed: null,
      pendingAutofill: null
    };

    instances.set(instRef.id, instRef);
    if (!isIncognito) {
      lastNormalInstanceId = instRef.id;
      if (primaryInstanceId === null) {
        primaryInstanceId = instRef.id;
      }
    }
    windowManager.win.on('focus', () => {
      if (!isIncognito) {
        lastNormalInstanceId = instRef.id;
      }
      if (instRef.overlayMode === 'none' && !instRef.tabManager.getActiveTabId()) {
        instRef.viewCoordinator.focusOverlay();
      }
    });

    windowManager.win.on('closed', () => {
      if (!instRef.isIncognito && !isQuitting) {
        const normalWindowsLeft = Array.from(instances.values()).filter(
          (item) => !item.isIncognito && item.id !== instRef.id
        ).length;
        if (
          normalWindowsLeft === 0 ||
          instRef.tabManager.getTabs().some((tab) => !isInternalSettingsUrl(tab.url))
        ) {
          saveSession(instRef);
        }
      }
      cancelScheduledBroadcast(instRef.id);
      lastTabCountByInstance.delete(instRef.id);
      dockNeedsSyncByInstance.delete(instRef.id);
      instances.delete(instRef.id);
      if (primaryInstanceId === instRef.id) {
        primaryInstanceId = null;
      }
      if (lastNormalInstanceId === instRef.id) {
        lastNormalInstanceId = null;
      }
      webDeviceBridge?.cancelPendingForInstance(instRef.id, false);
      if (instRef.isIncognito) {
        webDeviceBridge?.detachFromSession(instRef.browserSession);
      }
      passwordVault?.clearInstancePrompt(instRef.id);
      tabManager.disposeAll();
      viewCoordinator.dispose();
      void stateStore.flush();
      if (instRef.isIncognito) {
        downloadManager?.purgeSession(instRef.sessionTag);
        void instRef.browserSession.clearStorageData().catch(() => {});
        void instRef.browserSession.clearCache().catch(() => {});
      }
    });

    windowManager.win.on('blur', () => {
      let changed = false;
      if (instRef.overlayMode === 'floating-topbar' || instRef.overlayMode === 'hover-sidebar') {
        setOverlayMode(instRef, 'none');
        changed = true;
      }
      if (instRef.viewCoordinator.getDockHoverOpen()) {
        instRef.viewCoordinator.setDockHoverOpen(false);
        changed = true;
      }
      if (changed) {
        broadcastToInstance(instRef);
      }
    });

    windowManager.win.webContents.on('before-input-event', (event, input) => {
      tabManager.handleAcceleratorInput(event, input, windowManager.win.webContents);
    });
    viewCoordinator.overlayView.webContents.on('before-input-event', (event, input) => {
      tabManager.handleAcceleratorInput(event, input, viewCoordinator.overlayView.webContents);
    });
    viewCoordinator.dockView.webContents.on('before-input-event', (event, input) => {
      tabManager.handleAcceleratorInput(event, input, viewCoordinator.dockView.webContents);
    });

    if (!isSmokeTest) {
      windowManager.win.once('ready-to-show', () => {
        windowManager.win.show();
      });
    }

    await Promise.all([
      windowManager.loadShell(),
      viewCoordinator.loadOverlay(),
      viewCoordinator.loadDock()
    ]);
    if (!instRef.tabManager.getActiveTabId() && instRef.overlayMode === 'none') {
      instRef.viewCoordinator.focusOverlay();
    }
    broadcastToInstance(instRef);
    return instRef;
  }

  app.on('second-instance', (_event, argv) => {
    void (async () => {
      const target = findNormalInstance() ?? (await createBrowserInstance(false));
      const win = target.windowManager.win;
      if (!win.isDestroyed()) {
        if (win.isMinimized()) win.restore();
        win.focus();
      }
      const launchUrl = extractLaunchUrlFromArgv(argv);
      if (launchUrl) {
        await target.tabManager.createTab(launchUrl, true);
      }
    })();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });

  app.on('before-quit', (event) => {
    if (quitFlushComplete) return;
    event.preventDefault();
    isQuitting = true;
    if (quitFlushStarted) return;
    quitFlushStarted = true;

    const sessionOwner = findBestSessionOwner();
    if (sessionOwner) saveSession(sessionOwner);
    disposeIpcHandlers?.();
    disposeIpcHandlers = null;
    for (const timer of pendingBroadcastTimers.values()) {
      clearTimeout(timer);
    }
    pendingBroadcastTimers.clear();
    tabSleeper?.dispose();
    updateService?.dispose();
    blockerService?.dispose();
    downloadManager?.dispose();
    webDeviceBridge?.dispose();
    void (stateStore?.flush() ?? Promise.resolve()).finally(() => {
      quitFlushComplete = true;
      app.quit();
    });
  });

  app.whenReady().then(async () => {
    stateStore = new LocalStateStore();
    applyAcceptLanguageToSession(session.defaultSession);
    updateService = new UpdateService(
      () => stateStore.getSettings().autoCheckUpdates,
      () => broadcastAllInstances(),
      isSmokeTest
    );
    siteDataManager = new SiteDataManager();
    sitePermissionManager = new SitePermissionManager(
      stateStore,
      (wc) => resolveInstanceByWebviewWc(wc.id)?.windowManager.win ?? null,
      () => broadcastAllInstances()
    );
    WidevineService.configureSession(session.defaultSession, sitePermissionManager);

    transparencyStore = new TransparencyStore(stateStore, () => computeEffectiveDark());
    nativeTheme.themeSource = stateStore.getSettings().theme.colorScheme;

    passwordVault = new PasswordVault();

    blockerService = new BlockerService(
      stateStore,
      getAllTabUrls,
      isAnyUiWebContents,
      () => broadcastAllInstances()
    );
    blockerService.initialize();

    downloadManager = new DownloadManager(() => broadcastAllInstances());
    downloadManager.attachToSession(session.defaultSession, 'default');

    webDeviceBridge = new WebDeviceBridge(
      stateStore,
      (targetWcId) => {
        const singleInstance = instances.size === 1 ? getAnyInstance() : null;
        const target =
          (typeof targetWcId === 'number' ? resolveInstanceByWebviewWc(targetWcId) : null) ??
          singleInstance;
        if (!target) return null;
        setOverlayMode(target, 'device-picker');
        return target.id;
      },
      (ownerInstanceId) => {
        const target = instances.get(ownerInstanceId);
        if (target?.overlayMode === 'device-picker') {
          setOverlayMode(target, 'none');
        }
      },
      () => broadcastAllInstances()
    );
    webDeviceBridge.initialize();

    extensionManager = new ExtensionManager(
      () => findNormalInstance()?.windowManager.win ?? BrowserWindowFallback(),
      {
        createTab: async (url, activate) => {
          const inst = findNormalInstance() ?? (await createBrowserInstance(false));
          return inst.tabManager.createTab(url, activate);
        },
        switchTabByWc: (wc) => {
          for (const inst of instances.values()) {
            inst.tabManager.switchTabByWebContents(wc);
          }
        },
        closeTabByWc: async (wc) => {
          for (const inst of instances.values()) {
            await inst.tabManager.closeTabByWebContents(wc);
          }
        },
        getWebContentsByTabId: (tabId) => {
          for (const inst of instances.values()) {
            const wc = inst.tabManager.getTabWebContents(tabId);
            if (wc) return wc;
          }
          return null;
        }
      },
      () => broadcastAllInstances()
    );

    tabSleeper = new TabSleeper(stateStore, (maxIdleMs) => {
      for (const inst of instances.values()) {
        inst.tabManager.sleepIdleTabs(maxIdleMs);
      }
    });
    tabSleeper.start();

    nativeTheme.on('updated', () => {
      if (stateStore.getSettings().theme.colorScheme === 'system') {
        syncAllWindowsAppearance();
        broadcastAllInstances();
      }
    });

    const ctx: AppCoordinatorContext = {
      instances,
      stateStore,
      blockerService,
      webDeviceBridge,
      extensionManager,
      passwordVault,
      siteDataManager,
      sitePermissionManager,
      downloadManager,
      updateService,
      getAllTabUrls,
      isAnyUiWebContents,
      resolveInstanceByWebviewWc,
      buildSnapshot,
      broadcastToInstance,
      broadcastAllInstances,
      syncAllWindowsAppearance,
      applyAcceptLanguage,
      setOverlayMode,
      cycleSidebarMode,
      createBrowserInstance
    };

    disposeIpcHandlers = registerIpcHandlers(ctx);

    const mainInst = await createBrowserInstance(false);

    if (isSmokeTest) {
      await extensionManager.initialize(false);
      await blockerService.loadCachedEngineAsync();
      const { runSmokeSuite } = await import('./smoke/runSmokeSuite');
      await runSmokeSuite(ctx, mainInst);
      return;
    }

    if (stateStore.getSettings().restoreSessionOnStartup) {
      mainInst.tabManager.restoreSession(stateStore.getSessionSnapshot());
    }

    void WidevineService.initializeComponentsAsync(() => broadcastAllInstances());
    void blockerService.loadCachedEngineAsync();
    void extensionManager.initialize(true);
    updateService.startBackgroundChecks();

    const launchUrl = extractLaunchUrlFromArgv(process.argv);
    if (launchUrl) {
      await mainInst.tabManager.createTab(launchUrl, true);
    }
  });
}

function BrowserWindowFallback(): Electron.BrowserWindow {
  throw new Error('No active BrowserWindow');
}
