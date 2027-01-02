import { createHash } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import { join } from 'node:path';
import { app, safeStorage } from 'electron';
import { DEFAULT_ESSENTIALS } from '@shared/types/settings';
import { DEFAULT_THEME } from '@shared/types/theme';
import { LocalStateStore } from '../storage/LocalStateStore';
import { computeCursorDragStep } from '../window/WindowManager';
import type { AppCoordinatorContext, BrowserInstance } from '../types';
import {
  YOUTUBE_COSMETIC_CSS,
  YOUTUBE_SCRIPTLET_SOURCE
} from '../adblock/ScriptletCache';
import {
  normalizeShortcut,
  sanitizeShortcutBindings,
  shortcutFromKeyboardEvent
} from '@shared/utils/shortcuts';
import { buildGoogleAiModeUrl, resolveInputToUrl } from '@shared/utils/url';

const SAMPLE_WEB_PAGE_HTML = `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8" />
<title>Design Journal — Spatial Interfaces</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    min-height: 220vh;
    font-family: "Pretendard", "Segoe UI Variable", -apple-system, sans-serif;
    color: #f5f5f7;
    background:
      radial-gradient(circle at 18% 12%, rgba(10, 132, 255, 0.28), transparent 42%),
      radial-gradient(circle at 82% 18%, rgba(94, 92, 230, 0.26), transparent 44%),
      radial-gradient(circle at 52% 62%, rgba(48, 209, 88, 0.14), transparent 48%),
      linear-gradient(180deg, #0f1117 0%, #141722 45%, #0c0e14 100%);
    padding: 56px 72px;
    line-height: 1.58;
  }
  .eyebrow {
    font-size: 12px;
    font-weight: 600;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: #64d2ff;
    margin-bottom: 14px;
  }
  h1 {
    font-size: 44px;
    font-weight: 700;
    letter-spacing: -0.03em;
    line-height: 1.12;
    max-width: 760px;
    margin-bottom: 16px;
  }
  .lead {
    font-size: 17px;
    color: rgba(245, 245, 247, 0.72);
    max-width: 680px;
    margin-bottom: 40px;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 18px;
    margin-bottom: 36px;
  }
  .card {
    background: rgba(255, 255, 255, 0.055);
    border-radius: 16px;
    padding: 22px;
    backdrop-filter: blur(18px);
  }
  .metric {
    font-size: 30px;
    font-weight: 700;
    letter-spacing: -0.025em;
    margin-bottom: 6px;
    font-variant-numeric: tabular-nums;
  }
  .label {
    font-size: 13px;
    color: rgba(245, 245, 247, 0.62);
  }
  .article {
    display: grid;
    grid-template-columns: 1.6fr 1fr;
    gap: 24px;
  }
  .panel {
    background: rgba(255, 255, 255, 0.04);
    border-radius: 18px;
    padding: 28px;
  }
  h2 {
    font-size: 20px;
    font-weight: 650;
    letter-spacing: -0.02em;
    margin-bottom: 12px;
  }
  p {
    color: rgba(245, 245, 247, 0.7);
    font-size: 14.5px;
    margin-bottom: 14px;
  }
  .bar {
    height: 8px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.08);
    overflow: hidden;
    margin: 12px 0 18px;
  }
  .bar > span {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: linear-gradient(90deg, #0a84ff, #64d2ff);
  }
</style>
</head>
<body>
  <div class="eyebrow">Aphrodite · Spatial Web Canvas</div>
  <h1>Quiet chrome lets every webpage breathe.</h1>
  <p class="lead">
    Translucent vibrancy frames, damped GPU-only transitions, and a Dynamic Island
    top capsule keep controls invisible until intent brings them forward.
  </p>
  <section class="grid">
    <div class="card">
      <div class="metric">120 Hz</div>
      <div class="label">GPU-composited transform &amp; opacity cadence</div>
    </div>
    <div class="card">
      <div class="metric">48 px</div>
      <div class="label">Default slim vibrancy rail with hover expansion</div>
    </div>
    <div class="card">
      <div class="metric">1.4 s</div>
      <div class="label">Micro-pill linger before collapsing to hover lip</div>
    </div>
  </section>
  <section class="article">
    <div class="panel">
      <h2>Layered Materials &amp; Depth</h2>
      <p>
        Rather than drawing heavy hairline borders around every panel, hierarchy emerges
        from soft translucent fill steps and calibrated backdrop saturation. Native web
        views stay cleanly rounded with zero compositor re-attachment across tab switches.
      </p>
      <p>
        When scrolling down an article, the top chrome slides away smoothly and leaves a
        subtle centered pill—expanding on pointer hover into a floating capsule with back,
        forward, reload, domain identity, bookmarking, and shield controls.
      </p>
    </div>
    <div class="panel">
      <h2>Compositor Budget</h2>
      <div class="label">Frame pacing headroom</div>
      <div class="bar"><span style="width: 88%"></span></div>
      <div class="label">Layer stability across tab switches</div>
      <div class="bar"><span style="width: 96%"></span></div>
      <div class="label">Backdrop blur efficiency</div>
      <div class="bar"><span style="width: 82%"></span></div>
    </div>
  </section>
</body>
</html>`;

async function waitForCondition(
  check: () => Promise<boolean> | boolean,
  timeoutMs = 2000,
  intervalMs = 25
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await check()) return true;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  return Boolean(await check());
}

async function waitForPaint(ms = 240): Promise<void> {
  await new Promise((r) => setTimeout(r, ms));
}

function isOverlayTopmost(inst: BrowserInstance): boolean {
  const children = inst.windowManager.win.contentView.children;
  return children.length > 0 && children[children.length - 1] === inst.viewCoordinator.overlayView;
}

function isViewZOrderValid(inst: BrowserInstance): boolean {
  const children = inst.windowManager.win.contentView.children;
  const dockIdx = children.indexOf(inst.viewCoordinator.dockView);
  const overlayIdx = children.indexOf(inst.viewCoordinator.overlayView);
  const activeTab = inst.tabManager.getActiveTab();
  const tabIdx = activeTab?.view ? children.indexOf(activeTab.view) : -1;
  if (dockIdx < 0 || overlayIdx < 0 || overlayIdx !== children.length - 1) return false;
  if (dockIdx >= overlayIdx) return false;
  if (activeTab?.view && (tabIdx < 0 || tabIdx >= dockIdx)) return false;
  return true;
}

async function captureCompositedWindowPng(
  ctx: AppCoordinatorContext,
  inst: BrowserInstance,
  outputPath: string,
  width = 1360,
  height = 880
): Promise<void> {
  const win = inst.windowManager.win;
  const settings = ctx.stateStore.getSettings();
  const shellImg = await win.webContents.capturePage();
  const shellDataUrl = shellImg.toDataURL();

  let tabLayer: {
    dataUrl: string;
    x: number;
    y: number;
    width: number;
    height: number;
    radius: number;
  } | null = null;
  const activeTab = inst.tabManager.getActiveTab();
  if (activeTab?.view && !activeTab.view.webContents.isDestroyed()) {
    const bounds = activeTab.view.getBounds();
    if (bounds.width > 0 && bounds.height > 0) {
      const tabImg = await activeTab.view.webContents.capturePage();
      const pad = settings.theme.padding;
      tabLayer = {
        dataUrl: tabImg.toDataURL(),
        x: bounds.x,
        y: bounds.y,
        width: bounds.width,
        height: bounds.height,
        radius: pad > 0 ? settings.theme.borderRadius : 0
      };
    }
  }

  let dockLayer: {
    dataUrl: string;
    x: number;
    y: number;
    width: number;
    height: number;
  } | null = null;
  const dockView = inst.viewCoordinator.dockView;
  if (!dockView.webContents.isDestroyed()) {
    const db = dockView.getBounds();
    if (db.width > 0 && db.height > 0) {
      const dockImg = await dockView.webContents.capturePage();
      dockLayer = {
        dataUrl: dockImg.toDataURL(),
        x: db.x,
        y: db.y,
        width: db.width,
        height: db.height
      };
    }
  }

  let overlayLayer: {
    dataUrl: string;
    x: number;
    y: number;
    width: number;
    height: number;
  } | null = null;
  const overlayView = inst.viewCoordinator.overlayView;
  if (!overlayView.webContents.isDestroyed()) {
    const ob = overlayView.getBounds();
    if (ob.width > 0 && ob.height > 0) {
      const overlayImg = await overlayView.webContents.capturePage();
      overlayLayer = {
        dataUrl: overlayImg.toDataURL(),
        x: ob.x,
        y: ob.y,
        width: ob.width,
        height: ob.height
      };
    }
  }

  const compositedDataUrl = (await win.webContents.executeJavaScript(`(async () => {
    const loadImg = (src) => new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = (err) => reject(err);
      img.src = src;
    });
    const canvas = document.createElement('canvas');
    canvas.width = ${width};
    canvas.height = ${height};
    const ctx2d = canvas.getContext('2d');
    if (!ctx2d) throw new Error('2D context unavailable');
    ctx2d.imageSmoothingEnabled = true;
    ctx2d.imageSmoothingQuality = 'high';

    const baseGrad = ctx2d.createLinearGradient(0, 0, ${width}, ${height});
    baseGrad.addColorStop(0, '#0d0f17');
    baseGrad.addColorStop(0.5, '#131622');
    baseGrad.addColorStop(1, '#090a10');
    ctx2d.fillStyle = baseGrad;
    ctx2d.fillRect(0, 0, ${width}, ${height});

    const shellImgEl = await loadImg(${JSON.stringify(shellDataUrl)});
    ctx2d.drawImage(shellImgEl, 0, 0, ${width}, ${height});

    const tabLayer = ${JSON.stringify(tabLayer)};
    if (tabLayer) {
      const tabImgEl = await loadImg(tabLayer.dataUrl);
      ctx2d.save();
      const { x, y, width: w, height: h, radius: r } = tabLayer;
      if (r > 0) {
        const rr = Math.min(r, w / 2, h / 2);
        ctx2d.beginPath();
        ctx2d.moveTo(x + rr, y);
        ctx2d.arcTo(x + w, y, x + w, y + h, rr);
        ctx2d.arcTo(x + w, y + h, x, y + h, rr);
        ctx2d.arcTo(x, y + h, x, y, rr);
        ctx2d.arcTo(x, y, x + w, y, rr);
        ctx2d.closePath();
        ctx2d.clip();
      }
      ctx2d.drawImage(tabImgEl, x, y, w, h);
      ctx2d.restore();
    }

    const dockLayer = ${JSON.stringify(dockLayer)};
    if (dockLayer) {
      const dockImgEl = await loadImg(dockLayer.dataUrl);
      ctx2d.drawImage(
        dockImgEl,
        dockLayer.x,
        dockLayer.y,
        dockLayer.width,
        dockLayer.height
      );
    }

    const overlayLayer = ${JSON.stringify(overlayLayer)};
    if (overlayLayer) {
      const overlayImgEl = await loadImg(overlayLayer.dataUrl);
      ctx2d.drawImage(
        overlayImgEl,
        overlayLayer.x,
        overlayLayer.y,
        overlayLayer.width,
        overlayLayer.height
      );
    }

    return canvas.toDataURL('image/png');
  })()`)) as string;

  const base64 = compositedDataUrl.replace(/^data:image\/png;base64,/, '');
  fs.writeFileSync(outputPath, Buffer.from(base64, 'base64'));
}

function makeSvgFavicon(color: string, label: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="${color}"/><text x="32" y="42" text-anchor="middle" font-family="Segoe UI, sans-serif" font-size="32" font-weight="700" fill="#ffffff">${label}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function makeSimpleTabHtml(title: string, accent: string, subtitle: string, iconLabel: string): string {
  const favicon = makeSvgFavicon(accent, iconLabel);
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8" /><title>${title}</title>
<link rel="icon" href="${favicon}" />
<style>
  body { margin: 0; font-family: -apple-system, "Segoe UI Variable", sans-serif; color: #f5f5f7; background: #0f1117; padding: 56px; }
  h1 { font-size: 36px; margin-bottom: 10px; color: ${accent}; }
  p { color: rgba(245,245,247,0.72); font-size: 16px; }
</style></head>
<body><h1>${title}</h1><p>${subtitle}</p></body></html>`;
}

async function startSmokeFixtureServer(): Promise<{
  baseUrl: string;
  close: () => Promise<void>;
}> {
  const designFavicon = makeSvgFavicon('#0a84ff', 'A');
  const designHtml = SAMPLE_WEB_PAGE_HTML.replace(
    '</head>',
    `<link rel="icon" href="${designFavicon}" /></head>`
  );
  const googleSquareSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><rect width="64" height="64" fill="#ffffff"/><text x="32" y="45" text-anchor="middle" font-family="Segoe UI, sans-serif" font-size="38" font-weight="700" fill="#4285f4">G</text></svg>`;
  const googleFavicon = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(googleSquareSvg)}`;
  const googleHtml = SAMPLE_WEB_PAGE_HTML.replace(
    '<title>Design Journal — Spatial Interfaces</title>',
    `<title>Google</title><link rel="icon" href="${googleFavicon}" />`
  );
  const pages = new Map<string, string>([
    ['/design', designHtml],
    ['/google', googleHtml],
    [
      '/linear',
      makeSimpleTabHtml('Linear · Product Roadmap', '#5e6ad2', 'Cycle planning & Liquid UI issues', 'L')
    ],
    [
      '/github',
      makeSimpleTabHtml('GitHub — Aphrodite', '#24292f', 'Spatial browser compositor & capsules', 'G')
    ],
    [
      '/apple',
      makeSimpleTabHtml('Apple Design — Liquid Glass', '#30d158', 'Optical refraction and depth layers', 'D')
    ],
    [
      '/nofavicon',
      `<!doctype html>
<html lang="en">
<head><meta charset="utf-8" /><title>Notes — Clean Canvas</title>
<style>
  body {
    margin: 0;
    min-height: 100vh;
    font-family: "Pretendard", "Segoe UI Variable", -apple-system, sans-serif;
    color: #f5f5f7;
    background:
      radial-gradient(circle at 22% 18%, rgba(94, 92, 230, 0.22), transparent 46%),
      radial-gradient(circle at 78% 76%, rgba(10, 132, 255, 0.18), transparent 48%),
      linear-gradient(180deg, #101219 0%, #0b0d13 100%);
    padding: 56px 72px;
    line-height: 1.6;
  }
  .eyebrow {
    font-size: 12px;
    font-weight: 600;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: rgba(245, 245, 247, 0.56);
    margin-bottom: 12px;
  }
  h1 { font-size: 38px; font-weight: 700; letter-spacing: -0.025em; margin-bottom: 14px; }
  p { color: rgba(245, 245, 247, 0.72); font-size: 16px; max-width: 620px; }
</style></head>
<body>
  <div class="eyebrow">No Favicon Fixture · Localhost</div>
  <h1>Plain monogram fallback renders cleanly on translucent glass.</h1>
  <p>This page intentionally omits a favicon link tag so the resting vertical pill displays a transparent high-contrast monogram without a muddy nested box.</p>
</body></html>`
    ]
  ]);

  const dummyInstallerBytes = Buffer.from('APHRODITE_SMOKE_INSTALLER_PAYLOAD_V9999');
  const dummyInstallerSha256 = createHash('sha256').update(dummyInstallerBytes).digest('hex');
  const tamperedInstallerBytes = Buffer.from('APHRODITE_SMOKE_INSTALLER_PAYLOAD_V99910');

  let boundPort = 0;
  const server = http.createServer((req, res) => {
    const reqPath = (req.url ?? '/').split('?')[0];
    if (reqPath === '/updater/Aphrodite-Setup-99.9.9.exe') {
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Length': String(dummyInstallerBytes.byteLength)
      });
      res.end(dummyInstallerBytes);
      return;
    }
    if (reqPath === '/updater/Aphrodite-Setup-99.9.10.exe') {
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Length': String(tamperedInstallerBytes.byteLength)
      });
      res.end(tamperedInstallerBytes);
      return;
    }
    if (reqPath === '/updater/SHA256SUMS.txt') {
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(`${dummyInstallerSha256}  Aphrodite-Setup-99.9.9.exe\n`);
      return;
    }
    if (reqPath === '/updater/SHA256SUMS-tampered.txt') {
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(`${'0'.repeat(64)}  Aphrodite-Setup-99.9.10.exe\n`);
      return;
    }
    if (reqPath === '/updater/latest.json') {
      const origin = `http://127.0.0.1:${boundPort}`;
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          tag_name: 'v99.9.9',
          name: 'Release build - v99.9.9',
          body: 'Test release',
          html_url: `${origin}/updater/release-99.9.9`,
          assets: [
            {
              name: 'Aphrodite-Setup-99.9.9.exe',
              browser_download_url: `${origin}/updater/Aphrodite-Setup-99.9.9.exe`,
              size: dummyInstallerBytes.byteLength
            },
            {
              name: 'SHA256SUMS.txt',
              browser_download_url: `${origin}/updater/SHA256SUMS.txt`,
              size: 128
            }
          ]
        })
      );
      return;
    }
    if (reqPath === '/updater/latest-tampered.json') {
      const origin = `http://127.0.0.1:${boundPort}`;
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          tag_name: 'v99.9.10',
          name: 'Release build - v99.9.10',
          body: 'Tampered test release',
          html_url: `${origin}/updater/release-99.9.10`,
          assets: [
            {
              name: 'Aphrodite-Setup-99.9.10.exe',
              browser_download_url: `${origin}/updater/Aphrodite-Setup-99.9.10.exe`,
              size: tamperedInstallerBytes.byteLength
            },
            {
              name: 'SHA256SUMS.txt',
              browser_download_url: `${origin}/updater/SHA256SUMS-tampered.txt`,
              size: 128
            }
          ]
        })
      );
      return;
    }
    const body = pages.get(reqPath) ?? designHtml;
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(body);
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  boundPort = port;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
      })
  };
}

async function captureSmokeScreenshots(
  ctx: AppCoordinatorContext,
  mainInst: BrowserInstance,
  screenshotDir: string,
  fixtureBaseUrl: string
): Promise<void> {
  fs.mkdirSync(screenshotDir, { recursive: true });

  for (const tab of [...mainInst.tabManager.getTabs()]) {
    await mainInst.tabManager.closeTab(tab.id);
  }
  ctx.setOverlayMode(mainInst, 'none');
  mainInst.viewCoordinator.setDockHoverOpen(false);
  mainInst.viewCoordinator.resetScrollPhase(ctx.stateStore.getSettings());

  ctx.stateStore.updateSettings({
    onboardingCompleted: true,
    sidebarMode: 'expanded',
    essentialsEnabled: true,
    showEmptyClock: true,
    clockFormat: '24h',
    addressBarFormat: 'domain',
    searchTooltipsEnabled: true,
    commandDropdownDirection: 'down',
    commandSuggestionOrder: 'autocomplete-first',
    commandShowAutocomplete: true,
    commandShowSites: true,
    defaultZoomFactor: 1,
    theme: {
      ...DEFAULT_THEME,
      colorScheme: 'dark',
      material: 'acrylic',
      glassOpacity: 0.78,
      accentColor: '#0a84ff',
      sidebarPosition: 'left',
      uiDensity: 'compact',
      borderRadius: 15,
      padding: 6,
      sidebarWidth: 236,
      scrollTopBarMode: 'dynamic-pill'
    }
  });
  ctx.syncAllWindowsAppearance();
  ctx.broadcastAllInstances();

  const win = mainInst.windowManager.win;
  if (mainInst.windowManager.isFullscreen()) {
    mainInst.windowManager.toggleFullscreen();
  }
  if (mainInst.windowManager.isMaximized()) {
    mainInst.windowManager.toggleMaximize();
  }
  win.setContentSize(1360, 880);
  win.center();
  win.show();

  const shellWc = win.webContents;
  const ovWc = mainInst.viewCoordinator.overlayView.webContents;

  await waitForCondition(
    async () =>
      Boolean(
        mainInst.tabManager.getTabs().length === 0 &&
          mainInst.overlayMode === 'none' &&
          (await shellWc.executeJavaScript(
            '(() => { const el = document.querySelector("[data-empty-clock]"); return Boolean(el && getComputedStyle(el).opacity === "1"); })()'
          )) &&
          (await ovWc.executeJavaScript(
            '(() => { const shell = document.querySelector(".command-shell"); return Boolean(shell && getComputedStyle(shell).opacity === "0" && document.activeElement?.tagName === "INPUT"); })()'
          ))
      ),
    2000
  );

  ovWc.focus();
  await ovWc.insertText('네이버 날씨');

  await waitForCondition(
    async () =>
      Boolean(
        mainInst.overlayMode === 'command-new' &&
          (await ovWc.executeJavaScript(`(() => {
            const container = document.querySelector('[data-command-container]');
            const input = document.querySelector('.command-input');
            return Boolean(
              container &&
              getComputedStyle(container).opacity === '1' &&
              input &&
              input.value === '네이버 날씨'
            );
          })()`))
      ),
    2000
  );
  await waitForPaint(480);

  // 1. Instant type-to-search triggered from 0-tab clock screen ('네이버 날씨' inside Zen command bar)
  await captureCompositedWindowPng(
    ctx,
    mainInst,
    join(screenshotDir, '01-zero-tab-instant-type-search.png')
  );

  ctx.setOverlayMode(mainInst, 'none');
  await waitForPaint(240);

  // 2 & 3. Dark webpage + scroll collapsed: corner window controls & 336px center notch
  const darkTabId = await mainInst.tabManager.createTab(`${fixtureBaseUrl}/sample`);
  await waitForCondition(
    () => {
      const t = mainInst.tabManager.getActiveTab();
      return Boolean(t?.view && !t.view.webContents.isLoading());
    },
    3000
  );
  await waitForPaint(260);

  mainInst.viewCoordinator.setScrollCollapsed(true, ctx.stateStore.getSettings());
  ctx.broadcastToInstance(mainInst);
  await waitForCondition(
    () => mainInst.viewCoordinator.getTopBarScrollPhase() === 'hover-lip',
    1500
  );
  await waitForPaint(260);

  ctx.setOverlayMode(mainInst, 'floating-window-controls');
  await waitForCondition(
    async () =>
      mainInst.overlayMode === 'floating-window-controls' &&
      Boolean(
        await ovWc.executeJavaScript(
          'Boolean(document.querySelector("[data-floating-window-controls]"))'
        )
      ),
    1500
  );
  await waitForPaint(420);
  await captureCompositedWindowPng(
    ctx,
    mainInst,
    join(screenshotDir, '01-corner-window-controls.png')
  );

  ctx.setOverlayMode(mainInst, 'floating-topbar');
  await waitForCondition(
    async () =>
      mainInst.overlayMode === 'floating-topbar' &&
      Boolean(
        await ovWc.executeJavaScript(
          'Boolean(document.querySelector(".caelestia-notch .notch-url-pill"))'
        )
      ),
    1500
  );
  await waitForPaint(420);
  await captureCompositedWindowPng(
    ctx,
    mainInst,
    join(screenshotDir, '02-center-notch-336.png')
  );

  ctx.setOverlayMode(mainInst, 'none');
  mainInst.viewCoordinator.setScrollCollapsed(false, ctx.stateStore.getSettings());
  ctx.broadcastToInstance(mainInst);
  await mainInst.tabManager.closeTab(darkTabId);
  await waitForPaint(200);

  console.log(`[Smoke] Captured 3 QA screenshots into ${screenshotDir}`);
}

export async function runSmokeSuite(
  ctx: AppCoordinatorContext,
  mainInst: BrowserInstance
): Promise<void> {
  const smokeEntryUptimeMs = Math.round(process.uptime() * 1000);
  console.log(`[Smoke] Process uptime at smoke entry: ${smokeEntryUptimeMs}ms`);

  const fixtureServer = await startSmokeFixtureServer();
  const sampleDesignUrl = `${fixtureServer.baseUrl}/design`;

  const shellWc = mainInst.windowManager.win.webContents;
  const dockWc = mainInst.viewCoordinator.dockView.webContents;
  const ovWc = mainInst.viewCoordinator.overlayView.webContents;
  // Ensure the main window is shown & unoccluded so WebContentsView resize, CSS transitions, and rAF tick cleanly during smoke
  mainInst.windowManager.win.setAlwaysOnTop(true);
  if (!mainInst.windowManager.win.isVisible()) {
    mainInst.windowManager.win.show();
  }
  mainInst.windowManager.win.moveTop();
  shellWc.setBackgroundThrottling(false);
  dockWc.setBackgroundThrottling(false);
  ovWc.setBackgroundThrottling(false);

  // 0. Default startup with 0 tabs: acrylic + compact auto-hide dock + dockNewTabPosition='top' + glassOpacity >= 0.78 + Zero-Tab Clock Canvas + portal roots + migration
  const initialSettings = ctx.stateStore.getSettings();
  const defaultsOk =
    initialSettings.theme.material === 'acrylic' &&
    initialSettings.sidebarMode === 'compact' &&
    initialSettings.theme.dockNewTabPosition === 'top' &&
    initialSettings.theme.glassOpacity >= 0.78 &&
    initialSettings.commandDropdownDirection === 'down' &&
    initialSettings.commandSuggestionOrder === 'autocomplete-first';

  // Verify no [aria-label="사이드바 전환"] button exists in shell/App.svelte
  const noSidebarToggleBtnOk = Boolean(
    await shellWc.executeJavaScript(
      '!document.querySelector(\'[aria-label="사이드바 전환"]\')'
    )
  );

  // Verify shell-root, dockView, and overlay-theme-root expose data-portal-root
  const shellPortalOk = Boolean(
    await shellWc.executeJavaScript(
      'Boolean(document.querySelector(".shell-root[data-portal-root]"))'
    )
  );
  const dockPortalOk = await waitForCondition(
    async () =>
      Boolean(
        await dockWc.executeJavaScript(
          'Boolean(document.querySelector(".overlay-theme-root[data-portal-root]"))'
        )
      ),
    2000
  );
  const overlayPortalOk = Boolean(
    await ovWc.executeJavaScript(
      'Boolean(document.querySelector(".overlay-theme-root[data-portal-root]"))'
    )
  );
  const portalRootsOk = shellPortalOk && dockPortalOk && overlayPortalOk;

  // Verify LocalStateStore uiMigrationVersion: 6 one-time migration on a temp userData dir:
  //   - sidebarMode migrates to 'expanded' & dockNewTabPosition defaults to 'top'
  //   - legacy 'blur' -> 'acrylic' and 'always-pill' -> 'dynamic-pill'
  //   - explicit valid user choices (mica/tabbed/solid, fixed, glassOpacity, dockNewTabPosition='bottom') are preserved
  let migrationV6Ok = false;
  let migrationDiag: Record<string, unknown> | null = null;
  const origGetPath = app.getPath.bind(app);
  const tempMigDir = fs.mkdtempSync(join(os.tmpdir(), 'aphrodite-mig-v6-'));
  try {
    const legacyPath = join(tempMigDir, 'settings.json');
    fs.writeFileSync(
      legacyPath,
      JSON.stringify(
        {
          uiMigrationVersion: 4,
          sidebarMode: 'compact',
          theme: {
            ...DEFAULT_THEME,
            material: 'blur',
            scrollTopBarMode: 'fixed',
            glassOpacity: 0.62,
            dockNewTabPosition: undefined
          }
        },
        null,
        2
      ),
      'utf8'
    );
    app.getPath = ((name: Parameters<typeof app.getPath>[0]) =>
      name === 'userData' ? tempMigDir : origGetPath(name)) as typeof app.getPath;

    const migratedStore = new LocalStateStore();
    const migratedSettings = migratedStore.getSettings();
    const persistedAfterMig = JSON.parse(fs.readFileSync(legacyPath, 'utf8')) as {
      uiMigrationVersion?: number;
      sidebarMode?: string;
      theme?: {
        material?: string;
        scrollTopBarMode?: string;
        glassOpacity?: number;
        dockNewTabPosition?: string;
      };
    };
    const firstPassOk =
      migratedSettings.theme.material === 'acrylic' &&
      migratedSettings.sidebarMode === 'compact' &&
      migratedSettings.theme.dockNewTabPosition === 'top' &&
      migratedSettings.theme.scrollTopBarMode === 'fixed' &&
      Math.abs(migratedSettings.theme.glassOpacity - 0.62) < 0.01 &&
      (persistedAfterMig.uiMigrationVersion ?? 0) >= 8 &&
      persistedAfterMig.theme?.material === 'acrylic' &&
      persistedAfterMig.theme?.scrollTopBarMode === 'fixed' &&
      persistedAfterMig.theme?.dockNewTabPosition === 'top' &&
      persistedAfterMig.sidebarMode === 'compact' &&
      Math.abs((persistedAfterMig.theme?.glassOpacity ?? 0) - 0.62) < 0.01;

    // Also verify v4 -> v8 preserves explicit valid user choices (mica, glassOpacity, dockNewTabPosition='bottom')
    // while remapping legacy 'always-pill' -> 'dynamic-pill' and migrating sidebarMode='compact'
    fs.writeFileSync(
      legacyPath,
      JSON.stringify(
        {
          uiMigrationVersion: 4,
          sidebarMode: 'mini',
          theme: {
            ...DEFAULT_THEME,
            material: 'mica',
            scrollTopBarMode: 'always-pill',
            glassOpacity: 0.55,
            dockNewTabPosition: 'bottom'
          }
        },
        null,
        2
      ),
      'utf8'
    );
    const preservedUserStore = new LocalStateStore();
    const preservedUserSettings = preservedUserStore.getSettings();
    const preserveExplicitPassOk =
      preservedUserSettings.theme.material === 'mica' &&
      preservedUserSettings.sidebarMode === 'compact' &&
      preservedUserSettings.theme.scrollTopBarMode === 'dynamic-pill' &&
      preservedUserSettings.theme.dockNewTabPosition === 'bottom' &&
      Math.abs(preservedUserSettings.theme.glassOpacity - 0.55) < 0.01;

    preservedUserStore.updateSettings({
      sidebarMode: 'compact',
      theme: {
        ...preservedUserSettings.theme,
        material: 'tabbed',
        glassOpacity: 0.55,
        dockNewTabPosition: 'bottom'
      }
    });
    await preservedUserStore.flush();

    const reloadedStore = new LocalStateStore();
    const reloadedSettings = reloadedStore.getSettings();
    const secondPassOk =
      reloadedSettings.theme.material === 'tabbed' &&
      reloadedSettings.sidebarMode === 'compact' &&
      reloadedSettings.theme.dockNewTabPosition === 'bottom' &&
      Math.abs(reloadedSettings.theme.glassOpacity - 0.55) < 0.01;

    migrationV6Ok = firstPassOk && preserveExplicitPassOk && secondPassOk;
    if (!migrationV6Ok) {
      migrationDiag = {
        firstPassOk,
        preserveExplicitPassOk,
        secondPassOk,
        persistedAfterMig,
        preservedUserSettings,
        reloadedSettings
      };
    }
  } finally {
    app.getPath = origGetPath;
    fs.rmSync(tempMigDir, { recursive: true, force: true });
  }

  const zeroTabClockOk = await waitForCondition(
    async () =>
      Boolean(
        mainInst.tabManager.getTabs().length === 0 &&
          (await shellWc.executeJavaScript(`(() => {
            const clock = document.querySelector('[data-empty-clock]');
            const hasClockTime = Boolean(document.querySelector('.clock-time'));
            const noShortcutTiles =
              document.querySelectorAll('.newtab-tile, .essential-tile, .shortcut-tile').length === 0;
            const noDuplicateSearch =
              document.querySelectorAll('.newtab-search-input, main input').length === 0;
            const noLegacyBg = !document.querySelector('.background-stage');
            return Boolean(clock && hasClockTime && noShortcutTiles && noDuplicateSearch && noLegacyBg);
          })()`))
      ),
    2000
  );

  // Verify Zero-Tab clock is horizontally dead-center on window (<= 3px)
  const clockCenterDiag = (await shellWc.executeJavaScript(`(() => {
    const clockEl = document.querySelector('[data-empty-clock]');
    const timeEl = document.querySelector('.clock-time');
    if (!clockEl || !timeEl) return null;
    const stageRect = clockEl.getBoundingClientRect();
    const timeRect = timeEl.getBoundingClientRect();
    const winW = window.innerWidth;
    const stageDelta = Math.abs((stageRect.left + stageRect.width / 2) - winW / 2);
    const timeDelta = Math.abs((timeRect.left + timeRect.width / 2) - winW / 2);
    return { winW, stageDelta, timeDelta, opacity: getComputedStyle(clockEl).opacity };
  })()`)) as { winW: number; stageDelta: number; timeDelta: number; opacity: string } | null;
  const clockCenteredOk = Boolean(
    clockCenterDiag && clockCenterDiag.stageDelta <= 3 && clockCenterDiag.timeDelta <= 3
  );

  // Verify clock becomes occluded (opacity === '0') when settings-modal is open
  ctx.setOverlayMode(mainInst, 'settings-modal');
  const clockOccludedWhenOpen = await waitForCondition(
    async () =>
      Boolean(
        await shellWc.executeJavaScript(`(() => {
          const el = document.querySelector('[data-empty-clock]');
          return Boolean(el && getComputedStyle(el).opacity === '0');
        })()`)
      ),
    1500
  );
  ctx.setOverlayMode(mainInst, 'none');
  const clockVisibleWhenClosed = await waitForCondition(
    async () =>
      Boolean(
        await shellWc.executeJavaScript(`(() => {
          const el = document.querySelector('[data-empty-clock]');
          return Boolean(el && getComputedStyle(el).opacity === '1');
        })()`)
      ),
    1500
  );
  const clockAfterCloseDiag = (await shellWc.executeJavaScript(`(() => {
    const el = document.querySelector('[data-empty-clock]');
    return el ? { className: el.className, opacity: getComputedStyle(el).opacity, hidden: document.hidden, vis: document.visibilityState } : null;
  })()`)) as { className: string; opacity: string; hidden: boolean; vis: string } | null;
  const clockOccludedOnModalOk = clockOccludedWhenOpen && clockVisibleWhenClosed;

  // Verify clockFormat live toggle (24h <-> 12h) on Zero-Tab Clock Canvas
  const previousClockFormat = ctx.stateStore.getSettings().clockFormat;
  const clock24hInitialOk = await waitForCondition(
    async () =>
      Boolean(
        ctx.stateStore.getSettings().clockFormat === '24h' &&
          (await shellWc.executeJavaScript(
            'Boolean(document.querySelector(".clock-time") && !document.querySelector(".clock-period"))'
          ))
      ),
    1500
  );
  await shellWc.executeJavaScript('window.aphrodite.updateSettings({ clockFormat: "12h" })');
  const clock12hOk = await waitForCondition(
    async () =>
      Boolean(
        ctx.stateStore.getSettings().clockFormat === '12h' &&
          (await shellWc.executeJavaScript(
            '(() => { const p = document.querySelector(".clock-period")?.textContent?.trim(); return p === "AM" || p === "PM"; })()'
          ))
      ),
    1500
  );
  await shellWc.executeJavaScript(
    `window.aphrodite.updateSettings({ clockFormat: ${JSON.stringify(previousClockFormat)} })`
  );
  const clockRestoredOk = await waitForCondition(
    async () =>
      Boolean(
        ctx.stateStore.getSettings().clockFormat === previousClockFormat &&
          (await shellWc.executeJavaScript('!document.querySelector(".clock-period")'))
      ),
    1500
  );
  const clockFormatOk = clock24hInitialOk && clock12hOk && clockRestoredOk;

  // Complete onboarding so subsequent checks run in normal state
  ctx.stateStore.updateSettings({ onboardingCompleted: true });
  ctx.broadcastAllInstances();
  await waitForPaint(80);

  // 0b. Verify snapshot.isWindowFocused boolean & unfocused dark charcoal fallback on .shell-root
  const windowFocusedDiag = (await shellWc.executeJavaScript(`(async () => {
    const snap = await window.aphrodite.getSnapshot();
    const hasFocusedBool = typeof snap?.isWindowFocused === 'boolean';
    const root = document.querySelector('.shell-root');
    if (!root) return { hasFocusedBool, bg: '', ok: false };
    const prev = root.getAttribute('data-window-focused');
    let bg = '';
    let r = 999, g = 999, b = 999, a = 0;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      root.setAttribute('data-window-focused', 'false');
      await new Promise((res) => setTimeout(res, 260));
      if (root.getAttribute('data-window-focused') !== 'false') continue;
      bg = getComputedStyle(root).backgroundColor;
      const m = bg.match(/rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)(?:,\\s*([\\d.]+))?\\)/);
      r = m ? Number(m[1]) : 999;
      g = m ? Number(m[2]) : 999;
      b = m ? Number(m[3]) : 999;
      a = m ? (m[4] !== undefined ? Number(m[4]) : 1) : 0;
      if (a >= 0.95 && r <= 25 && g <= 25 && b <= 25) break;
    }
    if (prev !== null) root.setAttribute('data-window-focused', prev);
    else root.removeAttribute('data-window-focused');
    return {
      hasFocusedBool,
      isWindowFocused: snap?.isWindowFocused,
      bg,
      r, g, b, a,
      ok: hasFocusedBool && a >= 0.95 && r <= 25 && g <= 25 && b <= 25
    };
  })()`)) as {
    hasFocusedBool: boolean;
    isWindowFocused?: boolean;
    bg: string;
    r?: number;
    g?: number;
    b?: number;
    a?: number;
    ok: boolean;
  };
  const unfocusedFallbackOk = Boolean(windowFocusedDiag.ok);

  // 0c. Zero-tab & Zero-shell-rail guard: shell has NO left sidebar rail; dockView renders unified 56x56px .dock-capsule containing 48x48px [data-dock-plus]
  const prevEssentialsForZeroTab = ctx.stateStore.getSettings().essentialsEnabled;
  ctx.stateStore.updateSettings({ essentialsEnabled: false });
  ctx.broadcastAllInstances();
  const zeroTabDomDiag = await (async () => {
    await waitForCondition(
      async () =>
        Boolean(
          await dockWc.executeJavaScript(
            'Boolean(document.querySelector(".dock-capsule") && document.querySelector(".dock-capsule [data-dock-plus]") && document.querySelectorAll("[data-dock-item]").length === 0)'
          )
        ),
      1500
    );
    const shellHasLegacyRail = Boolean(
      await shellWc.executeJavaScript(
        'Boolean(document.querySelector(".sidebar, .mini-rail, .pinned-capsule-rail, .mini-unified-pill, .mini-plus-orb"))'
      )
    );
    const dockDiag = (await dockWc.executeJavaScript(`(() => {
      const capsule = document.querySelector('.dock-capsule');
      const plusEl = document.querySelector('[data-dock-plus]');
      const capsuleRect = capsule?.getBoundingClientRect();
      const plusRect = plusEl?.getBoundingClientRect();
      return {
        hasCapsule: Boolean(capsule),
        hasPlus: Boolean(plusEl),
        plusInsideCapsule: Boolean(plusEl?.closest('.dock-capsule')),
        dividerCount: capsule?.querySelectorAll('.dock-divider').length ?? 0,
        capsuleWidth: capsuleRect ? Number(capsuleRect.width.toFixed(1)) : 0,
        capsuleHeight: capsuleRect ? Number(capsuleRect.height.toFixed(1)) : 0,
        plusWidth: plusRect ? Number(plusRect.width.toFixed(1)) : 0,
        plusHeight: plusRect ? Number(plusRect.height.toFixed(1)) : 0
      };
    })()`)) as {
      hasCapsule: boolean;
      hasPlus: boolean;
      plusInsideCapsule: boolean;
      dividerCount: number;
      capsuleWidth: number;
      capsuleHeight: number;
      plusWidth: number;
      plusHeight: number;
    };
    return { shellHasLegacyRail, ...dockDiag };
  })();
  ctx.stateStore.updateSettings({ essentialsEnabled: prevEssentialsForZeroTab });
  ctx.broadcastAllInstances();
  const zeroTabGuardOk =
    !zeroTabDomDiag.shellHasLegacyRail &&
    zeroTabDomDiag.hasCapsule &&
    zeroTabDomDiag.hasPlus &&
    zeroTabDomDiag.plusInsideCapsule &&
    zeroTabDomDiag.dividerCount === 0 &&
    Math.abs(zeroTabDomDiag.capsuleWidth - 56) <= 1.5 &&
    Math.abs(zeroTabDomDiag.capsuleHeight - 56) <= 2.5 &&
    Math.abs(zeroTabDomDiag.plusWidth - 48) <= 1.5 &&
    Math.abs(zeroTabDomDiag.plusHeight - 48) <= 1.5;

  // 0d. Zero-tab visible dark recessed Safari Smart Search Field (border-radius: 10px, max-width: 296px, Ctrl+T badge)
  const zeroTabSafariDiag = (await shellWc.executeJavaScript(`(() => {
    const outer = document.querySelector('.address-capsule');
    const trigger = outer?.querySelector('[data-address-capsule]');
    const kbd = outer?.querySelector('.capsule-shortcut');
    if (!outer || !trigger) return { ok: false, hasOuter: Boolean(outer), hasTrigger: Boolean(trigger) };
    const outerCs = getComputedStyle(outer);
    const outerRect = outer.getBoundingClientRect();
    const parseAlpha = (c) => {
      const m = c.match(/rgba?\\(\\s*\\d+,\\s*\\d+,\\s*\\d+(?:,\\s*([\\d.]+))?\\s*\\)/);
      if (!m) return 0;
      return m[1] !== undefined ? Number(m[1]) : 1;
    };
    const alpha = parseAlpha(outerCs.backgroundColor);
    const outerRadius = parseFloat(outerCs.borderTopLeftRadius) || 0;
    const shortcutText = kbd?.textContent?.trim() ?? '';
    const isSafariRadius = Math.abs(outerRadius - 10) <= 1;
    return {
      ok: isSafariRadius && outerRect.width <= 297 && alpha >= 0.5 && shortcutText === 'Ctrl+T',
      bg: outerCs.backgroundColor,
      alpha,
      width: Number(outerRect.width.toFixed(1)),
      outerBorderRadius: outerCs.borderTopLeftRadius,
      shortcutText
    };
  })()`)) as {
    ok: boolean;
    bg?: string;
    alpha?: number;
    width?: number;
    outerBorderRadius?: string;
    shortcutText?: string;
  };
  const zeroTabSafariTopBarOk = Boolean(zeroTabSafariDiag.ok);

  // 0e. Instant Type-to-Search on 0-Tab Empty Screen (standby catcher + real ovWc.insertText Korean IME input)
  for (const tab of [...mainInst.tabManager.getTabs()]) {
    await mainInst.tabManager.closeTab(tab.id);
  }
  ctx.setOverlayMode(mainInst, 'none');
  mainInst.viewCoordinator.focusOverlay();

  let zeroTabStandbyDiag: Record<string, unknown> | null = null;
  const zeroTabStandbyReadyOk = await waitForCondition(async () => {
    const ovBounds = mainInst.viewCoordinator.overlayView.getBounds();
    const [winW, winH] = mainInst.windowManager.win.getContentSize();
    const expectedX = Math.max(0, winW - 2);
    const expectedY = Math.max(0, winH - 2);
    const clockVisible = Boolean(
      await shellWc.executeJavaScript(
        '(() => { const el = document.querySelector("[data-empty-clock]"); return Boolean(el && getComputedStyle(el).opacity === "1"); })()'
      )
    );
    const ovStandby = (await ovWc.executeJavaScript(`(() => {
      const shell = document.querySelector('.command-shell');
      const container = document.querySelector('[data-command-container]');
      const input = document.querySelector('.command-input');
      return {
        hasShell: Boolean(shell),
        shellOpacity: shell ? getComputedStyle(shell).opacity : null,
        hasContainer: Boolean(container),
        activeTag: document.activeElement?.tagName ?? null,
        inputValue: input ? input.value : null
      };
    })()`)) as {
      hasShell: boolean;
      shellOpacity: string | null;
      hasContainer: boolean;
      activeTag: string | null;
      inputValue: string | null;
    };
    zeroTabStandbyDiag = {
      tabCount: mainInst.tabManager.getTabs().length,
      overlayMode: mainInst.overlayMode,
      winW,
      winH,
      expectedX,
      expectedY,
      ovBounds,
      clockVisible,
      ovStandby
    };
    return (
      mainInst.tabManager.getTabs().length === 0 &&
      mainInst.overlayMode === 'none' &&
      ovBounds.x === expectedX &&
      ovBounds.y === expectedY &&
      ovBounds.width === 2 &&
      ovBounds.height === 2 &&
      clockVisible &&
      ovStandby.hasShell &&
      ovStandby.shellOpacity === '0' &&
      !ovStandby.hasContainer &&
      ovStandby.activeTag === 'INPUT'
    );
  }, 2000);

  ovWc.focus();
  await ovWc.insertText('네이버 날씨');

  let zeroTabInstantTriggeredDiag: Record<string, unknown> | null = null;
  const zeroTabInstantTriggeredOk = await waitForCondition(async () => {
    const ovState = (await ovWc.executeJavaScript(`(() => {
      const container = document.querySelector('[data-command-container]');
      const input = document.querySelector('.command-input');
      return {
        hasContainer: Boolean(container),
        containerOpacity: container ? getComputedStyle(container).opacity : null,
        inputValue: input ? input.value : null
      };
    })()`)) as {
      hasContainer: boolean;
      containerOpacity: string | null;
      inputValue: string | null;
    };
    zeroTabInstantTriggeredDiag = {
      overlayMode: mainInst.overlayMode,
      ovState
    };
    return (
      mainInst.overlayMode === 'command-new' &&
      ovState.hasContainer &&
      ovState.containerOpacity !== '0' &&
      ovState.inputValue === '네이버 날씨'
    );
  }, 2000);

  ctx.setOverlayMode(mainInst, 'none');

  let zeroTabStandbyResetDiag: Record<string, unknown> | null = null;
  const zeroTabStandbyResetOk = await waitForCondition(async () => {
    const ovState = (await ovWc.executeJavaScript(`(() => {
      const shell = document.querySelector('.command-shell');
      const container = document.querySelector('[data-command-container]');
      const input = document.querySelector('.command-input');
      return {
        hasShell: Boolean(shell),
        shellOpacity: shell ? getComputedStyle(shell).opacity : null,
        hasContainer: Boolean(container),
        inputValue: input ? input.value : null,
        activeTag: document.activeElement?.tagName ?? null
      };
    })()`)) as {
      hasShell: boolean;
      shellOpacity: string | null;
      hasContainer: boolean;
      inputValue: string | null;
      activeTag: string | null;
    };
    zeroTabStandbyResetDiag = {
      overlayMode: mainInst.overlayMode,
      ovState
    };
    return (
      mainInst.overlayMode === 'none' &&
      ovState.hasShell &&
      ovState.shellOpacity === '0' &&
      !ovState.hasContainer &&
      ovState.inputValue === '' &&
      ovState.activeTag === 'INPUT'
    );
  }, 2000);

  // Verify opening a new tab from 0-tab screen syncs overlayView (tabs.length > 0) and focuses the new tab instead of overlayView
  mainInst.windowManager.win.focus();
  ovWc.focus();
  await ovWc.insertText(sampleDesignUrl);
  await waitForCondition(() => mainInst.overlayMode === 'command-new', 1500);
  await ovWc.executeJavaScript(`(() => {
    const form = document.querySelector('.command-capsule');
    form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  })()`);

  let zeroTabOpenTabSyncFocusDiag: Record<string, unknown> | null = null;
  const zeroTabOpenTabSyncFocusOk = await waitForCondition(async () => {
    const tabs = mainInst.tabManager.getTabs();
    const active = mainInst.tabManager.getActiveTab();
    const ovBounds = mainInst.viewCoordinator.overlayView.getBounds();
    const ovSnapTabCount = (await ovWc.executeJavaScript(
      '(async () => (await window.aphrodite.getSnapshot())?.tabs?.length ?? -1)()'
    )) as number;
    const ovHasStandbyCatcher = Boolean(
      await ovWc.executeJavaScript(
        'Boolean(document.querySelector(".command-shell.standby-catcher, [data-command-container]"))'
      )
    );
    const ovFocused = ovWc.isFocused();
    const tabFocused = Boolean(
      active?.view && !active.view.webContents.isDestroyed() && active.view.webContents.isFocused()
    );
    const winFocused = mainInst.windowManager.win.isFocused();
    zeroTabOpenTabSyncFocusDiag = {
      tabCount: tabs.length,
      overlayMode: mainInst.overlayMode,
      ovBounds,
      ovSnapTabCount,
      ovHasStandbyCatcher,
      ovFocused,
      tabFocused,
      winFocused
    };
    return (
      tabs.length > 0 &&
      mainInst.overlayMode === 'none' &&
      ovBounds.width === 0 &&
      ovBounds.height === 0 &&
      ovSnapTabCount > 0 &&
      !ovHasStandbyCatcher &&
      !ovFocused &&
      (!winFocused || tabFocused)
    );
  }, 2500);

  for (const tab of [...mainInst.tabManager.getTabs()]) {
    await mainInst.tabManager.closeTab(tab.id);
  }
  ctx.setOverlayMode(mainInst, 'none');

  const zeroTabInstantTypeSearchOk =
    zeroTabStandbyReadyOk &&
    zeroTabInstantTriggeredOk &&
    zeroTabStandbyResetOk &&
    zeroTabOpenTabSyncFocusOk;

  // 1. Win32 backdrop & Overlay theme attribute sync
  mainInst.windowManager.applyBackdrop('mica', true, true);
  mainInst.windowManager.applyBackdrop('tabbed', true, true);
  mainInst.windowManager.applyBackdrop('solid', false, true);
  mainInst.windowManager.applyBackdrop('acrylic', true, true);
  ctx.broadcastAllInstances();
  await waitForPaint(120);

  const overlayAttrsOk = Boolean(
    await ovWc.executeJavaScript(
      '(() => { const el = document.querySelector(".overlay-theme-root"); return Boolean(el && el.getAttribute("data-theme") === "dark-vibrancy" && el.getAttribute("data-solid") === "false"); })()'
    )
  );

  // Fullscreen toggle check (enter + exit)
  mainInst.windowManager.toggleFullscreen();
  const enteredFs = mainInst.windowManager.isFullscreen();
  mainInst.windowManager.toggleFullscreen();
  const exitedFs = !mainInst.windowManager.isFullscreen();
  const fullscreenOk = enteredFs && exitedFs;

  // 1a. Create tab, verify z-order (activeTabView < dockView < overlayView), full-width webpage (stageLeft === pad) in ALL modes
  // Use sidebarMode: 'expanded' for static dock geometry checks (compact auto-hide is tested separately in dockAutoHideAndMediaOk)
  ctx.stateStore.updateSettings({ sidebarMode: 'expanded' });
  ctx.broadcastAllInstances();
  const createdTabId = await mainInst.tabManager.createTab(sampleDesignUrl, true);
  const activeTab = mainInst.tabManager.getActiveTab();
  const layoutPad = ctx.stateStore.getSettings().theme.padding;
  const expectedDockRestW = layoutPad + 6 + 96;
  const expectedDockHoverW = layoutPad + 6 + 360;
  const tabAttached = Boolean(
    createdTabId &&
      mainInst.tabManager.getActiveTabId() === createdTabId &&
      activeTab?.view &&
      isViewZOrderValid(mainInst) &&
      activeTab.view.getBounds().width > 200 &&
      activeTab.view.getBounds().height > 200
  );

  const compactTopBarY = 40 + layoutPad;
  const comfortableTopBarY = 44 + layoutPad;
  const getWinContentSize = () => mainInst.windowManager.win.getContentSize();
  const getWinContentW = () => getWinContentSize()[0];

  // Full-width webpage in expanded mode (zero left sidebar gutter: stageLeft === pad, stageW === winW - pad * 2)
  const fullWidthExpandedOk = await waitForCondition(() => {
    const b = activeTab?.view?.getBounds();
    const [winW] = getWinContentSize();
    return Boolean(
      b &&
        b.x === layoutPad &&
        b.width === Math.max(0, winW - layoutPad * 2) &&
        b.y === compactTopBarY
    );
  }, 1500);

  // Active web tab Safari 336px dark recessed address bar check (borderRadius: 10px, transparent ShieldCheck bg)
  let activeSafariDiag: {
    ok: boolean;
    outerWidth?: number;
    outerRadius?: number;
    shieldBg?: string;
    hasShield?: boolean;
    hasStar?: boolean;
    hasReload?: boolean;
    strayTopLeftReload?: boolean;
    hasIcon?: boolean;
    hasLabel?: boolean;
    triggerCenterDelta?: number;
  } = { ok: false };
  const activeSafariPillOk = await waitForCondition(async () => {
    activeSafariDiag = (await shellWc.executeJavaScript(`(() => {
      const outer = document.querySelector('.address-capsule');
      const leftSlot = outer?.querySelector('.capsule-slot.left');
      const rightSlot = outer?.querySelector('.capsule-slot.right');
      const trigger = outer?.querySelector('[data-address-capsule]');
      const shieldBtn = leftSlot?.querySelector('button[aria-label*="광고 차단"]');
      const starBtn = rightSlot?.querySelector('button[aria-label*="북마크"]');
      const reloadBtn = rightSlot?.querySelector('button[aria-label*="새로고침"], button[aria-label*="로딩"]');
      const strayTopLeftReload = Boolean(
        document.querySelector('.top-left button[aria-label*="새로고침"], .top-left button[aria-label*="로딩"]')
      );
      if (!outer || !trigger || !shieldBtn) {
        return { ok: false, hasOuter: Boolean(outer), hasTrigger: Boolean(trigger), hasShield: Boolean(shieldBtn) };
      }
      const outerCs = getComputedStyle(outer);
      const outerRadius = parseFloat(outerCs.borderTopLeftRadius) || 0;
      const outerRect = outer.getBoundingClientRect();
      const triggerRect = trigger.getBoundingClientRect();
      const shieldBg = getComputedStyle(shieldBtn).backgroundColor;
      const triggerCenterDelta = Math.abs((triggerRect.left + triggerRect.width / 2) - (outerRect.left + outerRect.width / 2));
      const hasIcon = Boolean(trigger.querySelector('.capsule-icon svg'));
      const hasLabel = Boolean(trigger.querySelector('.capsule-label')?.textContent?.trim());
      return {
        ok:
          Math.abs(outerRadius - 10) <= 1 &&
          outerRect.width <= 337 &&
          shieldBg === 'rgba(0, 0, 0, 0)' &&
          Boolean(shieldBtn) &&
          Boolean(starBtn) &&
          Boolean(reloadBtn) &&
          !strayTopLeftReload &&
          hasIcon &&
          hasLabel &&
          triggerCenterDelta <= 2,
        outerWidth: Number(outerRect.width.toFixed(1)),
        outerRadius,
        shieldBg,
        hasShield: Boolean(shieldBtn),
        hasStar: Boolean(starBtn),
        hasReload: Boolean(reloadBtn),
        strayTopLeftReload,
        hasIcon,
        hasLabel,
        triggerCenterDelta: Number(triggerCenterDelta.toFixed(2))
      };
    })()`)) as typeof activeSafariDiag;
    return Boolean(activeSafariDiag.ok);
  }, 1500);

  // Dedicated dockView tight bounding box in visible 'expanded' mode (width <= expectedDockRestW + 4, x <= 24, vertically centered in webpage canvas)
  let dockExpandedBoundsDiag: Record<string, unknown> | null = null;
  const dockExpandedBoundsOk = await waitForCondition(() => {
    const db = mainInst.viewCoordinator.dockView.getBounds();
    const [, winH] = getWinContentSize();
    const tabTop = activeTab?.view?.getBounds().y ?? compactTopBarY;
    const expectedCenterY = tabTop + (winH - tabTop - layoutPad) / 2;
    const centerDelta = Math.abs(db.y + db.height / 2 - expectedCenterY);
    dockExpandedBoundsDiag = { db, winH, tabTop, expectedCenterY, centerDelta, expectedDockRestW };
    return db.width > 0 && db.width <= expectedDockRestW + 4 && db.x <= 24 && centerDelta <= 2;
  }, 1500);

  // Full-width webpage in 'right' sidebarPosition & 'compact' mode & 'comfortable' density
  await shellWc.executeJavaScript('window.aphrodite.updateTheme({ sidebarPosition: "right" })');
  const rightSidebarOk = await waitForCondition(() => {
    const bounds = activeTab?.view?.getBounds();
    const db = mainInst.viewCoordinator.dockView.getBounds();
    const [winW] = getWinContentSize();
    return Boolean(
      bounds &&
        bounds.x === layoutPad &&
        bounds.width === Math.max(0, winW - layoutPad * 2) &&
        db.x >= winW - expectedDockRestW - 4
    );
  }, 1500);
  await shellWc.executeJavaScript('window.aphrodite.updateTheme({ sidebarPosition: "left" })');
  const leftSidebarRestoredOk = await waitForCondition(() => {
    const bounds = activeTab?.view?.getBounds();
    const db = mainInst.viewCoordinator.dockView.getBounds();
    return Boolean(bounds && bounds.x === layoutPad && db.x === 0 && db.width === expectedDockRestW);
  }, 1500);
  const sidebarPositionOk = rightSidebarOk && leftSidebarRestoredOk;

  const compactDensityInitialOk = await waitForCondition(async () => {
    const diag = (await shellWc.executeJavaScript(`(() => ({
      density: document.querySelector('.shell-root')?.getAttribute('data-density'),
      topBarH: document.querySelector('.top-bar')?.getBoundingClientRect().height ?? 0
    }))()`)) as { density: string | null; topBarH: number };
    const bounds = activeTab?.view?.getBounds();
    return (
      diag.density === 'compact' &&
      Math.abs(diag.topBarH - compactTopBarY) <= 1 &&
      bounds?.x === layoutPad &&
      bounds?.y === compactTopBarY
    );
  });
  await shellWc.executeJavaScript('window.aphrodite.updateTheme({ uiDensity: "comfortable" })');
  const comfortableDensityOk = await waitForCondition(async () => {
    const diag = (await shellWc.executeJavaScript(`(() => ({
      density: document.querySelector('.shell-root')?.getAttribute('data-density'),
      topBarH: document.querySelector('.top-bar')?.getBoundingClientRect().height ?? 0
    }))()`)) as { density: string | null; topBarH: number };
    const bounds = activeTab?.view?.getBounds();
    return (
      diag.density === 'comfortable' &&
      Math.abs(diag.topBarH - comfortableTopBarY) <= 1 &&
      bounds?.x === layoutPad &&
      bounds?.y === comfortableTopBarY
    );
  });
  await shellWc.executeJavaScript('window.aphrodite.updateTheme({ uiDensity: "compact" })');
  const compactDensityRestoredOk = await waitForCondition(async () => {
    const diag = (await shellWc.executeJavaScript(`(() => ({
      density: document.querySelector('.shell-root')?.getAttribute('data-density'),
      topBarH: document.querySelector('.top-bar')?.getBoundingClientRect().height ?? 0
    }))()`)) as { density: string | null; topBarH: number };
    const bounds = activeTab?.view?.getBounds();
    return (
      diag.density === 'compact' &&
      Math.abs(diag.topBarH - compactTopBarY) <= 1 &&
      bounds?.x === layoutPad &&
      bounds?.y === compactTopBarY
    );
  });
  const uiDensityOk = compactDensityInitialOk && comfortableDensityOk && compactDensityRestoredOk;

  // Loading lifecycle check on a real navigation
  for (let i = 0; i < 160 && activeTab?.state.isLoading; i += 1) {
    await new Promise((r) => setTimeout(r, 25));
  }
  const loadingLifecycleOk = Boolean(
    activeTab && !activeTab.state.isLoading && activeTab.state.loadingProgress >= 1
  );

  // 1b. Zero-seizure scroll hysteresis (real DOM scroll in activeTabView):
  //     scrollY > 64 -> 'hover-lip', mid-page upward tick -> stays 'hover-lip', scrollY <= 8 (after 320ms cooldown) -> 'expanded'
  const activeTabWc = activeTab?.view?.webContents;
  let scrollHysteresisDiag: Record<string, unknown> | null = null;
  const scrollHysteresisOk = await (async () => {
    if (!activeTabWc) return false;
    await waitForPaint(360);
    await activeTabWc.executeJavaScript('window.scrollTo(0, 220)');
    const collapsedOnDown = await waitForCondition(
      () =>
        mainInst.viewCoordinator.getTopBarScrollPhase() === 'hover-lip' &&
        activeTab?.view?.getBounds().y === layoutPad,
      1500
    );

    // Wait past 320ms cooldown, then do a mid-page upward scroll tick (220 -> 120, still > 8): must NOT re-expand!
    await waitForPaint(380);
    await activeTabWc.executeJavaScript('window.scrollTo(0, 120)');
    await waitForPaint(220);
    const stayedCollapsedOnMidUp =
      mainInst.viewCoordinator.getTopBarScrollPhase() === 'hover-lip' &&
      activeTab?.view?.getBounds().y === layoutPad;

    // Wait past 320ms cooldown, then return to scrollY <= 8: must restore 'expanded' after 180ms tabY glide
    await waitForPaint(380);
    await activeTabWc.executeJavaScript('window.scrollTo(0, 0)');
    const restoredAtTop = await waitForCondition(
      async () =>
        mainInst.viewCoordinator.getTopBarScrollPhase() === 'expanded' &&
        activeTab?.view?.getBounds().y === compactTopBarY &&
        Boolean(
          await shellWc.executeJavaScript(
            'Boolean(document.querySelector(".top-bar") && !document.querySelector(".top-bar.collapsed"))'
          )
        ),
      1500
    );

    scrollHysteresisDiag = {
      collapsedOnDown,
      stayedCollapsedOnMidUp,
      restoredAtTop,
      phaseAfter: mainInst.viewCoordinator.getTopBarScrollPhase(),
      tabYAfter: activeTab?.view?.getBounds().y
    };
    return collapsedOnDown && stayedCollapsedOnMidUp && restoredAtTop;
  })();

  // 1c. 480x24px top hover zone ([data-top-notch-trigger]) -> Caelestia concave-fillet notch
  //     with full-width overlayView (x === 0, width === winW) + zero horizontal jump into settings-modal
  //     + always-on dockView (no compact 20px hotzone) + blur auto-dismiss of floating-topbar & dockHoverOpen
  mainInst.viewCoordinator.setScrollCollapsed(true, ctx.stateStore.getSettings());
  ctx.broadcastToInstance(mainInst);

  let topNotchTriggerDiag: Record<string, unknown> | null = null;
  const topNotchTriggerOk = await waitForCondition(async () => {
    const ovBounds = mainInst.viewCoordinator.overlayView.getBounds();
    const winW = getWinContentW();
    const triggerDom = Boolean(
      await ovWc.executeJavaScript('Boolean(document.querySelector("[data-top-notch-trigger]"))')
    );
    const expectedHoverLipH = Math.max(10, Math.round(layoutPad) + 6);
    topNotchTriggerDiag = { ovBounds, winW, triggerDom, expectedHoverLipH };
    return (
      mainInst.viewCoordinator.getTopBarScrollPhase() === 'hover-lip' &&
      ovBounds.x === 0 &&
      ovBounds.y === 0 &&
      ovBounds.height === expectedHoverLipH &&
      ovBounds.width === winW &&
      triggerDom
    );
  }, 1500);

  // Keep 'expanded' dock visible during static collapsed-topbar check
  ctx.stateStore.updateSettings({ sidebarMode: 'expanded' });
  ctx.broadcastToInstance(mainInst);
  let alwaysOnDockDiag: Record<string, unknown> | null = null;
  const alwaysOnDockWhileCollapsedOk = await waitForCondition(async () => {
    const db = mainInst.viewCoordinator.dockView.getBounds();
    const tb = activeTab?.view?.getBounds();
    const [winW] = getWinContentSize();
    const hasHotzone = Boolean(
      await dockWc.executeJavaScript('Boolean(document.querySelector("[data-dock-hotzone]"))')
    );
    const hasCapsule = Boolean(
      await dockWc.executeJavaScript('Boolean(document.querySelector(".dock-capsule"))')
    );
    alwaysOnDockDiag = {
      sidebarMode: ctx.stateStore.getSettings().sidebarMode,
      db,
      tb,
      winW,
      hasHotzone,
      hasCapsule
    };
    return (
      ctx.stateStore.getSettings().sidebarMode === 'expanded' &&
      !hasHotzone &&
      hasCapsule &&
      db.width === expectedDockRestW &&
      tb?.x === layoutPad &&
      tb?.width === Math.max(0, winW - layoutPad * 2) &&
      tb?.y === layoutPad
    );
  }, 1500);

  // Hover [data-top-notch-trigger] -> opens Caelestia concave-fillet notch (floating-topbar, x === 0, width === winW, height === 68)
  await ovWc.executeJavaScript(`(() => {
    const trigger = document.querySelector('[data-top-notch-trigger]');
    trigger?.dispatchEvent(new PointerEvent('pointerenter', { bubbles: true, cancelable: true }));
  })()`);
  let caelestiaNotchDiag: Record<string, unknown> | null = null;
  const caelestiaNotchOk = await waitForCondition(async () => {
    const ovBounds = mainInst.viewCoordinator.overlayView.getBounds();
    const winW = getWinContentW();
    const domDiag = (await ovWc.executeJavaScript(`(() => {
      const notch = document.querySelector('.caelestia-notch');
      const leftFillet = notch?.querySelector('svg.notch-fillet.left path');
      const rightFillet = notch?.querySelector('svg.notch-fillet.right path');
      const urlPill = notch?.querySelector('.notch-url-pill');
      const shieldBtn = notch?.querySelector('button[aria-label*="광고 차단"]');
      if (!notch || !leftFillet || !rightFillet || !urlPill || !shieldBtn) {
        return {
          ok: false,
          hasNotch: Boolean(notch),
          hasLeftFillet: Boolean(leftFillet),
          hasRightFillet: Boolean(rightFillet),
          hasUrlPill: Boolean(urlPill),
          hasShield: Boolean(shieldBtn)
        };
      }
      const r = notch.getBoundingClientRect();
      const nav = notch.querySelector('.notch-nav-group');
      const actions = notch.querySelector('.notch-actions-group');
      const pillR = urlPill.getBoundingClientRect();
      const navR = nav ? nav.getBoundingClientRect() : null;
      const actionsR = actions ? actions.getBoundingClientRect() : null;
      const leftGap = navR ? pillR.left - navR.right : 0;
      const rightGap = actionsR ? actionsR.left - pillR.right : 0;
      return {
        ok:
          r.height >= 40 &&
          r.height <= 52 &&
          r.width <= 684 &&
          Math.round(r.top) === ${layoutPad} &&
          pillR.width >= 320 &&
          leftGap >= 55 &&
          rightGap >= 55,
        top: Number(r.top.toFixed(1)),
        width: Number(r.width.toFixed(1)),
        height: Number(r.height.toFixed(1)),
        pillWidth: Number(pillR.width.toFixed(1)),
        leftGap: Number(leftGap.toFixed(1)),
        rightGap: Number(rightGap.toFixed(1)),
        hasLeftFillet: true,
        hasRightFillet: true
      };
    })()`)) as { ok: boolean };
    caelestiaNotchDiag = { ovBounds, winW, ...domDiag };
    return (
      mainInst.overlayMode === 'floating-topbar' &&
      ovBounds.x === 0 &&
      ovBounds.y === 0 &&
      ovBounds.width === winW &&
      ovBounds.height === 96 &&
      domDiag.ok
    );
  }, 1500);

  // Transition directly from floating-topbar -> settings-modal: overlayBounds.x === 0 && width === winW (zero horizontal jump)
  await ovWc.executeJavaScript(`(() => {
    const btn = document.querySelector('.caelestia-notch button[aria-label="설정"]');
    btn?.click();
  })()`);
  let notchToSettingsDiag: Record<string, unknown> | null = null;
  const notchToSettingsZeroJumpOk = await waitForCondition(async () => {
    const ovBounds = mainInst.viewCoordinator.overlayView.getBounds();
    const [winW, winH] = getWinContentSize();
    const hasModal = Boolean(
      await ovWc.executeJavaScript('Boolean(document.querySelector(".settings-modal"))')
    );
    notchToSettingsDiag = { overlayMode: mainInst.overlayMode, ovBounds, winW, winH, hasModal };
    return (
      mainInst.overlayMode === 'settings-modal' &&
      ovBounds.x === 0 &&
      ovBounds.y === 0 &&
      ovBounds.width === winW &&
      ovBounds.height === winH &&
      hasModal
    );
  }, 1500);

  // Return to floating-topbar and verify blur auto-dismisses floating-topbar & dockHoverOpen
  ctx.setOverlayMode(mainInst, 'floating-topbar');
  await waitForCondition(() => mainInst.overlayMode === 'floating-topbar', 1000);
  mainInst.viewCoordinator.setDockHoverOpen(true);
  await waitForCondition(() => mainInst.viewCoordinator.dockView.getBounds().width === expectedDockHoverW, 1000);

  mainInst.windowManager.win.emit('blur');
  await waitForPaint(320);
  let blurDismissDiag: Record<string, unknown> | null = null;
  const blurAutoDismissOk = await waitForCondition(() => {
    const ovBounds = mainInst.viewCoordinator.overlayView.getBounds();
    const db = mainInst.viewCoordinator.dockView.getBounds();
    blurDismissDiag = {
      overlayMode: mainInst.overlayMode,
      dockHoverOpen: mainInst.viewCoordinator.getDockHoverOpen(),
      ovBounds,
      db
    };
    return (
      mainInst.overlayMode === 'none' &&
      !mainInst.viewCoordinator.getDockHoverOpen() &&
      ovBounds.height === Math.max(10, Math.round(layoutPad) + 6) &&
      db.width === expectedDockRestW
    );
  }, 1500);

  // Restore focus state after synthetic blur check and restore expanded top bar
  mainInst.windowManager.win.emit('focus');
  mainInst.viewCoordinator.setScrollCollapsed(false, ctx.stateStore.getSettings());
  ctx.broadcastToInstance(mainInst);
  await waitForCondition(
    () =>
      mainInst.viewCoordinator.getTopBarScrollPhase() === 'expanded' &&
      ctx.stateStore.getSettings().sidebarMode === 'expanded',
    1500
  );

  const caelestiaScrollAndBlurOk =
    scrollHysteresisOk &&
    topNotchTriggerOk &&
    alwaysOnDockWhileCollapsedOk &&
    caelestiaNotchOk &&
    notchToSettingsZeroJumpOk &&
    blurAutoDismissOk;

  // 1d. Option 3 icon-only 56px capsule in dockView:
  //     0 text labels inside capsule, [data-dock-pill] neutral frosted sliding indicator, 46x46px + orb,
  //     plain monogram fallback check, z-order persistence across tab switches, 2-step cycleSidebarMode
  const secondSampleId = await mainInst.tabManager.createTab('about:blank', false);
  mainInst.tabManager.switchTab(secondSampleId);
  const zOrderAfterSwitch1 = isViewZOrderValid(mainInst);

  // Verify plain monogram fallback (about:blank has no favicon image) is fully transparent inside dockView
  const plainMonogramDiag = (await (async () => {
    const ok = await waitForCondition(
      async () =>
        Boolean(
          await dockWc.executeJavaScript(`(() => {
            const fb = document.querySelector('.dock-capsule .fallback-badge.plain');
            return Boolean(fb && getComputedStyle(fb).backgroundColor === 'rgba(0, 0, 0, 0)');
          })()`)
        ),
      1500
    );
    const snap = (await dockWc.executeJavaScript(`(() => {
      const fb = document.querySelector('.dock-capsule .fallback-badge');
      return fb ? {
        hasPlainClass: fb.classList.contains('plain'),
        bg: getComputedStyle(fb).backgroundColor,
        text: fb.textContent?.trim() ?? ''
      } : { hasPlainClass: false, bg: 'MISSING', text: '' };
    })()`)) as { hasPlainClass: boolean; bg: string; text: string };
    return { ok, ...snap };
  })()) as { ok: boolean; hasPlainClass: boolean; bg: string; text: string };
  const plainMonogramFallbackOk = plainMonogramDiag.ok;

  mainInst.tabManager.switchTab(createdTabId);
  const zOrderAfterSwitch2 = isViewZOrderValid(mainInst);

  // Verify Option 3 unified 56px capsule geometry, 0 text labels, in-capsule 48x48px [data-dock-plus], and sliding [data-dock-pill]
  let dockCapsuleDiag: Record<string, unknown> | null = null;
  const dockCapsuleOption3Ok = await (async () => {
    const geomReady = await waitForCondition(
      async () =>
        Boolean(
          await dockWc.executeJavaScript(
            'Boolean(document.querySelector(".dock-capsule") && document.querySelector("[data-dock-pill]") && document.querySelector("[data-dock-plus]") && document.querySelectorAll("[data-dock-item]").length >= 2)'
          )
        ),
      1500
    );
    if (!geomReady) return false;
    await waitForPaint(240);

    const beforeHover = (await dockWc.executeJavaScript(`(() => {
      const capsule = document.querySelector('.dock-capsule');
      const pill = document.querySelector('[data-dock-pill]');
      const plusEl = document.querySelector('[data-dock-plus]');
      const items = Array.from(document.querySelectorAll('[data-dock-item]'));
      const tabItems = Array.from(document.querySelectorAll('.dock-tab-list [data-dock-item]'));
      const labelEls = capsule?.querySelectorAll('.capsule-short-label, .liquid-short-label, .tab-title, .dock-label').length ?? 0;
      const nonMonogramText = items.reduce((acc, el) => {
        const clone = el.cloneNode(true);
        clone.querySelectorAll('.fallback-badge').forEach((n) => n.remove());
        return acc + (clone.textContent?.trim() ?? '');
      }, '');
      const cr = capsule?.getBoundingClientRect();
      const ccs = capsule ? getComputedStyle(capsule) : null;
      const pr = pill?.getBoundingClientRect();
      const pcs = pill ? getComputedStyle(pill) : null;
      const plusRect = plusEl?.getBoundingClientRect();
      const dividerCount = document.querySelectorAll('.dock-divider').length;
      const stridePair = tabItems.length >= 2 ? tabItems : items;
      const firstItemRect = stridePair[0]?.getBoundingClientRect();
      const secondItemRect = stridePair[1]?.getBoundingClientRect();
      const slotStride =
        firstItemRect && secondItemRect
          ? Number(Math.abs(secondItemRect.top - firstItemRect.top).toFixed(1))
          : 0;
      return {
        capsuleW: cr ? Number(cr.width.toFixed(1)) : 0,
        capsuleH: cr ? Number(cr.height.toFixed(1)) : 0,
        capsuleRadius: ccs ? parseFloat(ccs.borderTopLeftRadius) || 0 : 0,
        dividerCount,
        plusInsideCapsule: Boolean(plusEl?.closest('.dock-capsule')),
        plusW: plusRect ? Number(plusRect.width.toFixed(1)) : 0,
        plusH: plusRect ? Number(plusRect.height.toFixed(1)) : 0,
        pillTopBefore: pr ? Number(pr.top.toFixed(1)) : -1,
        pillW: pr ? Number(pr.width.toFixed(1)) : 0,
        pillH: pr ? Number(pr.height.toFixed(1)) : 0,
        pillRadius: pcs ? parseFloat(pcs.borderTopLeftRadius) || 0 : 0,
        slotStride,
        itemCount: items.length,
        labelEls,
        nonMonogramText
      };
    })()`)) as {
      capsuleW: number;
      capsuleH: number;
      capsuleRadius: number;
      dividerCount: number;
      plusInsideCapsule: boolean;
      plusW: number;
      plusH: number;
      pillTopBefore: number;
      pillW: number;
      pillH: number;
      pillRadius: number;
      slotStride: number;
      itemCount: number;
      labelEls: number;
      nonMonogramText: string;
    };

    // Hover a non-active item (different from active tab) and verify [data-dock-pill] glides vertically
    await dockWc.executeJavaScript(`(() => {
      const items = Array.from(document.querySelectorAll('[data-dock-item]'));
      const target = items.find((el) => !el.classList.contains('active')) ?? items[0];
      target?.dispatchEvent(new PointerEvent('pointerenter', { bubbles: true, cancelable: true }));
    })()`);
    const pillMovedOk = await waitForCondition(async () => {
      const topAfter = (await dockWc.executeJavaScript(
        'document.querySelector("[data-dock-pill]")?.getBoundingClientRect().top ?? -1'
      )) as number;
      return topAfter >= 0 && Math.abs(topAfter - beforeHover.pillTopBefore) >= 12;
    }, 1500);
    const pillTopAfter = (await dockWc.executeJavaScript(
      'Number((document.querySelector("[data-dock-pill]")?.getBoundingClientRect().top ?? -1).toFixed(1))'
    )) as number;

    const n = beforeHover.itemCount;
    const expectedCapsuleH = 8 + (1 + n) * 48;
    dockCapsuleDiag = { ...beforeHover, expectedCapsuleH, pillTopAfter, pillMovedOk };
    return (
      beforeHover.plusInsideCapsule &&
      beforeHover.dividerCount === 0 &&
      Math.abs(beforeHover.capsuleW - 56) <= 1.5 &&
      Math.abs(beforeHover.capsuleRadius - 28) <= 1.5 &&
      Math.abs(beforeHover.capsuleH - expectedCapsuleH) <= 2.5 &&
      Math.abs(beforeHover.slotStride - 48) <= 1.5 &&
      Math.abs(beforeHover.plusW - 48) <= 1.5 &&
      Math.abs(beforeHover.plusH - 48) <= 1.5 &&
      Math.abs(beforeHover.pillW - 48) <= 1.5 &&
      Math.abs(beforeHover.pillH - 48) <= 1.5 &&
      Math.abs(beforeHover.pillRadius - 24) <= 1.5 &&
      beforeHover.labelEls === 0 &&
      beforeHover.nonMonogramText === '' &&
      pillMovedOk
    );
  })();

  let dockNoBackdropFilterRectDiag: Record<string, unknown> | null = null;
  const dockNoBackdropFilterRectOk = await waitForCondition(async () => {
    const db = mainInst.viewCoordinator.dockView.getBounds();
    const snap = (await dockWc.executeJavaScript(`(() => {
      const dockCapsule = document.querySelector('.dock-capsule');
      if (!dockCapsule) return { hasCapsule: false };
      const cs = getComputedStyle(dockCapsule);
      const r = dockCapsule.getBoundingClientRect();
      const rightClearance = Number((window.innerWidth - r.right).toFixed(1));
      const bottomClearance = Number((window.innerHeight - r.bottom).toFixed(1));
      return {
        hasCapsule: true,
        backdropFilter: cs.backdropFilter,
        winW: window.innerWidth,
        winH: window.innerHeight,
        rectRight: Number(r.right.toFixed(1)),
        rectBottom: Number(r.bottom.toFixed(1)),
        rightClearance,
        bottomClearance
      };
    })()`)) as {
      hasCapsule: boolean;
      backdropFilter?: string;
      winW?: number;
      winH?: number;
      rectRight?: number;
      rectBottom?: number;
      rightClearance?: number;
      bottomClearance?: number;
    };
    const ok = Boolean(
      snap.hasCapsule &&
        snap.backdropFilter === 'none' &&
        typeof snap.rightClearance === 'number' &&
        snap.rightClearance >= 24 &&
        typeof snap.bottomClearance === 'number' &&
        snap.bottomClearance >= 24
    );
    dockNoBackdropFilterRectDiag = { db, ...snap, ok };
    return ok;
  }, 1500);

  // Verify in-capsule + New Tab button ([data-dock-plus]) position & concentric [data-dock-pill] alignment in 'top' and 'bottom' modes
  let dockNewTabPosDiag: Record<string, unknown> | null = null;
  const dockNewTabPositionOk = await (async () => {
    // Clear hover state from previous check so [data-dock-pill] rests on the active tab slot
    await dockWc.executeJavaScript(`(() => {
      const capsule = document.querySelector('.dock-capsule');
      capsule?.dispatchEvent(new PointerEvent('pointerleave', { bubbles: true, cancelable: true }));
    })()`);

    const readPos = async () =>
      (await dockWc.executeJavaScript(`(() => {
        const plusEl = document.querySelector('[data-dock-plus]');
        const pillEl = document.querySelector('[data-dock-pill]');
        const items = Array.from(document.querySelectorAll('[data-dock-item]'));
        const activeSlot = document.querySelector('.dock-slot.active[data-dock-item]');
        if (!plusEl || !pillEl || items.length === 0 || !activeSlot) return null;
        const plusRect = plusEl.getBoundingClientRect();
        const firstItemRect = items[0].getBoundingClientRect();
        const lastItemRect = items[items.length - 1].getBoundingClientRect();
        const pillRect = pillEl.getBoundingClientRect();
        const activeRect = activeSlot.getBoundingClientRect();
        const pillCenterY = pillRect.top + pillRect.height / 2;
        const activeCenterY = activeRect.top + activeRect.height / 2;
        return {
          plusInsideCapsule: Boolean(plusEl.closest('.dock-capsule')),
          plusTop: Number(plusRect.top.toFixed(1)),
          plusBottom: Number(plusRect.bottom.toFixed(1)),
          firstItemTop: Number(firstItemRect.top.toFixed(1)),
          lastItemBottom: Number(lastItemRect.bottom.toFixed(1)),
          pillCenterY: Number(pillCenterY.toFixed(2)),
          activeCenterY: Number(activeCenterY.toFixed(2)),
          pillCenterDelta: Number(Math.abs(pillCenterY - activeCenterY).toFixed(2))
        };
      })()`)) as {
        plusInsideCapsule: boolean;
        plusTop: number;
        plusBottom: number;
        firstItemTop: number;
        lastItemBottom: number;
        pillCenterY: number;
        activeCenterY: number;
        pillCenterDelta: number;
      } | null;

    const topOk = await waitForCondition(async () => {
      const p = await readPos();
      return Boolean(
        p &&
          p.plusInsideCapsule &&
          p.plusBottom <= p.firstItemTop &&
          p.pillCenterDelta <= 1.5
      );
    }, 1500);
    const topPos = await readPos();

    await shellWc.executeJavaScript('window.aphrodite.updateTheme({ dockNewTabPosition: "bottom" })');
    const bottomOk = await waitForCondition(async () => {
      const p = await readPos();
      return Boolean(
        p &&
          p.plusInsideCapsule &&
          p.plusTop >= p.lastItemBottom &&
          p.pillCenterDelta <= 1.5
      );
    }, 1500);
    const bottomPos = await readPos();

    await shellWc.executeJavaScript('window.aphrodite.updateTheme({ dockNewTabPosition: "top" })');
    const restoredTopOk = await waitForCondition(async () => {
      const p = await readPos();
      return Boolean(
        p &&
          p.plusInsideCapsule &&
          p.plusBottom <= p.firstItemTop &&
          p.pillCenterDelta <= 1.5
      );
    }, 1500);

    dockNewTabPosDiag = { topPos, bottomPos, topOk, bottomOk, restoredTopOk };
    return topOk && bottomOk && restoredTopOk;
  })();

  // Verify Organic Tab Hover Preview ([data-dock-preview]):
  //   - Hovering tab slot expands dockView to width === expectedDockHoverW with zero screen Y shift of .dock-capsule
  //   - Renders [data-dock-preview] with title + domain + live JPEG thumbnail (or clean fallback)
  //   - Leaving .dock-capsule shrinks dockView back to expectedDockRestW after exit animation
  let dockHoverPreviewDiag: Record<string, unknown> | null = null;
  const dockHoverPreviewOk = await (async () => {
    // Ensure we start cleanly at rest (width === expectedDockRestW)
    await dockWc.executeJavaScript(`(() => {
      const capsule = document.querySelector('.dock-capsule');
      capsule?.dispatchEvent(new PointerEvent('pointerleave', { bubbles: true, cancelable: true }));
    })()`);
    const restedBefore = await waitForCondition(
      () => mainInst.viewCoordinator.dockView.getBounds().width === expectedDockRestW,
      1500
    );
    await waitForPaint(100);

    const restBounds = mainInst.viewCoordinator.dockView.getBounds();
    const restCapsuleCenterLocal = (await dockWc.executeJavaScript(`(() => {
      const cr = document.querySelector('.dock-capsule')?.getBoundingClientRect();
      return cr ? cr.top + cr.height / 2 : -1;
    })()`)) as number;
    const restScreenY = restBounds.y + restCapsuleCenterLocal;

    const previewDataUrl = (await dockWc.executeJavaScript(
      `window.aphrodite.getTabPreview(${JSON.stringify(createdTabId)})`
    )) as string | null;
    const previewApiOk =
      previewDataUrl === null ||
      (typeof previewDataUrl === 'string' &&
        previewDataUrl.startsWith('data:image/jpeg;base64,'));

    // Hover the active tab slot
    await dockWc.executeJavaScript(`(() => {
      const activeSlot = document.querySelector('.dock-slot.active[data-dock-item]') ??
        document.querySelector('[data-dock-item]');
      activeSlot?.dispatchEvent(new PointerEvent('pointerenter', { bubbles: true, cancelable: true }));
    })()`);

    let expandedCapsuleCenterLocal = -1;
    let previewDom: {
      hasPreview: boolean;
      title: string;
      domain: string;
      imgSrc: string;
      hasFallback: boolean;
      capsuleCenterLocal: number;
    } | null = null;

    const expandedOk = await waitForCondition(async () => {
      const db = mainInst.viewCoordinator.dockView.getBounds();
      if (db.width !== expectedDockHoverW) return false;
      previewDom = (await dockWc.executeJavaScript(`(() => {
        const card = document.querySelector('[data-dock-preview]');
        const cr = document.querySelector('.dock-capsule')?.getBoundingClientRect();
        if (!card || !cr) return null;
        const title = card.querySelector('.dock-preview-title')?.textContent?.trim() ?? '';
        const domain = card.querySelector('.dock-preview-domain')?.textContent?.trim() ?? '';
        const img = card.querySelector('.dock-preview-img');
        const imgSrc = img?.getAttribute('src') ?? '';
        const hasFallback = Boolean(card.querySelector('.dock-preview-fallback'));
        return {
          hasPreview: true,
          title,
          domain,
          imgSrc,
          hasFallback,
          capsuleCenterLocal: cr.top + cr.height / 2
        };
      })()`)) as typeof previewDom;
      if (previewDom) {
        expandedCapsuleCenterLocal = previewDom.capsuleCenterLocal;
      }
      return Boolean(
        previewDom?.hasPreview &&
          previewDom.title.length > 0 &&
          previewDom.domain.length > 0 &&
          (previewDom.imgSrc.startsWith('data:image/jpeg;base64,') || previewDom.hasFallback)
      );
    }, 2000);

    const expandedBounds = mainInst.viewCoordinator.dockView.getBounds();
    const expandedScreenY =
      expandedCapsuleCenterLocal >= 0 ? expandedBounds.y + expandedCapsuleCenterLocal : -999;
    const zeroYShiftOk =
      restCapsuleCenterLocal >= 0 && Math.abs(expandedScreenY - restScreenY) <= 1;
    const dockVerticalBoundsInvariantOk =
      restBounds.y === expandedBounds.y && restBounds.height === expandedBounds.height;

    // Leave .dock-capsule and wait for shrink back to expectedDockRestW after exit animation
    await dockWc.executeJavaScript(`(() => {
      const capsule = document.querySelector('.dock-capsule');
      capsule?.dispatchEvent(new PointerEvent('pointerleave', { bubbles: true, cancelable: true }));
    })()`);
    const shrunkOk = await waitForCondition(
      async () =>
        !mainInst.viewCoordinator.getDockHoverOpen() &&
        mainInst.viewCoordinator.dockView.getBounds().width === expectedDockRestW &&
        Boolean(
          await dockWc.executeJavaScript('!document.querySelector("[data-dock-preview]")')
        ),
      1500
    );

    dockHoverPreviewDiag = {
      restedBefore,
      restBounds,
      expandedBounds,
      restScreenY: Number(restScreenY.toFixed(2)),
      expandedScreenY: Number(expandedScreenY.toFixed(2)),
      zeroYShiftOk,
      dockVerticalBoundsInvariantOk,
      previewApiOk,
      previewDataUrlPrefix: previewDataUrl ? previewDataUrl.slice(0, 32) : null,
      previewDom,
      expandedOk,
      shrunkOk
    };
    return (
      restedBefore &&
      previewApiOk &&
      expandedOk &&
      zeroYShiftOk &&
      dockVerticalBoundsInvariantOk &&
      shrunkOk
    );
  })();

  // Verify dockHoverOpen resets to false when opening a full overlay ('settings-modal' & 'command-new')
  let dockHoverResetDiag: Record<string, unknown> | null = null;
  const dockHoverResetOnFullOverlayOk = await (async () => {
    mainInst.viewCoordinator.setDockHoverOpen(true);
    const openedBeforeSettings = await waitForCondition(
      () =>
        mainInst.viewCoordinator.getDockHoverOpen() &&
        mainInst.viewCoordinator.dockView.getBounds().width === expectedDockHoverW,
      1000
    );
    ctx.setOverlayMode(mainInst, 'settings-modal');
    const resetOnSettings = await waitForCondition(
      () =>
        !mainInst.viewCoordinator.getDockHoverOpen() &&
        mainInst.viewCoordinator.dockView.getBounds().width === 0,
      1000
    );
    ctx.setOverlayMode(mainInst, 'none');
    const restoredAfterSettings = await waitForCondition(
      () =>
        !mainInst.viewCoordinator.getDockHoverOpen() &&
        mainInst.viewCoordinator.dockView.getBounds().width === expectedDockRestW,
      1000
    );

    mainInst.viewCoordinator.setDockHoverOpen(true);
    const openedBeforeCommand = await waitForCondition(
      () =>
        mainInst.viewCoordinator.getDockHoverOpen() &&
        mainInst.viewCoordinator.dockView.getBounds().width === expectedDockHoverW,
      1000
    );
    ctx.setOverlayMode(mainInst, 'command-new');
    const resetOnCommand = await waitForCondition(
      () =>
        !mainInst.viewCoordinator.getDockHoverOpen() &&
        mainInst.viewCoordinator.dockView.getBounds().width === 0,
      1000
    );
    ctx.setOverlayMode(mainInst, 'none');
    const restoredAfterCommand = await waitForCondition(
      () =>
        !mainInst.viewCoordinator.getDockHoverOpen() &&
        mainInst.viewCoordinator.dockView.getBounds().width === expectedDockRestW,
      1000
    );

    dockHoverResetDiag = {
      openedBeforeSettings,
      resetOnSettings,
      restoredAfterSettings,
      openedBeforeCommand,
      resetOnCommand,
      restoredAfterCommand
    };
    return (
      openedBeforeSettings &&
      resetOnSettings &&
      restoredAfterSettings &&
      openedBeforeCommand &&
      resetOnCommand &&
      restoredAfterCommand
    );
  })();

  // Verify zero .dock-slot-close elements exist on dock tab slots and
  // dispatching contextmenu on a dock tab slot closes that tab immediately
  let dockRightClickCloseDiag: Record<string, unknown> | null = null;
  const dockRightClickCloseOk = await (async () => {
    const countBefore = mainInst.tabManager.getTabs().length;
    const tempTabId = await mainInst.tabManager.createTab('https://example.com/rclick-close', false);
    if (!tempTabId) {
      dockRightClickCloseDiag = { created: false };
      return false;
    }

    const dockTabs = mainInst.tabManager.getTabs();
    const targetIdx = dockTabs.findIndex((t) => t.id === tempTabId);
    const expectedDockSlots = dockTabs.length;

    const slotRendered = await waitForCondition(
      async () =>
        Boolean(
          await dockWc.executeJavaScript(
            `document.querySelectorAll('.dock-tab-list .dock-slot-wrap > button.dock-slot').length === ${expectedDockSlots}`
          )
        ),
      1500
    );

    const domDiag = (await dockWc.executeJavaScript(`(() => {
      const closeButtons = document.querySelectorAll('.dock-slot-close').length;
      const wraps = Array.from(document.querySelectorAll('.dock-tab-list .dock-slot-wrap'));
      const slots = Array.from(document.querySelectorAll('.dock-tab-list .dock-slot-wrap > button.dock-slot'));
      return {
        closeButtons,
        wrapCount: wraps.length,
        slotCount: slots.length
      };
    })()`)) as { closeButtons: number; wrapCount: number; slotCount: number };

    const zeroCloseButtonsOk = domDiag.closeButtons === 0 && domDiag.slotCount === expectedDockSlots;

    const dispatched = Boolean(
      targetIdx >= 0 &&
        (await dockWc.executeJavaScript(`(() => {
          const slots = Array.from(document.querySelectorAll('.dock-tab-list .dock-slot-wrap > button.dock-slot'));
          const target = slots[${targetIdx}];
          if (!target) return false;
          target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 }));
          return true;
        })()`))
    );

    const closedByRightClick =
      dispatched &&
      (await waitForCondition(
        () =>
          !mainInst.tabManager.getTabs().some((t) => t.id === tempTabId) &&
          mainInst.tabManager.getTabs().length === countBefore,
        1500
      ));

    if (!closedByRightClick && mainInst.tabManager.getTabs().some((t) => t.id === tempTabId)) {
      await mainInst.tabManager.closeTab(tempTabId);
    }

    dockRightClickCloseDiag = {
      slotRendered,
      domDiag,
      targetIdx,
      dispatched,
      closedByRightClick
    };
    return slotRendered && zeroCloseButtonsOk && closedByRightClick;
  })();

  // Verify cycleSidebarMode toggles between 'expanded' and 'compact'
  const beforeCycle = ctx.stateStore.getSettings().sidebarMode;
  ctx.cycleSidebarMode(mainInst);
  const toggled1 = ctx.stateStore.getSettings().sidebarMode !== beforeCycle;
  ctx.cycleSidebarMode(mainInst);
  const restoredAfterCycle = ctx.stateStore.getSettings().sidebarMode === beforeCycle;
  const sidebarCycleOk = toggled1 && restoredAfterCycle;

  const overlayPersistenceOk =
    zOrderAfterSwitch1 &&
    zOrderAfterSwitch2 &&
    isViewZOrderValid(mainInst) &&
    dockCapsuleOption3Ok &&
    dockNewTabPositionOk &&
    dockHoverPreviewOk &&
    sidebarCycleOk;

  await mainInst.tabManager.closeTab(secondSampleId);

  // 1e. v0.1.2 regression: independentTopControlsOk
  let independentTopControlsDiag: Record<string, unknown> | null = null;
  const independentTopControlsOk = await (async () => {
    mainInst.viewCoordinator.setScrollCollapsed(true, ctx.stateStore.getSettings());
    ctx.broadcastToInstance(mainInst);

    const expectedHoverLipH = Math.max(10, Math.round(layoutPad) + 6);
    const triggersOk = await waitForCondition(async () => {
      const ovBounds = mainInst.viewCoordinator.overlayView.getBounds();
      if (ovBounds.height !== expectedHoverLipH) return false;
      const diag = (await ovWc.executeJavaScript(`(() => {
        const notchTrig = document.querySelector('[data-top-notch-trigger]');
        const captionTrig = document.querySelector('[data-top-caption-trigger]');
        if (!notchTrig || !captionTrig) return { ok: false, hasNotch: Boolean(notchTrig), hasCaption: Boolean(captionTrig) };
        const nr = notchTrig.getBoundingClientRect();
        const cr = captionTrig.getBoundingClientRect();
        const nonOverlapping = nr.right <= cr.left || cr.right <= nr.left;
        return {
          ok: nonOverlapping && nr.width > 0 && cr.width > 0,
          nr: { left: nr.left, right: nr.right },
          cr: { left: cr.left, right: cr.right }
        };
      })()`)) as { ok: boolean };
      return diag.ok;
    }, 1500);

    ctx.setOverlayMode(mainInst, 'floating-topbar');
    const floatingTopbarDiag = await (async () => {
      let last: Record<string, unknown> = {};
      const ok = await waitForCondition(async () => {
        const res = (await ovWc.executeJavaScript(`(() => {
          const notch = document.querySelector('.caelestia-notch');
          const winCtrl = document.querySelector('[data-floating-window-controls]');
          const nav = notch?.querySelector('.notch-nav-group');
          const pill = notch?.querySelector('.notch-url-pill');
          const actions = notch?.querySelector('.notch-actions-group');
          if (!notch || winCtrl || !nav || !pill || !actions) {
            return { ok: false, hasNotch: Boolean(notch), hasWinCtrl: Boolean(winCtrl) };
          }
          const notchR = notch.getBoundingClientRect();
          const navR = nav.getBoundingClientRect();
          const pillR = pill.getBoundingClientRect();
          const actionsR = actions.getBoundingClientRect();
          const leftGap = pillR.left - navR.right;
          const rightGap = actionsR.left - pillR.right;
          const midY = notchR.top + notchR.height / 2;
          const leftHit = document.elementFromPoint(navR.right + leftGap / 2, midY);
          const rightHit = document.elementFromPoint(pillR.right + rightGap / 2, midY);
          const leftHitValid = Boolean(leftHit && !leftHit.closest('button') && leftHit.closest('.caelestia-notch'));
          const rightHitValid = Boolean(rightHit && !rightHit.closest('button') && rightHit.closest('.caelestia-notch'));
          const topAligned = Math.round(notchR.top) === ${layoutPad};
          const pillWideEnough = pillR.width >= 320;
          return {
            ok:
              topAligned &&
              pillWideEnough &&
              leftGap >= 55 &&
              rightGap >= 55 &&
              leftHitValid &&
              rightHitValid,
            notchTop: Number(notchR.top.toFixed(1)),
            pillWidth: Number(pillR.width.toFixed(1)),
            leftGap: Number(leftGap.toFixed(1)),
            rightGap: Number(rightGap.toFixed(1)),
            leftHitValid,
            rightHitValid
          };
        })()`)) as Record<string, unknown> & { ok: boolean };
        last = res;
        return res.ok;
      }, 1500);
      return { ok, ...last };
    })();

    ctx.setOverlayMode(mainInst, 'floating-window-controls');
    const winWForCaption = getWinContentW();
    const floatingWindowControlsDiag = await (async () => {
      let last: Record<string, unknown> = {};
      const ok = await waitForCondition(async () => {
        const ovBounds = mainInst.viewCoordinator.overlayView.getBounds();
        const res = (await ovWc.executeJavaScript(`(() => {
          const winCtrl = document.querySelector('[data-floating-window-controls]');
          const notch = document.querySelector('.caelestia-notch');
          const topLeftFillet = winCtrl?.querySelector('.caption-fillet.top-left');
          const bottomRightFillet = winCtrl?.querySelector('.caption-fillet.bottom-right');
          const btns = winCtrl ? winCtrl.querySelectorAll('button.notch-caption-btn').length : 0;
          if (!winCtrl || notch || !topLeftFillet || !bottomRightFillet || btns !== 3) {
            return {
              ok: false,
              hasWinCtrl: Boolean(winCtrl),
              hasNotch: Boolean(notch),
              hasTopLeftFillet: Boolean(topLeftFillet),
              hasBottomRightFillet: Boolean(bottomRightFillet),
              btns
            };
          }
          const rect = winCtrl.getBoundingClientRect();
          const originParts = getComputedStyle(winCtrl).transformOrigin.split(/\\s+/).map(parseFloat);
          const originX = originParts[0] ?? NaN;
          const originY = originParts[1] ?? NaN;
          const topAligned = Math.round(rect.top) === ${layoutPad};
          const rightAligned = Math.round(${winWForCaption} - rect.right) === ${layoutPad};
          const originTopRight =
            Number.isFinite(originX) &&
            Number.isFinite(originY) &&
            originX >= rect.width - 1 &&
            originY <= 1;
          return {
            ok: topAligned && rightAligned && originTopRight,
            hasWinCtrl: true,
            hasNotch: false,
            hasTopLeftFillet: true,
            hasBottomRightFillet: true,
            btns,
            rectTop: Number(rect.top.toFixed(1)),
            rectRightGap: Number((${winWForCaption} - rect.right).toFixed(1)),
            originX: Number(originX.toFixed(1)),
            originY: Number(originY.toFixed(1)),
            rectWidth: Number(rect.width.toFixed(1))
          };
        })()`)) as Record<string, unknown> & { ok: boolean };
        last = { ovHeight: ovBounds.height, ...res };
        return ovBounds.height === 92 && res.ok;
      }, 1500);
      return { ok, ...last };
    })();

    ctx.setOverlayMode(mainInst, 'none');
    mainInst.viewCoordinator.setScrollCollapsed(false, ctx.stateStore.getSettings());
    ctx.broadcastToInstance(mainInst);
    await waitForCondition(
      () => mainInst.viewCoordinator.getTopBarScrollPhase() === 'expanded' && mainInst.overlayMode === 'none',
      1500
    );

    independentTopControlsDiag = {
      triggersOk,
      floatingTopbarDiag,
      floatingWindowControlsDiag
    };
    return triggersOk && Boolean(floatingTopbarDiag.ok) && Boolean(floatingWindowControlsDiag.ok);
  })();

  // 1f. v0.1.2 regression: dockAutoHideAndMediaOk
  let dockAutoHideAndMediaDiag: Record<string, unknown> | null = null;
  const dockAutoHideAndMediaOk = await (async () => {
    ctx.stateStore.updateSettings({ sidebarMode: 'compact' });
    ctx.syncAllWindowsAppearance();
    ctx.broadcastToInstance(mainInst);
    await waitForCondition(() => ctx.stateStore.getSettings().sidebarMode === 'compact', 1000);

    mainInst.viewCoordinator.setDockPointerInside(true);
    const revealedInitially = await waitForCondition(
      () =>
        mainInst.viewCoordinator.getDockEdgeRevealed() === true &&
        mainInst.viewCoordinator.dockView.getBounds().width >= 82,
      1500
    );

    mainInst.viewCoordinator.setDockPointerInside(false);
    mainInst.viewCoordinator.notifyActiveMediaPlaying(true);
    const immediateHideOk = await waitForCondition(
      () => mainInst.viewCoordinator.getDockEdgeRevealed() === false,
      90,
      10
    );

    await waitForPaint(420);
    const collapsedBounds = mainInst.viewCoordinator.dockView.getBounds();
    const collapsedSensorOk = collapsedBounds.width === 14;

    mainInst.viewCoordinator.setDockPointerInside(true);
    const reRevealedOk = await waitForCondition(
      () =>
        mainInst.viewCoordinator.getDockEdgeRevealed() === true &&
        mainInst.viewCoordinator.dockView.getBounds().width >= 82,
      1500
    );
    const revealedBounds = mainInst.viewCoordinator.dockView.getBounds();
    const zeroVerticalJumpOk =
      revealedBounds.y === collapsedBounds.y && revealedBounds.height === collapsedBounds.height;

    mainInst.viewCoordinator.notifyActiveMediaPlaying(false);
    mainInst.viewCoordinator.setDockPointerInside(false);
    ctx.stateStore.updateSettings({ sidebarMode: 'expanded' });
    ctx.syncAllWindowsAppearance();
    ctx.broadcastToInstance(mainInst);
    const expandedRevealedAtRestOk = await waitForCondition(
      () =>
        ctx.stateStore.getSettings().sidebarMode === 'expanded' &&
        mainInst.viewCoordinator.getDockEdgeRevealed() === true &&
        mainInst.viewCoordinator.dockView.getBounds().width === expectedDockRestW,
      1500
    );

    // Also test media-playback dock auto-hide when sidebarMode is 'expanded'
    mainInst.viewCoordinator.setDockPointerInside(false);
    mainInst.viewCoordinator.notifyActiveMediaPlaying(true);
    const expandedImmediateHideOk = await waitForCondition(
      () => mainInst.viewCoordinator.getDockEdgeRevealed() === false,
      90,
      10
    );

    await waitForPaint(420);
    const expandedCollapsedBounds = mainInst.viewCoordinator.dockView.getBounds();
    const expandedCollapsedSensorOk = expandedCollapsedBounds.width === 14;

    mainInst.viewCoordinator.setDockPointerInside(true);
    const expandedHoverRevealedOk = await waitForCondition(
      () =>
        mainInst.viewCoordinator.getDockEdgeRevealed() === true &&
        mainInst.viewCoordinator.dockView.getBounds().width >= 82,
      1500
    );

    mainInst.viewCoordinator.setDockPointerInside(false);
    const expandedLeaveImmediateHideOk = await waitForCondition(
      () => mainInst.viewCoordinator.getDockEdgeRevealed() === false,
      90,
      10
    );

    mainInst.viewCoordinator.notifyActiveMediaPlaying(false);
    const expandedMediaStopReRevealedOk = await waitForCondition(
      () =>
        mainInst.viewCoordinator.getDockEdgeRevealed() === true &&
        mainInst.viewCoordinator.dockView.getBounds().width >= 82 &&
        mainInst.viewCoordinator.dockView.getBounds().width === expectedDockRestW,
      1500
    );
    await waitForCondition(
      async () =>
        Boolean(
          await dockWc.executeJavaScript(
            `(() => {
              const cluster = document.querySelector('.dock-cluster');
              return Boolean(cluster) && !cluster.classList.contains('hidden');
            })()`
          )
        ),
      1500
    );
    await waitForPaint(300);

    dockAutoHideAndMediaDiag = {
      revealedInitially,
      immediateHideOk,
      collapsedBounds,
      collapsedSensorOk,
      reRevealedOk,
      revealedBounds,
      zeroVerticalJumpOk,
      expandedRevealedAtRestOk,
      expandedImmediateHideOk,
      expandedCollapsedBounds,
      expandedCollapsedSensorOk,
      expandedHoverRevealedOk,
      expandedLeaveImmediateHideOk,
      expandedMediaStopReRevealedOk
    };
    return (
      revealedInitially &&
      immediateHideOk &&
      collapsedSensorOk &&
      reRevealedOk &&
      zeroVerticalJumpOk &&
      expandedRevealedAtRestOk &&
      expandedImmediateHideOk &&
      expandedCollapsedSensorOk &&
      expandedHoverRevealedOk &&
      expandedLeaveImmediateHideOk &&
      expandedMediaStopReRevealedOk
    );
  })();

  // 1g. v0.1.2 regression: dockPlusUnifiedPillOk
  let dockPlusUnifiedPillDiag: Record<string, unknown> | null = null;
  const dockPlusUnifiedPillOk = await (async () => {
    const countBefore = mainInst.tabManager.getTabs().length;
    await dockWc.executeJavaScript(`(() => {
      const plus = document.querySelector('[data-dock-plus]');
      plus?.dispatchEvent(new PointerEvent('pointerenter', { bubbles: true, cancelable: true }));
    })()`);

    let hoverDiag: Record<string, unknown> = {};
    const plusHoverOk = await waitForCondition(async () => {
      const res = (await dockWc.executeJavaScript(`(() => {
        const plus = document.querySelector('[data-dock-plus]');
        const pill = document.querySelector('[data-dock-pill]');
        if (!plus || !pill) return { ok: false, hasPlus: Boolean(plus), hasPill: Boolean(pill) };
        const bg = getComputedStyle(plus).backgroundColor;
        const pr = plus.getBoundingClientRect();
        const pillR = pill.getBoundingClientRect();
        const plusCenterY = pr.top + pr.height / 2;
        const pillCenterY = pillR.top + pillR.height / 2;
        return {
          ok: bg === 'rgba(0, 0, 0, 0)' && Math.abs(pillCenterY - plusCenterY) <= 2,
          bg,
          plusCenterY: Number(plusCenterY.toFixed(1)),
          pillCenterY: Number(pillCenterY.toFixed(1))
        };
      })()`)) as Record<string, unknown> & { ok: boolean };
      hoverDiag = res;
      return res.ok;
    }, 1500);

    await dockWc.executeJavaScript(`(() => {
      const plus = document.querySelector('[data-dock-plus]');
      plus?.click();
    })()`);
    const commandOpened = await waitForCondition(() => mainInst.overlayMode === 'command-new', 1500);

    ovWc.focus();
    await ovWc.insertText(`${fixtureServer.baseUrl}/linear`);
    await waitForCondition(
      async () =>
        Boolean(
          await ovWc.executeJavaScript(
            `document.querySelector('.command-input')?.value?.includes('/linear')`
          )
        ),
      1500
    );
    await ovWc.executeJavaScript(`(() => {
      const form = document.querySelector('.command-capsule');
      form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    })()`);

    const navigatedToNewTab = await waitForCondition(
      () =>
        mainInst.tabManager.getTabs().length === countBefore + 1 &&
        mainInst.overlayMode === 'none',
      2500
    );

    let settledDiag: Record<string, unknown> = {};
    const pillSettledOnActiveTabOk = await waitForCondition(async () => {
      const res = (await dockWc.executeJavaScript(`(() => {
        const plus = document.querySelector('[data-dock-plus]');
        const activeSlot = document.querySelector('.dock-slot.active[data-dock-item]');
        const pill = document.querySelector('[data-dock-pill]');
        if (!plus || !activeSlot || !pill) return { ok: false };
        const pr = plus.getBoundingClientRect();
        const ar = activeSlot.getBoundingClientRect();
        const pillR = pill.getBoundingClientRect();
        const plusCenterY = pr.top + pr.height / 2;
        const activeCenterY = ar.top + ar.height / 2;
        const pillCenterY = pillR.top + pillR.height / 2;
        return {
          ok: Math.abs(pillCenterY - activeCenterY) <= 2 && Math.abs(pillCenterY - plusCenterY) > 10,
          plusCenterY: Number(plusCenterY.toFixed(1)),
          activeCenterY: Number(activeCenterY.toFixed(1)),
          pillCenterY: Number(pillCenterY.toFixed(1))
        };
      })()`)) as Record<string, unknown> & { ok: boolean };
      settledDiag = res;
      return res.ok;
    }, 1500);

    const newActiveId = mainInst.tabManager.getActiveTabId();
    if (newActiveId && newActiveId !== createdTabId) {
      await mainInst.tabManager.closeTab(newActiveId);
    }

    dockPlusUnifiedPillDiag = {
      plusHoverOk,
      hoverDiag,
      commandOpened,
      navigatedToNewTab,
      pillSettledOnActiveTabOk,
      settledDiag
    };
    return plusHoverOk && commandOpened && navigatedToNewTab && pillSettledOnActiveTabOk;
  })();

  // 1h. v0.1.2 regression: youtubeGridAdCleanOk
  let youtubeGridAdCleanDiag: Record<string, unknown> | null = null;
  const youtubeGridAdCleanOk = await (async () => {
    const hasCssHasRule = YOUTUBE_COSMETIC_CSS.includes('ytd-rich-item-renderer:has(');
    const ytTestTabId = await mainInst.tabManager.createTab('about:blank', true);
    if (!ytTestTabId) {
      youtubeGridAdCleanDiag = { hasCssHasRule, created: false };
      return false;
    }
    const ytTab = mainInst.tabManager.getActiveTab();
    await waitForCondition(() => Boolean(ytTab && ytTab.state.id === ytTestTabId && !ytTab.state.isLoading), 2000);
    let scriptletResult: { len: number; videoId: string | null } = { len: -1, videoId: null };
    if (ytTab?.view && !ytTab.view.webContents.isDestroyed()) {
      scriptletResult = (await ytTab.view.webContents.executeJavaScript(`(() => {
        window.ytInitialData = {
          richGridRenderer: {
            contents: [
              { richItemRenderer: { content: { adSlotRenderer: {} } } },
              { richItemRenderer: { content: { videoRenderer: { videoId: 'v1' } } } }
            ]
          }
        };
        ${YOUTUBE_SCRIPTLET_SOURCE}
        const contents = window.ytInitialData?.richGridRenderer?.contents ?? [];
        return {
          len: contents.length,
          videoId: contents[0]?.richItemRenderer?.content?.videoRenderer?.videoId ?? null
        };
      })()`)) as { len: number; videoId: string | null };
    }
    await mainInst.tabManager.closeTab(ytTestTabId);
    youtubeGridAdCleanDiag = { hasCssHasRule, scriptletResult };
    return hasCssHasRule && scriptletResult.len === 1 && scriptletResult.videoId === 'v1';
  })();

  // 2. Zen-style tab utilities: duplicate, reopen closed, Shift shortcuts, zoom, media perms
  const utilityUrl = 'https://example.com/zen-tab';
  await mainInst.tabManager.createTab(utilityUrl, false);
  const utilityTab = mainInst.tabManager.getTabs().find((t) => t.url === utilityUrl);
  const countBeforeDuplicate = mainInst.tabManager.getTabs().length;
  if (utilityTab) await mainInst.tabManager.duplicateTab(utilityTab.id);
  const duplicateOk = Boolean(
    utilityTab &&
      mainInst.tabManager.getTabs().length === countBeforeDuplicate + 1 &&
      mainInst.tabManager.getActiveTab()?.state.url === utilityUrl
  );

  const fakeEvent = {
    preventDefault: () => undefined
  } as unknown as Parameters<typeof mainInst.tabManager.handleAcceleratorInput>[0];
  const accelerator = (key: string, shift: boolean) =>
    ({
      type: 'keyDown',
      key,
      control: true,
      shift
    }) as unknown as Parameters<typeof mainInst.tabManager.handleAcceleratorInput>[1];

  const bookmarkBefore = ctx.stateStore.isBookmarked(utilityUrl);
  const activeForDuplicate = mainInst.tabManager.getActiveTabId();
  if (activeForDuplicate) await mainInst.tabManager.closeTab(activeForDuplicate);
  const countBeforeReopen = mainInst.tabManager.getTabs().length;
  mainInst.tabManager.handleAcceleratorInput(fakeEvent, accelerator('t', true));
  await waitForCondition(
    () => mainInst.tabManager.getTabs().length === countBeforeReopen + 1,
    1000
  );
  const reopenOk =
    mainInst.tabManager.getTabs().length === countBeforeReopen + 1 &&
    mainInst.tabManager.getActiveTab()?.state.url === utilityUrl;

  const countBeforeShiftDuplicate = mainInst.tabManager.getTabs().length;
  mainInst.tabManager.handleAcceleratorInput(fakeEvent, accelerator('d', true));
  await waitForCondition(
    () => mainInst.tabManager.getTabs().length === countBeforeShiftDuplicate + 1,
    1000
  );
  const shiftDuplicateOk =
    mainInst.tabManager.getTabs().length === countBeforeShiftDuplicate + 1 &&
    ctx.stateStore.isBookmarked(utilityUrl) === bookmarkBefore;

  const zoomUrl = 'https://example.com/zoom-persist';
  const zoomTabId = await mainInst.tabManager.createTab(zoomUrl, true);
  if (zoomTabId) {
    mainInst.tabManager.adjustActiveZoom('reset');
    mainInst.tabManager.adjustActiveZoom('in');
  }
  const persistedZoom = ctx.stateStore.getSiteZoom(zoomUrl);
  if (zoomTabId) await mainInst.tabManager.closeTab(zoomTabId);
  const restoredZoomTabId = await mainInst.tabManager.createTab(zoomUrl, true);
  const restoredZoomState = restoredZoomTabId
    ? mainInst.tabManager.getTabState(restoredZoomTabId)
    : null;
  const restoredZoom = restoredZoomState?.zoomFactor ?? 1;
  mainInst.tabManager.adjustActiveZoom('reset');
  const zoomResetClearedOk = ctx.stateStore.getSiteZoom(zoomUrl) === null;
  const perSiteZoomOk =
    persistedZoom !== null &&
    Math.abs(persistedZoom - 1.1) < 0.01 &&
    Math.abs(restoredZoom - 1.1) < 0.01 &&
    zoomResetClearedOk;

  // Verify independent media permission checks (mic allow vs camera block on the same origin)
  const previousPermExceptions = ctx.stateStore.getSettings().sitePermissionExceptions;
  ctx.stateStore.updateSettings({
    sitePermissionExceptions: [
      { origin: 'https://example.com', permission: 'microphone', setting: 'allow', updatedAt: Date.now() },
      { origin: 'https://example.com', permission: 'camera', setting: 'block', updatedAt: Date.now() }
    ]
  });
  ctx.sitePermissionManager.handleSettingsUpdated(ctx.stateStore.getSettings());
  const restoredWc = restoredZoomTabId ? mainInst.tabManager.getTabWebContents(restoredZoomTabId) : null;
  for (let i = 0; i < 60 && restoredWc && !restoredWc.getURL().startsWith('https://example.com/'); i += 1) {
    await new Promise((r) => setTimeout(r, 25));
  }
  const mediaPermStates = restoredWc
    ? ((await restoredWc.executeJavaScript(`(async () => {
        const mic = (await navigator.permissions.query({ name: 'microphone' })).state;
        const cam = (await navigator.permissions.query({ name: 'camera' })).state;
        return { mic, cam };
      })()`)) as { mic?: string; cam?: string })
    : { mic: '', cam: '' };
  const mediaPermissionSplitOk = mediaPermStates.mic === 'granted' && mediaPermStates.cam !== 'granted';
  ctx.stateStore.updateSettings({ sitePermissionExceptions: previousPermExceptions });
  ctx.sitePermissionManager.handleSettingsUpdated(ctx.stateStore.getSettings());

  const orderedTabs = mainInst.tabManager.getTabs();
  const firstTabId = orderedTabs[0]?.id;
  const lastTabId = orderedTabs[orderedTabs.length - 1]?.id;
  mainInst.tabManager.handleAcceleratorInput(fakeEvent, accelerator('1', false));
  const firstShortcutOk = mainInst.tabManager.getActiveTabId() === firstTabId;
  mainInst.tabManager.handleAcceleratorInput(fakeEvent, accelerator('9', false));
  const numericShortcutsOk =
    firstShortcutOk && mainInst.tabManager.getActiveTabId() === lastTabId;

  for (const tab of mainInst.tabManager.getTabs().filter((t) => t.url.startsWith('https://example.com/'))) {
    await mainInst.tabManager.closeTab(tab.id);
  }

  // defaultZoomFactor baseline zoom
  const previousDefaultZoom = ctx.stateStore.getSettings().defaultZoomFactor;
  const freshZoomUrl = 'https://example.com/default-zoom-baseline';
  ctx.stateStore.clearSiteZoom(freshZoomUrl);
  await shellWc.executeJavaScript('window.aphrodite.updateSettings({ defaultZoomFactor: 1.25 })');
  const defaultZoomUpdated = await waitForCondition(
    () => Math.abs(ctx.stateStore.getSettings().defaultZoomFactor - 1.25) < 0.01
  );
  const freshZoomTabId = await mainInst.tabManager.createTab(freshZoomUrl, true);
  const freshZoomApplied = await waitForCondition(() => {
    const state = mainInst.tabManager.getTabState(freshZoomTabId);
    const wc = mainInst.tabManager.getTabWebContents(freshZoomTabId);
    return Boolean(
      state &&
        wc &&
        Math.abs(state.zoomFactor - 1.25) < 0.01 &&
        Math.abs(wc.getZoomFactor() - 1.25) < 0.05 &&
        ctx.stateStore.getSiteZoom(freshZoomUrl) === null
    );
  }, 4500);
  await shellWc.executeJavaScript(
    `window.aphrodite.updateSettings({ defaultZoomFactor: ${previousDefaultZoom} })`
  );
  const defaultZoomRestored = await waitForCondition(() => {
    const state = mainInst.tabManager.getTabState(freshZoomTabId);
    const wc = mainInst.tabManager.getTabWebContents(freshZoomTabId);
    return Boolean(
      Math.abs(ctx.stateStore.getSettings().defaultZoomFactor - previousDefaultZoom) < 0.01 &&
        state &&
        wc &&
        Math.abs(state.zoomFactor - previousDefaultZoom) < 0.01 &&
        Math.abs(wc.getZoomFactor() - previousDefaultZoom) < 0.05
    );
  }, 2000);
  if (freshZoomTabId) {
    await mainInst.tabManager.closeTab(freshZoomTabId);
  }
  const defaultZoomOk = defaultZoomUpdated && freshZoomApplied && defaultZoomRestored;

  // 3. Floating macOS Settings Modal inside overlayView (no settings tab created!)
  const tabsBeforeSettings = mainInst.tabManager.getTabs().length;
  const activeTabBeforeSettings = mainInst.tabManager.getActiveTabId() ?? '';
  const openSettingsReturn = await mainInst.tabManager.openSettingsTab();
  const openedViaHelperOk =
    openSettingsReturn === activeTabBeforeSettings &&
    mainInst.overlayMode === 'settings-modal' &&
    mainInst.tabManager.getTabs().length === tabsBeforeSettings;

  ctx.setOverlayMode(mainInst, 'none');
  await shellWc.executeJavaScript('window.aphrodite.openOverlay("settings-modal")');
  const settingsModalVisibleOk = await waitForCondition(
    async () =>
      Boolean(
        mainInst.overlayMode === 'settings-modal' &&
          mainInst.tabManager.getTabs().length === tabsBeforeSettings &&
          (await ovWc.executeJavaScript(
            'Boolean(document.querySelector(".settings-modal") && document.querySelectorAll(".nav-item").length === 10)'
          ))
      ),
    2000
  );

  // Verify 0 native <select> and 0 native <input type="color"> across ALL 10 settings sections
  let zeroNativeSelectsOk = true;
  let zeroNativeColorInputsOk = true;
  const sectionLabels = [
    '일반',
    '검색',
    '단축키',
    '모양',
    '북마크 · 기록',
    '개인정보 · 사이트',
    '비밀번호',
    '광고 차단',
    '확장 프로그램 · 장치',
    '성능 · 시스템'
  ];
  for (const label of sectionLabels) {
    await ovWc.executeJavaScript(`(() => {
      const items = Array.from(document.querySelectorAll('.nav-item'));
      items.find((el) => el.textContent?.trim() === ${JSON.stringify(label)})?.click();
    })()`);
    await waitForPaint(50);
    const counts = (await ovWc.executeJavaScript(`({
      selects: document.querySelectorAll('select').length,
      colors: document.querySelectorAll('input[type="color"]').length
    })`)) as { selects: number; colors: number };
    if (counts.selects > 0) zeroNativeSelectsOk = false;
    if (counts.colors > 0) zeroNativeColorInputsOk = false;
  }

  // Verify privileged IPCs inside overlayView settings-modal (`listCookieSites`, `setShortcutCapture`)
  const overlayCookieIpcOk = Boolean(
    await ovWc.executeJavaScript(
      'window.aphrodite.listCookieSites().then((res) => Array.isArray(res), () => false)'
    )
  );
  const overlayShortcutCaptureIpcOk = Boolean(
    await ovWc.executeJavaScript(
      'window.aphrodite.setShortcutCapture(true).then(() => window.aphrodite.setShortcutCapture(false)).then(() => true, () => false)'
    )
  );

  // Verify shell is still rejected for sensitive credential reveal IPC
  const shellRevealRejected = Boolean(
    await shellWc.executeJavaScript(
      'window.aphrodite.revealSavedCredential("fake-id").then(() => false, () => true)'
    )
  );

  // Verify 개인정보 · 사이트 GlassSelect triggers
  await ovWc.executeJavaScript(`(() => {
    Array.from(document.querySelectorAll('.nav-item')).find((el) => el.textContent?.includes('개인정보'))?.click();
  })()`);
  const privacyUiOk = await waitForCondition(
    async () =>
      Boolean(
        await ovWc.executeJavaScript(`Boolean(
          document.querySelector('.privacy-settings') &&
          document.querySelectorAll('.permission-row').length === 6 &&
          document.querySelectorAll('select').length === 0 &&
          document.querySelectorAll('.privacy-settings .glass-select-trigger').length >= 6
        )`)
      ),
    1500
  );

  // Verify 라이브러리 GlassSelect triggers on both tabs
  await ovWc.executeJavaScript(`(() => {
    Array.from(document.querySelectorAll('.nav-item')).find((el) => el.textContent?.includes('라이브러리'))?.click();
  })()`);
  const libraryBookmarksUiOk = await waitForCondition(
    async () =>
      Boolean(
        await ovWc.executeJavaScript(`Boolean(
          document.querySelector('.library-settings') &&
          document.querySelector('.sp-tabs') &&
          document.querySelectorAll('select').length === 0 &&
          document.querySelectorAll('.library-settings .glass-select-trigger').length >= 1
        )`)
      ),
    1500
  );
  await ovWc.executeJavaScript(`(() => {
    Array.from(document.querySelectorAll('.library-settings .sp-tabs button')).find((el) => el.textContent?.includes('방문 기록'))?.click();
  })()`);
  const libraryHistoryUiOk = await waitForCondition(
    async () =>
      Boolean(
        await ovWc.executeJavaScript(`Boolean(
          document.querySelectorAll('select').length === 0 &&
          document.querySelectorAll('.library-settings .glass-select-trigger').length >= 1
        )`)
      ),
    1500
  );
  const libraryUiOk = libraryBookmarksUiOk && libraryHistoryUiOk;

  // Verify 비밀번호 section with DPAPI save/reveal/delete inside settings-modal
  const passwordUiAvailable = await safeStorage.isAsyncEncryptionAvailable();
  const passwordUiSaved = passwordUiAvailable
    ? await ctx.passwordVault.saveCredential('https://example.com/login', 'smoke-user', 'smoke-password')
    : true;
  ctx.broadcastAllInstances();
  await ovWc.executeJavaScript(`(() => {
    Array.from(document.querySelectorAll('.nav-item')).find((el) => el.textContent?.includes('비밀번호'))?.click();
  })()`);
  let passwordUiOk = !passwordUiAvailable;
  if (passwordUiAvailable) {
    const passwordListUiOk = await waitForCondition(
      async () =>
        Boolean(
          await ovWc.executeJavaScript(`(() => {
            const row = document.querySelector('.password-settings .site-row');
            return Boolean(row && row.textContent?.includes('example.com') && row.textContent?.includes('계정 1개'));
          })()`)
        ),
      1500
    );
    await ovWc.executeJavaScript(
      'document.querySelector(".password-settings .site-row")?.click()'
    );
    const passwordDetailUiOk = await waitForCondition(
      async () =>
        Boolean(
          await ovWc.executeJavaScript(`(() => {
            const detail = document.querySelector('.password-settings .site-detail');
            return Boolean(detail && detail.textContent?.includes('smoke-user'));
          })()`)
        ),
      1500
    );
    await ovWc.executeJavaScript(
      'document.querySelector(".password-settings .reveal-button")?.click()'
    );
    const passwordRevealUiOk = await waitForCondition(
      async () =>
        Boolean(
          await ovWc.executeJavaScript(
            'document.querySelector(".password-settings .saved-password")?.textContent?.trim() === "smoke-password"'
          )
        ),
      1500
    );
    await ovWc.executeJavaScript(
      'document.querySelector(".password-settings .delete-button")?.click()'
    );
    const passwordDeletedOk = await waitForCondition(
      () => !ctx.passwordVault.listMetadata().some((item) => item.username === 'smoke-user'),
      1500
    );
    passwordUiOk = Boolean(
      passwordUiSaved &&
        passwordListUiOk &&
        passwordDetailUiOk &&
        passwordRevealUiOk &&
        passwordDeletedOk
    );
  }

  // Verify 검색 section controls (direction, tooltips, GlassSelect; 제안 그룹 배치 순서 removed)
  await ovWc.executeJavaScript(`(() => {
    Array.from(document.querySelectorAll('.nav-item')).find((el) => el.textContent?.trim() === '검색')?.click();
  })()`);
  const searchSectionOk = await waitForCondition(
    async () =>
      Boolean(
        await ovWc.executeJavaScript(`Boolean(
          document.querySelector('.section-heading')?.textContent?.trim() === '검색' &&
          document.querySelectorAll('.glass-select-trigger').length >= 2 &&
          !(document.querySelector('.settings-modal')?.textContent ?? '').includes('제안 그룹 배치 순서')
        )`)
      ),
    1500
  );
  await ovWc.executeJavaScript(
    'document.querySelector("[aria-label=\\"검색 힌트 표시\\"]")?.click()'
  );
  const tooltipsToggledOff = await waitForCondition(
    async () =>
      Boolean(
        !ctx.stateStore.getSettings().searchTooltipsEnabled &&
          (await ovWc.executeJavaScript(
            'document.querySelector("[aria-label=\\"검색 힌트 표시\\"]")?.getAttribute("aria-checked") === "false"'
          ))
      ),
    1500
  );
  await ovWc.executeJavaScript(
    'document.querySelector("[aria-label=\\"검색 힌트 표시\\"]")?.click()'
  );
  const tooltipsRestored = await waitForCondition(
    async () =>
      Boolean(
        ctx.stateStore.getSettings().searchTooltipsEnabled &&
          (await ovWc.executeJavaScript(
            'document.querySelector("[aria-label=\\"검색 힌트 표시\\"]")?.getAttribute("aria-checked") === "true"'
          ))
      ),
    1500
  );
  const searchTooltipsOk = searchSectionOk && tooltipsToggledOff && tooltipsRestored;

  // Dropdown Portal Regression Check (00:10 Video Bug): 주소 표시 형식 GlassSelect
  const prevAddressBarFormat = ctx.stateStore.getSettings().addressBarFormat;
  const sidebarLeftBeforeDropdown = (await ovWc.executeJavaScript(
    'document.querySelector(".modal-sidebar")?.getBoundingClientRect().left ?? -1'
  )) as number;
  await ovWc.executeJavaScript(
    'document.querySelector(\'[aria-label="주소 표시 형식"]\')?.click()'
  );
  await waitForPaint(180);
  const dropdownAlignDiag = (await ovWc.executeJavaScript(`(() => {
    const modal = document.querySelector('.settings-modal');
    const sidebar = document.querySelector('.modal-sidebar');
    const trigger = document.querySelector('[aria-label="주소 표시 형식"]');
    const menu = document.querySelector('.glass-select-menu');
    if (!modal || !sidebar || !trigger || !menu) {
      return { found: false, hasModal: Boolean(modal), hasSidebar: Boolean(sidebar), hasTrigger: Boolean(trigger), hasMenu: Boolean(menu) };
    }
    const triggerRect = trigger.getBoundingClientRect();
    const menuRect = menu.getBoundingClientRect();
    const sidebarLeft = sidebar.getBoundingClientRect().left;
    return {
      found: true,
      outsideModal: !modal.contains(menu),
      insidePortalRoot: Boolean(menu.closest('[data-portal-root]')),
      leftDelta: Math.abs(menuRect.left - triggerRect.left),
      belowDelta: Math.abs(menuRect.top - triggerRect.bottom),
      aboveDelta: Math.abs(triggerRect.top - menuRect.bottom),
      sidebarLeft
    };
  })()`)) as {
    found: boolean;
    outsideModal?: boolean;
    insidePortalRoot?: boolean;
    leftDelta?: number;
    belowDelta?: number;
    aboveDelta?: number;
    sidebarLeft?: number;
  };
  const dropdownOptionClicked = await ovWc.executeJavaScript(`(() => {
    const opts = Array.from(document.querySelectorAll('.glass-select-option'));
    const nextOpt = opts.find((el) => !el.classList.contains('selected'));
    if (!nextOpt) return false;
    nextOpt.click();
    return true;
  })()`);
  const dropdownSelectedAndClosed = await waitForCondition(
    async () =>
      Boolean(
        ctx.stateStore.getSettings().addressBarFormat !== prevAddressBarFormat &&
          (await ovWc.executeJavaScript(
            '!document.querySelector(".glass-select-menu") && Boolean(document.querySelector(".settings-modal"))'
          ))
      ),
    1500
  );
  ctx.stateStore.updateSettings({ addressBarFormat: prevAddressBarFormat });
  ctx.broadcastAllInstances();
  const dropdownPortalAlignedOk = Boolean(
    dropdownAlignDiag.found &&
      dropdownAlignDiag.outsideModal &&
      dropdownAlignDiag.insidePortalRoot &&
      (dropdownAlignDiag.leftDelta ?? 999) <= 12 &&
      ((dropdownAlignDiag.belowDelta ?? 999) <= 16 || (dropdownAlignDiag.aboveDelta ?? 999) <= 16) &&
      sidebarLeftBeforeDropdown >= 0 &&
      (dropdownAlignDiag.sidebarLeft ?? -1) >= 0 &&
      Math.abs((dropdownAlignDiag.sidebarLeft ?? -1) - sidebarLeftBeforeDropdown) < 1 &&
      dropdownOptionClicked &&
      dropdownSelectedAndClosed
  );
  const searchDiag = searchTooltipsOk
    ? null
    : {
        searchSectionOk,
        tooltipsToggledOff,
        tooltipsRestored,
        heading: await ovWc.executeJavaScript(
          'document.querySelector(".section-heading")?.textContent?.trim()'
        ),
        selectCount: await ovWc.executeJavaScript(
          'document.querySelectorAll(".glass-select-trigger").length'
        ),
        tooltipBtn: await ovWc.executeJavaScript(
          'Boolean(document.querySelector("[aria-label=\\"검색 힌트 표시\\"]"))'
        ),
        currentValue: ctx.stateStore.getSettings().searchTooltipsEnabled
      };

  // Verify 단축키 section renders 3 distinct .sp-group topic cards + recording & rebind
  await ovWc.executeJavaScript(`(() => {
    Array.from(document.querySelectorAll('.nav-item')).find((el) => el.textContent?.trim() === '단축키')?.click();
  })()`);
  await waitForCondition(
    async () =>
      Boolean(await ovWc.executeJavaScript('Boolean(document.querySelector(".shortcut-key"))')),
    1500
  );
  const shortcutGroupsDiag = (await ovWc.executeJavaScript(`(() => {
    const groups = Array.from(document.querySelectorAll('.shortcut-settings .sp-group'));
    const titles = Array.from(document.querySelectorAll('.shortcut-settings .sp-section-title')).map((el) => el.textContent?.trim());
    return { groupCount: groups.length, titles };
  })()`)) as { groupCount: number; titles: string[] };
  const shortcutGroupsOk =
    shortcutGroupsDiag.groupCount === 3 &&
    shortcutGroupsDiag.titles.includes('탐색 및 검색') &&
    shortcutGroupsDiag.titles.includes('탭 관리') &&
    shortcutGroupsDiag.titles.includes('북마크');
  await ovWc.executeJavaScript('document.querySelector(".shortcut-key")?.click()');
  await waitForPaint(50);
  await ovWc.executeJavaScript(`(() => {
    const key = document.querySelector('.shortcut-key');
    key?.dispatchEvent(new KeyboardEvent('keydown', {
      key: 't', ctrlKey: true, altKey: true, bubbles: true, cancelable: true
    }));
  })()`);
  const shortcutEditOk = await waitForCondition(
    async () =>
      Boolean(
        ctx.stateStore.getSettings().shortcutBindings.newTab === 'Ctrl+Alt+T' &&
          (await ovWc.executeJavaScript(
            '!document.querySelector(".shortcut-key.recording")'
          ))
      ),
    1500
  );
  await waitForPaint(100);
  mainInst.tabManager.handleAcceleratorInput(fakeEvent, {
    type: 'keyDown',
    key: 't',
    control: true,
    alt: true,
    shift: false
  } as unknown as Parameters<typeof mainInst.tabManager.handleAcceleratorInput>[1]);
  const customShortcutActionOk = await waitForCondition(
    () => mainInst.overlayMode === 'command-new',
    1000
  );
  ctx.setOverlayMode(mainInst, 'settings-modal');
  await waitForCondition(
    async () =>
      Boolean(await ovWc.executeJavaScript('document.querySelectorAll(".nav-item").length >= 10')),
    1500
  );
  await ovWc.executeJavaScript(`(() => {
    Array.from(document.querySelectorAll('.nav-item')).find((el) => el.textContent?.trim() === '단축키')?.click();
  })()`);
  await waitForCondition(
    async () =>
      Boolean(await ovWc.executeJavaScript('Boolean(document.querySelector(".shortcut-settings"))')),
    1500
  );
  await ovWc.executeJavaScript(`(() => {
    Array.from(document.querySelectorAll('.shortcut-settings .sp-btn')).find((el) => el.textContent?.includes('기본값 복원'))?.click();
  })()`);
  const shortcutRestoredOk = await waitForCondition(
    () => ctx.stateStore.getSettings().shortcutBindings.newTab === 'Ctrl+T',
    1000
  );
  const shortcutSettingsOk = shortcutEditOk && customShortcutActionOk && shortcutRestoredOk;
  const shortcutDiag = shortcutSettingsOk
    ? null
    : {
        shortcutEditOk,
        customShortcutActionOk,
        shortcutRestoredOk,
        currentNewTabBinding: ctx.stateStore.getSettings().shortcutBindings.newTab,
        overlayMode: mainInst.overlayMode
      };

  // Verify accent color live-sync across .shell-root and .overlay-theme-root
  const previousAccent = ctx.stateStore.getSettings().theme.accentColor;
  const probeAccent = '#30d158';
  await ovWc.executeJavaScript(
    `window.aphrodite.updateTheme({ accentColor: ${JSON.stringify(probeAccent)} })`
  );
  const accentAppliedOk = await waitForCondition(async () => {
    const [shellAccent, overlayAccent] = await Promise.all([
      shellWc.executeJavaScript(
        'getComputedStyle(document.querySelector(".shell-root")).getPropertyValue("--user-accent").trim().toLowerCase()'
      ),
      ovWc.executeJavaScript(
        'getComputedStyle(document.querySelector(".overlay-theme-root")).getPropertyValue("--user-accent").trim().toLowerCase()'
      )
    ]);
    return shellAccent === probeAccent && overlayAccent === probeAccent;
  }, 1500);
  await ovWc.executeJavaScript(
    `window.aphrodite.updateTheme({ accentColor: ${JSON.stringify(previousAccent)} })`
  );
  const accentRestoredOk = await waitForCondition(async () => {
    const shellAccent = (await shellWc.executeJavaScript(
      'getComputedStyle(document.querySelector(".shell-root")).getPropertyValue("--user-accent").trim().toLowerCase()'
    )) as string;
    return shellAccent === previousAccent.toLowerCase();
  }, 1500);
  const accentSyncOk = accentAppliedOk && accentRestoredOk;

  // Step 3.1: Real Click Regression Test for GlassSelect inside SettingsModal (search engine -> Naver)
  await ovWc.executeJavaScript(`(() => {
    Array.from(document.querySelectorAll('.nav-item')).find((el) => el.textContent?.trim() === '검색')?.click();
  })()`);
  await waitForCondition(
    async () =>
      Boolean(
        await ovWc.executeJavaScript(
          'Boolean(document.querySelector(".sp-group .glass-select-trigger"))'
        )
      ),
    1500
  );
  await ovWc.executeJavaScript(`(() => {
    const trigger = document.querySelector('.sp-group .glass-select-trigger');
    if (!trigger) return;
    trigger.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 1 }));
    trigger.click();
  })()`);
  await waitForPaint(240);
  const glassSelectHitDiag = (await ovWc.executeJavaScript(`(() => {
    const menu = document.querySelector('.glass-select-menu');
    if (!menu) return { opened: false };
    const inPortal = Boolean(menu.closest('[data-portal-root]'));
    const pointerEvents = getComputedStyle(menu).pointerEvents;
    const naverOpt = Array.from(menu.querySelectorAll('.glass-select-option')).find((el) =>
      el.textContent?.toLowerCase().includes('naver') || el.textContent?.includes('네이버')
    );
    if (!naverOpt) return { opened: true, inPortal, pointerEvents, hasNaver: false };
    const rect = naverOpt.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const hitEl = document.elementFromPoint(cx, cy);
    const hitIsNaver = Boolean(hitEl && (hitEl === naverOpt || naverOpt.contains(hitEl)));
    const hitInsideModal = Boolean(hitEl?.closest('.settings-modal'));
    if (hitEl) {
      hitEl.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: cx, clientY: cy, pointerId: 1 }));
      hitEl.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: cx, clientY: cy }));
    }
    return { opened: true, inPortal, pointerEvents, hasNaver: true, hitIsNaver, hitInsideModal };
  })()`)) as {
    opened: boolean;
    inPortal?: boolean;
    pointerEvents?: string;
    hasNaver?: boolean;
    hitIsNaver?: boolean;
    hitInsideModal?: boolean;
  };
  const glassSelectUpdatedOk = await waitForCondition(
    () =>
      ctx.stateStore.getSettings().searchEngine === 'naver' &&
      mainInst.overlayMode === 'settings-modal',
    1500
  );
  const glassSelectRealClickOk = Boolean(
    glassSelectHitDiag.opened &&
      glassSelectHitDiag.inPortal &&
      glassSelectHitDiag.pointerEvents === 'auto' &&
      glassSelectHitDiag.hasNaver &&
      glassSelectHitDiag.hitIsNaver &&
      !glassSelectHitDiag.hitInsideModal &&
      glassSelectUpdatedOk
  );
  ctx.stateStore.updateSettings({ searchEngine: 'google' });
  ctx.broadcastAllInstances();

  // Step 3.2: Real Pointer Regression Test for GlassColorPicker inside SettingsModal
  await ovWc.executeJavaScript(`(() => {
    Array.from(document.querySelectorAll('.nav-item')).find((el) => el.textContent?.trim() === '외관')?.click();
  })()`);
  await waitForCondition(
    async () =>
      Boolean(await ovWc.executeJavaScript('Boolean(document.querySelector(".color-trigger"))')),
    1500
  );
  await ovWc.executeJavaScript('document.querySelector(".color-trigger")?.click()');
  await waitForPaint(240);
  const colorPickerDiag = (await ovWc.executeJavaScript(`(() => {
    const pop = document.querySelector('.glass-color-popover');
    if (!pop) return { opened: false };
    const pointerEvents = getComputedStyle(pop).pointerEvents;
    const svPad = pop.querySelector('.sv-pad');
    if (!svPad) return { opened: true, pointerEvents, hasSvPad: false };
    const rect = svPad.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.25;
    const cy = rect.top + rect.height * 0.5;
    const hitEl = document.elementFromPoint(cx, cy);
    const hitIsSvPad = Boolean(hitEl && (hitEl === svPad || svPad.contains(hitEl)));
    if (hitEl) {
      hitEl.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: cx, clientY: cy, pointerId: 1 }));
      hitEl.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: cx, clientY: cy, pointerId: 1 }));
    }
    return { opened: true, pointerEvents, hasSvPad: true, hitIsSvPad };
  })()`)) as {
    opened: boolean;
    pointerEvents?: string;
    hasSvPad?: boolean;
    hitIsSvPad?: boolean;
  };
  const colorPickerChangedOk = await waitForCondition(
    () =>
      ctx.stateStore.getSettings().theme.accentColor.toLowerCase() !== '#0a84ff' &&
      mainInst.overlayMode === 'settings-modal',
    1500
  );
  const glassColorPickerRealPointerOk = Boolean(
    colorPickerDiag.opened &&
      colorPickerDiag.pointerEvents === 'auto' &&
      colorPickerDiag.hasSvPad &&
      colorPickerDiag.hitIsSvPad &&
      colorPickerChangedOk
  );
  await ovWc.executeJavaScript('window.aphrodite.updateTheme({ accentColor: "#0a84ff" })');

  // Step 3.4: Language Switching Test ('en' -> 'ko' -> restore)
  const prevLanguage = ctx.stateStore.getSettings().language;
  ctx.stateStore.updateSettings({ language: 'en' });
  ctx.broadcastAllInstances();
  const enLanguageOk = await waitForCondition(async () => {
    const state = (await ovWc.executeJavaScript('window.aphrodite.getSnapshot()')) as {
      resolvedLanguage?: string;
    };
    const navTexts = (await ovWc.executeJavaScript(
      'Array.from(document.querySelectorAll(".nav-item")).map((el) => el.textContent?.trim())'
    )) as string[];
    const heading = (await ovWc.executeJavaScript(
      'document.querySelector(".section-heading")?.textContent?.trim()'
    )) as string | undefined;
    return Boolean(
      state.resolvedLanguage === 'en' &&
        navTexts.includes('General') &&
        navTexts.includes('Search') &&
        navTexts.includes('Appearance') &&
        heading === 'Appearance & Glass'
    );
  }, 1500);
  ctx.stateStore.updateSettings({ language: 'ko' });
  ctx.broadcastAllInstances();
  const koLanguageOk = await waitForCondition(async () => {
    const state = (await ovWc.executeJavaScript('window.aphrodite.getSnapshot()')) as {
      resolvedLanguage?: string;
    };
    const navTexts = (await ovWc.executeJavaScript(
      'Array.from(document.querySelectorAll(".nav-item")).map((el) => el.textContent?.trim())'
    )) as string[];
    const heading = (await ovWc.executeJavaScript(
      'document.querySelector(".section-heading")?.textContent?.trim()'
    )) as string | undefined;
    return Boolean(
      state.resolvedLanguage === 'ko' &&
        navTexts.includes('일반') &&
        navTexts.includes('검색') &&
        navTexts.includes('외관') &&
        heading === '외관 및 유리 재질'
    );
  }, 1500);
  ctx.stateStore.updateSettings({ language: prevLanguage });
  ctx.broadcastAllInstances();
  const languageSwitchingOk = enLanguageOk && koLanguageOk;

  ctx.setOverlayMode(mainInst, 'none');

  const settingsModalOk =
    openedViaHelperOk &&
    settingsModalVisibleOk &&
    zeroNativeSelectsOk &&
    zeroNativeColorInputsOk &&
    overlayCookieIpcOk &&
    overlayShortcutCaptureIpcOk &&
    shellRevealRejected &&
    privacyUiOk &&
    libraryUiOk &&
    passwordUiOk &&
    searchTooltipsOk &&
    dropdownPortalAlignedOk &&
    shortcutGroupsOk &&
    shortcutSettingsOk &&
    accentSyncOk;

  // 4. Zen Floating Command Bar: TAB_CREATE empty URL, empty suggestions=0, ordering, direction, Ctrl+Enter AI Mode
  const tabCountBeforeEmptyCreate = mainInst.tabManager.getTabs().length;
  const emptyCreateResult = await shellWc.executeJavaScript('window.aphrodite.createTab("")');
  const emptyCreateOpensCommandOk = await waitForCondition(
    async () =>
      Boolean(
        emptyCreateResult === '' &&
          mainInst.overlayMode === 'command-new' &&
          mainInst.tabManager.getTabs().length === tabCountBeforeEmptyCreate &&
          (await ovWc.executeJavaScript(`(() => {
            const container = document.querySelector('[data-command-container]');
            const input = document.querySelector('.command-input');
            const items = document.querySelectorAll('[data-suggestion-item]').length;
            return Boolean(container && input && items === 0);
          })()`))
      ),
    1500
  );

  // Seed history for deterministic local site suggestion matching
  ctx.stateStore.recordHistory({
    url: 'https://github.com/aphrodite-browser',
    title: 'Aphrodite Repository',
    favicon: ''
  });
  ctx.broadcastAllInstances();

  // Type query and check suggestions + direction/order attributes
  await ovWc.executeJavaScript(`(() => {
    const input = document.querySelector('.command-input');
    if (input) {
      input.value = 'github';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
  })()`);
  const suggestionsVisibleOk = await waitForCondition(
    async () =>
      Boolean(
        await ovWc.executeJavaScript(
          'document.querySelectorAll("[data-suggestion-group]").length >= 1 && document.querySelectorAll("[data-suggestion-item]").length >= 1'
        )
      ),
    1800
  );

  const defaultCmdAttrs = (await ovWc.executeJavaScript(`(() => {
    const c = document.querySelector('[data-command-container]');
    return { dir: c?.getAttribute('data-command-direction'), order: c?.getAttribute('data-command-order') };
  })()`)) as { dir?: string | null; order?: string | null };

  ctx.stateStore.updateSettings({
    commandDropdownDirection: 'up',
    commandSuggestionOrder: 'sites-first'
  });
  ctx.broadcastAllInstances();
  const flippedCmdAttrsOk = await waitForCondition(async () => {
    const attrs = (await ovWc.executeJavaScript(`(() => {
      const c = document.querySelector('[data-command-container]');
      const groups = Array.from(document.querySelectorAll('[data-suggestion-group]')).map(el => el.getAttribute('data-suggestion-group'));
      return {
        dir: c?.getAttribute('data-command-direction'),
        order: c?.getAttribute('data-command-order'),
        groups
      };
    })()`)) as { dir?: string | null; order?: string | null; groups: string[] };
    const orderRespected =
      attrs.groups.length < 2 || attrs.groups[0] === 'sites';
    return attrs.dir === 'up' && attrs.order === 'sites-first' && orderRespected;
  }, 1500);

  ctx.stateStore.updateSettings({
    commandDropdownDirection: 'down',
    commandSuggestionOrder: 'autocomplete-first'
  });
  ctx.broadcastAllInstances();

  // Ctrl+Enter -> Google AI Mode (udm=50)
  const expectedAiUrl = buildGoogleAiModeUrl('Smoke AI query');
  await ovWc.executeJavaScript(`(() => {
    const input = document.querySelector('.command-input');
    if (input) {
      input.value = 'Smoke AI query';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true
      }));
    }
  })()`);
  let openedGoogleAiUrl = '';
  const googleAiShortcutOk = await waitForCondition(() => {
    const tab = mainInst.tabManager.getTabs().find((t) =>
      t.url.startsWith('https://www.google.com/search?udm=50&q=')
    );
    if (tab) {
      openedGoogleAiUrl = tab.url;
      return true;
    }
    return false;
  }, 2000, 15);
  ctx.setOverlayMode(mainInst, 'none');

  const commandBarOk =
    emptyCreateOpensCommandOk &&
    suggestionsVisibleOk &&
    defaultCmdAttrs.dir === 'down' &&
    defaultCmdAttrs.order === 'autocomplete-first' &&
    flippedCmdAttrsOk &&
    googleAiShortcutOk;

  // 5. Adblock scriptlet & URL helper check
  const ytBundle = ctx.blockerService.getSyncScriptletsForUrl(
    'https://www.youtube.com/watch?v=test'
  );
  ctx.stateStore.updateSettings({ adblockWhitelist: ['whitelisted.example'] });
  const whitelistedSubframeBundle = ctx.blockerService.getSyncScriptletsForUrl(
    'https://www.youtube.com/embed/test',
    'https://whitelisted.example/page'
  );
  ctx.stateStore.updateSettings({ adblockWhitelist: [] });

  const searchUrlsOk = Boolean(
    resolveInputToUrl('hello world', 'custom', 'https://www.bing.com/search?q=%s') ===
      'https://www.bing.com/search?q=hello%20world' &&
      resolveInputToUrl('hello world', 'custom', 'javascript:alert(%s)') ===
        'https://www.google.com/search?q=hello%20world' &&
      buildGoogleAiModeUrl('hello AI') ===
        'https://www.google.com/search?udm=50&q=hello%20AI'
  );
  const adblockOk = Boolean(
    ytBundle.css.length > 0 &&
      ytBundle.script.includes('mutedByShield') &&
      whitelistedSubframeBundle.css === '' &&
      whitelistedSubframeBundle.script === ''
  );

  // 6. Tab Sleep & Wake check (preserving mute & zoom state)
  const bgTabId = await mainInst.tabManager.createTab('about:blank', false);
  await waitForCondition(() => !mainInst.tabManager.getTabState(bgTabId)?.isLoading, 1000);
  mainInst.tabManager.switchTab(bgTabId);
  mainInst.tabManager.toggleMuteTab(bgTabId);
  mainInst.tabManager.adjustActiveZoom('in');
  mainInst.tabManager.switchTab(createdTabId);
  const slept = mainInst.tabManager.sleepTab(bgTabId);
  const sleptState = mainInst.tabManager.getTabState(bgTabId);
  const sleepOk = Boolean(
    slept && sleptState?.isSleeping === true && sleptState.isMuted === true && sleptState.zoomFactor > 1.05
  );
  mainInst.tabManager.switchTab(bgTabId);
  const wakeOk = await waitForCondition(() => {
    const wc = mainInst.tabManager.getTabWebContents(bgTabId);
    return Boolean(
      mainInst.tabManager.getTabState(bgTabId)?.isSleeping === false &&
        wc?.isAudioMuted() === true &&
        Math.abs((wc?.getZoomFactor() ?? 1) - 1.1) < 0.05
    );
  }, 1500);

  for (const t of [...mainInst.tabManager.getTabs()]) {
    await mainInst.tabManager.closeTab(t.id);
  }

  // 7. Session restore keeps inactive tabs unloaded
  ctx.stateStore.saveSessionSnapshot({
    tabs: [
      {
        url: 'https://example.com/session-background',
        title: 'Background restored tab',
        favicon: '',
        isMuted: false,
        zoomFactor: 1
      },
      {
        url: 'https://example.com/session-active',
        title: 'Active restored tab',
        favicon: '',
        isMuted: true,
        zoomFactor: 1.2
      }
    ],
    activeIndex: 1
  });
  mainInst.tabManager.restoreSession(ctx.stateStore.getSessionSnapshot());
  const restoredTabs = mainInst.tabManager.getTabs();
  const restoredActive = mainInst.tabManager.getActiveTab();
  const sessionRestoreOk = Boolean(
    restoredTabs.length === 2 &&
      restoredTabs[0]?.isSleeping &&
      !mainInst.tabManager.getTabWebContents(restoredTabs[0].id) &&
      restoredActive?.state.url === 'https://example.com/session-active' &&
      restoredActive.view &&
      !restoredActive.state.isSleeping &&
      restoredActive.state.isMuted &&
      Math.abs(restoredActive.state.zoomFactor - 1.2) < 0.01
  );
  ctx.stateStore.updateSettings({ restoreSessionOnStartup: false });
  const sessionDisableOk = ctx.stateStore.getSessionSnapshot().tabs.length === 0;
  ctx.stateStore.updateSettings({ restoreSessionOnStartup: true });
  for (const tab of [...restoredTabs]) {
    await mainInst.tabManager.closeTab(tab.id);
  }

  // 8. Async DPAPI Vault, Bookmarks, History, Cookies & Backup JSON
  let vaultOk = true;
  if (await safeStorage.isAsyncEncryptionAvailable()) {
    let saved = false;
    let decrypted: { username: string; password: string } | null = null;
    let revealedPassword: string | null = null;
    let deleted = false;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      saved = await ctx.passwordVault.saveCredential('https://example.com/login', 'tester', 's3cr3t!');
      const dec = ctx.passwordVault
        .listMetadata()
        .find((m) => m.origin === 'https://example.com' && m.username === 'tester');
      if (!dec) {
        await new Promise((r) => setTimeout(r, 50));
        continue;
      }
      decrypted = await ctx.passwordVault.decryptCredential(dec.id, 'https://example.com/home');
      if (decrypted?.password === 's3cr3t!') {
        revealedPassword = await ctx.passwordVault.revealCredential(dec.id);
        deleted = ctx.passwordVault.deleteCredential(dec.id);
        break;
      }
      await new Promise((r) => setTimeout(r, 50));
    }
    vaultOk = Boolean(
      saved &&
        decrypted?.username === 'tester' &&
        decrypted.password === 's3cr3t!' &&
        revealedPassword === 's3cr3t!' &&
        deleted
    );
  }

  ctx.stateStore.toggleBookmark({ url: 'https://example.com', title: 'Example', favicon: '' });
  const htmlExport = ctx.stateStore.exportBookmarksToNetscapeHtml();
  const backupJson = ctx.stateStore.exportBackupJson();
  const storageOk =
    ctx.stateStore.isBookmarked('https://example.com') &&
    htmlExport.includes('https://example.com') &&
    ctx.stateStore.importBackupJson(backupJson);

  const folderId = ctx.stateStore.createBookmarkFolder('Smoke Folder');
  const bookmarkAdded = ctx.stateStore.addBookmark({
    title: 'Folder item',
    url: 'https://example.com/folder-item',
    folderId
  });
  const folderBookmark = ctx.stateStore
    .getBookmarks()
    .find((bookmark) => bookmark.url === 'https://example.com/folder-item');
  const bookmarkUpdated = folderBookmark
    ? ctx.stateStore.updateBookmark(folderBookmark.id, {
        title: 'Renamed item',
        url: 'https://example.com/folder-item',
        folderId
      })
    : false;
  const updatedBookmark = ctx.stateStore
    .getBookmarks()
    .find((bookmark) => bookmark.url === 'https://example.com/folder-item');
  const folderExport = ctx.stateStore.exportBookmarksToNetscapeHtml();
  const bookmarksManaged = Boolean(
    folderId &&
      bookmarkAdded &&
      bookmarkUpdated &&
      updatedBookmark?.folderId === folderId &&
      updatedBookmark.title === 'Renamed item' &&
      folderExport.includes('Smoke Folder')
  );
  if (updatedBookmark) ctx.stateStore.removeBookmark(updatedBookmark.id);
  if (folderId) ctx.stateStore.removeBookmarkFolder(folderId);

  ctx.stateStore.clearHistory();
  ctx.stateStore.recordHistory({ url: 'https://example.com/visit', title: 'Visit', favicon: '' });
  const firstVisit = ctx.stateStore.getHistory()[0];
  ctx.stateStore.updateHistoryMetadata({ url: 'https://example.com/visit', title: 'Renamed visit' });
  const metadataUpdated = ctx.stateStore.getHistory()[0];
  const historyMetadataOk = Boolean(
    firstVisit &&
      metadataUpdated &&
      ctx.stateStore.getHistory().length === 1 &&
      metadataUpdated.title === 'Renamed visit' &&
      metadataUpdated.visitedAt === firstVisit.visitedAt
  );
  ctx.stateStore.clearHistory('hour');
  const historyRangeOk = historyMetadataOk && ctx.stateStore.getHistory().length === 0;

  await mainInst.browserSession.cookies.set({
    url: 'https://example.com/',
    name: 'aphrodite-smoke',
    value: 'temporary'
  });
  await mainInst.browserSession.cookies.set({
    url: 'https://sub.example.com/',
    domain: '.example.com',
    name: 'aphrodite-sub',
    value: 'temporary-sub'
  });
  const cookieSitesBefore = await ctx.siteDataManager.listCookieSites();
  const cookiesListed = cookieSitesBefore.some(
    (site) => site.domain === 'example.com' && site.cookieCount >= 2
  );
  await ctx.siteDataManager.clearSiteData('example.com');
  const cookieSitesAfter = await ctx.siteDataManager.listCookieSites();
  const siteDataOk = cookiesListed && !cookieSitesAfter.some((site) => site.domain === 'example.com');

  // 9. Multi-window (Normal + Incognito) & HID isolation
  const normalInst2 = await ctx.createBrowserInstance(false);
  const incognitoInst = await ctx.createBrowserInstance(true);
  const multiWindowOk = Boolean(
    !normalInst2.isIncognito &&
      incognitoInst.isIncognito &&
      (await normalInst2.windowManager.win.webContents.executeJavaScript('Boolean(window.aphrodite)')) &&
      (await incognitoInst.windowManager.win.webContents.executeJavaScript('Boolean(window.aphrodite)'))
  );

  const emitHidRequest = (inst: BrowserInstance, tabId: string, deviceId: string) => {
    const wc = inst.tabManager.getTabWebContents(tabId);
    if (!wc) throw new Error('Missing WebContents for synthetic HID request');
    let completed = false;
    let selectedId: string | null = null;
    const device = {
      deviceId,
      name: `Smoke ${deviceId}`,
      vendorId: 0x1234,
      productId: 0x5678,
      serialNumber: 'smoke-serial'
    } as unknown as Electron.HIDDevice;
    const details = {
      frame: wc.mainFrame,
      deviceList: [device]
    } as Electron.SelectHidDeviceDetails;
    inst.browserSession.emit(
      'select-hid-device',
      { preventDefault: () => undefined } as Electron.Event,
      details,
      (chosenId?: string | null) => {
        completed = true;
        selectedId = chosenId ?? null;
      }
    );
    return {
      get completed() {
        return completed;
      },
      get selectedId() {
        return selectedId;
      }
    };
  };

  const deviceTabId = await mainInst.tabManager.createTab('about:blank', true);
  const incognitoDeviceTabId = await incognitoInst.tabManager.createTab(
    'https://example.com/incognito-device',
    true
  );
  for (let i = 0; i < 400; i += 1) {
    const wc = incognitoInst.tabManager.getTabWebContents(incognitoDeviceTabId);
    if (wc?.getURL().startsWith('https://example.com/')) break;
    await new Promise((r) => setTimeout(r, 25));
  }
  const firstRequest = emitHidRequest(mainInst, deviceTabId, 'smoke-hid-a');
  const firstPending = ctx.webDeviceBridge.getPendingSelection(mainInst.id);
  const firstRequestId = firstPending?.requestId;
  const wrongOwnerRejected = Boolean(
    firstRequestId && !ctx.webDeviceBridge.resolvePending(normalInst2.id, firstRequestId, 'smoke-hid-a')
  );
  const staleRequestRejected = Boolean(
    firstRequestId && !ctx.webDeviceBridge.resolvePending(mainInst.id, 'stale-request', 'smoke-hid-a')
  );
  const firstResolved = Boolean(
    firstRequestId && ctx.webDeviceBridge.resolvePending(mainInst.id, firstRequestId, 'smoke-hid-a')
  );
  const firstDeviceOk = Boolean(
    firstPending &&
      ctx.webDeviceBridge.getPendingSelection(normalInst2.id) === null &&
      wrongOwnerRejected &&
      staleRequestRejected &&
      firstResolved &&
      firstRequest.completed &&
      firstRequest.selectedId === 'smoke-hid-a'
  );

  const secondRequest = emitHidRequest(mainInst, deviceTabId, 'smoke-hid-b');
  const secondRequestId = ctx.webDeviceBridge.getPendingSelection(mainInst.id)?.requestId;
  const normalWindowClosed = new Promise<void>((resolve) => {
    normalInst2.windowManager.win.once('closed', () => resolve());
  });
  normalInst2.windowManager.win.close();
  await normalWindowClosed;
  const unrelatedClosePreservedRequest = Boolean(
    secondRequestId && ctx.webDeviceBridge.getPendingSelection(mainInst.id)?.requestId === secondRequestId
  );
  const secondResolved = Boolean(
    secondRequestId && ctx.webDeviceBridge.resolvePending(mainInst.id, secondRequestId, null)
  );
  const secondDeviceOk = unrelatedClosePreservedRequest && secondResolved && secondRequest.completed;

  const incognitoRequest = emitHidRequest(incognitoInst, incognitoDeviceTabId, 'smoke-hid-private');
  const incognitoPending = ctx.webDeviceBridge.getPendingSelection(incognitoInst.id);
  const incognitoRequestId = incognitoPending?.requestId;
  const incognitoResolved = Boolean(
    incognitoRequestId &&
      ctx.webDeviceBridge.resolvePending(incognitoInst.id, incognitoRequestId, 'smoke-hid-private')
  );
  const incognitoGrantPresent = ctx.webDeviceBridge.hasOriginGrant(
    incognitoPending?.origin ?? '',
    incognitoInst.browserSession
  );
  const incognitoWindowClosed = new Promise<void>((resolve) => {
    incognitoInst.windowManager.win.once('closed', () => resolve());
  });
  incognitoInst.windowManager.win.close();
  await incognitoWindowClosed;
  const incognitoGrantRemoved = !ctx.webDeviceBridge.hasOriginGrant(
    incognitoPending?.origin ?? '',
    incognitoInst.browserSession
  );
  const incognitoCleanupOk = Boolean(
    incognitoPending?.origin === 'https://example.com' &&
      incognitoResolved &&
      incognitoRequest.completed &&
      incognitoRequest.selectedId === 'smoke-hid-private' &&
      incognitoGrantPresent &&
      incognitoGrantRemoved
  );
  const deviceIsolationOk = firstDeviceOk && secondDeviceOk && incognitoCleanupOk;
  await mainInst.tabManager.closeTab(deviceTabId);

  // 10. Shortcut helper checks & window drag regions
  const plusShortcutOk =
    shortcutFromKeyboardEvent({ key: '+', ctrlKey: true }) === 'Ctrl+Plus' &&
    normalizeShortcut('Ctrl+Plus') === 'Ctrl+Plus';
  const dedupedBindings = sanitizeShortcutBindings({ newTab: 'Ctrl+L', addressBar: 'Ctrl+L' });
  const shortcutDedupOk = dedupedBindings.newTab !== dedupedBindings.addressBar;

  const dragRegionsOk = Boolean(
    await shellWc.executeJavaScript(`(() => {
      const topBar = document.querySelector('.top-bar');
      const button = topBar?.querySelector('button');
      return Boolean(
        topBar &&
        button &&
        getComputedStyle(topBar).getPropertyValue('-webkit-app-region') === 'drag' &&
        getComputedStyle(button).getPropertyValue('-webkit-app-region') === 'no-drag'
      );
    })()`)
  );

  const cursorDragStepOk = (() => {
    const moveStep = computeCursorDragStep(
      {
        startCursor: { x: 400, y: 20 },
        startBounds: { x: 100, y: 50, width: 1280, height: 820 },
        wasMaximized: false,
        lastX: 100,
        lastY: 50,
        moved: false
      },
      { x: 425, y: 37 },
      null,
      0
    );
    const unmaxOk =
      moveStep.action === 'move' &&
      moveStep.bounds.x === 125 &&
      moveStep.bounds.y === 67;

    const maxState = {
      startCursor: { x: 640, y: 12 },
      startBounds: { x: 0, y: 0, width: 1920, height: 1040 },
      wasMaximized: true,
      lastX: 0,
      lastY: 0,
      moved: false
    };
    const subThreshold = computeCursorDragStep(
      maxState,
      { x: 643, y: 16 },
      { x: 100, y: 100, width: 1280, height: 820 },
      0
    );
    const tearOff = computeCursorDragStep(
      maxState,
      { x: 646, y: 12 },
      { x: 100, y: 100, width: 1280, height: 820 },
      0
    );
    const maxTearOffOk =
      subThreshold.action === 'none' &&
      tearOff.action === 'tear-off' &&
      !tearOff.nextState.wasMaximized &&
      tearOff.nextState.moved &&
      tearOff.bounds.width === 1280 &&
      tearOff.bounds.height === 820;

    return unmaxOk && maxTearOffOk;
  })();

  // Step 3.3: Real Click Regression Test for Pinned Essential in dockView
  for (const t of [...mainInst.tabManager.getTabs()]) {
    await mainInst.tabManager.closeTab(t.id);
  }
  const defaultEssentialsEmptyOk =
    DEFAULT_ESSENTIALS.length === 0 && ctx.stateStore.getEssentials().length === 0;
  const linearEssentialUrl = `${fixtureServer.baseUrl}/linear`;
  ctx.stateStore.setEssentials([
    {
      id: 'smoke-essential-linear',
      url: linearEssentialUrl,
      title: 'Linear',
      favicon: ''
    }
  ]);
  ctx.broadcastAllInstances();
  const essentialRenderedOk = await waitForCondition(
    async () =>
      Boolean(
        await dockWc.executeJavaScript(
          'Boolean(document.querySelector(".dock-essentials [data-dock-item]"))'
        )
      ),
    1500
  );
  await dockWc.executeJavaScript(
    'document.querySelector(".dock-essentials [data-dock-item]")?.click()'
  );
  const essentialTabNavigatedOk = await waitForCondition(() => {
    const active = mainInst.tabManager.getActiveTab();
    const wc = active ? mainInst.tabManager.getTabWebContents(active.state.id) : null;
    return Boolean(
      active &&
        (active.state.url.startsWith(linearEssentialUrl) ||
          wc?.getURL().startsWith(linearEssentialUrl))
    );
  }, 2500);
  const essentialRealClickOk =
    defaultEssentialsEmptyOk && essentialRenderedOk && essentialTabNavigatedOk;
  const openedEssentialTabId = mainInst.tabManager.getActiveTabId();
  if (openedEssentialTabId && essentialTabNavigatedOk) {
    await mainInst.tabManager.closeTab(openedEssentialTabId);
  }
  ctx.stateStore.setEssentials([]);
  ctx.broadcastAllInstances();

  // Step 3.5: Auto-Updater Check + SHA-256 Verified Download Test
  ctx.updateService.setFeedUrlForTest(`${fixtureServer.baseUrl}/updater/latest.json`);
  const updateCheckStatus = await ctx.updateService.checkForUpdates();
  const updateDownloadStatus = await ctx.updateService.downloadUpdate();
  ctx.updateService.setFeedUrlForTest(`${fixtureServer.baseUrl}/updater/latest-tampered.json`);
  const tamperedCheckStatus = await ctx.updateService.checkForUpdates();
  const tamperedDownloadStatus = await ctx.updateService.downloadUpdate();
  ctx.updateService.setFeedUrlForTest(null);
  const silentInstallArgs = ctx.updateService.getSilentInstallArgs();
  const silentNsisArgsOk =
    silentInstallArgs.includes('--updated') &&
    silentInstallArgs.includes('--force-run') &&
    silentInstallArgs.includes('/S');
  const autoUpdaterOk = Boolean(
    updateCheckStatus.phase === 'available' &&
      updateCheckStatus.latestVersion === '99.9.9' &&
      updateDownloadStatus.phase === 'downloaded' &&
      tamperedCheckStatus.phase === 'available' &&
      tamperedCheckStatus.latestVersion === '99.9.10' &&
      tamperedDownloadStatus.phase === 'error' &&
      silentNsisArgsOk
  );

  const shellLoadedOk = Boolean(
    await shellWc.executeJavaScript(
      'Boolean(window.aphrodite && document.getElementById("app")?.children.length > 0)'
    )
  );
  const dockLoadedOk = Boolean(
    await dockWc.executeJavaScript('Boolean(window.aphrodite)')
  );
  const overlayLoadedOk = Boolean(
    await ovWc.executeJavaScript('Boolean(window.aphrodite)')
  );

  const checkMap: Record<string, boolean> = {
    shellLoadedOk,
    dockLoadedOk,
    overlayLoadedOk,
    defaultsOk,
    noSidebarToggleBtnOk,
    portalRootsOk,
    migrationV6Ok,
    unfocusedFallbackOk,
    zeroTabGuardOk,
    zeroTabSafariTopBarOk,
    zeroTabInstantTypeSearchOk,
    zeroTabOpenTabSyncFocusOk,
    zeroTabClockOk,
    clockCenteredOk,
    clockOccludedOnModalOk,
    clockFormatOk,
    overlayAttrsOk,
    fullscreenOk,
    tabAttached,
    fullWidthExpandedOk,
    dockExpandedBoundsOk,
    activeSafariPillOk,
    plainMonogramFallbackOk,
    loadingLifecycleOk,
    sidebarPositionOk,
    uiDensityOk,
    scrollHysteresisOk,
    topNotchTriggerOk,
    alwaysOnDockWhileCollapsedOk,
    caelestiaNotchOk,
    notchToSettingsZeroJumpOk,
    blurAutoDismissOk,
    caelestiaScrollAndBlurOk,
    dockCapsuleOption3Ok,
    dockNoBackdropFilterRectOk,
    dockNewTabPositionOk,
    dockHoverPreviewOk,
    dockHoverResetOnFullOverlayOk,
    dockRightClickCloseOk,
    sidebarCycleOk,
    overlayPersistenceOk,
    independentTopControlsOk,
    dockAutoHideAndMediaOk,
    dockPlusUnifiedPillOk,
    youtubeGridAdCleanOk,
    duplicateOk,
    reopenOk,
    shiftDuplicateOk,
    numericShortcutsOk,
    perSiteZoomOk,
    defaultZoomOk,
    mediaPermissionSplitOk,
    settingsModalOk,
    dropdownPortalAlignedOk,
    shortcutGroupsOk,
    commandBarOk,
    adblockOk,
    searchUrlsOk,
    sleepOk,
    wakeOk,
    sessionRestoreOk,
    sessionDisableOk,
    vaultOk,
    storageOk,
    bookmarksManaged,
    historyRangeOk,
    siteDataOk,
    multiWindowOk,
    deviceIsolationOk,
    plusShortcutOk,
    shortcutDedupOk,
    dragRegionsOk,
    cursorDragStepOk,
    glassSelectRealClickOk,
    glassColorPickerRealPointerOk,
    essentialRealClickOk,
    languageSwitchingOk,
    silentNsisArgsOk,
    autoUpdaterOk
  };

  const screenshotDir = process.env.APHRODITE_SMOKE_SCREENSHOT_DIR?.trim();
  if (screenshotDir) {
    await captureSmokeScreenshots(ctx, mainInst, screenshotDir, fixtureServer.baseUrl);
  }
  await fixtureServer.close();

  const failedChecks = Object.entries(checkMap).filter(([, ok]) => !ok);
  if (failedChecks.length > 0) {
    console.error('[Smoke] Failed checks:', failedChecks.map(([k]) => k));
    console.error('[Smoke] Diagnostics:', JSON.stringify({
      initialSettings: {
        material: initialSettings.theme.material,
        sidebarMode: initialSettings.sidebarMode,
        dockNewTabPosition: initialSettings.theme.dockNewTabPosition,
        glassOpacity: initialSettings.theme.glassOpacity
      },
      noSidebarToggleBtnOk,
      portalRoots: { shellPortalOk, dockPortalOk, overlayPortalOk },
      migrationV6: { migrationV6Ok, migrationDiag },
      unfocusedFallback: windowFocusedDiag,
      zeroTabGuard: zeroTabDomDiag,
      zeroTabSafariDiag,
      zeroTabInstantTypeSearch: {
        zeroTabStandbyReadyOk,
        zeroTabStandbyDiag,
        zeroTabInstantTriggeredOk,
        zeroTabInstantTriggeredDiag,
        zeroTabStandbyResetOk,
        zeroTabStandbyResetDiag,
        zeroTabOpenTabSyncFocusOk,
        zeroTabOpenTabSyncFocusDiag
      },
      activeSafariDiag,
      clock: {
        clockCenterDiag,
        clockOccludedWhenOpen,
        clockVisibleWhenClosed,
        clockAfterCloseDiag,
        mainOverlayModeAfterClose: mainInst.overlayMode
      },
      dock: {
        dockExpandedBoundsDiag,
        alwaysOnDockDiag,
        dockCapsuleDiag,
        dockNoBackdropFilterRectDiag,
        dockNewTabPosDiag,
        dockHoverPreviewDiag,
        dockHoverResetDiag,
        dockRightClickCloseDiag,
        plainMonogramDiag,
        sidebarCycleOk
      },
      caelestiaScrollAndBlur: {
        scrollHysteresisDiag,
        topNotchTriggerDiag,
        caelestiaNotchDiag,
        notchToSettingsDiag,
        blurDismissDiag
      },
      v012Regressions: {
        independentTopControlsDiag,
        dockAutoHideAndMediaDiag,
        dockPlusUnifiedPillDiag,
        youtubeGridAdCleanDiag
      },
      overlayPersistence: {
        zOrderAfterSwitch1,
        zOrderAfterSwitch2,
        dockCapsuleOption3Ok,
    dockNoBackdropFilterRectOk,
        dockNewTabPositionOk,
        dockHoverPreviewOk,
        sidebarCycleOk
      },
      settingsModal: {
        openedViaHelperOk,
        settingsModalVisibleOk,
        zeroNativeSelectsOk,
        zeroNativeColorInputsOk,
        overlayCookieIpcOk,
        overlayShortcutCaptureIpcOk,
        shellRevealRejected,
        privacyUiOk,
        libraryUiOk,
        passwordUiOk,
        searchTooltipsOk,
        searchDiag,
        dropdownPortalAlignedOk,
        sidebarLeftBeforeDropdown,
        dropdownAlignDiag,
        dropdownOptionClicked,
        dropdownSelectedAndClosed,
        shortcutGroupsOk,
        shortcutGroupsDiag,
        shortcutSettingsOk,
        shortcutDiag,
        accentSyncOk,
        glassSelectHitDiag,
        glassSelectUpdatedOk,
        colorPickerDiag,
        colorPickerChangedOk,
        languageSwitchingOk: { enLanguageOk, koLanguageOk },
        essentialRealClick: {
          defaultEssentialsEmptyOk,
          essentialRenderedOk,
          essentialTabNavigatedOk
        },
        autoUpdater: {
          updateCheckStatus,
          updateDownloadStatus,
          tamperedCheckStatus,
          tamperedDownloadStatus,
          silentInstallArgs,
          silentNsisArgsOk
        }
      },
      commandBar: {
        emptyCreateOpensCommandOk,
        suggestionsVisibleOk,
        defaultCmdAttrs,
        flippedCmdAttrsOk,
        googleAiShortcutOk,
        expectedAiUrl,
        openedGoogleAiUrl
      },
      mediaPermStates,
      sidebarBounds: {
        rightSidebarOk,
        leftSidebarRestoredOk
      }
    }, null, 2));
    console.error('APHRODITE_SMOKE_FAILED', failedChecks.map(([k]) => k));
    app.exit(1);
    return;
  }

  console.log('APHRODITE_SMOKE_OK');
  setTimeout(() => app.quit(), 100);
}
