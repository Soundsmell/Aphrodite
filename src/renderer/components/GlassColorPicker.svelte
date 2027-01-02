<script lang="ts">
  import { tick } from 'svelte';
  import { popoverIn, popoverOut } from '../transitions/spring';

  interface Props {
    value: string;
    label?: string;
    dialogLabel?: string;
    svLabel?: string;
    hueLabel?: string;
    hexLabel?: string;
    active?: boolean;
    compact?: boolean;
    onchange: (hex: string) => void;
  }

  let {
    value,
    label = '직접',
    dialogLabel = '색상 선택',
    svLabel = '채도 및 명도',
    hueLabel = '색상',
    hexLabel = 'HEX 색상 코드',
    active = false,
    compact = false,
    onchange
  }: Props = $props();

  let open = $state(false);
  let placedAbove = $state(false);
  let triggerEl = $state<HTMLButtonElement | null>(null);
  let popoverEl = $state<HTMLDivElement | null>(null);
  let popX = $state(16);
  let popY = $state(16);

  let hue = $state(210);
  let sat = $state(0.96);
  let val = $state(1);
  let hexInput = $state('#0A84FF');
  let isDragging = false;
  let cleanupDrag: (() => void) | null = null;

  const popOrigin = $derived(placedAbove ? 'bottom right' : 'top right');

  function portalToHost(node: HTMLElement) {
    const host = document.querySelector<HTMLElement>('[data-portal-root]') ?? document.body;
    host.appendChild(node);
    return {
      destroy() {
        if (node.parentNode) node.parentNode.removeChild(node);
      }
    };
  }

  function hexToHsv(rawHex: string): [number, number, number] {
    const clean = /^#?([0-9a-fA-F]{6})$/.exec(rawHex.trim());
    if (!clean) return [210, 0.96, 1];
    const hex = clean[1];
    const r = parseInt(hex.slice(0, 2), 16) / 255;
    const g = parseInt(hex.slice(2, 4), 16) / 255;
    const b = parseInt(hex.slice(4, 6), 16) / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const d = max - min;
    let h = 0;
    if (d > 0) {
      if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
      else if (max === g) h = ((b - r) / d + 2) * 60;
      else h = ((r - g) / d + 4) * 60;
    }
    const s = max === 0 ? 0 : d / max;
    return [h, s, max];
  }

  function hsvToHex(h: number, s: number, v: number): string {
    const c = v * s;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = v - c;
    let r = 0;
    let g = 0;
    let b = 0;
    if (h < 60) [r, g, b] = [c, x, 0];
    else if (h < 120) [r, g, b] = [x, c, 0];
    else if (h < 180) [r, g, b] = [0, c, x];
    else if (h < 240) [r, g, b] = [0, x, c];
    else if (h < 300) [r, g, b] = [x, 0, c];
    else [r, g, b] = [c, 0, x];

    const toHex = (n: number) =>
      Math.round(Math.min(255, Math.max(0, (n + m) * 255)))
        .toString(16)
        .padStart(2, '0');
    return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
  }

  $effect(() => {
    hexInput = value.toUpperCase();
    if (isDragging) return;
    const [h, s, v] = hexToHsv(value);
    if (s > 0 && v > 0) {
      hue = h;
    }
    sat = s;
    val = v;
  });

  $effect(() => {
    if (!open) return;

    const handlePointerDown = (ev: PointerEvent) => {
      const target = ev.target as Node | null;
      if (popoverEl?.contains(target) || triggerEl?.contains(target)) return;
      open = false;
    };

    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        open = false;
        triggerEl?.focus();
      }
    };

    const handleScrollOrResize = (ev: Event) => {
      if (isDragging) return;
      if (
        ev.type === 'scroll' &&
        popoverEl &&
        ev.target instanceof Node &&
        popoverEl.contains(ev.target)
      ) {
        return;
      }
      open = false;
    };

    window.addEventListener('pointerdown', handlePointerDown, true);
    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    return () => {
      cleanupDrag?.();
      window.removeEventListener('pointerdown', handlePointerDown, true);
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  });

  async function toggleOpen(): Promise<void> {
    if (open) {
      open = false;
      return;
    }
    if (triggerEl) {
      const rect = triggerEl.getBoundingClientRect();
      const popW = 216;
      const popH = 198;
      popX = Math.max(10, Math.min(window.innerWidth - popW - 10, rect.right - popW));
      const fitsBelow = rect.bottom + popH + 10 <= window.innerHeight;
      placedAbove = !fitsBelow;
      popY = fitsBelow ? rect.bottom + 6 : Math.max(10, rect.top - popH - 6);
    }
    open = true;
    await tick();
  }

  function updateFromSvPointer(e: PointerEvent, padEl: HTMLElement): void {
    const rect = padEl.getBoundingClientRect();
    const s = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const v = Math.max(0, Math.min(1, 1 - (e.clientY - rect.top) / rect.height));
    sat = s;
    val = v;
    const nextHex = hsvToHex(hue, s, v);
    hexInput = nextHex.toUpperCase();
    onchange(nextHex);
  }

  function handleSvDown(e: PointerEvent): void {
    cleanupDrag?.();
    isDragging = true;
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    updateFromSvPointer(e, el);

    const onMove = (ev: PointerEvent) => updateFromSvPointer(ev, el);
    const onUp = () => {
      isDragging = false;
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onUp);
      if (cleanupDrag === onUp) cleanupDrag = null;
    };
    cleanupDrag = onUp;
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);
  }

  function updateFromHuePointer(e: PointerEvent, barEl: HTMLElement): void {
    const rect = barEl.getBoundingClientRect();
    const h = Math.max(0, Math.min(360, ((e.clientX - rect.left) / rect.width) * 360));
    hue = h;
    const nextHex = hsvToHex(h, sat, val);
    hexInput = nextHex.toUpperCase();
    onchange(nextHex);
  }

  function handleHueDown(e: PointerEvent): void {
    cleanupDrag?.();
    isDragging = true;
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    updateFromHuePointer(e, el);

    const onMove = (ev: PointerEvent) => updateFromHuePointer(ev, el);
    const onUp = () => {
      isDragging = false;
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onUp);
      if (cleanupDrag === onUp) cleanupDrag = null;
    };
    cleanupDrag = onUp;
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);
  }

  function handleHexInput(raw: string): void {
    hexInput = raw;
    if (/^#[0-9a-fA-F]{6}$/.test(raw.trim())) {
      onchange(raw.trim().toLowerCase());
    }
  }

  function handleSvKeydown(e: KeyboardEvent): void {
    let nextS = sat;
    let nextV = val;
    if (e.key === 'ArrowLeft') nextS = Math.max(0, sat - 0.03);
    else if (e.key === 'ArrowRight') nextS = Math.min(1, sat + 0.03);
    else if (e.key === 'ArrowUp') nextV = Math.min(1, val + 0.03);
    else if (e.key === 'ArrowDown') nextV = Math.max(0, val - 0.03);
    else return;
    e.preventDefault();
    sat = nextS;
    val = nextV;
    const nextHex = hsvToHex(hue, nextS, nextV);
    hexInput = nextHex.toUpperCase();
    onchange(nextHex);
  }

  function handleHueKeydown(e: KeyboardEvent): void {
    let nextH = hue;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') nextH = Math.max(0, hue - 6);
    else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') nextH = Math.min(360, hue + 6);
    else return;
    e.preventDefault();
    hue = nextH;
    const nextHex = hsvToHex(nextH, sat, val);
    hexInput = nextHex.toUpperCase();
    onchange(nextHex);
  }
</script>

<button
  bind:this={triggerEl}
  type="button"
  class="color-trigger"
  class:compact
  class:active={active || open}
  aria-expanded={open}
  aria-haspopup="dialog"
  onclick={toggleOpen}
>
  <span class="color-dot" style={`background: ${value};`}></span>
  {#if label}
    <span class="color-label">{label}</span>
  {/if}
</button>

{#if open}
  <div
    bind:this={popoverEl}
    use:portalToHost
    class="glass-color-popover"
    style={`left: ${popX}px; top: ${popY}px;`}
    in:popoverIn={{ origin: popOrigin }}
    out:popoverOut={{ origin: popOrigin }}
    role="dialog"
    tabindex="-1"
    aria-label={dialogLabel}
    onpointerdown={(e) => e.stopPropagation()}
    onclick={(e) => e.stopPropagation()}
    onkeydown={(e) => e.stopPropagation()}
  >
    <div
      class="sv-pad"
      style={`background: linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(${hue}, 100%, 50%));`}
      role="slider"
      tabindex="0"
      aria-label={svLabel}
      aria-valuenow={Math.round(sat * 100)}
      onpointerdown={handleSvDown}
      onkeydown={handleSvKeydown}
    >
      <div
        class="sv-thumb"
        style={`left: ${sat * 100}%; top: ${(1 - val) * 100}%; background: ${value};`}
      ></div>
    </div>

    <div
      class="hue-bar"
      role="slider"
      tabindex="0"
      aria-label={hueLabel}
      aria-valuenow={Math.round(hue)}
      onpointerdown={handleHueDown}
      onkeydown={handleHueKeydown}
    >
      <div
        class="hue-thumb"
        style={`left: ${(hue / 360) * 100}%; background: hsl(${hue}, 100%, 50%);`}
      ></div>
    </div>

    <div class="hex-row">
      <span class="hex-preview" style={`background: ${value};`}></span>
      <input
        type="text"
        class="hex-input tabular-nums"
        maxlength="7"
        spellcheck="false"
        aria-label={hexLabel}
        value={hexInput}
        oninput={(e) => handleHexInput((e.currentTarget as HTMLInputElement).value)}
      />
    </div>
  </div>
{/if}

<style>
  .color-trigger {
    height: var(--control-h, 28px);
    padding: 0 11px 0 7px;
    border-radius: var(--radius-control, 9px);
    border: 1px solid var(--control-border);
    background: var(--control-bg);
    color: var(--ink-2);
    font-size: 12px;
    font-weight: 500;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    cursor: pointer;
    outline: none;
    transition:
      background 120ms var(--ease-apple),
      border-color 120ms var(--ease-apple),
      color 120ms var(--ease-apple),
      box-shadow 140ms var(--ease-apple),
      transform 160ms var(--ease-spring);
  }

  .color-trigger.compact {
    height: 24px;
    padding: 0 8px 0 6px;
    border-radius: 7px;
    font-size: 11px;
    gap: 5px;
  }

  .color-trigger:hover {
    color: var(--ink-1);
    background: var(--control-hover);
  }

  .color-trigger.active {
    background: var(--accent-soft);
    border-color: var(--accent-border);
    color: var(--ink-1);
  }

  .color-trigger:active {
    background: var(--control-active);
    transform: scale(0.96);
    transition: transform 60ms var(--ease-press);
  }

  .color-trigger:focus-visible {
    outline: none;
    box-shadow: 0 0 0 2.5px var(--accent-ring);
  }

  .color-dot {
    width: 13px;
    height: 13px;
    border-radius: 999px;
    border: 1px solid rgba(255, 255, 255, 0.28);
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.24);
    flex-shrink: 0;
  }

  .color-trigger.compact .color-dot {
    width: 11px;
    height: 11px;
  }

  .glass-color-popover {
    position: fixed;
    z-index: 900;
    pointer-events: auto;
    width: 220px;
    padding: 12px;
    border-radius: 14px;
    background: var(--modal-canvas-bg);
    backdrop-filter: var(--sheet-blur);
    border: 1px solid var(--control-border);
    box-shadow: var(--sheet-shadow);
    display: flex;
    flex-direction: column;
    gap: 10px;
    will-change: transform, opacity;
  }

  .sv-pad {
    position: relative;
    width: 100%;
    height: 118px;
    border-radius: 10px;
    cursor: crosshair;
    touch-action: none;
    box-shadow: inset 0 0 0 0.5px rgba(255, 255, 255, 0.14);
  }

  .sv-thumb {
    position: absolute;
    width: 13px;
    height: 13px;
    border-radius: 999px;
    border: 2px solid #ffffff;
    box-shadow:
      0 1px 4px rgba(0, 0, 0, 0.4),
      0 0 0 0.5px rgba(0, 0, 0, 0.22);
    transform: translate(-50%, -50%);
    pointer-events: none;
  }

  .hue-bar {
    position: relative;
    width: 100%;
    height: 10px;
    border-radius: 999px;
    background: linear-gradient(
      90deg,
      #ff0000 0%,
      #ffff00 17%,
      #00ff00 33%,
      #00ffff 50%,
      #0000ff 67%,
      #ff00ff 83%,
      #ff0000 100%
    );
    box-shadow: inset 0 0 0 0.5px rgba(255, 255, 255, 0.12);
    cursor: ew-resize;
    touch-action: none;
  }

  .hue-thumb {
    position: absolute;
    top: 50%;
    width: 13px;
    height: 13px;
    border-radius: 999px;
    border: 2px solid #ffffff;
    box-shadow:
      0 1px 4px rgba(0, 0, 0, 0.4),
      0 0 0 0.5px rgba(0, 0, 0, 0.22);
    transform: translate(-50%, -50%);
    pointer-events: none;
  }

  .hex-row {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .hex-preview {
    width: 26px;
    height: 26px;
    border-radius: 8px;
    border: 0.5px solid var(--border-hairline);
    flex-shrink: 0;
  }

  .hex-input {
    flex: 1;
    min-width: 0;
    height: 26px;
    padding: 0 9px;
    border-radius: 8px;
    border: 1px solid var(--control-border);
    background: var(--control-bg);
    color: var(--ink-1);
    font-size: 11.5px;
    font-family: var(--font-mono);
    letter-spacing: 0.02em;
    outline: none;
    transition:
      background 120ms var(--ease-apple),
      border-color 120ms var(--ease-apple),
      box-shadow 140ms var(--ease-apple);
  }

  .hex-input:hover {
    background: var(--control-hover);
  }

  .hex-input:focus {
    background: var(--control-hover);
    border-color: var(--accent-border);
    box-shadow: 0 0 0 2.5px var(--accent-ring);
  }
</style>
