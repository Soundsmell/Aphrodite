<script lang="ts">
  import { extractDisplayDomain } from '@shared/utils/url';

  interface Props {
    src?: string;
    url?: string;
    title?: string;
    size?: number;
  }

  let { src = '', url = '', title = '', size = 16 }: Props = $props();
  let imgFailed = $state(false);

  $effect(() => {
    void src;
    imgFailed = false;
  });

  const domain = $derived(extractDisplayDomain(url).domain.toLowerCase());
  const letter = $derived((domain || title || 'A').slice(0, 1).toUpperCase());
</script>

{#if src && !imgFailed}
  <img
    {src}
    alt=""
    width={size}
    height={size}
    class="favicon-img"
    style={`width: ${size}px; height: ${size}px;`}
    onerror={() => (imgFailed = true)}
  />
{:else}
  <span
    class="fallback-badge"
    style={`width: ${size}px; height: ${size}px; font-size: ${Math.max(9, Math.round(size * 0.56))}px;`}
  >
    {letter}
  </span>
{/if}

<style>
  .favicon-img {
    border-radius: 4px;
    object-fit: contain;
    display: block;
    flex-shrink: 0;
  }

  .fallback-badge {
    border-radius: 4px;
    background: var(--chip-bg);
    color: var(--ink-2);
    font-weight: 500;
    display: grid;
    place-items: center;
    flex-shrink: 0;
    line-height: 1;
  }
</style>
