<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { Spring } from 'svelte/motion';
  import {
    ChevronLeft,
    ChevronRight,
    Download,
    PanelLeft,
    PanelLeftClose,
    Plus,
    RotateCw,
    Search,
    Sparkles,
    SlidersHorizontal,
    Volume2,
    VolumeX,
    X
  } from 'lucide-svelte';
  import {
    DEFAULT_SHORTCUT_BINDINGS,
    type BrowserSnapshot,
    type SearchMode
  } from '@shared/types/settings';
  import { matchesShortcut } from '@shared/utils/shortcuts';
  import { DEFAULT_BACKGROUND } from '@shared/types/theme';
  import {
    buildGoogleAiModeUrl,
    extractDisplayDomain,
    formatAddressBarUrl
  } from '@shared/utils/url';
  import FaviconBadge from '../components/FaviconBadge.svelte';
  import GeminiAnswer from '../components/GeminiAnswer.svelte';
  import SegmentedControl from '../components/SegmentedControl.svelte';
  import { COLOR_SCHEMES, MATERIALS, SIDEBAR_MODES } from '../components/studioOptions';
  import BackgroundStage from './BackgroundStage.svelte';
  import { clampChameleonRgb, parseHexRgb, sampleFaviconColor, tintHexToShellRgb } from './chameleon';
  import { MOTION_PRESETS, watchReducedMotion } from '../utils/motion';

  let snapshot = $state<BrowserSnapshot | null>(null);
  let now = $state(new Date());
  const tabRowMap = new Map<string, HTMLDivElement>();
  let sidebarInitialized = false;
  let pillInitialized = false;
  let lastOpenExpanded = true;
  let reducedMotion = $state(false);
  let previousActiveTabId: string | null = null;

  const sidebarWidthSpring = new Spring(232, { stiffness: 0.38, damping: 0.8, precision: 0.25 });
  const expandSpring = new Spring(1, { stiffness: 0.38, damping: 0.8, precision: 0.003 });
  const topBarSpring = new Spring(40, { stiffness: 0.4, damping: 0.82, precision: 0.25 });
  const padSpring = new Spring(8, { stiffness: 0.4, damping: 0.82, precision: 0.25 });
  const pillY = new Spring(0, { stiffness: 0.48, damping: 0.76, precision: 0.25 });

  let pendingSnapshot: BrowserSnapshot | null = null;
  let snapshotQueued = false;
  let syncedDefaultSearchMode: SearchMode | null = null;
  let completedLoadingTabId = $state<string | null>(null);
  let reloadRequestedTabId = $state<string | null>(null);
  let loadingCompletionTimer: ReturnType<typeof setTimeout> | null = null;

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
    }, 420);
  }

  // Main already coalesces events. A microtask keeps fast load completion from
  // waiting for a potentially throttled animation frame or user scrolling.
  function queueSnapshot(next: BrowserSnapshot): void {
    syncLoadingCompletion(next);
    if (next.settings.defaultSearchMode !== syncedDefaultSearchMode) {
      syncedDefaultSearchMode = next.settings.defaultSearchMode;
      newTabSearchMode = next.settings.defaultSearchMode;
    }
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

  let pillSyncRaf = 0;

  function schedulePillSync(): void {
    if (pillSyncRaf) return;
    pillSyncRaf = requestAnimationFrame(() => {
      pillSyncRaf = 0;
      syncActivePill(snapshot?.activeTabId ?? null);
    });
  }

  function syncActivePill(activeId: string | null): void {
    if (!activeId) {
      pillInitialized = false;
      previousActiveTabId = null;
      return;
    }

    const applyTarget = (el: HTMLDivElement | undefined) => {
      if (!el) return;
      const targetY = el.offsetTop;
      const shouldReveal = previousActiveTabId !== activeId;
      previousActiveTabId = activeId;
      if (!pillInitialized || motionReduced) {
        pillInitialized = true;
        void pillY.set(targetY, { instant: true });
      } else {
        pillY.target = targetY;
      }
      if (shouldReveal) {
        el.scrollIntoView({ block: 'nearest', behavior: 'auto' });
      }
    };

    const existing = tabRowMap.get(activeId);
    if (existing) {
      applyTarget(existing);
      return;
    }

    void tick().then(() => {
      applyTarget(tabRowMap.get(activeId));
    });
  }

  function trackTabRow(node: HTMLDivElement, tabId: string) {
    let currentId = tabId;
    tabRowMap.set(currentId, node);
    return {
      update(nextId: string) {
        if (nextId !== currentId) {
          tabRowMap.delete(currentId);
          currentId = nextId;
        }
        tabRowMap.set(currentId, node);
      },
      destroy() {
        tabRowMap.delete(currentId);
        schedulePillSync();
      }
    };
  }

  function isEssentialActive(itemUrl: string): boolean {
    if (!activeTab || domainInfo.isEmpty) return false;
    const itemDomain = extractDisplayDomain(itemUrl);
    if (itemDomain.isEmpty) return false;
    return domainInfo.domain.toLowerCase() === itemDomain.domain.toLowerCase();
  }

  onMount(() => {
    const timer = setInterval(() => {
      now = new Date();
    }, 1000 * 15);

    void window.aphrodite.getSnapshot().then((initial) => {
      queueSnapshot(initial);
    });
    const unlisten = window.aphrodite.onSnapshot(queueSnapshot);
    const unwatchMotion = watchReducedMotion((reduced) => {
      reducedMotion = reduced;
    });

    return () => {
      clearInterval(timer);
      unlisten();
      unwatchMotion();
      pendingSnapshot = null;
      if (pillSyncRaf) cancelAnimationFrame(pillSyncRaf);
      if (loadingCompletionTimer) clearTimeout(loadingCompletionTimer);
    };
  });

  const activeTab = $derived(
    snapshot?.tabs.find((t) => t.id === snapshot?.activeTabId) ?? null
  );
  const domainInfo = $derived(extractDisplayDomain(activeTab?.url ?? ''));
  const addressText = $derived(
    formatAddressBarUrl(
      activeTab?.url ?? '',
      snapshot?.settings.addressBarFormat ?? 'domain'
    )
  );
  const loadingPercent = $derived(
    Math.round(Math.max(0, Math.min(1, activeTab?.loadingProgress ?? 0)) * 100)
  );
  const showLoadingControl = $derived(
    Boolean(
      activeTab &&
        (activeTab.isLoading ||
          reloadRequestedTabId === activeTab.id ||
          completedLoadingTabId === activeTab.id)
    )
  );
  const displayedLoadingPercent = $derived(
    completedLoadingTabId === activeTab?.id
      ? 100
      : reloadRequestedTabId === activeTab?.id && !activeTab?.isLoading
        ? 5
        : loadingPercent
  );

  const theme = $derived(snapshot?.settings.theme);
  const sidebarMode = $derived(snapshot?.settings.sidebarMode ?? 'expanded');
  const essentialsEnabled = $derived(snapshot?.settings.essentialsEnabled ?? true);
  const showEmptyClock = $derived(snapshot?.settings.showEmptyClock ?? true);
  const showNewTabSearch = $derived(snapshot?.settings.showNewTabSearch ?? true);
  const showNewTabShortcuts = $derived(snapshot?.settings.showNewTabShortcuts ?? true);
  const effectiveDark = $derived(snapshot?.effectiveDark ?? false);
  const isFullscreen = $derived(snapshot?.isFullscreen ?? false);
  const motionPreset = $derived(
    MOTION_PRESETS[snapshot?.settings.animationPreset ?? 'gentle']
  );
  const motionReduced = $derived(
    reducedMotion || snapshot?.settings.interfaceAnimationsEnabled === false
  );
  const welcomeMaterials = MATERIALS.filter(
    (m) => m.id === 'acrylic' || m.id === 'mica' || m.id === 'pure' || m.id === 'solid'
  );

  type NewTabSearchMode = SearchMode;
  const NEW_TAB_SEARCH_MODES: { id: NewTabSearchMode; label: string }[] = [
    { id: 'search', label: '일반 검색' },
    { id: 'google-ai', label: 'Google AI' },
    { id: 'gemini', label: 'Gemini' }
  ];

  let newTabQuery = $state('');
  let newTabSearchMode = $state<NewTabSearchMode>('search');
  let geminiBusy = $state(false);
  let geminiAnswer = $state('');
  let geminiError = $state('');
  const toggleSidebarShortcut = $derived(
    snapshot?.settings.shortcutBindings.toggleSidebar ?? DEFAULT_SHORTCUT_BINDINGS.toggleSidebar
  );
  const addressBarShortcut = $derived(
    snapshot?.settings.shortcutBindings.addressBar ?? DEFAULT_SHORTCUT_BINDINGS.addressBar
  );
  const newTabShortcut = $derived(
    snapshot?.settings.shortcutBindings.newTab ?? DEFAULT_SHORTCUT_BINDINGS.newTab
  );
  const googleAiShortcut = $derived(
    snapshot?.settings.shortcutBindings.googleAi ?? DEFAULT_SHORTCUT_BINDINGS.googleAi
  );
  const geminiShortcut = $derived(
    snapshot?.settings.shortcutBindings.gemini ?? DEFAULT_SHORTCUT_BINDINGS.gemini
  );
  const newTabSearchPlaceholder = $derived(
    newTabSearchMode === 'google-ai'
      ? 'Google AI 모드에 질문하기'
      : newTabSearchMode === 'gemini'
        ? 'Gemini에 질문하기'
        : '검색어 또는 주소 입력'
  );
  let chameleonRgb = $state<string | null>(null);
  let dragSidebarWidth = $state<number | null>(null);
  let isResizingSidebar = $state(false);

  const themeKey = $derived.by(() => {
    if (!snapshot || !theme) return 'light-crystal';
    if (snapshot.effectiveDark) return 'dark-stained';
    return theme.lightVariant === 'frost' ? 'light-frost' : 'light-crystal';
  });

  // Dynamic Chameleon Lighting pipeline: active themeColor -> favicon sampling -> contrast clamping
  $effect(() => {
    const enabled = theme?.chameleonEnabled ?? true;
    const customTint = theme?.customTint ?? null;
    const dark = effectiveDark;
    const tabThemeColor = activeTab?.themeColor ?? null;
    const tabFavicon = activeTab?.favicon ?? '';

    if (!enabled || customTint || !activeTab) {
      chameleonRgb = null;
      return;
    }

    let cancelled = false;
    const directRgb = parseHexRgb(tabThemeColor);
    if (directRgb) {
      const clamped = clampChameleonRgb(directRgb, dark);
      chameleonRgb = clamped ? `${clamped[0]}, ${clamped[1]}, ${clamped[2]}` : null;
      return;
    }

    if (!tabFavicon) {
      chameleonRgb = null;
      return;
    }

    void sampleFaviconColor(tabFavicon).then((hex) => {
      if (cancelled) return;
      const rgb = parseHexRgb(hex);
      const clamped = rgb ? clampChameleonRgb(rgb, dark) : null;
      chameleonRgb = clamped ? `${clamped[0]}, ${clamped[1]}, ${clamped[2]}` : null;
    });

    return () => {
      cancelled = true;
    };
  });

  const activeShellRgb = $derived.by(() => {
    if (theme?.customTint) {
      return tintHexToShellRgb(theme.customTint, effectiveDark);
    }
    if (theme?.chameleonEnabled && chameleonRgb) {
      return chameleonRgb;
    }
    return null;
  });

  function startSidebarResize(e: PointerEvent): void {
    if (sidebarMode !== 'expanded') return;
    const target = e.currentTarget as HTMLDivElement;
    target.setPointerCapture(e.pointerId);
    isResizingSidebar = true;
    const startX = e.clientX;
    const baseW = dragSidebarWidth ?? theme?.sidebarWidth ?? 232;

    const onMove = (ev: PointerEvent) => {
      const nextW = Math.round(Math.min(340, Math.max(188, baseW + (ev.clientX - startX))));
      if (nextW === dragSidebarWidth) return;
      dragSidebarWidth = nextW;
      void sidebarWidthSpring.set(nextW, { instant: true });
      // Preview native bounds immediately; persist the setting only once on pointerup.
      void window.aphrodite.previewSidebarWidth(nextW);
    };

    const onUp = () => {
      isResizingSidebar = false;
      const finalW = dragSidebarWidth;
      target.removeEventListener('pointermove', onMove);
      target.removeEventListener('pointerup', onUp);
      target.removeEventListener('pointercancel', onUp);
      if (finalW !== null) {
        void window.aphrodite.updateTheme({ sidebarWidth: finalW }).catch(() => {
          dragSidebarWidth = null;
        });
      }
    };

    target.addEventListener('pointermove', onMove);
    target.addEventListener('pointerup', onUp);
    target.addEventListener('pointercancel', onUp);
  }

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

  let geminiRequestSeq = 0;

  function clearGeminiAnswer(): void {
    geminiRequestSeq += 1;
    geminiBusy = false;
    geminiAnswer = '';
    geminiError = '';
  }

  async function askGeminiFromNewTab(prompt: string): Promise<void> {
    if (geminiBusy) return;
    const reqId = ++geminiRequestSeq;
    geminiBusy = true;
    geminiAnswer = '';
    geminiError = '';
    try {
      const answer = await window.aphrodite.askGemini(prompt);
      if (reqId !== geminiRequestSeq) return;
      geminiAnswer = answer;
    } catch (error) {
      if (reqId !== geminiRequestSeq) return;
      geminiError = error instanceof Error ? error.message : 'Gemini 답변을 불러오지 못했습니다.';
    } finally {
      if (reqId === geminiRequestSeq) {
        geminiBusy = false;
      }
    }
  }

  function executeNewTabSearch(searchMode: NewTabSearchMode): void {
    const val = newTabQuery.trim();
    if (!val) return;
    if (searchMode === 'gemini') {
      newTabQuery = '';
      void askGeminiFromNewTab(val);
      return;
    }
    clearGeminiAnswer();
    newTabQuery = '';
    const target = searchMode === 'google-ai' ? buildGoogleAiModeUrl(val) : val;
    void window.aphrodite.navigate(target, true);
  }

  function handleNewTabSearchKeydown(e: KeyboardEvent): void {
    if (matchesShortcut(e, googleAiShortcut)) {
      e.preventDefault();
      executeNewTabSearch('google-ai');
    } else if (matchesShortcut(e, geminiShortcut)) {
      e.preventDefault();
      executeNewTabSearch('gemini');
    }
  }

  function submitNewTabSearch(e: Event): void {
    e.preventDefault();
    executeNewTabSearch(newTabSearchMode);
  }

  $effect(() => {
    const preset = motionPreset;
    for (const spring of [sidebarWidthSpring, expandSpring, topBarSpring, padSpring]) {
      spring.stiffness = preset.stiffness;
      spring.damping = preset.damping;
    }
    pillY.stiffness = Math.min(0.68, preset.stiffness * 1.15);
    pillY.damping = preset.damping;
  });

  $effect(() => {
    if (!snapshot || !theme) return;
    if (
      !isResizingSidebar &&
      dragSidebarWidth !== null &&
      (sidebarMode !== 'expanded' || theme.sidebarWidth === dragSidebarWidth)
    ) {
      dragSidebarWidth = null;
    }
    const rawSidebarW =
      sidebarMode === 'expanded'
        ? (dragSidebarWidth ?? theme.sidebarWidth)
        : sidebarMode === 'mini'
          ? 52
          : 0;
    const targetW = isFullscreen ? 0 : rawSidebarW;
    const targetTopH = isFullscreen ? 0 : 40;
    const targetPad = isFullscreen ? 0 : theme.padding;

    if (sidebarMode === 'expanded') {
      lastOpenExpanded = true;
    } else if (sidebarMode === 'mini') {
      lastOpenExpanded = false;
    }
    const targetExpand =
      sidebarMode === 'expanded' ? 1 : sidebarMode === 'mini' ? 0 : lastOpenExpanded ? 1 : 0;

    if (!sidebarInitialized || motionReduced) {
      sidebarInitialized = true;
      void sidebarWidthSpring.set(targetW, { instant: true });
      void expandSpring.set(targetExpand, { instant: true });
      void topBarSpring.set(targetTopH, { instant: true });
      void padSpring.set(targetPad, { instant: true });
    } else {
      sidebarWidthSpring.target = targetW;
      expandSpring.target = targetExpand;
      topBarSpring.target = targetTopH;
      padSpring.target = targetPad;
    }
  });

  const tabOrderKey = $derived((snapshot?.tabs ?? []).map((tab) => tab.id).join('|'));

  $effect(() => {
    const activeId = snapshot?.activeTabId ?? null;
    const count = snapshot?.tabs.length ?? 0;
    void activeId;
    void count;
    // Reordering keeps both values above unchanged, but still moves the pill.
    void tabOrderKey;
    schedulePillSync();
  });

  const pillStretch = $derived.by(() => {
    const delta = Math.abs(pillY.target - pillY.current);
    const sy = 1 + Math.min(0.14, delta * 0.0022);
    const sx = 1 - Math.min(0.035, delta * 0.0006);
    return `scaleY(${sy}) scaleX(${sx})`;
  });

  const animatedSidebarW = $derived(Math.max(0, sidebarWidthSpring.current));
  const sidebarOpacity = $derived(Math.min(1, animatedSidebarW / 28));
  const animatedTopBarH = $derived(Math.max(0, Math.min(40, topBarSpring.current)));
  const topBarOpacity = $derived(Math.max(0, Math.min(1, animatedTopBarH / 26)));
  const animatedPad = $derived(Math.max(0, padSpring.current));

  // Continuous 2D spatial morph progress t in [0 (mini), 1 (expanded)]
  const t = $derived(expandSpring.current);
  const tc = $derived(Math.max(0, Math.min(1, t)));

  const expSidebarW = $derived(dragSidebarWidth ?? theme?.sidebarWidth ?? 232);
  const expInnerW = $derived(expSidebarW - 20);

  // Essentials 2D Grid (1x4 horizontal) <-> Vertical Stack (4x1)
  const essList = $derived(snapshot?.essentials ?? []);
  const essCount = $derived(essList.length);
  const essGap = 6;
  const expCols = 4;
  const expTileW = $derived((expInnerW - essGap * (expCols - 1)) / expCols);
  const expTileH = 38;
  const miniTileW = 36;
  const miniTileH = 36;
  const expRows = $derived(Math.ceil(essCount / expCols));
  const expStageH = $derived(
    essCount > 0 ? expRows * expTileH + (expRows - 1) * essGap : 0
  );
  const miniStageH = $derived(
    essCount > 0 ? essCount * miniTileH + (essCount - 1) * essGap : 0
  );
  const essStageH = $derived(Math.max(0, miniStageH + (expStageH - miniStageH) * t));

  // Unified row geometry (+ New Tab, Tab Rows, Active Tab Pill)
  const rowX = $derived(8 + (10 - 8) * t);
  const rowW = $derived(Math.max(32, 36 + (expInnerW - 36) * t));
  const labelOpacity = $derived(Math.max(0, Math.min(1, (tc - 0.25) / 0.55)));
  const actionsInteractive = $derived(tc > 0.6);

  // One style write per frame on the root; descendants consume CSS variables.
  // This keeps the sidebar morph from rewriting every row/title/divider style
  // attribute 60 times per second.
  const rootStyle = $derived(
    [
      `--glass-alpha: ${theme?.glassOpacity ?? 0.44}`,
      `--ease-spring: ${motionPreset.easing}`,
      `--rim-intensity: ${theme?.specularRim ?? 0.45}`,
      activeShellRgb ? `--shell-rgb: ${activeShellRgb}` : '',
      `--sidebar-w: ${animatedSidebarW}px`,
      `--sidebar-opacity: ${sidebarOpacity}`,
      `--topbar-h: ${animatedTopBarH}px`,
      `--topbar-opacity: ${topBarOpacity}`,
      `--address-bar-w: ${snapshot?.settings.addressBarWidth ?? 380}px`,
      `--pad: ${animatedPad}px`,
      `--row-x: ${rowX}px`,
      `--row-w: ${rowW}px`,
      `--label-opacity: ${labelOpacity}`,
      `--ess-stage-h: ${essStageH}px`
    ]
      .filter(Boolean)
      .join('; ')
  );

  function getEssentialStyle(index: number): string {
    const expX = 10 + (index % expCols) * (expTileW + essGap);
    const expY = Math.floor(index / expCols) * (expTileH + essGap);
    const miniX = 8;
    const miniY = index * (miniTileH + essGap);

    const x = miniX + (expX - miniX) * t;
    const y = miniY + (expY - miniY) * t;
    const w = Math.max(28, miniTileW + (expTileW - miniTileW) * t);
    const h = Math.max(28, miniTileH + (expTileH - miniTileH) * t);

    return `width: ${w}px; height: ${h}px; transform: translate3d(${x}px, ${y}px, 0);`;
  }

  const extensions = $derived(snapshot?.extensions ?? []);
  const isSettingsTabActive = $derived(
    Boolean(activeTab?.url && /^aphrodite:\/\/settings/i.test(activeTab.url))
  );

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

  function openEssentialClean(item: { id: string; url: string; title: string; favicon: string }): void {
    void window.aphrodite.openEssential({
      id: item.id,
      url: item.url,
      title: item.title,
      favicon: item.favicon
    });
  }

  let draggingTabId = $state<string | null>(null);
  let dragOverIndex = $state<number | null>(null);
  let suppressTabClick = false;

  function onTabDragStart(e: DragEvent, tabId: string): void {
    draggingTabId = tabId;
    dragOverIndex = null;
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', tabId);
    }
  }

  function onTabDragOver(e: DragEvent, index: number): void {
    if (!draggingTabId) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    if (dragOverIndex !== index) dragOverIndex = index;
  }

  function onTabDrop(e: DragEvent, index: number): void {
    e.preventDefault();
    const tabId = draggingTabId ?? e.dataTransfer?.getData('text/plain') ?? '';
    draggingTabId = null;
    dragOverIndex = null;
    suppressTabClick = true;
    setTimeout(() => {
      suppressTabClick = false;
    }, 60);
    if (tabId) void window.aphrodite.moveTab(tabId, index);
  }

  function onTabDragEnd(): void {
    draggingTabId = null;
    dragOverIndex = null;
    suppressTabClick = true;
    setTimeout(() => {
      suppressTabClick = false;
    }, 60);
  }

  const timeString = $derived(
    now.toLocaleTimeString('ko-KR', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    })
  );

  const dateString = $derived(
    now.toLocaleDateString('ko-KR', {
      month: 'long',
      day: 'numeric',
      weekday: 'long'
    })
  );
</script>

<div
  class="shell-root"
  data-theme={themeKey}
  data-solid={theme?.material === 'solid' ? 'true' : 'false'}
  data-pure={theme?.material === 'pure' ? 'true' : 'false'}
  data-animations={snapshot?.settings.interfaceAnimationsEnabled === false ? 'off' : 'on'}
  style={rootStyle}
>
  <BackgroundStage
    background={theme?.background ?? DEFAULT_BACKGROUND}
    paused={snapshot?.isGpuPaused ?? false}
    {effectiveDark}
  />

  <!-- Top Slim Bar (40px, collapses smoothly in fullscreen) -->
  <header
    class="top-bar"
    inert={isFullscreen}
    aria-hidden={isFullscreen}
    style={`height: var(--topbar-h); opacity: var(--topbar-opacity); transform: translateY(calc(var(--topbar-h) - 40px)); border-bottom-color: ${animatedTopBarH > 4 ? 'var(--pane-divider)' : 'transparent'}; overflow: hidden; pointer-events: ${isFullscreen ? 'none' : 'auto'};`}
  >
    <div class="top-left">
      <button
        class="icon-btn"
        title={`사이드바 (${toggleSidebarShortcut})`}
        onclick={() => window.aphrodite.cycleSidebarMode()}
      >
        {#if sidebarMode === 'compact'}
          <PanelLeft size={15} strokeWidth={1.5} />
        {:else}
          <PanelLeftClose size={15} strokeWidth={1.5} />
        {/if}
      </button>

      <div class="nav-group">
        <button
          class="icon-btn"
          title="뒤로"
          disabled={!activeTab?.canGoBack}
          onclick={() => window.aphrodite.goBack()}
        >
          <ChevronLeft size={15.5} strokeWidth={1.5} />
        </button>
        <button
          class="icon-btn"
          title="앞으로"
          disabled={!activeTab?.canGoForward}
          onclick={() => window.aphrodite.goForward()}
        >
          <ChevronRight size={15.5} strokeWidth={1.5} />
        </button>
        <button
          class="icon-btn reload-button"
          class:loading={showLoadingControl}
          title={activeTab?.isLoading
            ? `로딩 ${displayedLoadingPercent}% · 클릭하여 중지`
            : '새로고침'}
          aria-label={activeTab?.isLoading ? `로딩 ${displayedLoadingPercent}%, 중지` : '새로고침'}
          disabled={!activeTab}
          onclick={reloadActiveTab}
        >
          <span class="reload-morph">
            <span class:visible={!showLoadingControl} class="reload-icon" aria-hidden="true">
              <RotateCw size={17} strokeWidth={1.55} />
            </span>
            <span
              class:visible={showLoadingControl}
              class="loading-ring"
              role="progressbar"
              aria-label="페이지 로딩 진행률"
              aria-hidden={!showLoadingControl}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={displayedLoadingPercent}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <circle class="loading-track" cx="12" cy="12" r="9" pathLength="100" />
                <circle
                  class="loading-value"
                  cx="12"
                  cy="12"
                  r="9"
                  pathLength="100"
                  style={`stroke-dashoffset: ${100 - displayedLoadingPercent};`}
                />
              </svg>
            </span>
          </span>
        </button>
      </div>
    </div>

    <!-- Center Domain Capsule: pure text only -->
    <div class="top-center">
      {#if snapshot?.isIncognito}
        <span class="incognito-tag">시크릿</span>
      {/if}
      <button
        class="domain-pill no-drag"
        class:empty={!activeTab}
        class:detailed={snapshot?.settings.addressBarFormat !== 'domain'}
        title={activeTab
          ? `${activeTab.url} · 주소 이동 (${addressBarShortcut})`
          : `주소 입력 (${newTabShortcut})`}
        onclick={() => window.aphrodite.openOverlay(activeTab ? 'command-edit' : 'command-new')}
      >
        <span class="domain-text">
          {activeTab ? addressText : '주소 입력'}
        </span>
      </button>
    </div>

    <!-- Right Controls & Windows 11 Native Geometric Caption Buttons -->
    <div class="top-right">
      {#if (snapshot?.downloads.length ?? 0) > 0}
        <button
          class="icon-btn"
          title="다운로드"
          onclick={() => window.aphrodite.openOverlay('downloads')}
        >
          <Download size={14} strokeWidth={1.6} />
        </button>
      {/if}

      {#if activeTab && !isSettingsTabActive && Math.abs(activeTab.zoomFactor - 1) > 0.01}
        <button
          class="zoom-pill"
          title="배율 초기화 (100%)"
          onclick={() => window.aphrodite.setZoom('reset')}
        >
          {Math.round(activeTab.zoomFactor * 100)}%
        </button>
      {/if}

      {#if extensions.length > 0}
        <div class="ext-tray">
          {#each extensions as ext (ext.id)}
            <button
              class="icon-btn"
              title={ext.name}
              onclick={(e) => activateExt(e, ext.id, 'click')}
              oncontextmenu={(e) => {
                e.preventDefault();
                activateExt(e, ext.id, 'contextmenu');
              }}
            >
              {#if ext.iconDataUrl}
                <img src={ext.iconDataUrl} alt="" width="15" height="15" class="ext-tray-img" />
              {:else}
                <span class="ext-fallback">{ext.name.slice(0, 1).toUpperCase()}</span>
              {/if}
            </button>
          {/each}
        </div>
      {/if}

      <button
        class="icon-btn"
        title="메뉴 및 설정"
        onclick={() => window.aphrodite.openOverlay('quick-settings')}
      >
        <SlidersHorizontal size={14} strokeWidth={1.5} />
      </button>

      <div class="caption-group">
        <button
          class="caption-btn"
          title="최소화"
          onclick={() => window.aphrodite.minimizeWindow()}
        >
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
            <line x1="0" y1="5" x2="10" y2="5" stroke="currentColor" stroke-width="1" />
          </svg>
        </button>
        <button
          class="caption-btn"
          title={snapshot?.isMaximized ? '이전 크기로' : '최대화'}
          onclick={() => window.aphrodite.toggleMaximizeWindow()}
        >
          {#if snapshot?.isMaximized}
            <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
              <rect x="0.5" y="2.5" width="7" height="7" fill="none" stroke="currentColor" stroke-width="1" />
              <polyline points="2.5,2.5 2.5,0.5 9.5,0.5 9.5,7.5 7.5,7.5" fill="none" stroke="currentColor" stroke-width="1" />
            </svg>
          {:else}
            <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
              <rect x="0.5" y="0.5" width="9" height="9" fill="none" stroke="currentColor" stroke-width="1" />
            </svg>
          {/if}
        </button>
        <button
          class="caption-btn close"
          title="닫기"
          onclick={() => window.aphrodite.closeWindow()}
        >
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
            <line x1="1" y1="1" x2="9" y2="9" stroke="currentColor" stroke-width="1" />
            <line x1="9" y1="1" x2="1" y2="9" stroke="currentColor" stroke-width="1" />
          </svg>
        </button>
      </div>
    </div>
  </header>

  <!-- Main Workspace -->
  <div class="workspace">
    <!-- Single Unified Morphing Sidebar -->
    <aside
      class="sidebar"
      inert={sidebarMode === 'compact' || isFullscreen}
      aria-hidden={sidebarMode === 'compact' || isFullscreen}
      style={`width: var(--sidebar-w); opacity: var(--sidebar-opacity); border-right-color: ${animatedSidebarW < 2 ? 'transparent' : 'var(--pane-divider)'}; pointer-events: ${sidebarMode === 'compact' ? 'none' : 'auto'};`}
    >
      <div class="sidebar-content">
        {#if essentialsEnabled && essCount > 0}
          <section
            class="essentials-stage"
            aria-label="고정 사이트"
            style={`height: var(--ess-stage-h);`}
          >
            {#each essList as item, idx (item.id)}
              <button
                class="essential-tile"
                class:active={isEssentialActive(item.url)}
                style={getEssentialStyle(idx)}
                title={item.title}
                onclick={() => openEssentialClean(item)}
                oncontextmenu={(e) => {
                  e.preventDefault();
                  void window.aphrodite.showEssentialContextMenu(item.id);
                }}
              >
                <span class="tile-glyph">
                  <FaviconBadge src={item.favicon} url={item.url} title={item.title} size={17} />
                </span>
              </button>
            {/each}
          </section>

          <div class="sidebar-divider"></div>
        {/if}

        <button
          class="new-tab-row"
          title={`새 탭 (${newTabShortcut})`}
          onclick={() => window.aphrodite.openOverlay('command-new')}
        >
          <span class="row-icon-slot">
            <Plus size={14.5} strokeWidth={1.5} />
          </span>
          <span class="row-label">새 탭</span>
        </button>

        {#if (snapshot?.tabs.length ?? 0) > 0}
          <div class="sidebar-divider"></div>
        {/if}

        <div class="tab-list thin-scroll">
          {#if activeTab && (snapshot?.tabs.length ?? 0) > 0}
            <div
              class="active-tab-pill"
              style={`left: var(--row-x); width: var(--row-w); transform: translateY(${pillY.current}px) ${pillStretch};`}
            ></div>
          {/if}

          {#each snapshot?.tabs ?? [] as tab, idx (tab.id)}
            <div
              use:trackTabRow={tab.id}
              class="tab-row"
              class:active={tab.id === snapshot?.activeTabId}
              class:sleeping={tab.isSleeping}
              class:dragging={draggingTabId === tab.id}
              class:drop-target={dragOverIndex === idx && draggingTabId !== tab.id}
              draggable="true"
              role="button"
              tabindex="0"
              title={tab.title}
              onclick={() => {
                if (!suppressTabClick) window.aphrodite.switchTab(tab.id);
              }}
              onkeydown={(e) => {
                if (e.target !== e.currentTarget) return;
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  void window.aphrodite.switchTab(tab.id);
                }
              }}
              onauxclick={(e) => {
                if (e.button === 1) {
                  e.preventDefault();
                  e.stopPropagation();
                  void window.aphrodite.closeTab(tab.id);
                }
              }}
              ondragstart={(e) => onTabDragStart(e, tab.id)}
              ondragover={(e) => onTabDragOver(e, idx)}
              ondrop={(e) => onTabDrop(e, idx)}
              ondragend={onTabDragEnd}
              oncontextmenu={(e) => {
                e.preventDefault();
                void window.aphrodite.showTabContextMenu(tab.id);
              }}
            >
              <span class="row-icon-slot">
                <FaviconBadge src={tab.favicon} url={tab.url} title={tab.title} size={15} />
              </span>

              <span class="tab-title">
                {tab.title}
              </span>

              <div
                class="tab-actions"
                inert={!actionsInteractive}
                style={`pointer-events: ${actionsInteractive ? 'auto' : 'none'};`}
              >
                {#if tab.isAudioPlaying || tab.isMuted}
                  <button
                    class="mini-action visible"
                    title={tab.isMuted ? '음소거 해제' : '음소거'}
                    onclick={(e) => {
                      e.stopPropagation();
                      window.aphrodite.toggleMuteTab(tab.id);
                    }}
                  >
                    {#if tab.isMuted}
                      <VolumeX size={12.5} strokeWidth={1.6} />
                    {:else}
                      <Volume2 size={12.5} strokeWidth={1.6} />
                    {/if}
                  </button>
                {/if}

                <button
                  class="mini-action"
                  class:visible={snapshot?.settings.alwaysShowTabCloseButtons}
                  title="닫기"
                  onclick={(e) => {
                    e.stopPropagation();
                    window.aphrodite.closeTab(tab.id);
                  }}
                >
                  <X size={12.5} strokeWidth={1.6} />
                </button>
              </div>
            </div>
          {/each}
        </div>
      </div>

      {#if sidebarMode === 'expanded'}
        <div
          class="sidebar-resizer"
          class:dragging={isResizingSidebar}
          role="separator"
          aria-orientation="vertical"
          onpointerdown={startSidebarResize}
        ></div>
      {/if}
    </aside>

    {#if sidebarMode === 'compact' && !isFullscreen}
      <div
        class="hover-hotzone"
        role="presentation"
        onmouseenter={() => window.aphrodite.openOverlay('hover-sidebar')}
      ></div>
    {/if}

    <!-- Main Canvas: Always draw clear viewport stage boundary -->
    <main class="viewport-frame">
      <div
        class="viewport-stage"
        class:empty={!activeTab}
        class:pure-canvas={!activeTab &&
          !showEmptyClock &&
          !showNewTabSearch &&
          !showNewTabShortcuts &&
          (snapshot?.isIncognito || snapshot?.settings.onboardingCompleted)}
        class:flush={animatedPad < 0.5}
        style={`border-radius: ${animatedPad > 0.5 ? (theme?.borderRadius ?? 14) : 0}px;`}
      >
        {#if !activeTab && snapshot && theme && !snapshot.isIncognito && !snapshot.settings.onboardingCompleted}
          <div class="welcome-showcase">
            <div class="welcome-card">
              <div class="welcome-head">
                <h1 class="welcome-title">Aphrodite</h1>
                <p class="welcome-sub">가볍고 투명한 세로탭 브라우저 구성을 선택해 주세요.</p>
              </div>

              <div class="welcome-section">
                <div class="welcome-label">화면 모드</div>
                <SegmentedControl
                  options={COLOR_SCHEMES}
                  value={theme.colorScheme}
                  onchange={(id) => window.aphrodite.updateTheme({ colorScheme: id })}
                />
              </div>

              <div class="welcome-section">
                <div class="welcome-label">창 재질</div>
                <div class="welcome-chips">
                  {#each welcomeMaterials as mat (mat.id)}
                    <button
                      class="welcome-chip"
                      class:active={theme.material === mat.id}
                      onclick={() => window.aphrodite.updateTheme({ material: mat.id })}
                    >
                      {mat.label}
                    </button>
                  {/each}
                </div>
              </div>

              <div class="welcome-section">
                <div class="welcome-label">사이드바</div>
                <SegmentedControl
                  options={SIDEBAR_MODES}
                  value={snapshot.settings.sidebarMode}
                  onchange={(id) => window.aphrodite.setSidebarMode(id)}
                />
              </div>

              <button
                class="welcome-start"
                onclick={() => window.aphrodite.updateSettings({ onboardingCompleted: true })}
              >
                시작하기
              </button>
            </div>
          </div>
        {:else if !activeTab && (showEmptyClock || showNewTabSearch || showNewTabShortcuts)}
          <div class="empty-showcase">
            {#if showEmptyClock}
              <div class="showcase-clock">
                <div class="clock-time">{timeString}</div>
                <div class="clock-date">{dateString}</div>
              </div>
            {/if}

            {#if showNewTabSearch}
              <div class="newtab-search-area">
                <div class="newtab-search-modes">
                  <SegmentedControl
                    options={NEW_TAB_SEARCH_MODES}
                    value={newTabSearchMode}
                    onchange={(id) => (newTabSearchMode = id)}
                  />
                </div>
                <form
                  class="newtab-search"
                  onsubmit={submitNewTabSearch}
                  title={snapshot?.settings.searchTooltipsEnabled
                    ? `Enter 선택 모드 · ${googleAiShortcut} Google AI · ${geminiShortcut} Gemini`
                    : undefined}
                >
                  {#if newTabSearchMode === 'search'}
                    <Search size={14} strokeWidth={1.6} class="newtab-search-icon" />
                  {:else}
                    <Sparkles size={14} strokeWidth={1.6} class="newtab-search-icon" />
                  {/if}
                  <input
                    bind:value={newTabQuery}
                    type="text"
                    class="newtab-search-input"
                    placeholder={newTabSearchPlaceholder}
                    aria-label={newTabSearchPlaceholder}
                    spellcheck="false"
                    onkeydown={handleNewTabSearchKeydown}
                  />
                </form>
                <GeminiAnswer
                  busy={geminiBusy}
                  answer={geminiAnswer}
                  error={geminiError}
                  onclose={clearGeminiAnswer}
                />
              </div>
            {/if}

            {#if showNewTabShortcuts && essCount > 0}
              <div class="newtab-shortcuts">
                {#each essList as item (item.id)}
                  <button
                    class="newtab-tile"
                    title={item.title}
                    onclick={() => openEssentialClean(item)}
                  >
                    <span class="newtab-tile-icon">
                      <FaviconBadge src={item.favicon} url={item.url} title={item.title} size={18} />
                    </span>
                    <span class="newtab-tile-label">{item.title}</span>
                  </button>
                {/each}
              </div>
            {/if}
          </div>
        {/if}
      </div>
    </main>
  </div>
</div>

<style>
  .shell-root {
    position: relative;
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: column;
    background: var(--shell-bg);
    color: var(--ink-1);
    transition: background 360ms ease, color 180ms ease;
  }

  .top-bar {
    position: relative;
    z-index: 1;
    height: 40px;
    padding: 0 10px;
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    align-items: center;
    border-bottom: 1px solid var(--pane-divider);
    -webkit-app-region: drag;
    flex-shrink: 0;
  }

  .no-drag,
  .top-bar button {
    -webkit-app-region: no-drag;
  }

  .top-left {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .nav-group {
    display: flex;
    align-items: center;
    gap: 1px;
  }

  .top-center {
    display: flex;
    justify-content: center;
    align-items: center;
    gap: 8px;
  }

  .incognito-tag {
    height: 21px;
    padding: 0 8px;
    border-radius: 999px;
    background: var(--chip-active);
    color: var(--ink-1);
    font-size: 11px;
    font-weight: 500;
    display: grid;
    place-items: center;
  }

  .domain-pill {
    width: min(var(--address-bar-w, 380px), 48vw);
    height: 27px;
    min-width: 180px;
    max-width: none;
    padding: 0 16px;
    border-radius: 999px;
    border: none;
    background: var(--capsule-bg);
    box-shadow: var(--capsule-shadow);
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition:
      background 140ms ease,
      box-shadow 140ms ease,
      transform 280ms var(--ease-spring);
  }

  .domain-pill:hover {
    background: var(--capsule-hover);
    transform: scale(1.02);
  }

  .domain-pill:active {
    transform: scale(0.955);
    transition: transform 55ms var(--ease-press);
  }

  .domain-text {
    font-size: 12.5px;
    font-weight: 500;
    letter-spacing: -0.01em;
    color: var(--ink-1);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .domain-pill.empty .domain-text {
    color: var(--ink-3);
    font-weight: 400;
  }

  .domain-pill.detailed {
    justify-content: flex-start;
  }

  .domain-pill.detailed .domain-text {
    width: 100%;
    text-align: left;
  }

  .top-right {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 6px;
  }

  .ext-tray {
    display: flex;
    align-items: center;
    gap: 2px;
  }

  .ext-tray-img {
    border-radius: 4px;
    display: block;
  }

  .ext-fallback {
    font-size: 11px;
    font-weight: 600;
  }

  .zoom-pill {
    height: 22px;
    padding: 0 8px;
    border-radius: 999px;
    border: none;
    background: var(--capsule-bg);
    color: var(--ink-2);
    font-size: 11px;
    font-weight: 500;
    cursor: pointer;
    transition: background 120ms ease, color 120ms ease;
  }

  .zoom-pill:hover {
    background: var(--capsule-hover);
    color: var(--ink-1);
  }

  .caption-group {
    display: flex;
    align-items: center;
    gap: 2px;
  }

  .icon-btn {
    width: 28px;
    height: 28px;
    padding: 0;
    flex: 0 0 28px;
    border-radius: 8px;
    border: none;
    background: transparent;
    color: var(--ink-2);
    opacity: 0.72;
    display: grid;
    place-items: center;
    cursor: pointer;
    transition:
      background 120ms ease,
      color 120ms ease,
      opacity 120ms ease,
      transform 260ms var(--ease-spring);
  }

  .icon-btn:hover:not(:disabled) {
    background: var(--row-hover);
    color: var(--ink-1);
    opacity: 1;
  }

  .icon-btn:active:not(:disabled) {
    transform: scale(0.89);
    transition: transform 50ms var(--ease-press);
  }

  .icon-btn:disabled {
    opacity: 0.24;
    cursor: default;
  }

  .caption-btn {
    width: 32px;
    height: 26px;
    padding: 0;
    flex: 0 0 32px;
    border-radius: 6px;
    border: none;
    background: transparent;
    color: var(--ink-2);
    display: grid;
    place-items: center;
    cursor: pointer;
    transition:
      background 110ms ease,
      color 110ms ease,
      transform 240ms var(--ease-spring);
  }

  .caption-btn:hover {
    background: var(--row-hover);
    color: var(--ink-1);
  }

  .caption-btn:active {
    transform: scale(0.91);
    transition: transform 50ms var(--ease-press);
  }

  .caption-btn.close:hover {
    background: rgba(220, 38, 38, 0.86);
    color: #fff;
  }

  .workspace {
    position: relative;
    z-index: 1;
    flex: 1;
    display: flex;
    min-height: 0;
  }

  .sidebar {
    position: relative;
    flex-shrink: 0;
    overflow: hidden;
    border-right: 1px solid var(--pane-divider);
    contain: layout paint;
  }

  .sidebar-resizer {
    position: absolute;
    top: 0;
    right: 0;
    bottom: 0;
    width: 5px;
    cursor: col-resize;
    z-index: 5;
    transition: background 140ms ease;
  }

  .sidebar-resizer:hover,
  .sidebar-resizer.dragging {
    background: var(--accent-soft);
  }

  .sidebar-content {
    width: max(52px, var(--sidebar-w));
    height: 100%;
    display: flex;
    flex-direction: column;
    padding: 8px 0 10px;
    gap: 6px;
  }

  .essentials-stage {
    position: relative;
    width: 100%;
    flex-shrink: 0;
  }

  .essential-tile {
    position: absolute;
    top: 0;
    left: 0;
    padding: 0;
    border-radius: 11px;
    border: none;
    background: var(--tile-bg);
    display: grid;
    place-items: center;
    cursor: pointer;
    transition:
      background 120ms ease,
      box-shadow 120ms ease,
      scale 280ms var(--ease-spring);
  }

  .essential-tile:hover {
    background: var(--tile-hover);
    scale: 1.04;
  }

  .essential-tile:active {
    scale: 0.88;
    transition: scale 55ms var(--ease-press);
  }

  .essential-tile.active {
    background: var(--capsule-bg);
    box-shadow: var(--capsule-shadow);
  }

  .tile-glyph {
    display: grid;
    place-items: center;
    pointer-events: none;
  }

  .new-tab-row {
    height: 36px;
    margin-left: var(--row-x);
    width: var(--row-w);
    padding: 0;
    overflow: hidden;
    border-radius: 10px;
    border: none;
    background: transparent;
    color: var(--ink-2);
    display: flex;
    align-items: center;
    font-size: 12.5px;
    font-weight: 450;
    cursor: pointer;
    flex-shrink: 0;
    transition:
      background 120ms ease,
      color 120ms ease,
      transform 260ms var(--ease-spring);
  }

  .new-tab-row:hover {
    background: var(--row-hover);
    color: var(--ink-1);
  }

  .new-tab-row:active {
    transform: scale(0.96);
    transition: transform 55ms var(--ease-press);
  }

  .row-icon-slot {
    width: 36px;
    height: 36px;
    flex-shrink: 0;
    display: grid;
    place-items: center;
  }

  .row-label {
    opacity: var(--label-opacity);
    white-space: nowrap;
    overflow: hidden;
  }

  .sidebar-divider {
    height: 1px;
    background: var(--divider-bg);
    margin: 2px 0;
    margin-left: var(--row-x);
    width: var(--row-w);
    flex-shrink: 0;
  }

  .tab-list {
    position: relative;
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 3px;
    overflow-y: auto;
    overflow-x: hidden;
    min-height: 0;
  }

  .active-tab-pill {
    position: absolute;
    top: 0;
    height: 36px;
    border-radius: 10px;
    background: var(--capsule-bg);
    box-shadow: var(--capsule-shadow);
    pointer-events: none;
    z-index: 0;
    will-change: transform;
  }

  .tab-row {
    position: relative;
    z-index: 1;
    height: 36px;
    margin-left: var(--row-x);
    width: var(--row-w);
    padding: 0;
    overflow: hidden;
    border-radius: 10px;
    display: flex;
    align-items: center;
    cursor: pointer;
    flex-shrink: 0;
    background: transparent;
    transition:
      background 120ms ease,
      transform 260ms var(--ease-spring);
  }

  .tab-row:not(.active):hover {
    background: var(--row-hover);
  }

  .tab-row.sleeping .row-icon-slot,
  .tab-row.sleeping .tab-title {
    opacity: 0.52;
  }

  .tab-row.dragging {
    opacity: 0.45;
  }

  .tab-row.drop-target {
    box-shadow: inset 0 2px 0 var(--accent-soft);
  }

  .tab-row:active {
    transform: scale(0.965);
    transition: transform 55ms var(--ease-press);
  }

  .tab-title {
    flex: 1;
    opacity: var(--label-opacity);
    font-size: 12.5px;
    font-weight: 450;
    color: var(--ink-1);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .tab-actions {
    display: flex;
    opacity: var(--label-opacity);
    align-items: center;
    gap: 2px;
    padding-right: 6px;
    flex-shrink: 0;
  }

  .mini-action {
    width: 20px;
    height: 20px;
    padding: 0;
    flex: 0 0 20px;
    border-radius: 6px;
    border: none;
    background: transparent;
    color: var(--ink-2);
    display: grid;
    place-items: center;
    cursor: pointer;
    opacity: 0;
    transition:
      opacity 100ms ease,
      background 100ms ease,
      color 100ms ease,
      transform 240ms var(--ease-spring);
  }

  .tab-row:hover .mini-action,
  .tab-row:focus-within .mini-action,
  .mini-action.visible {
    opacity: 1;
  }

  .mini-action:hover {
    background: var(--chip-active);
    color: var(--ink-1);
  }

  .tab-row:has(.mini-action:hover):active {
    transform: none;
  }

  .tab-row:focus-visible {
    outline-offset: -2px;
  }

  .mini-action :global(svg),
  .icon-btn :global(svg),
  .caption-btn :global(svg) {
    display: block;
  }

  .mini-action:active {
    transform: scale(0.84);
    transition: transform 50ms var(--ease-press);
  }

  .hover-hotzone {
    position: fixed;
    top: 40px;
    left: 0;
    bottom: 0;
    width: 6px;
    z-index: 20;
  }

  .viewport-frame {
    flex: 1;
    display: flex;
    min-width: 0;
    min-height: 0;
    padding: var(--pad);
    position: relative;
  }

  .viewport-stage {
    flex: 1;
    display: flex;
    min-width: 0;
    min-height: 0;
    box-shadow:
      0 0 0 1px var(--stage-border),
      0 8px 24px rgba(0, 0, 0, 0.18);
    transition: background 180ms ease;
  }

  .welcome-showcase {
    flex: 1;
    display: grid;
    place-items: center;
    padding: 24px;
  }

  .welcome-card {
    width: min(390px, calc(100% - 24px));
    padding: 26px 24px 22px;
    border-radius: 18px;
    background: var(--modal-bg);
    backdrop-filter: blur(28px) saturate(135%);
    border: 1px solid var(--modal-border);
    box-shadow: var(--modal-shadow);
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .welcome-head {
    display: flex;
    flex-direction: column;
    gap: 5px;
    text-align: center;
  }

  .welcome-title {
    margin: 0;
    font-size: 22px;
    font-weight: 600;
    letter-spacing: -0.025em;
    color: var(--ink-1);
  }

  .welcome-sub {
    margin: 0;
    font-size: 12.5px;
    color: var(--ink-2);
  }

  .welcome-section {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .welcome-label {
    font-size: 11.5px;
    font-weight: 500;
    color: var(--ink-2);
  }

  .welcome-chips {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 4px;
    padding: 3px;
    border-radius: 10px;
    background: var(--chip-bg);
  }

  .welcome-chip {
    height: 28px;
    padding: 0 6px;
    border: none;
    border-radius: 7px;
    background: transparent;
    color: var(--ink-2);
    font-size: 11.5px;
    font-weight: 500;
    cursor: pointer;
    transition:
      background 120ms ease,
      color 120ms ease,
      transform 220ms var(--ease-spring);
  }

  .welcome-chip:hover {
    color: var(--ink-1);
  }

  .welcome-chip.active {
    background: var(--chip-active);
    color: var(--ink-1);
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.08);
  }

  .welcome-chip:active {
    transform: scale(0.95);
  }

  .welcome-start {
    height: 36px;
    margin-top: 2px;
    border: none;
    border-radius: 10px;
    background: var(--accent);
    color: var(--accent-fg);
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    transition: opacity 120ms ease, transform 240ms var(--ease-spring);
  }

  .welcome-start:hover {
    opacity: 0.92;
  }

  .welcome-start:active {
    transform: scale(0.97);
    transition: transform 55ms var(--ease-press);
  }

  .viewport-stage.flush {
    box-shadow: none;
  }

  .viewport-stage.empty {
    background: var(--stage-empty-bg);
  }

  .viewport-stage.empty.pure-canvas {
    background: transparent;
  }

  .empty-showcase {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 24px 24px 6vh;
    gap: 22px;
  }

  .showcase-clock {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
  }

  .clock-time {
    font-size: clamp(54px, 7.5vw, 80px);
    font-weight: 200;
    letter-spacing: -0.04em;
    line-height: 1;
    color: var(--ink-1);
    opacity: 0.9;
  }

  .clock-date {
    font-size: 13px;
    font-weight: 450;
    color: var(--ink-2);
  }

  .newtab-search-area {
    width: min(460px, calc(100% - 32px));
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .newtab-search-modes {
    align-self: center;
    width: min(360px, 100%);
  }

  .newtab-search-modes :global(.seg-track) {
    width: 100%;
  }

  .newtab-search {
    width: 100%;
    height: 42px;
    padding: 0 16px;
    border-radius: 999px;
    background: var(--capsule-bg);
    box-shadow: var(--capsule-shadow);
    border: 1px solid var(--pane-divider);
    display: flex;
    align-items: center;
    gap: 10px;
    transition:
      background 150ms ease,
      box-shadow 150ms ease,
      transform 260ms var(--ease-spring);
  }

  .newtab-search:focus-within {
    background: var(--capsule-hover);
    transform: scale(1.015);
  }

  :global(.newtab-search-icon) {
    color: var(--ink-3);
    flex-shrink: 0;
  }

  .newtab-search-input {
    flex: 1;
    border: none;
    outline: none;
    background: transparent;
    font-size: 13.5px;
    color: var(--ink-1);
  }

  .newtab-search-input::placeholder {
    color: var(--ink-3);
  }

  .newtab-shortcuts {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 12px;
    max-width: 480px;
  }

  .newtab-tile {
    width: 68px;
    padding: 10px 6px 8px;
    border-radius: 14px;
    border: none;
    background: var(--tile-bg);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 7px;
    cursor: pointer;
    transition:
      background 130ms ease,
      transform 260ms var(--ease-spring);
  }

  .newtab-tile:hover {
    background: var(--tile-hover);
    transform: translateY(-2px);
  }

  .newtab-tile:active {
    transform: scale(0.92);
    transition: transform 55ms var(--ease-press);
  }

  .newtab-tile-icon {
    width: 34px;
    height: 34px;
    border-radius: 10px;
    background: var(--capsule-bg);
    box-shadow: var(--capsule-shadow);
    display: grid;
    place-items: center;
  }

  .newtab-tile-label {
    max-width: 100%;
    font-size: 11px;
    color: var(--ink-2);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .reload-morph {
    position: relative;
    width: 22px;
    height: 22px;
    display: grid;
    place-items: center;
  }

  .reload-icon,
  .loading-ring {
    grid-area: 1 / 1;
    width: 22px;
    height: 22px;
    display: grid;
    place-items: center;
    opacity: 0;
    pointer-events: none;
    transition:
      opacity 180ms ease,
      transform 360ms var(--ease-spring),
      filter 220ms ease;
  }

  .reload-icon {
    color: var(--ink-2);
    filter: blur(2px);
    transform: rotate(-75deg) scale(0.62);
  }

  .reload-icon.visible {
    opacity: 1;
    filter: blur(0);
    transform: rotate(0deg) scale(1);
  }

  .loading-ring {
    position: relative;
    color: var(--ink-1);
    filter: blur(2px);
    transform: rotate(55deg) scale(0.68);
  }

  .loading-ring.visible {
    opacity: 1;
    filter: blur(0);
    transform: rotate(0deg) scale(1);
  }

  .loading-ring > svg {
    position: absolute;
    inset: 0;
    width: 22px;
    height: 22px;
    transform: rotate(-90deg);
  }

  .loading-track,
  .loading-value {
    fill: none;
    stroke-width: 1.8;
  }

  .loading-track {
    stroke: currentColor;
    opacity: 0.18;
  }

  .loading-value {
    stroke: currentColor;
    stroke-linecap: round;
    stroke-dasharray: 100;
    transition: stroke-dashoffset 260ms var(--ease-out-quint);
  }

  .icon-btn.loading {
    opacity: 1;
  }

  .shell-root[data-animations='off'] *,
  .shell-root[data-animations='off'] *::before,
  .shell-root[data-animations='off'] *::after {
    animation-duration: 0.01ms !important;
    transition-duration: 0.01ms !important;
  }
</style>
