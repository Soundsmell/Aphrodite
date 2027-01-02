<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { Spring } from 'svelte/motion';
  import type { TransitionConfig } from 'svelte/transition';
  import {
    Bookmark,
    ChevronLeft,
    ChevronRight,
    Download,
    EyeOff,
    FolderOpen,
    Globe,
    KeyRound,
    Layers,
    Lock,
    Maximize2,
    Minimize2,
    Minus,
    Palette,
    Plus,
    Power,
    RotateCw,
    Search,
    Settings,
    ShieldCheck,
    Sparkles,
    Star,
    X
  } from 'lucide-svelte';
  import { getUiCopy } from '@shared/i18n';
  import { DEFAULT_SHORTCUT_BINDINGS, type BrowserSnapshot } from '@shared/types/settings';
  import { matchesShortcut } from '@shared/utils/shortcuts';
  import { MOTION_PRESETS } from '@shared/utils/motion';
  import {
    buildGoogleAiModeUrl,
    extractDisplayDomain,
    isInternalSettingsUrl
  } from '@shared/utils/url';
  import FaviconBadge from '../components/FaviconBadge.svelte';
  import GlassColorPicker from '../components/GlassColorPicker.svelte';
  import SegmentedControl from '../components/SegmentedControl.svelte';
  import SettingsModal from '../settings/SettingsModal.svelte';
  import {
    ACCENT_SWATCHES,
    buildAccentCssVars,
    getStudioOptions
  } from '../components/studioOptions';
  import {
    backdropFade,
    commandIn,
    commandOut,
    createSpringEasing,
    modalIn,
    modalOut,
    popoverIn,
    popoverOut
  } from '../transitions/spring';
  import { isMotionReduced } from '../utils/motion';

  const isDockSurface =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('surface') === 'dock';

  const DOCK_CAPSULE_PAD_Y = 4;
  const DOCK_SLOT_STRIDE = 48;
  const DOCK_SLOT_HALF = DOCK_SLOT_STRIDE / 2;
  const DOCK_PILL_HEIGHT = 48;
  const DOCK_PILL_HALF = DOCK_PILL_HEIGHT / 2;
  const springNotch = createSpringEasing(0.86, 14, 3);

  const springPreview = createSpringEasing(0.86, 16, 4);

  function easeOutDock(t: number): number {
    const f = 1 - t;
    return 1 - f * f * f;
  }

  function easeInOutNotch(t: number): number {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  function dockMotionDuration(duration: number, node?: Element): number {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const animationsDisabled = Boolean(node?.closest?.('[data-animations="off"]'));
    return reduced || animationsDisabled || document.hidden ? 0 : duration;
  }

  function previewCardIn(
    node: Element,
    { fromX = -20 }: { fromX?: number } = {}
  ): TransitionConfig {
    return {
      duration: dockMotionDuration(240, node),
      css: (t) => {
        const s = springPreview(t);
        const o = t >= 0.25 ? 1 : easeOutDock(Math.max(0, t / 0.25));
        const x = (1 - s) * fromX;
        const sx = 0.86 + 0.14 * s;
        const sy = 0.90 + 0.10 * s;
        return `opacity: ${o}; transform: translate3d(${x}px, -50%, 0) scale(${sx}, ${sy});`;
      }
    };
  }

  function previewCardOut(
    node: Element,
    { fromX = -20 }: { fromX?: number } = {}
  ): TransitionConfig {
    return {
      duration: dockMotionDuration(170, node),
      css: (t) => {
        const e = easeOutDock(t);
        const x = (1 - e) * fromX;
        const sx = 0.86 + 0.14 * e;
        const sy = 0.90 + 0.10 * e;
        return `opacity: ${e}; transform: translate3d(${x}px, -50%, 0) scale(${sx}, ${sy});`;
      }
    };
  }

  function notchIn(node: Element): TransitionConfig {
    return {
      duration: dockMotionDuration(320, node),
      css: (t) => {
        const s = springNotch(t);
        const y = (1 - s) * -100;
        const o = t >= 0.2 ? 1 : easeOutDock(Math.max(0, t / 0.2));
        return `opacity: ${o}; transform: translate3d(0, ${y}%, 0);`;
      }
    };
  }

  function notchOut(node: Element): TransitionConfig {
    if (mode !== 'none') {
      return { duration: 0 };
    }
    return {
      duration: dockMotionDuration(220, node),
      css: (t) => {
        const e = easeInOutNotch(t);
        const y = (1 - e) * -100;
        return `opacity: ${e}; transform: translate3d(0, ${y}%, 0);`;
      }
    };
  }

  function cornerNotchIn(node: Element): TransitionConfig {
    return {
      duration: dockMotionDuration(320, node),
      css: (t) => {
        const s = springNotch(t);
        const o = t >= 0.2 ? 1 : easeOutDock(Math.max(0, t / 0.2));
        const x = (1 - s) * 45;
        const y = (1 - s) * -45;
        const scale = 0.35 + 0.65 * s;
        return `opacity: ${o}; transform: translate3d(${x}%, ${y}%, 0) scale(${scale}, ${scale});`;
      }
    };
  }

  function cornerNotchOut(node: Element): TransitionConfig {
    if (mode !== 'none') {
      return { duration: 0 };
    }
    return {
      duration: dockMotionDuration(210, node),
      css: (t) => {
        const e = easeInOutNotch(t);
        const x = (1 - e) * 45;
        const y = (1 - e) * -45;
        const scale = 0.35 + 0.65 * e;
        return `opacity: ${e}; transform: translate3d(${x}%, ${y}%, 0) scale(${scale}, ${scale});`;
      }
    };
  }

  interface HoveredDockItem {
    kind: 'plus' | 'essential' | 'tab';
    id: string;
    index: number;
  }

  let snapshot = $state<BrowserSnapshot | null>(null);
  let commandValue = $state('');
  let commandInput = $state<HTMLInputElement | null>(null);
  let selectedCmdIdx = $state(-1);
  let selectedDeviceId = $state<string | null>(null);
  let remoteSuggestions = $state<string[]>([]);
  let viewportHeight = $state(typeof window !== 'undefined' ? window.innerHeight : 900);

  const PREVIEW_CACHE_CAP = 24;
  let dockCapsuleEl = $state<HTMLDivElement | null>(null);
  let dockTabScrollTop = $state(0);
  let hoveredDockItem = $state<HoveredDockItem | null>(null);
  let previewThumbSrc = $state<string | null>(null);
  const previewCache = new Map<string, string>();
  let previewReqId = 0;
  const previewY = new Spring(450, {
    stiffness: 0.30,
    damping: 0.76,
    precision: 0.15
  });
  let pillInitialized = false;
  const pillY = new Spring(DOCK_CAPSULE_PAD_Y + DOCK_SLOT_HALF, {
    stiffness: 0.22,
    damping: 0.68,
    precision: 0.15
  });
  const pillDy = $derived(pillY.target - pillY.current);
  const pillScaleY = $derived(1 + Math.min(0.34, Math.abs(pillDy) * 0.018));
  const pillScaleX = $derived(1 - Math.min(0.06, Math.abs(pillDy) * 0.003));

  let suggestTimer: ReturnType<typeof setTimeout> | null = null;
  let suggestReqId = 0;
  let notchLeaveTimer: ReturnType<typeof setTimeout> | null = null;
  let isWindowDragging = false;
  let windowDragTimer: ReturnType<typeof setTimeout> | null = null;

  const activeTab = $derived(
    snapshot?.tabs.find((t) => t.id === snapshot?.activeTabId) ?? null
  );
  const lang = $derived(snapshot?.resolvedLanguage ?? 'ko');
  const copy = $derived(getUiCopy(lang));
  const studio = $derived(getStudioOptions(lang));
  const mode = $derived(snapshot?.overlayMode ?? 'none');
  const scrollPhase = $derived(snapshot?.topBarScrollPhase ?? 'expanded');
  const theme = $derived(snapshot?.settings.theme);
  const stagePad = $derived(snapshot?.isFullscreen ? 0 : (theme?.padding ?? 6));
  const stageRadius = $derived(stagePad > 0 ? (theme?.borderRadius ?? 15) : 0);
  const uiDensity = $derived(theme?.uiDensity ?? 'compact');
  const sidebarPosition = $derived(theme?.sidebarPosition ?? 'left');
  const dockNewTabPosition = $derived(theme?.dockNewTabPosition ?? 'top');
  const dockRevealed = $derived(snapshot?.dockEdgeRevealed !== false);
  const dockEdgeOffset = $derived((theme?.padding ?? 6) + 6);
  const topBarHeight = $derived(uiDensity === 'comfortable' ? 44 : 40);
  const defaultZoomFactor = $derived(snapshot?.settings.defaultZoomFactor ?? 1);
  const hasDockEssentials = $derived(
    Boolean(snapshot?.settings.essentialsEnabled && (snapshot?.essentials.length ?? 0) > 0)
  );
  const dockEssentials = $derived(
    hasDockEssentials ? (snapshot?.essentials ?? []) : []
  );
  const dockTabs = $derived(snapshot?.tabs ?? []);
  const topPlusOffset = $derived(
    dockNewTabPosition === 'top' ? DOCK_SLOT_STRIDE : 0
  );
  const dockEssentialStartY = $derived(DOCK_CAPSULE_PAD_Y + topPlusOffset);
  const dockEssentialsH = $derived(dockEssentials.length * DOCK_SLOT_STRIDE);
  const dockTabListStartY = $derived(dockEssentialStartY + dockEssentialsH);
  const plusReservedH = DOCK_SLOT_STRIDE;
  const dockTabScrollMaxH = $derived(
    Math.max(
      DOCK_SLOT_STRIDE,
      viewportHeight -
        24 -
        plusReservedH -
        dockEssentialsH -
        DOCK_CAPSULE_PAD_Y * 2
    )
  );
  const dockTabsScrollable = $derived(
    dockTabs.length * DOCK_SLOT_STRIDE > dockTabScrollMaxH
  );
  const dockPlusCenterY = $derived(
    dockNewTabPosition === 'top'
      ? DOCK_CAPSULE_PAD_Y + DOCK_SLOT_HALF
      : dockTabListStartY +
          (dockTabsScrollable ? dockTabScrollMaxH : dockTabs.length * DOCK_SLOT_STRIDE) +
          DOCK_SLOT_HALF
  );

  const previewTargetY = $derived.by((): number | null => {
    const current = hoveredDockItem;
    if (!current || current.kind === 'plus') return null;
    const fallbackCapsuleH =
      DOCK_CAPSULE_PAD_Y * 2 + (1 + dockEssentials.length + dockTabs.length) * DOCK_SLOT_STRIDE;
    const capsuleHeight = dockCapsuleEl?.offsetHeight ?? fallbackCapsuleH;
    const capsuleTop = Math.max(0, (viewportHeight - capsuleHeight) / 2);
    const slotCenterInCapsule =
      current.kind === 'essential'
        ? dockEssentialStartY + current.index * DOCK_SLOT_STRIDE + DOCK_SLOT_HALF
        : dockTabListStartY + current.index * DOCK_SLOT_STRIDE + DOCK_SLOT_HALF - dockTabScrollTop;
    const rawY = capsuleTop + slotCenterInCapsule;
    const margin = 104;
    return Math.max(margin, Math.min(Math.max(margin, viewportHeight - margin), rawY));
  });

  const activePillCenterY = $derived.by((): number | null => {
    const clampTabPillY = (y: number): number | null => {
      if (!dockTabsScrollable) return y;
      const minY = dockTabListStartY + DOCK_PILL_HALF;
      const maxY = dockTabListStartY + dockTabScrollMaxH - DOCK_PILL_HALF;
      if (y < minY - 12 || y > maxY + 12) return null;
      return Math.max(minY, Math.min(maxY, y));
    };

    if (hoveredDockItem) {
      if (hoveredDockItem.kind === 'plus') {
        return dockPlusCenterY;
      }
      if (hoveredDockItem.kind === 'essential') {
        return dockEssentialStartY + hoveredDockItem.index * DOCK_SLOT_STRIDE + DOCK_SLOT_HALF;
      }
      return clampTabPillY(
        dockTabListStartY + hoveredDockItem.index * DOCK_SLOT_STRIDE + DOCK_SLOT_HALF - dockTabScrollTop
      );
    }
    if (activeTab) {
      const idx = dockTabs.findIndex((t) => t.id === activeTab.id);
      if (idx >= 0) {
        return clampTabPillY(
          dockTabListStartY + idx * DOCK_SLOT_STRIDE + DOCK_SLOT_HALF - dockTabScrollTop
        );
      }
    }
    const essIdx = dockEssentials.findIndex((e) => isEssentialActive(e.url));
    if (essIdx >= 0) {
      return dockEssentialStartY + essIdx * DOCK_SLOT_STRIDE + DOCK_SLOT_HALF;
    }
    return null;
  });
  const motionPreset = $derived(
    MOTION_PRESETS[snapshot?.settings.animationPreset ?? 'gentle']
  );
  const pendingDevice = $derived(snapshot?.pendingDevicePicker ?? null);
  const pendingPwPrompt = $derived(snapshot?.pendingPasswordPrompt ?? null);
  const pendingAutofill = $derived(snapshot?.pendingAutofill ?? null);
  const isWebTab = $derived(Boolean(activeTab && !isInternalSettingsUrl(activeTab.url)));
  const isCommandMode = $derived(mode === 'command-new' || mode === 'command-edit');
  const isZeroTabStandby = $derived(
    mode === 'none' && (snapshot?.tabs.length ?? 0) === 0 && !snapshot?.isFullscreen
  );
  let instantCommandActive = $state(false);
  const effectiveDark = $derived(snapshot?.effectiveDark ?? true);

  const commandDropdownDirection = $derived(
    snapshot?.settings.commandDropdownDirection ?? 'down'
  );
  const commandSuggestionOrder = $derived(
    snapshot?.settings.commandSuggestionOrder ?? 'autocomplete-first'
  );
  const commandShowAutocomplete = $derived(
    snapshot?.settings.commandShowAutocomplete ?? true
  );
  const commandShowSites = $derived(snapshot?.settings.commandShowSites ?? true);
  const googleAiShortcut = $derived(
    snapshot?.settings.shortcutBindings.googleAi ?? DEFAULT_SHORTCUT_BINDINGS.googleAi
  );

  const themeKey = $derived.by(() => {
    const material = theme?.material ?? 'acrylic';
    if (effectiveDark) {
      return material === 'solid' ? 'dark-solid' : 'dark-vibrancy';
    }
    return material === 'solid' ? 'light-solid' : 'light-vibrancy';
  });

  const rootStyle = $derived.by(() => {
    const accentCss = buildAccentCssVars(theme?.accentColor ?? '#0a84ff');
    return [
      accentCss,
      `--glass-alpha: ${theme?.glassOpacity ?? 0.78}`,
      `--ease-spring: ${motionPreset.easing}`,
      `--stage-pad: ${stagePad}px`,
      `--stage-radius: ${stageRadius}px`,
      `--notch-fill: ${effectiveDark ? '#141418' : '#f5f5f9'}`
    ].join('; ');
  });

  const activeDomainInfo = $derived(extractDisplayDomain(activeTab?.url ?? ''));
  const activeDomainLabel = $derived(
    activeDomainInfo.domain || activeTab?.title || copy.shell.newTab
  );
  const isSiteAdblockActive = $derived(
    Boolean(
      snapshot?.settings.adblockEnabled && activeTab && !activeTab.isAdblockWhitelisted
    )
  );

  interface AutocompleteSuggestion {
    type: 'autocomplete';
    key: string;
    query: string;
  }

  interface SiteSuggestion {
    type: 'site';
    key: string;
    kind: string;
    title: string;
    url: string;
    favicon: string;
    tabId?: string;
    isActiveTab?: boolean;
  }

  type CommandSuggestionItem = AutocompleteSuggestion | SiteSuggestion;

  interface SuggestionGroup {
    id: 'autocomplete' | 'sites';
    label: string;
    items: CommandSuggestionItem[];
  }

  const suggestionGroups = $derived.by((): SuggestionGroup[] => {
    const rawQuery = commandValue.trim();
    if (!rawQuery || !snapshot) return [];
    const q = rawQuery.toLowerCase();

    const rawAuto: AutocompleteSuggestion[] = [];
    if (commandShowAutocomplete) {
      const seenQueries = new Set<string>();
      for (const suggestion of remoteSuggestions) {
        const cleaned = suggestion.trim();
        if (!cleaned) continue;
        const norm = cleaned.toLowerCase();
        if (seenQueries.has(norm)) continue;
        seenQueries.add(norm);
        rawAuto.push({
          type: 'autocomplete',
          key: `auto-${norm}`,
          query: cleaned
        });
        if (rawAuto.length >= 6) break;
      }
    }

    const rawSites: SiteSuggestion[] = [];
    if (commandShowSites) {
      const seenUrls = new Set<string>();

      for (const t of snapshot.tabs) {
        if (!t.url) continue;
        if (t.title.toLowerCase().includes(q) || t.url.toLowerCase().includes(q)) {
          seenUrls.add(t.url);
          rawSites.push({
            type: 'site',
            key: `tab-${t.id}`,
            kind: copy.commandBar.groups.openTab,
            title: t.title || extractDisplayDomain(t.url).domain,
            url: t.url,
            favicon: t.favicon,
            tabId: t.id,
            isActiveTab: t.id === snapshot.activeTabId
          });
        }
      }

      if (snapshot.settings.essentialsEnabled) {
        for (const ess of snapshot.essentials) {
          if (seenUrls.has(ess.url)) continue;
          if (ess.title.toLowerCase().includes(q) || ess.url.toLowerCase().includes(q)) {
            seenUrls.add(ess.url);
            rawSites.push({
              type: 'site',
              key: `ess-${ess.id}`,
              kind: lang === 'en' ? 'Pinned' : '고정',
              title: ess.title,
              url: ess.url,
              favicon: ess.favicon
            });
          }
        }
      }

      for (const b of snapshot.bookmarks) {
        if (seenUrls.has(b.url)) continue;
        if (b.title.toLowerCase().includes(q) || b.url.toLowerCase().includes(q)) {
          seenUrls.add(b.url);
          rawSites.push({
            type: 'site',
            key: `bm-${b.id}`,
            kind: copy.commandBar.groups.bookmark,
            title: b.title || extractDisplayDomain(b.url).domain,
            url: b.url,
            favicon: b.favicon
          });
        }
      }

      for (const h of snapshot.history) {
        if (seenUrls.has(h.url)) continue;
        if (h.title.toLowerCase().includes(q) || h.url.toLowerCase().includes(q)) {
          seenUrls.add(h.url);
          rawSites.push({
            type: 'site',
            key: `hist-${h.id}`,
            kind: copy.commandBar.groups.history,
            title: h.title || extractDisplayDomain(h.url).domain,
            url: h.url,
            favicon: h.favicon
          });
        }
      }
    }

    const totalCap = 6;
    let autoItems: AutocompleteSuggestion[] = [];
    let siteItems: SiteSuggestion[] = [];

    if (rawAuto.length > 0 && rawSites.length > 0) {
      const targetAuto = Math.min(rawAuto.length, Math.max(3, totalCap - Math.min(3, rawSites.length)));
      autoItems = rawAuto.slice(0, targetAuto);
      siteItems = rawSites.slice(0, Math.max(0, totalCap - autoItems.length));
    } else if (rawAuto.length > 0) {
      autoItems = rawAuto.slice(0, totalCap);
    } else if (rawSites.length > 0) {
      siteItems = rawSites.slice(0, totalCap);
    }

    const autoGroup: SuggestionGroup | null =
      autoItems.length > 0
        ? { id: 'autocomplete', label: copy.commandBar.groups.suggestions, items: autoItems }
        : null;
    const sitesGroup: SuggestionGroup | null =
      siteItems.length > 0
        ? { id: 'sites', label: lang === 'en' ? 'Linked Sites' : '연동 사이트', items: siteItems }
        : null;

    const ordered =
      commandSuggestionOrder === 'sites-first'
        ? [sitesGroup, autoGroup]
        : [autoGroup, sitesGroup];

    return ordered.filter((g): g is SuggestionGroup => g !== null);
  });

  const flatSuggestions = $derived(suggestionGroups.flatMap((g) => g.items));

  const groupIndexOffsets = $derived.by(() => {
    const offsets: number[] = [];
    let acc = 0;
    for (const g of suggestionGroups) {
      offsets.push(acc);
      acc += g.items.length;
    }
    return offsets;
  });

  function clearSuggestTimer(): void {
    if (suggestTimer) {
      clearTimeout(suggestTimer);
      suggestTimer = null;
    }
  }

  function clearNotchLeaveTimer(): void {
    if (notchLeaveTimer) {
      clearTimeout(notchLeaveTimer);
      notchLeaveTimer = null;
    }
  }

  function setDockHover(open: boolean): void {
    const api = window.aphrodite as unknown as {
      setDockHover?: (open: boolean) => Promise<void>;
    };
    void api.setDockHover?.(open);
  }

  function hoverDockPlus(): void {
    hoveredDockItem = { kind: 'plus', id: '__plus__', index: 0 };
    previewReqId += 1;
    previewThumbSrc = null;
    setDockHover(false);
  }

  function hoverDockSlot(
    kind: 'essential' | 'tab',
    id: string,
    index: number
  ): void {
    hoveredDockItem = { kind, id, index };
    setDockHover(true);
  }

  function clearDockSlotHover(): void {
    if (!hoveredDockItem) return;
    hoveredDockItem = null;
    previewReqId += 1;
    previewThumbSrc = null;
    setDockHover(false);
  }

  const hoveredPreviewMeta = $derived.by(() => {
    const current = hoveredDockItem;
    if (!current || current.kind === 'plus') return null;
    if (current.kind === 'tab') {
      const tab = dockTabs.find((t) => t.id === current.id);
      if (!tab) return null;
      const domainInfo = extractDisplayDomain(tab.url);
      const badge = tab.isSleeping
        ? copy.dock.sleeping
        : tab.isAudioPlaying
          ? (lang === 'en' ? 'Audio' : '오디오')
          : tab.isEssential
            ? (lang === 'en' ? 'Pinned' : '고정')
            : null;
      return {
        targetTabId: tab.id,
        title: tab.title || copy.shell.newTab,
        domain: domainInfo.isEmpty ? copy.shell.newTab : domainInfo.domain,
        url: tab.url,
        favicon: tab.favicon,
        badge
      };
    }
    const ess = dockEssentials.find((e) => e.id === current.id);
    if (!ess) return null;
    const essDomain = extractDisplayDomain(ess.url);
    const matchedTab =
      dockTabs.find((t) => t.url === ess.url) ??
      dockTabs.find((t) => {
        const d = extractDisplayDomain(t.url);
        return (
          !d.isEmpty &&
          !essDomain.isEmpty &&
          d.domain.toLowerCase() === essDomain.domain.toLowerCase()
        );
      }) ??
      null;
    return {
      targetTabId: matchedTab?.id ?? null,
      title: matchedTab?.title || ess.title || essDomain.domain || copy.dock.pinnedSites,
      domain: essDomain.isEmpty ? ess.title : essDomain.domain,
      url: matchedTab?.url || ess.url,
      favicon: matchedTab?.favicon || ess.favicon,
      badge: matchedTab?.isSleeping
        ? copy.dock.sleeping
        : matchedTab?.isAudioPlaying
          ? (lang === 'en' ? 'Audio' : '오디오')
          : (lang === 'en' ? 'Pinned' : '고정')
    };
  });

  function isEssentialActive(itemUrl: string): boolean {
    if (!activeTab || activeDomainInfo.isEmpty) return false;
    const itemDomain = extractDisplayDomain(itemUrl);
    if (itemDomain.isEmpty) return false;
    return activeDomainInfo.domain.toLowerCase() === itemDomain.domain.toLowerCase();
  }

  $effect(() => {
    const active = isCommandMode;
    const q = commandValue.trim();
    const enabled = commandShowAutocomplete;

    clearSuggestTimer();
    const reqId = ++suggestReqId;

    if (!active || !q || !enabled) {
      remoteSuggestions = [];
      return;
    }

    suggestTimer = setTimeout(() => {
      suggestTimer = null;
      void window.aphrodite
        .fetchSearchSuggestions(q)
        .then((items) => {
          if (reqId !== suggestReqId) return;
          if (commandValue.trim() !== q) return;
          remoteSuggestions = Array.isArray(items) ? items : [];
        })
        .catch(() => {
          if (reqId !== suggestReqId) return;
          remoteSuggestions = [];
        });
    }, 70);

    return () => {
      clearSuggestTimer();
    };
  });

  $effect(() => {
    if (selectedCmdIdx >= flatSuggestions.length) {
      selectedCmdIdx = flatSuggestions.length > 0 ? flatSuggestions.length - 1 : -1;
    }
  });

  let prevPreviewNull = true;
  let prevPreviewViewportH = 0;

  $effect(() => {
    const targetY = previewTargetY;
    const vh = viewportHeight;
    if (!isDockSurface || targetY === null) {
      prevPreviewNull = true;
      prevPreviewViewportH = vh;
      return;
    }
    const instant =
      prevPreviewNull ||
      vh !== prevPreviewViewportH ||
      isMotionReduced(dockCapsuleEl ?? undefined);
    prevPreviewNull = false;
    prevPreviewViewportH = vh;
    if (instant) {
      void previewY.set(targetY, { instant: true });
    } else {
      previewY.target = targetY;
    }
  });

  $effect(() => {
    if (!isDockSurface || activePillCenterY === null) {
      if (!dockCapsuleEl) pillInitialized = false;
      return;
    }
    const instant = !pillInitialized || isMotionReduced(dockCapsuleEl ?? undefined);
    pillInitialized = true;
    if (instant) {
      void pillY.set(activePillCenterY, { instant: true });
    } else {
      pillY.target = activePillCenterY;
    }
  });

  $effect(() => {
    const current = hoveredDockItem;
    if (!current || current.kind === 'plus') return;
    if (current.kind === 'tab') {
      const idx = dockTabs.findIndex((t) => t.id === current.id);
      if (idx < 0) {
        clearDockSlotHover();
      } else if (idx !== current.index) {
        hoveredDockItem = { ...current, index: idx };
      }
    } else {
      const idx = dockEssentials.findIndex((e) => e.id === current.id);
      if (idx < 0) {
        clearDockSlotHover();
      } else if (idx !== current.index) {
        hoveredDockItem = { ...current, index: idx };
      }
    }
  });

  const hoveredPreviewTargetId = $derived(
    isDockSurface ? (hoveredPreviewMeta?.targetTabId ?? null) : null
  );

  $effect(() => {
    const openIds = new Set(dockTabs.map((t) => t.id));
    for (const key of previewCache.keys()) {
      if (!openIds.has(key)) previewCache.delete(key);
    }
  });

  $effect(() => {
    if (!dockTabsScrollable && dockTabScrollTop !== 0) {
      dockTabScrollTop = 0;
    }
  });

  let prevDockActiveTabId: string | null | undefined = undefined;

  $effect(() => {
    if (!isDockSurface) return;
    const nextActiveTabId = snapshot?.activeTabId ?? null;
    const activeTabChangedWhileOverlayOpen =
      prevDockActiveTabId !== undefined &&
      nextActiveTabId !== prevDockActiveTabId &&
      mode !== 'none';
    prevDockActiveTabId = nextActiveTabId;
    if (
      !dockRevealed ||
      (mode !== 'none' && mode !== 'floating-topbar' && mode !== 'floating-window-controls') ||
      activeTabChangedWhileOverlayOpen ||
      snapshot?.isFullscreen ||
      snapshot?.isWindowFocused === false
    ) {
      clearDockSlotHover();
    }
  });

  $effect(() => {
    const targetId = hoveredPreviewTargetId;
    if (!targetId) {
      previewReqId += 1;
      previewThumbSrc = null;
      return;
    }
    previewThumbSrc = previewCache.get(targetId) ?? null;
    const reqId = ++previewReqId;
    const api = window.aphrodite as unknown as {
      getTabPreview?: (tabId: string) => Promise<string | null>;
    };
    void api
      .getTabPreview?.(targetId)
      .then((src) => {
        if (reqId !== previewReqId) return;
        if (src) {
          if (previewCache.has(targetId)) previewCache.delete(targetId);
          previewCache.set(targetId, src);
          while (previewCache.size > PREVIEW_CACHE_CAP) {
            const oldestKey = previewCache.keys().next().value;
            if (oldestKey === undefined) break;
            previewCache.delete(oldestKey);
          }
          previewThumbSrc = src;
        } else {
          previewThumbSrc = previewCache.get(targetId) ?? null;
        }
      })
      .catch(() => {
        if (reqId !== previewReqId) return;
      });
  });

  $effect(() => {
    if (mode !== 'floating-topbar') {
      clearNotchLeaveTimer();
    }
  });

  $effect(() => {
    const picker = pendingDevice;
    if (!picker) {
      selectedDeviceId = null;
      return;
    }
    if (!selectedDeviceId || !picker.devices.some((d) => d.id === selectedDeviceId)) {
      selectedDeviceId = picker.devices[0]?.id ?? null;
    }
  });

  function closeCurrentOverlay(): void {
    clearNotchLeaveTimer();
    if (mode === 'device-picker' && pendingDevice) {
      void window.aphrodite.resolveDevicePicker(pendingDevice.requestId, null);
    } else if (mode === 'password-prompt') {
      void window.aphrodite.resolvePasswordPrompt(false);
    } else if (mode === 'autofill-picker') {
      void window.aphrodite.selectAutofillCredential(null);
    } else if (mode !== 'none') {
      void window.aphrodite.closeOverlay();
    }
  }

  function handleDialogKeydown(event: KeyboardEvent): void {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    event.preventDefault();
    event.stopPropagation();
    closeCurrentOverlay();
  }

  function handleDockTabScroll(e: Event): void {
    dockTabScrollTop = (e.currentTarget as HTMLDivElement).scrollTop;
  }

  function handleNotchPointerEnter(): void {
    clearNotchLeaveTimer();
  }

  function handleNotchPointerLeave(): void {
    if (isWindowDragging) return;
    clearNotchLeaveTimer();
    notchLeaveTimer = setTimeout(() => {
      notchLeaveTimer = null;
      if (isWindowDragging) return;
      if (mode === 'floating-topbar' || mode === 'floating-window-controls') {
        void window.aphrodite.closeOverlay();
      }
    }, 180);
  }

  function isNotchInteractiveTarget(target: EventTarget | null): boolean {
    return Boolean((target as HTMLElement | null)?.closest('button, a, input, [data-no-drag]'));
  }

  function endWindowDrag(): void {
    isWindowDragging = false;
    if (windowDragTimer) {
      clearTimeout(windowDragTimer);
      windowDragTimer = null;
    }
  }

  function handleNotchSurfaceDrag(e: PointerEvent): void {
    if (e.button !== 0 || isNotchInteractiveTarget(e.target)) return;
    e.preventDefault();
    isWindowDragging = true;
    clearNotchLeaveTimer();
    if (windowDragTimer) clearTimeout(windowDragTimer);
    windowDragTimer = setTimeout(() => {
      windowDragTimer = null;
      isWindowDragging = false;
    }, 1500);
    void window.aphrodite.startWindowDrag();
  }

  function handleNotchSurfaceDblClick(e: MouseEvent): void {
    if (isNotchInteractiveTarget(e.target)) return;
    void window.aphrodite.toggleMaximizeWindow();
  }

  function handleStandbyInputTrigger(): void {
    if (!isDockSurface && mode === 'none' && isZeroTabStandby && !instantCommandActive) {
      instantCommandActive = true;
      selectedCmdIdx = -1;
      void window.aphrodite.openOverlay('command-new');
    }
  }

  $effect(() => {
    if ((mode !== 'none' && mode !== 'command-new') || (snapshot?.tabs.length ?? 0) > 0) {
      instantCommandActive = false;
    }
  });

  $effect(() => {
    if (!isDockSurface && isZeroTabStandby && !instantCommandActive) {
      void tick().then(() => {
        if (!isDockSurface && isZeroTabStandby && !instantCommandActive) {
          commandInput?.focus();
        }
      });
    }
  });

  async function syncCommandInput(
    nextMode: 'command-new' | 'command-edit',
    seed?: string | null
  ): Promise<void> {
    clearSuggestTimer();
    suggestReqId += 1;
    remoteSuggestions = [];
    if (nextMode === 'command-new' && instantCommandActive) {
      instantCommandActive = false;
      return;
    }
    if (nextMode === 'command-new' && seed) {
      commandValue = seed;
      selectedCmdIdx = -1;
      await tick();
      commandInput?.focus();
      commandInput?.setSelectionRange(seed.length, seed.length);
      return;
    }
    commandValue = nextMode === 'command-edit' ? (activeTab?.url ?? '') : '';
    selectedCmdIdx = -1;
    await tick();
    commandInput?.focus();
    commandInput?.select();
  }

  function runSuggestion(item: CommandSuggestionItem): void {
    if (item.type === 'autocomplete') {
      void window.aphrodite.navigate(item.query, mode === 'command-new');
    } else if (item.tabId) {
      void window.aphrodite.switchTab(item.tabId);
    } else {
      void window.aphrodite.navigate(item.url, mode === 'command-new');
    }
  }

  function executeCommand(useGoogleAi = false): void {
    if (!useGoogleAi && selectedCmdIdx >= 0 && flatSuggestions[selectedCmdIdx]) {
      runSuggestion(flatSuggestions[selectedCmdIdx]);
      return;
    }
    const val = commandValue.trim();
    if (!val) return;
    const target = useGoogleAi ? buildGoogleAiModeUrl(val) : val;
    void window.aphrodite.navigate(target, useGoogleAi || mode === 'command-new');
  }

  function handleCommandKeydown(e: KeyboardEvent): void {
    if (e.isComposing || e.keyCode === 229) return;
    if (matchesShortcut(e, googleAiShortcut)) {
      e.preventDefault();
      executeCommand(true);
      return;
    }
    if (e.key === 'ArrowDown' && flatSuggestions.length > 0) {
      e.preventDefault();
      selectedCmdIdx = (selectedCmdIdx + 1) % flatSuggestions.length;
    } else if (e.key === 'ArrowUp' && flatSuggestions.length > 0) {
      e.preventDefault();
      selectedCmdIdx =
        selectedCmdIdx <= 0 ? flatSuggestions.length - 1 : selectedCmdIdx - 1;
    }
  }

  function submitCommand(e: Event): void {
    e.preventDefault();
    executeCommand(false);
  }

  function formatBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  onMount(() => {
    let destroyed = false;
    let receivedSnapshot = false;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) {
        if (
          isDockSurface &&
          (snapshot?.tabs.length ?? 0) === 0 &&
          mode === 'none' &&
          e.key === 'Process'
        ) {
          e.preventDefault();
          void window.aphrodite.openOverlay('command-new');
        }
        return;
      }
      if (e.key === 'Escape' && !e.defaultPrevented && mode !== 'none') {
        closeCurrentOverlay();
        return;
      }
      if (
        isDockSurface &&
        (snapshot?.tabs.length ?? 0) === 0 &&
        mode === 'none' &&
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
    const onWindowFocus = () => {
      if (!isDockSurface && isZeroTabStandby && !instantCommandActive) {
        commandInput?.focus();
      }
    };
    const onWindowBlur = () => {
      if (isDockSurface) {
        clearDockSlotHover();
      } else if (
        !isWindowDragging &&
        (mode === 'floating-topbar' || mode === 'floating-window-controls')
      ) {
        clearNotchLeaveTimer();
        void window.aphrodite.closeOverlay();
      }
      endWindowDrag();
    };
    const onDocMouseLeave = () => {
      if (
        !isDockSurface &&
        !isWindowDragging &&
        (mode === 'floating-topbar' || mode === 'floating-window-controls')
      ) {
        clearNotchLeaveTimer();
        void window.aphrodite.closeOverlay();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('focus', onWindowFocus);
    window.addEventListener('blur', onWindowBlur);
    window.addEventListener('pointerup', endWindowDrag);
    window.addEventListener('pointercancel', endWindowDrag);
    document.documentElement.addEventListener('mouseleave', onDocMouseLeave);

    const unlisten = window.aphrodite.onSnapshot(async (next) => {
      if (destroyed) return;
      receivedSnapshot = true;
      const prevMode = snapshot?.overlayMode;
      snapshot = next;
      if (next.overlayMode === 'command-new' || next.overlayMode === 'command-edit') {
        if (prevMode !== next.overlayMode || next.commandSeed) {
          await syncCommandInput(next.overlayMode, next.commandSeed);
        }
      } else if (next.overlayMode === 'none' && prevMode !== 'none') {
        instantCommandActive = false;
        clearSuggestTimer();
        suggestReqId += 1;
        remoteSuggestions = [];
        commandValue = '';
        selectedCmdIdx = -1;
        if (!isDockSurface && (next.tabs.length ?? 0) === 0 && !next.isFullscreen) {
          await tick();
          if (!destroyed) commandInput?.focus();
        }
      }
    });

    void window.aphrodite.getSnapshot().then(async (initial) => {
      if (destroyed || receivedSnapshot) return;
      snapshot = initial;
      if (initial.overlayMode === 'command-new' || initial.overlayMode === 'command-edit') {
        await syncCommandInput(initial.overlayMode, initial.commandSeed);
      }
    });

    return () => {
      destroyed = true;
      clearSuggestTimer();
      clearNotchLeaveTimer();
      if (windowDragTimer) {
        clearTimeout(windowDragTimer);
        windowDragTimer = null;
      }
      isWindowDragging = false;
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('focus', onWindowFocus);
      window.removeEventListener('blur', onWindowBlur);
      window.removeEventListener('pointerup', endWindowDrag);
      window.removeEventListener('pointercancel', endWindowDrag);
      document.documentElement.removeEventListener('mouseleave', onDocMouseLeave);
      unlisten();
    };
  });
</script>

<svelte:window bind:innerHeight={viewportHeight} />

<div
  class="overlay-theme-root"
  data-portal-root
  data-theme={themeKey}
  data-window-focused={snapshot?.isWindowFocused !== false ? 'true' : 'false'}
  data-density={uiDensity}
  data-solid={theme?.material === 'solid' ? 'true' : 'false'}
  data-animations={snapshot?.settings.interfaceAnimationsEnabled === false ? 'off' : 'on'}
  style={rootStyle}
>
  {#if isDockSurface}
    <!-- Dedicated Dock Surface (dockView) -->
    {#snippet dockPlusSlot()}
      <button
        type="button"
        class="dock-slot dock-plus-slot"
        data-dock-plus
        aria-label={copy.dock.newTab}
        title={copy.dock.newTab}
        onpointerenter={hoverDockPlus}
        onclick={(e) => {
          (e.currentTarget as HTMLButtonElement).blur();
          clearDockSlotHover();
          void window.aphrodite.openOverlay('command-new');
        }}
      >
        <Plus size={17} strokeWidth={1.9} />
      </button>
    {/snippet}

    <div
      class="dock-stage"
      class:side-right={sidebarPosition === 'right'}
      class:light={!effectiveDark}
      style={sidebarPosition === 'right'
        ? `padding-right: ${dockEdgeOffset + 10}px;`
        : `padding-left: ${dockEdgeOffset + 10}px;`}
    >
      <div
        class="dock-edge-sensor"
        role="presentation"
        onpointerenter={() => void window.aphrodite.setDockRevealed(true)}
      ></div>
      <div
        class="dock-cluster"
        class:hidden={!dockRevealed}
        role="region"
        aria-label={lang === 'en' ? 'Floating Dock' : '플로팅 독'}
        onpointerenter={() => void window.aphrodite.setDockRevealed(true)}
        onpointerleave={() => {
          clearDockSlotHover();
          void window.aphrodite.setDockRevealed(false);
        }}
      >
        <div
          bind:this={dockCapsuleEl}
          class="dock-capsule"
          role="presentation"
          onpointerleave={clearDockSlotHover}
        >
          {#if dockNewTabPosition === 'top'}
            {@render dockPlusSlot()}
          {/if}

          {#if activePillCenterY !== null}
            <div
              class="dock-sliding-pill"
              data-dock-pill
              aria-hidden="true"
              style={`transform: translate3d(0, ${pillY.current - DOCK_PILL_HALF}px, 0) scale(${pillScaleX}, ${pillScaleY});`}
            ></div>
          {/if}

          {#if dockEssentials.length > 0}
            <div class="dock-essentials" role="group" aria-label={copy.dock.pinnedSites}>
              {#each dockEssentials as item, i (item.id)}
                <button
                  type="button"
                  class="dock-slot"
                  class:active={isEssentialActive(item.url)}
                  data-dock-item
                  title={item.title}
                  aria-label={item.title}
                  onpointerenter={() =>
                    hoverDockSlot('essential', item.id, i)}
                  onclick={() =>
                    void window.aphrodite.openEssential({
                      id: item.id,
                      url: item.url,
                      title: item.title,
                      favicon: item.favicon
                    })}
                  oncontextmenu={(e) => {
                    e.preventDefault();
                    void window.aphrodite.showEssentialContextMenu(item.id);
                  }}
                >
                  <span class="dock-icon-wrap">
                    <FaviconBadge
                      src={item.favicon}
                      url={item.url}
                      title={item.title}
                      size={26}
                      plain
                    />
                  </span>
                </button>
              {/each}
            </div>
          {/if}

          {#if dockTabs.length > 0}
            <div
              class="dock-tab-scroll"
              class:scrollable={dockTabsScrollable}
              style={dockTabsScrollable ? `max-height: ${dockTabScrollMaxH}px;` : undefined}
              onscroll={handleDockTabScroll}
            >
              <div class="dock-tab-list" role="presentation">
                {#each dockTabs as tab, i (tab.id)}
                  {@const isActive = tab.id === snapshot?.activeTabId}
                  <div
                    class="dock-slot-wrap"
                    role="presentation"
                    onpointerenter={() =>
                      hoverDockSlot('tab', tab.id, i)}
                  >
                    <button
                      type="button"
                      class="dock-slot"
                      class:active={isActive}
                      class:sleeping={tab.isSleeping}
                      data-dock-item
                      title={tab.title || copy.shell.newTab}
                      aria-label={tab.title || copy.shell.newTab}
                      onclick={() => void window.aphrodite.switchTab(tab.id)}
                      onauxclick={(e) => {
                        if (e.button === 1) {
                          e.preventDefault();
                          e.stopPropagation();
                          void window.aphrodite.closeTab(tab.id);
                        }
                      }}
                      oncontextmenu={(e) => {
                        e.preventDefault();
                        if (e.shiftKey) {
                          void window.aphrodite.showTabContextMenu(tab.id);
                        } else {
                          void window.aphrodite.closeTab(tab.id);
                        }
                      }}
                    >
                      <span class="dock-icon-wrap">
                        <FaviconBadge
                          src={tab.favicon}
                          url={tab.url}
                          title={tab.title}
                          size={26}
                          plain
                        />
                      </span>
                    </button>
                  </div>
                {/each}
              </div>
            </div>
          {/if}

          {#if dockNewTabPosition === 'bottom'}
            {@render dockPlusSlot()}
          {/if}
        </div>
      </div>

      {#if hoveredPreviewMeta}
        <div
          class="dock-preview-card"
          data-dock-preview
          style={`top: ${previewY.current}px;`}
          in:previewCardIn={{ fromX: sidebarPosition === 'right' ? 20 : -20 }}
          out:previewCardOut={{ fromX: sidebarPosition === 'right' ? 20 : -20 }}
          aria-hidden="true"
        >
          <div class="dock-preview-thumb">
            {#if previewThumbSrc}
              <img class="dock-preview-img" src={previewThumbSrc} alt="" />
            {:else}
              <div class="dock-preview-fallback">
                <FaviconBadge
                  src={hoveredPreviewMeta.favicon}
                  url={hoveredPreviewMeta.url}
                  title={hoveredPreviewMeta.title}
                  size={32}
                  plain
                />
              </div>
            {/if}
          </div>
          <div class="dock-preview-footer">
            <div class="dock-preview-title">{hoveredPreviewMeta.title}</div>
            <div class="dock-preview-meta">
              <span class="dock-preview-domain">{hoveredPreviewMeta.domain}</span>
              {#if hoveredPreviewMeta.badge}
                <span class="dock-preview-badge">{hoveredPreviewMeta.badge}</span>
              {/if}
            </div>
          </div>
        </div>
      {/if}
    </div>
  {:else}
  <!-- Separate Top Hover Zones for Notch & Window Controls -->
  {#if (mode === 'none' && scrollPhase !== 'expanded') || mode === 'floating-window-controls'}
    <div
      class="top-notch-trigger"
      class:expanded={mode === 'floating-window-controls'}
      data-top-notch-trigger
      role="presentation"
      onpointerenter={() => void window.aphrodite.openOverlay('floating-topbar')}
    ></div>
  {/if}

  {#if (mode === 'none' && scrollPhase !== 'expanded') || mode === 'floating-topbar'}
    <div
      class="top-caption-trigger"
      class:expanded={mode === 'floating-topbar'}
      data-top-caption-trigger
      role="presentation"
      onpointerenter={() => void window.aphrodite.openOverlay('floating-window-controls')}
    ></div>
  {/if}

  <!-- Caelestia-Style Concave-Fillet Top Notch -->
  {#if mode === 'floating-topbar'}
    <div
      class="caelestia-notch-wrap"
      role="presentation"
      onpointerenter={handleNotchPointerEnter}
      onpointerleave={handleNotchPointerLeave}
    >
      <div
        class="caelestia-notch-bridge"
        role="presentation"
        onpointerdown={handleNotchSurfaceDrag}
        ondblclick={handleNotchSurfaceDblClick}
      ></div>
      <div class="caelestia-notch-stage" role="presentation">
        <div
          class="caelestia-notch"
          class:light={!effectiveDark}
          in:notchIn
          out:notchOut
          role="toolbar"
          tabindex="-1"
          aria-label={lang === 'en' ? 'Floating Address Bar' : '플로팅 주소 막대'}
          onkeydown={handleDialogKeydown}
          onpointerdown={handleNotchSurfaceDrag}
          ondblclick={handleNotchSurfaceDblClick}
        >
        <svg class="notch-fillet left" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
          <path d="M 0 0 L 16 0 L 16 16 A 16 16 0 0 0 0 0 Z" />
        </svg>

        <div class="notch-nav-group">
          <button
            type="button"
            class="notch-icon-btn"
            disabled={!activeTab?.canGoBack}
            aria-label={copy.shell.back}
            title={copy.shell.back}
            onclick={() => void window.aphrodite.goBack()}
          >
            <ChevronLeft size={15} strokeWidth={1.85} />
          </button>
          <button
            type="button"
            class="notch-icon-btn"
            disabled={!activeTab?.canGoForward}
            aria-label={copy.shell.forward}
            title={copy.shell.forward}
            onclick={() => void window.aphrodite.goForward()}
          >
            <ChevronRight size={15} strokeWidth={1.85} />
          </button>
          <button
            type="button"
            class="notch-icon-btn"
            class:shield-off={isWebTab && !isSiteAdblockActive}
            disabled={!isWebTab}
            aria-label={isSiteAdblockActive ? copy.shell.adblockActive : copy.shell.adblockPaused}
            title={!isWebTab
              ? (lang === 'en' ? 'Internal Page' : '내부 페이지')
              : isSiteAdblockActive
                ? copy.shell.adblockActive
                : copy.shell.adblockPaused}
            onclick={() => void window.aphrodite.toggleSiteAdblock()}
          >
            <ShieldCheck size={13.5} strokeWidth={1.8} />
          </button>
        </div>

        <div class="notch-center-slot">
          <button
            type="button"
            class="notch-url-pill"
            onclick={() => void window.aphrodite.openOverlay('command-edit')}
            title={activeTab?.url || ''}
          >
            {#if activeDomainInfo.isSecure}
              <Lock size={11.5} strokeWidth={2} class="island-icon secure" />
            {:else}
              <Globe size={11.5} strokeWidth={1.9} class="island-icon" />
            {/if}
            <span class="notch-url-domain">{activeDomainLabel}</span>
          </button>
        </div>

        <div class="notch-actions-group">
          {#if isWebTab && activeTab && !snapshot?.isIncognito}
            <button
              type="button"
              class="notch-icon-btn"
              class:bookmarked={activeTab.isBookmarked}
              aria-label={activeTab.isBookmarked ? copy.shell.bookmarkRemove : copy.shell.bookmarkAdd}
              title={activeTab.isBookmarked ? copy.shell.bookmarkRemove : copy.shell.bookmarkAdd}
              onclick={() => void window.aphrodite.toggleActiveBookmark()}
            >
              <Star
                size={13}
                strokeWidth={1.85}
                fill={activeTab.isBookmarked ? 'currentColor' : 'none'}
              />
            </button>
          {/if}

          <button
            type="button"
            class="notch-icon-btn"
            aria-label={copy.shell.reload}
            title={copy.shell.reload}
            onclick={() => void window.aphrodite.reload()}
          >
            <RotateCw size={13} strokeWidth={1.85} />
          </button>

          <button
            type="button"
            class="notch-icon-btn"
            aria-label={copy.shell.settings}
            title={copy.shell.settings}
            onclick={() => void window.aphrodite.openOverlay('settings-modal')}
          >
            <Settings size={13} strokeWidth={1.85} />
          </button>
        </div>

        <svg class="notch-fillet right" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
          <path d="M 0 0 L 16 0 A 16 16 0 0 0 0 16 Z" />
        </svg>
        </div>
      </div>
    </div>
  {/if}

  <!-- Independent Caelestia-Style Window Controls Capsule -->
  {#if mode === 'floating-window-controls'}
    <div
      class="caelestia-caption-hover-pad"
      role="presentation"
      onpointerenter={handleNotchPointerEnter}
      onpointerleave={handleNotchPointerLeave}
    >
      <div class="caelestia-caption-bridge-top" role="presentation"></div>
      <div class="caelestia-caption-bridge-right" role="presentation"></div>
      <div class="caelestia-caption-stage" role="presentation">
        <div
          class="caelestia-caption-notch"
          class:light={!effectiveDark}
          data-floating-window-controls
          in:cornerNotchIn
          out:cornerNotchOut
          role="toolbar"
          tabindex="-1"
          aria-label={lang === 'en' ? 'Window Controls' : '창 제어'}
          onkeydown={handleDialogKeydown}
        >
          <svg class="caption-fillet top-left" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
            <path d="M 0 0 L 16 0 L 16 16 A 16 16 0 0 0 0 0 Z" />
          </svg>

        <button
          type="button"
          class="notch-caption-btn"
          title={copy.shell.minimize}
          aria-label={copy.shell.minimize}
          onclick={() => void window.aphrodite.minimizeWindow()}
        >
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
            <line x1="0.5" y1="5" x2="9.5" y2="5" stroke="currentColor" stroke-width="1.1" />
          </svg>
        </button>

        <button
          type="button"
          class="notch-caption-btn"
          title={snapshot?.isMaximized ? copy.shell.restore : copy.shell.maximize}
          aria-label={snapshot?.isMaximized ? copy.shell.restore : copy.shell.maximize}
          onclick={() => void window.aphrodite.toggleMaximizeWindow()}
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
          class="notch-caption-btn close"
          title={copy.shell.closeWindow}
          aria-label={copy.shell.closeWindow}
          onclick={() => void window.aphrodite.closeWindow()}
        >
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
            <line x1="1" y1="1" x2="9" y2="9" stroke="currentColor" stroke-width="1.1" />
            <line x1="9" y1="1" x2="1" y2="9" stroke="currentColor" stroke-width="1.1" />
          </svg>
        </button>

        <svg class="caption-fillet bottom-right" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
          <path d="M 0 0 L 16 0 L 16 16 A 16 16 0 0 0 0 0 Z" />
        </svg>
        </div>
      </div>
    </div>
  {/if}

  <!-- Backdrop for full-window overlays -->
  {#if mode !== 'none' && mode !== 'floating-topbar' && mode !== 'floating-window-controls'}
    <div
      class="overlay-backdrop"
      class:dim-command={isCommandMode}
      class:dim-modal={mode === 'settings-modal' || mode === 'device-picker'}
      class:light={!effectiveDark}
      transition:backdropFade
      role="presentation"
      onclick={closeCurrentOverlay}
    ></div>
  {/if}

  <!-- Zen Browser Floating Command Bar -->
  {#if isCommandMode || isZeroTabStandby}
    <div
      class="command-shell"
      class:direction-up={commandDropdownDirection === 'up'}
      class:standby-catcher={isZeroTabStandby && !instantCommandActive && !isCommandMode}
      data-command-container={isCommandMode || instantCommandActive ? '' : undefined}
      data-command-direction={commandDropdownDirection}
      data-command-order={commandSuggestionOrder}
      in:commandIn
      out:commandOut
      role="dialog"
      tabindex="-1"
      aria-label={copy.commandBar.placeholder}
      aria-hidden={isZeroTabStandby && !instantCommandActive && !isCommandMode ? 'true' : undefined}
      onclick={(e) => e.stopPropagation()}
      onkeydown={handleDialogKeydown}
    >
      <form
        class="command-capsule"
        onsubmit={submitCommand}
        title={snapshot?.settings.searchTooltipsEnabled
          ? `${copy.commandBar.emptyHint} · ${googleAiShortcut} ${copy.shortcuts.actions.googleAi}`
          : undefined}
      >
        <Search size={17} strokeWidth={1.8} class="command-search-icon" />
        <input
          bind:this={commandInput}
          bind:value={commandValue}
          type="text"
          class="command-input"
          placeholder={copy.commandBar.placeholder}
          aria-label={copy.commandBar.placeholder}
          spellcheck="false"
          autocomplete="off"
          oncompositionstart={handleStandbyInputTrigger}
          onpaste={handleStandbyInputTrigger}
          oninput={() => {
            selectedCmdIdx = -1;
            handleStandbyInputTrigger();
          }}
          onkeydown={handleCommandKeydown}
        />
        {#if snapshot?.settings.searchTooltipsEnabled}
          <button
            type="button"
            class="command-ai-hint"
            tabindex="-1"
            title={`${copy.shortcuts.actions.googleAi} (${googleAiShortcut})`}
            onclick={() => {
              if (commandValue.trim()) {
                executeCommand(true);
              } else {
                commandInput?.focus();
              }
            }}
          >
            <Sparkles size={11} strokeWidth={1.9} />
            <span>AI</span>
            <kbd>{googleAiShortcut}</kbd>
          </button>
        {/if}
      </form>

      {#if commandValue.trim() !== '' && suggestionGroups.length > 0}
        <div class="command-suggestions thin-scroll">
          {#each suggestionGroups as group, groupIdx (group.id)}
            {#if groupIdx > 0}
              <div class="suggestion-divider"></div>
            {/if}
            <div class="suggestion-group" data-suggestion-group={group.id}>
              <div class="suggestion-group-label">{group.label}</div>
              {#each group.items as item, localIdx (item.key)}
                {@const flatIdx = (groupIndexOffsets[groupIdx] ?? 0) + localIdx}
                <button
                  type="button"
                  class="suggestion-row"
                  class:active={flatIdx === selectedCmdIdx}
                  data-suggestion-item
                  onmouseenter={() => (selectedCmdIdx = flatIdx)}
                  onclick={() => runSuggestion(item)}
                >
                  {#if item.type === 'autocomplete'}
                    <span class="suggestion-icon-wrap">
                      <Search size={13.5} strokeWidth={1.75} />
                    </span>
                    <span class="suggestion-title">{item.query}</span>
                    <span class="suggestion-meta">{copy.common.searchPlaceholder}</span>
                  {:else}
                    <FaviconBadge
                      src={item.favicon}
                      url={item.url}
                      title={item.title}
                      size={16}
                    />
                    <span class="suggestion-title">{item.title}</span>
                    <span class="suggestion-kind">
                      {item.isActiveTab ? copy.commandBar.groups.currentTab : item.kind}
                    </span>
                    <span class="suggestion-domain">{extractDisplayDomain(item.url).domain}</span>
                  {/if}
                </button>
              {/each}
            </div>
          {/each}
        </div>
      {/if}
    </div>
  {/if}

  <!-- macOS System Settings Floating Modal -->
  {#if mode === 'settings-modal' && snapshot}
    <div class="settings-modal-layer">
      <div
        class="settings-modal-frame"
        role="presentation"
        onclick={(e) => e.stopPropagation()}
        onkeydown={handleDialogKeydown}
      >
        <SettingsModal {snapshot} onClose={closeCurrentOverlay} />
      </div>
    </div>
  {/if}

  <!-- Quick Settings Menu Popover -->
  {#if mode === 'quick-settings' && snapshot && theme}
    <div
      class="sheet-popover menu-popover"
      style={`top: ${topBarHeight + 8}px;`}
      in:popoverIn={{ origin: 'top right' }}
      out:popoverOut={{ origin: 'top right' }}
      role="dialog"
      tabindex="-1"
      aria-label={copy.quickSettings.title}
      onclick={(e) => e.stopPropagation()}
      onkeydown={handleDialogKeydown}
    >
      {#if snapshot.updateStatus.phase === 'available' || snapshot.updateStatus.phase === 'downloaded'}
        <button
          type="button"
          class="menu-item accent"
          onclick={() => {
            if (snapshot?.updateStatus.phase === 'downloaded') {
              void window.aphrodite.installUpdate();
            } else {
              void window.aphrodite.openOverlay('settings-modal');
            }
          }}
        >
          <Sparkles size={14} strokeWidth={1.8} />
          <span class="menu-label">
            {snapshot.updateStatus.phase === 'downloaded'
              ? copy.quickSettings.updateReady
              : copy.quickSettings.updateAvailable}
          </span>
          {#if snapshot.updateStatus.latestVersion}
            <span class="menu-shortcut tabular-nums">v{snapshot.updateStatus.latestVersion}</span>
          {/if}
        </button>
        <div class="sheet-sep"></div>
      {/if}

      <button
        type="button"
        class="menu-item"
        onclick={() => void window.aphrodite.openOverlay('command-new')}
      >
        <Plus size={14} strokeWidth={1.75} />
        <span class="menu-label">{copy.shell.newTab}</span>
        <span class="menu-shortcut">{snapshot.settings.shortcutBindings.newTab}</span>
      </button>

      <button
        type="button"
        class="menu-item"
        onclick={() => void window.aphrodite.openNewWindow()}
      >
        <Plus size={14} strokeWidth={1.75} />
        <span class="menu-label">{copy.shell.newWindow}</span>
        <span class="menu-shortcut">Ctrl+N</span>
      </button>

      <button
        type="button"
        class="menu-item"
        onclick={() => void window.aphrodite.openIncognitoWindow()}
      >
        <EyeOff size={14} strokeWidth={1.75} />
        <span class="menu-label">{copy.quickSettings.newIncognito}</span>
        <span class="menu-shortcut">Ctrl+Shift+N</span>
      </button>

      <div class="sheet-sep"></div>

      <div class="menu-zoom-row">
        <span class="menu-zoom-title">{lang === 'en' ? 'Zoom' : '확대/축소'}</span>
        <div class="zoom-controls">
          <button
            type="button"
            class="icon-pill-btn"
            disabled={!isWebTab}
            title={lang === 'en' ? 'Zoom Out' : '축소'}
            aria-label={lang === 'en' ? 'Zoom Out' : '축소'}
            onclick={() => void window.aphrodite.setZoom('out')}
          >
            <Minus size={12} strokeWidth={1.85} />
          </button>
          <button
            type="button"
            class="zoom-value tabular-nums"
            disabled={!isWebTab}
            title={lang === 'en'
              ? `Reset to ${Math.round(defaultZoomFactor * 100)}%`
              : `${Math.round(defaultZoomFactor * 100)}%로 복원`}
            onclick={() => void window.aphrodite.setZoom('reset')}
          >
            {Math.round((activeTab?.zoomFactor ?? defaultZoomFactor) * 100)}%
          </button>
          <button
            type="button"
            class="icon-pill-btn"
            disabled={!isWebTab}
            title={lang === 'en' ? 'Zoom In' : '확대'}
            aria-label={lang === 'en' ? 'Zoom In' : '확대'}
            onclick={() => void window.aphrodite.setZoom('in')}
          >
            <Plus size={12} strokeWidth={1.85} />
          </button>
          <button
            type="button"
            class="icon-pill-btn"
            title={snapshot.isFullscreen
              ? (lang === 'en' ? 'Exit Fullscreen (F11)' : '전체화면 종료 (F11)')
              : (lang === 'en' ? 'Fullscreen (F11)' : '전체화면 (F11)')}
            aria-label={snapshot.isFullscreen
              ? (lang === 'en' ? 'Exit Fullscreen' : '전체화면 종료')
              : (lang === 'en' ? 'Fullscreen' : '전체화면')}
            onclick={() => void window.aphrodite.toggleFullscreenWindow()}
          >
            {#if snapshot.isFullscreen}
              <Minimize2 size={11.5} strokeWidth={1.75} />
            {:else}
              <Maximize2 size={11.5} strokeWidth={1.75} />
            {/if}
          </button>
        </div>
      </div>

      {#if isWebTab && activeTab}
        <div class="sheet-sep"></div>

        <button
          type="button"
          class="menu-item"
          onclick={() => void window.aphrodite.toggleSiteTransparency()}
        >
          <Layers size={14} strokeWidth={1.75} />
          <span class="menu-label">{copy.quickSettings.transparency}</span>
          <span class="status-pill" class:on={activeTab.isTransparentSite}>
            {activeTab.isTransparentSite ? 'ON' : 'OFF'}
          </span>
        </button>

        <button
          type="button"
          class="menu-item"
          onclick={() => void window.aphrodite.toggleSiteAdblock()}
        >
          <ShieldCheck size={14} strokeWidth={1.75} />
          <span class="menu-label">{copy.quickSettings.adblock}</span>
          <span class="status-pill" class:on={isSiteAdblockActive}>
            {isSiteAdblockActive ? 'ON' : 'OFF'}
          </span>
        </button>

        {#if !snapshot.isIncognito}
          <button
            type="button"
            class="menu-item"
            onclick={() => void window.aphrodite.toggleActiveBookmark()}
          >
            <Bookmark size={14} strokeWidth={1.75} />
            <span class="menu-label">
              {activeTab.isBookmarked ? copy.shell.bookmarkRemove : copy.shell.bookmarkAdd}
            </span>
            <span class="status-pill" class:on={activeTab.isBookmarked}>
              {activeTab.isBookmarked
                ? (lang === 'en' ? 'Saved' : '저장됨')
                : copy.common.save}
            </span>
          </button>
        {/if}
      {/if}

      {#if snapshot.downloads.length > 0}
        <div class="sheet-sep"></div>
        <button
          type="button"
          class="menu-item"
          onclick={() => void window.aphrodite.openOverlay('downloads')}
        >
          <Download size={14} strokeWidth={1.75} />
          <span class="menu-label">{copy.shell.downloads}</span>
          <span class="menu-shortcut tabular-nums">{snapshot.downloads.length}</span>
        </button>
      {/if}

      <div class="sheet-sep"></div>

      <button
        type="button"
        class="menu-item"
        onclick={() => void window.aphrodite.openOverlay('theme-studio')}
      >
        <Palette size={14} strokeWidth={1.75} />
        <span class="menu-label">{copy.quickSettings.appearance}</span>
        <span class="menu-shortcut">›</span>
      </button>

      <button
        type="button"
        class="menu-item"
        onclick={() => void window.aphrodite.openSettingsTab()}
      >
        <Settings size={14} strokeWidth={1.75} />
        <span class="menu-label">{copy.quickSettings.openSettings}</span>
        <span class="menu-shortcut">Ctrl+,</span>
      </button>

      <div class="sheet-sep"></div>

      <button
        type="button"
        class="menu-item danger"
        onclick={() => void window.aphrodite.quitApp()}
      >
        <Power size={14} strokeWidth={1.75} />
        <span class="menu-label">{lang === 'en' ? 'Quit' : '종료'}</span>
      </button>
    </div>
  {/if}

  <!-- Streamlined Quick Appearance Popover (Control Center style) -->
  {#if mode === 'theme-studio' && snapshot && theme}
    <div
      class="sheet-popover appearance-popover thin-scroll"
      style={`top: ${topBarHeight + 8}px;`}
      in:popoverIn={{ origin: 'top right' }}
      out:popoverOut={{ origin: 'top right' }}
      role="dialog"
      tabindex="-1"
      aria-label={copy.quickSettings.appearance}
      onclick={(e) => e.stopPropagation()}
      onkeydown={handleDialogKeydown}
    >
      <div class="popover-head">
        <span class="popover-title">{copy.quickSettings.appearance}</span>
        <button
          type="button"
          class="text-action-btn"
          onclick={() => void window.aphrodite.openSettingsTab()}
        >
          {copy.quickSettings.openSettings}
        </button>
      </div>

      <div class="cc-block">
        <div class="cc-label">{copy.settings.rows.colorScheme.title}</div>
        <SegmentedControl
          compact
          options={studio.colorSchemes}
          value={theme.colorScheme}
          onchange={(id) => void window.aphrodite.updateTheme({ colorScheme: id })}
        />
      </div>

      <div class="cc-block">
        <div class="cc-label">{copy.settings.rows.accentColor.title}</div>
        <div class="swatch-row">
          {#each ACCENT_SWATCHES as swatch (swatch.hex)}
            <button
              type="button"
              class="accent-swatch"
              class:active={theme.accentColor.toLowerCase() === swatch.hex.toLowerCase()}
              style={`background: ${swatch.hex};`}
              title={swatch.label}
              aria-label={`${copy.settings.rows.accentColor.title} ${swatch.label}`}
              onclick={() => void window.aphrodite.updateTheme({ accentColor: swatch.hex })}
            ></button>
          {/each}
          <GlassColorPicker
            compact
            label={copy.colorPicker.custom}
            dialogLabel={copy.colorPicker.title}
            svLabel={copy.colorPicker.svLabel}
            hueLabel={copy.colorPicker.hueLabel}
            hexLabel={copy.colorPicker.hexLabel}
            value={theme.accentColor}
            active={!ACCENT_SWATCHES.some(
              (s) => s.hex.toLowerCase() === theme.accentColor.toLowerCase()
            )}
            onchange={(hex) => void window.aphrodite.updateTheme({ accentColor: hex })}
          />
        </div>
      </div>

      <div class="cc-block">
        <div class="cc-label">{copy.settings.rows.material.title}</div>
        <div class="material-seg">
          <SegmentedControl
            compact
            options={studio.materials}
            value={theme.material}
            onchange={(id) => void window.aphrodite.updateTheme({ material: id })}
          />
        </div>
      </div>

      <label class="cc-slider" class:disabled={theme.material === 'solid'}>
        <div class="cc-slider-head">
          <span>{copy.settings.rows.glassOpacity.title}</span>
          <span class="tabular-nums">{Math.round(theme.glassOpacity * 100)}%</span>
        </div>
        <input
          type="range"
          min="0.2"
          max="0.95"
          step="0.01"
          disabled={theme.material === 'solid'}
          value={theme.glassOpacity}
          oninput={(e) =>
            void window.aphrodite.updateTheme({
              glassOpacity: Number((e.currentTarget as HTMLInputElement).value)
            })}
        />
      </label>

      <div class="sheet-sep"></div>

      <div class="cc-block">
        <div class="cc-label">{copy.settings.rows.scrollTopBarMode.title}</div>
        <SegmentedControl
          compact
          options={studio.scrollTopBarModes}
          value={theme.scrollTopBarMode}
          onchange={(id) => void window.aphrodite.updateTheme({ scrollTopBarMode: id })}
        />
      </div>

      <div class="cc-block">
        <div class="cc-label">{copy.settings.rows.dockNewTabPosition.title}</div>
        <SegmentedControl
          compact
          options={studio.dockNewTabPositions}
          value={theme.dockNewTabPosition ?? 'top'}
          onchange={(id) => void window.aphrodite.updateTheme({ dockNewTabPosition: id })}
        />
      </div>

      <div class="cc-block">
        <div class="cc-label">{copy.settings.rows.sidebarPosition.title}</div>
        <SegmentedControl
          compact
          options={studio.sidebarPositions}
          value={theme.sidebarPosition}
          onchange={(id) => void window.aphrodite.updateTheme({ sidebarPosition: id })}
        />
      </div>
    </div>
  {/if}

  <!-- Downloads Popover -->
  {#if mode === 'downloads' && snapshot}
    <div
      class="sheet-popover downloads-popover"
      style={`top: ${topBarHeight + 8}px;`}
      in:popoverIn={{ origin: 'top right' }}
      out:popoverOut={{ origin: 'top right' }}
      role="dialog"
      tabindex="-1"
      aria-label={copy.downloads.title}
      onclick={(e) => e.stopPropagation()}
      onkeydown={handleDialogKeydown}
    >
      <div class="popover-head">
        <span class="popover-title">{copy.downloads.title}</span>
        <button
          type="button"
          class="text-action-btn"
          onclick={() => void window.aphrodite.clearCompletedDownloads()}
        >
          {copy.downloads.clearDone}
        </button>
      </div>

      {#if snapshot.downloads.length === 0}
        <div class="empty-state">{copy.downloads.empty}</div>
      {:else}
        <div class="download-list thin-scroll">
          {#each snapshot.downloads as dl (dl.id)}
            <div class="download-row">
              <div class="download-meta">
                <div class="download-name" title={dl.fileName}>{dl.fileName}</div>
                <div class="download-sub tabular-nums">
                  {#if dl.state === 'progressing'}
                    {formatBytes(dl.receivedBytes)}
                    {dl.totalBytes > 0
                      ? ` / ${formatBytes(dl.totalBytes)} (${Math.round((dl.receivedBytes / dl.totalBytes) * 100)}%)`
                      : ''}
                  {:else if dl.state === 'completed'}
                    {copy.downloads.completed} · {formatBytes(dl.totalBytes || dl.receivedBytes)}
                  {:else if dl.state === 'cancelled'}
                    {copy.downloads.cancelled}
                  {:else}
                    {copy.downloads.interrupted}
                  {/if}
                </div>
                {#if dl.state === 'progressing' && dl.totalBytes > 0}
                  <div class="progress-track">
                    <div
                      class="progress-fill"
                      style={`width: ${Math.min(100, Math.round((dl.receivedBytes / dl.totalBytes) * 100))}%`}
                    ></div>
                  </div>
                {/if}
              </div>
              <div class="download-actions">
                {#if dl.state === 'progressing'}
                  <button
                    type="button"
                    class="icon-pill-btn"
                    title={copy.downloads.cancel}
                    aria-label={copy.downloads.cancel}
                    onclick={() => void window.aphrodite.cancelDownload(dl.id)}
                  >
                    <X size={12} />
                  </button>
                {:else if dl.state === 'completed'}
                  <button
                    type="button"
                    class="icon-pill-btn"
                    title={copy.downloads.showInFolder}
                    aria-label={copy.downloads.showInFolder}
                    onclick={() => void window.aphrodite.showDownloadInFolder(dl.id)}
                  >
                    <FolderOpen size={12} />
                  </button>
                {/if}
              </div>
            </div>
          {/each}
        </div>
      {/if}
    </div>
  {/if}

  <!-- Save Password Prompt -->
  {#if mode === 'password-prompt' && pendingPwPrompt}
    <div
      class="sheet-popover password-popover"
      style={`top: ${topBarHeight + 8}px;`}
      in:popoverIn={{ origin: 'top right' }}
      out:popoverOut={{ origin: 'top right' }}
      role="dialog"
      tabindex="-1"
      aria-label={copy.passwordPrompt.title}
      onclick={(e) => e.stopPropagation()}
      onkeydown={handleDialogKeydown}
    >
      <div class="pw-head">
        <span class="pw-icon-wrap">
          <KeyRound size={15} strokeWidth={1.75} />
        </span>
        <div class="pw-copy">
          <div class="dialog-title">{copy.passwordPrompt.title}</div>
          <div class="dialog-sub">{pendingPwPrompt.origin} · {pendingPwPrompt.username}</div>
        </div>
      </div>
      <div class="dialog-actions">
        <button
          type="button"
          class="action-pill"
          onclick={() => void window.aphrodite.resolvePasswordPrompt(false)}
        >
          {copy.passwordPrompt.neverButton}
        </button>
        <button
          type="button"
          class="action-pill primary"
          onclick={() => void window.aphrodite.resolvePasswordPrompt(true)}
        >
          {copy.passwordPrompt.saveButton}
        </button>
      </div>
    </div>
  {/if}

  <!-- Autofill Credential Picker -->
  {#if mode === 'autofill-picker' && pendingAutofill}
    <div
      class="sheet-popover autofill-popover"
      style={`left: ${pendingAutofill.anchorRect.x}px; top: ${pendingAutofill.anchorRect.y}px; width: ${Math.max(200, pendingAutofill.anchorRect.width)}px;`}
      in:popoverIn={{ origin: 'top left' }}
      out:popoverOut={{ origin: 'top left' }}
      role="listbox"
      tabindex="-1"
      aria-label={copy.autofillPicker.title}
      onclick={(e) => e.stopPropagation()}
      onkeydown={handleDialogKeydown}
    >
      <div class="autofill-label">{extractDisplayDomain(pendingAutofill.origin).domain}</div>
      {#each pendingAutofill.candidates as cred (cred.id)}
        <button
          type="button"
          class="menu-item"
          onclick={() => void window.aphrodite.selectAutofillCredential(cred.id)}
        >
          <KeyRound size={13} strokeWidth={1.7} />
          <span class="menu-label">{cred.username}</span>
        </button>
      {/each}
    </div>
  {/if}

  <!-- Hardware Device Picker Modal -->
  {#if mode === 'device-picker' && pendingDevice}
    <div class="settings-modal-layer">
      <div
        class="device-modal"
        in:modalIn
        out:modalOut
        role="dialog"
        tabindex="-1"
        aria-label={copy.devicePicker.title}
        onclick={(e) => e.stopPropagation()}
        onkeydown={handleDialogKeydown}
      >
        <div class="device-head">
          <div class="dialog-title">
            {copy.devicePicker.kinds[pendingDevice.deviceType]} — {copy.devicePicker.title}
          </div>
          <div class="dialog-sub">{pendingDevice.origin}</div>
        </div>

        <div class="device-list thin-scroll">
          {#if pendingDevice.devices.length === 0}
            <div class="empty-state">
              {copy.devicePicker.noDevices}
            </div>
          {:else}
            {#each pendingDevice.devices as dev (dev.id)}
              <button
                type="button"
                class="device-item"
                class:selected={selectedDeviceId === dev.id}
                onclick={() => (selectedDeviceId = dev.id)}
                ondblclick={() =>
                  void window.aphrodite.resolveDevicePicker(pendingDevice.requestId, dev.id)}
              >
                <span class="device-name">{dev.name}</span>
                {#if dev.vendorId !== undefined && dev.productId !== undefined}
                  <span class="device-ids tabular-nums">
                    {dev.vendorId.toString(16).padStart(4, '0')}:{dev.productId
                      .toString(16)
                      .padStart(4, '0')}
                  </span>
                {/if}
              </button>
            {/each}
          {/if}
        </div>

        <div class="dialog-actions">
          <button
            type="button"
            class="action-pill"
            onclick={() =>
              void window.aphrodite.resolveDevicePicker(pendingDevice.requestId, null)}
          >
            {copy.devicePicker.cancelButton}
          </button>
          <button
            type="button"
            class="action-pill primary"
            disabled={!selectedDeviceId}
            onclick={() =>
              selectedDeviceId &&
              void window.aphrodite.resolveDevicePicker(
                pendingDevice.requestId,
                selectedDeviceId
              )}
          >
            {copy.devicePicker.allowButton}
          </button>
        </div>
      </div>
    </div>
  {/if}
  {/if}
</div>

<style>
  .overlay-theme-root {
    position: fixed;
    inset: 0;
    pointer-events: none;
    color: var(--ink-1);
    font-family: var(--font-sans);
  }

  .overlay-backdrop {
    position: fixed;
    inset: 0;
    background: transparent;
    pointer-events: auto;
  }

  .overlay-backdrop.dim-command {
    background: rgba(0, 0, 0, 0.36);
  }

  .overlay-backdrop.dim-command.light {
    background: rgba(0, 0, 0, 0.16);
  }

  .overlay-backdrop.dim-modal {
    background: rgba(0, 0, 0, 0.44);
  }

  .overlay-backdrop.dim-modal.light {
    background: rgba(0, 0, 0, 0.20);
  }

  /* ========================================================================
     Dedicated Floating Dock Surface (Option 3 Capsule + 3rd-Video Sliding Pill)
     ======================================================================== */
  .dock-stage {
    position: fixed;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: flex-start;
    padding-left: 10px;
    pointer-events: none;
  }

  .dock-stage.side-right {
    justify-content: flex-end;
    padding-left: 0;
  }

  .dock-edge-sensor {
    position: fixed;
    top: 0;
    bottom: 0;
    left: 0;
    width: 16px;
    pointer-events: auto;
  }

  .dock-stage.side-right .dock-edge-sensor {
    left: auto;
    right: 0;
  }

  .dock-cluster {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    pointer-events: auto;
    will-change: transform, opacity;
    transition:
      transform 360ms cubic-bezier(0.22, 1, 0.36, 1),
      opacity 260ms cubic-bezier(0.22, 1, 0.36, 1);
  }

  .dock-cluster.hidden {
    transform: translate3d(calc(-100% - 24px), 0, 0) scale(0.92);
    opacity: 0;
    pointer-events: none;
  }

  .dock-stage.side-right .dock-cluster.hidden {
    transform: translate3d(calc(100% + 24px), 0, 0) scale(0.92);
  }

  .overlay-theme-root[data-animations="off"] .dock-cluster {
    transition-duration: 0ms;
  }

  @media (prefers-reduced-motion: reduce) {
    .dock-cluster {
      transition-duration: 0ms;
    }
  }

  .dock-capsule {
    position: relative;
    width: 56px;
    padding: 4px;
    overflow: hidden;
    border-radius: 28px;
    display: flex;
    flex-direction: column;
    align-items: center;
    background: rgba(42, 42, 46, 0.90);
    backdrop-filter: blur(28px) saturate(160%);
    -webkit-backdrop-filter: blur(28px) saturate(160%);
    border: none;
    box-shadow:
      0 10px 30px rgba(0, 0, 0, 0.42),
      inset 0 0 0 1px rgba(255, 255, 255, 0.06);
  }

  .dock-stage.light .dock-capsule {
    background: rgba(246, 246, 250, 0.90);
    box-shadow:
      0 16px 36px rgba(0, 0, 0, 0.14),
      inset 0 0 0 1px rgba(0, 0, 0, 0.09),
      inset 0 1px 0 rgba(255, 255, 255, 0.84);
  }

  .dock-sliding-pill {
    position: absolute;
    left: 4px;
    top: 0;
    width: 48px;
    height: 48px;
    border-radius: 24px;
    background: rgba(126, 126, 134, 0.48);
    border: none;
    pointer-events: none;
    z-index: 1;
    will-change: transform;
    transform-origin: center center;
  }

  .dock-stage.light .dock-sliding-pill {
    background: rgba(0, 0, 0, 0.08);
    border: none;
  }

  .dock-essentials {
    display: flex;
    flex-direction: column;
    align-items: center;
    width: 100%;
    flex-shrink: 0;
  }

  .dock-tab-scroll {
    width: 100%;
    overflow: visible;
    scrollbar-width: none;
  }

  .dock-tab-scroll.scrollable {
    overflow-y: auto;
    overflow-x: hidden;
    scrollbar-width: none;
  }

  .dock-tab-scroll::-webkit-scrollbar {
    display: none;
  }

  .dock-tab-list {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    width: 100%;
  }

  .dock-slot-wrap {
    position: relative;
    z-index: 2;
    width: 48px;
    height: 48px;
    flex-shrink: 0;
  }

  .dock-slot {
    position: relative;
    z-index: 2;
    width: 48px;
    height: 48px;
    padding: 0;
    border: none;
    border-radius: 24px;
    background: transparent;
    color: var(--ink-1);
    display: grid;
    place-items: center;
    flex-shrink: 0;
    cursor: pointer;
    user-select: none;
    outline: none;
    transition: opacity 130ms var(--ease-apple);
  }

  .dock-slot.sleeping {
    opacity: 0.52;
  }

  .dock-slot:focus-visible {
    outline: 1.5px solid var(--accent-ring);
    outline-offset: 2px;
  }

  .dock-icon-wrap {
    width: 26px;
    height: 26px;
    border-radius: 8px;
    overflow: hidden;
    display: grid;
    place-items: center;
    transition: transform 180ms cubic-bezier(0.22, 1, 0.36, 1);
  }

  .dock-slot:hover .dock-icon-wrap,
  .dock-slot.active .dock-icon-wrap {
    transform: scale(1.06);
  }

  .dock-plus-slot {
    color: rgba(245, 245, 247, 0.88);
    transition:
      color 130ms var(--ease-apple),
      transform 120ms var(--ease-press);
  }

  .dock-plus-slot:active {
    transform: scale(0.94);
  }

  .dock-stage.light .dock-plus-slot {
    color: rgba(29, 29, 31, 0.86);
  }

  .dock-preview-card {
    position: fixed;
    left: 78px;
    width: 232px;
    padding: 8px;
    border-radius: 18px;
    background: rgba(36, 36, 40, 0.95);
    backdrop-filter: blur(28px) saturate(165%);
    -webkit-backdrop-filter: blur(28px) saturate(165%);
    border: 1px solid rgba(255, 255, 255, 0.09);
    box-shadow: 0 12px 26px rgba(0, 0, 0, 0.40);
    transform: translate3d(0, -50%, 0);
    transform-origin: left center;
    pointer-events: none;
    z-index: 20;
    will-change: transform, opacity;
  }

  .dock-stage.side-right .dock-preview-card {
    left: auto;
    right: 78px;
    transform-origin: right center;
  }

  .dock-stage.light .dock-preview-card {
    background: rgba(248, 248, 252, 0.95);
    border-color: rgba(0, 0, 0, 0.09);
    box-shadow:
      0 18px 40px rgba(0, 0, 0, 0.16),
      inset 0 1px 0 rgba(255, 255, 255, 0.88);
  }

  .dock-preview-thumb {
    width: 216px;
    height: 126px;
    border-radius: 12px;
    overflow: hidden;
    background: #141417;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .dock-stage.light .dock-preview-thumb {
    background: rgba(0, 0, 0, 0.05);
  }

  .dock-preview-img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .dock-preview-fallback {
    width: 100%;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    background: radial-gradient(circle at 50% 42%, rgba(255, 255, 255, 0.05), rgba(14, 14, 17, 0.96));
  }

  .dock-stage.light .dock-preview-fallback {
    background: radial-gradient(circle at 50% 42%, rgba(255, 255, 255, 0.9), rgba(232, 232, 238, 0.95));
  }

  .dock-preview-footer {
    padding: 7px 4px 2px;
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .dock-preview-title {
    font-size: 12.5px;
    font-weight: 580;
    line-height: 1.3;
    color: #f5f5f7;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .dock-stage.light .dock-preview-title {
    color: #1d1d1f;
  }

  .dock-preview-meta {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }

  .dock-preview-domain {
    font-size: 11px;
    line-height: 1.3;
    color: var(--ink-3);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    flex: 1;
    min-width: 0;
  }

  .dock-preview-badge {
    flex-shrink: 0;
    padding: 1px 6px;
    border-radius: 999px;
    font-size: 10px;
    font-weight: 560;
    line-height: 1.4;
    color: rgba(245, 245, 247, 0.78);
    background: rgba(255, 255, 255, 0.09);
  }

  .dock-stage.light .dock-preview-badge {
    color: rgba(29, 29, 31, 0.74);
    background: rgba(0, 0, 0, 0.07);
  }

  /* ========================================================================
     Caelestia-Style Concave-Fillet Top Notch
     ======================================================================== */
  .top-notch-trigger {
    position: fixed;
    top: 0;
    left: 50%;
    transform: translateX(-50%);
    width: min(460px, calc(100vw - 340px));
    height: 8px;
    pointer-events: auto;
  }

  .top-notch-trigger.expanded {
    height: 14px;
  }

  .top-caption-trigger {
    position: fixed;
    top: 0;
    right: 0;
    width: 164px;
    height: calc(var(--stage-pad, 6px) + 6px);
    pointer-events: auto;
  }

  .top-caption-trigger.expanded {
    height: 18px;
  }

  :global(.island-icon) {
    flex-shrink: 0;
    color: var(--ink-2);
  }

  :global(.island-icon.secure) {
    color: var(--ink-2);
  }

  .caelestia-notch-wrap {
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    height: 92px;
    pointer-events: none;
  }

  .caelestia-notch-bridge {
    position: fixed;
    top: 0;
    left: 50%;
    transform: translateX(-50%);
    width: min(calc(100vw - 48px), 680px);
    height: var(--stage-pad, 6px);
    pointer-events: auto;
    cursor: grab;
  }

  .caelestia-notch-stage {
    position: fixed;
    top: var(--stage-pad, 6px);
    left: var(--stage-pad, 6px);
    right: var(--stage-pad, 6px);
    height: 84px;
    overflow: hidden;
    display: flex;
    justify-content: center;
    align-items: flex-start;
    pointer-events: none;
  }

  .caelestia-notch {
    position: relative;
    width: min(calc(100vw - 48px), 680px);
    height: 46px;
    padding: 0 14px;
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    gap: 12px;
    border-radius: 0 0 20px 20px;
    border-bottom: none;
    background: var(--notch-fill);
    backdrop-filter: var(--sheet-blur);
    box-shadow: 0 16px 38px rgba(0, 0, 0, 0.48);
    cursor: grab;
    pointer-events: auto;
    will-change: transform, opacity;
  }

  .caelestia-caption-hover-pad {
    position: fixed;
    top: 0;
    right: 0;
    width: 168px;
    height: 56px;
    pointer-events: none;
  }

  .caelestia-caption-bridge-top {
    position: absolute;
    top: 0;
    right: 0;
    width: 168px;
    height: var(--stage-pad, 6px);
    pointer-events: auto;
  }

  .caelestia-caption-bridge-right {
    position: absolute;
    top: 0;
    right: 0;
    width: var(--stage-pad, 6px);
    height: 56px;
    pointer-events: auto;
  }

  .caelestia-caption-stage {
    position: fixed;
    top: var(--stage-pad, 6px);
    right: var(--stage-pad, 6px);
    width: 220px;
    height: 84px;
    border-top-right-radius: var(--stage-radius, 15px);
    overflow: hidden;
    pointer-events: none;
  }

  .caelestia-caption-notch {
    position: absolute;
    top: 0;
    right: 0;
    height: 40px;
    padding: 0 8px 2px 10px;
    display: flex;
    align-items: center;
    gap: 2px;
    border-radius: 0 var(--stage-radius, 15px) 0 22px;
    background: var(--notch-fill);
    border: none;
    box-shadow: -6px 10px 24px rgba(0, 0, 0, 0.38);
    pointer-events: auto;
    transform-origin: 100% 0%;
    will-change: transform, opacity;
  }

  .caelestia-caption-notch.light {
    background: #f5f5f9;
    box-shadow: -6px 10px 24px rgba(0, 0, 0, 0.14);
  }

  .caption-fillet {
    position: absolute;
    width: 16px;
    height: 16px;
    fill: var(--notch-fill);
    pointer-events: none;
  }

  .caption-fillet.top-left {
    top: 0;
    left: -16px;
  }

  .caption-fillet.bottom-right {
    right: 0;
    bottom: -16px;
  }

  .notch-caption-btn {
    width: 34px;
    height: 26px;
    border: none;
    border-radius: 8px;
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

  .notch-caption-btn:hover {
    background: rgba(255, 255, 255, 0.09);
    color: var(--ink-1);
  }

  .caelestia-caption-notch.light .notch-caption-btn:hover {
    background: rgba(0, 0, 0, 0.065);
  }

  .notch-caption-btn.close:hover {
    background: #e81123;
    color: #ffffff;
  }

  .caelestia-notch.light {
    background: var(--notch-fill);
    box-shadow: 0 14px 34px rgba(0, 0, 0, 0.14);
  }

  .notch-fillet {
    position: absolute;
    top: 0;
    width: 16px;
    height: 16px;
    fill: var(--notch-fill);
    pointer-events: none;
  }

  .notch-fillet.left {
    left: -16px;
  }

  .notch-fillet.right {
    right: -16px;
  }

  .notch-nav-group,
  .notch-actions-group {
    display: flex;
    align-items: center;
    gap: 2px;
    min-width: 88px;
  }

  .notch-nav-group {
    justify-content: flex-start;
  }

  .notch-actions-group {
    justify-content: flex-end;
  }

  .notch-icon-btn {
    width: 26px;
    height: 26px;
    display: grid;
    place-items: center;
    border: none;
    border-radius: 8px;
    background: transparent;
    color: var(--ink-3);
    opacity: 0.78;
    cursor: pointer;
    outline: none;
    transition:
      background 120ms var(--ease-apple),
      color 120ms var(--ease-apple),
      opacity 120ms var(--ease-apple),
      transform 120ms var(--ease-press);
  }

  .caelestia-notch:hover .notch-icon-btn:not(:disabled):not(.shield-off) {
    opacity: 1;
    color: var(--ink-2);
  }

  .notch-icon-btn.shield-off {
    opacity: 0.32;
  }

  .caelestia-notch:hover .notch-icon-btn.shield-off:not(:disabled) {
    opacity: 0.52;
  }

  .notch-icon-btn.bookmarked {
    color: var(--accent);
    opacity: 1;
  }

  .notch-icon-btn:hover:not(:disabled) {
    background: rgba(255, 255, 255, 0.08);
    color: var(--ink-1);
    opacity: 1;
  }

  .notch-icon-btn.bookmarked:hover:not(:disabled) {
    background: rgba(255, 255, 255, 0.08);
    color: var(--accent);
  }

  .caelestia-notch.light .notch-icon-btn:hover:not(:disabled) {
    background: rgba(0, 0, 0, 0.065);
  }

  .notch-icon-btn:active:not(:disabled) {
    transform: scale(0.94);
  }

  .notch-icon-btn:disabled {
    opacity: 0.28;
    cursor: default;
  }

  .notch-center-slot {
    display: flex;
    justify-content: center;
    align-items: center;
    height: 100%;
    min-width: 0;
  }

  .notch-url-pill {
    width: min(100%, 336px);
    min-width: 0;
    height: 28px;
    padding: 0 11px;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    border: 1px solid rgba(255, 255, 255, 0.075);
    border-radius: 10px;
    background: rgba(255, 255, 255, 0.055);
    color: #f5f5f7;
    font-size: 12.5px;
    cursor: text;
    outline: none;
    transition:
      background 120ms var(--ease-apple),
      border-color 120ms var(--ease-apple);
  }

  .caelestia-notch.light .notch-url-pill {
    background: rgba(0, 0, 0, 0.05);
    border-color: rgba(0, 0, 0, 0.07);
    color: var(--ink-1);
  }

  .notch-url-pill:hover {
    background: rgba(255, 255, 255, 0.09);
    border-color: rgba(255, 255, 255, 0.13);
  }

  .caelestia-notch.light .notch-url-pill:hover {
    background: rgba(0, 0, 0, 0.08);
    border-color: rgba(0, 0, 0, 0.11);
  }

  .notch-url-domain {
    font-weight: 540;
    letter-spacing: -0.01em;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* ========================================================================
     Zen Browser Floating Command Bar
     ======================================================================== */
  .command-shell {
    position: fixed;
    top: 22vh;
    left: 50%;
    transform: translate3d(-50%, 0, 0);
    width: min(580px, calc(100vw - 48px));
    display: flex;
    flex-direction: column;
    gap: 8px;
    pointer-events: auto;
    will-change: transform, opacity;
  }

  .command-shell.direction-up {
    top: auto;
    bottom: 22vh;
    flex-direction: column-reverse;
  }

  .command-shell.standby-catcher {
    opacity: 0;
    pointer-events: none;
  }

  .command-capsule {
    height: 50px;
    padding: 0 12px 0 16px;
    display: flex;
    align-items: center;
    gap: 11px;
    border-radius: 16px;
    border: 1px solid var(--border-hairline);
    background: var(--sheet-bg);
    backdrop-filter: var(--sheet-blur);
    box-shadow: var(--sheet-shadow);
    flex-shrink: 0;
  }

  :global(.command-search-icon) {
    flex-shrink: 0;
    color: var(--ink-3);
  }

  .command-input {
    flex: 1;
    min-width: 0;
    height: 100%;
    padding: 0;
    border: none;
    background: transparent;
    color: var(--ink-1);
    font-size: 15px;
    font-weight: 450;
    letter-spacing: -0.01em;
    outline: none;
  }

  .command-input::placeholder {
    color: var(--ink-3);
  }

  .command-ai-hint {
    height: 26px;
    padding: 0 8px;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
    border: none;
    border-radius: 8px;
    background: var(--fill-1);
    color: var(--ink-2);
    font-size: 11px;
    font-weight: 550;
    cursor: pointer;
    transition:
      background 120ms var(--ease-apple),
      color 120ms var(--ease-apple);
  }

  .command-ai-hint:hover {
    background: var(--accent-soft);
    color: var(--accent);
  }

  .command-ai-hint kbd {
    font-family: var(--font-sans);
    font-size: 10.5px;
    font-weight: 500;
    opacity: 0.78;
  }

  .command-suggestions {
    max-height: min(52vh, 380px);
    overflow-y: auto;
    padding: 6px;
    border-radius: 14px;
    border: 1px solid var(--border-hairline);
    background: var(--sheet-bg);
    backdrop-filter: var(--sheet-blur);
    box-shadow: var(--sheet-shadow);
  }

  .suggestion-group {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .suggestion-group-label {
    padding: 6px 10px 4px;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.01em;
    color: var(--ink-3);
  }

  .suggestion-divider {
    height: 1px;
    margin: 6px 8px;
    background: var(--border-hairline);
  }

  .suggestion-row {
    width: 100%;
    height: 38px;
    padding: 0 10px;
    display: flex;
    align-items: center;
    gap: 10px;
    border: none;
    border-radius: 10px;
    background: transparent;
    color: var(--ink-1);
    font-size: 13px;
    text-align: left;
    cursor: pointer;
    transition: background 100ms var(--ease-apple);
  }

  .suggestion-row:hover,
  .suggestion-row.active {
    background: var(--fill-active);
  }

  .suggestion-icon-wrap {
    width: 18px;
    height: 18px;
    display: grid;
    place-items: center;
    flex-shrink: 0;
    color: var(--ink-3);
  }

  .suggestion-title {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 480;
  }

  .suggestion-kind,
  .suggestion-meta {
    flex-shrink: 0;
    padding: 2px 6px;
    border-radius: 6px;
    background: var(--fill-1);
    color: var(--ink-2);
    font-size: 10.5px;
    font-weight: 500;
  }

  .suggestion-domain {
    flex-shrink: 0;
    max-width: 140px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--ink-3);
    font-size: 11.5px;
  }

  /* ========================================================================
     Floating Modal Layer (SettingsModal & Device Picker)
     ======================================================================== */
  .settings-modal-layer {
    position: fixed;
    inset: 0;
    display: grid;
    place-items: center;
    padding: 24px;
    pointer-events: none;
  }

  .settings-modal-frame {
    max-width: 100%;
    max-height: 100%;
    pointer-events: auto;
  }

  /* ========================================================================
     Shared Frosted Floating Popovers (Quick Settings / Appearance / Downloads)
     ======================================================================== */
  .sheet-popover {
    position: fixed;
    right: 10px;
    padding: 6px;
    border-radius: var(--radius-floating);
    border: 1px solid var(--border-hairline);
    background: var(--sheet-bg);
    backdrop-filter: var(--sheet-blur);
    box-shadow: var(--sheet-shadow);
    pointer-events: auto;
    will-change: transform, opacity;
  }

  .sheet-sep {
    height: 1px;
    margin: 5px 6px;
    background: var(--border-hairline);
  }

  .menu-popover {
    width: 248px;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .menu-item {
    width: 100%;
    height: 32px;
    padding: 0 9px;
    display: flex;
    align-items: center;
    gap: 9px;
    border: none;
    border-radius: 9px;
    background: transparent;
    color: var(--ink-1);
    font-size: 12.5px;
    text-align: left;
    cursor: pointer;
    transition: background 100ms var(--ease-apple);
  }

  .menu-item:hover {
    background: var(--fill-2);
  }

  .menu-item.accent {
    background: var(--accent-soft);
    color: var(--accent);
    font-weight: 550;
  }

  .menu-item.accent:hover {
    background: color-mix(in srgb, var(--accent) 24%, transparent);
  }

  .menu-item.danger {
    color: var(--danger);
  }

  .menu-item.danger:hover {
    background: var(--danger-soft);
  }

  .menu-label {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .menu-shortcut {
    color: var(--ink-3);
    font-size: 11px;
  }

  .status-pill {
    padding: 2px 7px;
    border-radius: 999px;
    background: var(--fill-1);
    color: var(--ink-3);
    font-size: 10px;
    font-weight: 600;
  }

  .status-pill.on {
    background: var(--accent-soft);
    color: var(--accent);
  }

  .menu-zoom-row {
    height: 34px;
    padding: 0 6px 0 9px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .menu-zoom-title {
    font-size: 12px;
    color: var(--ink-2);
  }

  .zoom-controls {
    display: flex;
    align-items: center;
    gap: 3px;
  }

  .icon-pill-btn {
    width: 24px;
    height: 24px;
    display: grid;
    place-items: center;
    border: none;
    border-radius: 7px;
    background: var(--fill-1);
    color: var(--ink-1);
    cursor: pointer;
    transition: background 100ms var(--ease-apple);
  }

  .icon-pill-btn:hover:not(:disabled) {
    background: var(--fill-2);
  }

  .icon-pill-btn:disabled {
    opacity: 0.35;
    cursor: default;
  }

  .zoom-value {
    min-width: 44px;
    height: 24px;
    padding: 0 6px;
    border: none;
    border-radius: 7px;
    background: transparent;
    color: var(--ink-1);
    font-size: 11.5px;
    font-weight: 550;
    cursor: pointer;
  }

  .zoom-value:hover:not(:disabled) {
    background: var(--fill-1);
  }

  .zoom-value:disabled {
    opacity: 0.35;
    cursor: default;
  }

  /* Quick Appearance Popover (Control Center style) */
  .appearance-popover {
    width: 340px;
    max-height: calc(100vh - 60px);
    overflow-y: auto;
    padding: 12px;
    display: flex;
    flex-direction: column;
    gap: 11px;
  }

  .popover-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 2px;
  }

  .popover-title {
    font-size: 13px;
    font-weight: 620;
    color: var(--ink-1);
  }

  .text-action-btn {
    border: none;
    background: transparent;
    color: var(--accent);
    font-size: 11.5px;
    font-weight: 550;
    padding: 3px 6px;
    border-radius: 6px;
    cursor: pointer;
    transition: background 110ms var(--ease-apple);
  }

  .text-action-btn:hover {
    background: var(--accent-soft);
  }

  .cc-block {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .cc-label {
    font-size: 11px;
    font-weight: 600;
    color: var(--ink-2);
    padding: 0 2px;
  }

  .swatch-row {
    display: flex;
    align-items: center;
    gap: 7px;
    flex-wrap: wrap;
    padding: 2px;
  }

  .accent-swatch {
    width: 22px;
    height: 22px;
    border: none;
    border-radius: 999px;
    cursor: pointer;
    box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.16);
    transition:
      transform 140ms var(--ease-spring),
      box-shadow 140ms var(--ease-apple);
  }

  .accent-swatch:hover {
    transform: scale(1.1);
  }

  .accent-swatch.active {
    box-shadow:
      0 0 0 2px var(--sheet-bg),
      0 0 0 4px var(--ink-1);
  }

  .material-seg :global(.seg-btn) {
    flex: 1 0 auto;
    min-width: 0;
    padding: 0 7px;
    font-size: 11px;
  }

  .cc-slider.disabled {
    opacity: 0.45;
  }

  .cc-slider {
    display: flex;
    flex-direction: column;
    gap: 5px;
    padding: 0 2px;
  }

  .cc-slider-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 11px;
    font-weight: 600;
    color: var(--ink-2);
  }

  /* Downloads Popover */
  .downloads-popover {
    width: 312px;
    padding: 10px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .download-list {
    max-height: 280px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .download-row {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 9px;
    border-radius: 10px;
    background: var(--fill-1);
  }

  .download-meta {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .download-name {
    font-size: 12.5px;
    font-weight: 520;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .download-sub {
    font-size: 11px;
    color: var(--ink-2);
  }

  .progress-track {
    height: 3px;
    border-radius: 999px;
    background: var(--fill-2);
    overflow: hidden;
    margin-top: 2px;
  }

  .progress-fill {
    height: 100%;
    border-radius: 999px;
    background: var(--accent);
    transition: width 160ms var(--ease-apple);
  }

  .download-actions {
    flex-shrink: 0;
  }

  /* Password & Autofill Popovers */
  .password-popover {
    width: 300px;
    padding: 14px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .pw-head {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .pw-icon-wrap {
    width: 32px;
    height: 32px;
    display: grid;
    place-items: center;
    flex-shrink: 0;
    border-radius: 9px;
    background: var(--accent-soft);
    color: var(--accent);
  }

  .pw-copy {
    min-width: 0;
  }

  .autofill-popover {
    right: auto;
    padding: 6px;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .autofill-label {
    padding: 4px 9px 3px;
    font-size: 10.5px;
    font-weight: 600;
    color: var(--ink-3);
  }

  /* Device Picker Modal */
  .device-modal {
    width: min(400px, calc(100vw - 48px));
    padding: 18px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    border-radius: var(--radius-modal);
    border: 1px solid var(--border-hairline);
    background: var(--sheet-bg);
    backdrop-filter: var(--sheet-blur);
    box-shadow: var(--sheet-shadow);
    pointer-events: auto;
    will-change: transform, opacity;
  }

  .device-head {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .dialog-title {
    font-size: 14px;
    font-weight: 620;
    color: var(--ink-1);
  }

  .dialog-sub {
    font-size: 12px;
    color: var(--ink-2);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .device-list {
    max-height: 220px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .device-item {
    width: 100%;
    padding: 10px 11px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    border: none;
    border-radius: 10px;
    background: var(--fill-1);
    color: var(--ink-1);
    font-size: 12.5px;
    text-align: left;
    cursor: pointer;
    transition: background 110ms var(--ease-apple);
  }

  .device-item:hover {
    background: var(--fill-2);
  }

  .device-item.selected {
    background: var(--accent-soft);
    color: var(--ink-1);
  }

  .device-name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 500;
  }

  .device-ids {
    flex-shrink: 0;
    font-size: 11px;
    color: var(--ink-3);
  }

  .empty-state {
    padding: 16px 10px;
    text-align: center;
    font-size: 12px;
    color: var(--ink-2);
  }

  .dialog-actions {
    display: flex;
    justify-content: flex-end;
    gap: 7px;
  }

  .action-pill {
    height: 30px;
    padding: 0 14px;
    border: none;
    border-radius: 9px;
    background: var(--fill-1);
    color: var(--ink-1);
    font-size: 12.5px;
    font-weight: 550;
    cursor: pointer;
    transition:
      background 110ms var(--ease-apple),
      opacity 110ms var(--ease-apple);
  }

  .action-pill:hover:not(:disabled) {
    background: var(--fill-2);
  }

  .action-pill.primary {
    background: var(--accent);
    color: var(--accent-fg);
  }

  .action-pill.primary:hover:not(:disabled) {
    filter: brightness(1.06);
  }

  .action-pill:disabled {
    opacity: 0.4;
    cursor: default;
  }
</style>
