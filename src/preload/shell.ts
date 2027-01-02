import { contextBridge, ipcRenderer } from 'electron';
import { IPC_CHANNELS, type AphroditeAPI } from '@shared/ipc/channels';
import type { BrowserSnapshot } from '@shared/types/settings';

function isPlainObject(value: object): value is Record<string, unknown> {
  const proto = Object.getPrototypeOf(value);
  return proto === null || proto === Object.prototype;
}

/**
 * Unwrap Svelte 5 `$state` reactive Proxies into plain cloneable objects
 * so Chromium Structured Clone never throws `DataCloneError` over IPC.
 */
function toPlain<T>(value: T, seen = new WeakSet<object>()): T {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (seen.has(value)) {
    return undefined as unknown as T;
  }
  if (Array.isArray(value)) {
    seen.add(value);
    return value.map((entry) => toPlain(entry, seen)) as unknown as T;
  }
  if (!isPlainObject(value)) {
    return value;
  }
  seen.add(value);
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(value)) {
    out[key] = toPlain(value[key], seen);
  }
  return out as T;
}

const api: AphroditeAPI = {
  getSnapshot: () => ipcRenderer.invoke(IPC_CHANNELS.SNAPSHOT_GET),
  onSnapshot: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, snapshot: BrowserSnapshot) => {
      callback(snapshot);
    };
    ipcRenderer.on(IPC_CHANNELS.SNAPSHOT_UPDATE, listener);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.SNAPSHOT_UPDATE, listener);
  },

  createTab: (url) => ipcRenderer.invoke(IPC_CHANNELS.TAB_CREATE, url),
  switchTab: (tabId) => ipcRenderer.invoke(IPC_CHANNELS.TAB_SWITCH, tabId),
  closeTab: (tabId) => ipcRenderer.invoke(IPC_CHANNELS.TAB_CLOSE, tabId),
  reopenClosedTab: () => ipcRenderer.invoke(IPC_CHANNELS.TAB_REOPEN_CLOSED),
  duplicateTab: (tabId) => ipcRenderer.invoke(IPC_CHANNELS.TAB_DUPLICATE, tabId),
  moveTab: (tabId, index) => ipcRenderer.invoke(IPC_CHANNELS.TAB_MOVE, tabId, index),
  getTabPreview: (tabId) => ipcRenderer.invoke(IPC_CHANNELS.TAB_GET_PREVIEW, tabId),
  sleepTab: (tabId) => ipcRenderer.invoke(IPC_CHANNELS.TAB_SLEEP, tabId),
  toggleMuteTab: (tabId) => ipcRenderer.invoke(IPC_CHANNELS.TAB_TOGGLE_MUTE, tabId),
  togglePinEssential: (tabId) => ipcRenderer.invoke(IPC_CHANNELS.TAB_TOGGLE_ESSENTIAL, tabId),
  showTabContextMenu: (tabId) => ipcRenderer.invoke(IPC_CHANNELS.TAB_CONTEXT_MENU, tabId),
  openEssential: (item) => ipcRenderer.invoke(IPC_CHANNELS.ESSENTIAL_OPEN, toPlain(item)),
  showEssentialContextMenu: (essentialId) =>
    ipcRenderer.invoke(IPC_CHANNELS.ESSENTIAL_CONTEXT_MENU, essentialId),

  goBack: () => ipcRenderer.invoke(IPC_CHANNELS.NAV_BACK),
  goForward: () => ipcRenderer.invoke(IPC_CHANNELS.NAV_FORWARD),
  reload: () => ipcRenderer.invoke(IPC_CHANNELS.NAV_RELOAD),
  navigate: (input, openInNewTab) =>
    ipcRenderer.invoke(openInNewTab ? IPC_CHANNELS.NAV_CREATE_OR_GO : IPC_CHANNELS.NAV_GO, input),
  setZoom: (action) => ipcRenderer.invoke(IPC_CHANNELS.NAV_ZOOM, action),

  cycleSidebarMode: () => ipcRenderer.invoke(IPC_CHANNELS.SIDEBAR_CYCLE),
  setSidebarMode: (mode) => ipcRenderer.invoke(IPC_CHANNELS.SIDEBAR_SET, mode),
  previewSidebarWidth: (width) =>
    ipcRenderer.invoke(IPC_CHANNELS.SIDEBAR_WIDTH_PREVIEW, width),
  setDockHover: (open) => ipcRenderer.invoke(IPC_CHANNELS.DOCK_SET_HOVER, open),
  setDockRevealed: (revealed) => ipcRenderer.invoke(IPC_CHANNELS.DOCK_SET_REVEALED, revealed),
  openOverlay: (mode, seed) => ipcRenderer.invoke(IPC_CHANNELS.OVERLAY_OPEN, mode, seed),
  closeOverlay: () => ipcRenderer.invoke(IPC_CHANNELS.OVERLAY_CLOSE),
  focusZeroTabSearch: () => ipcRenderer.invoke(IPC_CHANNELS.OVERLAY_FOCUS_STANDBY),

  updateSettings: (partial) => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_UPDATE, toPlain(partial)),
  setShortcutCapture: (enabled) =>
    ipcRenderer.invoke(IPC_CHANNELS.SHORTCUT_CAPTURE, enabled),
  openSettingsTab: () => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_OPEN_TAB),
  updateTheme: (partial) => ipcRenderer.invoke(IPC_CHANNELS.THEME_UPDATE, toPlain(partial)),
  toggleSiteTransparency: () => ipcRenderer.invoke(IPC_CHANNELS.SITE_TRANSPARENCY_TOGGLE),
  fetchFaviconDataUrl: (faviconUrl) => ipcRenderer.invoke(IPC_CHANNELS.FAVICON_DATA_URL, faviconUrl),
  fetchSearchSuggestions: (query) => ipcRenderer.invoke(IPC_CHANNELS.SEARCH_SUGGEST, query),

  toggleSiteAdblock: () => ipcRenderer.invoke(IPC_CHANNELS.ADBLOCK_TOGGLE_SITE),
  removeAdblockWhitelist: (hostname) =>
    ipcRenderer.invoke(IPC_CHANNELS.ADBLOCK_REMOVE_WHITELIST, hostname),
  updateAdblockFilters: () => ipcRenderer.invoke(IPC_CHANNELS.ADBLOCK_UPDATE_FILTERS),

  resolveDevicePicker: (requestId, deviceId) =>
    ipcRenderer.invoke(IPC_CHANNELS.DEVICE_PICK_RESOLVE, requestId, deviceId),
  revokeDevicePermission: (permissionId) =>
    ipcRenderer.invoke(IPC_CHANNELS.DEVICE_PERMISSION_REVOKE, permissionId),

  activateExtension: (extensionId, anchorRect, eventType) =>
    ipcRenderer.invoke(IPC_CHANNELS.EXTENSION_ACTIVATE, extensionId, toPlain(anchorRect), eventType),
  uninstallExtension: (extensionId) => ipcRenderer.invoke(IPC_CHANNELS.EXTENSION_UNINSTALL, extensionId),

  toggleActiveBookmark: () => ipcRenderer.invoke(IPC_CHANNELS.BOOKMARK_TOGGLE_ACTIVE),
  addBookmark: (draft) => ipcRenderer.invoke(IPC_CHANNELS.BOOKMARK_ADD, toPlain(draft)),
  updateBookmark: (bookmarkId, draft) =>
    ipcRenderer.invoke(IPC_CHANNELS.BOOKMARK_UPDATE, bookmarkId, toPlain(draft)),
  moveBookmark: (bookmarkId, index) =>
    ipcRenderer.invoke(IPC_CHANNELS.BOOKMARK_MOVE, bookmarkId, index),
  removeBookmark: (bookmarkId) => ipcRenderer.invoke(IPC_CHANNELS.BOOKMARK_REMOVE, bookmarkId),
  createBookmarkFolder: (name) => ipcRenderer.invoke(IPC_CHANNELS.BOOKMARK_FOLDER_CREATE, name),
  renameBookmarkFolder: (folderId, name) =>
    ipcRenderer.invoke(IPC_CHANNELS.BOOKMARK_FOLDER_RENAME, folderId, name),
  removeBookmarkFolder: (folderId) =>
    ipcRenderer.invoke(IPC_CHANNELS.BOOKMARK_FOLDER_REMOVE, folderId),
  exportBookmarksHtml: () => ipcRenderer.invoke(IPC_CHANNELS.BOOKMARK_EXPORT_HTML),
  importBookmarksHtml: () => ipcRenderer.invoke(IPC_CHANNELS.BOOKMARK_IMPORT_HTML),

  clearHistory: (range) => ipcRenderer.invoke(IPC_CHANNELS.HISTORY_CLEAR, range),
  removeHistoryItem: (historyId) => ipcRenderer.invoke(IPC_CHANNELS.HISTORY_REMOVE, historyId),
  removeHistoryByHost: (hostname) =>
    ipcRenderer.invoke(IPC_CHANNELS.HISTORY_REMOVE_HOST, hostname),
  listCookieSites: () => ipcRenderer.invoke(IPC_CHANNELS.COOKIE_LIST),
  clearAllCookies: () => ipcRenderer.invoke(IPC_CHANNELS.COOKIE_CLEAR_ALL),
  clearSiteData: (domain) => ipcRenderer.invoke(IPC_CHANNELS.SITE_DATA_CLEAR, domain),
  clearCache: () => ipcRenderer.invoke(IPC_CHANNELS.CACHE_CLEAR),

  cancelDownload: (downloadId) => ipcRenderer.invoke(IPC_CHANNELS.DOWNLOAD_CANCEL, downloadId),
  showDownloadInFolder: (downloadId) =>
    ipcRenderer.invoke(IPC_CHANNELS.DOWNLOAD_SHOW_FOLDER, downloadId),
  clearCompletedDownloads: () => ipcRenderer.invoke(IPC_CHANNELS.DOWNLOAD_CLEAR_DONE),

  resolvePasswordPrompt: (save) => ipcRenderer.invoke(IPC_CHANNELS.PASSWORD_PROMPT_RESOLVE, save),
  selectAutofillCredential: (credentialId) =>
    ipcRenderer.invoke(IPC_CHANNELS.PASSWORD_AUTOFILL_SELECT, credentialId),
  deleteSavedCredential: (credentialId) =>
    ipcRenderer.invoke(IPC_CHANNELS.PASSWORD_DELETE, credentialId),
  revealSavedCredential: (credentialId) =>
    ipcRenderer.invoke(IPC_CHANNELS.PASSWORD_REVEAL, credentialId),

  exportSettingsBackup: () => ipcRenderer.invoke(IPC_CHANNELS.BACKUP_EXPORT),
  importSettingsBackup: () => ipcRenderer.invoke(IPC_CHANNELS.BACKUP_IMPORT),

  openNewWindow: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_NEW),
  openIncognitoWindow: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_NEW_INCOGNITO),
  minimizeWindow: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_MINIMIZE),
  toggleMaximizeWindow: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_TOGGLE_MAXIMIZE),
  toggleFullscreenWindow: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_TOGGLE_FULLSCREEN),
  startWindowDrag: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_START_DRAG),
  closeWindow: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_CLOSE),
  relaunchApp: () => ipcRenderer.invoke(IPC_CHANNELS.APP_RELAUNCH),
  quitApp: () => ipcRenderer.invoke(IPC_CHANNELS.APP_QUIT),

  checkForUpdates: () => ipcRenderer.invoke(IPC_CHANNELS.UPDATE_CHECK),
  downloadUpdate: () => ipcRenderer.invoke(IPC_CHANNELS.UPDATE_DOWNLOAD),
  installUpdate: () => ipcRenderer.invoke(IPC_CHANNELS.UPDATE_INSTALL)
};

contextBridge.exposeInMainWorld('aphrodite', api);
