import type { TransitionConfig } from 'svelte/transition';

/**
 * Smooth, zero-wobble Apple damped spring curve.
 * GPU-only transform + opacity transitions tuned for 120Hz.
 */
export function createSpringEasing(zeta = 0.9, omega = 18, v0 = 0): (t: number) => number {
  if (zeta >= 1) {
    const raw = (t: number): number => {
      if (t <= 0) return 0;
      const decay = Math.exp(-omega * t);
      return 1 - decay * (1 + (omega - v0) * t);
    };
    const endVal = raw(1) || 1;
    return (t: number): number => {
      if (t <= 0) return 0;
      if (t >= 1) return 1;
      return raw(t) / endVal;
    };
  }
  const omegaD = omega * Math.sqrt(Math.max(0.0001, 1 - zeta * zeta));
  const raw = (t: number): number => {
    if (t <= 0) return 0;
    const decay = Math.exp(-zeta * omega * t);
    return (
      1 -
      decay * (Math.cos(omegaD * t) + ((zeta * omega - v0) / omegaD) * Math.sin(omegaD * t))
    );
  };
  const endVal = raw(1) || 1;
  return (t: number): number => {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    return raw(t) / endVal;
  };
}

const springApple = createSpringEasing(0.88, 15, 4);
const springSnappy = createSpringEasing(0.92, 20, 7);
const springIsland = createSpringEasing(0.91, 19, 8);

function easeOutApple(t: number): number {
  const f = 1 - t;
  return 1 - f * f * f;
}

function easeInOutSoft(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

function motionDuration(duration: number, node?: Element): number {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const animationsDisabled = Boolean(node?.closest?.('[data-animations="off"]'));
  return reduced || animationsDisabled || document.hidden ? 0 : duration;
}

function opacityRampIn(t: number, cutoff = 0.32): number {
  if (t >= cutoff) return 1;
  return easeOutApple(Math.max(0, t / cutoff));
}

export function backdropFade(
  node: Element,
  { duration = 180 }: { duration?: number } = {}
): TransitionConfig {
  return {
    duration: motionDuration(duration, node),
    css: (t) => `opacity: ${easeOutApple(t)};`
  };
}

export function commandIn(node: Element): TransitionConfig {
  return {
    duration: motionDuration(280, node),
    css: (t) => {
      const s = springApple(t);
      const o = opacityRampIn(t, 0.3);
      const y = (1 - s) * -8;
      const scale = 0.97 + 0.03 * s;
      return `opacity: ${o}; transform: translate3d(-50%, ${y}px, 0) scale(${scale});`;
    }
  };
}

export function commandOut(node: Element): TransitionConfig {
  return {
    duration: motionDuration(180, node),
    css: (t) => {
      const e = easeOutApple(t);
      const y = (1 - e) * -6;
      const scale = 0.975 + 0.025 * e;
      return `opacity: ${e}; transform: translate3d(-50%, ${y}px, 0) scale(${scale});`;
    }
  };
}

export function modalIn(node: Element): TransitionConfig {
  return {
    duration: motionDuration(300, node),
    css: (t) => {
      const s = springApple(t);
      const o = opacityRampIn(t, 0.28);
      const y = (1 - s) * 10;
      const scale = 0.965 + 0.035 * s;
      return `opacity: ${o}; transform: translate3d(0, ${y}px, 0) scale(${scale});`;
    }
  };
}

export function modalOut(node: Element): TransitionConfig {
  return {
    duration: motionDuration(190, node),
    css: (t) => {
      const e = easeOutApple(t);
      const y = (1 - e) * 6;
      const scale = 0.975 + 0.025 * e;
      return `opacity: ${e}; transform: translate3d(0, ${y}px, 0) scale(${scale});`;
    }
  };
}

export function popoverIn(
  node: Element,
  { origin = 'top right' }: { origin?: string } = {}
): TransitionConfig {
  return {
    duration: motionDuration(230, node),
    css: (t) => {
      const s = springSnappy(t);
      const o = opacityRampIn(t, 0.28);
      const y = (1 - s) * -5;
      const scale = 0.955 + 0.045 * s;
      return `opacity: ${o}; transform-origin: ${origin}; transform: translate3d(0, ${y}px, 0) scale(${scale});`;
    }
  };
}

export function popoverOut(
  node: Element,
  { origin = 'top right' }: { origin?: string } = {}
): TransitionConfig {
  return {
    duration: motionDuration(150, node),
    css: (t) => {
      const e = easeOutApple(t);
      const y = (1 - e) * -4;
      const scale = 0.965 + 0.035 * e;
      return `opacity: ${e}; transform-origin: ${origin}; transform: translate3d(0, ${y}px, 0) scale(${scale});`;
    }
  };
}

export function drawerIn(
  node: Element,
  { side = 'left' }: { side?: 'left' | 'right' } = {}
): TransitionConfig {
  const dir = side === 'right' ? 1 : -1;
  const origin = side === 'right' ? 'right center' : 'left center';
  return {
    duration: motionDuration(220, node),
    css: (t) => {
      const s = springApple(t);
      const o = opacityRampIn(t, 0.26);
      const x = (1 - s) * 100 * dir;
      return `opacity: ${o}; transform-origin: ${origin}; transform: translate3d(${x}%, 0, 0);`;
    }
  };
}

export function drawerOut(
  node: Element,
  { side = 'left' }: { side?: 'left' | 'right' } = {}
): TransitionConfig {
  const dir = side === 'right' ? 1 : -1;
  const origin = side === 'right' ? 'right center' : 'left center';
  return {
    duration: motionDuration(130, node),
    css: (t) => {
      const e = easeOutApple(t);
      const x = (1 - e) * 100 * dir;
      return `opacity: ${e}; transform-origin: ${origin}; transform: translate3d(${x}%, 0, 0);`;
    }
  };
}

/**
 * Dynamic Island floating top bar expansion (GPU transform + opacity only).
 */
export function islandExpand(node: Element): TransitionConfig {
  return {
    duration: motionDuration(230, node),
    css: (t) => {
      const s = springIsland(t);
      const o = opacityRampIn(t, 0.24);
      const sx = 0.72 + 0.28 * s;
      const sy = 0.78 + 0.22 * s;
      const y = (1 - s) * -10;
      return `opacity: ${o}; transform-origin: top center; transform: translate3d(0, ${y}px, 0) scale(${sx}, ${sy});`;
    }
  };
}

/**
 * Dynamic Island floating top bar collapse (GPU transform + opacity only).
 */
export function islandCollapse(node: Element): TransitionConfig {
  return {
    duration: motionDuration(145, node),
    css: (t) => {
      const e = easeInOutSoft(t);
      const sx = 0.76 + 0.24 * e;
      const sy = 0.8 + 0.2 * e;
      const y = (1 - e) * -8;
      return `opacity: ${e}; transform-origin: top center; transform: translate3d(0, ${y}px, 0) scale(${sx}, ${sy});`;
    }
  };
}

export function tabRowTransition(node: Element): TransitionConfig {
  return {
    duration: motionDuration(165, node),
    css: (t) => {
      const s = springApple(t);
      const o = opacityRampIn(t, 0.3);
      const x = (1 - s) * -6;
      const scale = 0.985 + 0.015 * s;
      return `opacity: ${o}; transform-origin: left center; transform: translate3d(${x}px, 0, 0) scale(${scale});`;
    }
  };
}
