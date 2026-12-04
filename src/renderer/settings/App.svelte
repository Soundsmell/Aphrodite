<script lang="ts">
  import { onMount } from 'svelte';
  import type {
    AddressBarFormat,
    AnimationPreset,
    BrowserSnapshot,
    GeminiIntegrationMode,
    SearchMode
  } from '@shared/types/settings';
  import { extractDisplayDomain } from '@shared/utils/url';
  import { MOTION_PRESETS } from '@shared/utils/motion';
  import GlassColorPicker from '../components/GlassColorPicker.svelte';
  import SegmentedControl from '../components/SegmentedControl.svelte';
  import LibrarySettings from './LibrarySettings.svelte';
  import PrivacySettings from './PrivacySettings.svelte';
  import PasswordSettings from './PasswordSettings.svelte';
  import ShortcutSettings from './ShortcutSettings.svelte';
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

  let snapshot = $state<BrowserSnapshot | null>(null);
  let activeSection = $state<SectionId>('general');
  let updatingFilters = $state(false);
  let filterStatusMessage = $state('');
  let backupMessage = $state('');
  let geminiApiKeyInput = $state('');
  let geminiKeyMessage = $state('');

  async function saveGeminiApiKey(): Promise<void> {
    const apiKey = geminiApiKeyInput.trim();
    if (!apiKey) return;
    const saved = await window.aphrodite.setGeminiApiKey(apiKey);
    geminiKeyMessage = saved
      ? 'API 키를 암호화하여 저장했습니다.'
      : 'API 키를 저장하지 못했습니다. Windows 암호화 기능을 확인해 주세요.';
    if (saved) geminiApiKeyInput = '';
  }

  async function clearGeminiApiKey(): Promise<void> {
    await window.aphrodite.clearGeminiApiKey();
    geminiApiKeyInput = '';
    geminiKeyMessage = '저장된 API 키를 삭제했습니다.';
  }

  const theme = $derived(snapshot?.settings.theme);
  const motionPreset = $derived(
    MOTION_PRESETS[snapshot?.settings.animationPreset ?? 'gentle']
  );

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

  onMount(() => {
    void window.aphrodite.getSnapshot().then((initial) => {
      snapshot = initial;
    });
    const unlisten = window.aphrodite.onSnapshot((next) => {
      snapshot = next;
    });
    return () => {
      unlisten();
    };
  });

  const SECTIONS: { id: SectionId; label: string }[] = [
    { id: 'general', label: '일반' },
    { id: 'search', label: '검색' },
    { id: 'shortcuts', label: '단축키' },
    { id: 'appearance', label: '모양' },
    { id: 'library', label: '북마크 · 기록' },
    { id: 'privacy', label: '개인정보 · 사이트' },
    { id: 'passwords', label: '비밀번호' },
    { id: 'adblock', label: '광고 차단' },
    { id: 'extensions', label: '확장 프로그램 · 장치' },
    { id: 'system', label: '성능 · 시스템' }
  ];

  const SEARCH_MODE_OPTIONS: { id: SearchMode; label: string }[] = [
    { id: 'search', label: '일반 검색' },
    { id: 'google-ai', label: 'Google AI' },
    { id: 'gemini', label: 'Gemini' }
  ];
  const GEMINI_INTEGRATION_OPTIONS: { id: GeminiIntegrationMode; label: string }[] = [
    { id: 'web', label: '웹 세션' },
    { id: 'api', label: 'Gemini API' }
  ];
  const ANIMATION_PRESET_OPTIONS: { id: AnimationPreset; label: string }[] = [
    { id: 'gentle', label: '부드럽게' },
    { id: 'balanced', label: '균형' },
    { id: 'snappy', label: '빠르게' }
  ];

  const ADDRESS_BAR_FORMATS: { id: AddressBarFormat; label: string }[] = [
    { id: 'domain', label: '도메인' },
    { id: 'host', label: '전체 호스트' },
    { id: 'origin', label: '프로토콜·호스트' },
    { id: 'path', label: '경로까지' },
    { id: 'full', label: '전체 주소' }
  ];

  const patchBackground = (partial: Record<string, unknown>) =>
    patchThemeBackground(theme, partial);
  const patchMesh = (partial: Parameters<typeof patchThemeMesh>[1]) =>
    patchThemeMesh(theme, partial);

  async function runFilterUpdate(): Promise<void> {
    if (updatingFilters) return;
    updatingFilters = true;
    filterStatusMessage = '업데이트하는 중...';
    const ok = await window.aphrodite.updateAdblockFilters();
    updatingFilters = false;
    filterStatusMessage = ok
      ? '최신 필터 목록으로 업데이트했습니다.'
      : '네트워크 오류로 업데이트하지 못했습니다.';
  }
</script>

<div
  class="settings-root"
  data-theme={themeKey}
  data-solid={theme?.material === 'solid' ? 'true' : 'false'}
  data-pure={theme?.material === 'pure' ? 'true' : 'false'}
  data-animations={snapshot?.settings.interfaceAnimationsEnabled === false ? 'off' : 'on'}
  style={rootStyle}
>
  <aside class="settings-nav">
    <div class="nav-title">설정</div>
    <div class="nav-list">
      {#each SECTIONS as sec (sec.id)}
        <button
          class="nav-item"
          class:active={activeSection === sec.id}
          onclick={() => (activeSection = sec.id)}
        >
          {sec.label}
        </button>
      {/each}
    </div>
  </aside>

  <main class="settings-main thin-scroll">
    {#if snapshot && theme}
      <div class="content-column">
        {#if activeSection === 'general'}
          <h1 class="page-heading">일반</h1>

          <section class="card">
            <div class="row">
              <div class="row-copy">
                <div class="row-title">새 탭 바로가기</div>
                <div class="row-desc">빈 화면에 자주 가는 사이트 타일을 표시합니다.</div>
              </div>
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

            <div class="divider"></div>

            <div class="row">
              <div class="row-copy">
                <div class="row-title">새 탭 시계</div>
              </div>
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

            <div class="divider"></div>

            <div class="row">
              <div class="row-copy">
                <div class="row-title">새 탭 검색창</div>
              </div>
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

            <div class="divider"></div>

            <div class="row">
              <div class="row-copy">
                <div class="row-title">상단 고정 탭</div>
                <div class="row-desc">사이드바 상단에 고정 사이트 영역을 표시합니다.</div>
              </div>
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

            <div class="divider"></div>

            <div class="row">
              <div class="row-copy">
                <div class="row-title">시작할 때 이전 탭 복원</div>
                <div class="row-desc">
                  일반 창의 탭을 최대 30개까지 저장하며, 비활성 탭은 절전 상태로 복원합니다. 끄면 저장된 세션을 삭제합니다.
                </div>
              </div>
              <button
                class="switch"
                class:on={snapshot.settings.restoreSessionOnStartup}
                role="switch"
                aria-checked={snapshot.settings.restoreSessionOnStartup}
                aria-label="이전 세션 복원 전환"
                onclick={() =>
                  window.aphrodite.updateSettings({
                    restoreSessionOnStartup: !snapshot?.settings.restoreSessionOnStartup
                  })}
              >
                <span class="thumb"></span>
              </button>
            </div>

            <div class="divider"></div>

            <div class="row">
              <div class="row-copy">
                <div class="row-title">탭 닫기 버튼 항상 표시</div>
                <div class="row-desc">마우스를 올리지 않아도 각 탭의 닫기 버튼을 표시합니다.</div>
              </div>
              <button
                class="switch"
                class:on={snapshot.settings.alwaysShowTabCloseButtons}
                role="switch"
                aria-checked={snapshot.settings.alwaysShowTabCloseButtons}
                aria-label="탭 닫기 버튼 항상 표시 전환"
                onclick={() =>
                  window.aphrodite.updateSettings({
                    alwaysShowTabCloseButtons: !snapshot?.settings.alwaysShowTabCloseButtons
                  })}
              >
                <span class="thumb"></span>
              </button>
            </div>
          </section>

        {:else if activeSection === 'shortcuts'}
          <h1 class="page-heading">단축키</h1>
          <ShortcutSettings {snapshot} />
        {:else if activeSection === 'search'}
          <h1 class="page-heading">검색</h1>

          <section class="card">
            <div class="block">
              <div class="row-copy">
                <div class="row-title">기본 검색 엔진</div>
                <div class="row-desc">주소표시줄과 새 탭의 일반 검색에 사용합니다.</div>
              </div>
              <div class="search-engine-options">
                <SegmentedControl
                  options={SEARCH_ENGINES}
                  value={snapshot.settings.searchEngine}
                  onchange={(id) => window.aphrodite.updateSettings({ searchEngine: id })}
                />
              </div>
            </div>

            {#if snapshot.settings.searchEngine === 'custom'}
              <div class="divider"></div>
              <label class="block">
                <span class="row-title">커스텀 검색 주소</span>
                <input
                  class="sp-input custom-search-input"
                  type="url"
                  value={snapshot.settings.customSearchEngineUrl}
                  placeholder="https://www.bing.com/search?q=%s"
                  aria-label="커스텀 검색엔진 URL"
                  spellcheck="false"
                  onchange={(e) =>
                    window.aphrodite.updateSettings({
                      customSearchEngineUrl: e.currentTarget.value
                    })}
                  onkeydown={(e) => {
                    if (e.key === 'Enter') e.currentTarget.blur();
                  }}
                />
                <span class="row-desc">
                  검색어가 들어갈 자리에 %s를 입력하세요. 주소가 비어 있거나 올바르지 않으면 Google을 사용합니다.
                </span>
              </label>
            {/if}
          </section>

          <section class="card">
            <div class="row">
              <div class="row-copy">
                <div class="row-title">기본 검색 모드</div>
                <div class="row-desc">새 탭과 주소표시줄 검색창을 열 때 처음 선택할 모드입니다.</div>
              </div>
              <SegmentedControl
                options={SEARCH_MODE_OPTIONS}
                value={snapshot.settings.defaultSearchMode}
                onchange={(id) => window.aphrodite.updateSettings({ defaultSearchMode: id })}
              />
            </div>
            <div class="divider"></div>
            <div class="row">
              <div class="row-copy">
                <div class="row-title">검색 도움말 및 단축키 툴팁</div>
                <div class="row-desc">검색창 아래 단축키 안내와 마우스를 올렸을 때 나타나는 설명을 표시합니다.</div>
              </div>
              <button
                class="switch"
                class:on={snapshot.settings.searchTooltipsEnabled}
                role="switch"
                aria-checked={snapshot.settings.searchTooltipsEnabled}
                aria-label="검색 툴팁 전환"
                onclick={() =>
                  window.aphrodite.updateSettings({
                    searchTooltipsEnabled: !snapshot.settings.searchTooltipsEnabled
                  })}
              >
                <span class="thumb"></span>
              </button>
            </div>
          </section>

          <section class="card">
            <div class="row">
              <div class="row-copy">
                <div class="row-title">Gemini 연동 방식</div>
                <div class="row-desc">웹 세션은 API 키 없이 Gemini 로그인을 이용하고, API는 공식 Gemini API를 호출합니다.</div>
              </div>
              <SegmentedControl
                options={GEMINI_INTEGRATION_OPTIONS}
                value={snapshot.settings.geminiIntegrationMode}
                onchange={(id) => window.aphrodite.updateSettings({ geminiIntegrationMode: id })}
              />
            </div>
            <div class="divider"></div>
            <div class="row">
              <div class="row-copy">
                <div class="row-title">Gemini 직접 질문</div>
                <div class="row-desc">
                  {snapshot.settings.geminiIntegrationMode === 'web'
                    ? 'API 키 없이 이 브라우저의 Gemini 로그인 세션으로 질문하고 답변을 가져옵니다. 비공식 웹 연동이므로 Gemini 화면 구조가 바뀌면 다시 확인이 필요합니다.'
                    : '공식 Gemini API로 답변을 받아옵니다. API 키는 Windows 계정으로 암호화하여 이 기기에만 저장합니다.'}
                </div>
              </div>
              {#if snapshot.settings.geminiIntegrationMode === 'api'}
                <button
                  class="chip-btn"
                  onclick={() => window.aphrodite.createTab('https://aistudio.google.com/app/apikey')}
                >
                  키 발급
                </button>
              {:else}
                <button
                  class="chip-btn"
                  onclick={() => window.aphrodite.createTab('https://gemini.google.com/app')}
                >
                  로그인 확인
                </button>
              {/if}
            </div>
            {#if snapshot.settings.geminiIntegrationMode === 'api'}
              <div class="gemini-key-form">
                <input
                  class="sp-input"
                  type="password"
                  bind:value={geminiApiKeyInput}
                  placeholder={snapshot.geminiApiKeyConfigured ? '새 API 키로 변경' : 'Gemini API 키 입력'}
                  aria-label="Gemini API 키"
                  autocomplete="off"
                  spellcheck="false"
                  onkeydown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void saveGeminiApiKey();
                    }
                  }}
                />
                <button class="chip-btn active" disabled={!geminiApiKeyInput.trim()} onclick={saveGeminiApiKey}>
                  저장
                </button>
                {#if snapshot.geminiApiKeyConfigured}
                  <button class="chip-btn" onclick={clearGeminiApiKey}>키 삭제</button>
                {/if}
              </div>
              <div class="row-desc">
                {geminiKeyMessage || (snapshot.geminiApiKeyConfigured
                  ? `API 키가 저장되어 있습니다. ${snapshot.settings.shortcutBindings.gemini}로 질문하세요.`
                  : 'Google AI Studio에서 발급한 API 키가 필요합니다.')}
              </div>
            {:else}
              <div class="row-desc">
                Gemini 웹에 로그인한 후 {snapshot.settings.shortcutBindings.gemini}로 질문하세요. 답변은 검색창에도 표시되고 대화는 Gemini 탭에 남습니다.
              </div>
            {/if}
          </section>
        {:else if activeSection === 'appearance'}
          <h1 class="page-heading">모양</h1>

          <section class="card">
            <div class="row">
              <div class="row-copy">
                <div class="row-title">인터페이스 애니메이션</div>
                <div class="row-desc">탭, 사이드바, 검색창과 화면 전환에 물리 기반 스프링 모션을 적용합니다.</div>
              </div>
              <button
                class="switch"
                class:on={snapshot.settings.interfaceAnimationsEnabled}
                role="switch"
                aria-checked={snapshot.settings.interfaceAnimationsEnabled}
                aria-label="인터페이스 애니메이션 전환"
                onclick={() =>
                  window.aphrodite.updateSettings({
                    interfaceAnimationsEnabled: !snapshot.settings.interfaceAnimationsEnabled
                  })}
              >
                <span class="thumb"></span>
              </button>
            </div>
            {#if snapshot.settings.interfaceAnimationsEnabled}
              <div class="divider"></div>
              <div class="row">
                <div class="row-copy">
                  <div class="row-title">스프링 반응</div>
                  <div class="row-desc">부드럽게는 여유 있게, 빠르게는 짧고 탄력 있게 움직입니다.</div>
                </div>
                <SegmentedControl
                  options={ANIMATION_PRESET_OPTIONS}
                  value={snapshot.settings.animationPreset}
                  onchange={(id) => window.aphrodite.updateSettings({ animationPreset: id })}
                />
              </div>
            {/if}
          </section>

          <section class="card">
            <div class="row">
              <div class="row-copy">
                <div class="row-title">화면 모드</div>
              </div>
              <div class="seg-inline">
                <SegmentedControl
                  options={COLOR_SCHEMES}
                  value={theme.colorScheme}
                  onchange={(id) => window.aphrodite.updateTheme({ colorScheme: id })}
                />
              </div>
            </div>

            {#if !snapshot.effectiveDark}
              <div class="divider"></div>
              <div class="row">
                <div class="row-copy">
                  <div class="row-title">밝은 톤</div>
                </div>
                <div class="seg-inline">
                  <SegmentedControl
                    options={LIGHT_VARIANTS}
                    value={theme.lightVariant}
                    onchange={(id) => window.aphrodite.updateTheme({ lightVariant: id })}
                  />
                </div>
              </div>
            {/if}

            <div class="divider"></div>

            <div class="block">
              <div class="row-title">창 재질</div>
              <div class="chip-wrap">
                {#each MATERIALS as mat (mat.id)}
                  <button
                    class="chip-btn"
                    class:active={theme.material === mat.id}
                    onclick={() => window.aphrodite.updateTheme({ material: mat.id })}
                  >
                    {mat.label}
                  </button>
                {/each}
              </div>
            </div>

            <div class="divider"></div>

            <label class="slider-block">
              <div class="slider-head">
                <span class="row-title">유리 농도</span>
                <span class="value-tag">{Math.round(theme.glassOpacity * 100)}%</span>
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

            <div class="divider"></div>

            <label class="slider-block">
              <div class="slider-head">
                <span class="row-title">광택 테두리</span>
                <span class="value-tag">{Math.round(theme.specularRim * 100)}%</span>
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

            <div class="divider"></div>

            <div class="row">
              <div class="row-copy">
                <div class="row-title">카멜레온 라이팅</div>
                <div class="row-desc">보고 있는 사이트 색상에 맞춰 프레임 틴트를 조정합니다.</div>
              </div>
              <button
                class="switch"
                class:on={theme.chameleonEnabled}
                role="switch"
                aria-checked={theme.chameleonEnabled}
                aria-label="카멜레온 라이팅 전환"
                onclick={() =>
                  window.aphrodite.updateTheme({ chameleonEnabled: !theme.chameleonEnabled })}
              >
                <span class="thumb"></span>
              </button>
            </div>

            <div class="divider"></div>

            <div class="block">
              <div class="row-title">프레임 틴트 고정</div>
              <div class="tint-row">
                <button
                  class="chip-btn"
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
                  label="직접 선택"
                  value={theme.customTint ?? '#3b82f6'}
                  active={Boolean(theme.customTint && !TINT_SWATCHES.includes(theme.customTint))}
                  onchange={(hex) => window.aphrodite.updateTheme({ customTint: hex })}
                />
              </div>
            </div>
          </section>

          <section class="card">
            <div class="block">
              <div class="row-title">배경 효과</div>
              <div class="chip-wrap">
                {#each BACKGROUND_TYPES as bgType (bgType.id)}
                  <button
                    class="chip-btn"
                    class:active={theme.background.type === bgType.id}
                    onclick={() => patchBackground({ type: bgType.id })}
                  >
                    {bgType.label}
                  </button>
                {/each}
              </div>
            </div>

            {#if theme.background.type !== 'none'}
              <div class="divider"></div>
              <label class="slider-block">
                <div class="slider-head">
                  <span class="row-title">배경 불투명도</span>
                  <span class="value-tag">{Math.round(theme.background.opacity * 100)}%</span>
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
              <div class="divider"></div>
              <div class="chip-wrap">
                {#each MESH_PRESETS as preset (preset.label)}
                  <button class="chip-btn" onclick={() => patchBackground({ mesh: preset.mesh })}>
                    {preset.label}
                  </button>
                {/each}
              </div>
              <div class="mesh-colors">
                <GlassColorPicker
                  label="색상 1"
                  value={theme.background.mesh.color1}
                  onchange={(hex) => patchMesh({ color1: hex })}
                />
                <GlassColorPicker
                  label="색상 2"
                  value={theme.background.mesh.color2}
                  onchange={(hex) => patchMesh({ color2: hex })}
                />
                <GlassColorPicker
                  label="색상 3"
                  value={theme.background.mesh.color3}
                  onchange={(hex) => patchMesh({ color3: hex })}
                />
              </div>
              <label class="slider-block">
                <div class="slider-head">
                  <span class="row-title">그라데이션 각도</span>
                  <span class="value-tag">{theme.background.mesh.angle}°</span>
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
              <div class="divider"></div>
              <div class="row">
                <div class="row-copy">
                  <div class="row-title">
                    {theme.background.mediaFileName || '선택된 파일 없음'}
                  </div>
                </div>
                <div class="btn-group">
                  <button
                    class="chip-btn active"
                    onclick={() =>
                      window.aphrodite.pickBackgroundMedia(
                        theme.background.type === 'video' ? 'video' : 'image'
                      )}
                  >
                    파일 선택
                  </button>
                  {#if theme.background.mediaFileName}
                    <button
                      class="chip-btn"
                      onclick={() => window.aphrodite.clearBackgroundMedia()}
                    >
                      비우기
                    </button>
                  {/if}
                </div>
              </div>
              <label class="slider-block">
                <div class="slider-head">
                  <span class="row-title">배경 흐림</span>
                  <span class="value-tag">{theme.background.blurPx}px</span>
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
              <div class="divider"></div>
              <label class="slider-block">
                <div class="slider-head">
                  <span class="row-title">오로라 속도</span>
                  <span class="value-tag">{theme.background.auroraSpeed.toFixed(1)}x</span>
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
          </section>

          <section class="card">
            <div class="row">
              <div class="row-copy">
                <div class="row-title">사이드바 모드</div>
              </div>
              <div class="seg-inline">
                <SegmentedControl
                  options={SIDEBAR_MODES}
                  value={snapshot.settings.sidebarMode}
                  onchange={(id) => window.aphrodite.setSidebarMode(id)}
                />
              </div>
            </div>

            <div class="divider"></div>

            <label class="slider-block">
              <div class="slider-head">
                <span class="row-title">사이드바 폭</span>
                <span class="value-tag">{theme.sidebarWidth}px</span>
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

            <div class="divider"></div>

            <label class="slider-block">
              <div class="slider-head">
                <span class="row-title">화면 여백</span>
                <span class="value-tag">{theme.padding}px</span>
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

            <div class="divider"></div>

            <label class="slider-block">
              <div class="slider-head">
                <span class="row-title">모서리 곡률</span>
                <span class="value-tag">{theme.borderRadius}px</span>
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
          </section>
          <section class="card">
            <label class="slider-block">
              <div class="slider-head">
                <span class="row-title">주소표시줄 너비</span>
                <span class="value-tag">{snapshot.settings.addressBarWidth}px</span>
              </div>
              <input type="range" min="240" max="720" step="10" value={snapshot.settings.addressBarWidth}
                oninput={(e) => window.aphrodite.updateSettings({ addressBarWidth: Number((e.currentTarget as HTMLInputElement).value) })} />
            </label>
            <div class="divider"></div>
            <div class="block">
              <div class="row-copy">
                <div class="row-title">주소 표시 형식</div>
                <div class="row-desc">주소를 클릭하면 형식과 관계없이 항상 전체 URL을 편집할 수 있습니다.</div>
              </div>
              <SegmentedControl options={ADDRESS_BAR_FORMATS} value={snapshot.settings.addressBarFormat}
                onchange={(id) => window.aphrodite.updateSettings({ addressBarFormat: id })} />
            </div>
          </section>
        {:else if activeSection === 'library'}
          <h1 class="page-heading">북마크 · 기록</h1>
          <LibrarySettings {snapshot} />
        {:else if activeSection === 'privacy'}
          <h1 class="page-heading">개인정보 · 사이트 설정</h1>
          <PrivacySettings {snapshot} />
        {:else if activeSection === 'passwords'}
          <h1 class="page-heading">비밀번호</h1>
          <PasswordSettings {snapshot} />
        {:else if activeSection === 'adblock'}
          <h1 class="page-heading">광고 차단</h1>

          <section class="card">
            <div class="row">
              <div class="row-copy">
                <div class="row-title">광고 · 추적기 차단</div>
                <div class="row-desc">현재 세션 차단 {snapshot.adblockBlockedCount}건</div>
              </div>
              <button
                class="switch"
                class:on={snapshot.settings.adblockEnabled}
                role="switch"
                aria-checked={snapshot.settings.adblockEnabled}
                aria-label="내장 광고 차단기 전환"
                onclick={() =>
                  window.aphrodite.updateSettings({
                    adblockEnabled: !snapshot?.settings.adblockEnabled
                  })}
              >
                <span class="thumb"></span>
              </button>
            </div>

            <div class="divider"></div>

            <div class="row">
              <div class="row-copy">
                <div class="row-title">유튜브 광고 보호</div>
              </div>
              <button
                class="switch"
                class:on={snapshot.settings.youtubeScriptletEnabled}
                role="switch"
                aria-checked={snapshot.settings.youtubeScriptletEnabled}
                aria-label="유튜브 광고 보호 전환"
                onclick={() =>
                  window.aphrodite.updateSettings({
                    youtubeScriptletEnabled: !snapshot?.settings.youtubeScriptletEnabled
                  })}
              >
                <span class="thumb"></span>
              </button>
            </div>

            <div class="divider"></div>

            <div class="row">
              <div class="row-copy">
                <div class="row-title">필터 목록</div>
                <div class="row-desc">
                  {filterStatusMessage || (snapshot.adblockEngineReady ? '최신 상태 적용됨' : '준비 중')}
                </div>
              </div>
              <button class="chip-btn active" disabled={updatingFilters} onclick={runFilterUpdate}>
                {updatingFilters ? '업데이트 중...' : '업데이트'}
              </button>
            </div>
          </section>

          <section class="card">
            <div class="block">
              <div class="row-title">차단 예외 사이트</div>
              {#if snapshot.settings.adblockWhitelist.length === 0}
                <div class="row-desc">예외로 등록된 사이트가 없습니다.</div>
              {:else}
                <div class="list-stack">
                  {#each snapshot.settings.adblockWhitelist as host (host)}
                    <div class="list-row">
                      <span>{host}</span>
                      <button
                        class="chip-btn"
                        onclick={() => window.aphrodite.removeAdblockWhitelist(host)}
                      >
                        제거
                      </button>
                    </div>
                  {/each}
                </div>
              {/if}
            </div>
          </section>
        {:else if activeSection === 'extensions'}
          <h1 class="page-heading">확장 프로그램 · 장치</h1>

          <section class="card">
            <div class="row">
              <div class="row-copy">
                <div class="row-title">Chrome 웹 스토어</div>
              </div>
              <div class="btn-group">
                <button
                  class="chip-btn active"
                  onclick={() =>
                    window.aphrodite.createTab('https://chromewebstore.google.com')}
                >
                  Chrome 웹 스토어
                </button>
              </div>
            </div>
          </section>

          <section class="card">
            <div class="block">
              <div class="row-title">설치된 확장 프로그램 ({snapshot.extensions.length})</div>
              {#if snapshot.extensions.length === 0}
                <div class="row-desc">설치된 확장 프로그램이 없습니다.</div>
              {:else}
                <div class="list-stack">
                  {#each snapshot.extensions as ext (ext.id)}
                    <div class="list-row">
                      <div class="ext-info">
                        {#if ext.iconDataUrl}
                          <img src={ext.iconDataUrl} alt="" width="20" height="20" class="ext-icon" />
                        {/if}
                        <div>
                          <div class="row-title">{ext.name}</div>
                          <div class="row-desc">v{ext.version}</div>
                        </div>
                      </div>
                      <div class="btn-group">
                        {#if ext.optionsUrl}
                          <button
                            class="chip-btn"
                            onclick={() => ext.optionsUrl && window.aphrodite.createTab(ext.optionsUrl)}
                          >
                            옵션
                          </button>
                        {/if}
                        <button
                          class="chip-btn"
                          onclick={() => window.aphrodite.uninstallExtension(ext.id)}
                        >
                          삭제
                        </button>
                      </div>
                    </div>
                  {/each}
                </div>
              {/if}
            </div>
          </section>

          <section class="card">
            <div class="block">
              <div class="row-title">연결된 하드웨어 장치 ({snapshot.devicePermissions.length})</div>
              {#if snapshot.devicePermissions.length === 0}
                <div class="row-desc">연결이 허용된 키보드·USB·시리얼 장치가 없습니다.</div>
              {:else}
                <div class="list-stack">
                  {#each snapshot.devicePermissions as perm (perm.id)}
                    <div class="list-row">
                      <div>
                        <div class="row-title">
                          {perm.deviceName} ({perm.deviceType.toUpperCase()})
                        </div>
                        <div class="row-desc">{extractDisplayDomain(perm.origin).domain}</div>
                      </div>
                      <button
                        class="chip-btn"
                        onclick={() => window.aphrodite.revokeDevicePermission(perm.id)}
                      >
                        권한 삭제
                      </button>
                    </div>
                  {/each}
                </div>
              {/if}
            </div>
          </section>
        {:else}
          <h1 class="page-heading">성능 · 시스템</h1>

          <section class="card">
            <div class="row">
              <div class="row-copy">
                <div class="row-title">비활성 탭 자동 절전</div>
                <div class="row-desc">오래 보지 않은 백그라운드 탭의 메모리를 회수합니다.</div>
              </div>
              <button
                class="switch"
                class:on={snapshot.settings.tabSleepEnabled}
                role="switch"
                aria-checked={snapshot.settings.tabSleepEnabled}
                aria-label="비활성 탭 자동 절전 전환"
                onclick={() =>
                  window.aphrodite.updateSettings({
                    tabSleepEnabled: !snapshot?.settings.tabSleepEnabled
                  })}
              >
                <span class="thumb"></span>
              </button>
            </div>

            <div class="divider"></div>
            <div class="row">
              <div class="row-copy">
                <div class="row-title">사이트별 확대/축소 기억</div>
                <div class="row-desc">같은 사이트를 다시 열면 마지막 배율로 복원합니다.</div>
              </div>
              <button
                class="switch"
                class:on={snapshot.settings.rememberSiteZoom}
                role="switch"
                aria-checked={snapshot.settings.rememberSiteZoom}
                aria-label="사이트별 확대/축소 기억 전환"
                onclick={() =>
                  window.aphrodite.updateSettings({
                    rememberSiteZoom: !snapshot?.settings.rememberSiteZoom
                  })}
              >
                <span class="thumb"></span>
              </button>
            </div>

            {#if snapshot.settings.tabSleepEnabled}
              <div class="divider"></div>
              <label class="slider-block">
                <div class="slider-head">
                  <span class="row-title">절전 대기 시간</span>
                  <span class="value-tag">{snapshot.settings.tabSleepMinutes}분</span>
                </div>
                <input
                  type="range"
                  min="1"
                  max="120"
                  step="1"
                  value={snapshot.settings.tabSleepMinutes}
                  oninput={(e) =>
                    window.aphrodite.updateSettings({
                      tabSleepMinutes: Number((e.currentTarget as HTMLInputElement).value)
                    })}
                />
              </label>
            {/if}

            <div class="divider"></div>

            <div class="row">
              <div class="row-copy">
                <div class="row-title">하드웨어 가속 사용</div>
              </div>
              <button
                class="switch"
                class:on={snapshot.settings.hardwareAcceleration}
                role="switch"
                aria-checked={snapshot.settings.hardwareAcceleration}
                aria-label="하드웨어 가속 전환"
                onclick={() =>
                  window.aphrodite.updateSettings({
                    hardwareAcceleration: !snapshot?.settings.hardwareAcceleration
                  })}
              >
                <span class="thumb"></span>
              </button>
            </div>

            {#if snapshot.systemInfo.hardwareAccelerationPendingRestart}
              <div class="restart-banner">
                <span>변경 사항을 적용하려면 브라우저를 다시 시작하세요.</span>
                <button class="chip-btn active" onclick={() => window.aphrodite.relaunchApp()}>
                  다시 시작
                </button>
              </div>
            {/if}
          </section>

          <section class="card">
            <div class="row">
              <div class="row-copy">
                <div class="row-title">설정 백업 및 복원</div>
                <div class="row-desc">
                  {backupMessage || '테마, 고정 탭, 북마크 설정을 파일로 저장하거나 불러옵니다.'}
                </div>
              </div>
              <div class="btn-group">
                <button
                  class="chip-btn active"
                  onclick={async () => {
                    const ok = await window.aphrodite.exportSettingsBackup();
                    if (ok) backupMessage = '백업 파일을 저장했습니다.';
                  }}
                >
                  백업
                </button>
                <button
                  class="chip-btn"
                  onclick={async () => {
                    const ok = await window.aphrodite.importSettingsBackup();
                    backupMessage = ok
                      ? '백업에서 설정을 복원했습니다.'
                      : '복원이 취소되었거나 파일이 올바르지 않습니다.';
                  }}
                >
                  복원
                </button>
              </div>
            </div>
          </section>

          <section class="card">
            <div class="row">
              <div class="row-copy">
                <div class="row-title">Widevine DRM</div>
                <div class="row-desc">
                  {snapshot.systemInfo.widevineReady
                    ? 'CDM이 준비되었습니다. 라프텔 등 보호된 콘텐츠를 재생할 수 있습니다.'
                    : 'CDM 준비 상태를 확인하지 못했습니다. 런타임과 네트워크 연결을 확인해 주세요.'}
                </div>
                <div class="row-desc">
                  상용 DRM 서비스는 프로덕션 VMP 서명이 적용된 배포 빌드가 필요합니다.
                </div>
              </div>
              <span class="value-tag">
                {snapshot.systemInfo.widevineReady ? '준비됨' : '확인 필요'}
              </span>
            </div>
          </section>

          <section class="card">
            <div class="row">
              <div class="row-copy">
                <div class="row-title">Aphrodite v{snapshot.systemInfo.appVersion}</div>
                <div class="row-desc">
                  Chromium {snapshot.systemInfo.chromeVersion.split('.')[0] || snapshot.systemInfo.chromeVersion}
                </div>
              </div>
            </div>
          </section>
        {/if}
      </div>
    {/if}
  </main>
</div>

<style>
  .settings-root[data-animations='off'] *,
  .settings-root[data-animations='off'] *::before,
  .settings-root[data-animations='off'] *::after {
    animation-duration: 0.01ms !important;
    transition-duration: 0.01ms !important;
  }

  .settings-root {
    width: 100%;
    height: 100%;
    display: flex;
    background: var(--stage-empty-bg);
    color: var(--ink-1);
    user-select: text;
  }

  .settings-nav {
    width: 204px;
    flex-shrink: 0;
    padding: 26px 14px;
    border-right: 1px solid var(--pane-divider);
    display: flex;
    flex-direction: column;
    gap: 14px;
    user-select: none;
  }

  .nav-title {
    padding: 0 12px;
    font-size: 18px;
    font-weight: 600;
    letter-spacing: -0.02em;
  }

  .nav-list {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .nav-item {
    height: 36px;
    padding: 0 12px;
    border: none;
    border-radius: 10px;
    background: transparent;
    color: var(--ink-2);
    font-size: 13px;
    font-weight: 500;
    text-align: left;
    cursor: pointer;
    transition: background 120ms ease, color 120ms ease;
  }

  .nav-item:hover {
    background: var(--row-hover);
    color: var(--ink-1);
  }

  .nav-item.active {
    background: var(--capsule-bg);
    color: var(--ink-1);
    box-shadow: var(--capsule-shadow);
  }

  .settings-main {
    flex: 1;
    overflow-y: auto;
    padding: 32px 36px 56px;
  }

  .content-column {
    max-width: 780px;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .page-heading {
    margin: 0 0 4px;
    font-size: 20px;
    font-weight: 600;
    letter-spacing: -0.02em;
  }

  .card {
    padding: 15px 18px;
    border-radius: 14px;
    background: var(--capsule-bg);
    border: 1px solid var(--stage-border);
    box-shadow: var(--capsule-shadow);
    display: flex;
    flex-direction: column;
    gap: 13px;
  }

  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
  }

  .row-copy {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .row-title {
    font-size: 13.5px;
    font-weight: 500;
    color: var(--ink-1);
  }

  .row-desc {
    font-size: 12px;
    line-height: 1.45;
    color: var(--ink-2);
  }

  .seg-inline {
    width: 248px;
    flex-shrink: 0;
  }

  .search-engine-options {
    width: 100%;
  }

  .search-engine-options :global(.seg-track) {
    width: 100%;
  }

  .custom-search-input {
    width: 100%;
    height: 36px;
  }

  .gemini-key-form {
    display: flex;
    align-items: center;
    gap: 7px;
  }

  .gemini-key-form .sp-input {
    flex: 1;
    min-width: 0;
  }

  .gemini-key-form .chip-btn {
    flex-shrink: 0;
  }

  .gemini-key-form .chip-btn:disabled {
    opacity: 0.4;
    cursor: default;
  }

  .block {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .divider {
    height: 1px;
    background: var(--divider-bg);
  }

  .slider-block {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .slider-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }

  .value-tag {
    font-size: 12px;
    color: var(--ink-2);
  }

  .chip-wrap {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .chip-btn {
    height: 30px;
    padding: 0 12px;
    border-radius: 8px;
    border: none;
    background: var(--chip-bg);
    color: var(--ink-2);
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
    transition: background 120ms ease, color 120ms ease, transform 200ms var(--ease-spring);
  }

  .chip-btn:hover {
    color: var(--ink-1);
  }

  .chip-btn.active {
    background: var(--chip-active);
    color: var(--ink-1);
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.08);
  }

  .chip-btn:active {
    transform: scale(0.95);
  }

  .tint-row {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .tint-swatch {
    width: 24px;
    height: 24px;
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
  }

  .mesh-colors {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .switch {
    width: 38px;
    height: 22px;
    border-radius: 999px;
    border: none;
    background: var(--chip-bg);
    padding: 3px;
    cursor: pointer;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    transition: background 160ms ease;
  }

  .switch.on {
    background: var(--accent);
  }

  .switch .thumb {
    width: 16px;
    height: 16px;
    border-radius: 999px;
    background: var(--accent-fg);
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.22);
    transition: transform 240ms var(--ease-spring);
  }

  .switch.on .thumb {
    transform: translateX(16px);
  }

  .list-stack {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .list-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 9px 12px;
    border-radius: 10px;
    background: var(--chip-bg);
    font-size: 12.5px;
  }

  .ext-info {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .ext-icon {
    border-radius: 4px;
  }

  .btn-group {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
  }

  .restart-banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 12px;
    border-radius: 10px;
    background: var(--accent-soft);
    font-size: 12.5px;
  }
</style>
