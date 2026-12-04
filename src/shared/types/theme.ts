export type BackdropMaterial = 'blur' | 'acrylic' | 'mica' | 'tabbed' | 'pure' | 'solid';

export type ColorScheme = 'system' | 'light' | 'dark';

export type LightVariant = 'crystal' | 'frost';

export type SidebarMode = 'expanded' | 'mini' | 'compact';

export type BackgroundLayerType = 'none' | 'mesh' | 'image' | 'video' | 'aurora';

export interface MeshBackgroundConfig {
  color1: string;
  color2: string;
  color3: string;
  angle: number;
}

export interface BackgroundConfig {
  type: BackgroundLayerType;
  opacity: number;
  blurPx: number;
  mediaPath: string;
  mediaFileName: string;
  mesh: MeshBackgroundConfig;
  auroraSpeed: number;
}

export interface ThemeConfig {
  colorScheme: ColorScheme;
  lightVariant: LightVariant;
  material: BackdropMaterial;
  glassOpacity: number;
  specularRim: number;
  customTint: string | null;
  chameleonEnabled: boolean;
  borderRadius: number;
  padding: number;
  sidebarWidth: number;
  background: BackgroundConfig;
}

export const DEFAULT_BACKGROUND: BackgroundConfig = {
  type: 'none',
  opacity: 0.55,
  blurPx: 0,
  mediaPath: '',
  mediaFileName: '',
  mesh: {
    color1: '#3b82f6',
    color2: '#6366f1',
    color3: '#0ea5e9',
    angle: 135
  },
  auroraSpeed: 0.7
};

export const DEFAULT_THEME: ThemeConfig = {
  colorScheme: 'system',
  lightVariant: 'crystal',
  material: 'acrylic',
  glassOpacity: 0.44,
  specularRim: 0.45,
  customTint: null,
  chameleonEnabled: true,
  borderRadius: 14,
  padding: 8,
  sidebarWidth: 232,
  background: { ...DEFAULT_BACKGROUND, mesh: { ...DEFAULT_BACKGROUND.mesh } }
};
