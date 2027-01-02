import type {
  BookmarkDraft,
  BrowserSettings,
  BrowserSnapshot,
  CookieSiteInfo,
  HistoryRange,
  OverlayMode,
  UpdateStatus
} from '../types/settings';
import type { EssentialItem } from '../types/tab';
import type { SidebarMode, ThemeConfig } from '../types/theme';

export const IPC_CHANNELS = {
  SNAPSHOT_GET: 'aphrodite:snapshot:get',
  SNAPSHOT_UPDATE: 'aphrodite:snapshot:update',

  TAB_CREATE: 'aphrodite:tab:create',
  TAB_SWITCH: 'aphrodite:tab:switch',
  TAB_CLOSE: 'aphrodite:tab:close',
  TAB_SLEEP: 'aphrodite:tab:sleep',
  TAB_TOGGLE_MUTE: 'aphrodite:tab:toggle-mute',
  TAB_TOGGLE_ESSENTIAL: 'aphrodite:tab:toggle-essential',
  TAB_CONTEXT_MENU: 'aphrodite:tab:context-menu',
  TAB_REOPEN_CLOSED: 'aphrodite:tab:reopen-closed',
  TAB_DUPLICATE: 'aphrodite:tab:duplicate',
  TAB_MOVE: 'aphrodite:tab:move',
  TAB_GET_PREVIEW: 'tab:get-preview',
  ESSENTIAL_OPEN: 'aphrodite:essential:open',
  ESSENTIAL_CONTEXT_MENU: 'aphrodite:essential:context-menu',

  NAV_BACK: 'aphrodite:nav:back',
  NAV_FORWARD: 'aphrodite:nav:forward',
  NAV_RELOAD: 'aphrodite:nav:reload',
  NAV_GO: 'aphrodite:nav:go',
  NAV_CREATE_OR_GO: 'aphrodite:nav:create-or-go',
  NAV_ZOOM: 'aphrodite:nav:zoom',

  SIDEBAR_CYCLE: 'aphrodite:sidebar:cycle',
  SIDEBAR_SET: 'aphrodite:sidebar:set',
  SIDEBAR_WIDTH_PREVIEW: 'aphrodite:sidebar:width-preview',
  DOCK_SET_HOVER: 'dock:set-hover',
  DOCK_SET_REVEALED: 'aphrodite:dock:set-revealed',
  OVERLAY_OPEN: 'aphrodite:overlay:open',
  OVERLAY_CLOSE: 'aphrodite:overlay:close',
  OVERLAY_FOCUS_STANDBY: 'overlay:focus-standby',

  SETTINGS_UPDATE: 'aphrodite:settings:update',
  SHORTCUT_CAPTURE: 'aphrodite:settings:shortcut-capture',
  SETTINGS_OPEN_TAB: 'aphrodite:settings:open-tab',
  THEME_UPDATE: 'aphrodite:theme:update',
  SITE_TRANSPARENCY_TOGGLE: 'aphrodite:site-transparency:toggle',
  FAVICON_DATA_URL: 'aphrodite:favicon:data-url',
  SEARCH_SUGGEST: 'aphrodite:search:suggest',

  ADBLOCK_TOGGLE_SITE: 'aphrodite:adblock:toggle-site',
  ADBLOCK_REMOVE_WHITELIST: 'aphrodite:adblock:remove-whitelist',
  ADBLOCK_UPDATE_FILTERS: 'aphrodite:adblock:update-filters',
  ADBLOCK_SYNC_SCRIPTLETS: 'aphrodite:adblock:sync-scriptlets',
  ADBLOCK_ASYNC_SCRIPTLETS: 'aphrodite:adblock:async-scriptlets',

  DEVICE_PICK_RESOLVE: 'aphrodite:device:resolve',
  DEVICE_PERMISSION_REVOKE: 'aphrodite:device:revoke',

  EXTENSION_ACTIVATE: 'aphrodite:extension:activate',
  EXTENSION_UNINSTALL: 'aphrodite:extension:uninstall',

  BOOKMARK_TOGGLE_ACTIVE: 'aphrodite:bookmark:toggle-active',
  BOOKMARK_ADD: 'aphrodite:bookmark:add',
  BOOKMARK_UPDATE: 'aphrodite:bookmark:update',
  BOOKMARK_MOVE: 'aphrodite:bookmark:move',
  BOOKMARK_REMOVE: 'aphrodite:bookmark:remove',
  BOOKMARK_FOLDER_CREATE: 'aphrodite:bookmark:folder-create',
  BOOKMARK_FOLDER_RENAME: 'aphrodite:bookmark:folder-rename',
  BOOKMARK_FOLDER_REMOVE: 'aphrodite:bookmark:folder-remove',
  BOOKMARK_EXPORT_HTML: 'aphrodite:bookmark:export-html',
  BOOKMARK_IMPORT_HTML: 'aphrodite:bookmark:import-html',

  HISTORY_CLEAR: 'aphrodite:history:clear',
  HISTORY_REMOVE: 'aphrodite:history:remove',
  HISTORY_REMOVE_HOST: 'aphrodite:history:remove-host',

  COOKIE_LIST: 'aphrodite:privacy:cookie-list',
  COOKIE_CLEAR_ALL: 'aphrodite:privacy:cookie-clear-all',
  SITE_DATA_CLEAR: 'aphrodite:privacy:site-data-clear',
  CACHE_CLEAR: 'aphrodite:privacy:cache-clear',

  DOWNLOAD_CANCEL: 'aphrodite:download:cancel',
  DOWNLOAD_SHOW_FOLDER: 'aphrodite:download:show-folder',
  DOWNLOAD_CLEAR_DONE: 'aphrodite:download:clear-done',

  PASSWORD_PROMPT_RESOLVE: 'aphrodite:password:prompt-resolve',
  PASSWORD_AUTOFILL_SELECT: 'aphrodite:password:autofill-select',
  PASSWORD_DELETE: 'aphrodite:password:delete',
  PASSWORD_REVEAL: 'aphrodite:password:reveal',

  BACKUP_EXPORT: 'aphrodite:backup:export',
  BACKUP_IMPORT: 'aphrodite:backup:import',

  WEBVIEW_FORM_DIRTY: 'aphrodite:webview:form-dirty',
  WEBVIEW_PASSWORD_SUBMITTED: 'aphrodite:webview:password-submitted',
  WEBVIEW_PASSWORD_FIELD_FOCUS: 'aphrodite:webview:password-field-focus',
  WEBVIEW_FILL_CREDENTIAL: 'aphrodite:webview:fill-credential',
  WEBVIEW_SCROLL_STATE: 'aphrodite:webview:scroll-state',
  WEBVIEW_MEDIA_PLAYING: 'aphrodite:webview:media-playing',

  WINDOW_NEW: 'aphrodite:window:new',
  WINDOW_NEW_INCOGNITO: 'aphrodite:window:new-incognito',
  WINDOW_MINIMIZE: 'aphrodite:window:minimize',
  WINDOW_TOGGLE_MAXIMIZE: 'aphrodite:window:toggle-maximize',
  WINDOW_TOGGLE_FULLSCREEN: 'aphrodite:window:toggle-fullscreen',
  WINDOW_START_DRAG: 'aphrodite:window:start-drag',
  WINDOW_CLOSE: 'aphrodite:window:close',
  APP_RELAUNCH: 'aphrodite:app:relaunch',
  APP_QUIT: 'aphrodite:app:quit',

  UPDATE_CHECK: 'aphrodite:update:check',
  UPDATE_DOWNLOAD: 'aphrodite:update:download',
  UPDATE_INSTALL: 'aphrodite:update:install'
} as const;

export interface AphroditeAPI {
  getSnapshot: () => Promise<BrowserSnapshot>;
  onSnapshot: (callback: (snapshot: BrowserSnapshot) => void) => () => void;

  createTab: (url?: string) => Promise<string>;
  switchTab: (tabId: string) => Promise<void>;
  closeTab: (tabId: string) => Promise<void>;
  reopenClosedTab: () => Promise<void>;
  duplicateTab: (tabId: string) => Promise<void>;
  moveTab: (tabId: string, index: number) => Promise<void>;
  getTabPreview: (tabId: string) => Promise<string | null>;
  sleepTab: (tabId: string) => Promise<void>;
  toggleMuteTab: (tabId: string) => Promise<void>;
  togglePinEssential: (tabId: string) => Promise<void>;
  showTabContextMenu: (tabId: string) => Promise<void>;
  openEssential: (item: EssentialItem) => Promise<void>;
  showEssentialContextMenu: (essentialId: string) => Promise<void>;

  goBack: () => Promise<void>;
  goForward: () => Promise<void>;
  reload: () => Promise<void>;
  navigate: (input: string, openInNewTab?: boolean) => Promise<void>;
  setZoom: (action: 'in' | 'out' | 'reset') => Promise<void>;

  cycleSidebarMode: () => Promise<void>;
  setSidebarMode: (mode: SidebarMode) => Promise<void>;
  previewSidebarWidth: (width: number) => Promise<void>;
  setDockHover: (open: boolean) => Promise<void>;
  setDockRevealed: (revealed: boolean) => Promise<void>;
  openOverlay: (mode: Exclude<OverlayMode, 'none'>, seed?: string) => Promise<void>;
  closeOverlay: () => Promise<void>;
  focusZeroTabSearch: () => Promise<void>;

  updateSettings: (partial: Partial<BrowserSettings>) => Promise<void>;
  setShortcutCapture: (enabled: boolean) => Promise<void>;
  openSettingsTab: () => Promise<void>;
  updateTheme: (partial: Partial<ThemeConfig>) => Promise<void>;
  toggleSiteTransparency: () => Promise<void>;
  fetchFaviconDataUrl: (faviconUrl: string) => Promise<string | null>;
  fetchSearchSuggestions: (query: string) => Promise<string[]>;

  toggleSiteAdblock: () => Promise<void>;
  removeAdblockWhitelist: (hostname: string) => Promise<void>;
  updateAdblockFilters: () => Promise<boolean>;

  resolveDevicePicker: (requestId: string, deviceId: string | null) => Promise<boolean>;
  revokeDevicePermission: (permissionId: string) => Promise<void>;

  activateExtension: (
    extensionId: string,
    anchorRect: { x: number; y: number; width: number; height: number },
    eventType: 'click' | 'contextmenu'
  ) => Promise<void>;
  uninstallExtension: (extensionId: string) => Promise<void>;

  toggleActiveBookmark: () => Promise<void>;
  addBookmark: (draft: BookmarkDraft) => Promise<boolean>;
  updateBookmark: (bookmarkId: string, draft: BookmarkDraft) => Promise<boolean>;
  moveBookmark: (bookmarkId: string, index: number) => Promise<void>;
  removeBookmark: (bookmarkId: string) => Promise<void>;
  createBookmarkFolder: (name: string) => Promise<string | null>;
  renameBookmarkFolder: (folderId: string, name: string) => Promise<boolean>;
  removeBookmarkFolder: (folderId: string) => Promise<void>;
  exportBookmarksHtml: () => Promise<boolean>;
  importBookmarksHtml: () => Promise<number>;

  clearHistory: (range?: HistoryRange) => Promise<void>;
  removeHistoryItem: (historyId: string) => Promise<void>;
  removeHistoryByHost: (hostname: string) => Promise<void>;
  listCookieSites: () => Promise<CookieSiteInfo[]>;
  clearAllCookies: () => Promise<void>;
  clearSiteData: (domain: string) => Promise<boolean>;
  clearCache: () => Promise<void>;

  cancelDownload: (downloadId: string) => Promise<void>;
  showDownloadInFolder: (downloadId: string) => Promise<void>;
  clearCompletedDownloads: () => Promise<void>;

  resolvePasswordPrompt: (save: boolean) => Promise<void>;
  selectAutofillCredential: (credentialId: string | null) => Promise<void>;
  deleteSavedCredential: (credentialId: string) => Promise<void>;
  revealSavedCredential: (credentialId: string) => Promise<string | null>;

  exportSettingsBackup: () => Promise<boolean>;
  importSettingsBackup: () => Promise<boolean>;

  openNewWindow: () => Promise<void>;
  openIncognitoWindow: () => Promise<void>;
  minimizeWindow: () => Promise<void>;
  toggleMaximizeWindow: () => Promise<void>;
  toggleFullscreenWindow: () => Promise<void>;
  startWindowDrag: () => Promise<void>;
  closeWindow: () => Promise<void>;
  relaunchApp: () => Promise<void>;
  quitApp: () => Promise<void>;

  checkForUpdates: () => Promise<UpdateStatus>;
  downloadUpdate: () => Promise<UpdateStatus>;
  installUpdate: () => Promise<boolean>;
}
