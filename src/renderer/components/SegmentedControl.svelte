<script lang="ts" generics="T extends string">
  import { onMount, tick } from 'svelte';
  import { Spring } from 'svelte/motion';
  import { isMotionReduced, watchReducedMotion } from '../utils/motion';

  interface Option<V extends string> {
    id: V;
    label: string;
  }

  interface Props {
    options: Option<T>[];
    value: T;
    onchange: (id: T) => void;
    wrap?: boolean;
    compact?: boolean;
  }

  let { options, value, onchange, compact = false }: Props = $props();

  let trackEl = $state<HTMLDivElement | null>(null);
  let btnEls = $state<(HTMLButtonElement | undefined)[]>([]);
  let hasInitialized = false;
  let reducedMotion = $state(false);

  onMount(() => {
    const unwatchMotion = watchReducedMotion((reduced) => {
      reducedMotion = reduced;
    });
    const observer = new ResizeObserver(() => {
      const activeIdx = options.findIndex((option) => option.id === value);
      const activeButton = btnEls[activeIdx];
      if (activeButton && trackEl) syncPillPosition(activeButton);
    });
    if (trackEl) observer.observe(trackEl);
    return () => {
      observer.disconnect();
      unwatchMotion();
    };
  });

  const pillX = new Spring(0, { stiffness: 0.36, damping: 0.88, precision: 0.15 });
  const pillW = new Spring(0, { stiffness: 0.36, damping: 0.88, precision: 0.15 });

  function syncPillPosition(btn: HTMLButtonElement): void {
    const x = btn.offsetLeft;
    const w = btn.offsetWidth;
    const animOff = reducedMotion || isMotionReduced(trackEl);
    if (!hasInitialized || animOff) {
      hasInitialized = true;
      void pillX.set(x, { instant: true });
      void pillW.set(w, { instant: true });
    } else {
      pillX.target = x;
      pillW.target = w;
    }
  }

  $effect(() => {
    const activeIdx = options.findIndex((o) => o.id === value);
    const existing = btnEls[activeIdx];
    if (existing && trackEl) {
      syncPillPosition(existing);
      return;
    }
    void tick().then(() => {
      const btn = btnEls[activeIdx];
      if (btn && trackEl) syncPillPosition(btn);
    });
  });
</script>

<div class="seg-track" class:compact bind:this={trackEl}>
  {#if pillW.current > 0}
    <div
      class="seg-indicator"
      style={`width: ${pillW.current}px; transform: translate3d(${pillX.current}px, 0, 0);`}
    ></div>
  {/if}

  {#each options as opt, i (opt.id)}
    <button
      bind:this={btnEls[i]}
      type="button"
      class="seg-btn"
      class:active={value === opt.id}
      aria-pressed={value === opt.id}
      onclick={() => onchange(opt.id)}
    >
      {opt.label}
    </button>
  {/each}
</div>

<style>
  .seg-track {
    position: relative;
    display: flex;
    gap: 2px;
    padding: 3px;
    border-radius: 10px;
    background: var(--modal-sidebar-bg);
    border: 1px solid var(--group-border);
  }

  .seg-indicator {
    position: absolute;
    top: 3px;
    bottom: 3px;
    left: 0;
    border-radius: 7.5px;
    background: var(--control-active);
    border: 1px solid var(--control-border);
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.28);
    pointer-events: none;
    will-change: transform, width;
  }

  .seg-btn {
    position: relative;
    z-index: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: 1 0 auto;
    min-width: 52px;
    min-height: calc(var(--control-h, 28px) - 6px);
    padding: 0 11px;
    border-radius: 7.5px;
    border: none;
    background: transparent;
    font-size: 12px;
    font-weight: 500;
    line-height: 1;
    text-align: center;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    color: var(--ink-2);
    cursor: pointer;
    transition:
      color 130ms var(--ease-apple),
      transform 160ms var(--ease-spring);
  }

  .seg-track.compact .seg-btn {
    min-height: 22px;
    min-width: 46px;
    padding: 0 9px;
    font-size: 11px;
  }

  .seg-btn:hover {
    color: var(--ink-1);
  }

  .seg-btn.active {
    color: var(--ink-1);
    font-weight: 550;
  }

  .seg-btn:active {
    transform: scale(0.96);
    transition: transform 60ms var(--ease-press);
  }

  .seg-btn:focus-visible {
    outline: 2px solid var(--accent-ring);
    outline-offset: -1px;
  }
</style>
