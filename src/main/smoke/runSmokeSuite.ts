import { app, safeStorage } from 'electron';
import type { AppCoordinatorContext, BrowserInstance } from '../types';
import {
  normalizeShortcut,
  sanitizeShortcutBindings,
  shortcutFromKeyboardEvent
} from '@shared/utils/shortcuts';
import { buildGoogleAiModeUrl, resolveInputToUrl } from '@shared/utils/url';

export async function runSmokeSuite(
  ctx: AppCoordinatorContext,
  mainInst: BrowserInstance
): Promise<void> {
  // 0. Check First-Run Welcome Card when onboardingCompleted is false, then complete onboarding
  ctx.stateStore.updateSettings({
    onboardingCompleted: false,
    theme: {
      ...ctx.stateStore.getSettings().theme,
      chameleonEnabled: true,
      background: {
        ...ctx.stateStore.getSettings().theme.background,
        type: 'aurora',
        opacity: 0.65
      }
    }
  });
  ctx.broadcastAllInstances();

  let welcomeOk = false;
  for (let i = 0; i < 40; i += 1) {
    welcomeOk = Boolean(
      await mainInst.windowManager.win.webContents.executeJavaScript(
        'Boolean(document.querySelector(".welcome-card") && document.querySelector(".welcome-start"))'
      )
    );
    if (welcomeOk) break;
    await new Promise((r) => setTimeout(r, 25));
  }

  await mainInst.windowManager.win.webContents.executeJavaScript(
    'document.querySelector(".welcome-start")?.click()'
  );
  for (let i = 0; i < 30; i += 1) {
    if (ctx.stateStore.getSettings().onboardingCompleted) break;
    await new Promise((r) => setTimeout(r, 25));
  }

  // 1. Exercise Win32 backdrop & Overlay theme attribute sync
  mainInst.windowManager.applyBackdrop('mica', true, true);
  mainInst.windowManager.applyBackdrop('pure', false, true);
  mainInst.windowManager.applyBackdrop('acrylic', false, true);
  ctx.broadcastAllInstances();
  await new Promise((r) => setTimeout(r, 120));

  const overlayAttrsOk = Boolean(
    await mainInst.viewCoordinator.overlayView.webContents.executeJavaScript(
      '(() => { const el = document.querySelector(".overlay-theme-root"); return Boolean(el && el.getAttribute("data-solid") === "false" && el.getAttribute("data-pure") === "false"); })()'
    )
  );

  // Fullscreen toggle check (enter + exit)
  mainInst.windowManager.toggleFullscreen();
  const enteredFs = mainInst.windowManager.isFullscreen();
  mainInst.windowManager.toggleFullscreen();
  const exitedFs = !mainInst.windowManager.isFullscreen();
  const fullscreenOk = enteredFs && exitedFs;

  const createdTabId = await mainInst.tabManager.createTab('https://example.com/loading-probe', true);
  const activeTab = mainInst.tabManager.getActiveTab();
  const tabAttached = Boolean(
    createdTabId &&
      mainInst.tabManager.getActiveTabId() === createdTabId &&
      activeTab?.view &&
      mainInst.windowManager.win.contentView.children.length >= 2 &&
      activeTab.view.getBounds().width > 200 &&
      activeTab.view.getBounds().height > 200
  );

  for (let i = 0; i < 400 && activeTab?.state.isLoading; i += 1) {
    await new Promise((r) => setTimeout(r, 25));
  }
  await new Promise((r) => setTimeout(r, 450));
  const loadingMorphPromise = mainInst.windowManager.win.webContents.executeJavaScript(
    `new Promise((resolve) => {
      const deadline = performance.now() + 5000;
      const observe = () => {
        const ring = document.querySelector('.loading-ring.visible');
        if (ring?.getAttribute('aria-valuenow') === '100' && document.querySelector('.reload-morph') && !document.querySelector('.loading-percent')) {
          resolve(true);
        } else if (performance.now() >= deadline) {
          resolve(false);
        } else {
          setTimeout(observe, 10);
        }
      };
      observe();
      document.querySelector('.reload-button')?.click();
    })`
  ) as Promise<boolean>;
  for (let i = 0; i < 200; i += 1) {
    if (!activeTab?.state.isLoading && activeTab?.state.loadingProgress === 1) break;
    await new Promise((r) => setTimeout(r, 25));
  }
  const loadingLifecycleOk = Boolean(
    activeTab && !activeTab.state.isLoading && activeTab.state.loadingProgress === 1
  );
  const loadingMorphOk = await loadingMorphPromise;
  let loadingResetOk = false;
  for (let i = 0; i < 80; i += 1) {
    loadingResetOk = Boolean(
      await mainInst.windowManager.win.webContents.executeJavaScript(
        'Boolean(!document.querySelector(".loading-ring.visible") && document.querySelector(".reload-icon.visible"))'
      )
    );
    if (loadingResetOk && activeTab && !activeTab.state.isLoading) break;
    await new Promise((r) => setTimeout(r, 25));
  }
  loadingResetOk = loadingResetOk && Boolean(activeTab && !activeTab.state.isLoading);

  const previousSidebarWidth = ctx.stateStore.getSettings().theme.sidebarWidth;
  const previewSidebarWidth = Math.min(340, Math.max(188, previousSidebarWidth + 32));
  const boundsBeforePreview = activeTab?.view?.getBounds();
  await mainInst.windowManager.win.webContents.executeJavaScript(
    `window.aphrodite.previewSidebarWidth(${previewSidebarWidth})`
  );
  const boundsDuringPreview = activeTab?.view?.getBounds();
  const expectedPreviewX = previewSidebarWidth + ctx.stateStore.getSettings().theme.padding;
  const sidebarPreviewOk = Boolean(
    boundsBeforePreview &&
      boundsDuringPreview &&
      boundsDuringPreview.x === expectedPreviewX &&
      boundsDuringPreview.width === boundsBeforePreview.width + boundsBeforePreview.x - expectedPreviewX &&
      ctx.stateStore.getSettings().theme.sidebarWidth === previousSidebarWidth
  );
  await mainInst.windowManager.win.webContents.executeJavaScript(
    `window.aphrodite.previewSidebarWidth(${previousSidebarWidth})`
  );
  if (!loadingLifecycleOk || !loadingMorphOk || !loadingResetOk || !sidebarPreviewOk) {
    const loadingDom = await mainInst.windowManager.win.webContents.executeJavaScript(`(() => ({
      ring: document.querySelector('.loading-ring')?.outerHTML,
      reload: document.querySelector('.reload-icon')?.outerHTML
    }))()`);
    console.error('[Smoke] Navigation and sidebar details:', {
      loadingLifecycleOk,
      loadingMorphOk,
      loadingResetOk,
      sidebarPreviewOk,
      loadingDom,
      loadingState: activeTab?.state,
      boundsBeforePreview,
      boundsDuringPreview,
      expectedPreviewX,
      previousSidebarWidth
    });
  }

  // 1b. Zen-style tab utilities: duplicate, reopen closed, Shift shortcuts,
  // and per-origin zoom persistence.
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
  for (let i = 0; i < 30; i += 1) {
    if (mainInst.tabManager.getTabs().length === countBeforeReopen + 1) break;
    await new Promise((r) => setTimeout(r, 25));
  }
  const reopenOk =
    mainInst.tabManager.getTabs().length === countBeforeReopen + 1 &&
    mainInst.tabManager.getActiveTab()?.state.url === utilityUrl;

  const countBeforeShiftDuplicate = mainInst.tabManager.getTabs().length;
  mainInst.tabManager.handleAcceleratorInput(fakeEvent, accelerator('d', true));
  for (let i = 0; i < 30; i += 1) {
    if (mainInst.tabManager.getTabs().length === countBeforeShiftDuplicate + 1) break;
    await new Promise((r) => setTimeout(r, 25));
  }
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
  for (let i = 0; i < 40 && restoredWc && !restoredWc.getURL().startsWith('https://example.com/'); i += 1) {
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

  // 2. Settings live sync + separate categories + GlassColorPicker check (zero native color inputs)
  const passwordUiAvailable = await safeStorage.isAsyncEncryptionAvailable();
  const passwordUiSaved = passwordUiAvailable
    ? await ctx.passwordVault.saveCredential('https://example.com/login', 'smoke-user', 'smoke-password')
    : true;
  const settingsTabId = await mainInst.tabManager.openSettingsTab();
  const settingsTab = mainInst.tabManager.getActiveTab();
  let settingsLiveSyncOk = false;
  if (settingsTabId && settingsTab?.view) {
    await settingsTab.view.webContents.executeJavaScript(
      'window.aphrodite.updateSettings({ showNewTabShortcuts: false })'
    );
    await new Promise((r) => setTimeout(r, 120));
    settingsLiveSyncOk = Boolean(
      await settingsTab.view.webContents.executeJavaScript(`(() => {
        const navLabels = Array.from(document.querySelectorAll('.nav-item')).map(el => el.textContent?.trim());
        const hasSeparatedCategories = navLabels.includes('검색') && navLabels.includes('비밀번호') && navLabels.includes('성능 · 시스템');
        const noNativeColor = document.querySelectorAll('input[type="color"]').length === 0;
        const syncOk =
          document.querySelector('.settings-root')?.getAttribute('data-pure') !== null &&
          document.querySelector('[aria-label="새 탭 바로가기 전환"]')?.classList.contains('on') === false;
        return hasSeparatedCategories && noNativeColor && syncOk;
      })()`)
    );
    await settingsTab.view.webContents.executeJavaScript(
      'window.aphrodite.updateSettings({ showNewTabShortcuts: true })'
    );
    await new Promise((r) => setTimeout(r, 80));
  }

  let settingsExtendedUiOk = false;
  if (settingsTabId && settingsTab?.view) {
    const settingsWc = settingsTab.view.webContents;
    await settingsWc.executeJavaScript(`(() => {
      const items = Array.from(document.querySelectorAll('.nav-item'));
      items.find((el) => el.textContent?.includes('개인정보'))?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    })()`);
    await new Promise((r) => setTimeout(r, 100));
    const privacyUiOk = Boolean(await settingsWc.executeJavaScript(
      'Boolean(document.querySelector(".privacy-settings") && document.querySelectorAll(".permission-row").length === 6)'
    ));
    await settingsWc.executeJavaScript(`(() => {
      const items = Array.from(document.querySelectorAll('.nav-item'));
      items.find((el) => el.textContent?.includes('북마크'))?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    })()`);
    await new Promise((r) => setTimeout(r, 100));
    const libraryUiOk = Boolean(await settingsWc.executeJavaScript(
      'Boolean(document.querySelector(".library-settings") && document.querySelector(".sp-tabs"))'
    ));

    await settingsWc.executeJavaScript(`(() => {
      const items = Array.from(document.querySelectorAll('.nav-item'));
      items.find((el) => el.textContent?.includes('비밀번호'))?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    })()`);
    await new Promise((r) => setTimeout(r, 100));
    const passwordListUiOk = !passwordUiAvailable || Boolean(await settingsWc.executeJavaScript(`(() => {
      const row = document.querySelector('.password-settings .site-row');
      return Boolean(row && row.textContent?.includes('example.com') && row.textContent?.includes('계정 1개'));
    })()`));
    let passwordDetailUiOk = !passwordUiAvailable;
    let passwordRevealUiOk = !passwordUiAvailable;
    if (passwordUiAvailable) {
      await settingsWc.executeJavaScript(
        'document.querySelector(".password-settings .site-row")?.dispatchEvent(new MouseEvent("click", { bubbles: true }))'
      );
      for (let i = 0; i < 20; i += 1) {
        passwordDetailUiOk = Boolean(await settingsWc.executeJavaScript(`(() => {
          const detail = document.querySelector('.password-settings .site-detail');
          return Boolean(detail && detail.textContent?.includes('smoke-user') && detail.textContent?.includes('아이디') && detail.textContent?.includes('비밀번호'));
        })()`));
        if (passwordDetailUiOk) break;
        await new Promise((r) => setTimeout(r, 25));
      }
      await settingsWc.executeJavaScript(
        'document.querySelector(".password-settings .reveal-button")?.click()'
      );
      for (let i = 0; i < 30; i += 1) {
        passwordRevealUiOk = Boolean(await settingsWc.executeJavaScript(
          'document.querySelector(".password-settings .saved-password")?.textContent?.trim() === "smoke-password"'
        ));
        if (passwordRevealUiOk) break;
        await new Promise((r) => setTimeout(r, 25));
      }
      await settingsWc.executeJavaScript(
        'document.querySelector(".password-settings .delete-button")?.click()'
      );
      for (let i = 0; i < 30; i += 1) {
        if (!ctx.passwordVault.listMetadata().some((item) => item.username === 'smoke-user')) break;
        await new Promise((r) => setTimeout(r, 25));
      }
    }
    const passwordUiOk = Boolean(
      passwordUiSaved &&
        passwordListUiOk &&
        passwordDetailUiOk &&
        passwordRevealUiOk &&
        !ctx.passwordVault.listMetadata().some((item) => item.username === 'smoke-user')
    );
    await settingsWc.executeJavaScript(`(() => {
      const items = Array.from(document.querySelectorAll('.nav-item'));
      items.find((el) => el.textContent?.trim() === '검색')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    })()`);
    await new Promise((r) => setTimeout(r, 100));
    await settingsWc.executeJavaScript(`(() => {
      const buttons = Array.from(document.querySelectorAll('.search-engine-options .seg-btn'));
      buttons.find((el) => el.textContent?.includes('직접 입력'))?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    })()`);
    await new Promise((r) => setTimeout(r, 100));
    const customInputVisible = Boolean(await settingsWc.executeJavaScript(
      'Boolean(document.querySelector(".custom-search-input"))'
    ));
    await settingsWc.executeJavaScript(`(() => {
      const input = document.querySelector('.custom-search-input');
      if (input) {
        input.value = 'https://www.bing.com/search?q=%s';
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }
    })()`);
    await new Promise((r) => setTimeout(r, 100));
    const customSearchSettingsOk = Boolean(
      customInputVisible &&
        ctx.stateStore.getSettings().searchEngine === 'custom' &&
        ctx.stateStore.getSettings().customSearchEngineUrl === 'https://www.bing.com/search?q=%s'
    );
    await settingsWc.executeJavaScript(`(() => {
      const buttons = Array.from(document.querySelectorAll('.search-engine-options .seg-btn'));
      buttons.find((el) => el.textContent?.trim() === 'Google')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    })()`);

    const tooltipProbe = await settingsWc.executeJavaScript(`(() => {
      try {
        const element = document.querySelector('[aria-label="검색 툴팁 전환"]');
        if (!element) return 'missing';
        element.click();
        return 'clicked';
      } catch (error) {
        return String(error?.stack || error);
      }
    })()`);
    await new Promise((r) => setTimeout(r, 100));
    const tooltipsDisabled = !ctx.stateStore.getSettings().searchTooltipsEnabled;
    const tooltipRestoreProbe = await settingsWc.executeJavaScript(`(() => {
      try {
        const element = document.querySelector('[aria-label="검색 툴팁 전환"]');
        if (!element) return 'missing';
        element.click();
        return 'clicked';
      } catch (error) {
        return String(error?.stack || error);
      }
    })()`);
    await new Promise((r) => setTimeout(r, 100));
    const searchTooltipsOk =
      tooltipProbe === 'clicked' &&
      tooltipRestoreProbe === 'clicked' &&
      tooltipsDisabled &&
      ctx.stateStore.getSettings().searchTooltipsEnabled;

    await settingsWc.executeJavaScript(`(() => {
      const items = Array.from(document.querySelectorAll('.nav-item'));
      items.find((el) => el.textContent?.trim() === '단축키')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    })()`);
    await new Promise((r) => setTimeout(r, 120));
    await settingsWc.executeJavaScript(
      'document.querySelector(".shortcut-key")?.dispatchEvent(new MouseEvent("click", { bubbles: true }))'
    );
    await new Promise((r) => setTimeout(r, 50));
    await settingsWc.executeJavaScript(`(() => {
      const key = document.querySelector('.shortcut-key');
      key?.dispatchEvent(new KeyboardEvent('keydown', {
        key: 't', ctrlKey: true, altKey: true, bubbles: true, cancelable: true
      }));
    })()`);
    await new Promise((r) => setTimeout(r, 150));
    const shortcutEditOk =
      ctx.stateStore.getSettings().shortcutBindings.newTab === 'Ctrl+Alt+T';
    mainInst.tabManager.handleAcceleratorInput(fakeEvent, {
      type: 'keyDown',
      key: 't',
      control: true,
      alt: true,
      shift: false
    } as unknown as Parameters<typeof mainInst.tabManager.handleAcceleratorInput>[1]);
    await new Promise((r) => setTimeout(r, 60));
    const customShortcutActionOk = mainInst.overlayMode === 'command-new';
    ctx.setOverlayMode(mainInst, 'none');
    await settingsWc.executeJavaScript(`(() => {
      const buttons = Array.from(document.querySelectorAll('.shortcut-settings .sp-btn'));
      buttons.find((el) => el.textContent?.includes('기본값 복원'))?.click();
    })()`);
    await new Promise((r) => setTimeout(r, 100));
    const shortcutSettingsOk = Boolean(
      shortcutEditOk &&
        customShortcutActionOk &&
        ctx.stateStore.getSettings().shortcutBindings.newTab === 'Ctrl+T'
    );
    settingsExtendedUiOk = privacyUiOk && libraryUiOk && passwordUiOk && customSearchSettingsOk && searchTooltipsOk && shortcutSettingsOk;
  }

  // 3. Adblock scriptlet check (including mutedByShield + topPageUrl whitelist exemption)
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

  // 4. Phase 4 Tab Sleep & Wake check (preserving mute & zoom state)
  const bgTabId = await mainInst.tabManager.createTab('about:blank', false);
  for (let i = 0; i < 40; i += 1) {
    if (!mainInst.tabManager.getTabState(bgTabId)?.isLoading) break;
    await new Promise((r) => setTimeout(r, 25));
  }
  mainInst.tabManager.switchTab(bgTabId);
  mainInst.tabManager.toggleMuteTab(bgTabId);
  mainInst.tabManager.adjustActiveZoom('in');
  mainInst.tabManager.switchTab(settingsTabId);
  const slept = mainInst.tabManager.sleepTab(bgTabId);
  const sleptState = mainInst.tabManager.getTabState(bgTabId);
  const sleepOk = Boolean(
    slept && sleptState?.isSleeping === true && sleptState.isMuted === true && sleptState.zoomFactor > 1.05
  );
  mainInst.tabManager.switchTab(bgTabId);
  for (let i = 0; i < 40; i += 1) {
    const wc = mainInst.tabManager.getTabWebContents(bgTabId);
    if (
      mainInst.tabManager.getTabState(bgTabId)?.isSleeping === false &&
      wc?.isAudioMuted() === true &&
      Math.abs((wc?.getZoomFactor() ?? 1) - 1.1) < 0.05
    ) {
      break;
    }
    await new Promise((r) => setTimeout(r, 25));
  }
  const wokeWc = mainInst.tabManager.getTabWebContents(bgTabId);
  const wakeOk = Boolean(
    mainInst.tabManager.getTabState(bgTabId)?.isSleeping === false &&
      wokeWc?.isAudioMuted() === true &&
      Math.abs((wokeWc?.getZoomFactor() ?? 1) - 1.1) < 0.05
  );

  await mainInst.tabManager.closeTab(bgTabId);
  await mainInst.tabManager.closeTab(settingsTabId);
  await mainInst.tabManager.closeTab(createdTabId);

  // 5. Real DOM shortcut & essential tile click verification
  const countBeforeClick = mainInst.tabManager.getTabs().length;
  let domInfo = { hasNewTabTile: false, hasEssentialTile: false };
  for (let i = 0; i < 40; i += 1) {
    domInfo = (await mainInst.windowManager.win.webContents.executeJavaScript(`(() => {
      const nt = document.querySelector('.newtab-tile');
      const et = document.querySelector('.essential-tile');
      return { hasNewTabTile: Boolean(nt), hasEssentialTile: Boolean(et) };
    })()`)) as { hasNewTabTile: boolean; hasEssentialTile: boolean };
    if (domInfo.hasNewTabTile && domInfo.hasEssentialTile) break;
    await new Promise((r) => setTimeout(r, 25));
  }

  await mainInst.windowManager.win.webContents.executeJavaScript(
    `document.querySelector('.newtab-tile')?.click()`
  );
  for (let i = 0; i < 30; i += 1) {
    if (mainInst.tabManager.getTabs().length >= countBeforeClick + 1) break;
    await new Promise((r) => setTimeout(r, 25));
  }
  const countAfterNewTabTile = mainInst.tabManager.getTabs().length;

  await mainInst.windowManager.win.webContents.executeJavaScript(
    `document.querySelectorAll('.essential-tile')[1]?.click()`
  );
  for (let i = 0; i < 30; i += 1) {
    if (mainInst.tabManager.getTabs().length >= countBeforeClick + 2) break;
    await new Promise((r) => setTimeout(r, 25));
  }
  const countAfterEssentialTile = mainInst.tabManager.getTabs().length;

  const shortcutClickOk =
    domInfo.hasNewTabTile &&
    domInfo.hasEssentialTile &&
    countAfterNewTabTile === countBeforeClick + 1 &&
    countAfterEssentialTile === countBeforeClick + 2;

  for (const t of mainInst.tabManager.getTabs()) {
    await mainInst.tabManager.closeTab(t.id);
  }

  // 5b. Session restore keeps inactive tabs unloaded to avoid a startup storm.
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
  for (const tab of restoredTabs) {
    await mainInst.tabManager.closeTab(tab.id);
  }

  // 6. Phase 4 Async DPAPI Vault, Bookmarks, History & Backup JSON check
  let vaultOk = true;
  if (await safeStorage.isAsyncEncryptionAvailable()) {
    let saved = false;
    let decrypted: { username: string; password: string } | null = null;
    let revealedPassword: string | null = null;
    let deleted = false;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      saved = await ctx.passwordVault.saveCredential(
        'https://example.com/login',
        'tester',
        's3cr3t!'
      );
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
  const folderBookmark = ctx.stateStore.getBookmarks().find(
    (bookmark) => bookmark.url === 'https://example.com/folder-item'
  );
  const bookmarkUpdated = folderBookmark
    ? ctx.stateStore.updateBookmark(folderBookmark.id, {
        title: 'Renamed item',
        url: 'https://example.com/folder-item',
        folderId
      })
    : false;
  const updatedBookmark = ctx.stateStore.getBookmarks().find(
    (bookmark) => bookmark.url === 'https://example.com/folder-item'
  );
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
    firstVisit && metadataUpdated &&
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

  // 7. Multi-window (Normal + Incognito) isolation check
  const normalInst2 = await ctx.createBrowserInstance(false);
  const incognitoInst = await ctx.createBrowserInstance(true);
  const multiWindowOk = Boolean(
    !normalInst2.isIncognito &&
      incognitoInst.isIncognito &&
      (await normalInst2.windowManager.win.webContents.executeJavaScript(
        'Boolean(window.aphrodite)'
      )) &&
      (await incognitoInst.windowManager.win.webContents.executeJavaScript(
        'Boolean(window.aphrodite)'
      ))
  );

  // Exercise the real Session select-hid-device listener with synthetic device
  // metadata: no physical keyboard is needed to verify request ownership.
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
    firstRequestId &&
      !ctx.webDeviceBridge.resolvePending(normalInst2.id, firstRequestId, 'smoke-hid-a')
  );
  const staleRequestRejected = Boolean(
    firstRequestId && !ctx.webDeviceBridge.resolvePending(mainInst.id, 'stale-request', 'smoke-hid-a')
  );
  const firstResolved = Boolean(
    firstRequestId &&
      ctx.webDeviceBridge.resolvePending(mainInst.id, firstRequestId, 'smoke-hid-a')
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
    secondRequestId &&
      ctx.webDeviceBridge.getPendingSelection(mainInst.id)?.requestId === secondRequestId
  );
  const secondResolved = Boolean(
    secondRequestId && ctx.webDeviceBridge.resolvePending(mainInst.id, secondRequestId, null)
  );
  const secondDeviceOk =
    unrelatedClosePreservedRequest && secondResolved && secondRequest.completed;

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
  if (!deviceIsolationOk) {
    console.error('[Smoke] Device isolation details:', {
      firstDeviceOk,
      secondDeviceOk,
      incognitoCleanupOk,
      firstPending: Boolean(firstPending),
      wrongOwnerRejected,
      staleRequestRejected,
      firstResolved,
      firstCompleted: firstRequest.completed,
      firstSelected: firstRequest.selectedId,
      unrelatedClosePreservedRequest,
      secondResolved,
      secondCompleted: secondRequest.completed,
      incognitoResolved,
      incognitoCompleted: incognitoRequest.completed,
      incognitoSelected: incognitoRequest.selectedId,
      incognitoGrantPresent,
      incognitoGrantRemoved,
      incognitoOrigin: incognitoPending?.origin
    });
  }

  await mainInst.tabManager.closeTab(deviceTabId);
  for (const tab of mainInst.tabManager.getTabs()) {
    await mainInst.tabManager.closeTab(tab.id);
  }

  let newTabSearchModesOk = false;
  for (let i = 0; i < 40; i += 1) {
    newTabSearchModesOk = Boolean(await mainInst.windowManager.win.webContents.executeJavaScript(`(() => {
      const modes = document.querySelector('.newtab-search-modes');
      const buttons = Array.from(document.querySelectorAll('.newtab-search-modes .seg-btn'));
      const aiButton = buttons.find((el) => el.textContent?.includes('Google AI'));
      aiButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      const input = document.querySelector('.newtab-search-input');
      return Boolean(modes && input?.getAttribute('placeholder') === 'Google AI 모드에 질문하기');
    })()`));
    if (newTabSearchModesOk) break;
    await new Promise((r) => setTimeout(r, 25));
  }
  await mainInst.windowManager.win.webContents.executeJavaScript(`(() => {
    const buttons = Array.from(document.querySelectorAll('.newtab-search-modes .seg-btn'));
    buttons.find((el) => el.textContent?.trim() === 'Gemini')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  })()`);
  await new Promise((r) => setTimeout(r, 100));
  newTabSearchModesOk = newTabSearchModesOk && Boolean(
    await mainInst.windowManager.win.webContents.executeJavaScript(
      'document.querySelector(".newtab-search-input")?.getAttribute("placeholder") === "Gemini에 질문하기"'
    )
  );

  const previousGeminiIntegration = ctx.stateStore.getSettings().geminiIntegrationMode;
  ctx.stateStore.updateSettings({ geminiIntegrationMode: 'api' });
  ctx.broadcastAllInstances();
  await mainInst.windowManager.win.webContents.executeJavaScript(
    'window.aphrodite.openOverlay("command-new")'
  );
  await new Promise((r) => setTimeout(r, 150));
  const commandSearchUiOk = Boolean(
    await mainInst.viewCoordinator.overlayView.webContents.executeJavaScript(`(() => {
      const modes = document.querySelector('.command-mode-row');
      const shortcuts = document.querySelector('.command-shortcuts');
      return Boolean(modes && shortcuts?.textContent?.includes('Ctrl+Enter') && shortcuts.textContent.includes('Shift+Enter'));
    })()`)
  );
  await mainInst.viewCoordinator.overlayView.webContents.executeJavaScript(`(() => {
    const input = document.querySelector('.command-input');
    if (input) {
      input.value = 'Smoke Gemini question';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Enter', shiftKey: true, bubbles: true, cancelable: true
      }));
    }
  })()`);
  let geminiShortcutOk = false;
  for (let i = 0; i < 40; i += 1) {
    geminiShortcutOk = Boolean(
      await mainInst.viewCoordinator.overlayView.webContents.executeJavaScript(
        `(() => {
          const text = document.querySelector(".gemini-answer-error")?.textContent ?? "";
          return text.includes("API 키") && !text.includes("Error invoking remote method");
        })()`
      )
    );
    if (geminiShortcutOk) break;
    await new Promise((r) => setTimeout(r, 25));
  }
  geminiShortcutOk = geminiShortcutOk && mainInst.tabManager.getTabs().length === 0;
  await mainInst.viewCoordinator.overlayView.webContents.executeJavaScript(
    'window.aphrodite.closeOverlay()'
  );
  ctx.stateStore.updateSettings({ geminiIntegrationMode: previousGeminiIntegration });

  const plusShortcutOk =
    shortcutFromKeyboardEvent({ key: '+', ctrlKey: true }) === 'Ctrl+Plus' &&
    normalizeShortcut('Ctrl+Plus') === 'Ctrl+Plus';
  const dedupedBindings = sanitizeShortcutBindings({ newTab: 'Ctrl+L', addressBar: 'Ctrl+L' });
  const shortcutDedupOk = dedupedBindings.newTab !== dedupedBindings.addressBar;

  const shellRevealRejected = Boolean(
    await mainInst.windowManager.win.webContents.executeJavaScript(
      `window.aphrodite.revealSavedCredential('fake-id').then(() => false, () => true)`
    )
  );

  const prevSidebarMode = ctx.stateStore.getSettings().sidebarMode;
  ctx.stateStore.updateSettings({ sidebarMode: 'compact' });
  ctx.setOverlayMode(mainInst, 'hover-sidebar');
  await new Promise((r) => setTimeout(r, 80));
  ctx.cycleSidebarMode(mainInst);
  let hoverOverlayClearedOk = false;
  for (let i = 0; i < 20; i += 1) {
    hoverOverlayClearedOk = Boolean(
      await mainInst.viewCoordinator.overlayView.webContents.executeJavaScript(
        '!document.querySelector(".hover-drawer")'
      )
    );
    if (hoverOverlayClearedOk) break;
    await new Promise((r) => setTimeout(r, 25));
  }
  ctx.stateStore.updateSettings({ sidebarMode: prevSidebarMode });

  if (!newTabSearchModesOk || !commandSearchUiOk || !geminiShortcutOk || !mediaPermissionSplitOk) {
    console.error('[Smoke] Search customization details:', {
      newTabSearchModesOk,
      commandSearchUiOk,
      geminiShortcutOk,
      mediaPermissionSplitOk,
      mediaPermStates,
      plusShortcutOk,
      shortcutDedupOk,
      shellRevealRejected,
      hoverOverlayClearedOk,
      tabCount: mainInst.tabManager.getTabs().length,
      overlayText: await mainInst.viewCoordinator.overlayView.webContents.executeJavaScript(
        'document.querySelector(".command-card")?.textContent'
      )
    });
  }

  const dragRegionsOk = Boolean(await mainInst.windowManager.win.webContents.executeJavaScript(`(() => {
    const right = document.querySelector('.top-right');
    const button = right?.querySelector('button');
    return right && button &&
      getComputedStyle(right).getPropertyValue('-webkit-app-region') === 'drag' &&
      getComputedStyle(button).getPropertyValue('-webkit-app-region') === 'no-drag';
  })()`));

  const checks = await Promise.all([
    mainInst.windowManager.win.webContents.executeJavaScript(
      'Boolean(window.aphrodite && document.getElementById("app")?.children.length > 0 && document.querySelector(".background-stage"))'
    ),
    mainInst.viewCoordinator.overlayView.webContents.executeJavaScript('Boolean(window.aphrodite)'),
    Promise.resolve(welcomeOk),
    Promise.resolve(overlayAttrsOk),
    Promise.resolve(fullscreenOk),
    Promise.resolve(tabAttached),
    Promise.resolve(loadingLifecycleOk && loadingMorphOk && loadingResetOk && sidebarPreviewOk),
    Promise.resolve(duplicateOk && reopenOk && shiftDuplicateOk && numericShortcutsOk),
    Promise.resolve(perSiteZoomOk && mediaPermissionSplitOk),
    Promise.resolve(settingsLiveSyncOk && settingsExtendedUiOk && plusShortcutOk && shortcutDedupOk),
    Promise.resolve(bookmarksManaged && historyRangeOk && siteDataOk),
    Promise.resolve(adblockOk && searchUrlsOk),
    Promise.resolve(sleepOk && wakeOk),
    Promise.resolve(shortcutClickOk),
    Promise.resolve(sessionRestoreOk && sessionDisableOk),
    Promise.resolve(vaultOk && storageOk && shellRevealRejected),
    Promise.resolve(multiWindowOk && hoverOverlayClearedOk),
    Promise.resolve(deviceIsolationOk),
    Promise.resolve(dragRegionsOk && newTabSearchModesOk && commandSearchUiOk && geminiShortcutOk)
  ]);

  if (!checks.every(Boolean)) {
    console.error('APHRODITE_SMOKE_FAILED', checks);
    app.exit(1);
    return;
  }

  console.log('APHRODITE_SMOKE_OK');
  setTimeout(() => app.quit(), 100);
}
