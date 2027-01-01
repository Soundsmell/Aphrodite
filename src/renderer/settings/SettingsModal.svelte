<script lang="ts">
  import { untrack } from 'svelte';
  import {
    Bookmark,
    Cpu,
    ExternalLink,
    Keyboard,
    KeyRound,
    Palette,
    Puzzle,
    Search,
    Shield,
    ShieldBan,
    SlidersHorizontal,
    Sparkles,
    X
  } from 'lucide-svelte';
  import type {
    AddressBarFormat,
    AnimationPreset,
    BrowserSnapshot,
    SearchEngine
  } from '@shared/types/settings';
  import { extractDisplayDomain } from '@shared/utils/url';
  import '../styles/settings-pages.css';
  import GlassColorPicker from '../components/GlassColorPicker.svelte';
  import GlassSelect from '../components/GlassSelect.svelte';
  import SegmentedControl from '../components/SegmentedControl.svelte';
  import {
    ACCENT_SWATCHES,
    CLOCK_FORMATS,
    COLOR_SCHEMES,
    COMMAND_DIRECTIONS,
    COMMAND_ORDERS,
    MATERIALS,
    SCROLL_TOPBAR_MODES,
    SEARCH_ENGINES,
    DOCK_NEWTAB_POSITIONS,
    SIDEBAR_POSITIONS,
    UI_DENSITIES
  } from '../components/studioOptions';
  import { modalIn, modalOut } from '../transitions/spring';
  import LibrarySettings from './LibrarySettings.svelte';
  import PasswordSettings from './PasswordSettings.svelte';
  import PrivacySettings from './PrivacySettings.svelte';
  import ShortcutSettings from './ShortcutSettings.svelte';

  type SectionId =
    | 'general'
    | 'search'
    | 'shortcuts'
    | 'appearance'
    | 'library'
    | 'privacy'
    | 'passwords'
    | 'adblock'
    | 'extensions'
    | 'system';

  interface Props {
    snapshot: BrowserSnapshot;
    onClose: () => void;
    initialSection?: SectionId;
  }

  type NavIcon = typeof SlidersHorizontal;

  interface SectionMeta {
    id: SectionId;
    label: string;
    heading: string;
    subtitle: string;
    icon: NavIcon;
    badgeBg: string;
  }

  let { snapshot, onClose, initialSection }: Props = $props();

  let activeSection = $state<SectionId>(untrack(() => initialSection ?? 'general'));
  let lastInitialSection = untrack(() => initialSection);
  let mainEl = $state<HTMLElement | null>(null);
  let updatingFilters = $state(false);
  let filterStatusMessage = $state('');
  let backupMessage = $state('');

  $effect(() => {
    if (initialSection !== lastInitialSection) {
      lastInitialSection = initialSection;
      if (initialSection) activeSection = initialSection;
    }
  });

  const SECTIONS: SectionMeta[] = [
    {
      id: 'general',
      label: '일반',
      heading: '일반',
      subtitle: '빈 화면 시계, 탭 동작 및 세션 복원을 설정합니다.',
      icon: SlidersHorizontal,
      badgeBg: '#8e8e93'
    },
    {
      id: 'search',
      label: '검색',
      heading: '검색',
      subtitle: '기본 검색 엔진과 플로팅 검색창 제안 배치를 구성합니다.',
      icon: Search,
      badgeBg: '#0a84ff'
    },
    {
      id: 'shortcuts',
      label: '단축키',
      heading: '단축키',
      subtitle: '브라우저 주요 동작의 키보드 조합을 지정합니다.',
      icon: Keyboard,
      badgeBg: '#5e5ce6'
    },
    {
      id: 'appearance',
      label: '모양',
      heading: '모양',
      subtitle: '화면 모드, 블러 재질, 상단바, 사이드바 및 배율을 조정합니다.',
      icon: Palette,
      badgeBg: '#32ade6'
    },
    {
      id: 'library',
      label: '북마크 · 기록',
      heading: '북마크 · 기록',
      subtitle: '북마크 폴더 정리와 방문 기록을 관리합니다.',
      icon: Bookmark,
      badgeBg: '#ff9f0a'
    },
    {
      id: 'privacy',
      label: '개인정보 · 사이트',
      heading: '개인정보 · 사이트',
      subtitle: '사이트 권한, 쿠키 및 웹 캐시를 제어합니다.',
      icon: Shield,
      badgeBg: '#30d158'
    },
    {
      id: 'passwords',
      label: '비밀번호',
      heading: '비밀번호',
      subtitle: '기기에 암호화되어 보관된 로그인 정보를 관리합니다.',
      icon: KeyRound,
      badgeBg: '#636366'
    },
    {
      id: 'adblock',
      label: '광고 차단',
      heading: '광고 차단',
      subtitle: '광고·추적기 필터링과 예외 도메인을 관리합니다.',
      icon: ShieldBan,
      badgeBg: '#ff453a'
    },
    {
      id: 'extensions',
      label: '확장 프로그램 · 장치',
      heading: '확장 프로그램 · 장치',
      subtitle: '설치된 확장 프로그램과 하드웨어 장치 권한을 관리합니다.',
      icon: Puzzle,
      badgeBg: '#bf5af2'
    },
    {
      id: 'system',
      label: '성능 · 시스템',
      heading: '성능 · 시스템',
      subtitle: '하드웨어 가속, 탭 절전, 백업 및 버전 정보를 확인합니다.',
      icon: Cpu,
      badgeBg: '#64748b'
    }
  ];

  const SEARCH_ENGINE_OPTIONS: Array<{ value: SearchEngine; label: string }> = SEARCH_ENGINES.map(
    (engine) => ({ value: engine.id, label: engine.label })
  );

  const ADDRESS_BAR_FORMAT_OPTIONS: Array<{ value: AddressBarFormat; label: string }> = [
    { value: 'domain', label: '도메인' },
    { value: 'host', label: '호스트' },
    { value: 'origin', label: '오리진' },
    { value: 'path', label: '경로' },
    { value: 'full', label: '전체 URL' }
  ];

  const ANIMATION_PRESET_OPTIONS: Array<{ id: AnimationPreset; label: string }> = [
    { id: 'gentle', label: '부드럽게' },
    { id: 'balanced', label: '균형' },
    { id: 'snappy', label: '빠르게' }
  ];

  const ZOOM_PRESETS = [0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5];
  const SLEEP_MINUTE_PRESETS = [1, 3, 5, 10, 15, 30, 60, 120];

  const theme = $derived(snapshot.settings.theme);
  const currentSectionMeta = $derived(
    SECTIONS.find((sec) => sec.id === activeSection) ?? SECTIONS[0]
  );

  const activeAccentHex = $derived((theme.accentColor || '#0a84ff').toLowerCase());
  const isCustomAccent = $derived(
    !ACCENT_SWATCHES.some((swatch) => swatch.hex.toLowerCase() === activeAccentHex)
  );
  const isSolidMaterial = $derived(theme.material === 'solid');

  const zoomOptions = $derived.by(() => {
    const current = Number(snapshot.settings.defaultZoomFactor.toFixed(2));
    const values = ZOOM_PRESETS.includes(current)
      ? ZOOM_PRESETS
      : [...ZOOM_PRESETS, current].sort((a, b) => a - b);
    return values.map((factor) => ({ value: factor, label: `${Math.round(factor * 100)}%` }));
  });

  const sleepMinuteOptions = $derived.by(() => {
    const current = snapshot.settings.tabSleepMinutes;
    const values = SLEEP_MINUTE_PRESETS.includes(current)
      ? SLEEP_MINUTE_PRESETS
      : [...SLEEP_MINUTE_PRESETS, current].sort((a, b) => a - b);
    return values.map((minutes) => ({
      value: minutes,
      label: minutes >= 60 && minutes % 60 === 0 ? `${minutes / 60}시간` : `${minutes}분`
    }));
  });

  function selectSection(id: SectionId): void {
    activeSection = id;
    if (mainEl) mainEl.scrollTop = 0;
  }

  function handleWindowKeyDown(e: KeyboardEvent): void {
    if (e.key === 'Escape' && !e.defaultPrevented) {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    }
  }

  async function runFilterUpdate(): Promise<void> {
    if (updatingFilters) return;
    updatingFilters = true;
    filterStatusMessage = '업데이트하는 중...';
    try {
      const ok = await window.aphrodite.updateAdblockFilters();
      filterStatusMessage = ok
        ? '최신 필터 목록으로 업데이트했습니다.'
        : '네트워크 오류로 업데이트하지 못했습니다.';
    } catch {
      filterStatusMessage = '네트워크 오류로 업데이트하지 못했습니다.';
    } finally {
      updatingFilters = false;
    }
  }
</script>

<svelte:window onkeydown={handleWindowKeyDown} />

<div
  class="settings-modal"
  role="dialog"
  aria-modal="true"
  aria-label="설정"
  tabindex="-1"
  in:modalIn
  out:modalOut
  onclick={(e) => e.stopPropagation()}
  onkeydown={(e) => {
    if (e.key === 'Escape' && !e.defaultPrevented) {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    }
  }}
>
  <aside class="modal-sidebar">
    <div class="sidebar-header">
      <span class="sidebar-title">설정</span>
      <button
        type="button"
        class="close-btn"
        aria-label="설정 닫기"
        title="닫기 (Esc)"
        onclick={onClose}
      >
        <X size={14} strokeWidth={2} />
      </button>
    </div>

    <nav class="sidebar-nav thin-scroll" aria-label="설정 항목">
      {#each SECTIONS as sec (sec.id)}
        {@const Icon = sec.icon}
        <button
          type="button"
          class="nav-item"
          class:active={activeSection === sec.id}
          aria-current={activeSection === sec.id ? 'page' : undefined}
          onclick={() => selectSection(sec.id)}
        >
          <span class="nav-badge" style={`background: ${sec.badgeBg};`} aria-hidden="true">
            <Icon size={13} strokeWidth={2} />
          </span>
          <span class="nav-label">{sec.label}</span>
        </button>
      {/each}
    </nav>
  </aside>

  <main bind:this={mainEl} class="modal-content thin-scroll">
    <div class="content-inner">
      <header class="section-header">
        <h2 class="section-heading">{currentSectionMeta.heading}</h2>
        <p class="section-subtitle">{currentSectionMeta.subtitle}</p>
      </header>

      {#if activeSection === 'general'}
        <div class="sp-stack">
          <div class="sp-section-title">빈 화면</div>
          <section class="sp-group">
            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title">빈 화면 시계 표시</div>
                <div class="sp-desc">열린 탭이 없을 때 현재 시각을 표시합니다.</div>
              </div>
              <button
                type="button"
                class="sp-switch"
                role="switch"
                aria-checked={snapshot.settings.showEmptyClock}
                aria-label="빈 화면 시계 표시 전환"
                onclick={() =>
                  window.aphrodite.updateSettings({
                    showEmptyClock: !snapshot.settings.showEmptyClock
                  })}
              ></button>
            </div>

            <div class="sp-row" class:row-muted={!snapshot.settings.showEmptyClock}>
              <div class="sp-copy">
                <div class="sp-title">시계 형식</div>
                <div class="sp-desc">24시간 또는 오전·오후 12시간 표기를 선택합니다.</div>
              </div>
              <div
                class="seg-fit"
                inert={!snapshot.settings.showEmptyClock}
                aria-disabled={!snapshot.settings.showEmptyClock}
              >
                <SegmentedControl
                  options={CLOCK_FORMATS}
                  value={snapshot.settings.clockFormat}
                  compact
                  onchange={(id) => window.aphrodite.updateSettings({ clockFormat: id })}
                />
              </div>
            </div>
          </section>

          <div class="sp-section-title">탭 및 세션</div>
          <section class="sp-group">
            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title">시작 시 이전 탭 복원</div>
                <div class="sp-desc">브라우저를 다시 열 때 지난 세션을 복원합니다.</div>
              </div>
              <button
                type="button"
                class="sp-switch"
                role="switch"
                aria-checked={snapshot.settings.restoreSessionOnStartup}
                aria-label="시작 시 이전 탭 복원 전환"
                onclick={() =>
                  window.aphrodite.updateSettings({
                    restoreSessionOnStartup: !snapshot.settings.restoreSessionOnStartup
                  })}
              ></button>
            </div>

            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title">탭 닫기 버튼 항상 표시</div>
                <div class="sp-desc">마우스를 올리지 않아도 닫기 버튼을 항상 보여줍니다.</div>
              </div>
              <button
                type="button"
                class="sp-switch"
                role="switch"
                aria-checked={snapshot.settings.alwaysShowTabCloseButtons}
                aria-label="탭 닫기 버튼 항상 표시 전환"
                onclick={() =>
                  window.aphrodite.updateSettings({
                    alwaysShowTabCloseButtons: !snapshot.settings.alwaysShowTabCloseButtons
                  })}
              ></button>
            </div>

            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title">사이드바 에센셜 표시</div>
                <div class="sp-desc">사이드바 상단에 고정 사이트 영역을 표시합니다.</div>
              </div>
              <button
                type="button"
                class="sp-switch"
                role="switch"
                aria-checked={snapshot.settings.essentialsEnabled}
                aria-label="사이드바 에센셜 표시 전환"
                onclick={() =>
                  window.aphrodite.updateSettings({
                    essentialsEnabled: !snapshot.settings.essentialsEnabled
                  })}
              ></button>
            </div>
          </section>
        </div>

      {:else if activeSection === 'search'}
        <div class="sp-stack">
          <div class="sp-section-title">기본 검색 엔진</div>
          <section class="sp-group">
            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title">검색 엔진</div>
                <div class="sp-desc">주소창 및 플로팅 검색창에서 사용할 기본 검색 공급자입니다.</div>
              </div>
              <GlassSelect
                options={SEARCH_ENGINE_OPTIONS}
                value={snapshot.settings.searchEngine}
                ariaLabel="기본 검색 엔진"
                onchange={(value) => window.aphrodite.updateSettings({ searchEngine: value })}
              />
            </div>

            {#if snapshot.settings.searchEngine === 'custom'}
              <div class="sp-row stack-row">
                <label class="sp-field" for="custom-search-url">
                  <span>커스텀 검색 주소</span>
                  <input
                    id="custom-search-url"
                    class="sp-input"
                    type="url"
                    value={snapshot.settings.customSearchEngineUrl}
                    placeholder="https://www.bing.com/search?q=%s"
                    spellcheck="false"
                    onchange={(e) =>
                      window.aphrodite.updateSettings({
                        customSearchEngineUrl: e.currentTarget.value
                      })}
                    onkeydown={(e) => {
                      if (e.key === 'Enter') e.currentTarget.blur();
                    }}
                  />
                </label>
                <div class="sp-desc">검색어 자리에 <code>%s</code>를 입력하세요.</div>
              </div>
            {/if}
          </section>

          <div class="sp-section-title">플로팅 검색창 제안 목록 배치</div>
          <section class="sp-group">
            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title">제안 목록 펼침 방향</div>
                <div class="sp-desc">검색창 기준으로 제안 목록이 펼쳐질 방향입니다.</div>
              </div>
              <div class="seg-fit">
                <SegmentedControl
                  options={COMMAND_DIRECTIONS}
                  value={snapshot.settings.commandDropdownDirection}
                  compact
                  onchange={(id) =>
                    window.aphrodite.updateSettings({ commandDropdownDirection: id })}
                />
              </div>
            </div>

            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title">제안 그룹 배치 순서</div>
                <div class="sp-desc">검색어 자동완성과 연동 사이트 중 먼저 표시할 그룹입니다.</div>
              </div>
              <div class="seg-fit">
                <SegmentedControl
                  options={COMMAND_ORDERS}
                  value={snapshot.settings.commandSuggestionOrder}
                  compact
                  onchange={(id) =>
                    window.aphrodite.updateSettings({ commandSuggestionOrder: id })}
                />
              </div>
            </div>

            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title">검색어 자동완성 표시</div>
                <div class="sp-desc">입력 중인 키워드의 추천 검색어를 함께 표시합니다.</div>
              </div>
              <button
                type="button"
                class="sp-switch"
                role="switch"
                aria-checked={snapshot.settings.commandShowAutocomplete}
                aria-label="검색어 자동완성 표시 전환"
                onclick={() =>
                  window.aphrodite.updateSettings({
                    commandShowAutocomplete: !snapshot.settings.commandShowAutocomplete
                  })}
              ></button>
            </div>

            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title">열린 탭 · 북마크 · 기록 연동 표시</div>
                <div class="sp-desc">열려 있는 탭, 북마크, 방문 기록을 검색 결과에 포함합니다.</div>
              </div>
              <button
                type="button"
                class="sp-switch"
                role="switch"
                aria-checked={snapshot.settings.commandShowSites}
                aria-label="열린 탭 북마크 기록 연동 표시 전환"
                onclick={() =>
                  window.aphrodite.updateSettings({
                    commandShowSites: !snapshot.settings.commandShowSites
                  })}
              ></button>
            </div>
          </section>

          <div class="sp-section-title">주소창 및 단축키</div>
          <section class="sp-group">
            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title">주소창 표시 형식</div>
                <div class="sp-desc">편집 중이 아닐 때 주소창에 보여줄 URL 범위입니다.</div>
              </div>
              <GlassSelect
                options={ADDRESS_BAR_FORMAT_OPTIONS}
                value={snapshot.settings.addressBarFormat}
                ariaLabel="주소창 표시 형식"
                onchange={(value) => window.aphrodite.updateSettings({ addressBarFormat: value })}
              />
            </div>

            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title">입력 힌트 툴팁 표시</div>
                <div class="sp-desc">검색창 하단 안내 및 마우스 호버 도움말을 표시합니다.</div>
              </div>
              <button
                type="button"
                class="sp-switch"
                role="switch"
                aria-checked={snapshot.settings.searchTooltipsEnabled}
                aria-label="입력 힌트 툴팁 표시 전환"
                onclick={() =>
                  window.aphrodite.updateSettings({
                    searchTooltipsEnabled: !snapshot.settings.searchTooltipsEnabled
                  })}
              ></button>
            </div>

            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title title-inline">
                  <Sparkles size={13} strokeWidth={2} />
                  <span>Google AI 모드</span>
                </div>
                <div class="sp-desc">검색창에서 단축키를 눌러 AI 모드로 바로 검색합니다.</div>
              </div>
              <div class="sp-actions">
                <span class="kbd-badge tabular-nums">{snapshot.settings.shortcutBindings.googleAi}</span>
                <button
                  type="button"
                  class="sp-btn"
                  onclick={() => selectSection('shortcuts')}
                >
                  단축키 변경
                </button>
              </div>
            </div>
          </section>
        </div>

      {:else if activeSection === 'shortcuts'}
        <ShortcutSettings {snapshot} />

      {:else if activeSection === 'appearance'}
        <div class="sp-stack">
          <div class="sp-section-title">테마 및 재질</div>
          <section class="sp-group">
            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title">화면 모드</div>
                <div class="sp-desc">시스템 설정을 따르거나 라이트·다크 모드를 고정합니다.</div>
              </div>
              <div class="seg-fit">
                <SegmentedControl
                  options={COLOR_SCHEMES}
                  value={theme.colorScheme}
                  compact
                  onchange={(id) => window.aphrodite.updateTheme({ colorScheme: id })}
                />
              </div>
            </div>

            <div class="sp-row wrap">
              <div class="sp-copy">
                <div class="sp-title">UI 포인트 컬러</div>
                <div class="sp-desc">활성 버튼, 토글, 포커스 링의 강조 색상입니다.</div>
              </div>
              <div class="accent-row">
                {#each ACCENT_SWATCHES as swatch (swatch.hex)}
                  <button
                    type="button"
                    class="accent-circle"
                    class:active={activeAccentHex === swatch.hex.toLowerCase()}
                    style={`--swatch: ${swatch.hex};`}
                    title={swatch.label}
                    aria-label={`${swatch.label} 포인트 컬러`}
                    aria-pressed={activeAccentHex === swatch.hex.toLowerCase()}
                    onclick={() => window.aphrodite.updateTheme({ accentColor: swatch.hex })}
                  ></button>
                {/each}
                <GlassColorPicker
                  label="직접"
                  value={theme.accentColor}
                  active={isCustomAccent}
                  compact
                  onchange={(hex) => window.aphrodite.updateTheme({ accentColor: hex })}
                />
              </div>
            </div>

            <div class="sp-row stack-row">
              <div class="sp-copy">
                <div class="sp-title">창 블러 재질</div>
                <div class="sp-desc">활성 상태에서 Windows 11 DWM 블러를 사용하며, 비활성 시 깔끔한 다크 표면으로 자동 전환됩니다.</div>
              </div>
              <div class="seg-full">
                <SegmentedControl
                  options={MATERIALS}
                  value={theme.material}
                  compact
                  onchange={(id) => window.aphrodite.updateTheme({ material: id })}
                />
              </div>
            </div>

            <div class="sp-row stack-row" class:row-muted={isSolidMaterial}>
              <div class="slider-header">
                <div class="sp-copy">
                  <label class="sp-title" for="glass-opacity-slider">배경 투과 농도</label>
                  <div class="sp-desc">
                    {isSolidMaterial
                      ? '단색 재질에서는 배경 투과 농도가 적용되지 않습니다.'
                      : '낮을수록 바탕화면이 더 선명하게 비칩니다.'}
                  </div>
                </div>
                <span class="value-pill tabular-nums">{Math.round(theme.glassOpacity * 100)}%</span>
              </div>
              <input
                id="glass-opacity-slider"
                type="range"
                min="0.2"
                max="0.95"
                step="0.01"
                disabled={isSolidMaterial}
                value={theme.glassOpacity}
                oninput={(e) =>
                  window.aphrodite.updateTheme({
                    glassOpacity: Number(e.currentTarget.value)
                  })}
              />
            </div>
          </section>

          <div class="sp-section-title">레이아웃</div>
          <section class="sp-group">
            <div class="sp-row stack-row">
              <div class="sp-copy">
                <div class="sp-title">스크롤 시 상단 주소창</div>
                <div class="sp-desc">웹페이지를 아래로 스크롤할 때 상단 주소창의 동작 방식입니다.</div>
              </div>
              <div class="seg-full">
                <SegmentedControl
                  options={SCROLL_TOPBAR_MODES}
                  value={theme.scrollTopBarMode}
                  compact
                  onchange={(id) => window.aphrodite.updateTheme({ scrollTopBarMode: id })}
                />
              </div>
            </div>

            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title">새 탭 버튼 위치</div>
                <div class="sp-desc">새 탭(+) 버튼을 세로 캡슐의 상단 또는 하단에 배치합니다.</div>
              </div>
              <div class="seg-fit">
                <SegmentedControl
                  options={DOCK_NEWTAB_POSITIONS}
                  value={theme.dockNewTabPosition ?? 'top'}
                  compact
                  onchange={(id) => window.aphrodite.updateTheme({ dockNewTabPosition: id })}
                />
              </div>
            </div>

            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title">사이드바 위치</div>
                <div class="sp-desc">세로 탭 바를 창 좌측 또는 우측에 배치합니다.</div>
              </div>
              <div class="seg-fit">
                <SegmentedControl
                  options={SIDEBAR_POSITIONS}
                  value={theme.sidebarPosition}
                  compact
                  onchange={(id) => window.aphrodite.updateTheme({ sidebarPosition: id })}
                />
              </div>
            </div>

            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title">UI 밀도</div>
                <div class="sp-desc">컨트롤 높이와 목록 여백의 밀도를 조정합니다.</div>
              </div>
              <div class="seg-fit">
                <SegmentedControl
                  options={UI_DENSITIES}
                  value={theme.uiDensity}
                  compact
                  onchange={(id) => window.aphrodite.updateTheme({ uiDensity: id })}
                />
              </div>
            </div>
          </section>

          <div class="sp-section-title">웹페이지 배율</div>
          <section class="sp-group">
            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title">기본 웹페이지 배율</div>
                <div class="sp-desc">별도 배율이 없는 사이트에 적용할 기본 확대 비율입니다.</div>
              </div>
              <GlassSelect
                options={zoomOptions}
                value={Number(snapshot.settings.defaultZoomFactor.toFixed(2))}
                ariaLabel="기본 웹페이지 배율"
                onchange={(value) => window.aphrodite.updateSettings({ defaultZoomFactor: value })}
              />
            </div>

            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title">사이트별 배율 기억</div>
                <div class="sp-desc">같은 사이트를 다시 열면 마지막 배율을 복원합니다.</div>
              </div>
              <button
                type="button"
                class="sp-switch"
                role="switch"
                aria-checked={snapshot.settings.rememberSiteZoom}
                aria-label="사이트별 배율 기억 전환"
                onclick={() =>
                  window.aphrodite.updateSettings({
                    rememberSiteZoom: !snapshot.settings.rememberSiteZoom
                  })}
              ></button>
            </div>
          </section>

          <div class="sp-section-title">모션</div>
          <section class="sp-group">
            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title">인터페이스 애니메이션</div>
                <div class="sp-desc">전환, 팝오버, 모달에 부드러운 스프링 모션을 적용합니다.</div>
              </div>
              <button
                type="button"
                class="sp-switch"
                role="switch"
                aria-checked={snapshot.settings.interfaceAnimationsEnabled}
                aria-label="인터페이스 애니메이션 전환"
                onclick={() =>
                  window.aphrodite.updateSettings({
                    interfaceAnimationsEnabled: !snapshot.settings.interfaceAnimationsEnabled
                  })}
              ></button>
            </div>

            <div class="sp-row" class:row-muted={!snapshot.settings.interfaceAnimationsEnabled}>
              <div class="sp-copy">
                <div class="sp-title">애니메이션 속도</div>
                <div class="sp-desc">모션의 탄성과 정착 속도를 선택합니다.</div>
              </div>
              <div
                class="seg-fit"
                inert={!snapshot.settings.interfaceAnimationsEnabled}
                aria-disabled={!snapshot.settings.interfaceAnimationsEnabled}
              >
                <SegmentedControl
                  options={ANIMATION_PRESET_OPTIONS}
                  value={snapshot.settings.animationPreset}
                  compact
                  onchange={(id) => window.aphrodite.updateSettings({ animationPreset: id })}
                />
              </div>
            </div>
          </section>
        </div>

      {:else if activeSection === 'library'}
        <LibrarySettings {snapshot} />

      {:else if activeSection === 'privacy'}
        <PrivacySettings {snapshot} />

      {:else if activeSection === 'passwords'}
        <PasswordSettings {snapshot} />

      {:else if activeSection === 'adblock'}
        <div class="sp-stack">
          <div class="sp-section-title">차단 엔진</div>
          <section class="sp-group">
            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title">광고 · 추적기 차단</div>
                <div class="sp-desc tabular-nums">
                  현재 세션에서 차단된 요청 {snapshot.adblockBlockedCount.toLocaleString('ko-KR')}건
                </div>
              </div>
              <button
                type="button"
                class="sp-switch"
                role="switch"
                aria-checked={snapshot.settings.adblockEnabled}
                aria-label="광고 및 추적기 차단 전환"
                onclick={() =>
                  window.aphrodite.updateSettings({
                    adblockEnabled: !snapshot.settings.adblockEnabled
                  })}
              ></button>
            </div>

            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title">유튜브 광고 보호</div>
                <div class="sp-desc">YouTube 재생 중 광고 스크립트 차단 규칙을 적용합니다.</div>
              </div>
              <button
                type="button"
                class="sp-switch"
                role="switch"
                aria-checked={snapshot.settings.youtubeScriptletEnabled}
                aria-label="유튜브 광고 보호 전환"
                onclick={() =>
                  window.aphrodite.updateSettings({
                    youtubeScriptletEnabled: !snapshot.settings.youtubeScriptletEnabled
                  })}
              ></button>
            </div>

            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title">필터 목록</div>
                <div class="sp-desc">
                  {filterStatusMessage ||
                    (snapshot.adblockEngineReady ? '최신 필터가 적용되어 있습니다.' : '필터 엔진 준비 중...')}
                </div>
              </div>
              <button
                type="button"
                class="sp-btn primary"
                disabled={updatingFilters}
                onclick={runFilterUpdate}
              >
                {updatingFilters ? '업데이트 중...' : '필터 업데이트'}
              </button>
            </div>
          </section>

          <div class="sp-section-title">예외 도메인</div>
          <section class="sp-group">
            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title title-inline">
                  <span>허용 목록</span>
                  <span class="sp-badge neutral tabular-nums">{snapshot.settings.adblockWhitelist.length}</span>
                </div>
                <div class="sp-desc">등록된 도메인에서는 광고 차단을 건너뜁니다.</div>
              </div>
            </div>

            {#if snapshot.settings.adblockWhitelist.length === 0}
              <div class="sp-empty">예외로 등록된 사이트가 없습니다.</div>
            {:else}
              {#each snapshot.settings.adblockWhitelist as host (host)}
                <div class="sp-row">
                  <span class="mono-text">{host}</span>
                  <button
                    type="button"
                    class="sp-btn danger"
                    onclick={() => window.aphrodite.removeAdblockWhitelist(host)}
                  >
                    제거
                  </button>
                </div>
              {/each}
            {/if}
          </section>
        </div>

      {:else if activeSection === 'extensions'}
        <div class="sp-stack">
          <div class="sp-section-title">확장 프로그램</div>
          <section class="sp-group">
            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title">Chrome 웹 스토어</div>
                <div class="sp-desc">스토어에서 확장 프로그램을 바로 설치할 수 있습니다.</div>
              </div>
              <button
                type="button"
                class="sp-btn primary"
                onclick={() => window.aphrodite.createTab('https://chromewebstore.google.com')}
              >
                스토어 열기
                <ExternalLink size={12} strokeWidth={2} />
              </button>
            </div>

            <div class="sp-row">
              <div class="sp-title title-inline">
                <span>설치된 확장 프로그램</span>
                <span class="sp-badge neutral tabular-nums">{snapshot.extensions.length}</span>
              </div>
            </div>

            {#if snapshot.extensions.length === 0}
              <div class="sp-empty">설치된 확장 프로그램이 없습니다.</div>
            {:else}
              {#each snapshot.extensions as ext (ext.id)}
                <div class="sp-row">
                  <div class="ext-meta">
                    {#if ext.iconDataUrl}
                      <img src={ext.iconDataUrl} alt="" width="22" height="22" class="ext-icon" />
                    {/if}
                    <div class="sp-copy">
                      <div class="sp-title">{ext.name}</div>
                      <div class="sp-desc tabular-nums">v{ext.version}</div>
                    </div>
                  </div>
                  <div class="sp-actions">
                    {#if ext.optionsUrl}
                      <button
                        type="button"
                        class="sp-btn"
                        onclick={() => ext.optionsUrl && window.aphrodite.createTab(ext.optionsUrl)}
                      >
                        옵션
                      </button>
                    {/if}
                    <button
                      type="button"
                      class="sp-btn danger"
                      onclick={() => window.aphrodite.uninstallExtension(ext.id)}
                    >
                      삭제
                    </button>
                  </div>
                </div>
              {/each}
            {/if}
          </section>

          <div class="sp-section-title">하드웨어 장치 권한</div>
          <section class="sp-group">
            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title title-inline">
                  <span>허용된 장치</span>
                  <span class="sp-badge neutral tabular-nums">{snapshot.devicePermissions.length}</span>
                </div>
                <div class="sp-desc">사이트에 허용된 HID · USB · 시리얼 장치 권한입니다.</div>
              </div>
            </div>

            {#if snapshot.devicePermissions.length === 0}
              <div class="sp-empty">허용된 하드웨어 장치 권한이 없습니다.</div>
            {:else}
              {#each snapshot.devicePermissions as perm (perm.id)}
                <div class="sp-row">
                  <div class="sp-copy">
                    <div class="sp-title title-inline">
                      <span>{perm.deviceName}</span>
                      <span class="sp-badge neutral">{perm.deviceType.toUpperCase()}</span>
                    </div>
                    <div class="sp-desc">{extractDisplayDomain(perm.origin).domain}</div>
                  </div>
                  <button
                    type="button"
                    class="sp-btn danger"
                    onclick={() => window.aphrodite.revokeDevicePermission(perm.id)}
                  >
                    권한 해제
                  </button>
                </div>
              {/each}
            {/if}
          </section>
        </div>

      {:else}
        <div class="sp-stack">
          <div class="sp-section-title">성능 및 절전</div>
          <section class="sp-group">
            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title">하드웨어 가속</div>
                <div class="sp-desc">가능한 경우 GPU를 사용해 영상과 UI를 렌더링합니다.</div>
              </div>
              <button
                type="button"
                class="sp-switch"
                role="switch"
                aria-checked={snapshot.settings.hardwareAcceleration}
                aria-label="하드웨어 가속 전환"
                onclick={() =>
                  window.aphrodite.updateSettings({
                    hardwareAcceleration: !snapshot.settings.hardwareAcceleration
                  })}
              ></button>
            </div>

            {#if snapshot.systemInfo.hardwareAccelerationPendingRestart}
              <div class="sp-row restart-banner">
                <span class="restart-copy">변경 사항을 적용하려면 브라우저를 다시 시작하세요.</span>
                <button
                  type="button"
                  class="sp-btn primary"
                  onclick={() => window.aphrodite.relaunchApp()}
                >
                  다시 시작
                </button>
              </div>
            {/if}

            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title">비활성 탭 자동 절전</div>
                <div class="sp-desc">오래 사용하지 않은 백그라운드 탭의 메모리를 회수합니다.</div>
              </div>
              <button
                type="button"
                class="sp-switch"
                role="switch"
                aria-checked={snapshot.settings.tabSleepEnabled}
                aria-label="비활성 탭 자동 절전 전환"
                onclick={() =>
                  window.aphrodite.updateSettings({
                    tabSleepEnabled: !snapshot.settings.tabSleepEnabled
                  })}
              ></button>
            </div>

            <div class="sp-row" class:row-muted={!snapshot.settings.tabSleepEnabled}>
              <div class="sp-copy">
                <div class="sp-title">절전 대기 시간</div>
                <div class="sp-desc">유휴 상태가 이 시간을 넘기면 탭을 절전합니다.</div>
              </div>
              <GlassSelect
                options={sleepMinuteOptions}
                value={snapshot.settings.tabSleepMinutes}
                ariaLabel="절전 대기 시간"
                disabled={!snapshot.settings.tabSleepEnabled}
                onchange={(value) => window.aphrodite.updateSettings({ tabSleepMinutes: value })}
              />
            </div>
          </section>

          <div class="sp-section-title">백업 및 복원</div>
          <section class="sp-group">
            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title">설정 백업 및 복원</div>
                <div class="sp-desc">
                  {backupMessage || '테마, 에센셜, 북마크 및 기본 설정을 JSON 파일로 저장·복원합니다.'}
                </div>
              </div>
              <div class="sp-actions">
                <button
                  type="button"
                  class="sp-btn primary"
                  onclick={async () => {
                    const ok = await window.aphrodite.exportSettingsBackup();
                    if (ok) backupMessage = '백업 파일을 저장했습니다.';
                  }}
                >
                  내보내기
                </button>
                <button
                  type="button"
                  class="sp-btn"
                  onclick={async () => {
                    const ok = await window.aphrodite.importSettingsBackup();
                    backupMessage = ok
                      ? '백업에서 설정을 복원했습니다.'
                      : '복원이 취소되었거나 파일이 올바르지 않습니다.';
                  }}
                >
                  가져오기
                </button>
              </div>
            </div>
          </section>

          <div class="sp-section-title">버전 정보</div>
          <section class="sp-group">
            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title tabular-nums">Aphrodite v{snapshot.systemInfo.appVersion}</div>
                <div class="sp-desc tabular-nums">
                  Electron {snapshot.systemInfo.electronVersion} · Chromium {snapshot.systemInfo.chromeVersion}
                </div>
              </div>
              <span class="sp-badge neutral">Windows 11</span>
            </div>

            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title">Widevine DRM</div>
                <div class="sp-desc">
                  {snapshot.systemInfo.widevineReady
                    ? 'CDM이 준비되어 보호된 콘텐츠를 재생할 수 있습니다.'
                    : 'CDM 준비 상태를 확인하지 못했습니다.'}
                </div>
              </div>
              <span class="sp-badge" class:neutral={!snapshot.systemInfo.widevineReady}>
                {snapshot.systemInfo.widevineReady ? '준비됨' : '확인 필요'}
              </span>
            </div>
          </section>
        </div>
      {/if}
    </div>
  </main>
</div>

<style>
  .settings-modal {
    width: min(860px, calc(100vw - 48px));
    height: min(600px, calc(100vh - 48px));
    border-radius: var(--radius-modal, 16px);
    background: var(--modal-canvas-bg);
    backdrop-filter: var(--sheet-blur);
    border: 1px solid var(--group-border);
    box-shadow: var(--sheet-shadow);
    display: flex;
    overflow: hidden;
    color: var(--ink-1);
    outline: none;
    will-change: transform, opacity;
  }

  .modal-sidebar {
    width: 200px;
    flex: 0 0 200px;
    background: var(--modal-sidebar-bg);
    border-right: 1px solid var(--row-divider);
    display: flex;
    flex-direction: column;
    min-height: 0;
  }

  .sidebar-header {
    height: 48px;
    padding: 0 12px 0 16px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-shrink: 0;
  }

  .sidebar-title {
    font-size: 14px;
    font-weight: 650;
    letter-spacing: -0.02em;
    color: var(--ink-1);
  }

  .close-btn {
    width: 26px;
    height: 26px;
    padding: 0;
    border: 1px solid var(--control-border);
    border-radius: 999px;
    background: var(--control-bg);
    color: var(--ink-2);
    display: grid;
    place-items: center;
    cursor: pointer;
    outline: none;
    transition:
      background 120ms var(--ease-apple),
      border-color 120ms var(--ease-apple),
      color 120ms var(--ease-apple),
      box-shadow 140ms var(--ease-apple),
      transform 150ms var(--ease-spring);
  }

  .close-btn:hover {
    background: var(--control-hover);
    color: var(--ink-1);
  }

  .close-btn:active {
    background: var(--control-active);
    transform: scale(0.92);
  }

  .close-btn:focus-visible {
    outline: none;
    box-shadow: 0 0 0 2.5px var(--accent-ring);
  }

  .sidebar-nav {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 4px 10px 12px;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .nav-item {
    width: 100%;
    height: 32px;
    padding: 0 8px;
    border: none;
    border-radius: var(--radius-item, 9px);
    background: transparent;
    color: var(--ink-2);
    display: flex;
    align-items: center;
    gap: 9px;
    font-size: 12.5px;
    font-weight: 500;
    letter-spacing: -0.01em;
    text-align: left;
    cursor: pointer;
    outline: none;
    transition:
      background 110ms var(--ease-apple),
      color 110ms var(--ease-apple),
      box-shadow 130ms var(--ease-apple);
  }

  .nav-item:hover {
    background: var(--fill-1);
    color: var(--ink-1);
  }

  .nav-item.active {
    background: var(--fill-active);
    color: var(--ink-1);
    font-weight: 550;
  }

  .nav-item:focus-visible {
    outline: none;
    box-shadow: inset 0 0 0 1.5px var(--accent-ring);
  }

  .nav-badge {
    width: 22px;
    height: 22px;
    flex: 0 0 22px;
    border-radius: 6px;
    color: #ffffff;
    display: grid;
    place-items: center;
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.22);
  }

  .nav-label {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .modal-content {
    flex: 1;
    min-width: 0;
    min-height: 0;
    overflow-y: auto;
    padding: 20px 26px 28px;
  }

  .content-inner {
    max-width: 600px;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .section-header {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 0 2px;
  }

  .section-heading {
    margin: 0;
    font-family: var(--font-display);
    font-size: 20px;
    font-weight: 650;
    letter-spacing: -0.025em;
    color: var(--ink-1);
  }

  .section-subtitle {
    margin: 0;
    font-size: 12.5px;
    color: var(--ink-2);
    line-height: 1.45;
  }

  .sp-row.stack-row {
    flex-direction: column;
    align-items: stretch;
    gap: 10px;
  }

  .row-muted {
    opacity: 0.45;
  }

  .row-muted .seg-fit {
    pointer-events: none;
  }

  .seg-fit {
    flex-shrink: 0;
  }

  .seg-full {
    width: 100%;
    min-width: 0;
  }

  .slider-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
  }

  .value-pill {
    padding: 2px 8px;
    border-radius: 999px;
    background: var(--control-bg);
    border: 1px solid var(--control-border);
    color: var(--ink-1);
    font-size: 11.5px;
    font-weight: 550;
    flex-shrink: 0;
  }

  .accent-row {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
  }

  .accent-circle {
    width: 22px;
    height: 22px;
    padding: 0;
    border: none;
    border-radius: 999px;
    background: var(--swatch);
    cursor: pointer;
    outline: none;
    box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.24);
    transition:
      transform 160ms var(--ease-spring),
      box-shadow 140ms var(--ease-apple);
  }

  .accent-circle:hover {
    transform: scale(1.1);
  }

  .accent-circle:focus-visible {
    outline: none;
    box-shadow:
      0 0 0 2px var(--group-bg),
      0 0 0 4px var(--accent-ring);
  }

  .accent-circle.active {
    box-shadow:
      0 0 0 2px var(--group-bg),
      0 0 0 3.5px var(--swatch);
  }

  .title-inline {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .kbd-badge {
    height: 24px;
    padding: 0 9px;
    border-radius: 7px;
    background: var(--control-bg);
    border: 1px solid var(--control-border);
    color: var(--ink-1);
    font-family: var(--font-mono);
    font-size: 11.5px;
    font-weight: 550;
    display: inline-flex;
    align-items: center;
  }

  .mono-text {
    font-family: var(--font-mono);
    font-size: 12.5px;
    color: var(--ink-1);
    overflow-wrap: anywhere;
  }

  .ext-meta {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .ext-icon {
    border-radius: 6px;
    flex-shrink: 0;
    object-fit: contain;
  }

  .restart-banner {
    background: var(--accent-soft);
  }

  .restart-copy {
    color: var(--ink-1);
    font-size: 12.5px;
    font-weight: 500;
  }

  code {
    padding: 1px 5px;
    border-radius: 5px;
    background: var(--control-bg);
    border: 1px solid var(--control-border);
    font-family: var(--font-mono);
    font-size: 11px;
    color: var(--ink-1);
  }

  @media (max-width: 680px) {
    .settings-modal {
      width: calc(100vw - 24px);
      height: calc(100vh - 24px);
    }

    .modal-sidebar {
      width: 168px;
      flex-basis: 168px;
    }

    .modal-content {
      padding: 16px 18px 24px;
    }
  }
</style>
