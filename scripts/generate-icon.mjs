import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const resourcesDir = path.join(rootDir, 'resources');
const icoOutPath = path.join(resourcesDir, 'icon.ico');
const customIcoPath = path.join(resourcesDir, 'aphrodite-transparent.ico');
const installerAssetScript = path.join(rootDir, 'scripts', 'render-installer-assets.ps1');
const sidebarBmpOutPath = path.join(resourcesDir, 'installer-sidebar.bmp');
const headerBmpOutPath = path.join(resourcesDir, 'installer-header.bmp');
const installerNshOutPath = path.join(resourcesDir, 'installer.nsh');

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (1 + width * 4);
    raw[rowStart] = 0;
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0))
  ]);
}

function encodeBmp24(width, height, rgb) {
  const rowBytes = width * 3;
  const rowStride = (rowBytes + 3) & ~3;
  const pixelDataSize = rowStride * height;
  const fileSize = 54 + pixelDataSize;
  const buf = Buffer.alloc(fileSize);

  // BITMAPFILEHEADER (14 bytes)
  buf.write('BM', 0, 2, 'ascii');
  buf.writeUInt32LE(fileSize, 2);
  buf.writeUInt32LE(54, 10);

  // BITMAPINFOHEADER (40 bytes)
  buf.writeUInt32LE(40, 14);
  buf.writeInt32LE(width, 18);
  buf.writeInt32LE(height, 22);
  buf.writeUInt16LE(1, 26);
  buf.writeUInt16LE(24, 28);
  buf.writeUInt32LE(0, 30); // BI_RGB
  buf.writeUInt32LE(pixelDataSize, 34);
  buf.writeInt32LE(2835, 38);
  buf.writeInt32LE(2835, 42);

  // Bottom-up BGR rows
  for (let y = 0; y < height; y += 1) {
    const srcRow = (height - 1 - y) * rowBytes;
    const dstRow = 54 + y * rowStride;
    for (let x = 0; x < width; x += 1) {
      const si = srcRow + x * 3;
      const di = dstRow + x * 3;
      buf[di] = rgb[si + 2];
      buf[di + 1] = rgb[si + 1];
      buf[di + 2] = rgb[si];
    }
  }
  return buf;
}

function distToSegment(px, py, ax, ay, bx, by) {
  const vx = bx - ax;
  const vy = by - ay;
  const lenSq = vx * vx + vy * vy || 1;
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / lenSq));
  return Math.hypot(px - (ax + t * vx), py - (ay + t * vy));
}

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0 || 1)));
  return t * t * (3 - 2 * t);
}

/**
 * Sample Aphrodite obsidian squircle + specular rim + geometric 'A' badge at (px, py)
 * centered at (cx, cy) with outer bounding size `badgeSize`. Returns [r, g, b, alpha].
 */
function sampleBadgePixel(px, py, cx, cy, badgeSize) {
  const boxHalf = badgeSize * 0.44;
  const cornerR = badgeSize * 0.23;
  const aa = Math.max(1, badgeSize * 0.015);
  const strokeHalf = Math.max(0.9, badgeSize * 0.046);
  const ringR = badgeSize * 0.255;

  const dx = Math.abs(px - cx) - (boxHalf - cornerR);
  const dy = Math.abs(py - cy) - (boxHalf - cornerR);
  const sdfSquircle =
    Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - cornerR;

  const bgAlpha = 1 - smoothstep(-aa, aa, sdfSquircle);
  if (bgAlpha <= 0.001) return [0, 0, 0, 0];

  const diag = ((px - (cx - badgeSize / 2)) + (py - (cy - badgeSize / 2))) / (2 * badgeSize);
  let r = 18 + diag * 16;
  let g = 21 + diag * 18;
  let b = 29 + diag * 24;

  const glowDist = Math.hypot(
    (px - (cx - badgeSize * 0.2)) / badgeSize,
    (py - (cy - badgeSize * 0.24)) / badgeSize
  );
  const glow = Math.max(0, 1 - glowDist * 1.45) * 0.22;
  r += glow * 95;
  g += glow * 135;
  b += glow * 215;

  const rimThickness = Math.max(1.0, badgeSize * 0.022);
  const rimFactor =
    smoothstep(-rimThickness - aa, -rimThickness + aa, sdfSquircle) *
    (1 - smoothstep(-aa, aa, sdfSquircle));
  r = r * (1 - rimFactor * 0.34) + 245 * (rimFactor * 0.34);
  g = g * (1 - rimFactor * 0.34) + 250 * (rimFactor * 0.34);
  b = b * (1 - rimFactor * 0.34) + 255 * (rimFactor * 0.34);

  const ringDist = Math.abs(Math.hypot(px - cx, py - cy) - ringR);
  const ringAlpha =
    (1 - smoothstep(strokeHalf * 0.32 - aa * 0.5, strokeHalf * 0.32 + aa * 0.5, ringDist)) * 0.28;

  const apexX = cx;
  const apexY = cy - badgeSize * 0.19;
  const leftX = cx - badgeSize * 0.14;
  const leftY = cy + badgeSize * 0.165;
  const rightX = cx + badgeSize * 0.14;
  const rightY = cy + badgeSize * 0.165;
  const barY = cy + badgeSize * 0.038;
  const barLeftX = cx - badgeSize * 0.088;
  const barRightX = cx + badgeSize * 0.088;

  const glyphDist = Math.min(
    distToSegment(px, py, apexX, apexY, leftX, leftY),
    distToSegment(px, py, apexX, apexY, rightX, rightY),
    distToSegment(px, py, barLeftX, barY, barRightX, barY)
  );
  const glyphAlpha = 1 - smoothstep(strokeHalf - aa * 0.65, strokeHalf + aa * 0.65, glyphDist);

  const fgAlpha = Math.max(ringAlpha, glyphAlpha * 0.94);
  r = r * (1 - fgAlpha) + 241 * fgAlpha;
  g = g * (1 - fgAlpha) + 245 * fgAlpha;
  b = b * (1 - fgAlpha) + 251 * fgAlpha;

  return [r, g, b, bgAlpha];
}

function renderIconPng(size) {
  const buf = Buffer.alloc(size * size * 4);
  const half = size / 2;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const [r, g, b, a] = sampleBadgePixel(x + 0.5, y + 0.5, half, half, size);
      if (a <= 0.001) continue;
      const idx = (y * size + x) * 4;
      buf[idx] = Math.round(Math.min(255, Math.max(0, r)));
      buf[idx + 1] = Math.round(Math.min(255, Math.max(0, g)));
      buf[idx + 2] = Math.round(Math.min(255, Math.max(0, b)));
      buf[idx + 3] = Math.round(Math.min(255, Math.max(0, a * 255)));
    }
  }
  return encodePng(size, size, buf);
}

function buildIco(sizes) {
  const pngs = sizes.map((s) => ({ size: s, data: renderIconPng(s) }));
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngs.length, 4);

  const dirEntries = [];
  let offset = 6 + pngs.length * 16;

  for (const entry of pngs) {
    const dir = Buffer.alloc(16);
    dir[0] = entry.size >= 256 ? 0 : entry.size;
    dir[1] = entry.size >= 256 ? 0 : entry.size;
    dir.writeUInt16LE(1, 4);
    dir.writeUInt16LE(32, 6);
    dir.writeUInt32LE(entry.data.length, 8);
    dir.writeUInt32LE(offset, 12);
    dirEntries.push(dir);
    offset += entry.data.length;
  }

  return Buffer.concat([header, ...dirEntries, ...pngs.map((e) => e.data)]);
}

function renderSidebarBmp() {
  const width = 164;
  const height = 314;
  const rgb = Buffer.alloc(width * height * 3);

  for (let y = 0; y < height; y += 1) {
    const ty = y / (height - 1);
    for (let x = 0; x < width; x += 1) {
      const px = x + 0.5;
      const py = y + 0.5;

      // Zen-inspired obsidian night gradient + soft sapphire/indigo aurora bloom
      let r = 13 + ty * 9;
      let g = 16 + ty * 12;
      let b = 23 + ty * 18;

      const d1 = Math.hypot((px - 36) / 140, (py - 84) / 160);
      const glow1 = Math.max(0, 1 - d1) ** 2 * 0.42;
      r += glow1 * 62;
      g += glow1 * 104;
      b += glow1 * 220;

      const d2 = Math.hypot((px - 128) / 150, (py - 236) / 180);
      const glow2 = Math.max(0, 1 - d2) ** 2 * 0.28;
      r += glow2 * 90;
      g += glow2 * 76;
      b += glow2 * 195;

      // Subtle light divider on right edge separating dark sidebar from white wizard page
      if (x === width - 1) {
        r = 228;
        g = 232;
        b = 240;
      }

      // Centered crisp squircle emblem
      const [br, bg, bb, ba] = sampleBadgePixel(px, py, 82, 102, 74);
      if (ba > 0.001) {
        r = r * (1 - ba) + br * ba;
        g = g * (1 - ba) + bg * ba;
        b = b * (1 - ba) + bb * ba;
      }

      const idx = (y * width + x) * 3;
      rgb[idx] = Math.round(Math.min(255, Math.max(0, r)));
      rgb[idx + 1] = Math.round(Math.min(255, Math.max(0, g)));
      rgb[idx + 2] = Math.round(Math.min(255, Math.max(0, b)));
    }
  }

  return encodeBmp24(width, height, rgb);
}

function renderHeaderBmp() {
  const width = 150;
  const height = 57;
  const rgb = Buffer.alloc(width * height * 3);

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let r = 255;
      let g = 255;
      let b = 255;

      const [br, bg, bb, ba] = sampleBadgePixel(x + 0.5, y + 0.5, 118, 28.5, 34);
      if (ba > 0.001) {
        r = r * (1 - ba) + br * ba;
        g = g * (1 - ba) + bg * ba;
        b = b * (1 - ba) + bb * ba;
      }

      const idx = (y * width + x) * 3;
      rgb[idx] = Math.round(Math.min(255, Math.max(0, r)));
      rgb[idx + 1] = Math.round(Math.min(255, Math.max(0, g)));
      rgb[idx + 2] = Math.round(Math.min(255, Math.max(0, b)));
    }
  }

  return encodeBmp24(width, height, rgb);
}

function buildInstallerNsh() {
  const script = `!define MUI_BGCOLOR "FFFFFF"

!macro customHeader
  BrandingText " "
  !define MUI_FONT "Segoe UI"
  !define MUI_FONTSIZE "10"
!macroend

!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend

!macro customWelcomePage
  !define MUI_WELCOMEPAGE_TITLE "Aphrodite에 오신 것을 환영합니다"
  !define MUI_WELCOMEPAGE_TEXT "세로 탭과 맑은 유리 질감에 집중한 가벼운 브라우저입니다.$\\r$\\n$\\r$\\nWebHID 키보드 설정과 Widevine DRM 콘텐츠를 지원합니다.$\\r$\\n$\\r$\\n설치를 계속하려면 [다음]을 눌러 주세요."
  !insertmacro MUI_PAGE_WELCOME
!macroend

!macro customFinishPage
  Function LaunchAphrodite
    \${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" ""
  FunctionEnd
  !define MUI_FINISHPAGE_TITLE "Aphrodite 설치 완료"
  !define MUI_FINISHPAGE_TEXT "Aphrodite가 준비되었습니다. 지금 브라우저를 실행해 새 탭을 시작해 보세요."
  !define MUI_FINISHPAGE_RUN
  !define MUI_FINISHPAGE_RUN_TEXT "Aphrodite 실행"
  !define MUI_FINISHPAGE_RUN_FUNCTION "LaunchAphrodite"
  !define MUI_FINISHPAGE_NOREBOOTSUPPORT
  !insertmacro MUI_PAGE_FINISH
!macroend
`;
  return `\uFEFF${script}`;
}

fs.mkdirSync(resourcesDir, { recursive: true });

// A user-supplied icon is the canonical brand asset. Never replace it with the
// procedural fallback below; tightly crop its largest original image and
// re-render the multi-size ICO plus NSIS sidebar/header bitmaps.
if (fs.existsSync(customIcoPath)) {
  fs.writeFileSync(installerNshOutPath, buildInstallerNsh(), 'utf8');
  const result = spawnSync(
    'powershell',
    [
      '-NoProfile',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      installerAssetScript,
      '-SourceIcon',
      customIcoPath,
      '-SidebarPath',
      sidebarBmpOutPath,
      '-HeaderPath',
      headerBmpOutPath,
      '-IconOutPath',
      icoOutPath
    ],
    { stdio: 'inherit' }
  );
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`[generate-icon] Installer asset renderer exited with code ${result.status}`);
  }
  console.log(`[generate-icon] Rendered cropped/scaled icon and installer assets from ${customIcoPath}.`);
  process.exit(0);
}

if (process.env.FORCE_ICON !== '1' && fs.existsSync(icoOutPath) && fs.existsSync(sidebarBmpOutPath) && fs.existsSync(headerBmpOutPath)) {
  console.log('[generate-icon] Existing icon assets found, skipping regeneration. Set FORCE_ICON=1 to rebuild.');
  process.exit(0);
}
fs.writeFileSync(icoOutPath, buildIco([16, 32, 48, 64, 256]));
fs.writeFileSync(sidebarBmpOutPath, renderSidebarBmp());
fs.writeFileSync(headerBmpOutPath, renderHeaderBmp());
fs.writeFileSync(installerNshOutPath, buildInstallerNsh(), 'utf8');
console.log(
  `[generate-icon] Generated ${icoOutPath}, installer-sidebar.bmp, installer-header.bmp, and installer.nsh`
);
