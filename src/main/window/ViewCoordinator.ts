import { join } from 'node:path';
import { systemPreferences, WebContentsView, type BrowserWindow } from 'electron';
import type { BrowserSettings, OverlayMode, TopBarScrollPhase } from '@shared/types/settings';
import type { SidebarPosition } from '@shared/types/theme';
import { getRendererEntry, isAllowedRendererUrl } from './WindowManager';

const TOP_BAR_HEIGHT_COMPACT = 40;
const TOP_BAR_HEIGHT_COMFORTABLE = 44;
const OVERLAY_EXIT_MS = 200;
const FLOATING_TOPBAR_EXIT_MS = 240;
const DOCK_EXIT_MS = 220;
const DOCK_IDLE_HIDE_MS = 2500;
const DOCK_GLIDE_OUT_MS = 360;
const DOCK_EDGE_SENSOR_W = 14;
const TAB_Y_ANIM_MS = 180;
const TAB_Y_TICK_MS = 16;

type BorderRadiusCapableView = WebContentsView & {
  setBorderRadius?: (radius: number) => void;
};

export class ViewCoordinator {
  public readonly dockView: WebContentsView;
  public readonly overlayView: WebContentsView;
  private activeTabView: WebContentsView | null = null;

  private currentTopBarH = TOP_BAR_HEIGHT_COMPACT;
  private currentPad = 6;
  private currentRadius = 15;
  private sidebarPosition: SidebarPosition = 'left';

  private topBarScrollPhase: TopBarScrollPhase = 'expanded';
  private dockHoverOpen = false;
  private dockEdgeRevealed = true;
  private dockPointerInside = false;
  private activeTabMediaPlaying = false;
  private dockTabCount = 0;
  private dockEssentialCount = 0;

  private hideOverlayTimer: NodeJS.Timeout | null = null;
  private hideDockTimer: NodeJS.Timeout | null = null;
  private dockIdleTimer: NodeJS.Timeout | null = null;
  private dockCollapseBoundsTimer: NodeJS.Timeout | null = null;
  private tabYAnimTimer: NodeJS.Timeout | null = null;
  private animatedTabY: number | null = null;
  private tabYAnimTarget: number | null = null;
  private lastOverlayMode: OverlayMode = 'none';
  private lastSettings: BrowserSettings | null = null;
  private isFullscreen = false;
  private lastAppliedBoundsKey = '';
  private lastAppliedRadius = -1;
  private lastOverlayBoundsKey = '0:0:0:0';
  private lastDockBoundsKey = '0:0:0:0';
  private disposed = false;

  constructor(
    private readonly win: BrowserWindow,
    private readonly onScrollPhaseChange?: () => void,
    private readonly onDockStateChange?: () => void
  ) {
    this.dockView = this.createChromeView();
    this.overlayView = this.createChromeView();
    // Add dockView before overlayView so overlayView stays strictly topmost.
    this.win.contentView.addChildView(this.dockView);
    this.win.contentView.addChildView(this.overlayView);

    this.win.on('resize', () => {
      this.stopTabYAnimation();
    });
    this.win.on('closed', () => {
      this.dispose();
    });
  }

  private createChromeView(): WebContentsView {
    const view = new WebContentsView({
      webPreferences: {
        preload: join(__dirname, '../preload/shell.cjs'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false
      }
    });
    view.setBackgroundColor('#00000000');
    view.setBounds({ x: 0, y: 0, width: 0, height: 0 });
    view.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    const guardOverlayNav = (event: Electron.Event, url: string) => {
      if (!isAllowedRendererUrl(url, getRendererEntry('overlay'))) {
        event.preventDefault();
      }
    };
    view.webContents.on('will-navigate', guardOverlayNav);
    view.webContents.on('will-redirect', guardOverlayNav);
    return view;
  }

  getTopBarScrollPhase(): TopBarScrollPhase {
    return this.topBarScrollPhase;
  }

  getDockHoverOpen(): boolean {
    return this.dockHoverOpen;
  }

  getDockEdgeRevealed(): boolean {
    return this.dockEdgeRevealed;
  }

  private isIdleAutoHideMode(settings: BrowserSettings): boolean {
    return settings.sidebarMode !== 'expanded' && this.dockTabCount > 0;
  }

  private canDockHideNow(settings: BrowserSettings): boolean {
    return this.dockTabCount > 0 && (settings.sidebarMode !== 'expanded' || this.activeTabMediaPlaying);
  }

  private isDockAllowedOverlayMode(overlayMode: OverlayMode): boolean {
    return (
      overlayMode === 'none' ||
      overlayMode === 'floating-topbar' ||
      overlayMode === 'floating-window-controls'
    );
  }

  private clearDockAutoHideTimers(): void {
    if (this.dockIdleTimer) {
      clearTimeout(this.dockIdleTimer);
      this.dockIdleTimer = null;
    }
    if (this.dockCollapseBoundsTimer) {
      clearTimeout(this.dockCollapseBoundsTimer);
      this.dockCollapseBoundsTimer = null;
    }
  }

  private scheduleDockIdleHide(): void {
    if (this.dockIdleTimer) {
      clearTimeout(this.dockIdleTimer);
      this.dockIdleTimer = null;
    }
    this.dockIdleTimer = setTimeout(() => {
      this.dockIdleTimer = null;
      this.beginDockAutoHide();
    }, DOCK_IDLE_HIDE_MS);
  }

  private beginDockAutoHide(): void {
    if (this.disposed || this.win.isDestroyed() || !this.lastSettings) return;
    this.clearDockAutoHideTimers();
    if (!this.canDockHideNow(this.lastSettings) || this.dockPointerInside) return;

    this.dockEdgeRevealed = false;
    this.dockHoverOpen = false;
    this.onDockStateChange?.();

    const delay = this.isReducedMotion(this.lastSettings) ? 0 : DOCK_GLIDE_OUT_MS;
    if (delay === 0) {
      const [winW, winH] = this.win.getContentSize();
      this.applyDockBounds(this.lastSettings, this.lastOverlayMode, winW, winH);
      return;
    }

    this.dockCollapseBoundsTimer = setTimeout(() => {
      this.dockCollapseBoundsTimer = null;
      if (!this.disposed && !this.win.isDestroyed() && this.lastSettings) {
        const [winW, winH] = this.win.getContentSize();
        this.applyDockBounds(this.lastSettings, this.lastOverlayMode, winW, winH);
      }
    }, delay);
  }

  setDockPointerInside(inside: boolean): void {
    if (inside) {
      this.clearDockAutoHideTimers();
      this.dockPointerInside = true;
      if (!this.dockEdgeRevealed) {
        this.dockEdgeRevealed = true;
        if (!this.disposed && !this.win.isDestroyed() && this.lastSettings) {
          const [winW, winH] = this.win.getContentSize();
          this.applyDockBounds(this.lastSettings, this.lastOverlayMode, winW, winH);
        }
        this.onDockStateChange?.();
      }
      return;
    }

    this.dockPointerInside = false;
    if (this.dockIdleTimer) {
      clearTimeout(this.dockIdleTimer);
      this.dockIdleTimer = null;
    }
    if (!this.disposed && !this.win.isDestroyed() && this.lastSettings) {
      if (this.activeTabMediaPlaying && this.canDockHideNow(this.lastSettings)) {
        this.beginDockAutoHide();
      } else if (this.isIdleAutoHideMode(this.lastSettings)) {
        this.scheduleDockIdleHide();
      }
    }
  }

  notifyActiveMediaPlaying(playing: boolean): void {
    this.activeTabMediaPlaying = playing;
    if (this.disposed || this.win.isDestroyed() || !this.lastSettings) return;

    if (playing) {
      if (
        !this.dockPointerInside &&
        this.canDockHideNow(this.lastSettings) &&
        this.dockEdgeRevealed
      ) {
        if (this.dockIdleTimer) {
          clearTimeout(this.dockIdleTimer);
          this.dockIdleTimer = null;
        }
        this.beginDockAutoHide();
      }
      return;
    }

    if (!this.canDockHideNow(this.lastSettings)) {
      this.clearDockAutoHideTimers();
      if (!this.dockEdgeRevealed) {
        this.dockEdgeRevealed = true;
        const [winW, winH] = this.win.getContentSize();
        this.applyDockBounds(this.lastSettings, this.lastOverlayMode, winW, winH);
        this.onDockStateChange?.();
      }
    }
  }

  peekDockBriefly(): void {
    this.clearDockAutoHideTimers();
    if (!this.dockEdgeRevealed) {
      this.dockEdgeRevealed = true;
      if (!this.disposed && !this.win.isDestroyed() && this.lastSettings) {
        const [winW, winH] = this.win.getContentSize();
        this.applyDockBounds(this.lastSettings, this.lastOverlayMode, winW, winH);
      }
      this.onDockStateChange?.();
    }
    if (
      !this.activeTabMediaPlaying &&
      !this.dockPointerInside &&
      !this.disposed &&
      !this.win.isDestroyed() &&
      this.lastSettings &&
      this.isIdleAutoHideMode(this.lastSettings)
    ) {
      this.scheduleDockIdleHide();
    }
  }

  setDockHoverOpen(open: boolean): void {
    if (this.dockHoverOpen === open) return;
    this.dockHoverOpen = open;
    if (this.hideDockTimer) {
      clearTimeout(this.hideDockTimer);
      this.hideDockTimer = null;
    }
    if (this.disposed || this.win.isDestroyed() || !this.lastSettings) return;

    const settings = this.lastSettings;
    if (!open && !this.isReducedMotion(settings)) {
      this.hideDockTimer = setTimeout(() => {
        this.hideDockTimer = null;
        if (!this.disposed && !this.win.isDestroyed() && this.lastSettings) {
          const [winW, winH] = this.win.getContentSize();
          this.applyDockBounds(this.lastSettings, this.lastOverlayMode, winW, winH);
        }
      }, DOCK_EXIT_MS);
      return;
    }

    const [winW, winH] = this.win.getContentSize();
    this.applyDockBounds(settings, this.lastOverlayMode, winW, winH);
  }

  setDockItemCounts(tabs: number, essentials: number): void {
    const nextTabs = Math.max(0, Math.round(tabs));
    const nextEssentials = Math.max(0, Math.round(essentials));
    if (this.dockTabCount === nextTabs && this.dockEssentialCount === nextEssentials) return;
    this.dockTabCount = nextTabs;
    this.dockEssentialCount = nextEssentials;
    if (!this.disposed && !this.win.isDestroyed() && this.lastSettings) {
      if (!this.canDockHideNow(this.lastSettings)) {
        this.clearDockAutoHideTimers();
        if (!this.dockEdgeRevealed) {
          this.dockEdgeRevealed = true;
          this.onDockStateChange?.();
        }
      } else if (
        this.dockEdgeRevealed &&
        !this.dockPointerInside &&
        !this.dockIdleTimer &&
        !this.dockCollapseBoundsTimer
      ) {
        if (this.activeTabMediaPlaying) {
          this.beginDockAutoHide();
        } else if (this.isIdleAutoHideMode(this.lastSettings)) {
          this.scheduleDockIdleHide();
        }
      }
      const [winW, winH] = this.win.getContentSize();
      this.applyDockBounds(this.lastSettings, this.lastOverlayMode, winW, winH);
    }
  }

  getDockBounds(): Electron.Rectangle {
    if (this.win.isDestroyed() || !this.lastSettings) {
      return { x: 0, y: 0, width: 0, height: 0 };
    }
    const [winW, winH] = this.win.getContentSize();
    return this.computeDockBounds(this.lastSettings, this.lastOverlayMode, this.isFullscreen, winW, winH);
  }

  isDockVisible(): boolean {
    if (this.disposed || this.win.isDestroyed() || !this.lastSettings) return false;
    const rect = this.getDockBounds();
    return rect.width > 0 && rect.height > 0;
  }

  setScrollCollapsed(collapsed: boolean, settings: BrowserSettings): void {
    if (this.disposed || this.win.isDestroyed()) return;
    this.lastSettings = settings;
    const mode = settings.theme.scrollTopBarMode;
    if (!this.activeTabView || this.isFullscreen || mode === 'fixed') {
      this.resetScrollPhase(settings);
      return;
    }

    const prevPhase = this.topBarScrollPhase;
    this.topBarScrollPhase = collapsed ? 'hover-lip' : 'expanded';

    this.layout(settings, this.lastOverlayMode, this.isFullscreen);
    if (prevPhase !== this.topBarScrollPhase) {
      this.onScrollPhaseChange?.();
    }
  }

  resetScrollPhase(settings: BrowserSettings): void {
    this.lastSettings = settings;
    const prevPhase = this.topBarScrollPhase;
    this.topBarScrollPhase = 'expanded';
    if (prevPhase !== 'expanded' && !this.disposed && !this.win.isDestroyed()) {
      this.layout(settings, this.lastOverlayMode, this.isFullscreen);
      this.onScrollPhaseChange?.();
    }
  }

  detachTabView(view: WebContentsView): void {
    if (this.activeTabView === view) {
      this.stopTabYAnimation();
      this.activeTabView = null;
    }
    if (!this.win.isDestroyed()) {
      try {
        this.win.contentView.removeChildView(view);
      } catch {
        // Ignore if already detached
      }
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.hideOverlayTimer) {
      clearTimeout(this.hideOverlayTimer);
      this.hideOverlayTimer = null;
    }
    if (this.hideDockTimer) {
      clearTimeout(this.hideDockTimer);
      this.hideDockTimer = null;
    }
    this.clearDockAutoHideTimers();
    this.stopTabYAnimation();
    this.activeTabView = null;
    for (const view of [this.overlayView, this.dockView]) {
      const wc = view.webContents;
      if (!wc.isDestroyed()) {
        wc.removeAllListeners();
        try {
          wc.close({ waitForBeforeUnload: false });
        } catch {
          // Ignore close errors during teardown
        }
      }
    }
  }

  async loadOverlay(): Promise<void> {
    const target = getRendererEntry('overlay');
    if (target.type === 'url') {
      await this.overlayView.webContents.loadURL(target.value);
    } else {
      await this.overlayView.webContents.loadFile(target.value);
    }
  }

  async loadDock(): Promise<void> {
    const target = getRendererEntry('overlay');
    if (target.type === 'url') {
      const sep = target.value.includes('?') ? '&' : '?';
      await this.dockView.webContents.loadURL(`${target.value}${sep}surface=dock`);
    } else {
      await this.dockView.webContents.loadFile(target.value, { search: 'surface=dock' });
    }
  }

  setActiveTabView(
    view: WebContentsView | null,
    settings: BrowserSettings,
    overlayMode: OverlayMode,
    isFullscreen = this.isFullscreen
  ): void {
    if (this.activeTabView && this.activeTabView !== view) {
      try {
        this.win.contentView.removeChildView(this.activeTabView);
      } catch {
        // Ignore if already removed
      }
    }

    this.stopTabYAnimation();
    this.activeTabView = view;
    this.lastAppliedBoundsKey = '';
    this.lastAppliedRadius = -1;

    // Insert the tab view at index 0 so overlayView stays strictly topmost
    // without ever detaching or tearing down its compositor surface.
    if (view) {
      try {
        this.win.contentView.removeChildView(view);
      } catch {
        // Not yet attached
      }
      this.win.contentView.addChildView(view, 0);
    }

    this.layout(settings, overlayMode, isFullscreen);
  }

  previewSidebarWidth(_width: number): void {
    // Floating dock overlays the page with zero reserved gutter.
  }

  layout(
    settings: BrowserSettings,
    overlayMode: OverlayMode,
    isFullscreen = this.isFullscreen,
    itemCount?: { tabs: number; essentials: number }
  ): void {
    if (this.win.isDestroyed()) return;
    this.lastSettings = settings;
    this.isFullscreen = isFullscreen;
    if (itemCount) {
      this.dockTabCount = Math.max(0, Math.round(itemCount.tabs));
      this.dockEssentialCount = Math.max(0, Math.round(itemCount.essentials));
    }

    if (
      this.topBarScrollPhase !== 'expanded' &&
      (isFullscreen || !this.activeTabView || settings.theme.scrollTopBarMode === 'fixed')
    ) {
      this.topBarScrollPhase = 'expanded';
    }

    const isCompactDensity = settings.theme.uiDensity === 'compact';
    const topBarH = isCompactDensity ? TOP_BAR_HEIGHT_COMPACT : TOP_BAR_HEIGHT_COMFORTABLE;

    this.sidebarPosition = settings.theme.sidebarPosition === 'right' ? 'right' : 'left';
    this.currentTopBarH = isFullscreen ? 0 : topBarH;
    this.currentPad = isFullscreen ? 0 : settings.theme.padding;
    this.currentRadius = isFullscreen ? 0 : settings.theme.borderRadius;

    const reducedMotion = this.isReducedMotion(settings);

    if (isFullscreen || !this.isDockAllowedOverlayMode(overlayMode)) {
      if (this.hideDockTimer) {
        clearTimeout(this.hideDockTimer);
        this.hideDockTimer = null;
      }
      this.dockHoverOpen = false;
    }

    if (!this.canDockHideNow(settings)) {
      this.clearDockAutoHideTimers();
      if (!this.dockEdgeRevealed) {
        this.dockEdgeRevealed = true;
        this.onDockStateChange?.();
      }
    } else if (
      this.dockEdgeRevealed &&
      !this.dockPointerInside &&
      !this.dockIdleTimer &&
      !this.dockCollapseBoundsTimer
    ) {
      if (this.activeTabMediaPlaying) {
        this.beginDockAutoHide();
      } else if (this.isIdleAutoHideMode(settings)) {
        this.scheduleDockIdleHide();
      }
    }

    const [winW, winH] = this.win.getContentSize();
    this.applyTabBounds(winW, winH, reducedMotion);
    this.applyDockBounds(settings, overlayMode, winW, winH);

    if (overlayMode !== 'none') {
      if (this.hideOverlayTimer) {
        clearTimeout(this.hideOverlayTimer);
        this.hideOverlayTimer = null;
      }
      this.applyOverlayBoundsForMode(overlayMode, winW, winH);
    } else if (this.lastOverlayMode !== 'none') {
      if (this.hideOverlayTimer) {
        clearTimeout(this.hideOverlayTimer);
        this.hideOverlayTimer = null;
      }
      const exitDelayMs = reducedMotion
        ? 0
        : this.lastOverlayMode === 'floating-topbar' ||
            this.lastOverlayMode === 'floating-window-controls'
          ? FLOATING_TOPBAR_EXIT_MS
          : OVERLAY_EXIT_MS;
      if (exitDelayMs === 0) {
        this.applyOverlayBoundsForMode('none', winW, winH);
      } else {
        this.hideOverlayTimer = setTimeout(() => {
          this.hideOverlayTimer = null;
          if (!this.disposed && !this.win.isDestroyed() && this.lastOverlayMode === 'none') {
            const [curW, curH] = this.win.getContentSize();
            this.applyOverlayBoundsForMode('none', curW, curH);
          }
        }, exitDelayMs);
      }
    } else if (!this.hideOverlayTimer) {
      this.applyOverlayBoundsForMode('none', winW, winH);
    }

    this.lastOverlayMode = overlayMode;
  }

  private getStageMetrics(winW: number): { stageLeft: number; stageW: number; pad: number } {
    const pad = Math.max(0, Math.round(this.currentPad));
    const stageLeft = pad;
    const stageW = Math.max(0, winW - pad * 2);
    return { stageLeft, stageW, pad };
  }

  private computeDockBounds(
    settings: BrowserSettings,
    overlayMode: OverlayMode,
    isFullscreen: boolean,
    winW: number,
    winH: number
  ): Electron.Rectangle {
    if (isFullscreen || !this.isDockAllowedOverlayMode(overlayMode)) {
      return { x: 0, y: 0, width: 0, height: 0 };
    }

    const pad = Math.max(0, Math.round(settings.theme.padding));
    const edgeOffset = pad + 6;
    const itemCount = this.dockTabCount + this.dockEssentialCount;
    const capsuleH = 8 + (1 + itemCount) * 48;
    const rawNaturalH = capsuleH + 48;
    const even = (n: number) => Math.ceil(n / 2) * 2;
    const isExpandedStage = this.dockHoverOpen || this.hideDockTimer !== null;
    const isEdgeSensor =
      this.canDockHideNow(settings) && !this.dockEdgeRevealed && !this.dockCollapseBoundsTimer;
    const width = isEdgeSensor
      ? DOCK_EDGE_SENSOR_W
      : isExpandedStage
        ? edgeOffset + 360
        : edgeOffset + 96;
    const tabTop =
      this.animatedTabY ??
      (this.topBarScrollPhase !== 'expanded' && !isFullscreen
        ? pad
        : Math.max(0, Math.round(this.currentTopBarH)) + pad);
    const availH = Math.max(96, winH - tabTop - pad);
    const height = even(Math.min(Math.max(96, availH - 24), Math.max(320, rawNaturalH)));
    const x = this.sidebarPosition === 'right' ? Math.max(0, winW - width) : 0;
    const y = Math.round(tabTop + Math.max(0, (availH - height) / 2));
    return { x, y, width, height };
  }

  private applyDockBounds(
    settings: BrowserSettings,
    overlayMode: OverlayMode,
    winW: number,
    winH: number
  ): void {
    const rect = this.computeDockBounds(settings, overlayMode, this.isFullscreen, winW, winH);
    const key = `${rect.x}:${rect.y}:${rect.width}:${rect.height}`;
    if (this.lastDockBoundsKey === key) return;
    this.lastDockBoundsKey = key;
    this.dockView.setBounds(rect);
  }

  private applyOverlayBoundsForMode(overlayMode: OverlayMode, winW: number, winH: number): void {
    if (overlayMode === 'floating-topbar') {
      this.setOverlayBoundsIfChanged(0, 0, winW, 96);
      return;
    }

    if (overlayMode === 'floating-window-controls') {
      this.setOverlayBoundsIfChanged(0, 0, winW, 92);
      return;
    }

    if (overlayMode !== 'none') {
      this.setOverlayBoundsIfChanged(0, 0, winW, winH);
      return;
    }

    if (this.isFullscreen) {
      this.setOverlayBoundsIfChanged(0, 0, 0, 0);
      return;
    }

    if (this.topBarScrollPhase !== 'expanded' && this.activeTabView) {
      const hoverTriggerH = Math.max(10, Math.round(this.currentPad) + 6);
      this.setOverlayBoundsIfChanged(0, 0, winW, hoverTriggerH);
      return;
    }

    if (!this.activeTabView) {
      const x = Math.max(0, winW - 2);
      const y = Math.max(0, winH - 2);
      this.setOverlayBoundsIfChanged(x, y, 2, 2);
      return;
    }

    this.setOverlayBoundsIfChanged(0, 0, 0, 0);
  }

  private setOverlayBoundsIfChanged(x: number, y: number, width: number, height: number): void {
    const key = `${x}:${y}:${width}:${height}`;
    if (this.lastOverlayBoundsKey === key) return;
    this.lastOverlayBoundsKey = key;
    this.overlayView.setBounds({ x, y, width, height });
  }

  private isReducedMotion(settings: BrowserSettings | null): boolean {
    return (
      systemPreferences.getAnimationSettings().prefersReducedMotion ||
      (settings ? !settings.interfaceAnimationsEnabled : false)
    );
  }

  private stopTabYAnimation(): void {
    if (this.tabYAnimTimer) {
      clearInterval(this.tabYAnimTimer);
      this.tabYAnimTimer = null;
    }
    this.tabYAnimTarget = null;
    this.animatedTabY = null;
  }

  private setTabBoundsWithY(winW: number, winH: number, tabY: number): void {
    if (!this.activeTabView) return;

    const rawRadius = Math.max(0, Math.round(this.currentRadius));
    const { stageLeft, stageW, pad } = this.getStageMetrics(winW);
    const radius = pad === 0 ? 0 : rawRadius;

    const tabX = stageLeft;
    const tabW = stageW;
    const tabH = Math.max(0, winH - tabY - pad);

    const key = `${tabX}:${tabY}:${tabW}:${tabH}`;
    if (this.lastAppliedBoundsKey !== key) {
      this.lastAppliedBoundsKey = key;
      this.activeTabView.setBounds({ x: tabX, y: tabY, width: tabW, height: tabH });
    }
    if (this.lastAppliedRadius !== radius) {
      this.lastAppliedRadius = radius;
      (this.activeTabView as BorderRadiusCapableView).setBorderRadius?.(radius);
    }
    if (this.lastSettings) {
      this.applyDockBounds(this.lastSettings, this.lastOverlayMode, winW, winH);
    }
  }

  private applyTabBounds(winW: number, winH: number, reducedMotion: boolean): void {
    if (!this.activeTabView) return;

    const topBarH = Math.max(0, Math.round(this.currentTopBarH));
    const { pad } = this.getStageMetrics(winW);

    // When the top bar is collapsed into a micro-pill or hover-lip, expand the
    // webview upward to reclaim the vertical chrome height.
    const targetTabY =
      this.topBarScrollPhase !== 'expanded' && !this.isFullscreen ? pad : topBarH + pad;

    if (reducedMotion || this.isFullscreen || this.animatedTabY === null) {
      this.stopTabYAnimation();
      this.animatedTabY = targetTabY;
      this.setTabBoundsWithY(winW, winH, targetTabY);
      return;
    }

    if (this.tabYAnimTimer && this.tabYAnimTarget === targetTabY) {
      this.setTabBoundsWithY(winW, winH, this.animatedTabY);
      return;
    }

    if (this.animatedTabY === targetTabY) {
      if (this.tabYAnimTimer) {
        clearInterval(this.tabYAnimTimer);
        this.tabYAnimTimer = null;
        this.tabYAnimTarget = null;
      }
      this.setTabBoundsWithY(winW, winH, targetTabY);
      return;
    }

    if (this.tabYAnimTimer) {
      clearInterval(this.tabYAnimTimer);
      this.tabYAnimTimer = null;
    }

    const startY = this.animatedTabY;
    const startTime = performance.now();
    this.tabYAnimTarget = targetTabY;

    this.setTabBoundsWithY(winW, winH, startY);

    this.tabYAnimTimer = setInterval(() => {
      if (this.disposed || this.win.isDestroyed() || !this.activeTabView) {
        this.stopTabYAnimation();
        return;
      }
      const elapsed = performance.now() - startTime;
      const t = Math.min(1, elapsed / TAB_Y_ANIM_MS);
      const eased = 1 - Math.pow(1 - t, 3);
      const nextY = Math.round(startY + (targetTabY - startY) * eased);
      this.animatedTabY = nextY;

      const [curW, curH] = this.win.getContentSize();
      this.setTabBoundsWithY(curW, curH, nextY);

      if (t >= 1) {
        if (this.tabYAnimTimer) {
          clearInterval(this.tabYAnimTimer);
          this.tabYAnimTimer = null;
        }
        this.tabYAnimTarget = null;
        this.animatedTabY = targetTabY;
      }
    }, TAB_Y_TICK_MS);
  }

  focusOverlay(): void {
    if (!this.overlayView.webContents.isDestroyed()) {
      this.overlayView.webContents.focus();
    }
  }

  focusActiveTabOrShell(): void {
    if (this.activeTabView && !this.activeTabView.webContents.isDestroyed()) {
      this.activeTabView.webContents.focus();
    } else if (!this.overlayView.webContents.isDestroyed()) {
      this.overlayView.webContents.focus();
    } else if (!this.win.isDestroyed() && !this.win.webContents.isDestroyed()) {
      this.win.webContents.focus();
    }
  }
}
