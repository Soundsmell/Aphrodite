<script lang="ts">
  import { onMount } from 'svelte';
  import { RotateCcw } from 'lucide-svelte';
  import {
    DEFAULT_SHORTCUT_BINDINGS,
    SHORTCUT_ACTIONS,
    type BrowserSnapshot,
    type ShortcutAction
  } from '@shared/types/settings';
  import { shortcutFromKeyboardEvent } from '@shared/utils/shortcuts';

  let { snapshot }: { snapshot: BrowserSnapshot } = $props();

  const ACTION_COPY: Record<ShortcutAction, { label: string; description: string }> = {
    newTab: { label: '새 탭', description: '새 탭 검색 명령을 엽니다.' },
    addressBar: { label: '주소 입력', description: '현재 주소 편집 또는 새 탭 검색을 엽니다.' },
    toggleSidebar: { label: '사이드바 전환', description: '사이드바의 표시 방식을 순서대로 바꿉니다.' },
    reopenClosedTab: { label: '닫은 탭 복원', description: '가장 최근에 닫은 탭을 다시 엽니다.' },
    closeTab: { label: '현재 탭 닫기', description: '사용 중인 탭을 닫습니다.' },
    nextTab: { label: '다음 탭', description: '오른쪽 탭으로 이동합니다.' },
    previousTab: { label: '이전 탭', description: '왼쪽 탭으로 이동합니다.' },
    bookmark: { label: '북마크', description: '현재 사이트를 북마크에 추가하거나 제거합니다.' },
    googleAi: { label: 'Google AI로 검색', description: '검색창에서 누르면 AI 모드로 실행합니다.' },
    gemini: { label: 'Gemini에 질문', description: '검색창의 질문을 Gemini로 보냅니다.' }
  };

  let recordingAction = $state<ShortcutAction | null>(null);
  let captureActive = false;
  let message = $state('');

  function startRecording(action: ShortcutAction): void {
    recordingAction = action;
    message = '';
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

  async function recordShortcut(event: KeyboardEvent, action: ShortcutAction): Promise<void> {
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Escape') {
      stopRecording();
      message = '';
      return;
    }
    const shortcut = shortcutFromKeyboardEvent(event);
    if (!shortcut) return;
    const conflict = SHORTCUT_ACTIONS.find(
      (candidate) =>
        candidate !== action && snapshot.settings.shortcutBindings[candidate] === shortcut
    );
    if (conflict) {
      message = `${shortcut}는 이미 “${ACTION_COPY[conflict].label}”에 사용 중입니다.`;
      return;
    }

    await window.aphrodite.updateSettings({
      shortcutBindings: { ...snapshot.settings.shortcutBindings, [action]: shortcut }
    });
    stopRecording();
    message = `${ACTION_COPY[action].label} 단축키를 ${shortcut}로 변경했습니다.`;
  }

  async function resetDefaults(): Promise<void> {
    stopRecording();
    await window.aphrodite.updateSettings({
      shortcutBindings: { ...DEFAULT_SHORTCUT_BINDINGS }
    });
    message = '모든 단축키를 기본값으로 되돌렸습니다.';
  }
</script>

<div class="shortcut-settings sp-stack">
  <section class="sp-card">
    <div class="sp-row">
      <div class="sp-copy">
        <div class="sp-title">키보드 단축키</div>
        <div class="sp-desc">변경할 항목의 키 버튼을 누른 뒤 새 조합을 입력하세요. Esc는 입력을 취소합니다.</div>
      </div>
      <button class="sp-btn" onclick={resetDefaults}>
        <RotateCcw size={13} /> 기본값 복원
      </button>
    </div>
    <div class="shortcut-list">
      {#each SHORTCUT_ACTIONS as action (action)}
        <div class="shortcut-row">
          <div class="sp-copy">
            <div class="sp-title">{ACTION_COPY[action].label}</div>
            <div class="sp-desc">{ACTION_COPY[action].description}</div>
          </div>
          <button
            class="shortcut-key"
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
    <div class="shortcut-status sp-desc" aria-live="polite">
      {message || '문자 키는 Ctrl, Alt, Shift 등 보조 키와 함께 입력해야 합니다. F1~F24는 단독으로 사용할 수 있습니다.'}
    </div>
  </section>
</div>

<style>
  .shortcut-list {
    display: flex;
    flex-direction: column;
  }

  .shortcut-row {
    min-width: 0;
    padding: 10px 0;
    border-top: 1px solid var(--stage-border);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
  }

  .shortcut-key {
    min-width: 104px;
    height: 32px;
    padding: 0 10px;
    flex-shrink: 0;
    border: 1px solid var(--stage-border);
    border-radius: 8px;
    background: var(--chip-bg);
    color: var(--ink-1);
    font-size: 11.5px;
    font-weight: 550;
    cursor: pointer;
    transition: background 140ms ease, border-color 140ms ease, transform 180ms var(--ease-spring);
  }

  .shortcut-key:hover {
    background: var(--row-hover);
  }

  .shortcut-key.recording {
    border-color: var(--ink-2);
    background: var(--accent-soft);
    color: var(--ink-2);
  }

  .shortcut-key:active {
    transform: scale(0.96);
  }

  .shortcut-status {
    min-height: 18px;
  }
</style>
