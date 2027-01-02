import fs from 'node:fs';
import { app, dialog, ipcMain, Menu, net, type IpcMainInvokeEvent } from 'electron';
import { getUiCopy, resolveAppLanguage } from '@shared/i18n';
import { IPC_CHANNELS } from '@shared/ipc/channels';
import type {
  BookmarkDraft,
  BrowserSettings,
  HistoryRange,
  OverlayMode,
  SnapshotAudience
} from '@shared/types/settings';
import type { EssentialItem } from '@shared/types/tab';
import type { ThemeConfig } from '@shared/types/theme';
import {
  isInternalSettingsUrl,
  isSafeNavigationUrl,
  normalizeStrictOrigin
} from '@shared/utils/url';
import { fetchSafeFaviconDataUrl } from '../theme/MediaProtocol';
import type { AppCoordinatorContext, BrowserInstance } from '../types';

const VALID_OPEN_OVERLAY_MODES = new Set<Exclude<OverlayMode, 'none'>>([
  'command-new',
  'command-edit',
  'hover-sidebar',
  'floating-topbar',
  'floating-window-controls',
  'settings-modal',
  'quick-settings',
  'theme-studio',
  'device-picker',
  'downloads',
  'password-prompt',
  'autofill-picker'
]);

const MAX_IMPORT_BYTES = 10 * 1024 * 1024;

function resolveTrustedInstance(
  ctx: AppCoordinatorContext,
  event: IpcMainInvokeEvent
): BrowserInstance | null {
  const sender = event.sender;
  if (!sender || sender.isDestroyed()) return null;
  if (event.senderFrame !== sender.mainFrame) return null;
  const senderId = sender.id;
  for (const inst of ctx.instances.values()) {
    const shellId = !inst.windowManager.win.isDestroyed() ? inst.windowManager.win.webContents.id : -1;
    const overlayId = !inst.viewCoordinator.overlayView.webContents.isDestroyed()
      ? inst.viewCoordinator.overlayView.webContents.id
      : -1;
    const dockId = !inst.viewCoordinator.dockView.webContents.isDestroyed()
      ? inst.viewCoordinator.dockView.webContents.id
      : -1;
    if (
      senderId === shellId ||
      senderId === overlayId ||
      senderId === dockId ||
      inst.tabManager.isInternalSettingsWebContents(senderId)
    ) {
      return inst;
    }
  }
  return null;
}

function resolveSnapshotAudience(
  inst: BrowserInstance,
  event: IpcMainInvokeEvent
): SnapshotAudience {
  if (event.sender.id === inst.windowManager.win.webContents.id) return 'shell';
  if (event.sender.id === inst.viewCoordinator.dockView.webContents.id) return 'dock';
  if (event.sender.id === inst.viewCoordinator.overlayView.webContents.id) return 'overlay';
  return 'full';
}

function assertInternalSettingsSender(
  inst: BrowserInstance,
  event: IpcMainInvokeEvent,
  channel: string
): void {
  const overlayWcId = !inst.viewCoordinator.overlayView.webContents.isDestroyed()
    ? inst.viewCoordinator.overlayView.webContents.id
    : -1;
  if (
    event.sender.id !== overlayWcId &&
    !inst.tabManager.isInternalSettingsWebContents(event.sender.id)
  ) {
    throw new Error(`Channel ${channel} is restricted to internal settings`);
  }
}

export function registerIpcHandlers(ctx: AppCoordinatorContext): () => void {
  const registeredHandleChannels: string[] = [];
  const registeredListeners: Array<[string, (event: Electron.IpcMainEvent, ...args: unknown[]) => void]> = [];

  const registerHandle = (
    channel: string,
    handler: (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown
  ) => {
    registeredHandleChannels.push(channel);
    ipcMain.handle(channel, handler);
  };

  const registerOn = <Args extends unknown[]>(
    channel: string,
    listener: (event: Electron.IpcMainEvent, ...args: Args) => void
  ) => {
    const wrapped = listener as (event: Electron.IpcMainEvent, ...args: unknown[]) => void;
    registeredListeners.push([channel, wrapped]);
    ipcMain.on(channel, wrapped);
  };

  const handleTrusted = <A extends unknown[], R>(
    channel: string,
    handler: (inst: BrowserInstance, event: IpcMainInvokeEvent, ...args: A) => R
  ) => {
    registerHandle(channel, (event: IpcMainInvokeEvent, ...args: unknown[]) => {
      const inst = resolveTrustedInstance(ctx, event);
      if (!inst) throw new Error(`Untrusted IPC sender rejected on channel: ${channel}`);
      return handler(inst, event, ...(args as A));
    });
  };

  let appearanceSyncTimer: NodeJS.Timeout | null = null;
  const scheduleAppearanceSync = (): void => {
    if (appearanceSyncTimer) return;
    appearanceSyncTimer = setTimeout(() => {
      appearanceSyncTimer = null;
      ctx.syncAllWindowsAppearance();
      ctx.broadcastAllInstances();
    }, 48);
  };

  handleTrusted(IPC_CHANNELS.SNAPSHOT_GET, (inst, event) =>
    ctx.buildSnapshot(inst, resolveSnapshotAudience(inst, event))
  );

  handleTrusted(IPC_CHANNELS.TAB_CREATE, (inst, _e, url: unknown) => {
    if (typeof url !== 'string' || !url.trim()) {
      ctx.setOverlayMode(inst, 'command-new');
      return '';
    }
    return inst.tabManager.createTab(url, true);
  });

  handleTrusted(IPC_CHANNELS.TAB_SWITCH, (inst, _e, tabId: unknown) => {
    if (typeof tabId !== 'string') return;
    inst.tabManager.switchTab(tabId);
    if (inst.overlayMode !== 'none') ctx.setOverlayMode(inst, 'none');
  });

  handleTrusted(IPC_CHANNELS.TAB_CLOSE, (inst, _e, tabId: unknown) => {
    if (typeof tabId !== 'string') return;
    return inst.tabManager.closeTab(tabId);
  });

  handleTrusted(IPC_CHANNELS.TAB_REOPEN_CLOSED, (inst) => inst.tabManager.reopenClosedTab());

  handleTrusted(IPC_CHANNELS.TAB_DUPLICATE, (inst, _e, tabId: unknown) => {
    if (typeof tabId !== 'string') return;
    return inst.tabManager.duplicateTab(tabId);
  });

  handleTrusted(IPC_CHANNELS.TAB_MOVE, (inst, _e, tabId: unknown, index: unknown) => {
    if (typeof tabId !== 'string' || typeof index !== 'number') return;
    inst.tabManager.moveTab(tabId, index);
  });

  handleTrusted(IPC_CHANNELS.TAB_GET_PREVIEW, (inst, _e, tabId: unknown) => {
    if (typeof tabId !== 'string' || !tabId) return null;
    return inst.tabManager.captureTabPreview(tabId);
  });

  handleTrusted(IPC_CHANNELS.TAB_SLEEP, (inst, _e, tabId: unknown) => {
    if (typeof tabId !== 'string') return;
    inst.tabManager.sleepTab(tabId);
  });

  handleTrusted(IPC_CHANNELS.TAB_TOGGLE_MUTE, (inst, _e, tabId: unknown) => {
    if (typeof tabId !== 'string') return;
    inst.tabManager.toggleMuteTab(tabId);
  });

  handleTrusted(IPC_CHANNELS.TAB_TOGGLE_ESSENTIAL, (inst, _e, tabId: unknown) => {
    if (typeof tabId !== 'string') return;
    inst.tabManager.togglePinEssential(tabId);
  });

  handleTrusted(IPC_CHANNELS.TAB_CONTEXT_MENU, (inst, _e, tabId: unknown) => {
    if (typeof tabId !== 'string') return;
    const tab = inst.tabManager.getTabState(tabId);
    if (!tab) return;
    const settings = ctx.stateStore.getSettings();
    const copy = getUiCopy(resolveAppLanguage(settings.language, app.getLocale()));
    const isInternal = isInternalSettingsUrl(tab.url);
    const isActive = inst.tabManager.getActiveTabId() === tabId;
    const template: Electron.MenuItemConstructorOptions[] = isInternal
      ? [
          {
            label: copy.nativeMenus.tab.closeTab,
            click: () => void inst.tabManager.closeTab(tabId)
          }
        ]
      : [
          {
            label: tab.isEssential
              ? copy.nativeMenus.tab.unpinEssential
              : copy.nativeMenus.tab.pinEssential,
            click: () => inst.tabManager.togglePinEssential(tabId)
          },
          {
            label: copy.nativeMenus.tab.siteTransparency,
            type: 'checkbox',
            checked: tab.isTransparentSite,
            click: () => void inst.tabManager.toggleSiteTransparencyForTab(tabId)
          },
          {
            label: copy.nativeMenus.tab.siteAdblock,
            type: 'checkbox',
            enabled: settings.adblockEnabled,
            checked: settings.adblockEnabled && !tab.isAdblockWhitelisted,
            click: () => inst.tabManager.toggleSiteAdblockForTab(tabId)
          },
          {
            label: copy.nativeMenus.tab.sleepTab,
            enabled: !isActive && !tab.isSleeping && !tab.isAudioPlaying,
            click: () => inst.tabManager.sleepTab(tabId)
          },
          { type: 'separator' },
          {
            label: copy.nativeMenus.tab.copyUrl,
            click: () => inst.tabManager.copyTabUrl(tabId)
          },
          {
            label: copy.nativeMenus.tab.duplicateTab,
            click: () => void inst.tabManager.duplicateTab(tabId)
          },
          { type: 'separator' },
          {
            label: tab.isMuted ? copy.nativeMenus.tab.unmuteTab : copy.nativeMenus.tab.muteTab,
            enabled: !tab.isSleeping,
            click: () => inst.tabManager.toggleMuteTab(tabId)
          },
          {
            label: copy.nativeMenus.tab.closeOtherTabs,
            click: () => void inst.tabManager.closeOtherTabs(tabId)
          },
          {
            label: copy.nativeMenus.tab.closeTabsBelow,
            click: () => void inst.tabManager.closeTabsToRight(tabId)
          },
          { type: 'separator' },
          {
            label: copy.nativeMenus.tab.recentlyClosed,
            enabled: inst.tabManager.getClosedTabCount() > 0,
            submenu: inst.tabManager.getClosedTabs().map((entry) => ({
              label: (entry.title || entry.url).slice(0, 64),
              click: () => void inst.tabManager.reopenClosedTab(entry.url)
            }))
          },
          {
            label: copy.nativeMenus.tab.reopenClosedTab,
            accelerator: settings.shortcutBindings.reopenClosedTab,
            enabled: inst.tabManager.getClosedTabCount() > 0,
            click: () => void inst.tabManager.reopenClosedTab()
          },
          { type: 'separator' },
          {
            label: copy.nativeMenus.tab.closeTab,
            click: () => void inst.tabManager.closeTab(tabId)
          }
        ];
    Menu.buildFromTemplate(template).popup({ window: inst.windowManager.win });
  });

  handleTrusted(IPC_CHANNELS.ESSENTIAL_OPEN, async (inst, _e, item: unknown) => {
    const candidate = item as Partial<EssentialItem> | null;
    if (!candidate || typeof candidate !== 'object' || typeof candidate.url !== 'string' || !isSafeNavigationUrl(candidate.url)) {
      return;
    }
    await inst.tabManager.openEssential(candidate as EssentialItem);
    if (inst.overlayMode !== 'none') ctx.setOverlayMode(inst, 'none');
  });

  handleTrusted(IPC_CHANNELS.ESSENTIAL_CONTEXT_MENU, (inst, _e, essentialId: unknown) => {
    if (typeof essentialId !== 'string') return;
    const item = ctx.stateStore.getEssentials().find((e) => e.id === essentialId);
    if (!item) return;
    const copy = getUiCopy(
      resolveAppLanguage(ctx.stateStore.getSettings().language, app.getLocale())
    );
    Menu.buildFromTemplate([
      {
        label: copy.nativeMenus.essential.open,
        click: () => {
          void inst.tabManager.openEssential(item).then(() => {
            if (!inst.windowManager.win.isDestroyed() && inst.overlayMode !== 'none') {
              ctx.setOverlayMode(inst, 'none');
            }
          });
        }
      },
      {
        label: copy.nativeMenus.essential.unpin,
        click: () => inst.tabManager.removeEssentialById(essentialId)
      }
    ]).popup({ window: inst.windowManager.win });
  });

  handleTrusted(IPC_CHANNELS.NAV_BACK, (inst) => inst.tabManager.goBack());
  handleTrusted(IPC_CHANNELS.NAV_FORWARD, (inst) => inst.tabManager.goForward());
  handleTrusted(IPC_CHANNELS.NAV_RELOAD, (inst) => inst.tabManager.reload());

  handleTrusted(IPC_CHANNELS.NAV_GO, async (inst, _e, input: unknown) => {
    if (typeof input !== 'string') return;
    await inst.tabManager.navigateActive(input, false);
    if (inst.overlayMode !== 'none') ctx.setOverlayMode(inst, 'none');
  });

  handleTrusted(IPC_CHANNELS.NAV_CREATE_OR_GO, async (inst, _e, input: unknown) => {
    if (typeof input !== 'string') return;
    await inst.tabManager.navigateActive(input, true);
    if (inst.overlayMode !== 'none') ctx.setOverlayMode(inst, 'none');
  });

  handleTrusted(IPC_CHANNELS.NAV_ZOOM, (inst, _e, action: unknown) => {
    if (action !== 'in' && action !== 'out' && action !== 'reset') return;
    inst.tabManager.adjustActiveZoom(action);
  });

  handleTrusted(IPC_CHANNELS.SIDEBAR_CYCLE, (inst) => ctx.cycleSidebarMode(inst));

  handleTrusted(IPC_CHANNELS.SIDEBAR_WIDTH_PREVIEW, (inst, _e, width: unknown) => {
    if (typeof width !== 'number' || !Number.isFinite(width)) return;
    const settings = ctx.stateStore.getSettings();
    if (settings.sidebarMode !== 'expanded' || inst.windowManager.isFullscreen()) return;
    inst.viewCoordinator.previewSidebarWidth(Math.round(Math.min(340, Math.max(188, width))));
  });

  handleTrusted(IPC_CHANNELS.SIDEBAR_SET, (_inst, _e, mode: unknown) => {
    if (mode !== 'expanded' && mode !== 'compact' && mode !== 'mini') return;
    const nextMode = mode === 'mini' ? 'compact' : mode;
    ctx.stateStore.updateSettings({ sidebarMode: nextMode });
    for (const item of ctx.instances.values()) {
      item.viewCoordinator.setDockHoverOpen(false);
      if (item.overlayMode === 'hover-sidebar') {
        ctx.setOverlayMode(item, 'none');
        continue;
      }
      item.viewCoordinator.layout(
        ctx.stateStore.getSettings(),
        item.overlayMode,
        item.windowManager.isFullscreen()
      );
      ctx.broadcastToInstance(item);
    }
  });

  handleTrusted(IPC_CHANNELS.DOCK_SET_HOVER, (inst, _e, open: unknown) => {
    inst.viewCoordinator.setDockHoverOpen(Boolean(open));
    ctx.broadcastToInstance(inst);
  });

  handleTrusted(IPC_CHANNELS.DOCK_SET_REVEALED, (inst, _e, revealed: unknown) => {
    inst.viewCoordinator.setDockPointerInside(Boolean(revealed));
  });

  handleTrusted(IPC_CHANNELS.OVERLAY_OPEN, (inst, _e, mode: unknown, seed?: unknown) => {
    if (typeof mode !== 'string' || !VALID_OPEN_OVERLAY_MODES.has(mode as Exclude<OverlayMode, 'none'>)) return;
    if (typeof seed === 'string' && seed.length > 0) {
      inst.commandSeed = seed;
    }
    ctx.setOverlayMode(inst, mode as Exclude<OverlayMode, 'none'>);
  });

  handleTrusted(IPC_CHANNELS.OVERLAY_CLOSE, (inst) => ctx.setOverlayMode(inst, 'none'));

  handleTrusted(IPC_CHANNELS.OVERLAY_FOCUS_STANDBY, (inst) => {
    if (!inst.tabManager.getActiveTabId() && inst.overlayMode === 'none') {
      inst.viewCoordinator.focusOverlay();
    }
  });

  handleTrusted(IPC_CHANNELS.SETTINGS_UPDATE, (_inst, _e, partial: unknown) => {
    if (!partial || typeof partial !== 'object') return;
    const typedPartial = partial as Partial<BrowserSettings>;
    const previous = ctx.stateStore.getSettings();
    const previousDefaultZoom = previous.defaultZoomFactor;
    const previousLanguage = previous.language;
    const updated = ctx.stateStore.updateSettings(typedPartial);
    ctx.sitePermissionManager.handleSettingsUpdated(typedPartial);
    ctx.blockerService.syncSettings();
    if ('language' in typedPartial && updated.language !== previousLanguage) {
      ctx.applyAcceptLanguage();
    }
    if ('defaultZoomFactor' in typedPartial) {
      for (const item of ctx.instances.values()) {
        item.tabManager.syncDefaultZoom(previousDefaultZoom);
      }
    }
    scheduleAppearanceSync();
  });

  handleTrusted(IPC_CHANNELS.SHORTCUT_CAPTURE, (inst, _e, enabled: unknown) => {
    inst.tabManager.setShortcutCapture(Boolean(enabled));
  });

  handleTrusted(IPC_CHANNELS.SETTINGS_OPEN_TAB, (inst) => {
    ctx.setOverlayMode(inst, 'settings-modal');
  });

  handleTrusted(IPC_CHANNELS.THEME_UPDATE, (_inst, _e, partial: unknown) => {
    if (!partial || typeof partial !== 'object') return;
    const typedPartial = partial as Partial<ThemeConfig>;
    const current = ctx.stateStore.getSettings();
    const materialChanged =
      'material' in typedPartial && typedPartial.material !== current.theme.material;
    const scrollModeChanged =
      'scrollTopBarMode' in typedPartial &&
      typedPartial.scrollTopBarMode !== current.theme.scrollTopBarMode;
    const updated = ctx.stateStore.updateSettings({
      theme: {
        ...current.theme,
        ...typedPartial
      }
    });
    if (materialChanged || scrollModeChanged) {
      if (scrollModeChanged) {
        for (const item of ctx.instances.values()) {
          item.viewCoordinator.resetScrollPhase(updated);
        }
      }
      ctx.syncAllWindowsAppearance();
      ctx.broadcastAllInstances();
      return;
    }
    scheduleAppearanceSync();
  });

  handleTrusted(IPC_CHANNELS.SITE_TRANSPARENCY_TOGGLE, (inst) =>
    inst.tabManager.toggleActiveSiteTransparency()
  );

  handleTrusted(IPC_CHANNELS.FAVICON_DATA_URL, async (_inst, _e, faviconUrl: unknown) => {
    if (typeof faviconUrl !== 'string') return null;
    return fetchSafeFaviconDataUrl(faviconUrl);
  });

  handleTrusted(IPC_CHANNELS.SEARCH_SUGGEST, async (_inst, _e, rawQuery: unknown) => {
    if (typeof rawQuery !== 'string') return [];
    const query = rawQuery.trim().slice(0, 120);
    if (!query) return [];
    const isDuckDuckGo = ctx.stateStore.getSettings().searchEngine === 'duckduckgo';
    const endpoint = isDuckDuckGo
      ? `https://ac.duckduckgo.com/ac/?q=${encodeURIComponent(query)}`
      : `https://suggestqueries.google.com/complete/search?client=firefox&hl=ko&q=${encodeURIComponent(query)}`;
    try {
      const response = await net.fetch(endpoint, { signal: AbortSignal.timeout(1200) });
      if (!response.ok) return [];
      const data: unknown = await response.json();
      const rawItems: unknown[] = isDuckDuckGo
        ? Array.isArray(data)
          ? data.map((entry) =>
              entry && typeof entry === 'object' ? (entry as { phrase?: unknown }).phrase : null
            )
          : []
        : Array.isArray(data) && Array.isArray(data[1])
          ? (data[1] as unknown[])
          : [];
      const deduped: string[] = [];
      const seen = new Set<string>();
      for (const item of rawItems) {
        if (typeof item !== 'string') continue;
        const cleaned = item.trim();
        const key = cleaned.toLowerCase();
        if (!cleaned || seen.has(key)) continue;
        seen.add(key);
        deduped.push(cleaned);
        if (deduped.length >= 5) break;
      }
      return deduped;
    } catch {
      return [];
    }
  });

  handleTrusted(IPC_CHANNELS.ADBLOCK_TOGGLE_SITE, (inst) => {
    inst.tabManager.toggleActiveSiteAdblock();
  });

  handleTrusted(IPC_CHANNELS.ADBLOCK_REMOVE_WHITELIST, (_inst, _e, hostname: unknown) => {
    if (typeof hostname !== 'string') return;
    const next = ctx.stateStore.getSettings().adblockWhitelist.filter((h) => h !== hostname);
    ctx.stateStore.updateSettings({ adblockWhitelist: next });
    ctx.blockerService.syncSettings();
    for (const item of ctx.instances.values()) item.tabManager.syncAdblockWhitelistFlags();
    ctx.broadcastAllInstances();
  });

  handleTrusted(IPC_CHANNELS.ADBLOCK_UPDATE_FILTERS, () => {
    return ctx.blockerService.updateFilters();
  });

  handleTrusted(IPC_CHANNELS.DEVICE_PICK_RESOLVE, (inst, _e, requestId: unknown, deviceId: unknown) => {
    if (typeof requestId !== 'string' || (deviceId !== null && typeof deviceId !== 'string')) {
      return false;
    }
    return ctx.webDeviceBridge.resolvePending(inst.id, requestId, deviceId);
  });

  handleTrusted(IPC_CHANNELS.DEVICE_PERMISSION_REVOKE, (_inst, _e, permissionId: unknown) => {
    if (typeof permissionId !== 'string') return;
    ctx.stateStore.removeDevicePermission(permissionId);
    ctx.broadcastAllInstances();
  });

  handleTrusted(
    IPC_CHANNELS.EXTENSION_ACTIVATE,
    async (inst, event, extensionId: unknown, anchorRect: unknown, eventType: unknown) => {
      if (inst.isIncognito) return;
      if (typeof extensionId !== 'string' || !anchorRect || typeof anchorRect !== 'object') return;
      if (eventType !== 'click' && eventType !== 'contextmenu') return;
      const rect = anchorRect as { x: number; y: number; width: number; height: number };
      await ctx.extensionManager.activateExtensionAction(event, extensionId, rect, eventType);
    }
  );

  handleTrusted(IPC_CHANNELS.EXTENSION_UNINSTALL, async (_inst, _e, extensionId: unknown) => {
    if (typeof extensionId !== 'string') return;
    await ctx.extensionManager.uninstall(extensionId);
  });

  handleTrusted(IPC_CHANNELS.BOOKMARK_TOGGLE_ACTIVE, (inst) => {
    inst.tabManager.toggleActiveBookmark();
    ctx.broadcastAllInstances();
  });

  const finishBookmarkMutation = () => {
    for (const item of ctx.instances.values()) item.tabManager.syncBookmarkFlags();
    ctx.broadcastAllInstances();
  };

  handleTrusted(IPC_CHANNELS.BOOKMARK_ADD, (_inst, _e, draft: unknown) => {
    if (!draft || typeof draft !== 'object') return false;
    const added = ctx.stateStore.addBookmark(draft as BookmarkDraft);
    if (added) finishBookmarkMutation();
    return added;
  });

  handleTrusted(IPC_CHANNELS.BOOKMARK_UPDATE, (_inst, _e, bookmarkId: unknown, draft: unknown) => {
    if (typeof bookmarkId !== 'string' || !draft || typeof draft !== 'object') return false;
    const updated = ctx.stateStore.updateBookmark(bookmarkId, draft as BookmarkDraft);
    if (updated) finishBookmarkMutation();
    return updated;
  });

  handleTrusted(IPC_CHANNELS.BOOKMARK_MOVE, (_inst, _e, bookmarkId: unknown, index: unknown) => {
    if (typeof bookmarkId !== 'string' || typeof index !== 'number') return;
    ctx.stateStore.moveBookmark(bookmarkId, index);
    finishBookmarkMutation();
  });

  handleTrusted(IPC_CHANNELS.BOOKMARK_REMOVE, (_inst, _e, bookmarkId: unknown) => {
    if (typeof bookmarkId !== 'string') return;
    ctx.stateStore.removeBookmark(bookmarkId);
    finishBookmarkMutation();
  });

  handleTrusted(IPC_CHANNELS.BOOKMARK_FOLDER_CREATE, (_inst, _e, name: unknown) => {
    if (typeof name !== 'string') return null;
    const folderId = ctx.stateStore.createBookmarkFolder(name);
    if (folderId) finishBookmarkMutation();
    return folderId;
  });

  handleTrusted(IPC_CHANNELS.BOOKMARK_FOLDER_RENAME, (_inst, _e, folderId: unknown, name: unknown) => {
    if (typeof folderId !== 'string' || typeof name !== 'string') return false;
    const renamed = ctx.stateStore.renameBookmarkFolder(folderId, name);
    if (renamed) finishBookmarkMutation();
    return renamed;
  });

  handleTrusted(IPC_CHANNELS.BOOKMARK_FOLDER_REMOVE, (_inst, _e, folderId: unknown) => {
    if (typeof folderId !== 'string') return;
    ctx.stateStore.removeBookmarkFolder(folderId);
    finishBookmarkMutation();
  });

  handleTrusted(IPC_CHANNELS.BOOKMARK_EXPORT_HTML, async (inst) => {
    const copy = getUiCopy(
      resolveAppLanguage(ctx.stateStore.getSettings().language, app.getLocale())
    );
    const res = await dialog.showSaveDialog(inst.windowManager.win, {
      title: copy.nativeMenus.dialogs.exportBookmarksTitle,
      defaultPath: 'aphrodite-bookmarks.html',
      filters: [{ name: copy.nativeMenus.dialogs.htmlBookmarksFilter, extensions: ['html', 'htm'] }]
    });
    if (res.canceled || !res.filePath) return false;
    try {
      await fs.promises.writeFile(res.filePath, ctx.stateStore.exportBookmarksToNetscapeHtml(), 'utf8');
      return true;
    } catch {
      return false;
    }
  });

  handleTrusted(IPC_CHANNELS.BOOKMARK_IMPORT_HTML, async (inst) => {
    const copy = getUiCopy(
      resolveAppLanguage(ctx.stateStore.getSettings().language, app.getLocale())
    );
    const res = await dialog.showOpenDialog(inst.windowManager.win, {
      title: copy.nativeMenus.dialogs.importBookmarksTitle,
      properties: ['openFile'],
      filters: [{ name: copy.nativeMenus.dialogs.htmlBookmarksFilter, extensions: ['html', 'htm'] }]
    });
    if (res.canceled || res.filePaths.length === 0) return 0;
    try {
      const stat = await fs.promises.stat(res.filePaths[0]);
      if (!stat.isFile() || stat.size > MAX_IMPORT_BYTES) return 0;
      const html = await fs.promises.readFile(res.filePaths[0], 'utf8');
      const added = ctx.stateStore.importBookmarksFromNetscapeHtml(html);
      finishBookmarkMutation();
      return added;
    } catch {
      return 0;
    }
  });

  handleTrusted(IPC_CHANNELS.HISTORY_CLEAR, (_inst, _e, range: unknown) => {
    const validRange: HistoryRange =
      typeof range === 'string' && ['hour', 'day', 'week', 'month', 'all'].includes(range)
        ? (range as HistoryRange)
        : 'all';
    ctx.stateStore.clearHistory(validRange);
    ctx.broadcastAllInstances();
  });

  handleTrusted(IPC_CHANNELS.HISTORY_REMOVE, (_inst, _e, historyId: unknown) => {
    if (typeof historyId !== 'string') return;
    ctx.stateStore.removeHistory(historyId);
    ctx.broadcastAllInstances();
  });

  handleTrusted(IPC_CHANNELS.HISTORY_REMOVE_HOST, (_inst, _e, hostname: unknown) => {
    if (typeof hostname !== 'string') return;
    ctx.stateStore.removeHistoryByHost(hostname);
    ctx.broadcastAllInstances();
  });

  handleTrusted(IPC_CHANNELS.COOKIE_LIST, () => ctx.siteDataManager.listCookieSites());
  handleTrusted(IPC_CHANNELS.COOKIE_CLEAR_ALL, () => ctx.siteDataManager.clearAllCookies());

  handleTrusted(IPC_CHANNELS.SITE_DATA_CLEAR, (_inst, _e, domain: unknown) => {
    if (typeof domain !== 'string') return false;
    return ctx.siteDataManager.clearSiteData(domain);
  });

  handleTrusted(IPC_CHANNELS.CACHE_CLEAR, () => ctx.siteDataManager.clearCache());

  handleTrusted(IPC_CHANNELS.DOWNLOAD_CANCEL, (_inst, _e, downloadId: unknown) => {
    if (typeof downloadId !== 'string') return;
    ctx.downloadManager.cancel(downloadId);
  });

  handleTrusted(IPC_CHANNELS.DOWNLOAD_SHOW_FOLDER, (_inst, _e, downloadId: unknown) => {
    if (typeof downloadId !== 'string') return;
    ctx.downloadManager.showInFolder(downloadId);
  });

  handleTrusted(IPC_CHANNELS.DOWNLOAD_CLEAR_DONE, (inst) => {
    ctx.downloadManager.clearCompleted(inst.sessionTag);
  });

  handleTrusted(IPC_CHANNELS.PASSWORD_PROMPT_RESOLVE, async (inst, _e, save: unknown) => {
    await ctx.passwordVault.resolveSavePrompt(inst.id, Boolean(save));
    if (inst.overlayMode === 'password-prompt') ctx.setOverlayMode(inst, 'none');
    else ctx.broadcastAllInstances();
  });

  handleTrusted(IPC_CHANNELS.PASSWORD_AUTOFILL_SELECT, async (inst, _e, credentialId: unknown) => {
    const pending = inst.pendingAutofill;
    inst.pendingAutofill = null;
    if (inst.overlayMode === 'autofill-picker') {
      ctx.setOverlayMode(inst, 'none');
    }
    if (typeof credentialId === 'string' && credentialId && pending) {
      const view = inst.tabManager.getTabViewByWcId(pending.targetWcId);
      if (view && !view.webContents.isDestroyed()) {
        const dec = await ctx.passwordVault.decryptCredential(credentialId, view.webContents.getURL());
        if (
          dec &&
          !view.webContents.isDestroyed() &&
          normalizeStrictOrigin(view.webContents.getURL()) === pending.origin
        ) {
          view.webContents.send(IPC_CHANNELS.WEBVIEW_FILL_CREDENTIAL, dec);
          view.webContents.focus();
        }
      }
    }
    ctx.broadcastToInstance(inst);
  });

  handleTrusted(IPC_CHANNELS.PASSWORD_DELETE, (inst, event, credentialId: unknown) => {
    assertInternalSettingsSender(inst, event, IPC_CHANNELS.PASSWORD_DELETE);
    if (typeof credentialId !== 'string') return;
    ctx.passwordVault.deleteCredential(credentialId);
    ctx.broadcastAllInstances();
  });

  handleTrusted(IPC_CHANNELS.PASSWORD_REVEAL, (inst, event, credentialId: unknown) => {
    assertInternalSettingsSender(inst, event, IPC_CHANNELS.PASSWORD_REVEAL);
    if (inst.isIncognito || typeof credentialId !== 'string') return null;
    return ctx.passwordVault.revealCredential(credentialId);
  });

  handleTrusted(IPC_CHANNELS.BACKUP_EXPORT, async (inst) => {
    const copy = getUiCopy(
      resolveAppLanguage(ctx.stateStore.getSettings().language, app.getLocale())
    );
    const res = await dialog.showSaveDialog(inst.windowManager.win, {
      title: copy.nativeMenus.dialogs.exportBackupTitle,
      defaultPath: 'aphrodite-backup.json',
      filters: [{ name: copy.nativeMenus.dialogs.backupFilter, extensions: ['json'] }]
    });
    if (res.canceled || !res.filePath) return false;
    try {
      await fs.promises.writeFile(res.filePath, ctx.stateStore.exportBackupJson(), 'utf8');
      return true;
    } catch {
      return false;
    }
  });

  handleTrusted(IPC_CHANNELS.BACKUP_IMPORT, async (inst) => {
    const copy = getUiCopy(
      resolveAppLanguage(ctx.stateStore.getSettings().language, app.getLocale())
    );
    const res = await dialog.showOpenDialog(inst.windowManager.win, {
      title: copy.nativeMenus.dialogs.importBackupTitle,
      properties: ['openFile'],
      filters: [{ name: copy.nativeMenus.dialogs.backupFilter, extensions: ['json'] }]
    });
    if (res.canceled || res.filePaths.length === 0) return false;
    try {
      const stat = await fs.promises.stat(res.filePaths[0]);
      if (!stat.isFile() || stat.size > MAX_IMPORT_BYTES) return false;
      const previousDefaultZoom = ctx.stateStore.getSettings().defaultZoomFactor;
      const raw = await fs.promises.readFile(res.filePaths[0], 'utf8');
      const ok = ctx.stateStore.importBackupJson(raw);
      if (ok) {
        ctx.sitePermissionManager.handleSettingsUpdated(ctx.stateStore.getSettings());
        ctx.blockerService.syncSettings();
        ctx.applyAcceptLanguage();
        ctx.syncAllWindowsAppearance();
        for (const item of ctx.instances.values()) {
          item.tabManager.syncBookmarkFlags();
          item.tabManager.syncAdblockWhitelistFlags();
          item.tabManager.syncDefaultZoom(previousDefaultZoom);
        }
        ctx.broadcastAllInstances();
      }
      return ok;
    } catch {
      return false;
    }
  });

  handleTrusted(IPC_CHANNELS.WINDOW_NEW, async (inst) => {
    ctx.setOverlayMode(inst, 'none');
    await ctx.createBrowserInstance(false);
  });

  handleTrusted(IPC_CHANNELS.WINDOW_NEW_INCOGNITO, async (inst) => {
    ctx.setOverlayMode(inst, 'none');
    await ctx.createBrowserInstance(true);
  });

  handleTrusted(IPC_CHANNELS.WINDOW_MINIMIZE, (inst) => inst.windowManager.minimize());
  handleTrusted(IPC_CHANNELS.WINDOW_TOGGLE_MAXIMIZE, (inst) => inst.windowManager.toggleMaximize());
  handleTrusted(IPC_CHANNELS.WINDOW_TOGGLE_FULLSCREEN, (inst) => {
    ctx.setOverlayMode(inst, 'none');
    inst.windowManager.toggleFullscreen();
  });
  handleTrusted(IPC_CHANNELS.WINDOW_START_DRAG, (inst) => {
    setImmediate(() => inst.windowManager.startNativeDrag());
  });
  handleTrusted(IPC_CHANNELS.WINDOW_CLOSE, (inst) => inst.windowManager.close());

  handleTrusted(IPC_CHANNELS.APP_RELAUNCH, () => {
    app.relaunch();
    app.quit();
  });

  handleTrusted(IPC_CHANNELS.APP_QUIT, () => {
    app.quit();
  });

  handleTrusted(IPC_CHANNELS.UPDATE_CHECK, () => ctx.updateService.checkForUpdates());
  handleTrusted(IPC_CHANNELS.UPDATE_DOWNLOAD, () => ctx.updateService.downloadUpdate());
  handleTrusted(IPC_CHANNELS.UPDATE_INSTALL, () => ctx.updateService.installUpdate());

  const resolveScriptletsForEvent = (
    sender: Electron.WebContents | undefined,
    url: unknown
  ) => {
    if (
      !sender ||
      sender.isDestroyed() ||
      ctx.isAnyUiWebContents(sender.id) ||
      typeof url !== 'string' ||
      !isSafeNavigationUrl(url)
    ) {
      return { css: '', script: '' };
    }
    const topPageUrl = ctx.getAllTabUrls(sender.id);
    return (
      ctx.blockerService?.getSyncScriptletsForUrl(url, topPageUrl) ?? {
        css: '',
        script: ''
      }
    );
  };

  registerOn(IPC_CHANNELS.ADBLOCK_SYNC_SCRIPTLETS, (event, url: unknown) => {
    event.returnValue = resolveScriptletsForEvent(event.sender, url);
  });

  registerHandle(IPC_CHANNELS.ADBLOCK_ASYNC_SCRIPTLETS, (event, url) => {
    return resolveScriptletsForEvent(event.sender, url);
  });

  registerOn(IPC_CHANNELS.WEBVIEW_FORM_DIRTY, (event, dirty: unknown) => {
    if (
      !event.sender ||
      event.sender.isDestroyed() ||
      event.senderFrame !== event.sender.mainFrame ||
      ctx.isAnyUiWebContents(event.sender.id)
    ) {
      return;
    }
    ctx.resolveInstanceByWebviewWc(event.sender.id)?.tabManager.markFormDirtyByWcId(
      event.sender.id,
      Boolean(dirty)
    );
  });

  registerOn(IPC_CHANNELS.WEBVIEW_PASSWORD_SUBMITTED, async (event, payload: unknown) => {
    if (
      !event.sender ||
      event.sender.isDestroyed() ||
      event.senderFrame !== event.sender.mainFrame ||
      ctx.isAnyUiWebContents(event.sender.id) ||
      !payload ||
      typeof payload !== 'object'
    ) {
      return;
    }
    const inst = ctx.resolveInstanceByWebviewWc(event.sender.id);
    if (!inst || inst.isIncognito || !ctx.stateStore.getSettings().passwordSavePromptEnabled) return;
    const activeTabId = inst.tabManager.getActiveTabId();
    const activeWc = activeTabId ? inst.tabManager.getTabWebContents(activeTabId) : null;
    if (!activeWc || activeWc.id !== event.sender.id) return;
    const { username, password } = payload as { username?: unknown; password?: unknown };
    if (typeof username !== 'string' || typeof password !== 'string') return;
    const senderUrl = event.sender.getURL();
    if (
      (await ctx.passwordVault.stageSavePrompt(inst.id, senderUrl, username, password)) &&
      !inst.windowManager.win.isDestroyed() &&
      inst.overlayMode === 'none'
    ) {
      ctx.setOverlayMode(inst, 'password-prompt');
    }
  });

  registerOn(IPC_CHANNELS.WEBVIEW_PASSWORD_FIELD_FOCUS, (event, rect: unknown) => {
    if (
      !event.sender ||
      event.sender.isDestroyed() ||
      event.senderFrame !== event.sender.mainFrame ||
      ctx.isAnyUiWebContents(event.sender.id) ||
      !rect ||
      typeof rect !== 'object'
    ) {
      return;
    }
    const inst = ctx.resolveInstanceByWebviewWc(event.sender.id);
    if (!inst || inst.isIncognito) return;
    if (inst.overlayMode !== 'none' && inst.overlayMode !== 'autofill-picker') return;
    const activeTabId = inst.tabManager.getActiveTabId();
    const activeWc = activeTabId ? inst.tabManager.getTabWebContents(activeTabId) : null;
    if (!activeWc || activeWc.id !== event.sender.id) return;
    const view = inst.tabManager.getTabViewByWcId(event.sender.id);
    if (!view) return;
    const senderUrl = event.sender.getURL();
    const origin = normalizeStrictOrigin(senderUrl);
    if (!origin) return;
    const candidates = ctx.passwordVault.getCandidatesForOrigin(senderUrl);
    if (candidates.length === 0) return;
    const viewBounds = view.getBounds();
    const rawRect = rect as { x?: unknown; y?: unknown; width?: unknown; height?: unknown };
    const rx = typeof rawRect.x === 'number' && Number.isFinite(rawRect.x) ? rawRect.x : 0;
    const ry = typeof rawRect.y === 'number' && Number.isFinite(rawRect.y) ? rawRect.y : 0;
    const rw =
      typeof rawRect.width === 'number' && Number.isFinite(rawRect.width) ? rawRect.width : 220;
    const rh =
      typeof rawRect.height === 'number' && Number.isFinite(rawRect.height) ? rawRect.height : 32;
    inst.pendingAutofill = {
      targetWcId: event.sender.id,
      origin,
      anchorRect: {
        x: Math.max(8, Math.round(viewBounds.x + rx)),
        y: Math.max(44, Math.round(viewBounds.y + ry + 4)),
        width: Math.max(180, Math.min(340, Math.round(rw))),
        height: Math.round(rh)
      },
      candidates
    };
    ctx.setOverlayMode(inst, 'autofill-picker');
  });

  registerOn(IPC_CHANNELS.WEBVIEW_SCROLL_STATE, (event, collapsed: unknown) => {
    if (
      !event.sender ||
      event.sender.isDestroyed() ||
      event.senderFrame !== event.sender.mainFrame ||
      ctx.isAnyUiWebContents(event.sender.id)
    ) {
      return;
    }
    const inst = ctx.resolveInstanceByWebviewWc(event.sender.id);
    if (!inst) return;
    const activeTabId = inst.tabManager.getActiveTabId();
    const activeWc = activeTabId ? inst.tabManager.getTabWebContents(activeTabId) : null;
    if (!activeWc || activeWc.id !== event.sender.id) return;
    inst.tabManager.setScrollCollapsedForWcId(event.sender.id, Boolean(collapsed));
  });

  registerOn(IPC_CHANNELS.WEBVIEW_MEDIA_PLAYING, (event, playing: unknown) => {
    if (
      !event.sender ||
      event.sender.isDestroyed() ||
      event.senderFrame !== event.sender.mainFrame ||
      ctx.isAnyUiWebContents(event.sender.id)
    ) {
      return;
    }
    ctx.resolveInstanceByWebviewWc(event.sender.id)?.tabManager.setTabDomMediaPlaying(
      event.sender.id,
      Boolean(playing)
    );
  });

  return () => {
    for (const channel of registeredHandleChannels) {
      ipcMain.removeHandler(channel);
    }
    for (const [channel, listener] of registeredListeners) {
      ipcMain.removeListener(channel, listener);
    }
    if (appearanceSyncTimer) {
      clearTimeout(appearanceSyncTimer);
      appearanceSyncTimer = null;
    }
  };
}
