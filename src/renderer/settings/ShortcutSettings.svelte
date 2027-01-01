<script lang="ts">
  import { onMount } from 'svelte';
  import { RotateCcw } from 'lucide-svelte';
  import {
    DEFAULT_SHORTCUT_BINDINGS,
    type BrowserSnapshot,
    type ShortcutAction
  } from '@shared/types/settings';
  import { shortcutFromKeyboardEvent } from '@shared/utils/shortcuts';

  type VisibleShortcutAction = Exclude<ShortcutAction, 'toggleSidebar'>;

  let { snapshot }: { snapshot: BrowserSnapshot } = $props();

  const ACTION_COPY: Record<VisibleShortcutAction, { label: string; description: string }> = {
    newTab: { label: '새 탭', description: '새 탭 검색 명령을 엽니다.' },
    addressBar: { label: '주소 입력', description: '현재 주소 편집 또는 새 탭 검색을 엽니다.' },
    reopenClosedTab: { label: '닫은 탭 복원', description: '가장 최근에 닫은 탭을 다시 엽니다.' },
    closeTab: { label: '현재 탭 닫기', description: '사용 중인 탭을 닫습니다.' },
    nextTab: { label: '다음 탭', description: '오른쪽 탭으로 이동합니다.' },
    previousTab: { label: '이전 탭', description: '왼쪽 탭으로 이동합니다.' },
    bookmark: { label: '북마크', description: '현재 사이트를 북마크에 추가하거나 제거합니다.' },
    googleAi: { label: 'Google AI 모드', description: '검색창에서 누르면 AI 모드로 실행합니다.' }
  };

  const SHORTCUT_GROUPS: ReadonlyArray<{ title: string; actions: readonly VisibleShortcutAction[] }> = [
    {
      title: '탐색 및 검색',
      actions: ['newTab', 'addressBar', 'googleAi']
    },
    {
      title: '탭 관리',
      actions: ['closeTab', 'reopenClosedTab', 'nextTab', 'previousTab']
    },
    {
      title: '북마크',
      actions: ['bookmark']
    }
  ];

  const VISIBLE_ACTIONS: readonly VisibleShortcutAction[] = SHORTCUT_GROUPS.flatMap(
    (g) => g.actions
  );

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
      message = `${shortcut}는 이미 “${ACTION_COPY[conflict].label}”에 사용 중입니다.`;
      return;
    }

    await window.aphrodite.updateSettings({
      shortcutBindings: { ...snapshot.settings.shortcutBindings, [action]: shortcut }
    });
    stopRecording();
    isConflict = false;
    message = `${ACTION_COPY[action].label} 단축키를 ${shortcut}로 변경했습니다.`;
  }

  async function resetDefaults(): Promise<void> {
    stopRecording();
    await window.aphrodite.updateSettings({
      shortcutBindings: { ...DEFAULT_SHORTCUT_BINDINGS }
    });
    isConflict = false;
    message = '모든 단축키를 기본값으로 되돌렸습니다.';
  }
</script>

<div class="shortcut-settings sp-stack">
  <div class="shortcut-header">
    <p class="shortcut-hint">
      변경할 항목의 키캡을 누른 뒤 새 조합을 입력하세요. <kbd class="hint-kbd">Esc</kbd>는 입력을 취소합니다.
    </p>
    <button type="button" class="sp-btn" onclick={resetDefaults}>
      <RotateCcw size={13} strokeWidth={1.8} /> 기본값 복원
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
              aria-label={`${ACTION_COPY[action].label} 단축키 변경`}
              onclick={() => startRecording(action)}
              onkeydown={(event) => {
                if (recordingAction === action) void recordShortcut(event, action);
              }}
              onblur={() => {
                if (recordingAction === action) stopRecording();
              }}
            >
              {recordingAction === action ? '키 입력…' : snapshot.settings.shortcutBindings[action]}
            </button>
          </div>
        {/each}
      </div>
    </section>
  {/each}

  <div class="shortcut-footer" class:conflict={isConflict} aria-live="polite">
    {message || '문자 키는 Ctrl, Alt, Shift 등 보조 키와 함께 입력해야 합니다. F1~F24는 단독으로 사용할 수 있습니다.'}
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
