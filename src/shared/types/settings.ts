import type { EssentialItem, TabState } from './tab';
import { DEFAULT_THEME, type SidebarMode, type ThemeConfig } from './theme';

export type SearchEngine = 'google' | 'naver' | 'duckduckgo' | 'custom';
export type ClockFormat = '24h' | '12h';
export type AnimationPreset = 'gentle' | 'balanced' | 'snappy';
export type AppLanguage = 'system' | 'ko' | 'en';
export type ResolvedLanguage = 'ko' | 'en';

export type UpdatePhase =
  | 'idle'
  | 'checking'
  | 'available'
  | 'up-to-date'
  | 'downloading'
  | 'downloaded'
  | 'error';

export interface UpdateStatus {
  phase: UpdatePhase;
  currentVersion: string;
  latestVersion: string | null;
  releaseName: string | null;
  releaseNotes: string | null;
  releaseUrl: string | null;
  downloadedBytes: number;
  totalBytes: number;
  errorMessage: string | null;
  checkedAt: number | null;
}

export const SHORTCUT_ACTIONS = [
  'newTab',
  'addressBar',
  'toggleSidebar',
  'reopenClosedTab',
  'closeTab',
  'nextTab',
  'previousTab',
  'bookmark',
  'googleAi'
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
  googleAi: 'Ctrl+Enter'
};

export type OverlayMode =
  | 'none'
  | 'command-new'
  | 'command-edit'
  | 'hover-sidebar'
  | 'floating-topbar'
  | 'floating-window-controls'
  | 'settings-modal'
  | 'quick-settings'
  | 'theme-studio'
  | 'device-picker'
  | 'downloads'
  | 'password-prompt'
  | 'autofill-picker';

export type TopBarScrollPhase = 'expanded' | 'micro-pill' | 'hover-lip';
export type CommandDropdownDirection = 'down' | 'up';
export type CommandSuggestionOrder = 'autocomplete-first' | 'sites-first';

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
  language: AppLanguage;
  autoCheckUpdates: boolean;
  essentialsEnabled: boolean;
  sidebarMode: SidebarMode;
  searchEngine: SearchEngine;
  customSearchEngineUrl: string;
  searchTooltipsEnabled: boolean;
  interfaceAnimationsEnabled: boolean;
  animationPreset: AnimationPreset;
  shortcutBindings: ShortcutBindings;
  showEmptyClock: boolean;
  clockFormat: ClockFormat;
  commandDropdownDirection: CommandDropdownDirection;
  commandSuggestionOrder: CommandSuggestionOrder;
  commandShowAutocomplete: boolean;
  commandShowSites: boolean;
  restoreSessionOnStartup: boolean;
  alwaysShowTabCloseButtons: boolean;
  hardwareAcceleration: boolean;
  adblockEnabled: boolean;
  youtubeScriptletEnabled: boolean;
  adblockWhitelist: string[];
  tabSleepEnabled: boolean;
  tabSleepMinutes: number;
  defaultZoomFactor: number;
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
export type SnapshotAudience = 'full' | 'shell' | 'overlay' | 'dock' | 'settings';

export interface BrowserSnapshot {
  tabs: TabState[];
  activeTabId: string | null;
  essentials: EssentialItem[];
  settings: BrowserSettings;
  overlayMode: OverlayMode;
  commandSeed?: string | null;
  topBarScrollPhase: TopBarScrollPhase;
  dockHoverOpen?: boolean;
  dockEdgeRevealed?: boolean;
  isMaximized: boolean;
  isWindowFocused: boolean;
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
  pendingPasswordPrompt: PendingPasswordPrompt | null;
  pendingAutofill: PendingAutofillPopup | null;
  resolvedLanguage: ResolvedLanguage;
  updateStatus: UpdateStatus;
  systemInfo: SystemRuntimeInfo;
}

export const LEGACY_DEFAULT_ESSENTIAL_IDS = ['ess-youtube', 'ess-laftel', 'ess-github'] as const;

export const DEFAULT_ESSENTIALS: EssentialItem[] = [];

export const DEFAULT_SETTINGS: BrowserSettings = {
  language: 'system',
  autoCheckUpdates: true,
  essentialsEnabled: true,
  sidebarMode: 'compact',
  searchEngine: 'google',
  customSearchEngineUrl: 'https://www.bing.com/search?q=%s',
  searchTooltipsEnabled: true,
  interfaceAnimationsEnabled: true,
  animationPreset: 'gentle',
  shortcutBindings: { ...DEFAULT_SHORTCUT_BINDINGS },
  showEmptyClock: true,
  clockFormat: '24h',
  commandDropdownDirection: 'down',
  commandSuggestionOrder: 'autocomplete-first',
  commandShowAutocomplete: true,
  commandShowSites: true,
  restoreSessionOnStartup: true,
  alwaysShowTabCloseButtons: false,
  hardwareAcceleration: true,
  adblockEnabled: true,
  youtubeScriptletEnabled: true,
  adblockWhitelist: [],
  tabSleepEnabled: true,
  tabSleepMinutes: 10,
  defaultZoomFactor: 1,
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
  theme: { ...DEFAULT_THEME }
};
