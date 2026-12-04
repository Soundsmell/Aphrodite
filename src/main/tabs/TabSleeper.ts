import type { LocalStateStore } from '../storage/LocalStateStore';

export class TabSleeper {
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly stateStore: LocalStateStore,
    private readonly onSweep: (maxIdleMs: number) => void
  ) {}

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      const settings = this.stateStore.getSettings();
      if (!settings.tabSleepEnabled) return;
      const maxIdleMs = Math.max(1, settings.tabSleepMinutes) * 60_000;
      this.onSweep(maxIdleMs);
    }, 30_000);
  }

  dispose(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
