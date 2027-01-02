export interface TabState {
  id: string;
  url: string;
  title: string;
  favicon: string;
  isLoading: boolean;
  /** Lifecycle-based navigation progress (0–1), not a network time estimate. */
  loadingProgress: number;
  canGoBack: boolean;
  canGoForward: boolean;
  isAudioPlaying: boolean;
  isMediaPlaying: boolean;
  isMuted: boolean;
  isEssential: boolean;
  isTransparentSite: boolean;
  isAdblockWhitelisted: boolean;
  isSleeping: boolean;
  isBookmarked: boolean;
  zoomFactor: number;
  themeColor: string | null;
}

export interface EssentialItem {
  id: string;
  url: string;
  title: string;
  favicon: string;
}
