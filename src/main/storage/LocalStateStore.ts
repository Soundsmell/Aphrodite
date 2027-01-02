import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import {
  DEFAULT_ESSENTIALS,
  DEFAULT_SETTINGS,
  LEGACY_DEFAULT_ESSENTIAL_IDS,
  type AddressBarFormat,
  type AnimationPreset,
  type AppLanguage,
  type BookmarkDraft,
  type BookmarkFolder,
  type BookmarkItem,
  type BrowserSettings,
  type ClockFormat,
  type CommandDropdownDirection,
  type CommandSuggestionOrder,
  type DeviceKind,
  type DevicePermissionRecord,
  type HistoryEntry,
  type HistoryRange,
  type SearchEngine,
  type SitePermissionKind,
  type SitePermissionRule,
  type SitePermissionSetting
} from '@shared/types/settings';
import type { EssentialItem } from '@shared/types/tab';
import { getHostname, isSafeNavigationUrl, normalizeStrictOrigin } from '@shared/utils/url';
import { sanitizeShortcutBindings } from '@shared/utils/shortcuts';
import type {
  BackdropMaterial,
  ColorScheme,
  DockNewTabPosition,
  ScrollTopBarMode,
  SidebarMode,
  SidebarPosition,
  ThemeConfig,
  UiDensity
} from '@shared/types/theme';

const COLOR_SCHEMES = new Set<ColorScheme>(['system', 'light', 'dark']);
const MATERIALS = new Set<BackdropMaterial>(['acrylic', 'mica', 'tabbed', 'solid']);
const CURRENT_UI_MIGRATION_VERSION = 7;
const APP_LANGUAGES = new Set<AppLanguage>(['system', 'ko', 'en']);
const SCROLL_TOP_BAR_MODES = new Set<ScrollTopBarMode>(['dynamic-pill', 'always-pill', 'fixed']);
const SIDEBAR_MODES = new Set<SidebarMode>(['expanded', 'mini', 'compact']);
const SIDEBAR_POSITIONS = new Set<SidebarPosition>(['left', 'right']);
const DOCK_NEW_TAB_POSITIONS = new Set<DockNewTabPosition>(['top', 'bottom']);
const UI_DENSITIES = new Set<UiDensity>(['compact', 'comfortable']);
const SEARCH_ENGINES = new Set<SearchEngine>(['google', 'naver', 'duckduckgo', 'custom']);
const CLOCK_FORMATS = new Set<ClockFormat>(['24h', '12h']);
const COMMAND_DROPDOWN_DIRECTIONS = new Set<CommandDropdownDirection>(['down', 'up']);
const COMMAND_SUGGESTION_ORDERS = new Set<CommandSuggestionOrder>([
  'autocomplete-first',
  'sites-first'
]);
const ANIMATION_PRESETS = new Set<AnimationPreset>(['gentle', 'balanced', 'snappy']);
const DEVICE_KINDS = new Set<DeviceKind>(['hid', 'usb', 'serial']);
const ADDRESS_BAR_FORMATS = new Set<AddressBarFormat>(['domain', 'host', 'origin', 'path', 'full']);
const SITE_PERMISSION_KINDS = new Set<SitePermissionKind>([
  'camera',
  'microphone',
  'geolocation',
  'notifications',
  'midi',
  'clipboard'
]);
const SITE_PERMISSION_SETTINGS = new Set<SitePermissionSetting>(['ask', 'allow', 'block']);
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

/**
 * Lightweight pre-app.whenReady() reader so app.disableHardwareAcceleration()
 * can run synchronously before Chromium GPU initialization.
 */
export function readHardwareAccelerationFlagSync(userDataDir: string): boolean {
  try {
    const filePath = path.join(userDataDir, 'settings.json');
    if (!fs.existsSync(filePath)) return true;
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as {
      hardwareAcceleration?: unknown;
    };
    return parsed?.hardwareAcceleration !== false;
  } catch {
    return true;
  }
}

function clampNumber(value: unknown, min: number, max: number, fallback: number, round = false): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  const clamped = Math.min(max, Math.max(min, value));
  return round ? Math.round(clamped) : clamped;
}

function sanitizeHexColor(value: unknown, fallback: string): string {
  return typeof value === 'string' && HEX_COLOR_RE.test(value.trim())
    ? value.trim().toLowerCase()
    : fallback;
}

function sanitizeMaterial(raw: unknown, fallback: BackdropMaterial): BackdropMaterial {
  if (raw === 'pure' || raw === 'blur') return 'acrylic';
  return MATERIALS.has(raw as BackdropMaterial) ? (raw as BackdropMaterial) : fallback;
}

function sanitizeTheme(raw: unknown, base: ThemeConfig): ThemeConfig {
  const input = (raw && typeof raw === 'object' ? raw : {}) as Partial<ThemeConfig>;
  return {
    colorScheme: COLOR_SCHEMES.has(input.colorScheme as ColorScheme)
      ? (input.colorScheme as ColorScheme)
      : base.colorScheme,
    material: sanitizeMaterial(input.material, base.material),
    glassOpacity: Number(clampNumber(input.glassOpacity, 0, 0.95, base.glassOpacity).toFixed(2)),
    accentColor: sanitizeHexColor(input.accentColor, base.accentColor),
    sidebarPosition: SIDEBAR_POSITIONS.has(input.sidebarPosition as SidebarPosition)
      ? (input.sidebarPosition as SidebarPosition)
      : base.sidebarPosition,
    dockNewTabPosition: DOCK_NEW_TAB_POSITIONS.has(
      input.dockNewTabPosition as DockNewTabPosition
    )
      ? (input.dockNewTabPosition as DockNewTabPosition)
      : base.dockNewTabPosition,
    uiDensity: UI_DENSITIES.has(input.uiDensity as UiDensity)
      ? (input.uiDensity as UiDensity)
      : base.uiDensity,
    padding: clampNumber(input.padding, 0, 20, base.padding, true),
    borderRadius: clampNumber(input.borderRadius, 0, 24, base.borderRadius, true),
    sidebarWidth: clampNumber(input.sidebarWidth, 180, 380, base.sidebarWidth, true),
    scrollTopBarMode: SCROLL_TOP_BAR_MODES.has(input.scrollTopBarMode as ScrollTopBarMode)
      ? (input.scrollTopBarMode as ScrollTopBarMode)
      : base.scrollTopBarMode
  };
}

function sanitizeWhitelist(raw: unknown, fallback: string[]): string[] {
  if (!Array.isArray(raw)) return fallback;
  const deduped = new Set<string>();
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const host = item.trim().toLowerCase();
    if (!host || host.length > 253 || FORBIDDEN_KEYS.has(host)) continue;
    deduped.add(host);
  }
  return Array.from(deduped);
}

function sanitizeDevicePermissions(raw: unknown): DevicePermissionRecord[] {
  if (!Array.isArray(raw)) return [];
  const valid: DevicePermissionRecord[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Partial<DevicePermissionRecord>;
    if (
      typeof rec.id !== 'string' ||
      typeof rec.origin !== 'string' ||
      !DEVICE_KINDS.has(rec.deviceType as DeviceKind) ||
      typeof rec.deviceName !== 'string'
    ) {
      continue;
    }
    valid.push({
      id: rec.id,
      origin: rec.origin,
      deviceType: rec.deviceType as DeviceKind,
      deviceName: rec.deviceName,
      vendorId: typeof rec.vendorId === 'number' ? rec.vendorId : undefined,
      productId: typeof rec.productId === 'number' ? rec.productId : undefined,
      serialNumber: typeof rec.serialNumber === 'string' ? rec.serialNumber : undefined,
      deviceInstanceId: typeof rec.deviceInstanceId === 'string' ? rec.deviceInstanceId : undefined,
      grantedAt: typeof rec.grantedAt === 'number' ? rec.grantedAt : Date.now()
    });
  }
  return valid;
}

function sanitizePermissionDefaults(
  raw: unknown,
  base: Record<SitePermissionKind, SitePermissionSetting>
): Record<SitePermissionKind, SitePermissionSetting> {
  const input = (raw && typeof raw === 'object' ? raw : {}) as Partial<
    Record<SitePermissionKind, unknown>
  >;
  const output = { ...base };
  for (const kind of SITE_PERMISSION_KINDS) {
    const value = input[kind];
    output[kind] = SITE_PERMISSION_SETTINGS.has(value as SitePermissionSetting)
      ? (value as SitePermissionSetting)
      : base[kind];
  }
  return output;
}

function sanitizeSitePermissionRules(raw: unknown): SitePermissionRule[] {
  if (!Array.isArray(raw)) return [];
  const output: SitePermissionRule[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rule = item as Partial<SitePermissionRule>;
    if (
      typeof rule.origin !== 'string' ||
      !SITE_PERMISSION_KINDS.has(rule.permission as SitePermissionKind) ||
      (rule.setting !== 'allow' && rule.setting !== 'block')
    ) {
      continue;
    }
    const origin = normalizeStrictOrigin(rule.origin);
    if (!origin) continue;
    const key = `${origin}:${rule.permission}`;
    if (seen.has(key)) continue;
    seen.add(key);
    output.push({
      origin,
      permission: rule.permission as SitePermissionKind,
      setting: rule.setting,
      updatedAt:
        typeof rule.updatedAt === 'number' && Number.isFinite(rule.updatedAt)
          ? rule.updatedAt
          : Date.now()
    });
    if (output.length >= 500) break;
  }
  return output;
}

function sanitizeSettings(raw: unknown, base: BrowserSettings): BrowserSettings {
  const input = (raw && typeof raw === 'object' ? raw : {}) as Partial<BrowserSettings>;
  return {
    language: APP_LANGUAGES.has(input.language as AppLanguage)
      ? (input.language as AppLanguage)
      : base.language,
    autoCheckUpdates:
      typeof input.autoCheckUpdates === 'boolean'
        ? input.autoCheckUpdates
        : base.autoCheckUpdates,
    theme: sanitizeTheme(input.theme, base.theme),
    sidebarMode: SIDEBAR_MODES.has(input.sidebarMode as SidebarMode)
      ? (input.sidebarMode as SidebarMode)
      : base.sidebarMode,
    essentialsEnabled:
      typeof input.essentialsEnabled === 'boolean' ? input.essentialsEnabled : base.essentialsEnabled,
    showEmptyClock:
      typeof input.showEmptyClock === 'boolean' ? input.showEmptyClock : base.showEmptyClock,
    clockFormat: CLOCK_FORMATS.has(input.clockFormat as ClockFormat)
      ? (input.clockFormat as ClockFormat)
      : base.clockFormat,
    commandDropdownDirection: COMMAND_DROPDOWN_DIRECTIONS.has(
      input.commandDropdownDirection as CommandDropdownDirection
    )
      ? (input.commandDropdownDirection as CommandDropdownDirection)
      : base.commandDropdownDirection,
    commandSuggestionOrder: COMMAND_SUGGESTION_ORDERS.has(
      input.commandSuggestionOrder as CommandSuggestionOrder
    )
      ? (input.commandSuggestionOrder as CommandSuggestionOrder)
      : base.commandSuggestionOrder,
    commandShowAutocomplete:
      typeof input.commandShowAutocomplete === 'boolean'
        ? input.commandShowAutocomplete
        : base.commandShowAutocomplete,
    commandShowSites:
      typeof input.commandShowSites === 'boolean'
        ? input.commandShowSites
        : base.commandShowSites,
    restoreSessionOnStartup:
      typeof input.restoreSessionOnStartup === 'boolean'
        ? input.restoreSessionOnStartup
        : base.restoreSessionOnStartup,
    alwaysShowTabCloseButtons:
      typeof input.alwaysShowTabCloseButtons === 'boolean'
        ? input.alwaysShowTabCloseButtons
        : base.alwaysShowTabCloseButtons,
    hardwareAcceleration:
      typeof input.hardwareAcceleration === 'boolean'
        ? input.hardwareAcceleration
        : base.hardwareAcceleration,
    adblockEnabled:
      typeof input.adblockEnabled === 'boolean' ? input.adblockEnabled : base.adblockEnabled,
    youtubeScriptletEnabled:
      typeof input.youtubeScriptletEnabled === 'boolean'
        ? input.youtubeScriptletEnabled
        : base.youtubeScriptletEnabled,
    adblockWhitelist: sanitizeWhitelist(input.adblockWhitelist, base.adblockWhitelist),
    tabSleepEnabled:
      typeof input.tabSleepEnabled === 'boolean' ? input.tabSleepEnabled : base.tabSleepEnabled,
    tabSleepMinutes: clampNumber(input.tabSleepMinutes, 1, 120, base.tabSleepMinutes, true),
    defaultZoomFactor: Number(
      clampNumber(input.defaultZoomFactor, 0.75, 1.5, base.defaultZoomFactor).toFixed(2)
    ),
    rememberSiteZoom:
      typeof input.rememberSiteZoom === 'boolean'
        ? input.rememberSiteZoom
        : base.rememberSiteZoom,
    passwordSavePromptEnabled:
      typeof input.passwordSavePromptEnabled === 'boolean'
        ? input.passwordSavePromptEnabled
        : base.passwordSavePromptEnabled,
    onboardingCompleted:
      typeof input.onboardingCompleted === 'boolean'
        ? input.onboardingCompleted
        : base.onboardingCompleted,
    addressBarWidth: clampNumber(input.addressBarWidth, 240, 720, base.addressBarWidth, true),
    addressBarFormat: ADDRESS_BAR_FORMATS.has(input.addressBarFormat as AddressBarFormat)
      ? (input.addressBarFormat as AddressBarFormat)
      : base.addressBarFormat,
    permissionDefaults: sanitizePermissionDefaults(
      input.permissionDefaults,
      base.permissionDefaults
    ),
    sitePermissionExceptions: sanitizeSitePermissionRules(input.sitePermissionExceptions),
    searchEngine: SEARCH_ENGINES.has(input.searchEngine as SearchEngine)
      ? (input.searchEngine as SearchEngine)
      : base.searchEngine,
    customSearchEngineUrl:
      typeof input.customSearchEngineUrl === 'string'
        ? input.customSearchEngineUrl.trim().slice(0, 2048)
        : base.customSearchEngineUrl,
    searchTooltipsEnabled:
      typeof input.searchTooltipsEnabled === 'boolean'
        ? input.searchTooltipsEnabled
        : base.searchTooltipsEnabled,
    interfaceAnimationsEnabled:
      typeof input.interfaceAnimationsEnabled === 'boolean'
        ? input.interfaceAnimationsEnabled
        : base.interfaceAnimationsEnabled,
    animationPreset: ANIMATION_PRESETS.has(input.animationPreset as AnimationPreset)
      ? (input.animationPreset as AnimationPreset)
      : base.animationPreset,
    shortcutBindings: sanitizeShortcutBindings(input.shortcutBindings, base.shortcutBindings)
  };
}

function sanitizeBookmarkFolders(raw: unknown): BookmarkFolder[] {
  if (!Array.isArray(raw)) return [];
  const output: BookmarkFolder[] = [];
  const names = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const folder = item as Partial<BookmarkFolder>;
    const name = typeof folder.name === 'string' ? folder.name.trim().slice(0, 80) : '';
    if (!name || names.has(name.toLowerCase())) continue;
    names.add(name.toLowerCase());
    output.push({
      id:
        typeof folder.id === 'string' && folder.id
          ? folder.id
          : `bmf-${randomUUID().slice(0, 8)}`,
      name,
      createdAt:
        typeof folder.createdAt === 'number' && Number.isFinite(folder.createdAt)
          ? folder.createdAt
          : Date.now()
    });
  }
  return output;
}

function sanitizeStoredFavicon(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 16_384) return '';
  return trimmed;
}

function sanitizeBookmarks(raw: unknown): BookmarkItem[] {
  if (!Array.isArray(raw)) return [];
  const seenUrls = new Set<string>();
  const valid: BookmarkItem[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const b = item as Partial<BookmarkItem>;
    if (typeof b.url !== 'string' || !isSafeNavigationUrl(b.url) || /^about:/i.test(b.url)) {
      continue;
    }
    if (seenUrls.has(b.url)) continue;
    seenUrls.add(b.url);
    valid.push({
      id: typeof b.id === 'string' && b.id ? b.id : `bm-${randomUUID().slice(0, 8)}`,
      url: b.url,
      title: typeof b.title === 'string' && b.title.trim() ? b.title.trim().slice(0, 512) : b.url,
      favicon: sanitizeStoredFavicon(b.favicon),
      folderId: typeof b.folderId === 'string' && b.folderId ? b.folderId : null,
      createdAt: typeof b.createdAt === 'number' ? b.createdAt : Date.now()
    });
  }
  return valid;
}

function sanitizeHistory(raw: unknown): HistoryEntry[] {
  if (!Array.isArray(raw)) return [];
  const valid: HistoryEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const h = item as Partial<HistoryEntry>;
    if (typeof h.url !== 'string' || !isSafeNavigationUrl(h.url) || /^about:/i.test(h.url)) {
      continue;
    }
    valid.push({
      id: typeof h.id === 'string' && h.id ? h.id : `hist-${randomUUID().slice(0, 8)}`,
      url: h.url,
      title: typeof h.title === 'string' && h.title.trim() ? h.title.trim().slice(0, 512) : h.url,
      favicon: sanitizeStoredFavicon(h.favicon),
      visitedAt: typeof h.visitedAt === 'number' ? h.visitedAt : Date.now(),
      visitCount: typeof h.visitCount === 'number' && h.visitCount > 0 ? Math.round(h.visitCount) : 1
    });
  }
  return valid.slice(0, 1000);
}

function escapeHtmlAttr(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function sanitizeTransparentSites(raw: unknown): Record<string, boolean> {
  const clean: Record<string, boolean> = Object.create(null) as Record<string, boolean>;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return clean;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!key || FORBIDDEN_KEYS.has(key)) continue;
    if (value === true) {
      clean[key] = true;
    }
  }
  return clean;
}

const MAX_SITE_ZOOM_ENTRIES = 500;

function sanitizeSiteZoom(raw: unknown, baselineZoom = 1): Record<string, number> {
  const clean: Record<string, number> = Object.create(null) as Record<string, number>;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return clean;
  let count = 0;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= MAX_SITE_ZOOM_ENTRIES) break;
    if (!key || key.length > 512 || FORBIDDEN_KEYS.has(key)) continue;
    if (typeof value !== 'number' || !Number.isFinite(value)) continue;
    const clamped = Math.min(2.5, Math.max(0.5, Number(value.toFixed(2))));
    if (Math.abs(clamped - baselineZoom) < 0.01) continue;
    clean[key] = clamped;
    count += 1;
  }
  return clean;
}

/** Origin-based key so `https://x/a` and `https://x/b` share one zoom level. */
export function siteZoomKey(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
}

export interface StoredSessionTab {
  url: string;
  title: string;
  favicon: string;
  isMuted: boolean;
  zoomFactor: number;
}

export interface StoredSessionSnapshot {
  tabs: StoredSessionTab[];
  activeIndex: number;
}

const EMPTY_SESSION: StoredSessionSnapshot = { tabs: [], activeIndex: 0 };
const MAX_STORED_TABS = 30;

function sanitizeSessionSnapshot(raw: unknown): StoredSessionSnapshot {
  if (!raw || typeof raw !== 'object') return { tabs: [], activeIndex: 0 };
  const input = raw as Partial<StoredSessionSnapshot>;
  if (!Array.isArray(input.tabs)) return { tabs: [], activeIndex: 0 };

  const tabs: StoredSessionTab[] = [];
  for (const item of input.tabs) {
    if (!item || typeof item !== 'object' || tabs.length >= MAX_STORED_TABS) continue;
    if (typeof item.url !== 'string' || !isSafeNavigationUrl(item.url) || /^about:/i.test(item.url)) {
      continue;
    }
    tabs.push({
      url: item.url,
      title:
        typeof item.title === 'string' && item.title.trim()
          ? item.title.trim().slice(0, 512)
          : item.url,
      favicon: typeof item.favicon === 'string' ? item.favicon.slice(0, 4096) : '',
      isMuted: item.isMuted === true,
      zoomFactor: clampNumber(item.zoomFactor, 0.5, 2.5, 1)
    });
  }
  return {
    tabs,
    activeIndex:
      tabs.length > 0 ? clampNumber(input.activeIndex, 0, tabs.length - 1, 0, true) : 0
  };
}

interface PendingWrite {
  timer: NodeJS.Timeout | null;
  payload: string;
}

export class LocalStateStore {
  private readonly baseDir: string;
  private readonly settingsPath: string;
  private readonly essentialsPath: string;
  private readonly transparentSitesPath: string;
  private readonly devicePermissionsPath: string;
  private readonly bookmarksPath: string;
  private readonly bookmarkFoldersPath: string;
  private readonly historyPath: string;
  private readonly siteZoomPath: string;
  private readonly sessionPath: string;
  private readonly pendingWrites = new Map<string, PendingWrite>();
  private readonly writeChains = new Map<string, Promise<void>>();

  private settings: BrowserSettings;
  private essentials: EssentialItem[];
  private transparentSites: Record<string, boolean>;
  private devicePermissions: DevicePermissionRecord[];
  private bookmarks: BookmarkItem[];
  private bookmarkFolders: BookmarkFolder[];
  private history: HistoryEntry[];
  private siteZoom: Record<string, number>;
  private sessionSnapshot: StoredSessionSnapshot;
  private shouldClearLegacyEssentials = false;

  constructor() {
    this.baseDir = app.getPath('userData');
    fs.mkdirSync(this.baseDir, { recursive: true });

    this.settingsPath = path.join(this.baseDir, 'settings.json');
    this.essentialsPath = path.join(this.baseDir, 'essentials.json');
    this.transparentSitesPath = path.join(this.baseDir, 'transparent-sites.json');
    this.devicePermissionsPath = path.join(this.baseDir, 'device-permissions.json');
    this.bookmarksPath = path.join(this.baseDir, 'bookmarks.json');
    this.bookmarkFoldersPath = path.join(this.baseDir, 'bookmark-folders.json');
    this.historyPath = path.join(this.baseDir, 'history.json');
    this.siteZoomPath = path.join(this.baseDir, 'site-zoom.json');
    this.sessionPath = path.join(this.baseDir, 'session.json');

    this.settings = this.loadSettings();
    this.essentials = this.migrateFavicons(
      this.loadJson<EssentialItem[]>(this.essentialsPath, [...DEFAULT_ESSENTIALS])
    );
    if (this.shouldClearLegacyEssentials) {
      const legacyIds = new Set<string>(LEGACY_DEFAULT_ESSENTIAL_IDS);
      if (
        this.essentials.length === LEGACY_DEFAULT_ESSENTIAL_IDS.length &&
        this.essentials.every((it) => legacyIds.has(it.id))
      ) {
        this.essentials = [];
        this.writeJsonSyncAtomic(this.essentialsPath, JSON.stringify(this.essentials, null, 2));
      }
    }
    this.transparentSites = sanitizeTransparentSites(
      this.loadJson<Record<string, boolean>>(this.transparentSitesPath, {})
    );
    this.devicePermissions = sanitizeDevicePermissions(
      this.loadJson<DevicePermissionRecord[]>(this.devicePermissionsPath, [])
    );
    this.bookmarkFolders = sanitizeBookmarkFolders(
      this.loadJson<BookmarkFolder[]>(this.bookmarkFoldersPath, [])
    );
    const validFolderIds = new Set(this.bookmarkFolders.map((folder) => folder.id));
    this.bookmarks = sanitizeBookmarks(this.loadJson<BookmarkItem[]>(this.bookmarksPath, [])).map(
      (bookmark) => ({
        ...bookmark,
        folderId: bookmark.folderId && validFolderIds.has(bookmark.folderId)
          ? bookmark.folderId
          : null
      })
    );
    this.history = sanitizeHistory(this.loadJson<HistoryEntry[]>(this.historyPath, []));
    this.siteZoom = sanitizeSiteZoom(
      this.loadJson<Record<string, number>>(this.siteZoomPath, {}),
      this.settings.defaultZoomFactor
    );
    this.sessionSnapshot = this.settings.restoreSessionOnStartup
      ? sanitizeSessionSnapshot(this.loadJson<StoredSessionSnapshot>(this.sessionPath, EMPTY_SESSION))
      : { tabs: [], activeIndex: 0 };
  }

  getSessionSnapshot(): StoredSessionSnapshot {
    return this.sessionSnapshot;
  }

  saveSessionSnapshot(snapshot: StoredSessionSnapshot): void {
    this.sessionSnapshot = sanitizeSessionSnapshot(snapshot);
    this.scheduleWrite(this.sessionPath, this.sessionSnapshot);
  }

  getSiteZoom(url: string): number | null {
    const key = siteZoomKey(url);
    return key ? (this.siteZoom[key] ?? null) : null;
  }

  clearSiteZoom(url: string): void {
    const key = siteZoomKey(url);
    if (!key || !Object.hasOwn(this.siteZoom, key)) return;
    delete this.siteZoom[key];
    this.scheduleWrite(this.siteZoomPath, this.siteZoom);
  }

  setSiteZoom(url: string, factor: number): void {
    const key = siteZoomKey(url);
    if (!key || !Number.isFinite(factor)) return;
    const next = Math.min(2.5, Math.max(0.5, Number(factor.toFixed(2))));
    const baseline = this.settings.defaultZoomFactor;
    if (Math.abs(next - baseline) < 0.01) {
      this.clearSiteZoom(url);
      return;
    }
    if (this.siteZoom[key] === next) return;
    if (!Object.hasOwn(this.siteZoom, key)) {
      const existingKeys = Object.keys(this.siteZoom);
      if (existingKeys.length >= MAX_SITE_ZOOM_ENTRIES && existingKeys[0]) {
        delete this.siteZoom[existingKeys[0]];
      }
    }
    this.siteZoom[key] = next;
    this.scheduleWrite(this.siteZoomPath, this.siteZoom);
  }

  private migrateFavicons(items: EssentialItem[]): EssentialItem[] {
    if (!Array.isArray(items)) return [...DEFAULT_ESSENTIALS];
    let changed = false;
    const migrated: EssentialItem[] = [];
    for (const item of items) {
      if (
        !item ||
        typeof item !== 'object' ||
        typeof item.id !== 'string' ||
        typeof item.url !== 'string' ||
        !isSafeNavigationUrl(item.url) ||
        /^about:/i.test(item.url)
      ) {
        changed = true;
        continue;
      }
      const title =
        typeof item.title === 'string' && item.title.trim()
          ? item.title.trim().slice(0, 200)
          : item.url.slice(0, 200);
      let favicon = sanitizeStoredFavicon(item.favicon);
      if (item.url.includes('laftel.net') && favicon.includes('laftel.net/favicon.ico')) {
        changed = true;
        favicon = 'https://icons.duckduckgo.com/ip3/laftel.net.ico';
      } else if (item.url.includes('github.com') && favicon.includes('google.com/s2/favicons')) {
        changed = true;
        favicon = 'https://github.githubassets.com/favicons/favicon-dark.svg';
      }
      if (title !== item.title || favicon !== item.favicon) {
        changed = true;
      }
      migrated.push({
        id: item.id.slice(0, 64),
        url: item.url.slice(0, 2048),
        title,
        favicon
      });
    }
    if (changed) {
      this.writeJsonSyncAtomic(this.essentialsPath, JSON.stringify(migrated, null, 2));
    }
    return migrated;
  }

  private loadJson<T>(filePath: string, fallback: T): T {
    try {
      if (!fs.existsSync(filePath)) return fallback;
      const raw = fs.readFileSync(filePath, 'utf8');
      try {
        return JSON.parse(raw) as T;
      } catch (parseErr) {
        const corruptPath = `${filePath}.corrupt.${Date.now()}`;
        try {
          fs.renameSync(filePath, corruptPath);
        } catch {
          // Ignore rename failure if file cannot be moved
        }
        console.warn(`[LocalStateStore] Quarantined corrupt JSON ${filePath}:`, parseErr);
        return fallback;
      }
    } catch {
      return fallback;
    }
  }

  private writeJsonSyncAtomic(filePath: string, serialized: string): void {
    const tmpPath = `${filePath}.tmp`;
    try {
      fs.writeFileSync(tmpPath, serialized, 'utf8');
      fs.renameSync(tmpPath, filePath);
    } catch {
      try {
        fs.writeFileSync(filePath, serialized, 'utf8');
      } catch (err) {
        console.error(`[LocalStateStore] Failed to write ${filePath}:`, err);
      }
    }
  }

  private async writeJsonAsyncAtomic(filePath: string, serialized: string): Promise<void> {
    const tmpPath = `${filePath}.tmp`;
    try {
      await fs.promises.writeFile(tmpPath, serialized, 'utf8');
      await fs.promises.rename(tmpPath, filePath);
    } catch {
      try {
        await fs.promises.writeFile(filePath, serialized, 'utf8');
      } catch (err) {
        console.error(`[LocalStateStore] Failed to write ${filePath}:`, err);
      }
    }
  }

  private scheduleWrite(filePath: string, data: unknown, delayMs = 180): void {
    const serialized = JSON.stringify(data, null, 2);
    const existing = this.pendingWrites.get(filePath);
    if (existing?.timer) {
      clearTimeout(existing.timer);
    }

    const timer = setTimeout(() => {
      const entry = this.pendingWrites.get(filePath);
      if (!entry) return;
      this.pendingWrites.delete(filePath);
      this.enqueueWrite(filePath, entry.payload);
    }, delayMs);

    this.pendingWrites.set(filePath, { timer, payload: serialized });
  }

  private enqueueWrite(filePath: string, payload: string): void {
    const previous = this.writeChains.get(filePath) ?? Promise.resolve();
    const task = previous
      .catch(() => {})
      .then(() => this.writeJsonAsyncAtomic(filePath, payload));
    this.writeChains.set(filePath, task);
    void task.finally(() => {
      if (this.writeChains.get(filePath) === task) this.writeChains.delete(filePath);
    });
  }

  async flush(): Promise<void> {
    // Include writes scheduled while an earlier flush was waiting. Each file's
    // queue preserves payload order, so an older write can never finish after
    // a newer write and replace it.
    while (this.pendingWrites.size > 0 || this.writeChains.size > 0) {
      for (const [filePath, entry] of this.pendingWrites.entries()) {
        if (entry.timer) clearTimeout(entry.timer);
        this.enqueueWrite(filePath, entry.payload);
      }
      this.pendingWrites.clear();
      const tasks = Array.from(this.writeChains.values());
      if (tasks.length > 0) await Promise.all(tasks);
    }
  }

  private serializeSettingsPayload(): BrowserSettings & { uiMigrationVersion: number } {
    return {
      ...this.settings,
      uiMigrationVersion: CURRENT_UI_MIGRATION_VERSION
    };
  }

  private loadSettings(): BrowserSettings {
    const hadExistingFile = fs.existsSync(this.settingsPath);
    const loaded = this.loadJson<Partial<BrowserSettings> & { uiMigrationVersion?: number }>(
      this.settingsPath,
      {}
    );
    const sanitized = sanitizeSettings(loaded, DEFAULT_SETTINGS);
    if (hadExistingFile && loaded.onboardingCompleted === undefined) {
      sanitized.onboardingCompleted = true;
    }
    if (
      hadExistingFile &&
      (!loaded.uiMigrationVersion ||
        typeof loaded.uiMigrationVersion !== 'number' ||
        loaded.uiMigrationVersion < CURRENT_UI_MIGRATION_VERSION)
    ) {
      if (
        !loaded.uiMigrationVersion ||
        typeof loaded.uiMigrationVersion !== 'number' ||
        loaded.uiMigrationVersion < 7
      ) {
        this.shouldClearLegacyEssentials = true;
      }
      sanitized.sidebarMode = 'expanded';
      const rawTheme = (
        loaded.theme && typeof loaded.theme === 'object' ? loaded.theme : undefined
      ) as Partial<ThemeConfig> | undefined;
      sanitized.theme = {
        ...sanitized.theme,
        material: sanitizeMaterial(rawTheme?.material, sanitized.theme.material),
        scrollTopBarMode:
          rawTheme?.scrollTopBarMode === 'always-pill'
            ? 'dynamic-pill'
            : sanitized.theme.scrollTopBarMode,
        dockNewTabPosition: rawTheme?.dockNewTabPosition === 'bottom' ? 'bottom' : 'top'
      };
      this.writeJsonSyncAtomic(
        this.settingsPath,
        JSON.stringify(
          {
            ...sanitized,
            uiMigrationVersion: CURRENT_UI_MIGRATION_VERSION
          },
          null,
          2
        )
      );
    }
    return sanitized;
  }

  getSettings(): BrowserSettings {
    return this.settings;
  }

  updateSettings(partial: Partial<BrowserSettings>): BrowserSettings {
    const candidate = (partial && typeof partial === 'object' ? partial : {}) as Partial<BrowserSettings>;
    const candidateTheme = (
      candidate.theme && typeof candidate.theme === 'object' ? candidate.theme : {}
    ) as Partial<ThemeConfig>;

    const merged: BrowserSettings = {
      ...this.settings,
      ...candidate,
      sidebarMode: 'expanded',
      theme: {
        ...this.settings.theme,
        ...candidateTheme
      }
    };
    this.settings = sanitizeSettings(merged, this.settings);
    if (candidate.restoreSessionOnStartup === false) {
      this.saveSessionSnapshot(EMPTY_SESSION);
    }
    this.scheduleWrite(this.settingsPath, this.serializeSettingsPayload());
    return this.settings;
  }

  getEssentials(): EssentialItem[] {
    return this.essentials;
  }

  setEssentials(items: EssentialItem[]): EssentialItem[] {
    this.essentials = items;
    this.scheduleWrite(this.essentialsPath, this.essentials);
    return this.essentials;
  }

  getTransparentSites(): Record<string, boolean> {
    return this.transparentSites;
  }

  setTransparentSite(hostname: string, enabled: boolean): Record<string, boolean> {
    if (!hostname || FORBIDDEN_KEYS.has(hostname)) {
      return this.transparentSites;
    }
    if (enabled) {
      this.transparentSites[hostname] = true;
    } else {
      delete this.transparentSites[hostname];
    }
    this.scheduleWrite(this.transparentSitesPath, this.transparentSites);
    return this.transparentSites;
  }

  getDevicePermissions(): DevicePermissionRecord[] {
    return this.devicePermissions;
  }

  addDevicePermission(record: DevicePermissionRecord): DevicePermissionRecord[] {
    const filtered = this.devicePermissions.filter((entry) => entry.id !== record.id);
    filtered.push(record);
    this.devicePermissions = filtered;
    this.scheduleWrite(this.devicePermissionsPath, this.devicePermissions);
    return this.devicePermissions;
  }

  removeDevicePermission(permissionId: string): DevicePermissionRecord[] {
    this.devicePermissions = this.devicePermissions.filter((entry) => entry.id !== permissionId);
    this.scheduleWrite(this.devicePermissionsPath, this.devicePermissions);
    return this.devicePermissions;
  }

  getBookmarks(): BookmarkItem[] {
    return this.bookmarks;
  }

  getBookmarkFolders(): BookmarkFolder[] {
    return this.bookmarkFolders;
  }

  private normalizeFolderId(folderId: string | null): string | null {
    return folderId && this.bookmarkFolders.some((folder) => folder.id === folderId)
      ? folderId
      : null;
  }

  addBookmark(draft: BookmarkDraft): boolean {
    const url = typeof draft.url === 'string' ? draft.url.trim() : '';
    if (
      !isSafeNavigationUrl(url) ||
      /^about:/i.test(url) ||
      this.bookmarks.some((bookmark) => bookmark.url === url)
    ) {
      return false;
    }
    this.bookmarks = [
      {
        id: `bm-${randomUUID().slice(0, 8)}`,
        url,
        title:
          typeof draft.title === 'string' && draft.title.trim()
            ? draft.title.trim().slice(0, 512)
            : url,
        favicon: '',
        folderId: this.normalizeFolderId(draft.folderId),
        createdAt: Date.now()
      },
      ...this.bookmarks
    ];
    this.scheduleWrite(this.bookmarksPath, this.bookmarks);
    return true;
  }

  updateBookmark(bookmarkId: string, draft: BookmarkDraft): boolean {
    const index = this.bookmarks.findIndex((bookmark) => bookmark.id === bookmarkId);
    const url = typeof draft.url === 'string' ? draft.url.trim() : '';
    if (index < 0 || !isSafeNavigationUrl(url) || /^about:/i.test(url)) return false;
    if (this.bookmarks.some((bookmark, idx) => idx !== index && bookmark.url === url)) return false;
    const previous = this.bookmarks[index];
    this.bookmarks[index] = {
      ...previous,
      url,
      title:
        typeof draft.title === 'string' && draft.title.trim()
          ? draft.title.trim().slice(0, 512)
          : url,
      folderId: this.normalizeFolderId(draft.folderId)
    };
    this.bookmarks = [...this.bookmarks];
    this.scheduleWrite(this.bookmarksPath, this.bookmarks);
    return true;
  }

  moveBookmark(bookmarkId: string, targetIndex: number): void {
    const currentIndex = this.bookmarks.findIndex((bookmark) => bookmark.id === bookmarkId);
    if (currentIndex < 0 || !Number.isInteger(targetIndex)) return;
    const nextIndex = Math.max(0, Math.min(this.bookmarks.length - 1, targetIndex));
    if (nextIndex === currentIndex) return;
    const next = [...this.bookmarks];
    const [moved] = next.splice(currentIndex, 1);
    next.splice(nextIndex, 0, moved);
    this.bookmarks = next;
    this.scheduleWrite(this.bookmarksPath, this.bookmarks);
  }

  createBookmarkFolder(rawName: string): string | null {
    const name = typeof rawName === 'string' ? rawName.trim().slice(0, 80) : '';
    if (!name) return null;
    const existing = this.bookmarkFolders.find(
      (folder) => folder.name.toLowerCase() === name.toLowerCase()
    );
    if (existing) return existing.id;
    const folder: BookmarkFolder = {
      id: `bmf-${randomUUID().slice(0, 8)}`,
      name,
      createdAt: Date.now()
    };
    this.bookmarkFolders = [...this.bookmarkFolders, folder];
    this.scheduleWrite(this.bookmarkFoldersPath, this.bookmarkFolders);
    return folder.id;
  }

  renameBookmarkFolder(folderId: string, rawName: string): boolean {
    const name = typeof rawName === 'string' ? rawName.trim().slice(0, 80) : '';
    if (!name || this.bookmarkFolders.some(
      (folder) => folder.id !== folderId && folder.name.toLowerCase() === name.toLowerCase()
    )) {
      return false;
    }
    const index = this.bookmarkFolders.findIndex((folder) => folder.id === folderId);
    if (index < 0) return false;
    this.bookmarkFolders[index] = { ...this.bookmarkFolders[index], name };
    this.bookmarkFolders = [...this.bookmarkFolders];
    this.scheduleWrite(this.bookmarkFoldersPath, this.bookmarkFolders);
    return true;
  }

  removeBookmarkFolder(folderId: string): void {
    this.bookmarkFolders = this.bookmarkFolders.filter((folder) => folder.id !== folderId);
    this.bookmarks = this.bookmarks.map((bookmark) =>
      bookmark.folderId === folderId ? { ...bookmark, folderId: null } : bookmark
    );
    this.scheduleWrite(this.bookmarkFoldersPath, this.bookmarkFolders);
    this.scheduleWrite(this.bookmarksPath, this.bookmarks);
  }

  isBookmarked(url: string): boolean {
    if (!url) return false;
    return this.bookmarks.some((b) => b.url === url);
  }

  toggleBookmark(entry: { url: string; title: string; favicon: string }): boolean {
    if (!isSafeNavigationUrl(entry.url) || /^about:/i.test(entry.url)) return false;
    const idx = this.bookmarks.findIndex((b) => b.url === entry.url);
    if (idx >= 0) {
      this.bookmarks.splice(idx, 1);
      this.bookmarks = [...this.bookmarks];
      this.scheduleWrite(this.bookmarksPath, this.bookmarks);
      return false;
    }
    this.bookmarks = [
      {
        id: `bm-${randomUUID().slice(0, 8)}`,
        url: entry.url,
        title: entry.title.trim().slice(0, 512) || entry.url,
        favicon: sanitizeStoredFavicon(entry.favicon),
        folderId: null,
        createdAt: Date.now()
      },
      ...this.bookmarks
    ];
    this.scheduleWrite(this.bookmarksPath, this.bookmarks);
    return true;
  }

  removeBookmark(bookmarkId: string): void {
    this.bookmarks = this.bookmarks.filter((b) => b.id !== bookmarkId);
    this.scheduleWrite(this.bookmarksPath, this.bookmarks);
  }

  exportBookmarksToNetscapeHtml(): string {
    const bookmarkRow = (bookmark: BookmarkItem, indent: string): string =>
      `${indent}<DT><A HREF="${escapeHtmlAttr(bookmark.url)}" ADD_DATE="${Math.floor(bookmark.createdAt / 1000)}">${escapeHtmlAttr(bookmark.title)}</A>`;
    const rootRows = this.bookmarks
      .filter((bookmark) => bookmark.folderId === null)
      .map((bookmark) => bookmarkRow(bookmark, '  '));
    const folderRows = this.bookmarkFolders.flatMap((folder) => [
      `  <DT><H3 ADD_DATE="${Math.floor(folder.createdAt / 1000)}">${escapeHtmlAttr(folder.name)}</H3>`,
      '  <DL><p>',
      ...this.bookmarks
        .filter((bookmark) => bookmark.folderId === folder.id)
        .map((bookmark) => bookmarkRow(bookmark, '    ')),
      '  </DL><p>'
    ]);
    return `<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">\n<TITLE>Aphrodite Bookmarks</TITLE>\n<H1>Bookmarks</H1>\n<DL><p>\n${[...rootRows, ...folderRows].join('\n')}\n</DL><p>\n`;
  }

  importBookmarksFromNetscapeHtml(html: string): number {
    const tokenRe = /<DL\b[^>]*>|<\/DL>|<DT>\s*<H3\b[^>]*>([\s\S]*?)<\/H3>|<DT>\s*<A\b([^>]*)>([\s\S]*?)<\/A>/gi;
    const hrefRe = /\bHREF\s*=\s*(?:"([^"]*)"|'([^']*)')/i;
    const existingUrls = new Set(this.bookmarks.map((bookmark) => bookmark.url));
    const added: BookmarkItem[] = [];
    const folderStack: Array<{ depth: number; name: string }> = [];
    let depth = 0;
    let match: RegExpExecArray | null;

    while ((match = tokenRe.exec(html)) !== null) {
      const token = match[0];
      if (/^<DL\b/i.test(token)) {
        depth += 1;
        continue;
      }
      if (/^<\/DL>/i.test(token)) {
        depth = Math.max(0, depth - 1);
        for (let idx = folderStack.length - 1; idx >= 0; idx -= 1) {
          if (folderStack[idx].depth >= depth) folderStack.splice(idx, 1);
        }
        continue;
      }
      if (match[1] !== undefined) {
        const name = decodeHtmlEntities(match[1].replace(/<[^>]+>/g, '')).trim().slice(0, 80);
        for (let idx = folderStack.length - 1; idx >= 0; idx -= 1) {
          if (folderStack[idx].depth >= depth) folderStack.splice(idx, 1);
        }
        if (name) folderStack.push({ depth, name });
        continue;
      }

      const hrefMatch = hrefRe.exec(match[2] ?? '');
      const url = decodeHtmlEntities(hrefMatch?.[1] ?? hrefMatch?.[2] ?? '').trim();
      const title = decodeHtmlEntities((match[3] ?? '').replace(/<[^>]+>/g, '')).trim();
      if (!isSafeNavigationUrl(url) || /^about:/i.test(url) || existingUrls.has(url)) continue;
      existingUrls.add(url);
      const folderName = folderStack.map((folder) => folder.name).join(' / ').slice(0, 80);
      const folderId = folderName ? this.createBookmarkFolder(folderName) : null;
      added.push({
        id: `bm-${randomUUID().slice(0, 8)}`,
        url,
        title: title || url,
        favicon: '',
        folderId,
        createdAt: Date.now()
      });
    }
    if (added.length > 0) {
      this.bookmarks = [...added, ...this.bookmarks];
      this.scheduleWrite(this.bookmarksPath, this.bookmarks);
    }
    return added.length;
  }

  getHistory(): HistoryEntry[] {
    return this.history;
  }

  recordHistory(entry: { url: string; title: string; favicon: string }): void {
    if (!isSafeNavigationUrl(entry.url) || /^about:/i.test(entry.url)) return;
    this.history = [
      {
        id: `hist-${randomUUID().slice(0, 8)}`,
        url: entry.url,
        title: entry.title.trim().slice(0, 512) || entry.url,
        favicon: sanitizeStoredFavicon(entry.favicon),
        visitedAt: Date.now(),
        visitCount: 1
      },
      ...this.history
    ].slice(0, 1000);
    this.scheduleWrite(this.historyPath, this.history);
  }

  updateHistoryMetadata(entry: { url: string; title?: string; favicon?: string }): void {
    const index = this.history.findIndex((historyItem) => historyItem.url === entry.url);
    if (index < 0) return;
    const previous = this.history[index];
    const title = entry.title?.trim().slice(0, 512) || previous.title;
    const favicon =
      entry.favicon !== undefined ? sanitizeStoredFavicon(entry.favicon) || previous.favicon : previous.favicon;
    if (title === previous.title && favicon === previous.favicon) return;
    this.history[index] = { ...previous, title, favicon };
    this.history = [...this.history];
    this.scheduleWrite(this.historyPath, this.history);
  }

  removeHistory(historyId: string): void {
    this.history = this.history.filter((h) => h.id !== historyId);
    this.scheduleWrite(this.historyPath, this.history);
  }

  removeHistoryByHost(hostname: string): void {
    const normalized = hostname.trim().toLowerCase();
    if (!normalized) return;
    this.history = this.history.filter((entry) => getHostname(entry.url) !== normalized);
    this.scheduleWrite(this.historyPath, this.history);
  }

  clearHistory(range: HistoryRange = 'all'): void {
    if (range === 'all') {
      this.history = [];
    } else {
      const durations: Record<Exclude<HistoryRange, 'all'>, number> = {
        hour: 60 * 60 * 1000,
        day: 24 * 60 * 60 * 1000,
        week: 7 * 24 * 60 * 60 * 1000,
        month: 30 * 24 * 60 * 60 * 1000
      };
      const duration = durations[range];
      if (!Number.isFinite(duration)) return;
      const cutoff = Date.now() - duration;
      this.history = this.history.filter((entry) => entry.visitedAt < cutoff);
    }
    this.scheduleWrite(this.historyPath, this.history);
  }

  exportBackupJson(): string {
    return JSON.stringify(
      {
        version: 1,
        exportedAt: new Date().toISOString(),
        settings: this.settings,
        essentials: this.essentials,
        transparentSites: this.transparentSites,
        siteZoom: this.siteZoom,
        bookmarkFolders: this.bookmarkFolders,
        bookmarks: this.bookmarks
      },
      null,
      2
    );
  }

  importBackupJson(rawJson: string): boolean {
    try {
      const parsed = JSON.parse(rawJson) as {
        settings?: unknown;
        essentials?: unknown;
        transparentSites?: unknown;
        siteZoom?: unknown;
        bookmarkFolders?: unknown;
        bookmarks?: unknown;
      };
      if (!parsed || typeof parsed !== 'object') return false;

      if (parsed.settings && typeof parsed.settings === 'object') {
        this.updateSettings(parsed.settings as Partial<BrowserSettings>);
      }
      if (Array.isArray(parsed.essentials)) {
        const cleanEss: EssentialItem[] = [];
        for (const e of parsed.essentials) {
          if (cleanEss.length >= 16) break;
          if (!e || typeof e !== 'object') continue;
          const item = e as Partial<EssentialItem>;
          if (
            typeof item.id !== 'string' ||
            !item.id.trim() ||
            typeof item.url !== 'string' ||
            !isSafeNavigationUrl(item.url) ||
            /^about:/i.test(item.url) ||
            typeof item.title !== 'string' ||
            typeof item.favicon !== 'string'
          ) {
            continue;
          }
          cleanEss.push({
            id: item.id.trim().slice(0, 64),
            url: item.url.trim().slice(0, 2048),
            title: item.title.trim().slice(0, 200) || item.url.trim().slice(0, 200),
            favicon: sanitizeStoredFavicon(item.favicon)
          });
        }
        if (cleanEss.length > 0) {
          this.setEssentials(cleanEss);
        }
      }
      if (parsed.transparentSites && typeof parsed.transparentSites === 'object') {
        this.transparentSites = sanitizeTransparentSites(parsed.transparentSites);
        this.scheduleWrite(this.transparentSitesPath, this.transparentSites);
      }
      if (parsed.siteZoom && typeof parsed.siteZoom === 'object') {
        this.siteZoom = sanitizeSiteZoom(parsed.siteZoom, this.settings.defaultZoomFactor);
        this.scheduleWrite(this.siteZoomPath, this.siteZoom);
      }
      if (Array.isArray(parsed.bookmarkFolders)) {
        this.bookmarkFolders = sanitizeBookmarkFolders(parsed.bookmarkFolders);
        this.scheduleWrite(this.bookmarkFoldersPath, this.bookmarkFolders);
      }
      if (Array.isArray(parsed.bookmarks)) {
        const folderIds = new Set(this.bookmarkFolders.map((folder) => folder.id));
        this.bookmarks = sanitizeBookmarks(parsed.bookmarks).map((bookmark) => ({
          ...bookmark,
          folderId: bookmark.folderId && folderIds.has(bookmark.folderId)
            ? bookmark.folderId
            : null
        }));
        this.scheduleWrite(this.bookmarksPath, this.bookmarks);
      }
      return true;
    } catch {
      return false;
    }
  }
}
