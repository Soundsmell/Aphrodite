export type BackdropMaterial = 'acrylic' | 'mica' | 'tabbed' | 'solid';

export type ScrollTopBarMode = 'dynamic-pill' | 'always-pill' | 'fixed';

export type ColorScheme = 'system' | 'light' | 'dark';

export type SidebarMode = 'expanded' | 'mini' | 'compact';

export type SidebarPosition = 'left' | 'right';

export type DockNewTabPosition = 'top' | 'bottom';

export type UiDensity = 'compact' | 'comfortable';

export interface ThemeConfig {
  colorScheme: ColorScheme;
  material: BackdropMaterial;
  glassOpacity: number;
  accentColor: string;
  sidebarPosition: SidebarPosition;
  dockNewTabPosition: DockNewTabPosition;
  uiDensity: UiDensity;
  borderRadius: number;
  padding: number;
  sidebarWidth: number;
  scrollTopBarMode: ScrollTopBarMode;
}

export const DEFAULT_THEME: ThemeConfig = {
  colorScheme: 'dark',
  material: 'acrylic',
  glassOpacity: 0.78,
  accentColor: '#0a84ff',
  sidebarPosition: 'left',
  dockNewTabPosition: 'top',
  uiDensity: 'compact',
  borderRadius: 15,
  padding: 6,
  sidebarWidth: 236,
  scrollTopBarMode: 'dynamic-pill'
};
