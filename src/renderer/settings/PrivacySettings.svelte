<script lang="ts">
  import { onMount } from 'svelte';
  import { Cookie, Database, RefreshCw, ShieldCheck, Trash2 } from 'lucide-svelte';
  import { getUiCopy } from '@shared/i18n';
  import type {
    BrowserSnapshot,
    CookieSiteInfo,
    SitePermissionKind,
    SitePermissionRule,
    SitePermissionSetting
  } from '@shared/types/settings';
  import GlassSelect from '../components/GlassSelect.svelte';

  let { snapshot }: { snapshot: BrowserSnapshot } = $props();

  const lang = $derived(snapshot.resolvedLanguage ?? 'ko');
  const copy = $derived(getUiCopy(lang));

  const PERMISSION_KINDS: readonly SitePermissionKind[] = [
    'camera',
    'microphone',
    'geolocation',
    'notifications',
    'midi',
    'clipboard'
  ];

  const PERMISSIONS = $derived.by(() => {
    const descs: Record<SitePermissionKind, string> =
      lang === 'en'
        ? {
            camera: 'Webcam access for websites',
            microphone: 'Voice input and calls',
            geolocation: 'Approximate and precise device location',
            notifications: 'Show site notifications',
            midi: 'Connect MIDI hardware',
            clipboard: 'Read copied clipboard contents'
          }
        : {
            camera: '웹 사이트의 웹캠 접근',
            microphone: '음성 입력 및 통화',
            geolocation: '기기의 대략적·정확한 위치',
            notifications: '사이트 알림 표시',
            midi: 'MIDI 하드웨어 연결',
            clipboard: '복사된 내용 읽기'
          };
    return PERMISSION_KINDS.map((id) => ({
      id,
      label: copy.privacy.permissionKinds[id],
      description: descs[id]
    }));
  });

  const PERMISSION_DEFAULT_OPTIONS = $derived<Array<{ value: SitePermissionSetting; label: string }>>([
    { value: 'ask', label: copy.privacy.permissionSettings.ask },
    { value: 'allow', label: copy.privacy.permissionSettings.allow },
    { value: 'block', label: copy.privacy.permissionSettings.block }
  ]);

  const PERMISSION_EXCEPTION_OPTIONS = $derived<Array<{ value: 'allow' | 'block'; label: string }>>([
    { value: 'allow', label: copy.privacy.permissionSettings.allow },
    { value: 'block', label: copy.privacy.permissionSettings.block }
  ]);

  const permissionLabels = $derived(copy.privacy.permissionKinds);

  let cookieSites = $state<CookieSiteInfo[]>([]);
  let cookieQuery = $state('');
  let loadingCookies = $state(true);
  let busy = $state(false);
  let status = $state('');

  const filteredCookieSites = $derived.by(() => {
    const query = cookieQuery.trim().toLowerCase();
    if (!query) return cookieSites;
    return cookieSites.filter((site) => site.domain.includes(query));
  });
  const totalCookies = $derived(
    cookieSites.reduce((total, site) => total + site.cookieCount, 0)
  );
  const sortedExceptions = $derived(
    [...snapshot.settings.sitePermissionExceptions].sort(
      (a, b) => a.origin.localeCompare(b.origin) || a.permission.localeCompare(b.permission)
    )
  );

  onMount(() => {
    void refreshCookies();
  });

  async function refreshCookies(): Promise<void> {
    loadingCookies = true;
    try {
      cookieSites = await window.aphrodite.listCookieSites();
    } catch {
      status =
        lang === 'en'
          ? 'Could not load cookie list.'
          : '쿠키 목록을 불러오지 못했습니다.';
    } finally {
      loadingCookies = false;
    }
  }

  async function clearAllCookies(): Promise<void> {
    if (busy || !window.confirm(copy.privacy.confirmClearAllCookies)) return;
    busy = true;
    try {
      await window.aphrodite.clearAllCookies();
      await refreshCookies();
      status =
        lang === 'en' ? 'Cleared all cookies.' : '모든 쿠키를 삭제했습니다.';
    } catch {
      status =
        lang === 'en'
          ? 'Could not clear all cookies.'
          : '모든 쿠키를 삭제하지 못했습니다.';
    } finally {
      busy = false;
    }
  }

  async function clearSiteData(domain: string): Promise<void> {
    if (busy) return;
    if (!window.confirm(copy.privacy.confirmClearSiteData(domain))) return;
    busy = true;
    try {
      await window.aphrodite.clearSiteData(domain);
      await refreshCookies();
      status =
        lang === 'en'
          ? `Cleared site data for ${domain}.`
          : `${domain}의 사이트 데이터를 삭제했습니다.`;
    } catch {
      status =
        lang === 'en'
          ? `Could not clear site data for ${domain}.`
          : `${domain}의 사이트 데이터를 삭제하지 못했습니다.`;
    } finally {
      busy = false;
    }
  }

  async function clearCache(): Promise<void> {
    if (busy) return;
    busy = true;
    try {
      await window.aphrodite.clearCache();
      status =
        lang === 'en'
          ? 'Cleared cached images and files.'
          : '캐시된 이미지와 파일을 삭제했습니다.';
    } catch {
      status =
        lang === 'en' ? 'Could not clear web cache.' : '웹 캐시를 비우지 못했습니다.';
    } finally {
      busy = false;
    }
  }

  function setDefault(kind: SitePermissionKind, value: SitePermissionSetting): void {
    const current = $state.snapshot(snapshot.settings.permissionDefaults);
    void window.aphrodite.updateSettings({
      permissionDefaults: { ...current, [kind]: value }
    });
  }

  function setException(rule: SitePermissionRule, setting: 'allow' | 'block'): void {
    const current = $state.snapshot(snapshot.settings.sitePermissionExceptions);
    void window.aphrodite.updateSettings({
      sitePermissionExceptions: current.map((entry) =>
        entry.origin === rule.origin && entry.permission === rule.permission
          ? { ...entry, setting, updatedAt: Date.now() }
          : entry
      )
    });
  }

  function removeException(rule: SitePermissionRule): void {
    const current = $state.snapshot(snapshot.settings.sitePermissionExceptions);
    void window.aphrodite.updateSettings({
      sitePermissionExceptions: current.filter(
        (entry) => !(entry.origin === rule.origin && entry.permission === rule.permission)
      )
    });
  }
</script>

<div class="sp-stack privacy-settings">
  <div class="sp-section-title">{copy.privacy.permissionsHeading}</div>
  <section class="sp-group">
    <div class="sp-row">
      <div class="sp-copy">
        <div class="sp-title">{lang === 'en' ? 'Default Permission Policy' : '기본 권한 정책'}</div>
        <div class="sp-desc">{copy.privacy.permissionsSubtitle}</div>
      </div>
      <span class="group-icon" aria-hidden="true">
        <ShieldCheck size={15} strokeWidth={1.75} />
      </span>
    </div>

    <div class="permission-grid">
      {#each PERMISSIONS as permission (permission.id)}
        <div class="permission-row">
          <div class="sp-copy">
            <div class="sp-title">{permission.label}</div>
            <div class="sp-desc">{permission.description}</div>
          </div>
          <div class="perm-select-wrap">
            <GlassSelect
              options={PERMISSION_DEFAULT_OPTIONS}
              value={snapshot.settings.permissionDefaults[permission.id]}
              placeholder={copy.common.selectPlaceholder}
              ariaLabel={lang === 'en' ? `${permission.label} default permission` : `${permission.label} 기본 권한`}
              compact
              onchange={(val) => setDefault(permission.id, val)}
            />
          </div>
        </div>
      {/each}
    </div>

    <div class="group-footnote">
      {lang === 'en'
        ? 'HID, USB, and serial device permissions are managed separately in “Extensions & Devices”.'
        : 'HID·USB·시리얼 장치 권한은 “확장 프로그램 · 장치”에서 별도로 관리합니다.'}
    </div>
  </section>

  <div class="sp-section-title">{copy.privacy.exceptionsHeading}</div>
  <section class="sp-group">
    <div class="sp-row">
      <div class="sp-copy">
        <div class="sp-title title-with-badge">
          <span>{copy.privacy.exceptionsHeading}</span>
          <span class="sp-badge neutral tabular-nums">{sortedExceptions.length}</span>
        </div>
        <div class="sp-desc">
          {lang === 'en'
            ? 'Site-specific allow/block rules override the defaults.'
            : '기본값보다 사이트별 허용·차단 규칙이 우선합니다.'}
        </div>
      </div>
      {#if sortedExceptions.length > 0}
        <button
          type="button"
          class="sp-btn danger"
          onclick={() => {
            if (window.confirm(copy.privacy.confirmClearExceptions)) {
              void window.aphrodite.updateSettings({ sitePermissionExceptions: [] });
            }
          }}
        >
          {copy.privacy.clearAllExceptions}
        </button>
      {/if}
    </div>

    {#if sortedExceptions.length === 0}
      <div class="group-empty">
        {lang === 'en' ? 'No site permission exceptions saved.' : '저장된 사이트별 권한 예외가 없습니다.'}
      </div>
    {:else}
      <div class="flush-list">
        {#each sortedExceptions as rule (`${rule.origin}:${rule.permission}`)}
          <div class="flush-row">
            <div class="sp-list-copy">
              <div class="sp-title">{rule.origin}</div>
              <div class="sp-desc tabular-nums">
                {permissionLabels[rule.permission]} · {new Date(rule.updatedAt).toLocaleDateString(copy.dateLocale)}
              </div>
            </div>
            <div class="sp-actions">
              <GlassSelect
                options={PERMISSION_EXCEPTION_OPTIONS}
                value={rule.setting}
                placeholder={copy.common.selectPlaceholder}
                ariaLabel={`${rule.origin} ${permissionLabels[rule.permission]}`}
                compact
                onchange={(val) => setException(rule, val)}
              />
              <button
                type="button"
                class="sp-btn"
                title={lang === 'en' ? 'Use default permission' : '기본 권한 사용'}
                onclick={() => removeException(rule)}
              >
                {lang === 'en' ? 'Default' : '기본값'}
              </button>
            </div>
          </div>
        {/each}
      </div>
    {/if}
  </section>

  <div class="sp-section-title">{copy.privacy.cookiesHeading}</div>
  <section class="sp-group">
    <div class="sp-row wrap">
      <div class="sp-copy">
        <div class="sp-title">{copy.privacy.cookiesHeading}</div>
        <div class="sp-desc tabular-nums">
          {lang === 'en'
            ? `${totalCookies} cookies across ${cookieSites.length} sites in standard profile. Cookie values are hidden.`
            : `일반 프로필의 쿠키 ${totalCookies}개 · 사이트 ${cookieSites.length}개. 쿠키 값은 표시하지 않습니다.`}
        </div>
      </div>
      <div class="sp-actions">
        <button
          type="button"
          class="sp-icon-btn"
          title={lang === 'en' ? 'Refresh list' : '목록 새로고침'}
          aria-label={lang === 'en' ? 'Refresh cookie list' : '쿠키 목록 새로고침'}
          disabled={loadingCookies}
          onclick={refreshCookies}
        >
          <RefreshCw size={13} strokeWidth={1.8} />
        </button>
        <button
          type="button"
          class="sp-btn danger"
          disabled={busy || cookieSites.length === 0}
          onclick={clearAllCookies}
        >
          <Trash2 size={13} strokeWidth={1.8} /> {copy.privacy.clearAllCookies}
        </button>
      </div>
    </div>

    <div class="search-band">
      <input
        class="sp-input search-field"
        bind:value={cookieQuery}
        type="search"
        placeholder={copy.privacy.searchCookiesPlaceholder}
        aria-label={copy.privacy.searchCookiesPlaceholder}
      />
    </div>

    {#if loadingCookies}
      <div class="group-empty">
        {lang === 'en' ? 'Loading cookies...' : '쿠키 목록을 불러오는 중...'}
      </div>
    {:else if filteredCookieSites.length === 0}
      <div class="group-empty">
        {cookieQuery ? copy.common.noResults : copy.privacy.emptyCookies}
      </div>
    {:else}
      <div class="flush-list cookie-list thin-scroll">
        {#each filteredCookieSites as site (site.domain)}
          <div class="flush-row">
            <div class="sp-list-main">
              <span class="row-icon" aria-hidden="true">
                <Cookie size={14} strokeWidth={1.75} />
              </span>
              <div class="sp-list-copy">
                <div class="sp-title">{site.domain}</div>
                <div class="sp-desc tabular-nums">
                  {lang === 'en'
                    ? `${site.cookieCount} cookies · ${site.sessionCookieCount} session · ${site.persistentCookieCount} persistent`
                    : `쿠키 ${site.cookieCount}개 · 세션 ${site.sessionCookieCount}개 · 유지 ${site.persistentCookieCount}개`}
                </div>
              </div>
            </div>
            <button
              type="button"
              class="sp-btn danger"
              disabled={busy}
              onclick={() => clearSiteData(site.domain)}
            >
              {lang === 'en' ? 'Clear Site Data' : '사이트 데이터 삭제'}
            </button>
          </div>
        {/each}
      </div>
    {/if}

    <div class="group-footnote">
      {copy.privacy.cookiesSubtitle}
    </div>
  </section>

  <div class="sp-section-title">{lang === 'en' ? 'Web Cache' : '웹 캐시'}</div>
  <section class="sp-group">
    <div class="sp-row">
      <div class="sp-copy">
        <div class="sp-title">{lang === 'en' ? 'Cached Images and Files' : '캐시된 이미지 및 파일'}</div>
        <div class="sp-desc">
          {lang === 'en'
            ? 'Clears only the standard profile web cache while keeping logins and bookmarks.'
            : '로그인 상태와 북마크는 유지하면서 일반 프로필의 웹 캐시만 비웁니다.'}
        </div>
      </div>
      <button type="button" class="sp-btn" disabled={busy} onclick={clearCache}>
        <Database size={13} strokeWidth={1.8} /> {copy.privacy.clearCache}
      </button>
    </div>
    {#if status}
      <div class="group-status" aria-live="polite">{status}</div>
    {/if}
  </section>
  <span class="sr-only" aria-live="polite">{status}</span>
</div>

<style>
  .group-icon {
    color: var(--accent);
    display: grid;
    place-items: center;
    flex-shrink: 0;
  }

  .title-with-badge {
    display: inline-flex;
    align-items: center;
    gap: 7px;
  }

  .permission-grid {
    display: flex;
    flex-direction: column;
  }

  .permission-row {
    min-width: 0;
    padding: var(--setting-row-py, 10px) 14px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    border-bottom: 1px solid var(--row-divider);
    transition: background 110ms var(--ease-apple);
  }

  .permission-row:hover {
    background: var(--fill-2);
  }

  .permission-row:last-child {
    border-bottom: none;
  }

  .perm-select-wrap {
    flex-shrink: 0;
  }

  .search-band {
    padding: 9px 14px;
  }

  .search-field {
    width: 100%;
  }

  .flush-list {
    display: flex;
    flex-direction: column;
  }

  .search-band + .flush-list,
  .search-band + .group-empty {
    border-top: 1px solid var(--row-divider);
  }

  .cookie-list {
    max-height: 360px;
    overflow-y: auto;
  }

  .flush-row {
    min-width: 0;
    padding: 9px 14px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    transition: background 110ms var(--ease-apple);
  }

  .flush-row + .flush-row {
    border-top: 1px solid var(--row-divider);
  }

  .flush-row:hover {
    background: var(--fill-2);
  }

  .row-icon {
    color: var(--ink-3);
    display: grid;
    place-items: center;
    flex-shrink: 0;
  }

  .group-empty {
    padding: 16px 14px;
    color: var(--ink-3);
    font-size: 12px;
    text-align: center;
  }

  .group-footnote,
  .group-status {
    padding: 9px 14px;
    border-top: 1px solid var(--row-divider);
    color: var(--ink-2);
    font-size: 11.5px;
    line-height: 1.45;
  }

  .group-status {
    color: var(--accent);
  }

  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
  }

  @media (max-width: 660px) {
    .flush-row {
      flex-wrap: wrap;
      align-items: flex-start;
    }
  }
</style>
