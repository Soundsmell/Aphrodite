<script lang="ts">
  import { tick } from 'svelte';
  import { popoverIn, popoverOut } from '../transitions/spring';

  interface Props {
    value: string;
    label?: string;
    active?: boolean;
    compact?: boolean;
    onchange: (hex: string) => void;
  }

  let { value, label = '직접', active = false, compact = false, onchange }: Props = $props();

  let open = $state(false);
  let triggerEl = $state<HTMLButtonElement | null>(null);
  let popoverEl = $state<HTMLDivElement | null>(null);
  let popX = $state(16);
  let popY = $state(16);

  let hue = $state(217);
  let sat = $state(0.76);
  let val = $state(0.96);
  let hexInput = $state('#3B82F6');

  function hexToHsv(rawHex: string): [number, number, number] {
    const clean = /^#?([0-9a-fA-F]{6})$/.exec(rawHex.trim());
    if (!clean) return [217, 0.76, 0.96];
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
    const [h, s, v] = hexToHsv(value);
    hue = h;
    sat = s;
    val = v;
    hexInput = value.toUpperCase();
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
        ev.stopPropagation();
        open = false;
      }
    };

    window.addEventListener('pointerdown', handlePointerDown, true);
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown, true);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  });

  async function toggleOpen(): Promise<void> {
    if (open) {
      open = false;
      return;
    }
    if (triggerEl) {
      const rect = triggerEl.getBoundingClientRect();
      const popW = 220;
      const popH = 204;
      popX = Math.max(10, Math.min(window.innerWidth - popW - 10, rect.right - popW));
      popY =
        rect.bottom + popH + 10 <= window.innerHeight
          ? rect.bottom + 6
          : Math.max(10, rect.top - popH - 6);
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
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    updateFromSvPointer(e, el);

    const onMove = (ev: PointerEvent) => updateFromSvPointer(ev, el);
    const onUp = () => {
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onUp);
    };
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
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    updateFromHuePointer(e, el);

    const onMove = (ev: PointerEvent) => updateFromHuePointer(ev, el);
    const onUp = () => {
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onUp);
    };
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
    class="glass-color-popover"
    style={`left: ${popX}px; top: ${popY}px;`}
    in:popoverIn
    out:popoverOut
    role="dialog"
    tabindex="-1"
    aria-label="색상 선택"
    onclick={(e) => e.stopPropagation()}
    onkeydown={(e) => e.stopPropagation()}
  >
    <div
      class="sv-pad"
      style={`background: linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(${hue}, 100%, 50%));`}
      role="slider"
      tabindex="0"
      aria-label="채도 및 명도"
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
      aria-label="색상"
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
        class="hex-input"
        maxlength="7"
        spellcheck="false"
        value={hexInput}
        oninput={(e) => handleHexInput((e.currentTarget as HTMLInputElement).value)}
      />
    </div>
  </div>
{/if}

<style>
  .color-trigger {
    height: 30px;
    padding: 0 11px 0 8px;
    border-radius: 8px;
    border: none;
    background: var(--chip-bg);
    color: var(--ink-2);
    font-size: 12px;
    font-weight: 500;
    display: inline-flex;
    align-items: center;
    gap: 7px;
    cursor: pointer;
    transition:
      background 120ms ease,
      color 120ms ease,
      transform 220ms var(--ease-spring);
  }

  .color-trigger.compact {
    height: 26px;
    padding: 0 9px 0 7px;
    border-radius: 7px;
    font-size: 11px;
    gap: 6px;
  }

  .color-trigger:hover {
    color: var(--ink-1);
    background: var(--tile-hover);
  }

  .color-trigger.active {
    background: var(--chip-active);
    color: var(--ink-1);
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.08);
  }

  .color-trigger:active {
    transform: scale(0.95);
    transition: transform 55ms var(--ease-press);
  }

  .color-dot {
    width: 14px;
    height: 14px;
    border-radius: 999px;
    border: 1px solid rgba(255, 255, 255, 0.45);
    box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.12);
    flex-shrink: 0;
  }

  .glass-color-popover {
    position: fixed;
    z-index: 900;
    width: 220px;
    padding: 10px;
    border-radius: 14px;
    background: var(--modal-bg);
    backdrop-filter: blur(28px) saturate(140%);
    border: 1px solid var(--modal-border);
    box-shadow: var(--modal-shadow);
    display: flex;
    flex-direction: column;
    gap: 10px;
    will-change: transform, opacity;
  }

  .sv-pad {
    position: relative;
    width: 100%;
    height: 120px;
    border-radius: 9px;
    cursor: crosshair;
    touch-action: none;
    box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.14);
  }

  .sv-thumb {
    position: absolute;
    width: 13px;
    height: 13px;
    border-radius: 999px;
    border: 2px solid #ffffff;
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.45);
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
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.4);
    transform: translate(-50%, -50%);
    pointer-events: none;
  }

  .hex-row {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .hex-preview {
    width: 24px;
    height: 24px;
    border-radius: 7px;
    border: 1px solid rgba(255, 255, 255, 0.2);
    flex-shrink: 0;
  }

  .hex-input {
    flex: 1;
    height: 26px;
    padding: 0 8px;
    border-radius: 7px;
    border: 1px solid var(--stage-border);
    background: var(--chip-bg);
    color: var(--ink-1);
    font-size: 12px;
    font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
    outline: none;
  }

  .hex-input:focus {
    border-color: var(--accent);
  }
</style>
