import fs from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { app, BrowserWindow, screen, type Rectangle } from 'electron';
import type { BackdropMaterial } from '@shared/types/theme';
import { applyWin32WindowBackdrop, startWin32NativeWindowDrag } from './Win32Blur';

function resolveWindowBackgroundColor(material: BackdropMaterial, isDark: boolean): string {
  if (material === 'solid') {
    return isDark ? '#1c1c1e' : '#f5f5f7';
  }
  return '#00000000';
}

function resolveAppIconPath(): string | undefined {
  const candidate = app.isPackaged
    ? join(process.resourcesPath, 'icon.ico')
    : join(app.getAppPath(), 'resources', 'icon.ico');
  return fs.existsSync(candidate) ? candidate : undefined;
}

export function getRendererEntry(subpath: 'shell' | 'overlay'): {
  type: 'url' | 'file';
  value: string;
} {
  const devBase = !app.isPackaged ? process.env['ELECTRON_RENDERER_URL'] : undefined;
  if (devBase) {
    try {
      const parsed = new URL(devBase);
      if (
        parsed.protocol === 'http:' &&
        (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
      ) {
        const base = devBase.replace(/\/+$/, '');
        return { type: 'url', value: `${base}/${subpath}/index.html` };
      }
    } catch {
      // Ignore invalid dev URL
    }
  }
  return {
    type: 'file',
    value: join(__dirname, '../renderer', subpath, 'index.html')
  };
}

export function isAllowedRendererUrl(
  rawUrl: string,
  entry: { type: 'url' | 'file'; value: string }
): boolean {
  try {
    const candidate = new URL(rawUrl);
    if (entry.type === 'url') {
      const expected = new URL(entry.value);
      return (
        candidate.protocol === expected.protocol &&
        candidate.host === expected.host &&
        candidate.pathname === expected.pathname
      );
    }
    const expected = pathToFileURL(entry.value);
    const norm = (p: string) =>
      process.platform === 'win32' ? decodeURIComponent(p).toLowerCase() : decodeURIComponent(p);
    return candidate.protocol === 'file:' && norm(candidate.pathname) === norm(expected.pathname);
  } catch {
    return false;
  }
}

export class WindowManager {
  public readonly win: BrowserWindow;
  private restoreBounds: Rectangle | null = null;
  private customMaximized = false;
  private isFocused = true;
  private isMinimizedState = false;
  private isHtmlFullscreen = false;
  private isBrowserFullscreen = false;
  private preFullscreenBounds: Rectangle | null = null;
  private preFullscreenMaximized = false;
  private currentMaterial: BackdropMaterial;
  private currentDark: boolean;
  private appliedBackdropKey = '';

  constructor(
    initialMaterial: BackdropMaterial,
    initialDark: boolean,
    private readonly onWindowStateChange: () => void,
    private readonly onResize: () => void
  ) {
    this.currentMaterial = initialMaterial;
    this.currentDark = initialDark;

    this.win = new BrowserWindow({
      width: 1360,
      height: 880,
      minWidth: 720,
      minHeight: 500,
      frame: false,
      transparent: false,
      backgroundColor: resolveWindowBackgroundColor(initialMaterial, initialDark),
      icon: resolveAppIconPath(),
      show: false,
      webPreferences: {
        preload: join(__dirname, '../preload/shell.cjs'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false
      }
    });

    this.win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    const guardShellNav = (event: Electron.Event, url: string) => {
      if (!isAllowedRendererUrl(url, getRendererEntry('shell'))) {
        event.preventDefault();
      }
    };
    this.win.webContents.on('will-navigate', guardShellNav);
    this.win.webContents.on('will-redirect', guardShellNav);

    this.restoreBounds = this.win.getBounds();
    this.applyBackdrop(initialMaterial, initialDark, true);

    this.win.on('show', () => {
      this.isFocused = this.win.isFocused();
      this.isMinimizedState = this.win.isMinimized();
      this.applyBackdrop(this.currentMaterial, this.currentDark, false);
      this.onWindowStateChange();
    });

    this.win.on('focus', () => {
      if (!this.isFocused) {
        this.isFocused = true;
        this.onWindowStateChange();
      }
    });

    this.win.on('blur', () => {
      if (this.isFocused) {
        this.isFocused = false;
        this.onWindowStateChange();
      }
    });

    this.win.on('minimize', () => {
      if (!this.isMinimizedState) {
        this.isMinimizedState = true;
        this.onWindowStateChange();
      }
    });

    this.win.on('restore', () => {
      if (this.isMinimizedState) {
        this.isMinimizedState = false;
        this.onWindowStateChange();
      }
    });

    this.win.on('enter-html-full-screen', () => {
      this.isHtmlFullscreen = true;
      this.onResize();
      this.onWindowStateChange();
    });

    this.win.on('leave-html-full-screen', () => {
      this.isHtmlFullscreen = false;
      this.onResize();
      this.onWindowStateChange();
    });

    this.win.on('maximize', () => {
      // Intercept native Win32 double-click / Snap maximize to keep custom workArea state synced
      if (!this.customMaximized) {
        this.customMaximized = true;
        this.applyBackdrop(this.currentMaterial, this.currentDark, true);
        this.onResize();
        this.onWindowStateChange();
      }
    });

    this.win.on('unmaximize', () => {
      if (this.customMaximized) {
        this.customMaximized = false;
        this.applyBackdrop(this.currentMaterial, this.currentDark, true);
        this.onResize();
        this.onWindowStateChange();
      }
    });

    this.win.on('resize', () => {
      if (
        !this.customMaximized &&
        !this.isBrowserFullscreen &&
        !this.win.isMaximized() &&
        !this.win.isMinimized()
      ) {
        this.restoreBounds = this.win.getBounds();
      }
      this.onResize();
    });

    this.win.on('move', () => {
      if (this.isBrowserFullscreen) return;
      if (!this.customMaximized && !this.win.isMaximized() && !this.win.isMinimized()) {
        this.restoreBounds = this.win.getBounds();
        return;
      }
      if (this.customMaximized && !this.win.isMaximized()) {
        const current = this.win.getBounds();
        const display = screen.getDisplayMatching(current);
        const area = display.workArea;
        if (
          Math.abs(current.width - area.width) > 12 ||
          Math.abs(current.height - area.height) > 12
        ) {
          this.customMaximized = false;
          this.applyBackdrop(this.currentMaterial, this.currentDark, true);
          this.onWindowStateChange();
        }
      }
    });

  }

  private applyWindowBounds(target: Rectangle): void {
    if (this.win.isDestroyed()) return;
    this.win.setBounds(target);
    this.applyBackdrop(this.currentMaterial, this.currentDark, true);
    this.onResize();
    this.onWindowStateChange();
  }

  applyBackdrop(material: BackdropMaterial, isDark: boolean, force = false): void {
    const colorChanged = isDark !== this.currentDark || material !== this.currentMaterial;
    this.currentMaterial = material;
    this.currentDark = isDark;
    if (colorChanged && !this.win.isDestroyed()) {
      this.win.setBackgroundColor(resolveWindowBackgroundColor(material, isDark));
    }
    const roundFree = this.customMaximized || this.isBrowserFullscreen;
    const key = `${material}:${isDark ? 1 : 0}:${roundFree ? 1 : 0}`;
    if (!force && this.appliedBackdropKey === key) return;
    this.appliedBackdropKey = key;
    applyWin32WindowBackdrop(this.win, material, isDark, roundFree);
  }

  isMaximized(): boolean {
    return this.customMaximized || (!this.win.isDestroyed() && this.win.isMaximized());
  }

  isWindowFocused(): boolean {
    return this.isFocused;
  }

  isGpuPaused(): boolean {
    return (
      !this.isFocused ||
      this.isMinimizedState ||
      this.isBrowserFullscreen ||
      this.isHtmlFullscreen
    );
  }

  getIsHtmlFullscreen(): boolean {
    return this.isHtmlFullscreen;
  }

  isFullscreen(): boolean {
    return this.isBrowserFullscreen || this.isHtmlFullscreen;
  }

  minimize(): void {
    this.win.minimize();
  }

  startNativeDrag(): void {
    if (this.win.isDestroyed() || this.isBrowserFullscreen || this.isHtmlFullscreen) return;
    startWin32NativeWindowDrag(this.win);
  }

  toggleMaximize(): void {
    if (this.isBrowserFullscreen) {
      this.toggleFullscreen();
      return;
    }

    if (this.isMaximized()) {
      if (this.win.isMaximized()) {
        // Native unmaximize is a single DWM operation. The `unmaximize`
        // listener below clears state and refreshes the view layout.
        this.win.unmaximize();
        return;
      }
      this.customMaximized = false;
      if (this.restoreBounds) {
        this.applyWindowBounds(this.restoreBounds);
      } else {
        this.applyBackdrop(this.currentMaterial, this.currentDark, true);
        this.onResize();
        this.onWindowStateChange();
      }
    } else {
      this.restoreBounds = this.win.getBounds();
      // Let Windows perform the maximize animation; the `maximize` listener
      // keeps customMaximized/backdrop/layout in sync.
      this.win.maximize();
    }
  }

  toggleFullscreen(): void {
    if (!this.isBrowserFullscreen) {
      this.preFullscreenMaximized = this.isMaximized();
      this.preFullscreenBounds =
        this.win.isMaximized() || this.customMaximized
          ? (this.restoreBounds ?? this.win.getBounds())
          : this.win.getBounds();
      this.isBrowserFullscreen = true;
      const display = screen.getDisplayMatching(this.preFullscreenBounds);
      if (this.win.isMaximized()) {
        this.win.unmaximize();
      }
      this.customMaximized = false;
      this.win.setBounds(display.bounds);
      this.applyBackdrop(this.currentMaterial, this.currentDark, true);
      this.onResize();
      this.onWindowStateChange();
      return;
    }

    this.isBrowserFullscreen = false;
    if (this.preFullscreenMaximized) {
      this.customMaximized = true;
      this.win.maximize();
      if (!this.win.isMaximized()) {
        const display = screen.getDisplayMatching(this.win.getBounds());
        this.applyWindowBounds(display.workArea);
      } else {
        this.applyBackdrop(this.currentMaterial, this.currentDark, true);
        this.onResize();
        this.onWindowStateChange();
      }
      return;
    }

    this.customMaximized = false;
    const target = this.preFullscreenBounds ?? this.restoreBounds ?? this.win.getBounds();
    this.applyWindowBounds(target);
  }

  close(): void {
    this.win.close();
  }

  async loadShell(): Promise<void> {
    const target = getRendererEntry('shell');
    if (target.type === 'url') {
      await this.win.loadURL(target.value);
    } else {
      await this.win.loadFile(target.value);
    }
  }
}
