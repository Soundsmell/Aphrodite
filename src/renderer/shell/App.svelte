<script lang="ts">
  import { onMount, tick } from 'svelte';
  import {
    ChevronLeft,
    ChevronRight,
    Download,
    Globe,
    Lock,
    RotateCw,
    Search,
    Settings,
    ShieldCheck,
    SlidersHorizontal,
    Star
  } from 'lucide-svelte';
  import { getUiCopy } from '@shared/i18n';
  import { DEFAULT_SHORTCUT_BINDINGS, type BrowserSnapshot } from '@shared/types/settings';
  import {
    extractDisplayDomain,
    formatAddressBarUrl,
    isInternalSettingsUrl
  } from '@shared/utils/url';
  import { buildAccentCssVars } from '../components/studioOptions';
  import { MOTION_PRESETS } from '../utils/motion';

  let snapshot = $state<BrowserSnapshot | null>(null);
  let now = $state(new Date());

  let pendingSnapshot: BrowserSnapshot | null = null;
  let snapshotQueued = false;
  let completedLoadingTabId = $state<string | null>(null);
  let reloadRequestedTabId = $state<string | null>(null);
  let loadingCompletionTimer: ReturnType<typeof setTimeout> | null = null;

  let clockAlignTimer: ReturnType<typeof setTimeout> | null = null;
  let clockInterval: ReturnType<typeof setInterval> | null = null;

  function scheduleClockTicks(): void {
    if (clockAlignTimer) clearTimeout(clockAlignTimer);
    if (clockInterval) clearInterval(clockInterval);
    clockAlignTimer = null;
    clockInterval = null;

    const msIntoMinute = now.getSeconds() * 1000 + now.getMilliseconds();
    const delay = Math.max(250, 60_000 - msIntoMinute + 40);
    clockAlignTimer = setTimeout(() => {
      clockAlignTimer = null;
      now = new Date();
      clockInterval = setInterval(() => {
        now = new Date();
      }, 60_000);
    }, delay);
  }

  function syncLoadingCompletion(next: BrowserSnapshot): void {
    const previous = pendingSnapshot ?? snapshot;
    const previousTab = previous?.tabs.find((tab) => tab.id === previous.activeTabId);
    const nextTab = next.tabs.find((tab) => tab.id === next.activeTabId);

    if (nextTab?.isLoading) {
      if (loadingCompletionTimer) clearTimeout(loadingCompletionTimer);
      loadingCompletionTimer = null;
      completedLoadingTabId = null;
      return;
    }

    const wasReloadRequested = Boolean(nextTab && reloadRequestedTabId === nextTab.id);
    const justFinished = Boolean(
      nextTab &&
        ((previousTab?.id === nextTab.id && previousTab.isLoading) || wasReloadRequested) &&
        nextTab.loadingProgress >= 1
    );
    if (reloadRequestedTabId && next.activeTabId !== reloadRequestedTabId) {
      reloadRequestedTabId = null;
    } else if (wasReloadRequested) {
      reloadRequestedTabId = null;
    }
    if (!justFinished || !nextTab) return;

    completedLoadingTabId = nextTab.id;
    if (loadingCompletionTimer) clearTimeout(loadingCompletionTimer);
    loadingCompletionTimer = null;
  }

  function scheduleLoadingCompletionHide(): void {
    if (loadingCompletionTimer || !completedLoadingTabId) return;
    const tabId = completedLoadingTabId;
    loadingCompletionTimer = setTimeout(() => {
      loadingCompletionTimer = null;
      if (completedLoadingTabId === tabId) completedLoadingTabId = null;
    }, 380);
  }

  function queueSnapshot(next: BrowserSnapshot): void {
    syncLoadingCompletion(next);
    pendingSnapshot = next;
    if (snapshotQueued) return;
    snapshotQueued = true;
    queueMicrotask(() => {
      snapshotQueued = false;
      if (!pendingSnapshot) return;
      snapshot = pendingSnapshot;
      pendingSnapshot = null;
      void tick().then(scheduleLoadingCompletionHide);
    });
  }

  onMount(() => {
    scheduleClockTicks();
    let destroyed = false;
    let receivedSnapshot = false;

    const onKeyDown = (e: KeyboardEvent) => {
      if (
        !hasTabs &&
        snapshot?.overlayMode === 'none' &&
        !e.ctrlKey &&
        !e.altKey &&
        !e.metaKey &&
        e.key.length === 1 &&
        !(e.key === ' ' && (e.target as HTMLElement)?.closest('button'))
      ) {
        e.preventDefault();
        void window.aphrodite.openOverlay('command-new', e.key);
      }
    };
    window.addEventListener('keydown', onKeyDown);

    const unlisten = window.aphrodite.onSnapshot((next) => {
      if (destroyed) return;
      receivedSnapshot = true;
      queueSnapshot(next);
    });

    void window.aphrodite.getSnapshot().then((initial) => {
      if (destroyed || receivedSnapshot) return;
      queueSnapshot(initial);
    });

    return () => {
      destroyed = true;
      if (clockAlignTimer) clearTimeout(clockAlignTimer);
      if (clockInterval) clearInterval(clockInterval);
      if (loadingCompletionTimer) clearTimeout(loadingCompletionTimer);
      window.removeEventListener('keydown', onKeyDown);
      unlisten();
      pendingSnapshot = null;
    };
  });

  const tabs = $derived(snapshot?.tabs ?? []);
  const lang = $derived(snapshot?.resolvedLanguage ?? 'ko');
  const copy = $derived(getUiCopy(lang));
  const hasTabs = $derived(tabs.length > 0);
  const activeTab = $derived(tabs.find((t) => t.id === snapshot?.activeTabId) ?? null);
  const domainInfo = $derived(extractDisplayDomain(activeTab?.url ?? ''));
  const addressText = $derived(
    formatAddressBarUrl(activeTab?.url ?? '', snapshot?.settings.addressBarFormat ?? 'domain')
  );

  const loadingPercent = $derived(
    Math.round(Math.max(0, Math.min(1, activeTab?.loadingProgress ?? 0)) * 100)
  );
  const showLoadingProgress = $derived(
    Boolean(
      activeTab &&
        (activeTab.isLoading ||
          reloadRequestedTabId === activeTab.id ||
          completedLoadingTabId === activeTab.id)
    )
  );
  const displayedLoadingRatio = $derived(
    completedLoadingTabId === activeTab?.id
      ? 1
      : reloadRequestedTabId === activeTab?.id && !activeTab?.isLoading
        ? 0.08
        : Math.max(0.06, Math.min(1, loadingPercent / 100))
  );

  const theme = $derived(snapshot?.settings.theme);
  const material = $derived(theme?.material ?? 'acrylic');
  const effectiveDark = $derived(snapshot?.effectiveDark ?? true);
  const uiDensity = $derived(theme?.uiDensity ?? 'compact');
  const sidebarPosition = $derived(theme?.sidebarPosition ?? 'left');
  const sidebarMode = $derived(snapshot?.settings.sidebarMode ?? 'expanded');
  const overlayMode = $derived(snapshot?.overlayMode ?? 'none');
  const showEmptyClock = $derived(snapshot?.settings.showEmptyClock ?? true);
  const defaultZoomFactor = $derived(snapshot?.settings.defaultZoomFactor ?? 1);
  const isFullscreen = $derived(snapshot?.isFullscreen ?? false);
  const extensions = $derived(snapshot?.extensions ?? []);
  const hasActiveDownload = $derived(
    (snapshot?.downloads ?? []).some((item) => item.state === 'progressing')
  );
  const isSettingsTabActive = $derived(
    Boolean(activeTab?.url && /^aphrodite:\/\/settings/i.test(activeTab.url))
  );
  const isWebTab = $derived(Boolean(activeTab && !isInternalSettingsUrl(activeTab.url)));
  const isSiteAdblockActive = $derived(
    Boolean(
      snapshot?.settings.adblockEnabled && activeTab && !activeTab.isAdblockWhitelisted
    )
  );

  const topBarCollapsed = $derived(
    isFullscreen ||
      Boolean(snapshot && activeTab && snapshot.topBarScrollPhase !== 'expanded')
  );

  const motionPreset = $derived(
    MOTION_PRESETS[snapshot?.settings.animationPreset ?? 'gentle']
  );

  const themeKey = $derived(
    effectiveDark
      ? material === 'solid'
        ? 'dark-solid'
        : 'dark-vibrancy'
      : material === 'solid'
        ? 'light-solid'
        : 'light-vibrancy'
  );

  const addressBarShortcut = $derived(
    snapshot?.settings.shortcutBindings.addressBar ?? DEFAULT_SHORTCUT_BINDINGS.addressBar
  );
  const newTabShortcut = $derived(
    snapshot?.settings.shortcutBindings.newTab ?? DEFAULT_SHORTCUT_BINDINGS.newTab
  );

  const baseTopBarH = $derived(uiDensity === 'comfortable' ? 44 : 40);
  const targetPad = $derived(isFullscreen ? 0 : (theme?.padding ?? 6));
  const stageBorderRadius = $derived(targetPad > 0 ? (theme?.borderRadius ?? 15) : 0);
  const workspaceTopOffset = $derived(
    isFullscreen ? 0 : topBarCollapsed ? targetPad : baseTopBarH
  );

  const rootStyle = $derived(
    [
      buildAccentCssVars(theme?.accentColor ?? '#0a84ff'),
      `--glass-alpha: ${theme?.glassOpacity ?? 0.78}`,
      `--ease-spring: ${motionPreset.easing}`,
      `--topbar-h: ${baseTopBarH}px`,
      `--pad: ${targetPad}px`,
      `--shell-pad: ${theme?.padding ?? 6}px`,
      `--stage-radius: ${stageBorderRadius}px`,
      `--workspace-top: ${workspaceTopOffset}px`
    ].join('; ')
  );

  function reloadActiveTab(): void {
    if (!activeTab) return;
    if (!activeTab.isLoading) {
      reloadRequestedTabId = activeTab.id;
      completedLoadingTabId = null;
      if (loadingCompletionTimer) clearTimeout(loadingCompletionTimer);
      loadingCompletionTimer = null;
    }
    void window.aphrodite.reload().catch(() => {
      reloadRequestedTabId = null;
    });
  }

  function activateExt(e: MouseEvent, extId: string, kind: 'click' | 'contextmenu'): void {
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    void window.aphrodite.activateExtension(
      extId,
      {
        x: Math.round(rect.left),
        y: Math.round(rect.top),
        width: Math.round(rect.width),
        height: Math.round(rect.height)
      },
      kind
    );
  }

  const clockParts = $derived.by(() => {
    const is12h = (snapshot?.settings.clockFormat ?? '24h') === '12h';
    const hours24 = now.getHours();
    const minutes = String(now.getMinutes()).padStart(2, '0');
    if (!is12h) {
      return {
        time: `${String(hours24).padStart(2, '0')}:${minutes}`,
        period: ''
      };
    }
    const period = hours24 >= 12 ? 'PM' : 'AM';
    const hours12 = hours24 % 12 || 12;
    return {
      time: `${hours12}:${minutes}`,
      period
    };
  });

  const dateString = $derived(
    now.toLocaleDateString(lang === 'ko' ? 'ko-KR' : 'en-US', {
      month: 'long',
      day: 'numeric',
      weekday: 'long'
    })
  );
</script>

<div
  class="shell-root"
  role="presentation"
  data-portal-root
  data-theme={themeKey}
  data-window-focused={snapshot?.isWindowFocused !== false ? 'true' : 'false'}
  data-density={uiDensity}
  data-animations={snapshot?.settings.interfaceAnimationsEnabled === false ? 'off' : 'on'}
  data-sidebar-mode={sidebarMode}
  data-sidebar-position={sidebarPosition}
  data-topbar-collapsed={topBarCollapsed ? 'true' : 'false'}
  data-fullscreen={isFullscreen ? 'true' : 'false'}
  style={rootStyle}
  onpointerup={(e) => {
    if (
      !hasTabs &&
      snapshot?.overlayMode === 'none' &&
      !(e.target as HTMLElement)?.closest('button, a, input, [role="button"], .no-drag')
    ) {
      void window.aphrodite.focusZeroTabSearch();
    }
  }}
>
  <!-- Seamless Obsidian Vibrancy Top Bar -->
  <header
    class="top-bar"
    class:collapsed={topBarCollapsed}
    inert={topBarCollapsed}
    aria-hidden={topBarCollapsed}
  >
    <div class="top-left">
      <div class="nav-group">
        <button
          type="button"
          class="icon-btn"
          title={copy.shell.back}
          aria-label={copy.shell.back}
          disabled={!activeTab?.canGoBack}
          onclick={() => window.aphrodite.goBack()}
        >
          <ChevronLeft size={16} strokeWidth={1.65} />
        </button>
        <button
          type="button"
          class="icon-btn"
          title={copy.shell.forward}
          aria-label={copy.shell.forward}
          disabled={!activeTab?.canGoForward}
          onclick={() => window.aphrodite.goForward()}
        >
          <ChevronRight size={16} strokeWidth={1.65} />
        </button>
      </div>
    </div>

    <!-- Center macOS Safari Smart Search Field -->
    <div class="top-center">
      {#if snapshot?.isIncognito}
        <span class="incognito-pill">{copy.shell.incognitoBadge}</span>
      {/if}
      <div class="address-capsule no-drag" class:quiet={!hasTabs}>
        {#if activeTab}
          <div class="capsule-slot left">
            <button
              type="button"
              class="capsule-action"
              class:shield-off={isWebTab && !isSiteAdblockActive}
              disabled={!isWebTab}
              title={!isWebTab
                ? (lang === 'en' ? 'Internal Page' : '내부 페이지')
                : isSiteAdblockActive
                  ? copy.shell.adblockActive
                  : copy.shell.adblockPaused}
              aria-label={isSiteAdblockActive ? copy.shell.adblockActive : copy.shell.adblockPaused}
              onclick={() => window.aphrodite.toggleSiteAdblock()}
            >
              <ShieldCheck size={13} strokeWidth={1.8} />
            </button>
          </div>

          <button
            type="button"
            class="capsule-main-trigger"
            title={`${activeTab.url} (${addressBarShortcut})`}
            data-address-capsule
            onclick={() => window.aphrodite.openOverlay('command-edit')}
          >
            <span class="capsule-icon" aria-hidden="true">
              {#if domainInfo.isSecure}
                <Lock size={11.5} strokeWidth={1.95} />
              {:else}
                <Globe size={12} strokeWidth={1.85} />
              {/if}
            </span>
            <span class="capsule-label">{addressText}</span>
          </button>

          <div class="capsule-slot right">
            {#if !snapshot?.isIncognito}
              <button
                type="button"
                class="capsule-action"
                class:bookmarked={activeTab.isBookmarked}
                disabled={!isWebTab}
                title={activeTab.isBookmarked ? copy.shell.bookmarkRemove : copy.shell.bookmarkAdd}
                aria-label={activeTab.isBookmarked ? copy.shell.bookmarkRemove : copy.shell.bookmarkAdd}
                onclick={() => window.aphrodite.toggleActiveBookmark()}
              >
                <Star
                  size={12.5}
                  strokeWidth={1.85}
                  fill={activeTab.isBookmarked ? 'currentColor' : 'none'}
                />
              </button>
            {/if}
            <button
              type="button"
              class="capsule-action"
              class:is-loading={Boolean(activeTab.isLoading)}
              title={activeTab.isLoading
                ? (lang === 'en'
                    ? `Loading ${loadingPercent}% · Click to stop`
                    : `로딩 ${loadingPercent}% · 클릭하여 중지`)
                : copy.shell.reload}
              aria-label={activeTab.isLoading ? (lang === 'en' ? 'Stop loading' : '로딩 중지') : copy.shell.reload}
              onclick={reloadActiveTab}
            >
              <RotateCw size={12.5} strokeWidth={1.85} />
            </button>
          </div>

          {#if showLoadingProgress}
            <span
              class="capsule-progress"
              class:finishing={completedLoadingTabId === activeTab.id}
              style={`transform: scaleX(${displayedLoadingRatio});`}
              aria-hidden="true"
            ></span>
          {/if}
        {:else}
          <button
            type="button"
            class="capsule-main-trigger quiet"
            title={`${copy.shell.newTab} (${newTabShortcut})`}
            data-address-capsule
            onclick={() => window.aphrodite.openOverlay('command-new')}
          >
            <span class="capsule-icon" aria-hidden="true">
              <Search size={12} strokeWidth={1.9} />
            </span>
            <span class="capsule-label">{copy.shell.addressPlaceholder}</span>
          </button>
          <kbd class="capsule-shortcut" aria-hidden="true">{newTabShortcut}</kbd>
        {/if}
      </div>
    </div>

    <!-- Right Controls & Windows Caption Buttons -->
    <div class="top-right">
      {#if activeTab && !isSettingsTabActive && Math.abs(activeTab.zoomFactor - defaultZoomFactor) > 0.01}
        <button
          type="button"
          class="zoom-pill tabular-nums"
          title={lang === 'en'
            ? `Reset zoom (${Math.round(defaultZoomFactor * 100)}%)`
            : `배율 초기화 (${Math.round(defaultZoomFactor * 100)}%)`}
          onclick={() => window.aphrodite.setZoom('reset')}
        >
          {Math.round(activeTab.zoomFactor * 100)}%
        </button>
      {/if}

      {#if extensions.length > 0}
        <div class="ext-tray">
          {#each extensions as ext (ext.id)}
            <button
              type="button"
              class="icon-btn"
              title={ext.name}
              onclick={(e) => activateExt(e, ext.id, 'click')}
              oncontextmenu={(e) => {
                e.preventDefault();
                activateExt(e, ext.id, 'contextmenu');
              }}
            >
              {#if ext.iconDataUrl}
                <img src={ext.iconDataUrl} alt="" width="15" height="15" class="ext-icon" />
              {:else}
                <span class="ext-fallback">{ext.name.slice(0, 1).toUpperCase()}</span>
              {/if}
            </button>
          {/each}
        </div>
      {/if}

      <button
        type="button"
        class="icon-btn"
        title={copy.shell.downloads}
        aria-label={copy.shell.downloads}
        onclick={() => window.aphrodite.openOverlay('downloads')}
      >
        <Download size={15} strokeWidth={1.65} />
        {#if hasActiveDownload}
          <span class="active-dot" aria-label={copy.downloads.progressing}></span>
        {/if}
      </button>

      <button
        type="button"
        class="icon-btn"
        title={copy.quickSettings.appearance}
        aria-label={copy.quickSettings.appearance}
        onclick={() => window.aphrodite.openOverlay('theme-studio')}
      >
        <SlidersHorizontal size={15} strokeWidth={1.65} />
      </button>

      <button
        type="button"
        class="icon-btn"
        title={copy.shell.settings}
        aria-label={copy.shell.settings}
        onclick={() => window.aphrodite.openOverlay('settings-modal')}
      >
        <Settings size={15} strokeWidth={1.65} />
      </button>

      <div class="caption-group">
        <button
          type="button"
          class="caption-btn"
          title={copy.shell.minimize}
          aria-label={copy.shell.minimize}
          onclick={() => window.aphrodite.minimizeWindow()}
        >
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
            <line x1="0.5" y1="5" x2="9.5" y2="5" stroke="currentColor" stroke-width="1.1" />
          </svg>
        </button>
        <button
          type="button"
          class="caption-btn"
          title={snapshot?.isMaximized ? copy.shell.restore : copy.shell.maximize}
          aria-label={snapshot?.isMaximized ? copy.shell.restore : copy.shell.maximize}
          onclick={() => window.aphrodite.toggleMaximizeWindow()}
        >
          {#if snapshot?.isMaximized}
            <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
              <rect x="0.75" y="2.75" width="6.5" height="6.5" fill="none" stroke="currentColor" stroke-width="1.05" />
              <polyline points="2.75,2.75 2.75,0.75 9.25,0.75 9.25,7.25 7.25,7.25" fill="none" stroke="currentColor" stroke-width="1.05" />
            </svg>
          {:else}
            <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
              <rect x="0.75" y="0.75" width="8.5" height="8.5" fill="none" stroke="currentColor" stroke-width="1.05" />
            </svg>
          {/if}
        </button>
        <button
          type="button"
          class="caption-btn close"
          title={copy.shell.closeWindow}
          aria-label={copy.shell.closeWindow}
          onclick={() => window.aphrodite.closeWindow()}
        >
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
            <line x1="1" y1="1" x2="9" y2="9" stroke="currentColor" stroke-width="1.1" />
            <line x1="9" y1="1" x2="1" y2="9" stroke="currentColor" stroke-width="1.1" />
          </svg>
        </button>
      </div>
    </div>
  </header>

  <!-- Main Workspace (floating dock lives in dedicated dockView) -->
  <div class="workspace">
    <!-- Seamless Open Stage (Transparent for live WebContentsView) -->
    <main class="viewport-stage"></main>
  </div>

  <!-- True Dead-Center Zero-Tab Clock (100vw window center + modal occlusion) -->
  {#if !hasTabs && showEmptyClock}
    <div
      class="empty-clock-stage"
      class:occluded={overlayMode === 'settings-modal' || overlayMode === 'command-new' || overlayMode === 'command-edit'}
      data-empty-clock
    >
      <div class="empty-clock">
        <div class="clock-time-row">
          <span class="clock-time tabular-nums">{clockParts.time}</span>
          {#if clockParts.period}
            <span class="clock-period">{clockParts.period}</span>
          {/if}
        </div>
        <div class="clock-date">{dateString}</div>
      </div>
    </div>
  {/if}
</div>

<style>
  .shell-root {
    --bar-btn-size: 26px;
    --address-h: 28px;

    position: relative;
    width: 100%;
    height: 100%;
    background: var(--shell-bg);
    color: var(--ink-1);
    overflow: hidden;
    transition:
      background 180ms var(--ease-apple),
      color 140ms var(--ease-apple);
  }

  .shell-root[data-density='comfortable'] {
    --bar-btn-size: 28px;
    --address-h: 30px;
  }

  /* ========================================================================
     Seamless Top Bar (Zero dividing border; slides up on scroll collapse)
     ======================================================================== */
  .top-bar {
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    z-index: 20;
    height: calc(var(--topbar-h, 40px) + var(--shell-pad, 6px));
    padding: 0 10px;
    display: grid;
    grid-template-columns: 1fr minmax(200px, 344px) 1fr;
    align-items: center;
    gap: 8px;
    background: transparent;
    border: none;
    box-shadow: none;
    -webkit-app-region: drag;
    transform: translate3d(0, 0, 0);
    opacity: 1;
    transition:
      transform 200ms cubic-bezier(0.22, 1, 0.36, 1),
      opacity 200ms cubic-bezier(0.22, 1, 0.36, 1);
    will-change: transform, opacity;
  }

  .top-bar.collapsed {
    transform: translate3d(0, -100%, 0);
    opacity: 0;
    pointer-events: none;
  }

  .no-drag,
  .top-bar button {
    -webkit-app-region: no-drag;
  }

  .top-left {
    display: flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
  }

  .nav-group {
    display: flex;
    align-items: center;
    gap: 2px;
  }

  .top-center {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    min-width: 0;
  }

  .top-right {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 2px;
    min-width: 0;
  }

  .ext-tray {
    display: flex;
    align-items: center;
    gap: 2px;
    margin-right: 2px;
  }

  .ext-icon {
    display: block;
    width: 15px;
    height: 15px;
    object-fit: contain;
    border-radius: 3px;
  }

  .ext-fallback {
    font-size: 10px;
    font-weight: 700;
    color: var(--ink-2);
    line-height: 1;
  }

  .icon-btn {
    position: relative;
    width: var(--bar-btn-size);
    height: var(--bar-btn-size);
    border: none;
    border-radius: var(--radius-item);
    background: transparent;
    color: var(--ink-2);
    display: grid;
    place-items: center;
    padding: 0;
    cursor: pointer;
    flex-shrink: 0;
    outline: none;
    transition:
      background 130ms var(--ease-apple),
      color 130ms var(--ease-apple),
      transform 120ms var(--ease-press);
  }

  .icon-btn:focus:not(:focus-visible) {
    outline: none;
  }

  .icon-btn:focus-visible {
    outline: 1.5px solid var(--accent-ring);
    outline-offset: 1px;
  }

  .icon-btn:hover:not(:disabled) {
    background: var(--fill-2);
    color: var(--ink-1);
  }

  .icon-btn:active:not(:disabled) {
    background: var(--fill-active);
    transform: scale(0.94);
  }

  .icon-btn:disabled {
    opacity: 0.3;
    cursor: default;
  }

  .capsule-action.is-loading :global(svg) {
    animation: spin 900ms linear infinite;
  }

  @keyframes spin {
    from {
      transform: rotate(0deg);
    }
    to {
      transform: rotate(360deg);
    }
  }

  .active-dot {
    position: absolute;
    top: 4px;
    right: 4px;
    width: 6px;
    height: 6px;
    border-radius: 999px;
    background: var(--accent);
    box-shadow: 0 0 0 1.5px var(--shell-bg);
  }

  .incognito-pill {
    font-size: 11px;
    font-weight: 600;
    color: var(--ink-2);
    background: var(--fill-1);
    padding: 2px 8px;
    border-radius: 999px;
    white-space: nowrap;
    flex-shrink: 0;
  }

  .zoom-pill {
    height: 22px;
    padding: 0 7px;
    border: none;
    border-radius: 999px;
    background: var(--fill-1);
    color: var(--ink-2);
    font-size: 11px;
    font-weight: 600;
    cursor: pointer;
    margin-right: 2px;
    outline: none;
    transition:
      background 130ms var(--ease-apple),
      color 130ms var(--ease-apple);
  }

  .zoom-pill:hover {
    background: var(--fill-2);
    color: var(--ink-1);
  }

  /* macOS Safari Compact Recessed Obsidian Smart Search Field */
  .address-capsule {
    position: relative;
    overflow: hidden;
    width: 100%;
    max-width: 336px;
    height: var(--address-h);
    padding: 0 3px;
    border-radius: 10px;
    background: rgba(10, 10, 14, 0.62);
    border: 1px solid rgba(255, 255, 255, 0.095);
    box-shadow: inset 0 1px 1px rgba(0, 0, 0, 0.28);
    color: var(--ink-1);
    display: grid;
    grid-template-columns: 46px minmax(0, 1fr) 46px;
    align-items: center;
    transition:
      background 150ms var(--ease-apple),
      border-color 150ms var(--ease-apple),
      color 150ms var(--ease-apple);
  }

  .address-capsule:hover,
  .address-capsule:focus-within {
    background: rgba(14, 14, 19, 0.78);
    border-color: rgba(255, 255, 255, 0.15);
  }

  .address-capsule.quiet {
    max-width: 296px;
    padding: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    background: rgba(10, 10, 14, 0.62);
    border-color: rgba(255, 255, 255, 0.095);
    color: var(--ink-2);
  }

  .address-capsule.quiet:hover,
  .address-capsule.quiet:focus-within {
    background: rgba(14, 14, 19, 0.78);
    border-color: rgba(255, 255, 255, 0.15);
  }

  .shell-root[data-theme='light-vibrancy'] .address-capsule,
  .shell-root[data-theme='light-solid'] .address-capsule,
  .shell-root[data-theme='light-vibrancy'] .address-capsule.quiet,
  .shell-root[data-theme='light-solid'] .address-capsule.quiet {
    background: rgba(0, 0, 0, 0.06);
    border-color: rgba(0, 0, 0, 0.09);
    box-shadow: inset 0 1px 1px rgba(0, 0, 0, 0.04);
  }

  .shell-root[data-theme='light-vibrancy'] .address-capsule:hover,
  .shell-root[data-theme='light-vibrancy'] .address-capsule:focus-within,
  .shell-root[data-theme='light-solid'] .address-capsule:hover,
  .shell-root[data-theme='light-solid'] .address-capsule:focus-within {
    background: rgba(0, 0, 0, 0.085);
    border-color: rgba(0, 0, 0, 0.13);
  }

  .capsule-slot {
    min-width: 46px;
    display: flex;
    align-items: center;
    gap: 1px;
  }

  .capsule-slot.left {
    justify-content: flex-start;
  }

  .capsule-slot.right {
    justify-content: flex-end;
  }

  .capsule-action {
    width: 22px;
    height: 22px;
    padding: 0;
    border: none;
    border-radius: 6px;
    background: transparent;
    color: var(--ink-3);
    opacity: 0.72;
    display: grid;
    place-items: center;
    cursor: pointer;
    flex-shrink: 0;
    outline: none;
    transition:
      background 120ms var(--ease-apple),
      color 120ms var(--ease-apple),
      opacity 120ms var(--ease-apple),
      transform 110ms var(--ease-press);
  }

  .address-capsule:hover .capsule-action:not(:disabled):not(.shield-off) {
    opacity: 1;
    color: var(--ink-2);
  }

  .capsule-action.shield-off {
    opacity: 0.32;
  }

  .address-capsule:hover .capsule-action.shield-off:not(:disabled) {
    opacity: 0.52;
  }

  .capsule-action.bookmarked {
    color: var(--accent);
    background: transparent;
    opacity: 1;
  }

  .address-capsule:hover .capsule-action.bookmarked:not(:disabled) {
    color: var(--accent);
  }

  .capsule-action:hover:not(:disabled) {
    background: rgba(255, 255, 255, 0.08);
    color: var(--ink-1);
    opacity: 1;
  }

  .capsule-action.bookmarked:hover:not(:disabled) {
    background: rgba(255, 255, 255, 0.08);
    color: var(--accent);
  }

  .shell-root[data-theme='light-vibrancy'] .capsule-action:hover:not(:disabled),
  .shell-root[data-theme='light-solid'] .capsule-action:hover:not(:disabled) {
    background: rgba(0, 0, 0, 0.065);
    color: var(--ink-1);
  }

  .shell-root[data-theme='light-vibrancy'] .capsule-action.bookmarked:hover:not(:disabled),
  .shell-root[data-theme='light-solid'] .capsule-action.bookmarked:hover:not(:disabled) {
    background: rgba(0, 0, 0, 0.065);
    color: var(--accent);
  }

  .capsule-action:active:not(:disabled) {
    transform: scale(0.92);
  }

  .capsule-action:disabled {
    opacity: 0.28;
    cursor: default;
  }

  .capsule-main-trigger {
    width: 100%;
    height: 100%;
    min-width: 0;
    padding: 0 6px;
    border: none;
    border-radius: 7px;
    background: transparent;
    color: #f5f5f7;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    cursor: text;
    outline: none;
  }

  .shell-root[data-theme='light-vibrancy'] .capsule-main-trigger,
  .shell-root[data-theme='light-solid'] .capsule-main-trigger {
    color: var(--ink-1);
  }

  .capsule-main-trigger.quiet {
    padding: 0 58px 0 12px;
    color: var(--ink-2);
  }

  .capsule-main-trigger:focus-visible,
  .capsule-action:focus-visible {
    outline: 1.5px solid var(--accent-ring);
    outline-offset: -1px;
  }

  .capsule-icon {
    display: grid;
    place-items: center;
    color: var(--ink-3);
    flex-shrink: 0;
  }

  .capsule-main-trigger.quiet .capsule-icon {
    color: var(--ink-2);
  }

  .capsule-label {
    font-size: 12.5px;
    font-weight: 530;
    letter-spacing: -0.01em;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .capsule-main-trigger.quiet .capsule-label {
    font-weight: 500;
    color: var(--ink-2);
  }

  .capsule-shortcut {
    position: absolute;
    right: 6px;
    top: 50%;
    transform: translateY(-50%);
    height: 18px;
    padding: 0 6px;
    border-radius: 5px;
    background: rgba(255, 255, 255, 0.08);
    color: var(--ink-3);
    font-family: var(--font-sans);
    font-size: 10.5px;
    font-weight: 520;
    line-height: 18px;
    pointer-events: none;
    white-space: nowrap;
  }

  .shell-root[data-theme='light-vibrancy'] .capsule-shortcut,
  .shell-root[data-theme='light-solid'] .capsule-shortcut {
    background: rgba(0, 0, 0, 0.06);
    color: var(--ink-2);
  }

  .capsule-progress {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: 1.5px;
    background: var(--accent);
    opacity: 0.85;
    transform-origin: left center;
    transition:
      transform 180ms var(--ease-apple),
      opacity 220ms var(--ease-apple);
    pointer-events: none;
  }

  .capsule-progress.finishing {
    opacity: 0;
  }

  /* Crisp Windows Caption Buttons */
  .caption-group {
    display: flex;
    align-items: center;
    margin-left: 4px;
    margin-right: -10px;
    height: var(--topbar-h, 40px);
  }

  .caption-btn {
    width: 38px;
    height: 100%;
    border: none;
    background: transparent;
    color: var(--ink-2);
    display: grid;
    place-items: center;
    padding: 0;
    cursor: pointer;
    outline: none;
    transition:
      background 110ms ease,
      color 110ms ease;
  }

  .caption-btn:hover {
    background: var(--fill-2);
    color: var(--ink-1);
  }

  .caption-btn.close:hover {
    background: #e81123;
    color: #ffffff;
  }

  /* ========================================================================
     Workspace & iOS 26 Smoked-Glass Vertical Capsule Rail
     ======================================================================== */
  .workspace {
    position: relative;
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: row;
    padding-top: var(--workspace-top, 40px);
    transition: padding-top 220ms var(--ease-apple);
  }

  /* ========================================================================
     Seamless Stage & Zero-Tab Apple Lock Screen Clock Canvas
     ======================================================================== */
  .viewport-stage {
    flex: 1;
    min-width: 0;
    min-height: 0;
    position: relative;
    background: transparent;
    border: none;
    box-shadow: none;
  }

  .empty-clock-stage {
    position: fixed;
    inset: 0;
    z-index: 2;
    pointer-events: none;
    display: flex;
    align-items: center;
    justify-content: center;
    opacity: 1;
    transition: opacity 140ms var(--ease-apple);
  }

  .empty-clock-stage.occluded {
    opacity: 0;
  }

  .empty-clock {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    text-align: center;
    padding-bottom: clamp(20px, 6vh, 56px);
    user-select: none;
    pointer-events: none;
  }

  .clock-time-row {
    display: flex;
    align-items: baseline;
    justify-content: center;
    gap: 10px;
  }

  .clock-time {
    font-family: var(--font-display);
    font-weight: 700;
    font-size: clamp(76px, 9.5vw, 112px);
    letter-spacing: -0.04em;
    line-height: 1;
    font-variant-numeric: tabular-nums;
    color: rgba(255, 255, 255, 0.92);
    text-shadow: 0 8px 30px rgba(0, 0, 0, 0.18);
  }

  .clock-period {
    font-family: var(--font-display);
    font-weight: 600;
    font-size: clamp(20px, 2.2vw, 28px);
    letter-spacing: -0.02em;
    color: rgba(255, 255, 255, 0.62);
    text-shadow: 0 4px 16px rgba(0, 0, 0, 0.16);
  }

  .clock-date {
    margin-top: 12px;
    font-family: var(--font-sans);
    font-weight: 500;
    font-size: 16px;
    letter-spacing: -0.01em;
    color: rgba(255, 255, 255, 0.66);
    text-shadow: 0 2px 12px rgba(0, 0, 0, 0.14);
  }

  .shell-root[data-theme='light-vibrancy'] .clock-time,
  .shell-root[data-theme='light-solid'] .clock-time {
    color: rgba(29, 29, 31, 0.88);
    text-shadow: none;
  }

  .shell-root[data-theme='light-vibrancy'] .clock-period,
  .shell-root[data-theme='light-solid'] .clock-period {
    color: rgba(29, 29, 31, 0.56);
    text-shadow: none;
  }

  .shell-root[data-theme='light-vibrancy'] .clock-date,
  .shell-root[data-theme='light-solid'] .clock-date {
    color: rgba(29, 29, 31, 0.58);
    text-shadow: none;
  }
</style>
