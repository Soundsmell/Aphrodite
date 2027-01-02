<script lang="ts" generics="T extends string | number | null">
  import { tick } from 'svelte';
  import { Check, ChevronDown } from 'lucide-svelte';
  import { popoverIn, popoverOut } from '../transitions/spring';

  interface SelectOption<V> {
    value: V;
    label: string;
  }

  interface Props {
    options: Array<SelectOption<T>>;
    value: T;
    ariaLabel?: string;
    onchange: (val: T) => void;
    compact?: boolean;
    disabled?: boolean;
    placeholder?: string;
  }

  let {
    options,
    value,
    ariaLabel,
    onchange,
    compact = false,
    disabled = false,
    placeholder = '선택'
  }: Props = $props();

  const uid = $props.id();
  const listboxId = `${uid}-listbox`;

  let open = $state(false);
  let highlightedIndex = $state(-1);
  let placedAbove = $state(false);
  let triggerEl = $state<HTMLButtonElement | null>(null);
  let menuEl = $state<HTMLDivElement | null>(null);
  let optionEls = $state<(HTMLButtonElement | undefined)[]>([]);

  let menuLeft = $state(8);
  let menuTop = $state(8);
  let menuMinWidth = $state(132);
  let menuMaxHeight = $state(240);

  const selectedIndex = $derived(options.findIndex((opt) => opt.value === value));
  const selectedLabel = $derived(
    selectedIndex >= 0 ? options[selectedIndex].label : placeholder
  );
  const popOrigin = $derived(placedAbove ? 'bottom center' : 'top center');

  function optionKey(optValue: T, idx: number): string {
    if (optValue === null) return `__null__:${idx}`;
    return `${typeof optValue}:${String(optValue)}`;
  }

  function computeMenuPosition(measuredHeight?: number, measuredWidth?: number): void {
    if (!triggerEl) return;
    const rect = triggerEl.getBoundingClientRect();
    const margin = 8;
    const gap = 5;
    const rowH = compact ? 27 : 29;
    const estHeight = measuredHeight ?? Math.min(256, Math.max(40, options.length * rowH + 10));
    const spaceBelow = window.innerHeight - rect.bottom - margin - gap;
    const spaceAbove = rect.top - margin - gap;

    const flipUp = spaceBelow < estHeight && spaceAbove > spaceBelow;
    placedAbove = flipUp;

    const availableHeight = Math.max(96, Math.min(256, flipUp ? spaceAbove : spaceBelow));
    menuMaxHeight = availableHeight;

    const actualH = Math.min(estHeight, availableHeight);
    menuTop = flipUp
      ? Math.max(margin, rect.top - actualH - gap)
      : Math.min(window.innerHeight - margin - actualH, rect.bottom + gap);

    const minW = Math.max(Math.round(rect.width), 132);
    menuMinWidth = minW;

    const effectiveW = Math.max(minW, measuredWidth ?? minW);
    menuLeft = Math.max(margin, Math.min(window.innerWidth - effectiveW - margin, rect.left));
  }

  function portalToHost(node: HTMLElement) {
    const host = document.querySelector<HTMLElement>('[data-portal-root]') ?? document.body;
    host.appendChild(node);
    return {
      destroy() {
        if (node.parentNode) node.parentNode.removeChild(node);
      }
    };
  }

  function scrollHighlightedIntoView(): void {
    const el = optionEls[highlightedIndex];
    if (!el || !menuEl) return;
    const top = el.offsetTop;
    const bottom = top + el.offsetHeight;
    if (top < menuEl.scrollTop + 4) {
      menuEl.scrollTop = Math.max(0, top - 4);
    } else if (bottom > menuEl.scrollTop + menuEl.clientHeight - 4) {
      menuEl.scrollTop = bottom - menuEl.clientHeight + 4;
    }
  }

  async function openMenu(initialIndex?: number): Promise<void> {
    if (disabled || options.length === 0) return;
    highlightedIndex =
      initialIndex !== undefined
        ? initialIndex
        : selectedIndex >= 0
          ? selectedIndex
          : 0;
    computeMenuPosition();
    open = true;
    await tick();
    if (menuEl) {
      const box = menuEl.getBoundingClientRect();
      computeMenuPosition(box.height, box.width);
      scrollHighlightedIntoView();
    }
  }

  function closeMenu(restoreFocus = false): void {
    if (!open) return;
    open = false;
    highlightedIndex = -1;
    if (restoreFocus) {
      triggerEl?.focus();
    }
  }

  function selectIndex(idx: number): void {
    const opt = options[idx];
    if (!opt) return;
    closeMenu(true);
    if (opt.value !== value) {
      onchange(opt.value);
    }
  }

  function toggleMenu(): void {
    if (open) {
      closeMenu(false);
    } else {
      void openMenu();
    }
  }

  function moveHighlight(delta: number): void {
    if (options.length === 0) return;
    if (highlightedIndex < 0) {
      highlightedIndex = delta > 0 ? 0 : options.length - 1;
    } else {
      highlightedIndex = (highlightedIndex + delta + options.length) % options.length;
    }
    scrollHighlightedIntoView();
  }

  function handleKeyDown(e: KeyboardEvent): void {
    if (disabled) return;

    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        void openMenu(selectedIndex >= 0 ? selectedIndex : 0);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        void openMenu(selectedIndex >= 0 ? selectedIndex : Math.max(0, options.length - 1));
      }
      return;
    }

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        moveHighlight(1);
        break;
      case 'ArrowUp':
        e.preventDefault();
        moveHighlight(-1);
        break;
      case 'Home':
        e.preventDefault();
        highlightedIndex = 0;
        scrollHighlightedIntoView();
        break;
      case 'End':
        e.preventDefault();
        highlightedIndex = Math.max(0, options.length - 1);
        scrollHighlightedIntoView();
        break;
      case 'Enter':
      case ' ':
        e.preventDefault();
        if (highlightedIndex >= 0) {
          selectIndex(highlightedIndex);
        } else {
          closeMenu(true);
        }
        break;
      case 'Escape':
        e.preventDefault();
        e.stopPropagation();
        closeMenu(true);
        break;
      case 'Tab':
        closeMenu(false);
        break;
    }
  }

  $effect(() => {
    if (!open) return;

    const handlePointerDown = (ev: PointerEvent) => {
      const target = ev.target as Node | null;
      if (menuEl?.contains(target) || triggerEl?.contains(target)) return;
      closeMenu(false);
    };

    const handleWindowKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        closeMenu(true);
      }
    };

    const handleViewportChange = (ev: Event) => {
      if (ev.type === 'scroll' && menuEl && ev.target instanceof Node && menuEl.contains(ev.target)) {
        return;
      }
      closeMenu(false);
    };

    window.addEventListener('pointerdown', handlePointerDown, true);
    window.addEventListener('keydown', handleWindowKeyDown, true);
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('scroll', handleViewportChange, true);

    return () => {
      window.removeEventListener('pointerdown', handlePointerDown, true);
      window.removeEventListener('keydown', handleWindowKeyDown, true);
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('scroll', handleViewportChange, true);
    };
  });
</script>

<button
  bind:this={triggerEl}
  type="button"
  class="glass-select-trigger"
  class:compact
  class:open
  role="combobox"
  aria-haspopup="listbox"
  aria-expanded={open}
  aria-controls={open ? listboxId : undefined}
  aria-activedescendant={open && highlightedIndex >= 0 ? `${uid}-opt-${highlightedIndex}` : undefined}
  aria-label={ariaLabel}
  {disabled}
  onclick={toggleMenu}
  onkeydown={handleKeyDown}
>
  <span class="glass-select-label">{selectedLabel}</span>
  <span class="glass-select-chevron" class:open aria-hidden="true">
    <ChevronDown size={13} strokeWidth={1.85} />
  </span>
</button>

{#if open}
  <div
    bind:this={menuEl}
    use:portalToHost
    id={listboxId}
    class="glass-select-menu thin-scroll"
    class:compact
    role="listbox"
    aria-label={ariaLabel}
    tabindex="-1"
    style={`left: ${menuLeft}px; top: ${menuTop}px; min-width: ${menuMinWidth}px; max-height: ${menuMaxHeight}px;`}
    in:popoverIn={{ origin: popOrigin }}
    out:popoverOut={{ origin: popOrigin }}
    onpointerdown={(e) => e.stopPropagation()}
    onclick={(e) => e.stopPropagation()}
    onkeydown={handleKeyDown}
  >
    {#each options as opt, index (optionKey(opt.value, index))}
      {@const isSelected = opt.value === value}
      {@const isHighlighted = index === highlightedIndex}
      <button
        bind:this={optionEls[index]}
        id={`${uid}-opt-${index}`}
        type="button"
        role="option"
        aria-selected={isSelected}
        tabindex="-1"
        class="glass-select-option"
        class:selected={isSelected}
        class:highlighted={isHighlighted}
        onpointerenter={() => (highlightedIndex = index)}
        onclick={() => selectIndex(index)}
      >
        <span class="glass-select-option-label">{opt.label}</span>
        {#if isSelected}
          <span class="glass-select-check" aria-hidden="true">
            <Check size={13} strokeWidth={2.1} />
          </span>
        {/if}
      </button>
    {/each}
  </div>
{/if}

<style>
  .glass-select-trigger {
    height: calc(var(--control-h, 28px) + 2px);
    min-width: 108px;
    max-width: 100%;
    padding: 0 9px 0 11px;
    border-radius: var(--radius-control, 9px);
    border: 1px solid var(--control-border);
    background: var(--control-bg);
    color: var(--ink-1);
    font-size: 12.5px;
    font-weight: 500;
    font-variant-numeric: tabular-nums;
    display: inline-flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    cursor: pointer;
    outline: none;
    text-align: left;
    transition:
      background 120ms var(--ease-apple),
      border-color 120ms var(--ease-apple),
      box-shadow 140ms var(--ease-apple),
      transform 160ms var(--ease-spring);
  }

  .glass-select-trigger.compact {
    height: 26px;
    min-width: 92px;
    padding: 0 7px 0 9px;
    font-size: 11.5px;
    gap: 6px;
  }

  .glass-select-trigger:hover:not(:disabled) {
    background: var(--control-hover);
  }

  .glass-select-trigger.open,
  .glass-select-trigger:focus-visible {
    background: var(--control-hover);
    border-color: var(--accent-border);
    box-shadow: 0 0 0 2.5px var(--accent-ring);
    outline: none;
  }

  .glass-select-trigger:active:not(:disabled) {
    transform: scale(0.98);
    transition-duration: 70ms;
  }

  .glass-select-trigger:disabled {
    opacity: 0.36;
    cursor: default;
  }

  .glass-select-label {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .glass-select-chevron {
    color: var(--ink-2);
    display: grid;
    place-items: center;
    flex-shrink: 0;
    transition:
      transform 180ms var(--ease-apple),
      color 120ms var(--ease-apple);
  }

  .glass-select-trigger:hover:not(:disabled) .glass-select-chevron,
  .glass-select-chevron.open {
    color: var(--ink-1);
  }

  .glass-select-chevron.open {
    transform: rotate(180deg);
  }

  .glass-select-menu {
    position: fixed;
    z-index: 950;
    pointer-events: auto;
    max-width: min(320px, calc(100vw - 16px));
    padding: 5px;
    border-radius: 12px;
    background: var(--modal-canvas-bg);
    backdrop-filter: var(--sheet-blur);
    border: 1px solid var(--control-border);
    box-shadow: var(--sheet-shadow);
    display: flex;
    flex-direction: column;
    gap: 2px;
    overflow-y: auto;
    outline: none;
    will-change: transform, opacity;
  }

  .glass-select-option {
    width: 100%;
    min-height: 30px;
    padding: 5px 9px;
    border: none;
    border-radius: 8px;
    background: transparent;
    color: var(--ink-2);
    font-size: 12.5px;
    font-weight: 450;
    font-variant-numeric: tabular-nums;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    text-align: left;
    cursor: pointer;
    flex-shrink: 0;
    transition:
      background 100ms var(--ease-apple),
      color 100ms var(--ease-apple);
  }

  .glass-select-menu.compact .glass-select-option {
    min-height: 26px;
    padding: 4px 8px;
    font-size: 11.5px;
  }

  .glass-select-option.highlighted {
    background: var(--fill-2);
    color: var(--ink-1);
  }

  .glass-select-option.selected {
    background: var(--accent-soft);
    color: var(--ink-1);
    font-weight: 550;
  }

  .glass-select-option.selected.highlighted {
    background: color-mix(in srgb, var(--accent) 26%, transparent);
  }

  .glass-select-option-label {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .glass-select-check {
    color: var(--accent);
    display: grid;
    place-items: center;
    flex-shrink: 0;
  }
</style>
