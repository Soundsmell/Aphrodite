<script lang="ts" generics="T extends string">
  import { onMount, tick } from 'svelte';
  import { Spring } from 'svelte/motion';
  import { watchReducedMotion } from '../utils/motion';

  interface Option<V extends string> {
    id: V;
    label: string;
  }

  interface Props {
    options: Option<T>[];
    value: T;
    onchange: (id: T) => void;
    wrap?: boolean;
  }

  let { options, value, onchange }: Props = $props();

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

  const pillX = new Spring(0, { stiffness: 0.4, damping: 0.72, precision: 0.2 });
  const pillW = new Spring(0, { stiffness: 0.4, damping: 0.72, precision: 0.2 });

  const stretchX = $derived.by(() => {
    const dx = Math.abs(pillX.target - pillX.current);
    const dw = Math.abs(pillW.target - pillW.current);
    const v = Math.min(0.06, (dx + dw) * 0.0008);
    return `scaleY(${1 - v}) scaleX(${1 + v * 0.5})`;
  });

  function syncPillPosition(btn: HTMLButtonElement): void {
    const x = btn.offsetLeft;
    const w = btn.offsetWidth;
    const animOff = reducedMotion || Boolean(trackEl?.closest('[data-animations="off"]'));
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

<div class="seg-track" bind:this={trackEl}>
  {#if pillW.current > 0}
    <div
      class="seg-indicator"
      style={`width: ${pillW.current}px; transform: translateX(${pillX.current}px) ${stretchX};`}
    ></div>
  {/if}

  {#each options as opt, i (opt.id)}
    <button
      bind:this={btnEls[i]}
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
    background: var(--chip-bg);
  }

  .seg-indicator {
    position: absolute;
    top: 3px;
    bottom: 3px;
    left: 0;
    border-radius: 7px;
    background: var(--chip-active);
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.09);
    pointer-events: none;
    will-change: transform, width;
  }

  .seg-btn {
    position: relative;
    z-index: 1;
    flex: 1;
    min-width: 56px;
    padding: 5px 7px;
    border-radius: 7px;
    border: none;
    background: transparent;
    font-size: 11.5px;
    font-weight: 500;
    white-space: nowrap;
    color: var(--ink-2);
    cursor: pointer;
    transition:
      color 120ms ease,
      transform 280ms var(--ease-spring);
  }

  .seg-btn:hover {
    color: var(--ink-1);
  }

  .seg-btn.active {
    color: var(--ink-1);
  }

  .seg-btn:active {
    transform: scale(0.94);
    transition: transform 55ms var(--ease-press);
  }
</style>
