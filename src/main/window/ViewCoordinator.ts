import { join } from 'node:path';
import { systemPreferences, WebContentsView, type BrowserWindow } from 'electron';
import type { BrowserSettings, OverlayMode } from '@shared/types/settings';
import { MOTION_PRESETS } from '@shared/utils/motion';
import { getRendererEntry } from './WindowManager';

const TOP_BAR_HEIGHT = 40;
const MINI_SIDEBAR_WIDTH = 52;
const COMPACT_HOTZONE_WIDTH = 6;
const SPRING_DT = 1 / 60;
const SPRING_FRAME_MS = 16;
const OVERLAY_EXIT_MS = 125;

type BorderRadiusCapableView = WebContentsView & {
  setBorderRadius?: (radius: number) => void;
};

interface SpringAxis {
  current: number;
  target: number;
  velocity: number;
}

function stepAxis(axis: SpringAxis, stiffness: number, damping: number): boolean {
  const force = (axis.target - axis.current) * stiffness;
  axis.velocity = (axis.velocity + force * SPRING_DT) * Math.exp(-damping * SPRING_DT);
  axis.current += axis.velocity * SPRING_DT;

  if (Math.abs(axis.target - axis.current) < 0.25 && Math.abs(axis.velocity) < 0.25) {
    axis.current = axis.target;
    axis.velocity = 0;
    return false;
  }
  return true;
}

export class ViewCoordinator {
  public readonly overlayView: WebContentsView;
  private activeTabView: WebContentsView | null = null;

  private initialized = false;
  private sidebarAxis: SpringAxis = { current: 232, target: 232, velocity: 0 };
  private topBarAxis: SpringAxis = { current: TOP_BAR_HEIGHT, target: TOP_BAR_HEIGHT, velocity: 0 };
  private paddingAxis: SpringAxis = { current: 8, target: 8, velocity: 0 };
  private radiusAxis: SpringAxis = { current: 14, target: 14, velocity: 0 };

  private springTimer: NodeJS.Timeout | null = null;
  private hideOverlayTimer: NodeJS.Timeout | null = null;
  private lastOverlayMode: OverlayMode = 'none';
  private isFullscreen = false;
  private compactHotzoneWidth = 0;
  private lastAppliedBoundsKey = '';
  private lastAppliedRadius = -1;

  private springStiffness: number = MOTION_PRESETS.gentle.nativeStiffness;
  private springDamping: number = MOTION_PRESETS.gentle.nativeDamping;
  private disposed = false;

  constructor(private readonly win: BrowserWindow) {
    this.overlayView = new WebContentsView({
      webPreferences: {
        preload: join(__dirname, '../preload/shell.cjs'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false
      }
    });
    this.overlayView.setBackgroundColor('#00000000');
    this.overlayView.setBounds({ x: 0, y: 0, width: 0, height: 0 });
    this.overlayView.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    this.overlayView.webContents.on('will-navigate', (event, url) => {
      const entry = getRendererEntry('overlay');
      const allowedPrefix =
        entry.type === 'url' ? entry.value : `file:///${entry.value.replace(/\\/g, '/')}`;
      if (!url.toLowerCase().startsWith(allowedPrefix.toLowerCase())) {
        event.preventDefault();
      }
    });
    this.win.contentView.addChildView(this.overlayView);

    this.win.on('closed', () => {
      this.dispose();
    });
  }

  detachTabView(view: WebContentsView): void {
    if (this.activeTabView === view) {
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
    this.stopSpringLoop();
    if (this.hideOverlayTimer) {
      clearTimeout(this.hideOverlayTimer);
      this.hideOverlayTimer = null;
    }
    this.activeTabView = null;
    const overlayWc = this.overlayView.webContents;
    if (!overlayWc.isDestroyed()) {
      overlayWc.removeAllListeners();
      try {
        overlayWc.close({ waitForBeforeUnload: false });
      } catch {
        // Ignore close errors during teardown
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

    this.activeTabView = view;
    this.lastAppliedBoundsKey = '';
    this.lastAppliedRadius = -1;

    if (view) {
      try {
        this.win.contentView.removeChildView(view);
      } catch {
        // Not yet attached
      }
      this.win.contentView.addChildView(view);
    }

    // Keep overlayView strictly topmost on the view tree.
    try {
      this.win.contentView.removeChildView(this.overlayView);
    } catch {
      // Ignore
    }
    this.win.contentView.addChildView(this.overlayView);

    this.layout(settings, overlayMode, isFullscreen);
  }

  previewSidebarWidth(width: number): void {
    if (this.win.isDestroyed()) return;
    this.sidebarAxis = { current: width, target: width, velocity: 0 };
    const [winW, winH] = this.win.getContentSize();
    this.applyTabBounds(winW, winH);
  }

  layout(
    settings: BrowserSettings,
    overlayMode: OverlayMode,
    isFullscreen = this.isFullscreen
  ): void {
    if (this.win.isDestroyed()) return;
    this.isFullscreen = isFullscreen;
    const motion = MOTION_PRESETS[settings.animationPreset];
    this.springStiffness = motion.nativeStiffness;
    this.springDamping = motion.nativeDamping;
    this.compactHotzoneWidth =
      settings.sidebarMode === 'compact' && !isFullscreen ? COMPACT_HOTZONE_WIDTH : 0;
    const [winW, winH] = this.win.getContentSize();

    const baseSidebarW =
      settings.sidebarMode === 'expanded'
        ? settings.theme.sidebarWidth
        : settings.sidebarMode === 'mini'
          ? MINI_SIDEBAR_WIDTH
          : 0;
    const targetSidebarW = isFullscreen ? 0 : baseSidebarW;
    const targetTopBarH = isFullscreen ? 0 : TOP_BAR_HEIGHT;
    const targetPad = isFullscreen ? 0 : settings.theme.padding;
    const targetRadius = isFullscreen ? 0 : settings.theme.borderRadius;

    const reducedMotion =
      systemPreferences.getAnimationSettings().prefersReducedMotion ||
      !settings.interfaceAnimationsEnabled;
    if (!this.initialized || reducedMotion) {
      this.initialized = true;
      this.sidebarAxis = { current: targetSidebarW, target: targetSidebarW, velocity: 0 };
      this.topBarAxis = { current: targetTopBarH, target: targetTopBarH, velocity: 0 };
      this.paddingAxis = { current: targetPad, target: targetPad, velocity: 0 };
      this.radiusAxis = { current: targetRadius, target: targetRadius, velocity: 0 };
      this.stopSpringLoop();
    } else {
      this.sidebarAxis.target = targetSidebarW;
      this.topBarAxis.target = targetTopBarH;
      this.paddingAxis.target = targetPad;
      this.radiusAxis.target = targetRadius;
    }

    this.applyTabBounds(winW, winH);
    if (!reducedMotion) {
      this.ensureSpringLoopIfNeeded();
    }

    if (overlayMode !== 'none') {
      if (this.hideOverlayTimer) {
        clearTimeout(this.hideOverlayTimer);
        this.hideOverlayTimer = null;
      }
      this.overlayView.setBounds({ x: 0, y: 0, width: winW, height: winH });
    } else if (this.lastOverlayMode !== 'none') {
      if (this.hideOverlayTimer) {
        clearTimeout(this.hideOverlayTimer);
      }
      this.hideOverlayTimer = setTimeout(() => {
        this.hideOverlayTimer = null;
        if (!this.win.isDestroyed() && this.lastOverlayMode === 'none') {
          this.overlayView.setBounds({ x: 0, y: 0, width: 0, height: 0 });
        }
      }, OVERLAY_EXIT_MS);
    } else if (!this.hideOverlayTimer) {
      this.overlayView.setBounds({ x: 0, y: 0, width: 0, height: 0 });
    }

    this.lastOverlayMode = overlayMode;
  }

  private applyTabBounds(winW: number, winH: number): void {
    if (!this.activeTabView) return;

    const sidebarW = Math.max(0, Math.round(this.sidebarAxis.current));
    const topBarH = Math.max(0, Math.round(this.topBarAxis.current));
    const pad = Math.max(0, Math.round(this.paddingAxis.current));
    const rawRadius = Math.max(0, Math.round(this.radiusAxis.current));
    const radius = pad === 0 ? 0 : rawRadius;

    // Keep the compact-mode mouse hotzone in the Shell even with zero padding;
    // otherwise the native tab view covers it and the drawer cannot open.
    const tabX = sidebarW + this.compactHotzoneWidth + pad;
    const tabY = topBarH + pad;
    const tabW = Math.max(0, winW - tabX - pad);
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
  }

  private ensureSpringLoopIfNeeded(): void {
    const needsTick =
      Math.abs(this.sidebarAxis.target - this.sidebarAxis.current) >= 0.25 ||
      Math.abs(this.topBarAxis.target - this.topBarAxis.current) >= 0.25 ||
      Math.abs(this.paddingAxis.target - this.paddingAxis.current) >= 0.25 ||
      Math.abs(this.radiusAxis.target - this.radiusAxis.current) >= 0.25;

    if (!needsTick || this.springTimer) return;

    this.springTimer = setInterval(() => {
      if (this.win.isDestroyed()) {
        this.stopSpringLoop();
        return;
      }

      const m1 = stepAxis(this.sidebarAxis, this.springStiffness, this.springDamping);
      const m2 = stepAxis(this.topBarAxis, this.springStiffness, this.springDamping);
      const m3 = stepAxis(this.paddingAxis, this.springStiffness, this.springDamping);
      const m4 = stepAxis(this.radiusAxis, this.springStiffness, this.springDamping);

      const [winW, winH] = this.win.getContentSize();
      this.applyTabBounds(winW, winH);

      if (!m1 && !m2 && !m3 && !m4) {
        this.stopSpringLoop();
      }
    }, SPRING_FRAME_MS);
  }

  private stopSpringLoop(): void {
    if (this.springTimer) {
      clearInterval(this.springTimer);
      this.springTimer = null;
    }
  }

  focusOverlay(): void {
    if (!this.overlayView.webContents.isDestroyed()) {
      this.overlayView.webContents.focus();
    }
  }

  focusActiveTabOrShell(): void {
    if (this.activeTabView && !this.activeTabView.webContents.isDestroyed()) {
      this.activeTabView.webContents.focus();
    } else if (!this.win.isDestroyed() && !this.win.webContents.isDestroyed()) {
      this.win.webContents.focus();
    }
  }
}
