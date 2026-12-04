/// <reference types="svelte" />
/// <reference types="vite/client" />

import type { AphroditeAPI } from '@shared/ipc/channels';

declare global {
  interface Window {
    aphrodite: AphroditeAPI;
  }
}

export {};
