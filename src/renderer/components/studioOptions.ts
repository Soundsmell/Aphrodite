import { getUiCopy } from '@shared/i18n';
import type {
  AppLanguage,
  CommandDropdownDirection,
  CommandSuggestionOrder,
  ResolvedLanguage,
  SearchEngine
} from '@shared/types/settings';
import type {
  BackdropMaterial,
  ColorScheme,
  DockNewTabPosition,
  ScrollTopBarMode,
  SidebarMode,
  SidebarPosition,
  UiDensity
} from '@shared/types/theme';

export interface AccentSwatch {
  hex: string;
  label: string;
}

export const COLOR_SCHEMES: { id: ColorScheme; label: string }[] = [
  { id: 'system', label: '시스템' },
  { id: 'light', label: '라이트' },
  { id: 'dark', label: '다크' }
];

export const MATERIALS: { id: BackdropMaterial; label: string }[] = [
  { id: 'acrylic', label: 'Acrylic (가우시안)' },
  { id: 'mica', label: 'Mica' },
  { id: 'tabbed', label: 'Tabbed' },
  { id: 'solid', label: '단색' }
];

export const ACCENT_SWATCHES: AccentSwatch[] = [
  { hex: '#0a84ff', label: 'Blue' },
  { hex: '#5e5ce6', label: 'Indigo' },
  { hex: '#64d2ff', label: 'Teal' },
  { hex: '#30d158', label: 'Mint' },
  { hex: '#ff375f', label: 'Pink' },
  { hex: '#ff9f0a', label: 'Orange' },
  { hex: '#8e8e93', label: 'Graphite' }
];

export const SCROLL_TOPBAR_MODES: { id: ScrollTopBarMode; label: string }[] = [
  { id: 'dynamic-pill', label: '다이나믹 핸들' },
  { id: 'fixed', label: '항상 고정' }
];

export const COMMAND_DIRECTIONS: { id: CommandDropdownDirection; label: string }[] = [
  { id: 'down', label: '아래로' },
  { id: 'up', label: '위로' }
];

export const COMMAND_ORDERS: { id: CommandSuggestionOrder; label: string }[] = [
  { id: 'autocomplete-first', label: '자동완성 위' },
  { id: 'sites-first', label: '연동 사이트 위' }
];

export const DOCK_NEWTAB_POSITIONS: Array<{ id: DockNewTabPosition; label: string }> = [
  { id: 'top', label: '상단' },
  { id: 'bottom', label: '하단' }
];

export const SIDEBAR_MODES: { id: SidebarMode; label: string }[] = [
  { id: 'expanded', label: '플로팅 독 표시' },
  { id: 'compact', label: '자동 숨김' }
];

export const SIDEBAR_POSITIONS: { id: SidebarPosition; label: string }[] = [
  { id: 'left', label: '좌측' },
  { id: 'right', label: '우측' }
];

export const UI_DENSITIES: { id: UiDensity; label: string }[] = [
  { id: 'compact', label: '컴팩트' },
  { id: 'comfortable', label: '여유' }
];

export const CLOCK_FORMATS: { id: '24h' | '12h'; label: string }[] = [
  { id: '24h', label: '24시간' },
  { id: '12h', label: '12시간' }
];

export const SEARCH_ENGINES: { id: SearchEngine; label: string }[] = [
  { id: 'google', label: 'Google' },
  { id: 'naver', label: 'Naver' },
  { id: 'duckduckgo', label: 'DuckDuckGo' },
  { id: 'custom', label: '직접 입력' }
];

export interface LocalizedStudioOptions {
  colorSchemes: { id: ColorScheme; label: string }[];
  materials: { id: BackdropMaterial; label: string }[];
  scrollTopBarModes: { id: ScrollTopBarMode; label: string }[];
  commandDirections: { id: CommandDropdownDirection; label: string }[];
  commandOrders: { id: CommandSuggestionOrder; label: string }[];
  dockNewTabPositions: Array<{ id: DockNewTabPosition; label: string }>;
  sidebarModes: { id: SidebarMode; label: string }[];
  sidebarPositions: { id: SidebarPosition; label: string }[];
  uiDensities: { id: UiDensity; label: string }[];
  clockFormats: { id: '24h' | '12h'; label: string }[];
  searchEngines: { id: SearchEngine; label: string }[];
  languageOptions: { id: AppLanguage; label: string }[];
}

export function getStudioOptions(lang: ResolvedLanguage): LocalizedStudioOptions {
  const { studioOptions } = getUiCopy(lang);
  return {
    colorSchemes: (['system', 'light', 'dark'] as const).map((id) => ({
      id,
      label: studioOptions.colorSchemes[id]
    })),
    materials: (['acrylic', 'mica', 'tabbed', 'solid'] as const).map((id) => ({
      id,
      label: studioOptions.materials[id]
    })),
    scrollTopBarModes: (['dynamic-pill', 'fixed'] as const).map((id) => ({
      id,
      label: studioOptions.scrollTopBarModes[id]
    })),
    commandDirections: (['down', 'up'] as const).map((id) => ({
      id,
      label: studioOptions.commandDirections[id]
    })),
    commandOrders: (['autocomplete-first', 'sites-first'] as const).map((id) => ({
      id,
      label: studioOptions.commandOrders[id]
    })),
    dockNewTabPositions: (['top', 'bottom'] as const).map((id) => ({
      id,
      label: studioOptions.dockNewTabPositions[id]
    })),
    sidebarModes: (['expanded', 'compact'] as const).map((id) => ({
      id,
      label: studioOptions.sidebarModes[id]
    })),
    sidebarPositions: (['left', 'right'] as const).map((id) => ({
      id,
      label: studioOptions.sidebarPositions[id]
    })),
    uiDensities: (['compact', 'comfortable'] as const).map((id) => ({
      id,
      label: studioOptions.uiDensities[id]
    })),
    clockFormats: (['24h', '12h'] as const).map((id) => ({
      id,
      label: studioOptions.clockFormats[id]
    })),
    searchEngines: (['google', 'naver', 'duckduckgo', 'custom'] as const).map((id) => ({
      id,
      label: studioOptions.searchEngines[id]
    })),
    languageOptions: (['system', 'ko', 'en'] as const).map((id) => ({
      id,
      label: studioOptions.languageOptions[id]
    }))
  };
}

const DEFAULT_ACCENT_HEX = '#0a84ff';
const ACCENT_FG_DARK = '#08111f';
const ACCENT_FG_LIGHT = '#ffffff';

function normalizeHex(raw: string): string | null {
  const trimmed = raw.trim();
  const six = /^#?([0-9a-fA-F]{6})$/.exec(trimmed);
  if (six) return `#${six[1].toLowerCase()}`;
  const three = /^#?([0-9a-fA-F]{3})$/.exec(trimmed);
  if (three) {
    const [r, g, b] = three[1].toLowerCase();
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  return null;
}

function srgbToLinear(channel: number): number {
  const s = channel / 255;
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

/**
 * Computes crisp foreground ink (`#08111f` for bright accents like Teal/Mint/Orange,
 * `#ffffff` for Apple Blue/Indigo/Pink/Graphite) using sRGB relative luminance.
 */
export function computeAccentForeground(hex: string): string {
  const normalized = normalizeHex(hex);
  if (!normalized) return ACCENT_FG_LIGHT;

  const r = parseInt(normalized.slice(1, 3), 16);
  const g = parseInt(normalized.slice(3, 5), 16);
  const b = parseInt(normalized.slice(5, 7), 16);
  const luminance =
    0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);

  return luminance > 0.32 ? ACCENT_FG_DARK : ACCENT_FG_LIGHT;
}

export function buildAccentCssVars(hex: string): string {
  const normalized = normalizeHex(hex) ?? DEFAULT_ACCENT_HEX;
  const fg = computeAccentForeground(normalized);
  return `--user-accent: ${normalized}; --user-accent-fg: ${fg}`;
}
