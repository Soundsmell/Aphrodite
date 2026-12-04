import type { EssentialItem, TabState } from './tab';
import { DEFAULT_THEME, type SidebarMode, type ThemeConfig } from './theme';

export type SearchEngine = 'google' | 'naver' | 'duckduckgo' | 'custom';
export type SearchMode = 'search' | 'google-ai' | 'gemini';
export type GeminiIntegrationMode = 'web' | 'api';
export type AnimationPreset = 'gentle' | 'balanced' | 'snappy';

export const SHORTCUT_ACTIONS = [
  'newTab',
  'addressBar',
  'toggleSidebar',
  'reopenClosedTab',
  'closeTab',
  'nextTab',
  'previousTab',
  'bookmark',
  'googleAi',
  'gemini'
] as const;
export type ShortcutAction = (typeof SHORTCUT_ACTIONS)[number];
export type ShortcutBindings = Record<ShortcutAction, string>;
export const DEFAULT_SHORTCUT_BINDINGS: ShortcutBindings = {
  newTab: 'Ctrl+T',
  addressBar: 'Ctrl+L',
  toggleSidebar: 'Ctrl+B',
  reopenClosedTab: 'Ctrl+Shift+T',
  closeTab: 'Ctrl+W',
  nextTab: 'Ctrl+Tab',
  previousTab: 'Ctrl+Shift+Tab',
  bookmark: 'Ctrl+D',
  googleAi: 'Ctrl+Enter',
  gemini: 'Shift+Enter'
};

export type OverlayMode =
  | 'none'
  | 'command-new'
  | 'command-edit'
  | 'hover-sidebar'
  | 'quick-settings'
  | 'theme-studio'
  | 'device-picker'
  | 'downloads'
  | 'password-prompt'
  | 'autofill-picker';

export type DeviceKind = 'hid' | 'usb' | 'serial';

export interface DeviceCandidate {
  id: string;
  name: string;
  vendorId?: number;
  productId?: number;
  serialNumber?: string;
}

export interface PendingDeviceSelection {
  requestId: string;
  deviceType: DeviceKind;
  origin: string;
  devices: DeviceCandidate[];
}

export interface DevicePermissionRecord {
  id: string;
  origin: string;
  deviceType: DeviceKind;
  deviceName: string;
  vendorId?: number;
  productId?: number;
  serialNumber?: string;
  deviceInstanceId?: string;
  grantedAt: number;
}

export interface InstalledExtensionInfo {
  id: string;
  name: string;
  version: string;
  iconDataUrl: string;
  hasPopup: boolean;
  optionsUrl: string | null;
}

export interface SystemRuntimeInfo {
  appVersion: string;
  electronVersion: string;
  chromeVersion: string;
  widevineReady: boolean;
  hardwareAccelerationActive: boolean;
  hardwareAccelerationPendingRestart: boolean;
}

export interface BookmarkFolder {
  id: string;
  name: string;
  createdAt: number;
}

export interface BookmarkItem {
  id: string;
  url: string;
  title: string;
  favicon: string;
  folderId: string | null;
  createdAt: number;
}

export interface BookmarkDraft {
  title: string;
  url: string;
  folderId: string | null;
}

export interface HistoryEntry {
  id: string;
  url: string;
  title: string;
  favicon: string;
  visitedAt: number;
  visitCount: number;
}

export type HistoryRange = 'hour' | 'day' | 'week' | 'month' | 'all';

export interface CookieSiteInfo {
  domain: string;
  cookieCount: number;
  sessionCookieCount: number;
  persistentCookieCount: number;
}

export type AddressBarFormat = 'domain' | 'host' | 'origin' | 'path' | 'full';
export type SitePermissionKind =
  | 'camera'
  | 'microphone'
  | 'geolocation'
  | 'notifications'
  | 'midi'
  | 'clipboard';
export type SitePermissionSetting = 'ask' | 'allow' | 'block';

export interface SitePermissionRule {
  origin: string;
  permission: SitePermissionKind;
  setting: Exclude<SitePermissionSetting, 'ask'>;
  updatedAt: number;
}

export interface DownloadItemState {
  id: string;
  fileName: string;
  url: string;
  savePath: string;
  receivedBytes: number;
  totalBytes: number;
  state: 'progressing' | 'completed' | 'cancelled' | 'interrupted';
  startedAt: number;
}

export interface PasswordCredentialMeta {
  id: string;
  origin: string;
  username: string;
  updatedAt: number;
}

export interface PendingPasswordPrompt {
  origin: string;
  username: string;
}

export interface PendingAutofillPopup {
  origin: string;
  anchorRect: { x: number; y: number; width: number; height: number };
  candidates: PasswordCredentialMeta[];
}

export interface BrowserSettings {
  essentialsEnabled: boolean;
  sidebarMode: SidebarMode;
  searchEngine: SearchEngine;
  customSearchEngineUrl: string;
  defaultSearchMode: SearchMode;
  searchTooltipsEnabled: boolean;
  geminiIntegrationMode: GeminiIntegrationMode;
  interfaceAnimationsEnabled: boolean;
  animationPreset: AnimationPreset;
  shortcutBindings: ShortcutBindings;
  showEmptyClock: boolean;
  showNewTabSearch: boolean;
  showNewTabShortcuts: boolean;
  restoreSessionOnStartup: boolean;
  alwaysShowTabCloseButtons: boolean;
  hardwareAcceleration: boolean;
  adblockEnabled: boolean;
  youtubeScriptletEnabled: boolean;
  adblockWhitelist: string[];
  tabSleepEnabled: boolean;
  tabSleepMinutes: number;
  rememberSiteZoom: boolean;
  passwordSavePromptEnabled: boolean;
  onboardingCompleted: boolean;
  addressBarWidth: number;
  addressBarFormat: AddressBarFormat;
  permissionDefaults: Record<SitePermissionKind, SitePermissionSetting>;
  sitePermissionExceptions: SitePermissionRule[];
  theme: ThemeConfig;
}

/**
 * Incremental snapshots are targeted: the shell does not need history,
 * bookmarks, downloads or credentials on every tab title/favicon update.
 * `full` is only used for the settings page and explicit snapshot reads.
 */
export type SnapshotAudience = 'full' | 'shell' | 'overlay' | 'settings';

export interface BrowserSnapshot {
  tabs: TabState[];
  activeTabId: string | null;
  essentials: EssentialItem[];
  settings: BrowserSettings;
  overlayMode: OverlayMode;
  isMaximized: boolean;
  isIncognito: boolean;
  effectiveDark: boolean;
  isGpuPaused: boolean;
  isHtmlFullscreen: boolean;
  isFullscreen: boolean;
  adblockBlockedCount: number;
  adblockEngineReady: boolean;
  extensions: InstalledExtensionInfo[];
  devicePermissions: DevicePermissionRecord[];
  pendingDevicePicker: PendingDeviceSelection | null;
  bookmarks: BookmarkItem[];
  bookmarkFolders: BookmarkFolder[];
  history: HistoryEntry[];
  downloads: DownloadItemState[];
  savedCredentials: PasswordCredentialMeta[];
  geminiApiKeyConfigured: boolean;
  pendingPasswordPrompt: PendingPasswordPrompt | null;
  pendingAutofill: PendingAutofillPopup | null;
  systemInfo: SystemRuntimeInfo;
}

export const DEFAULT_ESSENTIALS: EssentialItem[] = [
  {
    id: 'ess-youtube',
    url: 'https://www.youtube.com',
    title: 'YouTube',
    favicon: 'https://icons.duckduckgo.com/ip3/youtube.com.ico'
  },
  {
    id: 'ess-laftel',
    url: 'https://laftel.net',
    title: '라프텔',
    favicon: 'https://icons.duckduckgo.com/ip3/laftel.net.ico'
  },
  {
    id: 'ess-github',
    url: 'https://github.com',
    title: 'GitHub',
    favicon: 'https://github.githubassets.com/favicons/favicon-dark.svg'
  }
];

export const DEFAULT_SETTINGS: BrowserSettings = {
  essentialsEnabled: true,
  sidebarMode: 'expanded',
  searchEngine: 'google',
  customSearchEngineUrl: 'https://www.bing.com/search?q=%s',
  defaultSearchMode: 'search',
  searchTooltipsEnabled: true,
  geminiIntegrationMode: 'web',
  interfaceAnimationsEnabled: true,
  animationPreset: 'gentle',
  shortcutBindings: { ...DEFAULT_SHORTCUT_BINDINGS },
  showEmptyClock: true,
  showNewTabSearch: true,
  showNewTabShortcuts: true,
  restoreSessionOnStartup: true,
  alwaysShowTabCloseButtons: false,
  hardwareAcceleration: true,
  adblockEnabled: true,
  youtubeScriptletEnabled: true,
  adblockWhitelist: [],
  tabSleepEnabled: true,
  tabSleepMinutes: 10,
  rememberSiteZoom: true,
  passwordSavePromptEnabled: true,
  onboardingCompleted: false,
  addressBarWidth: 380,
  addressBarFormat: 'domain',
  permissionDefaults: {
    camera: 'ask',
    microphone: 'ask',
    geolocation: 'ask',
    notifications: 'ask',
    midi: 'ask',
    clipboard: 'ask'
  },
  sitePermissionExceptions: [],
  theme: {
    ...DEFAULT_THEME,
    background: {
      ...DEFAULT_THEME.background,
      mesh: { ...DEFAULT_THEME.background.mesh }
    }
  }
};
