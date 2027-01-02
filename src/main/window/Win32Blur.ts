import koffi from 'koffi';
import type { BrowserWindow } from 'electron';
import type { BackdropMaterial } from '@shared/types/theme';

const DWMWA_USE_IMMERSIVE_DARK_MODE = 20;
const DWMWA_WINDOW_CORNER_PREFERENCE = 33;
const DWMWA_SYSTEMBACKDROP_TYPE = 38;

const DWMWCP_DONOTROUND = 1;
const DWMWCP_ROUND = 2;

const DWMSBT_NONE = 1;
const DWMSBT_MAINWINDOW = 2;
const DWMSBT_TRANSIENTWINDOW = 3;
const DWMSBT_TABBEDWINDOW = 4;

interface Win32Apis {
  dwmSetWindowAttribute: (
    hwnd: bigint,
    attr: number,
    pvAttr: Buffer,
    cbAttr: number
  ) => number;
}

interface Win32DragApis {
  releaseCapture: () => number;
  sendMessageW: (hWnd: bigint, msg: number, wParam: bigint | number, lParam: bigint | number) => bigint | number;
}

let cachedApis: Win32Apis | null | undefined;
let cachedDragApis: Win32DragApis | null | undefined;

function loadWin32Apis(): Win32Apis | null {
  if (cachedApis !== undefined) return cachedApis;
  if (process.platform !== 'win32') {
    cachedApis = null;
    return null;
  }

  try {
    const dwmapi = koffi.load('dwmapi.dll');
    const dwmSetWindowAttribute = dwmapi.func(
      'int32 __stdcall DwmSetWindowAttribute(uintptr_t hwnd, uint32 dwAttribute, void* pvAttribute, uint32 cbAttribute)'
    );

    cachedApis = { dwmSetWindowAttribute };
    return cachedApis;
  } catch (err) {
    console.warn('[Win32Blur] Failed to bind Win32 DWM APIs:', err);
    cachedApis = null;
    return null;
  }
}

function loadWin32DragApis(): Win32DragApis | null {
  if (cachedDragApis !== undefined) return cachedDragApis;
  if (process.platform !== 'win32') {
    cachedDragApis = null;
    return null;
  }

  try {
    const user32 = koffi.load('user32.dll');
    const releaseCapture = user32.func('int32 __stdcall ReleaseCapture()');
    const sendMessageW = user32.func(
      'intptr_t __stdcall SendMessageW(uintptr_t hWnd, uint32 Msg, uintptr_t wParam, intptr_t lParam)'
    );

    cachedDragApis = { releaseCapture, sendMessageW };
    return cachedDragApis;
  } catch (err) {
    console.warn('[Win32Blur] Failed to bind Win32 drag APIs:', err);
    cachedDragApis = null;
    return null;
  }
}

function int32Buf(value: number): Buffer {
  const buf = Buffer.allocUnsafe(4);
  buf.writeInt32LE(value, 0);
  return buf;
}

function getHwndValue(win: BrowserWindow): bigint {
  const handle = win.getNativeWindowHandle();
  if (handle.length >= 8) {
    return handle.readBigUInt64LE(0);
  }
  return BigInt(handle.readUInt32LE(0));
}

function resolveDwmBackdropType(material: BackdropMaterial): number {
  if (material === 'acrylic') return DWMSBT_TRANSIENTWINDOW;
  if (material === 'mica') return DWMSBT_MAINWINDOW;
  if (material === 'tabbed') return DWMSBT_TABBEDWINDOW;
  return DWMSBT_NONE;
}

export function applyWin32WindowBackdrop(
  win: BrowserWindow,
  material: BackdropMaterial,
  isDark: boolean,
  isMaximized: boolean
): void {
  if (win.isDestroyed() || process.platform !== 'win32') return;

  try {
    win.setBackgroundMaterial(material === 'solid' ? 'none' : material);
  } catch (err) {
    console.warn('[Win32Blur] setBackgroundMaterial warning:', err);
  }

  const apis = loadWin32Apis();
  if (!apis) return;

  const hwnd = getHwndValue(win);
  try {
    apis.dwmSetWindowAttribute(hwnd, DWMWA_USE_IMMERSIVE_DARK_MODE, int32Buf(isDark ? 1 : 0), 4);
    apis.dwmSetWindowAttribute(
      hwnd,
      DWMWA_WINDOW_CORNER_PREFERENCE,
      int32Buf(isMaximized ? DWMWCP_DONOTROUND : DWMWCP_ROUND),
      4
    );
    apis.dwmSetWindowAttribute(
      hwnd,
      DWMWA_SYSTEMBACKDROP_TYPE,
      int32Buf(resolveDwmBackdropType(material)),
      4
    );
  } catch (err) {
    console.warn('[Win32Blur] DWM attribute warning:', err);
  }
}

const WM_NCLBUTTONDOWN = 0x00a1;
const HTCAPTION = 2;

export function startWin32NativeWindowDrag(win: BrowserWindow): void {
  if (win.isDestroyed() || process.platform !== 'win32') return;
  const apis = loadWin32DragApis();
  if (!apis) return;
  try {
    const hwnd = getHwndValue(win);
    apis.releaseCapture();
    apis.sendMessageW(hwnd, WM_NCLBUTTONDOWN, HTCAPTION, 0);
  } catch (err) {
    console.warn('[Win32Blur] Native window drag warning:', err);
  }
}
