<script lang="ts">
  import { extractDisplayDomain } from '@shared/utils/url';

  interface Props {
    src?: string;
    url?: string;
    title?: string;
    size?: number;
    plain?: boolean;
  }

  let { src = '', url = '', title = '', size = 16, plain = false }: Props = $props();
  let imgFailed = $state(false);

  $effect(() => {
    void src;
    imgFailed = false;
  });

  const domain = $derived(extractDisplayDomain(url).domain.toLowerCase());
  const letter = $derived((domain || title || 'A').slice(0, 1).toUpperCase());
  const radius = $derived(
    size >= 24 ? 8 : size >= 22 ? 7 : size >= 18 ? 6 : Math.max(4, Math.round(size * 0.28))
  );
</script>

{#if src && !imgFailed}
  <img
    {src}
    alt=""
    width={size}
    height={size}
    decoding="async"
    class="favicon-img"
    style={`width: ${size}px; height: ${size}px; border-radius: ${radius}px;`}
    onerror={() => (imgFailed = true)}
  />
{:else}
  <span
    class="fallback-badge tabular-nums"
    class:plain
    style={`width: ${size}px; height: ${size}px; border-radius: ${radius}px; font-size: ${Math.max(9, Math.round(size * 0.56))}px;`}
  >
    {letter}
  </span>
{/if}

<style>
  .favicon-img {
    object-fit: cover;
    background: transparent;
    display: block;
    flex-shrink: 0;
  }

  .fallback-badge {
    background: var(--fill-1);
    color: var(--ink-2);
    border: none;
    box-shadow: none;
    font-family: var(--font-display);
    font-weight: 600;
    display: grid;
    place-items: center;
    flex-shrink: 0;
    line-height: 1;
  }

  .fallback-badge.plain {
    background: transparent;
    color: rgba(245, 245, 247, 0.92);
    font-weight: 650;
    border: none;
    box-shadow: none;
  }

  :global([data-theme='light-vibrancy']) .fallback-badge.plain,
  :global([data-theme='light-solid']) .fallback-badge.plain {
    color: rgba(29, 29, 31, 0.88);
  }
</style>
