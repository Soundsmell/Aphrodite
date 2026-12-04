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

  let { snapshot }: { snapshot: BrowserSnapshot } = $props();

  const PERMISSIONS: Array<{ id: SitePermissionKind; label: string; description: string }> = [
    { id: 'camera', label: '카메라', description: '웹 사이트의 웹캠 접근' },
    { id: 'microphone', label: '마이크', description: '음성 입력 및 통화' },
    { id: 'geolocation', label: '위치', description: '기기의 대략적·정확한 위치' },
    { id: 'notifications', label: '알림', description: '사이트 알림 표시' },
    { id: 'midi', label: 'MIDI 장치', description: 'MIDI 하드웨어 연결' },
    { id: 'clipboard', label: '클립보드 읽기', description: '복사된 내용 읽기' }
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
  <section class="sp-card">
    <div class="sp-row">
      <div class="sp-copy">
        <div class="sp-title">사이트 권한 기본값</div>
        <div class="sp-desc">예외가 없는 모든 사이트에 적용합니다. “묻기”를 선택하면 요청 시 허용 여부와 기억 옵션을 선택할 수 있습니다.</div>
      </div>
      <ShieldCheck size={18} />
    </div>
    <div class="sp-divider"></div>
    <div class="permission-grid">
      {#each PERMISSIONS as permission (permission.id)}
        <div class="permission-row">
          <div class="sp-copy">
            <div class="sp-title">{permission.label}</div>
            <div class="sp-desc">{permission.description}</div>
          </div>
          <select
            class="sp-select"
            value={snapshot.settings.permissionDefaults[permission.id]}
            aria-label={`${permission.label} 기본 권한`}
            onchange={(event) => setDefault(permission.id, (event.currentTarget as HTMLSelectElement).value as SitePermissionSetting)}
          >
            <option value="ask">묻기</option>
            <option value="allow">허용</option>
            <option value="block">차단</option>
          </select>
        </div>
      {/each}
    </div>
    <div class="sp-desc">HID·USB·시리얼 장치 권한은 “확장 · 장치”에서 별도로 관리합니다.</div>
  </section>

  <section class="sp-card">
    <div class="sp-row">
      <div class="sp-copy">
        <div class="sp-title">사이트별 권한 예외 ({sortedExceptions.length})</div>
        <div class="sp-desc">기본값보다 사이트별 허용·차단 규칙이 우선합니다.</div>
      </div>
      {#if sortedExceptions.length > 0}
        <button
          class="sp-btn danger"
          onclick={() => {
            if (window.confirm('모든 사이트별 권한 예외를 삭제할까요?')) {
              void window.aphrodite.updateSettings({ sitePermissionExceptions: [] });
            }
          }}
        >모두 초기화</button>
      {/if}
    </div>
    {#if sortedExceptions.length === 0}
      <div class="sp-empty">저장된 사이트별 권한 예외가 없습니다.</div>
    {:else}
      <div class="sp-list">
        {#each sortedExceptions as rule (`${rule.origin}:${rule.permission}`)}
          <div class="sp-list-row">
            <div class="sp-list-copy">
              <div class="sp-title">{rule.origin}</div>
              <div class="sp-desc">{permissionLabels[rule.permission]} · {new Date(rule.updatedAt).toLocaleDateString('ko-KR')}</div>
            </div>
            <div class="sp-actions">
              <select
                class="sp-select"
                value={rule.setting}
                aria-label={`${rule.origin} ${permissionLabels[rule.permission]} 권한`}
                onchange={(event) => setException(rule, (event.currentTarget as HTMLSelectElement).value as 'allow' | 'block')}
              >
                <option value="allow">허용</option>
                <option value="block">차단</option>
              </select>
              <button class="sp-btn" title="기본 권한 사용" onclick={() => removeException(rule)}>기본값</button>
            </div>
          </div>
        {/each}
      </div>
    {/if}
  </section>

  <section class="sp-card">
    <div class="sp-row wrap">
      <div class="sp-copy">
        <div class="sp-title">쿠키 및 사이트 데이터</div>
        <div class="sp-desc">일반 프로필의 쿠키 {totalCookies}개 · 사이트 {cookieSites.length}개. 쿠키 값은 표시하지 않습니다.</div>
      </div>
      <div class="sp-actions">
        <button class="sp-icon-btn" title="목록 새로고침" aria-label="쿠키 목록 새로고침" disabled={loadingCookies} onclick={refreshCookies}>
          <RefreshCw size={13} />
        </button>
        <button class="sp-btn danger" disabled={busy || cookieSites.length === 0} onclick={clearAllCookies}>
          <Trash2 size={13} /> 모든 쿠키 삭제
        </button>
      </div>
    </div>
    <input class="sp-input" bind:value={cookieQuery} type="search" placeholder="쿠키가 저장된 사이트 검색" aria-label="쿠키 사이트 검색" />
    {#if loadingCookies}
      <div class="sp-empty">쿠키 목록을 불러오는 중...</div>
    {:else if filteredCookieSites.length === 0}
      <div class="sp-empty">{cookieQuery ? '검색 조건에 맞는 사이트가 없습니다.' : '저장된 쿠키가 없습니다.'}</div>
    {:else}
      <div class="sp-list cookie-list thin-scroll">
        {#each filteredCookieSites as site (site.domain)}
          <div class="sp-list-row">
            <div class="sp-list-main">
              <Cookie size={16} />
              <div class="sp-list-copy">
                <div class="sp-title">{site.domain}</div>
                <div class="sp-desc">
                  쿠키 {site.cookieCount}개 · 세션 {site.sessionCookieCount}개 · 유지 {site.persistentCookieCount}개
                </div>
              </div>
            </div>
            <button class="sp-btn danger" disabled={busy} onclick={() => clearSiteData(site.domain)}>사이트 데이터 삭제</button>
          </div>
        {/each}
      </div>
    {/if}
    <div class="sp-desc">쿠키가 있는 사이트를 표시합니다. “사이트 데이터 삭제”는 해당 도메인의 쿠키, 로컬 저장소, IndexedDB 및 서비스 워커도 함께 정리합니다.</div>
  </section>

  <section class="sp-card">
    <div class="sp-row">
      <div class="sp-copy">
        <div class="sp-title">캐시된 이미지 및 파일</div>
        <div class="sp-desc">로그인 상태와 북마크는 유지하면서 일반 프로필의 웹 캐시만 비웁니다.</div>
      </div>
      <button class="sp-btn" disabled={busy} onclick={clearCache}>
        <Database size={13} /> 캐시 비우기
      </button>
    </div>
    <div class="sp-status" aria-live="polite">{status}</div>
  </section>
</div>

<style>
  .permission-grid {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .permission-row {
    display: flex;
    align-items: center;
    gap: 14px;
  }

  .permission-row .sp-select {
    width: 104px;
    flex-shrink: 0;
  }

  .cookie-list {
    max-height: 380px;
    overflow-y: auto;
    padding-right: 2px;
  }

  .sp-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
  }

  .sp-btn :global(svg),
  .sp-list-main > :global(svg) {
    display: block;
    flex-shrink: 0;
  }
</style>
