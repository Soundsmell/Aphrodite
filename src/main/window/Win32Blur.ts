import koffi from 'koffi';
import type { BrowserWindow } from 'electron';
import type { BackdropMaterial } from '@shared/types/theme';

const DWMWA_USE_IMMERSIVE_DARK_MODE = 20;
const DWMWA_WINDOW_CORNER_PREFERENCE = 33;
const DWMWA_SYSTEMBACKDROP_TYPE = 38;

const DWMWCP_DONOTROUND = 1;
const DWMWCP_ROUND = 2;

const DWMSBT_NONE = 1;
const WCA_ACCENT_POLICY = 19;

const ACCENT_DISABLED = 0;
const ACCENT_ENABLE_BLURBEHIND = 3;

interface Win32Apis {
  dwmExtendFrameIntoClientArea: (
    hwnd: bigint,
    margins: { cxLeftWidth: number; cxRightWidth: number; cyTopHeight: number; cyBottomHeight: number }
  ) => number;
  dwmSetWindowAttribute: (
    hwnd: bigint,
    attr: number,
    pvAttr: Buffer,
    cbAttr: number
  ) => number;
  setWindowCompositionAttribute: (
    hwnd: bigint,
    data: {
      Attribute: number;
      Data: { AccentState: number; AccentFlags: number; GradientColor: number; AnimationId: number };
      SizeOfData: number;
    }
  ) => number;
  accentSize: number;
}

let cachedApis: Win32Apis | null | undefined;
const extendedFrameWindows = new WeakSet<BrowserWindow>();

function loadWin32Apis(): Win32Apis | null {
  if (cachedApis !== undefined) return cachedApis;
  if (process.platform !== 'win32') {
    cachedApis = null;
    return null;
  }

  try {
    const dwmapi = koffi.load('dwmapi.dll');
    const user32 = koffi.load('user32.dll');

    const MARGINS = koffi.struct('APHRODITE_MARGINS', {
      cxLeftWidth: 'int32',
      cxRightWidth: 'int32',
      cyTopHeight: 'int32',
      cyBottomHeight: 'int32'
    });

    const ACCENT_POLICY = koffi.struct('APHRODITE_ACCENT_POLICY', {
      AccentState: 'int32',
      AccentFlags: 'uint32',
      GradientColor: 'uint32',
      AnimationId: 'int32'
    });

    const WINDOWCOMPOSITIONATTRIBDATA = koffi.struct('APHRODITE_WCAD', {
      Attribute: 'int32',
      Data: koffi.pointer(ACCENT_POLICY),
      SizeOfData: 'uintptr_t'
    });

    const dwmExtendFrameIntoClientArea = dwmapi.func(
      'int32 __stdcall DwmExtendFrameIntoClientArea(uintptr_t hwnd, APHRODITE_MARGINS* pMarInset)'
    );
    const dwmSetWindowAttribute = dwmapi.func(
      'int32 __stdcall DwmSetWindowAttribute(uintptr_t hwnd, uint32 dwAttribute, void* pvAttribute, uint32 cbAttribute)'
    );
    const setWindowCompositionAttribute = user32.func(
      'int32 __stdcall SetWindowCompositionAttribute(uintptr_t hwnd, APHRODITE_WCAD* pAttrData)'
    );

    cachedApis = {
      dwmExtendFrameIntoClientArea,
      dwmSetWindowAttribute,
      setWindowCompositionAttribute,
      accentSize: koffi.sizeof(ACCENT_POLICY)
    };
    return cachedApis;
  } catch (err) {
    console.warn('[Win32Blur] Failed to bind Win32 DWM APIs:', err);
    cachedApis = null;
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

export function applyWin32WindowBackdrop(
  win: BrowserWindow,
  material: BackdropMaterial,
  isDark: boolean,
  isMaximized: boolean
): void {
  if (win.isDestroyed() || process.platform !== 'win32') return;

  const apis = loadWin32Apis();
  const hwnd = getHwndValue(win);

  if (apis) {
    try {
      apis.dwmSetWindowAttribute(hwnd, DWMWA_USE_IMMERSIVE_DARK_MODE, int32Buf(isDark ? 1 : 0), 4);
      apis.dwmSetWindowAttribute(
        hwnd,
        DWMWA_WINDOW_CORNER_PREFERENCE,
        int32Buf(isMaximized ? DWMWCP_DONOTROUND : DWMWCP_ROUND),
        4
      );
       // Extending the DWM frame into the whole client area (the legacy
       // "glass" trick) forces Chromium to render text in the non-client
       // region, which disables ClearType and makes fonts look jagged.
       // Modern Windows 11 backdrops (acrylic/mica/tabbed) do not need it;
       // keep it only for the legacy blur-behind fallback.
       if (material === 'blur') {
         apis.dwmExtendFrameIntoClientArea(hwnd, {
           cxLeftWidth: -1,
           cxRightWidth: -1,
           cyTopHeight: -1,
           cyBottomHeight: -1
         });
         extendedFrameWindows.add(win);
       } else if (extendedFrameWindows.has(win)) {
         apis.dwmExtendFrameIntoClientArea(hwnd, {
           cxLeftWidth: 0,
           cxRightWidth: 0,
           cyTopHeight: 0,
           cyBottomHeight: 0
         });
         extendedFrameWindows.delete(win);
       }
    } catch (err) {
      console.warn('[Win32Blur] DWM attribute warning:', err);
    }
  }

  if (material === 'blur') {
    try {
      win.setBackgroundMaterial('none');
    } catch {
      // Ignore
    }
    if (apis) {
      try {
        apis.dwmSetWindowAttribute(hwnd, DWMWA_SYSTEMBACKDROP_TYPE, int32Buf(DWMSBT_NONE), 4);
        apis.setWindowCompositionAttribute(hwnd, {
          Attribute: WCA_ACCENT_POLICY,
          Data: {
            AccentState: ACCENT_ENABLE_BLURBEHIND,
            AccentFlags: 0,
            GradientColor: 0,
            AnimationId: 0
          },
          SizeOfData: apis.accentSize
        });
      } catch (err) {
        console.warn('[Win32Blur] Accent blur warning:', err);
      }
    }
    return;
  }

  // Clear legacy blur-behind before applying modern DWM system backdrop, pure transparent, or solid mode
  if (apis) {
    try {
      apis.setWindowCompositionAttribute(hwnd, {
        Attribute: WCA_ACCENT_POLICY,
        Data: {
          AccentState: ACCENT_DISABLED,
          AccentFlags: 0,
          GradientColor: 0,
          AnimationId: 0
        },
        SizeOfData: apis.accentSize
      });
      if (material === 'pure' || material === 'solid') {
        apis.dwmSetWindowAttribute(hwnd, DWMWA_SYSTEMBACKDROP_TYPE, int32Buf(DWMSBT_NONE), 4);
      }
    } catch {
      // Ignore
    }
  }

  try {
    if (material === 'acrylic' || material === 'mica' || material === 'tabbed') {
      win.setBackgroundMaterial(material);
    } else {
      win.setBackgroundMaterial('none');
    }
  } catch (err) {
    console.warn('[Win32Blur] setBackgroundMaterial warning:', err);
  }
}
