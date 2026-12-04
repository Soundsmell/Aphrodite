<script lang="ts">
  import { onMount } from 'svelte';
  import { Check, Copy, Sparkles, X } from 'lucide-svelte';

  let {
    busy = false,
    answer = '',
    error = '',
    onclose
  }: {
    busy?: boolean;
    answer?: string;
    error?: string;
    onclose: () => void;
  } = $props();

  let copied = $state(false);
  let copyTimer: ReturnType<typeof setTimeout> | null = null;

  function resetCopyState(): void {
    if (copyTimer) {
      clearTimeout(copyTimer);
      copyTimer = null;
    }
    copied = false;
  }

  $effect(() => {
    void answer;
    resetCopyState();
  });

  onMount(() => {
    return () => resetCopyState();
  });

  async function copyAnswer(): Promise<void> {
    if (!answer) return;
    try {
      await navigator.clipboard.writeText(answer);
      resetCopyState();
      copied = true;
      copyTimer = setTimeout(() => {
        copyTimer = null;
        copied = false;
      }, 1600);
    } catch {
      // Ignore clipboard write failure in restricted contexts
    }
  }
</script>

{#if busy || answer || error}
  <section class="gemini-answer" aria-live="polite" aria-label="Gemini 답변">
    <div class="gemini-answer-header">
      <span class="gemini-answer-title">
        <Sparkles size={14} strokeWidth={1.7} />
        Gemini
      </span>
      <div class="gemini-header-actions">
        {#if !busy && !error && answer}
          <button
            class="gemini-answer-close"
            title={copied ? '복사됨' : '답변 복사'}
            aria-label={copied ? '답변 복사됨' : 'Gemini 답변 복사'}
            onclick={copyAnswer}
          >
            {#if copied}
              <Check size={13} strokeWidth={1.8} />
            {:else}
              <Copy size={13} strokeWidth={1.7} />
            {/if}
          </button>
        {/if}
        <button class="gemini-answer-close" title="답변 닫기" aria-label="Gemini 답변 닫기" onclick={onclose}>
          <X size={13} strokeWidth={1.7} />
        </button>
      </div>
    </div>
    {#if busy}
      <div class="gemini-answer-status">답변을 생성하고 있습니다…</div>
    {:else if error}
      <div class="gemini-answer-error">{error}</div>
    {:else}
      <div class="gemini-answer-body thin-scroll">{answer}</div>
    {/if}
  </section>
{/if}

<style>
  .gemini-answer {
    width: 100%;
    overflow: hidden;
    border: 1px solid var(--stage-border);
    border-radius: 14px;
    background: var(--capsule-bg);
    box-shadow: var(--capsule-shadow);
  }

  .gemini-answer-header {
    min-height: 34px;
    padding: 5px 8px 5px 13px;
    border-bottom: 1px solid var(--stage-border);
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .gemini-answer-title {
    color: var(--ink-1);
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    font-weight: 550;
  }

  .gemini-header-actions {
    display: flex;
    align-items: center;
    gap: 2px;
  }

  .gemini-answer-close {
    width: 24px;
    height: 24px;
    padding: 0;
    border: none;
    border-radius: 7px;
    background: transparent;
    color: var(--ink-2);
    display: grid;
    place-items: center;
    cursor: pointer;
  }

  .gemini-answer-close:hover {
    background: var(--row-hover);
    color: var(--ink-1);
  }

  .gemini-answer-body,
  .gemini-answer-status,
  .gemini-answer-error {
    padding: 13px 15px 15px;
    font-size: 12.5px;
    line-height: 1.65;
    user-select: text;
  }

  .gemini-answer-body {
    max-height: 280px;
    overflow-y: auto;
    color: var(--ink-1);
    overflow-wrap: anywhere;
    white-space: pre-wrap;
  }

  .gemini-answer-status {
    color: var(--ink-2);
  }

  .gemini-answer-error {
    color: #ef7474;
  }
</style>
