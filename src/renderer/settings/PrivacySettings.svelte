<script lang="ts">
  import { onMount } from 'svelte';
  import { Cookie, Database, RefreshCw, ShieldCheck, Trash2 } from 'lucide-svelte';
  import type {
    BrowserSnapshot,
    CookieSiteInfo,
    SitePermissionKind,
    SitePermissionRule,
    SitePermissionSetting
  } from '@shared/types/settings';
  import GlassSelect from '../components/GlassSelect.svelte';

  let { snapshot }: { snapshot: BrowserSnapshot } = $props();

  const PERMISSIONS: Array<{ id: SitePermissionKind; label: string; description: string }> = [
    { id: 'camera', label: '카메라', description: '웹 사이트의 웹캠 접근' },
    { id: 'microphone', label: '마이크', description: '음성 입력 및 통화' },
    { id: 'geolocation', label: '위치', description: '기기의 대략적·정확한 위치' },
    { id: 'notifications', label: '알림', description: '사이트 알림 표시' },
    { id: 'midi', label: 'MIDI 장치', description: 'MIDI 하드웨어 연결' },
    { id: 'clipboard', label: '클립보드 읽기', description: '복사된 내용 읽기' }
  ];

  const PERMISSION_DEFAULT_OPTIONS: Array<{ value: SitePermissionSetting; label: string }> = [
    { value: 'ask', label: '묻기' },
    { value: 'allow', label: '허용' },
    { value: 'block', label: '차단' }
  ];

  const PERMISSION_EXCEPTION_OPTIONS: Array<{ value: 'allow' | 'block'; label: string }> = [
    { value: 'allow', label: '허용' },
    { value: 'block', label: '차단' }
  ];

  const permissionLabels = Object.fromEntries(
    PERMISSIONS.map((permission) => [permission.id, permission.label])
  ) as Record<SitePermissionKind, string>;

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
      status = '쿠키 목록을 불러오지 못했습니다.';
    } finally {
      loadingCookies = false;
    }
  }

  async function clearAllCookies(): Promise<void> {
    if (busy || !window.confirm('모든 쿠키를 삭제할까요? 대부분의 사이트에서 로그아웃됩니다.')) return;
    busy = true;
    try {
      await window.aphrodite.clearAllCookies();
      await refreshCookies();
      status = '모든 쿠키를 삭제했습니다.';
    } catch {
      status = '모든 쿠키를 삭제하지 못했습니다.';
    } finally {
      busy = false;
    }
  }

  async function clearSiteData(domain: string): Promise<void> {
    if (busy) return;
    if (!window.confirm(`${domain}의 쿠키와 로컬 저장소를 삭제할까요?\n로그인 상태와 사이트 설정이 초기화될 수 있습니다.`)) return;
    busy = true;
    try {
      await window.aphrodite.clearSiteData(domain);
      await refreshCookies();
      status = `${domain}의 사이트 데이터를 삭제했습니다.`;
    } catch {
      status = `${domain}의 사이트 데이터를 삭제하지 못했습니다.`;
    } finally {
      busy = false;
    }
  }

  async function clearCache(): Promise<void> {
    if (busy) return;
    busy = true;
    try {
      await window.aphrodite.clearCache();
      status = '캐시된 이미지와 파일을 삭제했습니다.';
    } catch {
      status = '웹 캐시를 비우지 못했습니다.';
    } finally {
      busy = false;
    }
  }

  function setDefault(kind: SitePermissionKind, value: SitePermissionSetting): void {
    void window.aphrodite.updateSettings({
      permissionDefaults: { ...snapshot.settings.permissionDefaults, [kind]: value }
    });
  }

  function setException(rule: SitePermissionRule, setting: 'allow' | 'block'): void {
    void window.aphrodite.updateSettings({
      sitePermissionExceptions: snapshot.settings.sitePermissionExceptions.map((entry) =>
        entry.origin === rule.origin && entry.permission === rule.permission
          ? { ...entry, setting, updatedAt: Date.now() }
          : entry
      )
    });
  }

  function removeException(rule: SitePermissionRule): void {
    void window.aphrodite.updateSettings({
      sitePermissionExceptions: snapshot.settings.sitePermissionExceptions.filter(
        (entry) => !(entry.origin === rule.origin && entry.permission === rule.permission)
      )
    });
  }
</script>

<div class="sp-stack privacy-settings">
  <div class="sp-section-title">사이트 권한 기본값</div>
  <section class="sp-group">
    <div class="sp-row">
      <div class="sp-copy">
        <div class="sp-title">기본 권한 정책</div>
        <div class="sp-desc">예외가 없는 모든 사이트에 적용합니다. “묻기”를 선택하면 요청 시 허용 여부와 기억 옵션을 선택할 수 있습니다.</div>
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
              ariaLabel={`${permission.label} 기본 권한`}
              compact
              onchange={(val) => setDefault(permission.id, val)}
            />
          </div>
        </div>
      {/each}
    </div>

    <div class="group-footnote">
      HID·USB·시리얼 장치 권한은 “확장 프로그램 · 장치”에서 별도로 관리합니다.
    </div>
  </section>

  <div class="sp-section-title">사이트별 예외</div>
  <section class="sp-group">
    <div class="sp-row">
      <div class="sp-copy">
        <div class="sp-title title-with-badge">
          <span>사이트별 권한 예외</span>
          <span class="sp-badge neutral tabular-nums">{sortedExceptions.length}</span>
        </div>
        <div class="sp-desc">기본값보다 사이트별 허용·차단 규칙이 우선합니다.</div>
      </div>
      {#if sortedExceptions.length > 0}
        <button
          type="button"
          class="sp-btn danger"
          onclick={() => {
            if (window.confirm('모든 사이트별 권한 예외를 삭제할까요?')) {
              void window.aphrodite.updateSettings({ sitePermissionExceptions: [] });
            }
          }}
        >
          모두 초기화
        </button>
      {/if}
    </div>

    {#if sortedExceptions.length === 0}
      <div class="group-empty">저장된 사이트별 권한 예외가 없습니다.</div>
    {:else}
      <div class="flush-list">
        {#each sortedExceptions as rule (`${rule.origin}:${rule.permission}`)}
          <div class="flush-row">
            <div class="sp-list-copy">
              <div class="sp-title">{rule.origin}</div>
              <div class="sp-desc tabular-nums">
                {permissionLabels[rule.permission]} · {new Date(rule.updatedAt).toLocaleDateString('ko-KR')}
              </div>
            </div>
            <div class="sp-actions">
              <GlassSelect
                options={PERMISSION_EXCEPTION_OPTIONS}
                value={rule.setting}
                ariaLabel={`${rule.origin} ${permissionLabels[rule.permission]} 권한`}
                compact
                onchange={(val) => setException(rule, val)}
              />
              <button type="button" class="sp-btn" title="기본 권한 사용" onclick={() => removeException(rule)}>
                기본값
              </button>
            </div>
          </div>
        {/each}
      </div>
    {/if}
  </section>

  <div class="sp-section-title">쿠키 및 저장 데이터</div>
  <section class="sp-group">
    <div class="sp-row wrap">
      <div class="sp-copy">
        <div class="sp-title">쿠키 및 사이트 데이터</div>
        <div class="sp-desc tabular-nums">
          일반 프로필의 쿠키 {totalCookies}개 · 사이트 {cookieSites.length}개. 쿠키 값은 표시하지 않습니다.
        </div>
      </div>
      <div class="sp-actions">
        <button
          type="button"
          class="sp-icon-btn"
          title="목록 새로고침"
          aria-label="쿠키 목록 새로고침"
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
          <Trash2 size={13} strokeWidth={1.8} /> 모든 쿠키 삭제
        </button>
      </div>
    </div>

    <div class="search-band">
      <input
        class="sp-input search-field"
        bind:value={cookieQuery}
        type="search"
        placeholder="쿠키가 저장된 사이트 검색"
        aria-label="쿠키 사이트 검색"
      />
    </div>

    {#if loadingCookies}
      <div class="group-empty">쿠키 목록을 불러오는 중...</div>
    {:else if filteredCookieSites.length === 0}
      <div class="group-empty">
        {cookieQuery ? '검색 조건에 맞는 사이트가 없습니다.' : '저장된 쿠키가 없습니다.'}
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
                  쿠키 {site.cookieCount}개 · 세션 {site.sessionCookieCount}개 · 유지 {site.persistentCookieCount}개
                </div>
              </div>
            </div>
            <button
              type="button"
              class="sp-btn danger"
              disabled={busy}
              onclick={() => clearSiteData(site.domain)}
            >
              사이트 데이터 삭제
            </button>
          </div>
        {/each}
      </div>
    {/if}

    <div class="group-footnote">
      쿠키가 있는 사이트를 표시합니다. “사이트 데이터 삭제”는 해당 도메인의 쿠키, 로컬 저장소, IndexedDB 및 서비스 워커도 함께 정리합니다.
    </div>
  </section>

  <div class="sp-section-title">웹 캐시</div>
  <section class="sp-group">
    <div class="sp-row">
      <div class="sp-copy">
        <div class="sp-title">캐시된 이미지 및 파일</div>
        <div class="sp-desc">로그인 상태와 북마크는 유지하면서 일반 프로필의 웹 캐시만 비웁니다.</div>
      </div>
      <button type="button" class="sp-btn" disabled={busy} onclick={clearCache}>
        <Database size={13} strokeWidth={1.8} /> 캐시 비우기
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
