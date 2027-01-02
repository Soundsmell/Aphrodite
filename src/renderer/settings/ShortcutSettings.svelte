<script lang="ts">
  import { onMount } from 'svelte';
  import { RotateCcw } from 'lucide-svelte';
  import { getUiCopy } from '@shared/i18n';
  import {
    DEFAULT_SHORTCUT_BINDINGS,
    type BrowserSnapshot,
    type ShortcutAction
  } from '@shared/types/settings';
  import { shortcutFromKeyboardEvent } from '@shared/utils/shortcuts';

  type VisibleShortcutAction = Exclude<ShortcutAction, 'toggleSidebar'>;

  let { snapshot }: { snapshot: BrowserSnapshot } = $props();

  const lang = $derived(snapshot.resolvedLanguage ?? 'ko');
  const copy = $derived(getUiCopy(lang));

  const ACTION_COPY = $derived.by<Record<VisibleShortcutAction, { label: string; description: string }>>(() => {
    const labels = copy.shortcuts.actions;
    const descs: Record<VisibleShortcutAction, string> =
      lang === 'en'
        ? {
            newTab: 'Open the new-tab command search.',
            addressBar: 'Edit the current address or open command search.',
            reopenClosedTab: 'Reopen the most recently closed tab.',
            closeTab: 'Close the active tab.',
            nextTab: 'Switch to the next tab.',
            previousTab: 'Switch to the previous tab.',
            bookmark: 'Add or remove the current site from bookmarks.',
            googleAi: 'Run in Google AI Mode from the command bar.'
          }
        : {
            newTab: '새 탭 검색 명령을 엽니다.',
            addressBar: '현재 주소 편집 또는 새 탭 검색을 엽니다.',
            reopenClosedTab: '가장 최근에 닫은 탭을 다시 엽니다.',
            closeTab: '사용 중인 탭을 닫습니다.',
            nextTab: '오른쪽 탭으로 이동합니다.',
            previousTab: '왼쪽 탭으로 이동합니다.',
            bookmark: '현재 사이트를 북마크에 추가하거나 제거합니다.',
            googleAi: '검색창에서 누르면 AI 모드로 실행합니다.'
          };
    return {
      newTab: { label: labels.newTab, description: descs.newTab },
      addressBar: { label: labels.addressBar, description: descs.addressBar },
      reopenClosedTab: { label: labels.reopenClosedTab, description: descs.reopenClosedTab },
      closeTab: { label: labels.closeTab, description: descs.closeTab },
      nextTab: { label: labels.nextTab, description: descs.nextTab },
      previousTab: { label: labels.previousTab, description: descs.previousTab },
      bookmark: { label: labels.bookmark, description: descs.bookmark },
      googleAi: { label: labels.googleAi, description: descs.googleAi }
    };
  });

  const SHORTCUT_GROUPS = $derived<ReadonlyArray<{ title: string; actions: readonly VisibleShortcutAction[] }>>([
    {
      title: lang === 'en' ? 'Navigation & Search' : '탐색 및 검색',
      actions: ['newTab', 'addressBar', 'googleAi']
    },
    {
      title: lang === 'en' ? 'Tab Management' : '탭 관리',
      actions: ['closeTab', 'reopenClosedTab', 'nextTab', 'previousTab']
    },
    {
      title: lang === 'en' ? 'Bookmarks' : '북마크',
      actions: ['bookmark']
    }
  ]);

  const VISIBLE_ACTIONS: readonly VisibleShortcutAction[] = [
    'newTab',
    'addressBar',
    'googleAi',
    'closeTab',
    'reopenClosedTab',
    'nextTab',
    'previousTab',
    'bookmark'
  ];

  let recordingAction = $state<VisibleShortcutAction | null>(null);
  let captureActive = false;
  let message = $state('');
  let isConflict = $state(false);

  function startRecording(action: VisibleShortcutAction): void {
    recordingAction = action;
    message = '';
    isConflict = false;
    if (!captureActive) {
      captureActive = true;
      void window.aphrodite.setShortcutCapture(true);
    }
  }

  function stopRecording(): void {
    recordingAction = null;
    if (captureActive) {
      captureActive = false;
      void window.aphrodite.setShortcutCapture(false);
    }
  }

  onMount(() => {
    const onBlur = () => stopRecording();
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('blur', onBlur);
      stopRecording();
    };
  });

  async function recordShortcut(event: KeyboardEvent, action: VisibleShortcutAction): Promise<void> {
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Escape') {
      stopRecording();
      message = '';
      isConflict = false;
      return;
    }
    const shortcut = shortcutFromKeyboardEvent(event);
    if (!shortcut) return;
    const conflict = VISIBLE_ACTIONS.find(
      (candidate) =>
        candidate !== action && snapshot.settings.shortcutBindings[candidate] === shortcut
    );
    if (conflict) {
      isConflict = true;
      message =
        lang === 'en'
          ? `${shortcut} is already used by “${ACTION_COPY[conflict].label}”.`
          : `${shortcut}는 이미 “${ACTION_COPY[conflict].label}”에 사용 중입니다.`;
      return;
    }

    const currentBindings = $state.snapshot(snapshot.settings.shortcutBindings);
    await window.aphrodite.updateSettings({
      shortcutBindings: { ...currentBindings, [action]: shortcut }
    });
    stopRecording();
    isConflict = false;
    message =
      lang === 'en'
        ? `Updated ${ACTION_COPY[action].label} shortcut to ${shortcut}.`
        : `${ACTION_COPY[action].label} 단축키를 ${shortcut}로 변경했습니다.`;
  }

  async function resetDefaults(): Promise<void> {
    stopRecording();
    await window.aphrodite.updateSettings({
      shortcutBindings: { ...DEFAULT_SHORTCUT_BINDINGS }
    });
    isConflict = false;
    message =
      lang === 'en'
        ? 'Reset all shortcuts to defaults.'
        : '모든 단축키를 기본값으로 되돌렸습니다.';
  }
</script>

<div class="shortcut-settings sp-stack">
  <div class="shortcut-header">
    <p class="shortcut-hint">
      {#if lang === 'en'}
        Click a keycap and press a new combination. Press <kbd class="hint-kbd">Esc</kbd> to cancel.
      {:else}
        변경할 항목의 키캡을 누른 뒤 새 조합을 입력하세요. <kbd class="hint-kbd">Esc</kbd>는 입력을 취소합니다.
      {/if}
    </p>
    <button type="button" class="sp-btn" onclick={resetDefaults}>
      <RotateCcw size={13} strokeWidth={1.8} /> {copy.shortcuts.resetDefaults}
    </button>
  </div>

  {#each SHORTCUT_GROUPS as group (group.title)}
    <section class="shortcut-topic">
      <div class="sp-section-title">{group.title}</div>
      <div class="sp-group">
        {#each group.actions as action (action)}
          <div class="shortcut-row">
            <div class="sp-copy">
              <div class="sp-title">{ACTION_COPY[action].label}</div>
              <div class="sp-desc">{ACTION_COPY[action].description}</div>
            </div>
            <button
              type="button"
              class="shortcut-key tabular-nums"
              class:recording={recordingAction === action}
              aria-label={`${ACTION_COPY[action].label} ${lang === 'en' ? 'shortcut' : '단축키 변경'}`}
              onclick={() => startRecording(action)}
              onkeydown={(event) => {
                if (recordingAction === action) void recordShortcut(event, action);
              }}
              onblur={() => {
                if (recordingAction === action) stopRecording();
              }}
            >
              {recordingAction === action ? copy.shortcuts.pressKeys : snapshot.settings.shortcutBindings[action]}
            </button>
          </div>
        {/each}
      </div>
    </section>
  {/each}

  <div class="shortcut-footer" class:conflict={isConflict} aria-live="polite">
    {message ||
      (lang === 'en'
        ? 'Letter keys must be combined with Ctrl, Alt, or Shift. F1–F24 can be used alone.'
        : '문자 키는 Ctrl, Alt, Shift 등 보조 키와 함께 입력해야 합니다. F1~F24는 단독으로 사용할 수 있습니다.')}
  </div>
</div>

<style>
  .shortcut-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    padding: 0 2px 2px;
  }

  .shortcut-hint {
    margin: 0;
    color: var(--ink-2);
    font-size: 12px;
    line-height: 1.45;
  }

  .hint-kbd {
    padding: 1px 5px;
    border-radius: 5px;
    background: var(--control-bg);
    border: 1px solid var(--control-border);
    color: var(--ink-1);
    font-family: var(--font-mono);
    font-size: 11px;
    font-weight: 550;
  }

  .shortcut-topic {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
  }

  .shortcut-row {
    min-width: 0;
    padding: var(--setting-row-py, 10px) 14px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    transition: background 110ms var(--ease-apple);
  }

  .shortcut-row + .shortcut-row {
    border-top: 1px solid var(--row-divider);
  }

  .shortcut-row:hover {
    background: var(--fill-2);
  }

  .shortcut-key {
    min-width: 112px;
    height: 30px;
    padding: 0 11px;
    flex-shrink: 0;
    border: 1px solid var(--control-border);
    border-radius: 8px;
    background: var(--control-bg);
    box-shadow:
      0 1px 2px rgba(0, 0, 0, 0.28),
      inset 0 1px 0 rgba(255, 255, 255, 0.08);
    color: var(--ink-1);
    font-family: var(--font-mono);
    font-size: 11.5px;
    font-weight: 550;
    letter-spacing: 0.01em;
    cursor: pointer;
    outline: none;
    transition:
      background 120ms var(--ease-apple),
      border-color 120ms var(--ease-apple),
      color 120ms var(--ease-apple),
      box-shadow 130ms var(--ease-apple),
      transform 150ms var(--ease-spring);
  }

  :global([data-theme='light-vibrancy']) .shortcut-key,
  :global([data-theme='light-solid']) .shortcut-key {
    background: #ffffff;
    border-color: rgba(0, 0, 0, 0.14);
    box-shadow:
      0 1px 2px rgba(0, 0, 0, 0.09),
      inset 0 1px 0 rgba(255, 255, 255, 0.92);
  }

  .shortcut-key:hover {
    background: var(--control-hover);
  }

  :global([data-theme='light-vibrancy']) .shortcut-key:hover,
  :global([data-theme='light-solid']) .shortcut-key:hover {
    background: #f5f5f8;
  }

  .shortcut-key:focus-visible {
    outline: none;
    box-shadow:
      0 0 0 2.5px var(--accent-ring),
      0 1px 2px rgba(0, 0, 0, 0.24);
  }

  .shortcut-key.recording {
    background: var(--accent-soft);
    border-color: var(--accent-border);
    color: var(--accent);
    box-shadow: 0 0 0 2.5px var(--accent-ring);
  }

  .shortcut-key:active {
    transform: translateY(0.5px) scale(0.97);
  }

  .shortcut-footer {
    padding: 2px 4px 0;
    color: var(--ink-3);
    font-size: 11.5px;
    line-height: 1.45;
  }

  .shortcut-footer.conflict {
    color: var(--danger);
  }

  @media (max-width: 600px) {
    .shortcut-header {
      flex-wrap: wrap;
      align-items: flex-start;
    }
  }
</style>
