import type { AnimationPreset } from '@shared/types/settings';

/**
 * Apple damped spring presets (zero wobble, buttery 120Hz settle).
 */
export const MOTION_PRESETS = {
  gentle: {
    stiffness: 0.24,
    damping: 0.9,
    nativeStiffness: 280,
    nativeDamping: 32,
    easing: 'linear(0, 0.42 12%, 0.74 26%, 0.92 44%, 0.992 64%, 1)'
  },
  balanced: {
    stiffness: 0.34,
    damping: 0.88,
    nativeStiffness: 380,
    nativeDamping: 36,
    easing: 'linear(0, 0.56 12%, 0.84 26%, 0.96 42%, 1.004 60%, 1)'
  },
  snappy: {
    stiffness: 0.46,
    damping: 0.86,
    nativeStiffness: 500,
    nativeDamping: 40,
    easing: 'linear(0, 0.64 10%, 0.89 22%, 0.985 38%, 1.002 56%, 1)'
  }
} as const satisfies Record<
  AnimationPreset,
  {
    stiffness: number;
    damping: number;
    nativeStiffness: number;
    nativeDamping: number;
    easing: string;
  }
>;

export function watchReducedMotion(onChange: (reduced: boolean) => void): () => void {
  const query = window.matchMedia('(prefers-reduced-motion: reduce)');
  const sync = () => onChange(query.matches);
  sync();
  query.addEventListener('change', sync);
  return () => query.removeEventListener('change', sync);
}

export function isMotionReduced(node?: Element | null): boolean {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const animationsDisabled = Boolean(node?.closest?.('[data-animations="off"]'));
  return reduced || animationsDisabled || document.hidden;
}
