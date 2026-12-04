import type { AnimationPreset } from '../types/settings';

export const MOTION_PRESETS = {
  gentle: {
    stiffness: 0.3,
    damping: 0.82,
    nativeStiffness: 340,
    nativeDamping: 30,
    easing: 'linear(0, 0.3 5%, 0.64 12%, 0.86 22%, 0.975 34%, 1.014 46%, 1.004 62%, 1)'
  },
  balanced: {
    stiffness: 0.4,
    damping: 0.8,
    nativeStiffness: 460,
    nativeDamping: 32,
    easing: 'linear(0, 0.58 8%, 0.89 16%, 1.026 26%, 1.018 40%, 1.003 58%, 1)'
  },
  snappy: {
    stiffness: 0.52,
    damping: 0.78,
    nativeStiffness: 620,
    nativeDamping: 34,
    easing: 'linear(0, 0.7 10%, 0.97 22%, 1.014 34%, 1 52%)'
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
