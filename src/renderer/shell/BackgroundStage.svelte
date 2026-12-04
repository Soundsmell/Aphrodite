<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import type { BackgroundConfig } from '@shared/types/theme';
  import { watchReducedMotion } from '../utils/motion';

  interface Props {
    background: BackgroundConfig;
    paused: boolean;
    effectiveDark: boolean;
  }

  let { background, paused, effectiveDark }: Props = $props();

  let docHidden = $state(false);
  let reducedMotion = $state(false);
  let videoEl = $state<HTMLVideoElement | null>(null);
  let canvasEl = $state<HTMLCanvasElement | null>(null);

  const shouldPauseGpu = $derived(paused || docHidden || reducedMotion);

  const mediaUrl = $derived(
    background.mediaPath
      ? `aphrodite-media://wallpaper/current?v=${encodeURIComponent(background.mediaPath)}`
      : ''
  );

  const meshGradientStyle = $derived.by(() => {
    const { color1, color2, color3, angle } = background.mesh;
    return [
      `opacity: ${background.opacity}`,
      `background-image: radial-gradient(circle at 18% 22%, ${color1}cc 0%, transparent 56%), radial-gradient(circle at 82% 28%, ${color2}bf 0%, transparent 58%), radial-gradient(circle at 52% 84%, ${color3}b8 0%, transparent 62%), linear-gradient(${angle}deg, ${color1}55, ${color2}44, ${color3}55)`
    ].join('; ');
  });

  const mediaStyle = $derived(
    `opacity: ${background.opacity}; filter: blur(${background.blurPx}px); transform: scale(${background.blurPx > 0 ? 1.04 : 1});`
  );

  onMount(() => {
    const syncVisibility = () => {
      docHidden = document.visibilityState === 'hidden';
    };
    syncVisibility();
    document.addEventListener('visibilitychange', syncVisibility);
    const unwatchMotion = watchReducedMotion((reduced) => {
      reducedMotion = reduced;
    });
    return () => {
      document.removeEventListener('visibilitychange', syncVisibility);
      unwatchMotion();
    };
  });

  // Zero-Waste GPU video control: pause decoding immediately on blur / minimize / fullscreen
  $effect(() => {
    const el = videoEl;
    if (!el || background.type !== 'video' || !mediaUrl) return;
    if (shouldPauseGpu) {
      el.pause();
    } else {
      void el.play().catch(() => {});
    }
  });

  // Zero-Waste GPU WebGL Aurora shader: completely stops rAF loop when paused without losing context
  let auroraSync: (() => void) | null = null;

  $effect(() => {
    const canvas = canvasEl;
    const isAurora = background.type === 'aurora';
    if (!canvas || !isAurora) {
      auroraSync = null;
      return;
    }

    return untrack(() => {
      const gl = canvas.getContext('webgl', {
        alpha: true,
        antialias: false,
        depth: false,
        stencil: false,
        preserveDrawingBuffer: false,
        powerPreference: 'low-power'
      });
      if (!gl) return;

      const vertSrc = `
        attribute vec2 a_pos;
        varying vec2 v_uv;
        void main() {
          v_uv = a_pos * 0.5 + 0.5;
          gl_Position = vec4(a_pos, 0.0, 1.0);
        }
      `;

      const fragSrc = `
        precision mediump float;
        varying vec2 v_uv;
        uniform float u_time;
        uniform float u_dark;

        void main() {
          vec2 uv = v_uv;
          float t = u_time;
          float w1 = sin(uv.x * 3.1 + t * 0.65 + cos(uv.y * 2.2 - t * 0.35));
          float w2 = cos(uv.y * 2.7 - t * 0.5 + sin(uv.x * 2.4 + t * 0.42));
          float w3 = sin((uv.x + uv.y) * 2.5 + t * 0.32);

          float b1 = smoothstep(-0.35, 0.95, w1 * 0.6 + w2 * 0.4);
          float b2 = smoothstep(-0.25, 0.95, w2 * 0.55 + w3 * 0.45);
          float b3 = smoothstep(-0.2, 0.95, w3 * 0.65 - w1 * 0.35);

          vec3 darkC1 = vec3(0.14, 0.42, 0.72);
          vec3 darkC2 = vec3(0.32, 0.25, 0.68);
          vec3 darkC3 = vec3(0.10, 0.56, 0.64);

          vec3 lightC1 = vec3(0.45, 0.70, 0.96);
          vec3 lightC2 = vec3(0.64, 0.58, 0.95);
          vec3 lightC3 = vec3(0.42, 0.82, 0.88);

          vec3 c1 = mix(lightC1, darkC1, u_dark);
          vec3 c2 = mix(lightC2, darkC2, u_dark);
          vec3 c3 = mix(lightC3, darkC3, u_dark);

          vec3 col = c1 * b1 * 0.58 + c2 * b2 * 0.52 + c3 * b3 * 0.45;
          float alpha = clamp((b1 + b2 + b3) * 0.36, 0.0, 0.9);
          gl_FragColor = vec4(col, alpha);
        }
      `;

      const compileShader = (type: number, src: string): WebGLShader | null => {
        const shader = gl.createShader(type);
        if (!shader) return null;
        gl.shaderSource(shader, src);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
          gl.deleteShader(shader);
          return null;
        }
        return shader;
      };

      const vs = compileShader(gl.VERTEX_SHADER, vertSrc);
      const fs = compileShader(gl.FRAGMENT_SHADER, fragSrc);
      const program = gl.createProgram();
      if (!vs || !fs || !program) {
        if (vs) gl.deleteShader(vs);
        if (fs) gl.deleteShader(fs);
        if (program) gl.deleteProgram(program);
        return;
      }

      gl.attachShader(program, vs);
      gl.attachShader(program, fs);
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        gl.deleteProgram(program);
        gl.deleteShader(vs);
        gl.deleteShader(fs);
        return;
      }

      gl.useProgram(program);
      const buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(
        gl.ARRAY_BUFFER,
        new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
        gl.STATIC_DRAW
      );

      const posLoc = gl.getAttribLocation(program, 'a_pos');
      gl.enableVertexAttribArray(posLoc);
      gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

      const timeLoc = gl.getUniformLocation(program, 'u_time');
      const darkLoc = gl.getUniformLocation(program, 'u_dark');

      const resize = () => {
        const rect = canvas.getBoundingClientRect();
        const scale = Math.min(1, Math.max(0.5, window.devicePixelRatio * 0.5));
        const w = Math.max(1, Math.round(rect.width * scale));
        const h = Math.max(1, Math.round(rect.height * scale));
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
        }
        gl.viewport(0, 0, w, h);
      };

      const ro = new ResizeObserver(resize);
      ro.observe(canvas);
      resize();

      let rafId = 0;
      let elapsed = 0;
      let lastTs = performance.now();
      let lastDraw = 0;

      const drawFrame = (nowTs: number, advanceTime = true) => {
        if (advanceTime) {
          const dt = Math.min(0.05, Math.max(0, (nowTs - lastTs) / 1000));
          elapsed += dt * background.auroraSpeed;
        }
        lastTs = nowTs;

        gl.uniform1f(timeLoc, elapsed);
        gl.uniform1f(darkLoc, effectiveDark ? 1 : 0);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
      };

      const redrawStatic = () => {
        drawFrame(performance.now(), false);
      };

      const resizeWithRedraw = () => {
        resize();
        if (shouldPauseGpu) redrawStatic();
      };

      ro.disconnect();
      const roStatic = new ResizeObserver(resizeWithRedraw);
      roStatic.observe(canvas);
      resize();

      const loop = (nowTs: number) => {
        if (shouldPauseGpu) {
          rafId = 0;
          return;
        }
        if (nowTs - lastDraw < 33) {
          rafId = requestAnimationFrame(loop);
          return;
        }
        drawFrame(nowTs);
        lastDraw = nowTs;
        rafId = requestAnimationFrame(loop);
      };

      auroraSync = () => {
        if (shouldPauseGpu) {
          if (rafId) {
            cancelAnimationFrame(rafId);
            rafId = 0;
          }
          redrawStatic();
          return;
        }
        if (!rafId) {
          lastTs = performance.now();
          drawFrame(lastTs);
          rafId = requestAnimationFrame(loop);
        }
      };

      drawFrame(lastTs);
      auroraSync();

      return () => {
        auroraSync = null;
        if (rafId) cancelAnimationFrame(rafId);
        roStatic.disconnect();
        gl.deleteBuffer(buffer);
        gl.deleteProgram(program);
        gl.deleteShader(vs);
        gl.deleteShader(fs);
      };
    });
  });

  $effect(() => {
    void shouldPauseGpu;
    void effectiveDark;
    void background.auroraSpeed;
    auroraSync?.();
  });
</script>

<div class="background-stage" aria-hidden="true">
  {#if background.type === 'mesh'}
    <div class="bg-mesh" style={meshGradientStyle}></div>
  {:else if background.type === 'image' && mediaUrl}
    <img class="bg-media" src={mediaUrl} alt="" style={mediaStyle} />
  {:else if background.type === 'video' && mediaUrl}
    <video
      bind:this={videoEl}
      class="bg-media"
      src={mediaUrl}
      muted
      loop
      playsinline
      preload="metadata"
      style={mediaStyle}
    ></video>
  {:else if background.type === 'aurora'}
    <canvas
      bind:this={canvasEl}
      class="bg-aurora"
      style={`opacity: ${background.opacity};`}
    ></canvas>
  {/if}
</div>

<style>
  .background-stage {
    position: absolute;
    inset: 0;
    z-index: 0;
    pointer-events: none;
    overflow: hidden;
  }

  .bg-mesh,
  .bg-media,
  .bg-aurora {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    transition: opacity 280ms ease;
  }

  .bg-media {
    object-fit: cover;
  }
</style>
