<script lang="ts">
  import { onMount } from 'svelte';
  import { Check, ChevronLeft, ChevronRight, Copy, Eye, EyeOff, Trash2 } from 'lucide-svelte';
  import { getUiCopy } from '@shared/i18n';
  import type { BrowserSnapshot, PasswordCredentialMeta } from '@shared/types/settings';
  import { extractDisplayDomain } from '@shared/utils/url';
  import FaviconBadge from '../components/FaviconBadge.svelte';

  interface CredentialSite {
    origin: string;
    domain: string;
    credentials: PasswordCredentialMeta[];
  }

  let { snapshot }: { snapshot: BrowserSnapshot } = $props();

  const lang = $derived(snapshot.resolvedLanguage ?? 'ko');
  const copy = $derived(getUiCopy(lang));

  let selectedSiteOrigin = $state<string | null>(null);
  let revealedPasswords = $state<Record<string, string>>({});
  let revealingId = $state<string | null>(null);
  let passwordMessage = $state('');
  let copiedKeys = $state<Record<string, boolean>>({});
  const passwordRevealTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const copyFeedbackTimers = new Map<string, ReturnType<typeof setTimeout>>();
  let revealSessionId = 0;

  const sites = $derived.by<CredentialSite[]>(() => {
    const grouped = new Map<string, PasswordCredentialMeta[]>();
    for (const credential of snapshot.savedCredentials) {
      const existing = grouped.get(credential.origin);
      if (existing) existing.push(credential);
      else grouped.set(credential.origin, [credential]);
    }

    return Array.from(grouped, ([origin, credentials]) => ({
      origin,
      domain: extractDisplayDomain(origin).domain || origin,
      credentials: [...credentials].sort(
        (a, b) => a.username.localeCompare(b.username) || a.id.localeCompare(b.id)
      )
    })).sort((a, b) => a.domain.localeCompare(b.domain) || a.origin.localeCompare(b.origin));
  });

  const selectedSite = $derived(
    sites.find((site) => site.origin === selectedSiteOrigin) ?? null
  );

  $effect(() => {
    if (selectedSiteOrigin && !selectedSite) selectedSiteOrigin = null;
  });

  function hidePassword(credentialId: string): void {
    const timer = passwordRevealTimers.get(credentialId);
    if (timer) clearTimeout(timer);
    passwordRevealTimers.delete(credentialId);
    if (revealedPasswords[credentialId] !== undefined) {
      const next = { ...revealedPasswords };
      delete next[credentialId];
      revealedPasswords = next;
    }
  }

  function clearRevealedPasswords(): void {
    revealSessionId += 1;
    for (const timer of passwordRevealTimers.values()) clearTimeout(timer);
    passwordRevealTimers.clear();
    revealedPasswords = {};
    for (const timer of copyFeedbackTimers.values()) clearTimeout(timer);
    copyFeedbackTimers.clear();
    copiedKeys = {};
  }

  function markCopied(copyKey: string): void {
    const existing = copyFeedbackTimers.get(copyKey);
    if (existing) clearTimeout(existing);
    copiedKeys = { ...copiedKeys, [copyKey]: true };
    const timer = setTimeout(() => {
      copyFeedbackTimers.delete(copyKey);
      const next = { ...copiedKeys };
      delete next[copyKey];
      copiedKeys = next;
    }, 1600);
    copyFeedbackTimers.set(copyKey, timer);
  }

  async function copyUsername(credential: PasswordCredentialMeta): Promise<void> {
    try {
      await navigator.clipboard.writeText(credential.username);
      markCopied(`user:${credential.id}`);
    } catch {
      passwordMessage =
        lang === 'en' ? 'Could not copy username.' : '아이디를 복사하지 못했습니다.';
    }
  }

  async function copyPassword(credentialId: string): Promise<void> {
    if (revealingId) return;
    passwordMessage = '';
    const existing = revealedPasswords[credentialId];
    if (existing !== undefined) {
      try {
        await navigator.clipboard.writeText(existing);
        markCopied(`pw:${credentialId}`);
      } catch {
        passwordMessage =
          lang === 'en' ? 'Could not copy password.' : '비밀번호를 복사하지 못했습니다.';
      }
      return;
    }

    const sessionId = revealSessionId;
    revealingId = credentialId;
    try {
      const password = await window.aphrodite.revealSavedCredential(credentialId);
      if (sessionId !== revealSessionId) return;
      if (!password) {
        passwordMessage =
          lang === 'en'
            ? 'Could not decrypt password with this Windows account.'
            : '이 Windows 계정으로 비밀번호를 복호화하지 못했습니다.';
        return;
      }
      await navigator.clipboard.writeText(password);
      if (sessionId !== revealSessionId) return;
      markCopied(`pw:${credentialId}`);
    } catch {
      if (sessionId !== revealSessionId) return;
      passwordMessage =
        lang === 'en'
          ? 'Could not load password. Please try again.'
          : '비밀번호를 불러오지 못했습니다. 다시 시도해 주세요.';
    } finally {
      if (revealingId === credentialId) {
        revealingId = null;
      }
    }
  }

  function openSite(origin: string): void {
    clearRevealedPasswords();
    passwordMessage = '';
    selectedSiteOrigin = origin;
  }

  function showSiteList(): void {
    clearRevealedPasswords();
    passwordMessage = '';
    selectedSiteOrigin = null;
  }

  async function togglePasswordVisibility(credentialId: string): Promise<void> {
    if (revealedPasswords[credentialId] !== undefined) {
      hidePassword(credentialId);
      return;
    }
    if (revealingId) return;

    const sessionId = revealSessionId;
    passwordMessage = '';
    revealingId = credentialId;
    try {
      const password = await window.aphrodite.revealSavedCredential(credentialId);
      if (sessionId !== revealSessionId) return;
      if (!password) {
        passwordMessage =
          lang === 'en'
            ? 'Could not decrypt password with this Windows account.'
            : '이 Windows 계정으로 비밀번호를 복호화하지 못했습니다.';
        return;
      }
      revealedPasswords = { ...revealedPasswords, [credentialId]: password };
      const timer = setTimeout(() => hidePassword(credentialId), 30_000);
      passwordRevealTimers.set(credentialId, timer);
    } catch {
      if (sessionId !== revealSessionId) return;
      passwordMessage =
        lang === 'en'
          ? 'Could not load password. Please try again.'
          : '비밀번호를 불러오지 못했습니다. 다시 시도해 주세요.';
    } finally {
      if (revealingId === credentialId) {
        revealingId = null;
      }
    }
  }

  async function deleteCredential(credentialId: string): Promise<void> {
    hidePassword(credentialId);
    passwordMessage = '';
    await window.aphrodite.deleteSavedCredential(credentialId);
  }

  onMount(() => {
    const hideOnBlur = () => clearRevealedPasswords();
    window.addEventListener('blur', hideOnBlur);
    return () => {
      window.removeEventListener('blur', hideOnBlur);
      clearRevealedPasswords();
    };
  });
</script>

<div class="password-settings sp-stack">
  <div class="sp-section-title">{lang === 'en' ? 'Auto Save' : '자동 저장'}</div>
  <section class="sp-group">
    <div class="sp-row">
      <div class="sp-copy">
        <div class="sp-title">{copy.passwords.savePromptTitle}</div>
        <div class="sp-desc">{copy.passwords.savePromptDescription}</div>
      </div>
      <button
        type="button"
        class="sp-switch"
        role="switch"
        aria-checked={snapshot.settings.passwordSavePromptEnabled}
        aria-label={copy.passwords.savePromptTitle}
        onclick={() =>
          window.aphrodite.updateSettings({
            passwordSavePromptEnabled: !snapshot.settings.passwordSavePromptEnabled
          })}
      ></button>
    </div>
  </section>

  {#if selectedSite}
    <div class="sp-section-title">{lang === 'en' ? 'Saved Accounts' : '저장된 계정'}</div>
    <section
      class="sp-group site-detail"
      aria-label={lang === 'en' ? `Saved accounts for ${selectedSite.domain}` : `${selectedSite.domain}에 저장된 계정`}
    >
      <div class="detail-top-bar">
        <button type="button" class="back-button" onclick={showSiteList}>
          <ChevronLeft size={14} strokeWidth={1.85} />
          {copy.passwords.savedHeading}
        </button>
        <span class="sp-badge neutral tabular-nums">
          {lang === 'en'
            ? `${selectedSite.credentials.length} accounts`
            : `계정 ${selectedSite.credentials.length}개`}
        </span>
      </div>

      <div class="site-detail-heading">
        <span class="site-icon large">
          <FaviconBadge url={selectedSite.origin} title={selectedSite.domain} size={18} />
        </span>
        <div class="sp-copy">
          <div class="site-detail-title">{selectedSite.domain}</div>
          <div class="sp-desc">{selectedSite.origin}</div>
        </div>
      </div>

      {#if passwordMessage}
        <div class="password-message" role="alert">{passwordMessage}</div>
      {/if}

      <div class="account-list">
        {#each selectedSite.credentials as credential, index (credential.id)}
          <article class="account-card">
            <div class="account-card-heading tabular-nums">
              <span>{lang === 'en' ? `Account ${index + 1}` : `계정 ${index + 1}`}</span>
              <button
                type="button"
                class="sp-icon-btn danger delete-button"
                title={copy.passwords.deleteButton}
                aria-label={`${credential.username} ${copy.passwords.deleteButton}`}
                onclick={() => deleteCredential(credential.id)}
              >
                <Trash2 size={13} strokeWidth={1.75} />
              </button>
            </div>

            <div class="credential-field">
              <span class="field-label">{copy.passwordPrompt.usernameLabel}</span>
              <div class="password-value-row">
                <div class="field-value username-value">{credential.username}</div>
                <button
                  type="button"
                  class="sp-icon-btn copy-button"
                  title={copiedKeys[`user:${credential.id}`] ? copy.passwords.copied : copy.passwords.copy}
                  aria-label={`${credential.username} ${copy.passwords.copy}`}
                  onclick={() => copyUsername(credential)}
                >
                  {#if copiedKeys[`user:${credential.id}`]}
                    <Check size={13} strokeWidth={2} />
                  {:else}
                    <Copy size={13} strokeWidth={1.75} />
                  {/if}
                </button>
              </div>
            </div>

            <div class="credential-field">
              <span class="field-label">{lang === 'en' ? 'Password' : '비밀번호'}</span>
              <div class="password-value-row">
                <code class:masked={!revealedPasswords[credential.id]} class="field-value saved-password">
                  {revealedPasswords[credential.id] ?? '••••••••••••'}
                </code>
                <button
                  type="button"
                  class="sp-icon-btn copy-button"
                  disabled={revealingId !== null && revealingId !== credential.id}
                  title={copiedKeys[`pw:${credential.id}`] ? copy.passwords.copied : copy.passwords.copy}
                  aria-label={`${credential.username} ${copy.passwords.copy}`}
                  onclick={() => copyPassword(credential.id)}
                >
                  {#if copiedKeys[`pw:${credential.id}`]}
                    <Check size={13} strokeWidth={2} />
                  {:else}
                    <Copy size={13} strokeWidth={1.75} />
                  {/if}
                </button>
                <button
                  type="button"
                  class="sp-btn reveal-button"
                  disabled={revealingId !== null && revealingId !== credential.id}
                  title={revealedPasswords[credential.id] ? copy.passwords.hide : copy.passwords.reveal}
                  onclick={() => togglePasswordVisibility(credential.id)}
                >
                  {#if revealedPasswords[credential.id]}
                    <EyeOff size={13} strokeWidth={1.75} />
                    {copy.passwords.hide}
                  {:else}
                    <Eye size={13} strokeWidth={1.75} />
                    {revealingId === credential.id
                      ? (lang === 'en' ? 'Checking' : '확인 중')
                      : copy.passwords.reveal}
                  {/if}
                </button>
              </div>
            </div>
          </article>
        {/each}
      </div>

      <div class="security-note">
        {lang === 'en'
          ? 'Revealed passwords automatically hide after 30 seconds, when returning to the site list, or when the window loses focus.'
          : '표시한 비밀번호는 30초 후 자동으로 숨겨집니다. 사이트 목록으로 돌아가거나 창이 포커스를 잃어도 즉시 숨겨집니다.'}
      </div>
    </section>
  {:else}
    <div class="sp-section-title">{copy.passwords.savedHeading}</div>
    <section class="sp-group" aria-label={copy.passwords.savedHeading}>
      <div class="sp-row">
        <div class="sp-copy">
          <div class="sp-title">{copy.passwords.savedHeading}</div>
          <div class="sp-desc">{copy.passwords.savedSubtitle}</div>
        </div>
        {#if snapshot.savedCredentials.length > 0}
          <span class="sp-badge neutral tabular-nums">
            {lang === 'en'
              ? `${snapshot.savedCredentials.length} accounts`
              : `계정 ${snapshot.savedCredentials.length}개`}
          </span>
        {/if}
      </div>

      {#if sites.length === 0}
        <div class="group-empty">
          {copy.passwords.empty}
        </div>
      {:else}
        <div class="site-list">
          {#each sites as site (site.origin)}
            <button
              type="button"
              class="site-row"
              onclick={() => openSite(site.origin)}
              aria-label={lang === 'en'
                ? `View ${site.credentials.length} accounts for ${site.domain}`
                : `${site.domain} 계정 ${site.credentials.length}개 보기`}
            >
              <span class="site-icon">
                <FaviconBadge url={site.origin} title={site.domain} size={16} />
              </span>
              <span class="site-row-copy">
                <span class="site-name">{site.domain}</span>
                <span class="sp-desc tabular-nums">
                  {lang === 'en'
                    ? `${site.credentials.length} saved accounts`
                    : `저장된 계정 ${site.credentials.length}개`}
                </span>
              </span>
              <span class="site-chevron" aria-hidden="true">
                <ChevronRight size={15} strokeWidth={1.7} />
              </span>
            </button>
          {/each}
        </div>
      {/if}
    </section>
  {/if}
</div>

<style>
  .site-list {
    display: flex;
    flex-direction: column;
  }

  .site-row {
    width: 100%;
    min-width: 0;
    padding: var(--setting-row-py, 10px) 14px;
    border: none;
    background: transparent;
    color: var(--ink-2);
    display: flex;
    align-items: center;
    gap: 11px;
    text-align: left;
    cursor: pointer;
    outline: none;
    transition:
      background 110ms var(--ease-apple),
      color 110ms var(--ease-apple),
      box-shadow 130ms var(--ease-apple);
  }

  .site-row + .site-row {
    border-top: 1px solid var(--row-divider);
  }

  .site-row:hover {
    background: var(--fill-2);
    color: var(--ink-1);
  }

  .site-row:focus-visible {
    outline: none;
    box-shadow: inset 0 0 0 1.5px var(--accent-ring);
  }

  .site-icon {
    width: 30px;
    height: 30px;
    flex: 0 0 30px;
    border-radius: 8px;
    background: var(--control-bg);
    border: 1px solid var(--control-border);
    display: grid;
    place-items: center;
  }

  .site-icon.large {
    width: 34px;
    height: 34px;
    flex-basis: 34px;
    border-radius: 9px;
  }

  .site-row-copy {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .site-chevron {
    color: var(--ink-3);
    display: grid;
    place-items: center;
    flex-shrink: 0;
    transition:
      transform 130ms var(--ease-apple),
      color 110ms var(--ease-apple);
  }

  .site-row:hover .site-chevron {
    color: var(--ink-1);
    transform: translateX(2px);
  }

  .site-name,
  .site-detail-title {
    overflow: hidden;
    color: var(--ink-1);
    font-size: 13px;
    font-weight: 550;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .detail-top-bar {
    padding: 8px 14px;
    border-bottom: 1px solid var(--row-divider);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .back-button {
    padding: 4px 9px 4px 5px;
    border: 1px solid transparent;
    border-radius: 8px;
    background: transparent;
    color: var(--ink-2);
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
    outline: none;
    transition:
      background 110ms var(--ease-apple),
      border-color 110ms var(--ease-apple),
      color 110ms var(--ease-apple),
      box-shadow 130ms var(--ease-apple);
  }

  .back-button:hover {
    background: var(--control-bg);
    border-color: var(--control-border);
    color: var(--ink-1);
  }

  .back-button:focus-visible {
    outline: none;
    box-shadow: 0 0 0 2px var(--accent-ring);
  }

  .site-detail-heading {
    min-width: 0;
    padding: 12px 14px;
    display: flex;
    align-items: center;
    gap: 11px;
  }

  .account-list {
    padding: 0 14px 12px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .account-card {
    overflow: hidden;
    border: 1px solid var(--row-divider);
    border-radius: 10px;
    background: var(--modal-sidebar-bg);
  }

  .account-card-heading {
    min-height: 32px;
    padding: 3px 6px 3px 12px;
    border-bottom: 1px solid var(--row-divider);
    color: var(--ink-2);
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 11px;
    font-weight: 600;
  }

  .credential-field {
    padding: 8px 12px;
    display: grid;
    grid-template-columns: 68px minmax(0, 1fr);
    align-items: center;
    gap: 12px;
  }

  .credential-field + .credential-field {
    border-top: 1px solid var(--row-divider);
  }

  .field-label {
    color: var(--ink-2);
    font-size: 11.5px;
  }

  .field-value {
    min-width: 0;
    overflow: hidden;
    color: var(--ink-1);
    font-size: 12.5px;
    text-overflow: ellipsis;
    white-space: nowrap;
    user-select: text;
  }

  .username-value {
    flex: 1;
    overflow-wrap: anywhere;
  }

  .copy-button {
    flex-shrink: 0;
  }

  .password-value-row {
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .saved-password {
    flex: 1;
    font-family: var(--font-mono);
    font-size: 12px;
  }

  .saved-password.masked {
    color: var(--ink-3);
    letter-spacing: 0.08em;
  }

  .reveal-button {
    flex-shrink: 0;
  }

  .password-message {
    padding: 8px 14px;
    border-top: 1px solid var(--danger-border);
    background: var(--danger-soft);
    color: var(--danger);
    font-size: 11.5px;
  }

  .security-note {
    padding: 9px 14px;
    border-top: 1px solid var(--row-divider);
    color: var(--ink-2);
    font-size: 11.5px;
    line-height: 1.45;
  }

  .group-empty {
    padding: 18px 14px;
    color: var(--ink-3);
    font-size: 12px;
    text-align: center;
  }

  @media (max-width: 620px) {
    .credential-field {
      grid-template-columns: 1fr;
      gap: 6px;
    }
  }
</style>
