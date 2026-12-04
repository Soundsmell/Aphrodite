<script lang="ts">
  import { onMount, tick } from 'svelte';
  import {
    Bookmark,
    Download,
    EyeOff,
    FolderOpen,
    KeyRound,
    Layers,
    Maximize2,
    Minimize2,
    Minus,
    Palette,
    Plus,
    Power,
    Search,
    Settings,
    ShieldCheck,
    Sparkles,
    X
  } from 'lucide-svelte';
  import {
    DEFAULT_SHORTCUT_BINDINGS,
    type BrowserSnapshot,
    type SearchMode
  } from '@shared/types/settings';
  import { matchesShortcut } from '@shared/utils/shortcuts';
  import { MOTION_PRESETS } from '@shared/utils/motion';
  import {
    buildGoogleAiModeUrl,
    extractDisplayDomain,
    isInternalSettingsUrl
  } from '@shared/utils/url';
  import FaviconBadge from '../components/FaviconBadge.svelte';
  import GeminiAnswer from '../components/GeminiAnswer.svelte';
  import GlassColorPicker from '../components/GlassColorPicker.svelte';
  import SegmentedControl from '../components/SegmentedControl.svelte';
  import { tintHexToShellRgb } from '../shell/chameleon';
  import {
    BACKGROUND_TYPES,
    COLOR_SCHEMES,
    LIGHT_VARIANTS,
    MATERIALS,
    MESH_PRESETS,
    patchThemeBackground,
    patchThemeMesh,
    SEARCH_ENGINES,
    SIDEBAR_MODES,
    TINT_SWATCHES
  } from '../components/studioOptions';
  import {
    backdropFade,
    commandIn,
    commandOut,
    drawerIn,
    drawerOut,
    popoverIn,
    popoverOut,
    tabRowTransition
  } from '../transitions/spring';

  let snapshot = $state<BrowserSnapshot | null>(null);
  let commandValue = $state('');
  let commandInput = $state<HTMLInputElement | null>(null);
  let selectedCmdIdx = $state(-1);
  let studioTab = $state<'surface' | 'background' | 'layout'>('surface');
  let selectedDeviceId = $state<string | null>(null);

  type CommandSearchMode = SearchMode;
  const COMMAND_SEARCH_MODES: { id: CommandSearchMode; label: string }[] = [
    { id: 'search', label: '일반 검색' },
    { id: 'google-ai', label: 'Google AI' },
    { id: 'gemini', label: 'Gemini' }
  ];
  let commandSearchMode = $state<CommandSearchMode>('search');
  let geminiBusy = $state(false);
  let geminiAnswer = $state('');
  let geminiError = $state('');

  const activeTab = $derived(
    snapshot?.tabs.find((t) => t.id === snapshot?.activeTabId) ?? null
  );
  const mode = $derived(snapshot?.overlayMode ?? 'none');
  const theme = $derived(snapshot?.settings.theme);
  const motionPreset = $derived(
    MOTION_PRESETS[snapshot?.settings.animationPreset ?? 'gentle']
  );
  const pendingDevice = $derived(snapshot?.pendingDevicePicker ?? null);
  const pendingPwPrompt = $derived(snapshot?.pendingPasswordPrompt ?? null);
  const pendingAutofill = $derived(snapshot?.pendingAutofill ?? null);
  const isWebTab = $derived(Boolean(activeTab && !isInternalSettingsUrl(activeTab.url)));

  function closeCurrentOverlay(): void {
    if (mode === 'device-picker' && pendingDevice) {
      void window.aphrodite.resolveDevicePicker(pendingDevice.requestId, null);
    } else if (mode === 'password-prompt') {
      void window.aphrodite.resolvePasswordPrompt(false);
    } else if (mode === 'autofill-picker') {
      void window.aphrodite.selectAutofillCredential(null);
    } else {
      void window.aphrodite.closeOverlay();
    }
  }

  function handleDialogKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Escape') return;
    // Handle Escape locally without suppressing the other browser shortcuts.
    event.preventDefault();
    event.stopPropagation();
    closeCurrentOverlay();
  }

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

  const themeKey = $derived.by(() => {
    if (!snapshot || !theme) return 'light-crystal';
    if (snapshot.effectiveDark) return 'dark-stained';
    return theme.lightVariant === 'frost' ? 'light-frost' : 'light-crystal';
  });

  const rootStyle = $derived.by(() => {
    if (!theme) return '--glass-alpha: 0.44; --rim-intensity: 0.45;';
    const tintRgb = theme.customTint
      ? tintHexToShellRgb(theme.customTint, snapshot?.effectiveDark ?? false)
      : null;
    return [
      `--glass-alpha: ${theme.glassOpacity}`,
      `--ease-spring: ${motionPreset.easing}`,
      `--rim-intensity: ${theme.specularRim}`,
      tintRgb ? `--shell-rgb: ${tintRgb}` : ''
    ]
      .filter(Boolean)
      .join('; ');
  });

  const isCommandMode = $derived(mode === 'command-new' || mode === 'command-edit');
  const googleAiShortcut = $derived(
    snapshot?.settings.shortcutBindings.googleAi ?? DEFAULT_SHORTCUT_BINDINGS.googleAi
  );
  const geminiShortcut = $derived(
    snapshot?.settings.shortcutBindings.gemini ?? DEFAULT_SHORTCUT_BINDINGS.gemini
  );
  const commandPlaceholder = $derived(
    commandSearchMode === 'google-ai'
      ? 'Google AI 모드에 질문하기'
      : commandSearchMode === 'gemini'
        ? 'Gemini에 질문하기'
        : '검색어 또는 주소 입력'
  );

  interface CommandSuggestion {
    key: string;
    kind: '탭' | '북마크' | '기록';
    title: string;
    url: string;
    favicon: string;
    tabId?: string;
    isActiveTab?: boolean;
  }

  const commandSuggestions = $derived.by((): CommandSuggestion[] => {
    const q = commandValue.trim().toLowerCase();
    if (!q || !snapshot) return [];
    const results: CommandSuggestion[] = [];
    const seenUrls = new Set<string>();

    for (const t of snapshot.tabs) {
      if (t.title.toLowerCase().includes(q) || t.url.toLowerCase().includes(q)) {
        seenUrls.add(t.url);
        results.push({
          key: `tab-${t.id}`,
          kind: '탭',
          title: t.title,
          url: t.url,
          favicon: t.favicon,
          tabId: t.id,
          isActiveTab: t.id === snapshot.activeTabId
        });
      }
    }

    for (const b of snapshot.bookmarks) {
      if (seenUrls.has(b.url)) continue;
      if (b.title.toLowerCase().includes(q) || b.url.toLowerCase().includes(q)) {
        seenUrls.add(b.url);
        results.push({
          key: `bm-${b.id}`,
          kind: '북마크',
          title: b.title,
          url: b.url,
          favicon: b.favicon
        });
      }
    }

    for (const h of snapshot.history) {
      if (seenUrls.has(h.url)) continue;
      if (h.title.toLowerCase().includes(q) || h.url.toLowerCase().includes(q)) {
        seenUrls.add(h.url);
        results.push({
          key: `hist-${h.id}`,
          kind: '기록',
          title: h.title,
          url: h.url,
          favicon: h.favicon
        });
      }
    }

    return results.slice(0, 8);
  });

  $effect(() => {
    if (selectedCmdIdx >= commandSuggestions.length) {
      selectedCmdIdx = commandSuggestions.length > 0 ? commandSuggestions.length - 1 : -1;
    }
  });

  onMount(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeCurrentOverlay();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    void window.aphrodite.getSnapshot().then(async (initial) => {
      snapshot = initial;
      if (initial.overlayMode === 'command-new' || initial.overlayMode === 'command-edit') {
        await syncCommandInput(initial.overlayMode);
      }
    });

    const unlisten = window.aphrodite.onSnapshot(async (next) => {
      const prevMode = snapshot?.overlayMode;
      snapshot = next;
      if (
        (next.overlayMode === 'command-new' || next.overlayMode === 'command-edit') &&
        prevMode !== next.overlayMode
      ) {
        await syncCommandInput(next.overlayMode);
      }
    });

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      unlisten();
    };
  });

  let geminiRequestSeq = 0;

  function clearGeminiAnswer(): void {
    geminiRequestSeq += 1;
    geminiBusy = false;
    geminiAnswer = '';
    geminiError = '';
  }

  async function askGeminiFromCommand(prompt: string): Promise<void> {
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

  function executeCommand(searchMode: CommandSearchMode): void {
    if (searchMode === 'search' && selectedCmdIdx >= 0 && commandSuggestions[selectedCmdIdx]) {
      runSuggestion(commandSuggestions[selectedCmdIdx]);
      return;
    }
    const val = commandValue.trim();
    if (!val) return;
    if (searchMode === 'gemini') {
      void askGeminiFromCommand(val);
      return;
    }
    clearGeminiAnswer();
    const target = searchMode === 'google-ai' ? buildGoogleAiModeUrl(val) : val;
    void window.aphrodite.navigate(target, searchMode === 'google-ai' || mode === 'command-new');
  }

  async function syncCommandInput(nextMode: 'command-new' | 'command-edit'): Promise<void> {
    commandValue = nextMode === 'command-edit' ? (activeTab?.url ?? '') : '';
    commandSearchMode = snapshot?.settings.defaultSearchMode ?? 'search';
    selectedCmdIdx = -1;
    clearGeminiAnswer();
    await tick();
    commandInput?.focus();
    commandInput?.select();
  }

  function runSuggestion(item: CommandSuggestion): void {
    if (item.tabId) {
      void window.aphrodite.switchTab(item.tabId);
    } else {
      void window.aphrodite.navigate(item.url, mode === 'command-new');
    }
  }

  function handleCommandKeydown(e: KeyboardEvent): void {
    if (matchesShortcut(e, googleAiShortcut)) {
      e.preventDefault();
      executeCommand('google-ai');
      return;
    }
    if (matchesShortcut(e, geminiShortcut)) {
      e.preventDefault();
      executeCommand('gemini');
      return;
    }
    if (e.key === 'ArrowDown' && commandSuggestions.length > 0) {
      e.preventDefault();
      selectedCmdIdx = (selectedCmdIdx + 1) % commandSuggestions.length;
    } else if (e.key === 'ArrowUp' && commandSuggestions.length > 0) {
      e.preventDefault();
      selectedCmdIdx =
        selectedCmdIdx <= 0 ? commandSuggestions.length - 1 : selectedCmdIdx - 1;
    }
  }

  function submitCommand(e: Event): void {
    e.preventDefault();
    executeCommand(commandSearchMode);
  }

  function formatBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  const STUDIO_TABS: { id: 'surface' | 'background' | 'layout'; label: string }[] = [
    { id: 'surface', label: '재질 · 색상' },
    { id: 'background', label: '배경' },
    { id: 'layout', label: '레이아웃' }
  ];

  const patchBackground = (partial: Record<string, unknown>) =>
    patchThemeBackground(theme, partial);
  const patchMesh = (partial: Parameters<typeof patchThemeMesh>[1]) =>
    patchThemeMesh(theme, partial);
</script>

<div
  class="overlay-theme-root"
  data-theme={themeKey}
  data-solid={theme?.material === 'solid' ? 'true' : 'false'}
  data-pure={theme?.material === 'pure' ? 'true' : 'false'}
  data-animations={snapshot?.settings.interfaceAnimationsEnabled === false ? 'off' : 'on'}
  style={rootStyle}
>
  {#if mode !== 'none'}
    <div
      class="overlay-backdrop"
      transition:backdropFade
      role="presentation"
      onclick={closeCurrentOverlay}
    ></div>
  {/if}

  {#if isCommandMode}
    <div
      class="command-card"
      in:commandIn
      out:commandOut
      role="dialog"
      tabindex="-1"
      aria-label="검색 및 주소 이동"
      onclick={(e) => e.stopPropagation()}
      onkeydown={handleDialogKeydown}
    >
      <form
        class="command-form"
        onsubmit={submitCommand}
        title={snapshot?.settings.searchTooltipsEnabled
          ? `Enter 선택 모드 · ${googleAiShortcut} Google AI · ${geminiShortcut} Gemini`
          : undefined}
      >
        {#if commandSearchMode === 'search'}
          <Search size={16} strokeWidth={1.6} class="command-search-icon" />
        {:else}
          <Sparkles size={16} strokeWidth={1.6} class="command-search-icon" />
        {/if}
        <input
          bind:this={commandInput}
          bind:value={commandValue}
          type="text"
          class="command-input"
          placeholder={commandPlaceholder}
          aria-label={commandPlaceholder}
          spellcheck="false"
          oninput={() => (selectedCmdIdx = -1)}
          onkeydown={handleCommandKeydown}
        />
      </form>

      <div class="command-mode-row">
        <SegmentedControl
          options={COMMAND_SEARCH_MODES}
          value={commandSearchMode}
          onchange={(id) => {
            commandSearchMode = id;
            selectedCmdIdx = -1;
            commandInput?.focus();
          }}
        />
      </div>
      {#if snapshot?.settings.searchTooltipsEnabled}
        <div class="command-shortcuts" aria-label="검색 단축키">
          <span><kbd>Enter</kbd> 선택 모드</span>
          <span><kbd>{googleAiShortcut}</kbd> Google AI</span>
          <span><kbd>{geminiShortcut}</kbd> Gemini</span>
        </div>
      {/if}

      <div class="command-gemini-answer">
        <GeminiAnswer
          busy={geminiBusy}
          answer={geminiAnswer}
          error={geminiError}
          onclose={clearGeminiAnswer}
        />
      </div>

      {#if commandSearchMode === 'search' && commandSuggestions.length > 0}
        <div class="command-list thin-scroll">
          {#each commandSuggestions as item, idx (item.key)}
            <button
              class="command-item"
              class:active={idx === selectedCmdIdx}
              onclick={() => runSuggestion(item)}
            >
              <FaviconBadge src={item.favicon} url={item.url} title={item.title} size={15} />
              <span class="item-title">{item.title}</span>
              <span class="item-kind">{item.kind}</span>
              <span class="item-domain">{extractDisplayDomain(item.url).domain}</span>
            </button>
          {/each}
        </div>
      {/if}
    </div>
  {/if}

  {#if mode === 'hover-sidebar'}
    <div
      class="hover-drawer"
      in:drawerIn
      out:drawerOut
      role="dialog"
      tabindex="-1"
      aria-label="세로탭 사이드바"
      style={`width: ${theme?.sidebarWidth ?? 232}px; top: ${40 + (theme?.padding ?? 8)}px; bottom: ${theme?.padding ?? 8}px; left: ${theme?.padding ?? 8}px; border-radius: ${theme?.borderRadius ?? 14}px;`}
      onclick={(e) => e.stopPropagation()}
      onkeydown={handleDialogKeydown}
      onmouseleave={() => window.aphrodite.closeOverlay()}
    >
      {#if snapshot?.settings.essentialsEnabled && (snapshot?.essentials.length ?? 0) > 0}
        <div class="drawer-essentials">
          {#each snapshot?.essentials ?? [] as item (item.id)}
            <button
              class="drawer-ess-btn"
              title={item.title}
              onclick={() => window.aphrodite.openEssential(item)}
              oncontextmenu={(e) => {
                e.preventDefault();
                void window.aphrodite.showEssentialContextMenu(item.id);
              }}
            >
              <FaviconBadge src={item.favicon} url={item.url} title={item.title} size={17} />
            </button>
          {/each}
        </div>
      {/if}

      <button
        class="drawer-newtab"
        onclick={() => window.aphrodite.openOverlay('command-new')}
      >
        <Plus size={15} strokeWidth={1.5} />
        <span>새 탭</span>
      </button>

      <div class="drawer-tabs thin-scroll">
        {#each snapshot?.tabs ?? [] as tab (tab.id)}
          <div
            class="drawer-tab"
            class:active={tab.id === snapshot?.activeTabId}
            in:tabRowTransition
            role="button"
            tabindex="0"
            onclick={() => window.aphrodite.switchTab(tab.id)}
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
            oncontextmenu={(e) => {
              e.preventDefault();
              void window.aphrodite.showTabContextMenu(tab.id);
            }}
          >
            <FaviconBadge src={tab.favicon} url={tab.url} title={tab.title} size={15} />
            <span class="item-title">{tab.title}</span>
            <button
              class="drawer-close"
              aria-label={`${tab.title} 닫기`}
              onclick={(e) => {
                e.stopPropagation();
                void window.aphrodite.closeTab(tab.id);
              }}
            >
              <X size={12} strokeWidth={1.6} />
            </button>
          </div>
        {/each}
      </div>
    </div>
  {/if}

  {#if mode === 'quick-settings' && snapshot && theme}
    <div
      class="menu-popover"
      in:popoverIn
      out:popoverOut
      role="dialog"
      tabindex="-1"
      aria-label="브라우저 메뉴"
      onclick={(e) => e.stopPropagation()}
      onkeydown={handleDialogKeydown}
    >
      <button class="menu-item" onclick={() => window.aphrodite.openOverlay('command-new')}>
        <Plus size={14} strokeWidth={1.6} />
        <span class="menu-label">새 탭</span>
        <span class="menu-shortcut">{snapshot.settings.shortcutBindings.newTab}</span>
      </button>

      <button class="menu-item" onclick={() => window.aphrodite.openNewWindow()}>
        <Plus size={14} strokeWidth={1.6} />
        <span class="menu-label">새 창</span>
        <span class="menu-shortcut">Ctrl+N</span>
      </button>

      <button class="menu-item" onclick={() => window.aphrodite.openIncognitoWindow()}>
        <EyeOff size={14} strokeWidth={1.6} />
        <span class="menu-label">새 시크릿 창</span>
        <span class="menu-shortcut">Ctrl+Shift+N</span>
      </button>

      <div class="menu-sep"></div>

      <div class="menu-zoom-row">
        <span class="menu-zoom-title">확대/축소</span>
        <div class="zoom-controls">
          <button
            class="zoom-btn"
            disabled={!isWebTab}
            title="축소"
            onclick={() => window.aphrodite.setZoom('out')}
          >
            <Minus size={12} strokeWidth={1.7} />
          </button>
          <button
            class="zoom-value"
            disabled={!isWebTab}
            title="100%로 복원"
            onclick={() => window.aphrodite.setZoom('reset')}
          >
            {Math.round((activeTab?.zoomFactor ?? 1) * 100)}%
          </button>
          <button
            class="zoom-btn"
            disabled={!isWebTab}
            title="확대"
            onclick={() => window.aphrodite.setZoom('in')}
          >
            <Plus size={12} strokeWidth={1.7} />
          </button>
          <button
            class="zoom-btn"
            title={snapshot.isFullscreen ? '전체화면 종료 (F11)' : '전체화면 (F11)'}
            onclick={() => window.aphrodite.toggleFullscreenWindow()}
          >
            {#if snapshot.isFullscreen}
              <Minimize2 size={11.5} strokeWidth={1.6} />
            {:else}
              <Maximize2 size={11.5} strokeWidth={1.6} />
            {/if}
          </button>
        </div>
      </div>

      <div class="menu-block">
        <SegmentedControl
          options={SIDEBAR_MODES}
          value={snapshot.settings.sidebarMode}
          onchange={(id) => window.aphrodite.setSidebarMode(id)}
        />
      </div>

      <div class="menu-sep"></div>

      {#if isWebTab && activeTab}
        <button class="menu-item" onclick={() => window.aphrodite.toggleSiteTransparency()}>
          <Layers size={14} strokeWidth={1.6} />
          <span class="menu-label">이 사이트 배경 투과</span>
          <span class="menu-pill" class:on={activeTab.isTransparentSite}>
            {activeTab.isTransparentSite ? 'ON' : 'OFF'}
          </span>
        </button>

        <button class="menu-item" onclick={() => window.aphrodite.toggleSiteAdblock()}>
          <ShieldCheck size={14} strokeWidth={1.6} />
          <span class="menu-label">이 사이트 광고 차단</span>
          <span class="menu-pill" class:on={snapshot.settings.adblockEnabled && !activeTab.isAdblockWhitelisted}>
            {snapshot.settings.adblockEnabled && !activeTab.isAdblockWhitelisted ? 'ON' : 'OFF'}
          </span>
        </button>

        {#if !snapshot.isIncognito}
          <button class="menu-item" onclick={() => window.aphrodite.toggleActiveBookmark()}>
            <Bookmark size={14} strokeWidth={1.6} />
            <span class="menu-label">북마크 추가/해제</span>
            <span class="menu-pill" class:on={activeTab.isBookmarked}>
              {activeTab.isBookmarked ? '저장됨' : '저장'}
            </span>
          </button>
        {/if}
      {/if}

      {#if snapshot.downloads.length > 0}
        <button class="menu-item" onclick={() => window.aphrodite.openOverlay('downloads')}>
          <Download size={14} strokeWidth={1.6} />
          <span class="menu-label">다운로드</span>
          <span class="menu-shortcut">{snapshot.downloads.length}</span>
        </button>
      {/if}

      <button
        class="menu-item"
        onclick={() =>
          window.aphrodite.updateSettings({
            showNewTabShortcuts: !snapshot?.settings.showNewTabShortcuts
          })}
      >
        <span class="menu-dot" class:on={snapshot.settings.showNewTabShortcuts}></span>
        <span class="menu-label">새 탭 바로가기</span>
        <span class="menu-pill" class:on={snapshot.settings.showNewTabShortcuts}>
          {snapshot.settings.showNewTabShortcuts ? 'ON' : 'OFF'}
        </span>
      </button>

      <div class="menu-sep"></div>

      <button class="menu-item" onclick={() => window.aphrodite.openOverlay('theme-studio')}>
        <Palette size={14} strokeWidth={1.6} />
        <span class="menu-label">테마 · 배경 스튜디오</span>
        <span class="menu-shortcut">›</span>
      </button>

      <button class="menu-item" onclick={() => window.aphrodite.openSettingsTab()}>
        <Settings size={14} strokeWidth={1.6} />
        <span class="menu-label">설정</span>
        <span class="menu-shortcut">Ctrl+,</span>
      </button>

      <div class="menu-sep"></div>

      <button class="menu-item danger" onclick={() => window.aphrodite.quitApp()}>
        <Power size={14} strokeWidth={1.6} />
        <span class="menu-label">종료</span>
      </button>
    </div>
  {/if}

  {#if mode === 'downloads' && snapshot}
    <div
      class="menu-popover downloads-popover"
      in:popoverIn
      out:popoverOut
      role="dialog"
      tabindex="-1"
      aria-label="다운로드"
      onclick={(e) => e.stopPropagation()}
      onkeydown={handleDialogKeydown}
    >
      <div class="popover-header">
        <span class="popover-title">다운로드</span>
        <button class="clear-btn" onclick={() => window.aphrodite.clearCompletedDownloads()}>
          완료 비우기
        </button>
      </div>
      {#if snapshot.downloads.length === 0}
        <div class="device-empty">최근 다운로드가 없습니다.</div>
      {:else}
        <div class="download-list thin-scroll">
          {#each snapshot.downloads as dl (dl.id)}
            <div class="download-row">
              <div class="download-meta">
                <div class="download-name" title={dl.fileName}>{dl.fileName}</div>
                <div class="download-sub">
                  {#if dl.state === 'progressing'}
                    {formatBytes(dl.receivedBytes)}
                    {dl.totalBytes > 0
                      ? ` / ${formatBytes(dl.totalBytes)} (${Math.round((dl.receivedBytes / dl.totalBytes) * 100)}%)`
                      : ''}
                  {:else if dl.state === 'completed'}
                    완료 · {formatBytes(dl.totalBytes || dl.receivedBytes)}
                  {:else if dl.state === 'cancelled'}
                    취소됨
                  {:else}
                    중단됨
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
                    class="zoom-btn"
                    title="취소"
                    onclick={() => window.aphrodite.cancelDownload(dl.id)}
                  >
                    <X size={12} />
                  </button>
                {:else if dl.state === 'completed'}
                  <button
                    class="zoom-btn"
                    title="폴더 열기"
                    onclick={() => window.aphrodite.showDownloadInFolder(dl.id)}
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

  {#if mode === 'password-prompt' && pendingPwPrompt}
    <div
      class="menu-popover password-popover"
      in:popoverIn
      out:popoverOut
      role="dialog"
      tabindex="-1"
      aria-label="비밀번호 저장"
      onclick={(e) => e.stopPropagation()}
      onkeydown={handleDialogKeydown}
    >
      <div class="pw-head">
        <KeyRound size={15} strokeWidth={1.7} />
        <div>
          <div class="device-title">비밀번호를 저장할까요?</div>
          <div class="device-origin">{pendingPwPrompt.origin} · {pendingPwPrompt.username}</div>
        </div>
      </div>
      <div class="device-actions">
        <button class="action-pill" onclick={() => window.aphrodite.resolvePasswordPrompt(false)}>
          저장 안 함
        </button>
        <button
          class="action-pill primary"
          onclick={() => window.aphrodite.resolvePasswordPrompt(true)}
        >
          저장
        </button>
      </div>
    </div>
  {/if}

  {#if mode === 'autofill-picker' && pendingAutofill}
    <div
      class="autofill-popover"
      style={`left: ${pendingAutofill.anchorRect.x}px; top: ${pendingAutofill.anchorRect.y}px; width: ${pendingAutofill.anchorRect.width}px;`}
      in:popoverIn
      out:popoverOut
      role="listbox"
      tabindex="-1"
      aria-label="저장된 로그인 선택"
      onclick={(e) => e.stopPropagation()}
      onkeydown={handleDialogKeydown}
    >
      <div class="autofill-label">{extractDisplayDomain(pendingAutofill.origin).domain}</div>
      {#each pendingAutofill.candidates as cred (cred.id)}
        <button
          class="menu-item"
          onclick={() => window.aphrodite.selectAutofillCredential(cred.id)}
        >
          <KeyRound size={13} strokeWidth={1.6} />
          <span class="menu-label">{cred.username}</span>
        </button>
      {/each}
    </div>
  {/if}

  {#if mode === 'device-picker' && pendingDevice}
    <div
      class="device-modal"
      in:commandIn
      out:commandOut
      role="dialog"
      tabindex="-1"
      aria-label="하드웨어 장치 연결"
      onclick={(e) => e.stopPropagation()}
      onkeydown={handleDialogKeydown}
    >
      <div class="device-head">
        <div class="device-title">
          {pendingDevice.deviceType.toUpperCase()} 장치 연결 요청
        </div>
        <div class="device-origin">{pendingDevice.origin}</div>
      </div>

      <div class="device-list thin-scroll">
        {#if pendingDevice.devices.length === 0}
          <div class="device-empty">
            연결 가능한 장치를 찾고 있습니다. 케이블 연결 상태를 확인해 주세요.
          </div>
        {:else}
          {#each pendingDevice.devices as dev (dev.id)}
            <button
              class="device-item"
              class:selected={selectedDeviceId === dev.id}
              onclick={() => (selectedDeviceId = dev.id)}
              ondblclick={() =>
                window.aphrodite.resolveDevicePicker(pendingDevice.requestId, dev.id)}
            >
              <span class="device-name">{dev.name}</span>
              {#if dev.vendorId !== undefined && dev.productId !== undefined}
                <span class="device-ids">
                  {dev.vendorId.toString(16).padStart(4, '0')}:{dev.productId
                    .toString(16)
                    .padStart(4, '0')}
                </span>
              {/if}
            </button>
          {/each}
        {/if}
      </div>

      <div class="device-actions">
        <button
          class="action-pill"
          onclick={() => window.aphrodite.resolveDevicePicker(pendingDevice.requestId, null)}
        >
          취소
        </button>
        <button
          class="action-pill primary"
          disabled={!selectedDeviceId}
          onclick={() =>
            selectedDeviceId &&
            window.aphrodite.resolveDevicePicker(pendingDevice.requestId, selectedDeviceId)}
        >
          연결
        </button>
      </div>
    </div>
  {/if}

  {#if mode === 'theme-studio' && snapshot && theme}
    <div
      class="settings-popover thin-scroll"
      in:popoverIn
      out:popoverOut
      role="dialog"
      tabindex="-1"
      aria-label="테마 스튜디오"
      onclick={(e) => e.stopPropagation()}
      onkeydown={handleDialogKeydown}
    >
      <SegmentedControl
        options={STUDIO_TABS}
        value={studioTab}
        onchange={(id) => (studioTab = id)}
      />

      {#if studioTab === 'surface'}
        <div class="setting-block">
          <div class="block-label">테마</div>
          <SegmentedControl
            options={COLOR_SCHEMES}
            value={theme.colorScheme}
            onchange={(id) => window.aphrodite.updateTheme({ colorScheme: id })}
          />
        </div>

        {#if !snapshot.effectiveDark}
          <div class="setting-block">
            <div class="block-label">밝은 톤</div>
            <SegmentedControl
              options={LIGHT_VARIANTS}
              value={theme.lightVariant}
              onchange={(id) => window.aphrodite.updateTheme({ lightVariant: id })}
            />
          </div>
        {/if}

        <div class="setting-block">
          <div class="block-label">창 재질</div>
          <div class="seg-group wrap">
            {#each MATERIALS as mat}
              <button
                class="seg-btn"
                class:active={theme.material === mat.id}
                onclick={() => window.aphrodite.updateTheme({ material: mat.id })}
              >
                {mat.label}
              </button>
            {/each}
          </div>
        </div>

        <label class="slider-row">
          <div class="slider-head">
            <span>유리 농도</span>
            <span>{Math.round(theme.glassOpacity * 100)}%</span>
          </div>
          <input
            type="range"
            min="0"
            max="0.95"
            step="0.01"
            value={theme.glassOpacity}
            oninput={(e) =>
              window.aphrodite.updateTheme({
                glassOpacity: Number((e.currentTarget as HTMLInputElement).value)
              })}
          />
        </label>

        <label class="slider-row">
          <div class="slider-head">
            <span>광택 테두리</span>
            <span>{Math.round(theme.specularRim * 100)}%</span>
          </div>
          <input
            type="range"
            min="0"
            max="1"
            step="0.05"
            value={theme.specularRim}
            oninput={(e) =>
              window.aphrodite.updateTheme({
                specularRim: Number((e.currentTarget as HTMLInputElement).value)
              })}
          />
        </label>

        <div class="setting-block">
          <div class="block-label">프레임 틴트</div>
          <div class="tint-row">
            <button
              class="tint-reset"
              class:active={!theme.customTint}
              onclick={() => window.aphrodite.updateTheme({ customTint: null })}
            >
              중립
            </button>
            {#each TINT_SWATCHES as swatch}
              <button
                class="tint-swatch"
                class:active={theme.customTint === swatch}
                style={`background: ${swatch};`}
                aria-label={`틴트 ${swatch}`}
                onclick={() => window.aphrodite.updateTheme({ customTint: swatch })}
              ></button>
            {/each}
            <GlassColorPicker
              compact
              label="직접"
              value={theme.customTint ?? '#3b82f6'}
              active={Boolean(theme.customTint && !TINT_SWATCHES.includes(theme.customTint))}
              onchange={(hex) => window.aphrodite.updateTheme({ customTint: hex })}
            />
          </div>
        </div>

        <div class="setting-row toggle">
          <span>카멜레온 라이팅</span>
          <button
            class="switch"
            class:on={theme.chameleonEnabled}
            role="switch"
            aria-checked={theme.chameleonEnabled}
            aria-label="카멜레온 라이팅 전환"
            onclick={() =>
              window.aphrodite.updateTheme({
                chameleonEnabled: !theme.chameleonEnabled
              })}
          >
            <span class="thumb"></span>
          </button>
        </div>

        {#if isWebTab && activeTab}
          <div class="setting-row toggle">
            <span>현재 사이트 배경 투과</span>
            <button
              class="switch"
              class:on={activeTab.isTransparentSite}
              role="switch"
              aria-checked={activeTab.isTransparentSite}
              aria-label="현재 사이트 배경 투과 전환"
              onclick={() => window.aphrodite.toggleSiteTransparency()}
            >
              <span class="thumb"></span>
            </button>
          </div>
        {/if}
      {:else if studioTab === 'background'}
        <div class="setting-block">
          <div class="block-label">배경 레이어</div>
          <div class="seg-group wrap">
            {#each BACKGROUND_TYPES as bgType}
              <button
                class="seg-btn"
                class:active={theme.background.type === bgType.id}
                onclick={() => patchBackground({ type: bgType.id })}
              >
                {bgType.label}
              </button>
            {/each}
          </div>
        </div>

        {#if theme.background.type !== 'none'}
          <label class="slider-row">
            <div class="slider-head">
              <span>배경 불투명도</span>
              <span>{Math.round(theme.background.opacity * 100)}%</span>
            </div>
            <input
              type="range"
              min="0.05"
              max="1"
              step="0.05"
              value={theme.background.opacity}
              oninput={(e) =>
                patchBackground({
                  opacity: Number((e.currentTarget as HTMLInputElement).value)
                })}
            />
          </label>
        {/if}

        {#if theme.background.type === 'mesh'}
          <div class="setting-block">
            <div class="block-label">메시 프리셋</div>
            <div class="seg-group">
              {#each MESH_PRESETS as preset}
                <button
                  class="seg-btn"
                  onclick={() => patchBackground({ mesh: preset.mesh })}
                >
                  {preset.label}
                </button>
              {/each}
            </div>
          </div>

          <div class="mesh-colors">
            <GlassColorPicker
              compact
              label="색 1"
              value={theme.background.mesh.color1}
              onchange={(hex) => patchMesh({ color1: hex })}
            />
            <GlassColorPicker
              compact
              label="색 2"
              value={theme.background.mesh.color2}
              onchange={(hex) => patchMesh({ color2: hex })}
            />
            <GlassColorPicker
              compact
              label="색 3"
              value={theme.background.mesh.color3}
              onchange={(hex) => patchMesh({ color3: hex })}
            />
          </div>

          <label class="slider-row">
            <div class="slider-head">
              <span>각도</span>
              <span>{theme.background.mesh.angle}°</span>
            </div>
            <input
              type="range"
              min="0"
              max="360"
              step="5"
              value={theme.background.mesh.angle}
              oninput={(e) =>
                patchMesh({ angle: Number((e.currentTarget as HTMLInputElement).value) })}
            />
          </label>
        {:else if theme.background.type === 'image' || theme.background.type === 'video'}
          <div class="media-actions">
            <button
              class="action-pill primary"
              onclick={() =>
                window.aphrodite.pickBackgroundMedia(
                  theme.background.type === 'video' ? 'video' : 'image'
                )}
            >
              {theme.background.type === 'video' ? '비디오 파일 선택' : '이미지 파일 선택'}
            </button>
            {#if theme.background.mediaFileName}
              <button
                class="action-pill"
                onclick={() => window.aphrodite.clearBackgroundMedia()}
              >
                비우기
              </button>
            {/if}
          </div>

          {#if theme.background.mediaFileName}
            <div class="media-filename" title={theme.background.mediaFileName}>
              {theme.background.mediaFileName}
            </div>
          {/if}

          <label class="slider-row">
            <div class="slider-head">
              <span>배경 흐림</span>
              <span>{theme.background.blurPx}px</span>
            </div>
            <input
              type="range"
              min="0"
              max="40"
              step="1"
              value={theme.background.blurPx}
              oninput={(e) =>
                patchBackground({
                  blurPx: Number((e.currentTarget as HTMLInputElement).value)
                })}
            />
          </label>
        {:else if theme.background.type === 'aurora'}
          <label class="slider-row">
            <div class="slider-head">
              <span>오로라 속도</span>
              <span>{theme.background.auroraSpeed.toFixed(1)}x</span>
            </div>
            <input
              type="range"
              min="0.2"
              max="2"
              step="0.1"
              value={theme.background.auroraSpeed}
              oninput={(e) =>
                patchBackground({
                  auroraSpeed: Number((e.currentTarget as HTMLInputElement).value)
                })}
            />
          </label>
        {/if}
      {:else}
        <div class="setting-block">
          <div class="block-label">사이드바</div>
          <SegmentedControl
            options={SIDEBAR_MODES}
            value={snapshot.settings.sidebarMode}
            onchange={(id) => window.aphrodite.setSidebarMode(id)}
          />
        </div>

        <label class="slider-row">
          <div class="slider-head">
            <span>사이드바 폭</span>
            <span>{theme.sidebarWidth}px</span>
          </div>
          <input
            type="range"
            min="188"
            max="340"
            step="2"
            value={theme.sidebarWidth}
            oninput={(e) =>
              window.aphrodite.updateTheme({
                sidebarWidth: Number((e.currentTarget as HTMLInputElement).value)
              })}
          />
        </label>

        <label class="slider-row">
          <div class="slider-head">
            <span>액자 여백</span>
            <span>{theme.padding}px</span>
          </div>
          <input
            type="range"
            min="0"
            max="20"
            step="1"
            value={theme.padding}
            oninput={(e) =>
              window.aphrodite.updateTheme({
                padding: Number((e.currentTarget as HTMLInputElement).value)
              })}
          />
        </label>

        <label class="slider-row">
          <div class="slider-head">
            <span>모서리 곡률</span>
            <span>{theme.borderRadius}px</span>
          </div>
          <input
            type="range"
            min="0"
            max="24"
            step="1"
            value={theme.borderRadius}
            oninput={(e) =>
              window.aphrodite.updateTheme({
                borderRadius: Number((e.currentTarget as HTMLInputElement).value)
              })}
          />
        </label>

        <div class="setting-row toggle">
          <span>상단 고정 탭</span>
          <button
            class="switch"
            class:on={snapshot.settings.essentialsEnabled}
            role="switch"
            aria-checked={snapshot.settings.essentialsEnabled}
            aria-label="상단 고정 탭 전환"
            onclick={() =>
              window.aphrodite.updateSettings({
                essentialsEnabled: !snapshot?.settings.essentialsEnabled
              })}
          >
            <span class="thumb"></span>
          </button>
        </div>

        <div class="setting-row toggle">
          <span>새 탭 시계</span>
          <button
            class="switch"
            class:on={snapshot.settings.showEmptyClock}
            role="switch"
            aria-checked={snapshot.settings.showEmptyClock}
            aria-label="새 탭 시계 전환"
            onclick={() =>
              window.aphrodite.updateSettings({
                showEmptyClock: !snapshot?.settings.showEmptyClock
              })}
          >
            <span class="thumb"></span>
          </button>
        </div>

        <div class="setting-row toggle">
          <span>새 탭 검색창</span>
          <button
            class="switch"
            class:on={snapshot.settings.showNewTabSearch}
            role="switch"
            aria-checked={snapshot.settings.showNewTabSearch}
            aria-label="새 탭 검색창 전환"
            onclick={() =>
              window.aphrodite.updateSettings({
                showNewTabSearch: !snapshot?.settings.showNewTabSearch
              })}
          >
            <span class="thumb"></span>
          </button>
        </div>

        <div class="setting-row toggle">
          <span>새 탭 바로가기</span>
          <button
            class="switch"
            class:on={snapshot.settings.showNewTabShortcuts}
            role="switch"
            aria-checked={snapshot.settings.showNewTabShortcuts}
            aria-label="새 탭 바로가기 전환"
            onclick={() =>
              window.aphrodite.updateSettings({
                showNewTabShortcuts: !snapshot?.settings.showNewTabShortcuts
              })}
          >
            <span class="thumb"></span>
          </button>
        </div>

        <div class="setting-block">
          <div class="block-label">검색</div>
          <SegmentedControl
            options={SEARCH_ENGINES}
            value={snapshot.settings.searchEngine}
            onchange={(id) => window.aphrodite.updateSettings({ searchEngine: id })}
          />
        </div>
      {/if}
    </div>
  {/if}
</div>

<style>
  .overlay-theme-root[data-animations='off'] *,
  .overlay-theme-root[data-animations='off'] *::before,
  .overlay-theme-root[data-animations='off'] *::after {
    animation-duration: 0.01ms !important;
    transition-duration: 0.01ms !important;
  }

  .overlay-theme-root {
    position: fixed;
    inset: 0;
    pointer-events: none;
  }

  .overlay-backdrop {
    position: fixed;
    inset: 0;
    background: var(--backdrop-dim);
    pointer-events: auto;
  }

  .command-card {
    position: absolute;
    top: 22vh;
    left: 50%;
    transform: translateX(-50%);
    width: min(580px, calc(100vw - 48px));
    border-radius: 16px;
    background: var(--modal-bg);
    backdrop-filter: blur(28px) saturate(135%);
    border: 1px solid var(--modal-border);
    box-shadow: var(--modal-shadow);
    overflow: hidden;
    pointer-events: auto;
    will-change: transform, opacity;
  }

  .command-form {
    height: 46px;
    margin: 10px 10px 8px;
    padding: 0 14px;
    border: 1px solid var(--stage-border);
    border-radius: 12px;
    background: var(--chip-bg);
    display: flex;
    align-items: center;
    gap: 10px;
    transition: background 140ms ease, border-color 140ms ease, box-shadow 140ms ease;
  }

  :global(.command-search-icon) {
    flex-shrink: 0;
    color: var(--ink-3);
  }

  .command-input {
    flex: 1;
    min-width: 0;
    height: 42px;
    border: none;
    outline: none;
    background: transparent;
    font-size: 14px;
    font-weight: 450;
    color: var(--ink-1);
  }

  .command-input::placeholder {
    color: var(--ink-3);
  }

  .command-form:focus-within {
    border-color: var(--ink-3);
    background: var(--capsule-bg);
    box-shadow: 0 0 0 3px var(--accent-soft);
  }

  .command-mode-row {
    padding: 0 10px;
  }

  .command-mode-row :global(.seg-track) {
    width: 100%;
  }

  .command-shortcuts {
    padding: 8px 13px 10px;
    color: var(--ink-3);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-wrap: wrap;
    gap: 5px 12px;
    font-size: 10.5px;
  }

  .command-shortcuts span {
    white-space: nowrap;
  }

  .command-shortcuts kbd {
    margin-right: 3px;
    padding: 1px 4px;
    border: 1px solid var(--stage-border);
    border-radius: 4px;
    background: var(--chip-bg);
    color: var(--ink-2);
    font-family: inherit;
    font-size: 9.5px;
  }

  .command-gemini-answer:not(:empty) {
    margin: 0 10px 10px;
  }

  .command-list {
    border-top: 1px solid rgba(128, 138, 156, 0.12);
    padding: 6px 8px 8px;
    max-height: 240px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .command-item {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 10px;
    border-radius: 10px;
    border: none;
    background: transparent;
    cursor: pointer;
    text-align: left;
    transition:
      background 110ms ease,
      transform 260ms var(--ease-spring);
  }

  .command-item:hover,
  .command-item.active {
    background: var(--row-hover);
  }

  .command-item:active {
    transform: scale(0.975);
    transition: transform 55ms var(--ease-press);
  }

  .item-title {
    flex: 1;
    font-size: 13px;
    color: var(--ink-1);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .item-domain {
    font-size: 11.5px;
    color: var(--ink-3);
  }

  .hover-drawer {
    position: absolute;
    padding: 10px;
    background: var(--modal-bg);
    backdrop-filter: blur(28px) saturate(135%);
    border: 1px solid var(--modal-border);
    box-shadow: var(--modal-shadow);
    display: flex;
    flex-direction: column;
    gap: 6px;
    pointer-events: auto;
    will-change: transform, opacity;
  }

  .drawer-essentials {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 6px;
  }

  .drawer-ess-btn {
    height: 36px;
    padding: 0;
    border-radius: 10px;
    border: none;
    background: var(--tile-bg);
    display: grid;
    place-items: center;
    cursor: pointer;
    transition:
      background 120ms ease,
      transform 280ms var(--ease-spring);
  }

  .drawer-ess-btn:hover {
    background: var(--tile-hover);
    transform: scale(1.04);
  }

  .drawer-ess-btn:active {
    transform: scale(0.88);
    transition: transform 55ms var(--ease-press);
  }

  .drawer-newtab {
    height: 34px;
    padding: 0 10px;
    flex-shrink: 0;
    border-radius: 9px;
    border: none;
    background: transparent;
    color: var(--ink-2);
    display: flex;
    align-items: center;
    gap: 9px;
    font-size: 13px;
    cursor: pointer;
    transition:
      background 120ms ease,
      color 120ms ease,
      transform 260ms var(--ease-spring);
  }

  .drawer-newtab:hover {
    background: var(--row-hover);
    color: var(--ink-1);
  }

  .drawer-newtab:active {
    transform: scale(0.965);
    transition: transform 55ms var(--ease-press);
  }

  .drawer-tabs {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 2px;
    overflow-y: auto;
  }

  .drawer-tab {
    height: 34px;
    padding: 0 10px;
    flex-shrink: 0;
    border-radius: 10px;
    display: flex;
    align-items: center;
    gap: 9px;
    cursor: pointer;
    transition:
      background 120ms ease,
      transform 260ms var(--ease-spring);
  }

  .drawer-tab:hover {
    background: var(--row-hover);
  }

  .drawer-tab:active {
    transform: scale(0.97);
    transition: transform 55ms var(--ease-press);
  }

  .drawer-tab.active {
    background: var(--capsule-bg);
    box-shadow: var(--capsule-shadow);
  }

  .drawer-close {
    width: 20px;
    height: 20px;
    padding: 0;
    flex: 0 0 20px;
    border: none;
    border-radius: 6px;
    background: transparent;
    color: var(--ink-2);
    display: grid;
    place-items: center;
    cursor: pointer;
    transition:
      background 100ms ease,
      color 100ms ease,
      transform 340ms var(--ease-spring);
  }

  .drawer-close:hover {
    background: var(--chip-active);
    color: var(--ink-1);
  }

  .drawer-close :global(svg),
  .drawer-ess-btn :global(svg) {
    display: block;
  }

  .drawer-tab:has(.drawer-close:hover):active {
    transform: none;
  }

  .drawer-tab:focus-visible {
    outline-offset: -2px;
  }

  .drawer-close:active {
    transform: scale(0.85);
  }

  .settings-popover {
    position: absolute;
    top: 46px;
    right: 12px;
    width: 300px;
    max-height: calc(100vh - 64px);
    overflow-y: auto;
    padding: 14px;
    border-radius: 16px;
    background: var(--modal-bg);
    backdrop-filter: blur(28px) saturate(135%);
    border: 1px solid var(--modal-border);
    box-shadow: var(--modal-shadow);
    display: flex;
    flex-direction: column;
    gap: 12px;
    pointer-events: auto;
    will-change: transform, opacity;
  }

  .setting-row.toggle {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 12.5px;
    color: var(--ink-1);
  }

  .switch {
    width: 36px;
    height: 20px;
    border-radius: 999px;
    border: none;
    background: var(--chip-bg);
    padding: 2.5px;
    cursor: pointer;
    display: flex;
    align-items: center;
    transition:
      background 160ms ease,
      transform 260ms var(--ease-spring);
  }

  .switch:active {
    transform: scale(0.93);
    transition: transform 55ms var(--ease-press);
  }

  .switch.on {
    background: var(--accent);
  }

  .switch .thumb {
    width: 15px;
    height: 15px;
    border-radius: 999px;
    background: var(--accent-fg);
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.22);
    transition:
      transform 260ms var(--ease-spring),
      width 90ms var(--ease-press);
  }

  .switch:active .thumb {
    width: 19px;
  }

  .switch.on .thumb {
    transform: translateX(16px);
  }

  .switch.on:active .thumb {
    transform: translateX(12px);
  }

  .setting-block {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .block-label {
    font-size: 11.5px;
    color: var(--ink-2);
  }

  .seg-group {
    display: flex;
    gap: 3px;
    padding: 3px;
    border-radius: 10px;
    background: var(--chip-bg);
  }

  .seg-group.wrap {
    flex-wrap: wrap;
  }

  .seg-btn {
    flex: 1;
    min-width: 64px;
    padding: 5px 7px;
    border-radius: 7px;
    border: none;
    background: transparent;
    font-size: 11.5px;
    font-weight: 500;
    color: var(--ink-2);
    cursor: pointer;
    transition:
      background 130ms ease,
      color 120ms ease,
      transform 260ms var(--ease-spring);
  }

  .seg-btn:active {
    transform: scale(0.94);
    transition: transform 55ms var(--ease-press);
  }

  .seg-btn.active {
    background: var(--chip-active);
    color: var(--ink-1);
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.08);
  }

  .slider-row {
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 12px;
  }

  .slider-head {
    display: flex;
    justify-content: space-between;
    color: var(--ink-2);
  }

  .tint-row {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
  }

  .tint-reset {
    height: 26px;
    padding: 0 9px;
    border-radius: 7px;
    border: none;
    background: var(--chip-bg);
    font-size: 11px;
    font-weight: 500;
    color: var(--ink-2);
    display: inline-flex;
    align-items: center;
    cursor: pointer;
    transition: background 120ms ease, color 120ms ease;
  }

  .tint-reset.active {
    background: var(--chip-active);
    color: var(--ink-1);
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.08);
  }

  .tint-swatch {
    width: 22px;
    height: 22px;
    border-radius: 999px;
    border: 2px solid transparent;
    cursor: pointer;
    transition: transform 200ms var(--ease-spring), border-color 120ms ease;
  }

  .tint-swatch:hover {
    transform: scale(1.1);
  }

  .tint-swatch.active {
    border-color: var(--ink-1);
    transform: scale(1.06);
  }

  .mesh-colors {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .media-actions {
    display: flex;
    gap: 6px;
  }

  .action-pill {
    flex: 1;
    height: 30px;
    padding: 0 10px;
    border-radius: 8px;
    border: none;
    background: var(--chip-bg);
    font-size: 12px;
    font-weight: 500;
    color: var(--ink-1);
    cursor: pointer;
    transition: background 120ms ease, transform 240ms var(--ease-spring);
  }

  .action-pill.primary {
    background: var(--chip-active);
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.08);
  }

  .action-pill:active {
    transform: scale(0.96);
  }

  .media-filename {
    font-size: 11px;
    color: var(--ink-2);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .menu-popover {
    position: absolute;
    top: 46px;
    right: 12px;
    width: 262px;
    padding: 6px;
    border-radius: 14px;
    background: var(--modal-bg);
    backdrop-filter: blur(28px) saturate(135%);
    border: 1px solid var(--modal-border);
    box-shadow: var(--modal-shadow);
    display: flex;
    flex-direction: column;
    gap: 2px;
    pointer-events: auto;
    will-change: transform, opacity;
  }

  .menu-item {
    height: 33px;
    padding: 0 10px;
    border-radius: 9px;
    border: none;
    background: transparent;
    color: var(--ink-1);
    font-size: 12.5px;
    display: flex;
    align-items: center;
    gap: 9px;
    cursor: pointer;
    text-align: left;
    transition: background 110ms ease, transform 220ms var(--ease-spring);
  }

  .menu-item:hover {
    background: var(--row-hover);
  }

  .menu-item:active {
    transform: scale(0.97);
  }

  .menu-item.danger:hover {
    background: rgba(220, 38, 38, 0.16);
  }

  .menu-label {
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .menu-shortcut {
    font-size: 11px;
    color: var(--ink-3);
  }

  .menu-pill {
    padding: 2px 7px;
    border-radius: 999px;
    background: var(--chip-bg);
    color: var(--ink-3);
    font-size: 10.5px;
    font-weight: 600;
  }

  .menu-pill.on {
    background: var(--chip-active);
    color: var(--ink-1);
  }

  .menu-dot {
    width: 8px;
    height: 8px;
    margin: 0 3px;
    border-radius: 999px;
    background: var(--ink-3);
    opacity: 0.45;
  }

  .menu-dot.on {
    background: var(--accent);
    opacity: 1;
  }

  .menu-sep {
    height: 1px;
    margin: 4px 8px;
    background: var(--divider-bg);
  }

  .menu-block {
    padding: 4px 4px 2px;
  }

  .menu-zoom-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 4px 10px;
    gap: 8px;
  }

  .menu-zoom-title {
    font-size: 12.5px;
    color: var(--ink-2);
  }

  .zoom-controls {
    display: flex;
    align-items: center;
    gap: 3px;
  }

  .zoom-btn,
  .zoom-value {
    height: 24px;
    min-width: 24px;
    padding: 0 6px;
    border-radius: 7px;
    border: none;
    background: var(--chip-bg);
    color: var(--ink-1);
    font-size: 11px;
    display: grid;
    place-items: center;
    cursor: pointer;
  }

  .zoom-btn:disabled,
  .zoom-value:disabled {
    opacity: 0.35;
    cursor: default;
  }

  .device-modal {
    position: absolute;
    top: 20vh;
    left: 50%;
    transform: translateX(-50%);
    width: min(440px, calc(100vw - 40px));
    padding: 16px;
    border-radius: 16px;
    background: var(--modal-bg);
    backdrop-filter: blur(28px) saturate(135%);
    border: 1px solid var(--modal-border);
    box-shadow: var(--modal-shadow);
    display: flex;
    flex-direction: column;
    gap: 12px;
    pointer-events: auto;
    will-change: transform, opacity;
  }

  .device-head {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .device-title {
    font-size: 14.5px;
    font-weight: 600;
    color: var(--ink-1);
  }

  .device-origin {
    font-size: 11.5px;
    color: var(--ink-3);
  }

  .device-list {
    max-height: 220px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .device-empty {
    padding: 20px 12px;
    text-align: center;
    font-size: 12px;
    color: var(--ink-2);
  }

  .device-item {
    padding: 10px 12px;
    border-radius: 10px;
    border: 1px solid transparent;
    background: var(--chip-bg);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    cursor: pointer;
    text-align: left;
  }

  .device-item.selected {
    background: var(--chip-active);
    border-color: var(--pane-divider);
  }

  .device-name {
    font-size: 13px;
    font-weight: 500;
    color: var(--ink-1);
  }

  .device-ids {
    font-size: 11px;
    color: var(--ink-3);
    font-family: monospace;
  }

  .device-actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }

  .item-kind {
    padding: 1px 6px;
    border-radius: 6px;
    background: var(--chip-bg);
    color: var(--ink-2);
    font-size: 10.5px;
    font-weight: 500;
  }

  .downloads-popover,
  .password-popover {
    width: 310px;
    padding: 12px;
    gap: 10px;
  }

  .popover-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .popover-title {
    font-size: 13px;
    font-weight: 600;
  }

  .clear-btn {
    border: none;
    background: transparent;
    color: var(--ink-2);
    font-size: 11px;
    cursor: pointer;
  }

  .clear-btn:hover {
    color: var(--ink-1);
  }

  .download-list {
    max-height: 240px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .download-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 8px 10px;
    border-radius: 10px;
    background: var(--chip-bg);
  }

  .download-meta {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .download-name {
    font-size: 12px;
    font-weight: 500;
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
    background: var(--row-hover);
    overflow: hidden;
    margin-top: 2px;
  }

  .progress-fill {
    height: 100%;
    background: var(--accent);
    transition: width 160ms linear;
  }

  .download-actions {
    display: flex;
    gap: 4px;
    flex-shrink: 0;
  }

  .pw-head {
    display: flex;
    align-items: flex-start;
    gap: 10px;
  }

  .autofill-popover {
    position: absolute;
    padding: 6px;
    border-radius: 12px;
    background: var(--modal-bg);
    backdrop-filter: blur(24px) saturate(135%);
    border: 1px solid var(--modal-border);
    box-shadow: var(--modal-shadow);
    display: flex;
    flex-direction: column;
    gap: 2px;
    pointer-events: auto;
  }

  .autofill-label {
    padding: 4px 8px 3px;
    font-size: 10.5px;
    color: var(--ink-3);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
