import type { TransitionConfig } from 'svelte/transition';

/**
 * Initial-velocity impulse spring curve inspired by HyperOS 2 / ColorOS 15.
 * Non-zero launch velocity v0 gives instant frame-1 response (no ease-in lag),
 * gentle ~3.8% elastic overshoot, and crisp settle in ~260ms.
 */
export function createSpringEasing(zeta = 0.72, omega = 18, v0 = 14): (t: number) => number {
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

const springImpulse = createSpringEasing(0.72, 18, 14);
const springSnappy = createSpringEasing(0.7, 19, 15);

function cubicOut(t: number): number {
  const f = 1 - t;
  return 1 - f * f * f;
}

function motionDuration(duration: number, node?: Element): number {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const animationsDisabled = Boolean(node?.closest?.('[data-animations="off"]'));
  return reduced || animationsDisabled || document.hidden ? 0 : duration;
}

function opacityRampIn(t: number, cutoff = 0.3): number {
  if (t >= cutoff) return 1;
  return cubicOut(Math.max(0, t / cutoff));
}

export function backdropFade(
  node: Element,
  { duration = 130 }: { duration?: number } = {}
): TransitionConfig {
  return {
    duration: motionDuration(duration, node),
    css: (t) => `opacity: ${cubicOut(t)};`
  };
}

export function commandIn(node: Element): TransitionConfig {
  return {
    duration: motionDuration(260, node),
    css: (t) => {
      const s = springImpulse(t);
      const o = opacityRampIn(t, 0.28);
      const y = (1 - s) * -14;
      const scale = 0.93 + 0.07 * s;
      return `opacity: ${o}; transform: translate(-50%, ${y}px) scale(${scale});`;
    }
  };
}

export function commandOut(node: Element): TransitionConfig {
  return {
    duration: motionDuration(120, node),
    css: (t) => {
      const e = cubicOut(t);
      const y = (1 - e) * -10;
      const scale = 0.95 + 0.05 * e;
      return `opacity: ${e}; transform: translate(-50%, ${y}px) scale(${scale});`;
    }
  };
}

export function popoverIn(node: Element): TransitionConfig {
  return {
    duration: motionDuration(260, node),
    css: (t) => {
      const s = springSnappy(t);
      const o = opacityRampIn(t, 0.28);
      const y = (1 - s) * -8;
      const scale = 0.88 + 0.12 * s;
      return `opacity: ${o}; transform-origin: top right; transform: translateY(${y}px) scale(${scale});`;
    }
  };
}

export function popoverOut(node: Element): TransitionConfig {
  return {
    duration: motionDuration(120, node),
    css: (t) => {
      const e = cubicOut(t);
      const y = (1 - e) * -5;
      const scale = 0.92 + 0.08 * e;
      return `opacity: ${e}; transform-origin: top right; transform: translateY(${y}px) scale(${scale});`;
    }
  };
}

export function drawerIn(node: Element): TransitionConfig {
  return {
    duration: motionDuration(280, node),
    css: (t) => {
      const s = springImpulse(t);
      const o = opacityRampIn(t, 0.25);
      const x = (1 - s) * -104;
      const sx = 0.96 + 0.04 * s;
      return `opacity: ${o}; transform-origin: left center; transform: translateX(${x}%) scaleX(${sx});`;
    }
  };
}

export function drawerOut(node: Element): TransitionConfig {
  return {
    duration: motionDuration(120, node),
    css: (t) => {
      const e = cubicOut(t);
      const x = (1 - e) * -104;
      return `opacity: ${e}; transform-origin: left center; transform: translateX(${x}%);`;
    }
  };
}

export function tabRowTransition(node: Element): TransitionConfig {
  return {
    duration: motionDuration(180, node),
    css: (t) => {
      const s = springImpulse(t);
      const o = opacityRampIn(t, 0.34);
      const x = (1 - s) * -10;
      const scale = 0.96 + 0.04 * s;
      return `
        opacity: ${o};
        transform-origin: left center;
        transform: translateX(${x}px) scale(${scale});
      `;
    }
  };
}
