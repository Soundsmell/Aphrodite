import type { SearchEngine } from '@shared/types/settings';
import type {
  BackdropMaterial,
  BackgroundLayerType,
  ColorScheme,
  LightVariant,
  MeshBackgroundConfig,
  SidebarMode,
  ThemeConfig
} from '@shared/types/theme';

export const COLOR_SCHEMES: { id: ColorScheme; label: string }[] = [
  { id: 'system', label: '시스템' },
  { id: 'light', label: '라이트' },
  { id: 'dark', label: '다크' }
];

export const LIGHT_VARIANTS: { id: LightVariant; label: string }[] = [
  { id: 'crystal', label: '크리스탈' },
  { id: 'frost', label: '프로스트' }
];

export const MATERIALS: { id: BackdropMaterial; label: string }[] = [
  { id: 'acrylic', label: 'Acrylic' },
  { id: 'mica', label: 'Mica' },
  { id: 'tabbed', label: 'Tabbed' },
  { id: 'pure', label: '순수 투명' },
  { id: 'blur', label: '블러' },
  { id: 'solid', label: '단색' }
];

export const TINT_SWATCHES = ['#3b82f6', '#6366f1', '#0ea5e9', '#10b981', '#e11d48'];

export const BACKGROUND_TYPES: { id: BackgroundLayerType; label: string }[] = [
  { id: 'none', label: '없음' },
  { id: 'mesh', label: '메시' },
  { id: 'image', label: '이미지' },
  { id: 'video', label: '비디오' },
  { id: 'aurora', label: '오로라' }
];

export const MESH_PRESETS: { label: string; mesh: MeshBackgroundConfig }[] = [
  { label: '안개', mesh: { color1: '#3b82f6', color2: '#6366f1', color3: '#0ea5e9', angle: 135 } },
  { label: '심해', mesh: { color1: '#0f172a', color2: '#1d4ed8', color3: '#0891b2', angle: 150 } },
  { label: '노을', mesh: { color1: '#be185d', color2: '#7c3aed', color3: '#ea580c', angle: 120 } },
  { label: '모노', mesh: { color1: '#334155', color2: '#475569', color3: '#1e293b', angle: 140 } }
];

export const SIDEBAR_MODES: { id: SidebarMode; label: string }[] = [
  { id: 'expanded', label: '펼침' },
  { id: 'mini', label: '미니 레일' },
  { id: 'compact', label: '자동 숨김' }
];

export const SEARCH_ENGINES: { id: SearchEngine; label: string }[] = [
  { id: 'google', label: 'Google' },
  { id: 'naver', label: 'Naver' },
  { id: 'duckduckgo', label: 'DuckDuckGo' },
  { id: 'custom', label: '직접 입력' }
];

export function patchThemeBackground(
  theme: ThemeConfig | undefined,
  partial: Record<string, unknown>
): void {
  if (!theme) return;
  void window.aphrodite.updateTheme({
    background: {
      ...theme.background,
      ...partial
    }
  });
}

export function patchThemeMesh(
  theme: ThemeConfig | undefined,
  partial: Partial<MeshBackgroundConfig>
): void {
  if (!theme) return;
  void window.aphrodite.updateTheme({
    background: {
      ...theme.background,
      mesh: {
        ...theme.background.mesh,
        ...partial
      }
    }
  });
}
