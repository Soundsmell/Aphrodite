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
  import { getUiCopy } from '@shared/i18n';
  import type {
    AddressBarFormat,
    AnimationPreset,
    AppLanguage,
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
    getStudioOptions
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

  const lang = $derived(snapshot.resolvedLanguage ?? 'ko');
  const copy = $derived(getUiCopy(lang));
  const studio = $derived(getStudioOptions(lang));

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

  const SECTIONS = $derived<SectionMeta[]>([
    {
      id: 'general',
      label: copy.settings.sections.general.label,
      heading: copy.settings.sections.general.heading,
      subtitle: copy.settings.sections.general.subtitle,
      icon: SlidersHorizontal,
      badgeBg: '#8e8e93'
    },
    {
      id: 'search',
      label: lang === 'en' ? 'Search' : '검색',
      heading: lang === 'en' ? 'Search' : '검색',
      subtitle:
        lang === 'en'
          ? 'Configure the default search engine and floating command bar suggestions.'
          : '기본 검색 엔진과 플로팅 검색창 제안 배치를 구성합니다.',
      icon: Search,
      badgeBg: '#0a84ff'
    },
    {
      id: 'shortcuts',
      label: copy.settings.sections.shortcuts.label,
      heading: copy.settings.sections.shortcuts.heading,
      subtitle: copy.settings.sections.shortcuts.subtitle,
      icon: Keyboard,
      badgeBg: '#5e5ce6'
    },
    {
      id: 'appearance',
      label: copy.settings.sections.appearance.label,
      heading: copy.settings.sections.appearance.heading,
      subtitle: copy.settings.sections.appearance.subtitle,
      icon: Palette,
      badgeBg: '#32ade6'
    },
    {
      id: 'library',
      label: copy.settings.sections.library.label,
      heading: copy.settings.sections.library.heading,
      subtitle: copy.settings.sections.library.subtitle,
      icon: Bookmark,
      badgeBg: '#ff9f0a'
    },
    {
      id: 'privacy',
      label: copy.settings.sections.privacy.label,
      heading: copy.settings.sections.privacy.heading,
      subtitle: copy.settings.sections.privacy.subtitle,
      icon: Shield,
      badgeBg: '#30d158'
    },
    {
      id: 'passwords',
      label: copy.settings.sections.passwords.label,
      heading: copy.settings.sections.passwords.heading,
      subtitle: copy.settings.sections.passwords.subtitle,
      icon: KeyRound,
      badgeBg: '#636366'
    },
    {
      id: 'adblock',
      label: copy.settings.sections.adblock.label,
      heading: copy.settings.sections.adblock.heading,
      subtitle: copy.settings.sections.adblock.subtitle,
      icon: ShieldBan,
      badgeBg: '#ff453a'
    },
    {
      id: 'extensions',
      label: lang === 'en' ? 'Extensions & Devices' : '확장 프로그램 · 장치',
      heading: lang === 'en' ? 'Extensions & Devices' : '확장 프로그램 · 장치',
      subtitle:
        lang === 'en'
          ? 'Manage installed extensions and hardware device permissions.'
          : '설치된 확장 프로그램과 하드웨어 장치 권한을 관리합니다.',
      icon: Puzzle,
      badgeBg: '#bf5af2'
    },
    {
      id: 'system',
      label: copy.settings.sections.system.label,
      heading: copy.settings.sections.system.heading,
      subtitle: copy.settings.sections.system.subtitle,
      icon: Cpu,
      badgeBg: '#64748b'
    }
  ]);

  const LANGUAGE_OPTIONS = $derived<Array<{ value: AppLanguage; label: string }>>(
    studio.languageOptions.map((item) => ({ value: item.id, label: item.label }))
  );

  const SEARCH_ENGINE_OPTIONS = $derived<Array<{ value: SearchEngine; label: string }>>(
    studio.searchEngines.map((engine) => ({ value: engine.id, label: engine.label }))
  );

  const ADDRESS_BAR_FORMAT_OPTIONS = $derived<Array<{ value: AddressBarFormat; label: string }>>(
    lang === 'en'
      ? [
          { value: 'domain', label: 'Domain' },
          { value: 'host', label: 'Host' },
          { value: 'origin', label: 'Origin' },
          { value: 'path', label: 'Path' },
          { value: 'full', label: 'Full URL' }
        ]
      : [
          { value: 'domain', label: '도메인' },
          { value: 'host', label: '호스트' },
          { value: 'origin', label: '오리진' },
          { value: 'path', label: '경로' },
          { value: 'full', label: '전체 URL' }
        ]
  );

  const ANIMATION_PRESET_OPTIONS = $derived<Array<{ id: AnimationPreset; label: string }>>(
    lang === 'en'
      ? [
          { id: 'gentle', label: 'Gentle' },
          { id: 'balanced', label: 'Balanced' },
          { id: 'snappy', label: 'Snappy' }
        ]
      : [
          { id: 'gentle', label: '부드럽게' },
          { id: 'balanced', label: '균형' },
          { id: 'snappy', label: '빠르게' }
        ]
  );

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
      label:
        lang === 'en'
          ? minutes >= 60 && minutes % 60 === 0
            ? `${minutes / 60} hr`
            : `${minutes} min`
          : minutes >= 60 && minutes % 60 === 0
            ? `${minutes / 60}시간`
            : `${minutes}분`
    }));
  });

  const updateProgressPercent = $derived.by(() => {
    const { downloadedBytes, totalBytes } = snapshot.updateStatus;
    if (!totalBytes || totalBytes <= 0) return 0;
    return Math.min(100, Math.max(0, Math.round((downloadedBytes / totalBytes) * 100)));
  });

  const updateStatusText = $derived.by(() => {
    const u = snapshot.updateStatus;
    switch (u.phase) {
      case 'checking':
        return copy.settings.updates.statusChecking;
      case 'up-to-date':
        return copy.settings.updates.statusUpToDate;
      case 'available':
        return u.latestVersion
          ? `${copy.settings.updates.statusAvailable} (v${u.latestVersion})`
          : copy.settings.updates.statusAvailable;
      case 'downloading':
        return `${copy.settings.updates.statusDownloading} (${updateProgressPercent}%)`;
      case 'downloaded':
        return u.latestVersion
          ? `${copy.settings.updates.statusDownloaded} (v${u.latestVersion})`
          : copy.settings.updates.statusDownloaded;
      case 'error':
        return u.errorMessage
          ? `${copy.settings.updates.statusError}: ${u.errorMessage}`
          : copy.settings.updates.statusError;
      default:
        return copy.settings.updates.statusIdle;
    }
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
    filterStatusMessage = copy.settings.rows.adblockUpdateFilters.updating;
    try {
      const ok = await window.aphrodite.updateAdblockFilters();
      filterStatusMessage = ok
        ? copy.settings.rows.adblockUpdateFilters.updated
        : copy.settings.rows.adblockUpdateFilters.failed;
    } catch {
      filterStatusMessage = copy.settings.rows.adblockUpdateFilters.failed;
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
  aria-label={copy.settings.modalTitle}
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
      <span class="sidebar-title">{copy.settings.modalTitle}</span>
      <button
        type="button"
        class="close-btn"
        aria-label={copy.common.close}
        title={`${copy.common.close} (Esc)`}
        onclick={onClose}
      >
        <X size={14} strokeWidth={2} />
      </button>
    </div>

    <nav class="sidebar-nav thin-scroll" aria-label={copy.settings.modalTitle}>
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
          <div class="sp-section-title">{copy.settings.rows.language.title}</div>
          <section class="sp-group">
            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title">{copy.settings.rows.language.title}</div>
                <div class="sp-desc">{copy.settings.rows.language.description}</div>
              </div>
              <GlassSelect
                options={LANGUAGE_OPTIONS}
                value={snapshot.settings.language}
                placeholder={copy.common.selectPlaceholder}
                ariaLabel={copy.settings.rows.language.title}
                onchange={(value) => window.aphrodite.updateSettings({ language: value })}
              />
            </div>
          </section>

          <div class="sp-section-title">{lang === 'en' ? 'Empty Tab' : '빈 화면'}</div>
          <section class="sp-group">
            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title">{copy.settings.rows.showEmptyClock.title}</div>
                <div class="sp-desc">{copy.settings.rows.showEmptyClock.description}</div>
              </div>
              <button
                type="button"
                class="sp-switch"
                role="switch"
                aria-checked={snapshot.settings.showEmptyClock}
                aria-label={copy.settings.rows.showEmptyClock.title}
                onclick={() =>
                  window.aphrodite.updateSettings({
                    showEmptyClock: !snapshot.settings.showEmptyClock
                  })}
              ></button>
            </div>

            <div class="sp-row" class:row-muted={!snapshot.settings.showEmptyClock}>
              <div class="sp-copy">
                <div class="sp-title">{copy.settings.rows.clockFormat.title}</div>
                <div class="sp-desc">{copy.settings.rows.clockFormat.description}</div>
              </div>
              <div
                class="seg-fit"
                inert={!snapshot.settings.showEmptyClock}
                aria-disabled={!snapshot.settings.showEmptyClock}
              >
                <SegmentedControl
                  options={studio.clockFormats}
                  value={snapshot.settings.clockFormat}
                  compact
                  onchange={(id) => window.aphrodite.updateSettings({ clockFormat: id })}
                />
              </div>
            </div>
          </section>

          <div class="sp-section-title">{lang === 'en' ? 'Tabs & Session' : '탭 및 세션'}</div>
          <section class="sp-group">
            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title">{copy.settings.rows.restoreSession.title}</div>
                <div class="sp-desc">{copy.settings.rows.restoreSession.description}</div>
              </div>
              <button
                type="button"
                class="sp-switch"
                role="switch"
                aria-checked={snapshot.settings.restoreSessionOnStartup}
                aria-label={copy.settings.rows.restoreSession.title}
                onclick={() =>
                  window.aphrodite.updateSettings({
                    restoreSessionOnStartup: !snapshot.settings.restoreSessionOnStartup
                  })}
              ></button>
            </div>

            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title">{copy.settings.rows.essentialsEnabled.title}</div>
                <div class="sp-desc">{copy.settings.rows.essentialsEnabled.description}</div>
              </div>
              <button
                type="button"
                class="sp-switch"
                role="switch"
                aria-checked={snapshot.settings.essentialsEnabled}
                aria-label={copy.settings.rows.essentialsEnabled.title}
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
          <div class="sp-section-title">{copy.settings.rows.searchEngine.title}</div>
          <section class="sp-group">
            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title">{copy.settings.rows.searchEngine.title}</div>
                <div class="sp-desc">{copy.settings.rows.searchEngine.description}</div>
              </div>
              <GlassSelect
                options={SEARCH_ENGINE_OPTIONS}
                value={snapshot.settings.searchEngine}
                placeholder={copy.common.selectPlaceholder}
                ariaLabel={copy.settings.rows.searchEngine.title}
                onchange={(value) => window.aphrodite.updateSettings({ searchEngine: value })}
              />
            </div>

            {#if snapshot.settings.searchEngine === 'custom'}
              <div class="sp-row stack-row">
                <label class="sp-field" for="custom-search-url">
                  <span>{copy.settings.rows.customSearchUrl.title}</span>
                  <input
                    id="custom-search-url"
                    class="sp-input"
                    type="url"
                    value={snapshot.settings.customSearchEngineUrl}
                    placeholder={copy.settings.rows.customSearchUrl.placeholder}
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
                <div class="sp-desc">{copy.settings.rows.customSearchUrl.description}</div>
              </div>
            {/if}
          </section>

          <div class="sp-section-title">
            {lang === 'en' ? 'Floating Command Bar Suggestions' : '플로팅 검색창 제안 목록 배치'}
          </div>
          <section class="sp-group">
            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title">{copy.settings.rows.commandDirection.title}</div>
                <div class="sp-desc">{copy.settings.rows.commandDirection.description}</div>
              </div>
              <div class="seg-fit">
                <SegmentedControl
                  options={studio.commandDirections}
                  value={snapshot.settings.commandDropdownDirection}
                  compact
                  onchange={(id) =>
                    window.aphrodite.updateSettings({ commandDropdownDirection: id })}
                />
              </div>
            </div>

            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title">{copy.settings.rows.commandAutocomplete.title}</div>
                <div class="sp-desc">{copy.settings.rows.commandAutocomplete.description}</div>
              </div>
              <button
                type="button"
                class="sp-switch"
                role="switch"
                aria-checked={snapshot.settings.commandShowAutocomplete}
                aria-label={copy.settings.rows.commandAutocomplete.title}
                onclick={() =>
                  window.aphrodite.updateSettings({
                    commandShowAutocomplete: !snapshot.settings.commandShowAutocomplete
                  })}
              ></button>
            </div>

            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title">{copy.settings.rows.commandSites.title}</div>
                <div class="sp-desc">{copy.settings.rows.commandSites.description}</div>
              </div>
              <button
                type="button"
                class="sp-switch"
                role="switch"
                aria-checked={snapshot.settings.commandShowSites}
                aria-label={copy.settings.rows.commandSites.title}
                onclick={() =>
                  window.aphrodite.updateSettings({
                    commandShowSites: !snapshot.settings.commandShowSites
                  })}
              ></button>
            </div>
          </section>

          <div class="sp-section-title">
            {lang === 'en' ? 'Address Bar & Shortcuts' : '주소창 및 단축키'}
          </div>
          <section class="sp-group">
            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title">{copy.settings.rows.addressBarFormat.title}</div>
                <div class="sp-desc">{copy.settings.rows.addressBarFormat.description}</div>
              </div>
              <GlassSelect
                options={ADDRESS_BAR_FORMAT_OPTIONS}
                value={snapshot.settings.addressBarFormat}
                placeholder={copy.common.selectPlaceholder}
                ariaLabel={copy.settings.rows.addressBarFormat.title}
                onchange={(value) => window.aphrodite.updateSettings({ addressBarFormat: value })}
              />
            </div>

            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title">{copy.settings.rows.searchTooltips.title}</div>
                <div class="sp-desc">{copy.settings.rows.searchTooltips.description}</div>
              </div>
              <button
                type="button"
                class="sp-switch"
                role="switch"
                aria-checked={snapshot.settings.searchTooltipsEnabled}
                aria-label={copy.settings.rows.searchTooltips.title}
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
                  <span>{copy.shortcuts.actions.googleAi}</span>
                </div>
                <div class="sp-desc">
                  {lang === 'en'
                    ? 'Press this shortcut in the command bar to search directly with Google AI Mode.'
                    : '검색창에서 단축키를 눌러 AI 모드로 바로 검색합니다.'}
                </div>
              </div>
              <div class="sp-actions">
                <span class="kbd-badge tabular-nums">{snapshot.settings.shortcutBindings.googleAi}</span>
                <button
                  type="button"
                  class="sp-btn"
                  onclick={() => selectSection('shortcuts')}
                >
                  {lang === 'en' ? 'Change Shortcut' : '단축키 변경'}
                </button>
              </div>
            </div>
          </section>
        </div>

      {:else if activeSection === 'shortcuts'}
        <ShortcutSettings {snapshot} />

      {:else if activeSection === 'appearance'}
        <div class="sp-stack">
          <div class="sp-section-title">{lang === 'en' ? 'Theme & Material' : '테마 및 재질'}</div>
          <section class="sp-group">
            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title">{copy.settings.rows.colorScheme.title}</div>
                <div class="sp-desc">{copy.settings.rows.colorScheme.description}</div>
              </div>
              <div class="seg-fit">
                <SegmentedControl
                  options={studio.colorSchemes}
                  value={theme.colorScheme}
                  compact
                  onchange={(id) => window.aphrodite.updateTheme({ colorScheme: id })}
                />
              </div>
            </div>

            <div class="sp-row wrap">
              <div class="sp-copy">
                <div class="sp-title">{copy.settings.rows.accentColor.title}</div>
                <div class="sp-desc">{copy.settings.rows.accentColor.description}</div>
              </div>
              <div class="accent-row">
                {#each ACCENT_SWATCHES as swatch (swatch.hex)}
                  <button
                    type="button"
                    class="accent-circle"
                    class:active={activeAccentHex === swatch.hex.toLowerCase()}
                    style={`--swatch: ${swatch.hex};`}
                    title={swatch.label}
                    aria-label={`${swatch.label} ${copy.settings.rows.accentColor.title}`}
                    aria-pressed={activeAccentHex === swatch.hex.toLowerCase()}
                    onclick={() => window.aphrodite.updateTheme({ accentColor: swatch.hex })}
                  ></button>
                {/each}
                <GlassColorPicker
                  label={copy.colorPicker.custom}
                  dialogLabel={copy.colorPicker.title}
                  svLabel={copy.colorPicker.svLabel}
                  hueLabel={copy.colorPicker.hueLabel}
                  hexLabel={copy.colorPicker.hexLabel}
                  value={theme.accentColor}
                  active={isCustomAccent}
                  compact
                  onchange={(hex) => window.aphrodite.updateTheme({ accentColor: hex })}
                />
              </div>
            </div>

            <div class="sp-row stack-row">
              <div class="sp-copy">
                <div class="sp-title">{copy.settings.rows.material.title}</div>
                <div class="sp-desc">{copy.settings.rows.material.description}</div>
              </div>
              <div class="seg-full">
                <SegmentedControl
                  options={studio.materials}
                  value={theme.material}
                  compact
                  onchange={(id) => window.aphrodite.updateTheme({ material: id })}
                />
              </div>
            </div>

            <div class="sp-row stack-row" class:row-muted={isSolidMaterial}>
              <div class="slider-header">
                <div class="sp-copy">
                  <label class="sp-title" for="glass-opacity-slider">{copy.settings.rows.glassOpacity.title}</label>
                  <div class="sp-desc">
                    {isSolidMaterial
                      ? (lang === 'en'
                          ? 'Glass opacity does not apply to the Solid material.'
                          : '단색 재질에서는 배경 투과 농도가 적용되지 않습니다.')
                      : copy.settings.rows.glassOpacity.description}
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

          <div class="sp-section-title">{lang === 'en' ? 'Layout' : '레이아웃'}</div>
          <section class="sp-group">
            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title">{copy.settings.rows.sidebarMode.title}</div>
                <div class="sp-desc">{copy.settings.rows.sidebarMode.description}</div>
              </div>
              <div class="seg-fit">
                <SegmentedControl
                  options={studio.sidebarModes}
                  value={snapshot.settings.sidebarMode === 'expanded' ? 'expanded' : 'compact'}
                  compact
                  onchange={(id) => window.aphrodite.updateSettings({ sidebarMode: id })}
                />
              </div>
            </div>

            <div class="sp-row stack-row">
              <div class="sp-copy">
                <div class="sp-title">{copy.settings.rows.scrollTopBarMode.title}</div>
                <div class="sp-desc">{copy.settings.rows.scrollTopBarMode.description}</div>
              </div>
              <div class="seg-full">
                <SegmentedControl
                  options={studio.scrollTopBarModes}
                  value={theme.scrollTopBarMode}
                  compact
                  onchange={(id) => window.aphrodite.updateTheme({ scrollTopBarMode: id })}
                />
              </div>
            </div>

            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title">{copy.settings.rows.dockNewTabPosition.title}</div>
                <div class="sp-desc">{copy.settings.rows.dockNewTabPosition.description}</div>
              </div>
              <div class="seg-fit">
                <SegmentedControl
                  options={studio.dockNewTabPositions}
                  value={theme.dockNewTabPosition ?? 'top'}
                  compact
                  onchange={(id) => window.aphrodite.updateTheme({ dockNewTabPosition: id })}
                />
              </div>
            </div>

            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title">{copy.settings.rows.sidebarPosition.title}</div>
                <div class="sp-desc">{copy.settings.rows.sidebarPosition.description}</div>
              </div>
              <div class="seg-fit">
                <SegmentedControl
                  options={studio.sidebarPositions}
                  value={theme.sidebarPosition}
                  compact
                  onchange={(id) => window.aphrodite.updateTheme({ sidebarPosition: id })}
                />
              </div>
            </div>

            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title">{copy.settings.rows.uiDensity.title}</div>
                <div class="sp-desc">{copy.settings.rows.uiDensity.description}</div>
              </div>
              <div class="seg-fit">
                <SegmentedControl
                  options={studio.uiDensities}
                  value={theme.uiDensity}
                  compact
                  onchange={(id) => window.aphrodite.updateTheme({ uiDensity: id })}
                />
              </div>
            </div>
          </section>

          <div class="sp-section-title">{lang === 'en' ? 'Page Zoom' : '웹페이지 배율'}</div>
          <section class="sp-group">
            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title">{copy.settings.rows.defaultZoom.title}</div>
                <div class="sp-desc">{copy.settings.rows.defaultZoom.description}</div>
              </div>
              <GlassSelect
                options={zoomOptions}
                value={Number(snapshot.settings.defaultZoomFactor.toFixed(2))}
                placeholder={copy.common.selectPlaceholder}
                ariaLabel={copy.settings.rows.defaultZoom.title}
                onchange={(value) => window.aphrodite.updateSettings({ defaultZoomFactor: value })}
              />
            </div>

            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title">{copy.settings.rows.rememberSiteZoom.title}</div>
                <div class="sp-desc">{copy.settings.rows.rememberSiteZoom.description}</div>
              </div>
              <button
                type="button"
                class="sp-switch"
                role="switch"
                aria-checked={snapshot.settings.rememberSiteZoom}
                aria-label={copy.settings.rows.rememberSiteZoom.title}
                onclick={() =>
                  window.aphrodite.updateSettings({
                    rememberSiteZoom: !snapshot.settings.rememberSiteZoom
                  })}
              ></button>
            </div>
          </section>

          <div class="sp-section-title">{lang === 'en' ? 'Motion' : '모션'}</div>
          <section class="sp-group">
            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title">{copy.settings.rows.animations.title}</div>
                <div class="sp-desc">{copy.settings.rows.animations.description}</div>
              </div>
              <button
                type="button"
                class="sp-switch"
                role="switch"
                aria-checked={snapshot.settings.interfaceAnimationsEnabled}
                aria-label={copy.settings.rows.animations.title}
                onclick={() =>
                  window.aphrodite.updateSettings({
                    interfaceAnimationsEnabled: !snapshot.settings.interfaceAnimationsEnabled
                  })}
              ></button>
            </div>

            <div class="sp-row" class:row-muted={!snapshot.settings.interfaceAnimationsEnabled}>
              <div class="sp-copy">
                <div class="sp-title">{copy.settings.rows.animationPreset.title}</div>
                <div class="sp-desc">{copy.settings.rows.animationPreset.description}</div>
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
          <div class="sp-section-title">{lang === 'en' ? 'Blocking Engine' : '차단 엔진'}</div>
          <section class="sp-group">
            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title">{copy.settings.rows.adblockEnabled.title}</div>
                <div class="sp-desc tabular-nums">
                  {copy.settings.rows.adblockWhitelist.blockedCount}: {snapshot.adblockBlockedCount.toLocaleString(copy.dateLocale)}
                </div>
              </div>
              <button
                type="button"
                class="sp-switch"
                role="switch"
                aria-checked={snapshot.settings.adblockEnabled}
                aria-label={copy.settings.rows.adblockEnabled.title}
                onclick={() =>
                  window.aphrodite.updateSettings({
                    adblockEnabled: !snapshot.settings.adblockEnabled
                  })}
              ></button>
            </div>

            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title">{copy.settings.rows.youtubeScriptlet.title}</div>
                <div class="sp-desc">{copy.settings.rows.youtubeScriptlet.description}</div>
              </div>
              <button
                type="button"
                class="sp-switch"
                role="switch"
                aria-checked={snapshot.settings.youtubeScriptletEnabled}
                aria-label={copy.settings.rows.youtubeScriptlet.title}
                onclick={() =>
                  window.aphrodite.updateSettings({
                    youtubeScriptletEnabled: !snapshot.settings.youtubeScriptletEnabled
                  })}
              ></button>
            </div>

            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title">{copy.settings.rows.adblockUpdateFilters.title}</div>
                <div class="sp-desc">
                  {filterStatusMessage ||
                    (snapshot.adblockEngineReady
                      ? (lang === 'en' ? 'Filter engine is ready.' : '최신 필터가 적용되어 있습니다.')
                      : (lang === 'en' ? 'Preparing filter engine...' : '필터 엔진 준비 중...'))}
                </div>
              </div>
              <button
                type="button"
                class="sp-btn primary"
                disabled={updatingFilters}
                onclick={runFilterUpdate}
              >
                {updatingFilters
                  ? copy.settings.rows.adblockUpdateFilters.updating
                  : copy.settings.rows.adblockUpdateFilters.button}
              </button>
            </div>
          </section>

          <div class="sp-section-title">{copy.settings.rows.adblockWhitelist.title}</div>
          <section class="sp-group">
            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title title-inline">
                  <span>{copy.settings.rows.adblockWhitelist.title}</span>
                  <span class="sp-badge neutral tabular-nums">{snapshot.settings.adblockWhitelist.length}</span>
                </div>
                <div class="sp-desc">{copy.settings.rows.adblockWhitelist.description}</div>
              </div>
            </div>

            {#if snapshot.settings.adblockWhitelist.length === 0}
              <div class="sp-empty">{copy.settings.rows.adblockWhitelist.empty}</div>
            {:else}
              {#each snapshot.settings.adblockWhitelist as host (host)}
                <div class="sp-row">
                  <span class="mono-text">{host}</span>
                  <button
                    type="button"
                    class="sp-btn danger"
                    onclick={() => window.aphrodite.removeAdblockWhitelist(host)}
                  >
                    {copy.common.remove}
                  </button>
                </div>
              {/each}
            {/if}
          </section>
        </div>

      {:else if activeSection === 'extensions'}
        <div class="sp-stack">
          <div class="sp-section-title">{lang === 'en' ? 'Extensions' : '확장 프로그램'}</div>
          <section class="sp-group">
            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title">{lang === 'en' ? 'Chrome Web Store' : 'Chrome 웹 스토어'}</div>
                <div class="sp-desc">
                  {lang === 'en'
                    ? 'Install extensions directly from the Chrome Web Store.'
                    : '스토어에서 확장 프로그램을 바로 설치할 수 있습니다.'}
                </div>
              </div>
              <button
                type="button"
                class="sp-btn primary"
                onclick={() => window.aphrodite.createTab('https://chromewebstore.google.com')}
              >
                {lang === 'en' ? 'Open Store' : '스토어 열기'}
                <ExternalLink size={12} strokeWidth={2} />
              </button>
            </div>

            <div class="sp-row">
              <div class="sp-title title-inline">
                <span>{lang === 'en' ? 'Installed Extensions' : '설치된 확장 프로그램'}</span>
                <span class="sp-badge neutral tabular-nums">{snapshot.extensions.length}</span>
              </div>
            </div>

            {#if snapshot.extensions.length === 0}
              <div class="sp-empty">
                {lang === 'en' ? 'No extensions installed.' : '설치된 확장 프로그램이 없습니다.'}
              </div>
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
                        {lang === 'en' ? 'Options' : '옵션'}
                      </button>
                    {/if}
                    <button
                      type="button"
                      class="sp-btn danger"
                      onclick={() => window.aphrodite.uninstallExtension(ext.id)}
                    >
                      {copy.common.delete}
                    </button>
                  </div>
                </div>
              {/each}
            {/if}
          </section>

          <div class="sp-section-title">{copy.privacy.devicesHeading}</div>
          <section class="sp-group">
            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title title-inline">
                  <span>{copy.privacy.devicesHeading}</span>
                  <span class="sp-badge neutral tabular-nums">{snapshot.devicePermissions.length}</span>
                </div>
                <div class="sp-desc">
                  {lang === 'en'
                    ? 'HID, USB, and serial device permissions granted to sites.'
                    : '사이트에 허용된 HID · USB · 시리얼 장치 권한입니다.'}
                </div>
              </div>
            </div>

            {#if snapshot.devicePermissions.length === 0}
              <div class="sp-empty">{copy.privacy.emptyDevices}</div>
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
                    {copy.privacy.revokeDevice}
                  </button>
                </div>
              {/each}
            {/if}
          </section>
        </div>

      {:else}
        <div class="sp-stack">
          <div class="sp-section-title">{copy.settings.sections.updates.label}</div>
          <section class="sp-group">
            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title tabular-nums">
                  Aphrodite v{snapshot.systemInfo.appVersion}
                </div>
                <div class="sp-desc tabular-nums">{updateStatusText}</div>
              </div>
              <div class="sp-actions">
                {#if snapshot.updateStatus.phase === 'available'}
                  <button
                    type="button"
                    class="sp-btn primary"
                    onclick={() => void window.aphrodite.downloadUpdate()}
                  >
                    {copy.settings.updates.downloadButton}
                  </button>
                {:else if snapshot.updateStatus.phase === 'downloading'}
                  <button type="button" class="sp-btn" disabled>
                    {copy.settings.updates.downloadingButton}
                  </button>
                {:else if snapshot.updateStatus.phase === 'downloaded'}
                  <button
                    type="button"
                    class="sp-btn primary"
                    onclick={() => void window.aphrodite.installUpdate()}
                  >
                    {copy.settings.updates.installButton}
                  </button>
                {:else}
                  <button
                    type="button"
                    class="sp-btn primary"
                    disabled={snapshot.updateStatus.phase === 'checking'}
                    onclick={() => void window.aphrodite.checkForUpdates()}
                  >
                    {snapshot.updateStatus.phase === 'checking'
                      ? copy.settings.updates.checkingButton
                      : copy.settings.updates.checkButton}
                  </button>
                {/if}
                {#if snapshot.updateStatus.releaseUrl}
                  <button
                    type="button"
                    class="sp-btn"
                    onclick={() =>
                      snapshot.updateStatus.releaseUrl &&
                      window.aphrodite.createTab(snapshot.updateStatus.releaseUrl)}
                  >
                    {copy.settings.updates.openReleaseButton}
                    <ExternalLink size={12} strokeWidth={2} />
                  </button>
                {/if}
              </div>
            </div>

            {#if snapshot.updateStatus.phase === 'downloading'}
              <div class="sp-row stack-row">
                <div class="update-progress-track" role="progressbar" aria-valuenow={updateProgressPercent} aria-valuemin={0} aria-valuemax={100}>
                  <div class="update-progress-fill" style={`width: ${updateProgressPercent}%;`}></div>
                </div>
              </div>
            {/if}

            {#if snapshot.updateStatus.releaseNotes}
              <div class="sp-row stack-row">
                <div class="sp-title">{copy.settings.updates.releaseNotesLabel}</div>
                <pre class="release-notes-box thin-scroll">{snapshot.updateStatus.releaseNotes}</pre>
              </div>
            {/if}

            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title">{copy.settings.updates.autoCheckTitle}</div>
                <div class="sp-desc">{copy.settings.updates.autoCheckDescription}</div>
              </div>
              <button
                type="button"
                class="sp-switch"
                role="switch"
                aria-checked={snapshot.settings.autoCheckUpdates}
                aria-label={copy.settings.updates.autoCheckTitle}
                onclick={() =>
                  window.aphrodite.updateSettings({
                    autoCheckUpdates: !snapshot.settings.autoCheckUpdates
                  })}
              ></button>
            </div>
          </section>

          <div class="sp-section-title">{lang === 'en' ? 'Performance & Sleep' : '성능 및 절전'}</div>
          <section class="sp-group">
            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title">{copy.settings.rows.hardwareAcceleration.title}</div>
                <div class="sp-desc">{copy.settings.rows.hardwareAcceleration.description}</div>
              </div>
              <button
                type="button"
                class="sp-switch"
                role="switch"
                aria-checked={snapshot.settings.hardwareAcceleration}
                aria-label={copy.settings.rows.hardwareAcceleration.title}
                onclick={() =>
                  window.aphrodite.updateSettings({
                    hardwareAcceleration: !snapshot.settings.hardwareAcceleration
                  })}
              ></button>
            </div>

            {#if snapshot.systemInfo.hardwareAccelerationPendingRestart}
              <div class="sp-row restart-banner">
                <span class="restart-copy">{copy.settings.rows.hardwareAcceleration.pendingRestart}</span>
                <button
                  type="button"
                  class="sp-btn primary"
                  onclick={() => window.aphrodite.relaunchApp()}
                >
                  {copy.settings.rows.hardwareAcceleration.relaunchButton}
                </button>
              </div>
            {/if}

            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title">{copy.settings.rows.tabSleepEnabled.title}</div>
                <div class="sp-desc">{copy.settings.rows.tabSleepEnabled.description}</div>
              </div>
              <button
                type="button"
                class="sp-switch"
                role="switch"
                aria-checked={snapshot.settings.tabSleepEnabled}
                aria-label={copy.settings.rows.tabSleepEnabled.title}
                onclick={() =>
                  window.aphrodite.updateSettings({
                    tabSleepEnabled: !snapshot.settings.tabSleepEnabled
                  })}
              ></button>
            </div>

            <div class="sp-row" class:row-muted={!snapshot.settings.tabSleepEnabled}>
              <div class="sp-copy">
                <div class="sp-title">{copy.settings.rows.tabSleepMinutes.title}</div>
                <div class="sp-desc">{copy.settings.rows.tabSleepMinutes.description}</div>
              </div>
              <GlassSelect
                options={sleepMinuteOptions}
                value={snapshot.settings.tabSleepMinutes}
                placeholder={copy.common.selectPlaceholder}
                ariaLabel={copy.settings.rows.tabSleepMinutes.title}
                disabled={!snapshot.settings.tabSleepEnabled}
                onchange={(value) => window.aphrodite.updateSettings({ tabSleepMinutes: value })}
              />
            </div>
          </section>

          <div class="sp-section-title">{copy.settings.rows.backup.title}</div>
          <section class="sp-group">
            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title">{copy.settings.rows.backup.title}</div>
                <div class="sp-desc">
                  {backupMessage || copy.settings.rows.backup.description}
                </div>
              </div>
              <div class="sp-actions">
                <button
                  type="button"
                  class="sp-btn primary"
                  onclick={async () => {
                    const ok = await window.aphrodite.exportSettingsBackup();
                    if (ok) backupMessage = copy.settings.rows.backup.exported;
                  }}
                >
                  {copy.settings.rows.backup.exportButton}
                </button>
                <button
                  type="button"
                  class="sp-btn"
                  onclick={async () => {
                    const ok = await window.aphrodite.importSettingsBackup();
                    backupMessage = ok
                      ? copy.settings.rows.backup.imported
                      : copy.settings.rows.backup.failed;
                  }}
                >
                  {copy.settings.rows.backup.importButton}
                </button>
              </div>
            </div>
          </section>

          <div class="sp-section-title">{lang === 'en' ? 'Runtime Info' : '버전 정보'}</div>
          <section class="sp-group">
            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title tabular-nums">Aphrodite v{snapshot.systemInfo.appVersion}</div>
                <div class="sp-desc tabular-nums">
                  {copy.settings.rows.runtimeInfo.electronVersion} {snapshot.systemInfo.electronVersion} · {copy.settings.rows.runtimeInfo.chromeVersion} {snapshot.systemInfo.chromeVersion}
                </div>
              </div>
              <span class="sp-badge neutral">Windows 11</span>
            </div>

            <div class="sp-row">
              <div class="sp-copy">
                <div class="sp-title">{copy.settings.rows.runtimeInfo.widevine}</div>
                <div class="sp-desc">
                  {snapshot.systemInfo.widevineReady
                    ? copy.settings.rows.runtimeInfo.widevineReady
                    : copy.settings.rows.runtimeInfo.widevineNotReady}
                </div>
              </div>
              <span class="sp-badge" class:neutral={!snapshot.systemInfo.widevineReady}>
                {snapshot.systemInfo.widevineReady
                  ? (lang === 'en' ? 'Ready' : '준비됨')
                  : (lang === 'en' ? 'Check' : '확인 필요')}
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

  .update-progress-track {
    width: 100%;
    height: 6px;
    border-radius: 999px;
    background: var(--fill-2);
    overflow: hidden;
  }

  .update-progress-fill {
    height: 100%;
    border-radius: 999px;
    background: var(--accent);
    transition: width 160ms var(--ease-apple);
  }

  .release-notes-box {
    margin: 0;
    padding: 8px 10px;
    max-height: 120px;
    overflow-y: auto;
    border-radius: 8px;
    background: var(--fill-1);
    border: 1px solid var(--row-divider);
    color: var(--ink-2);
    font-family: inherit;
    font-size: 11.5px;
    line-height: 1.45;
    white-space: pre-wrap;
    word-break: break-word;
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
