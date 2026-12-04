import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { shell } from 'electron';
import type { DownloadItemState } from '@shared/types/settings';

const MAX_FINISHED_DOWNLOADS = 30;

interface TrackedDownloadEntry {
  item: DownloadItemState;
  sessionTag: string;
  isIncognito: boolean;
}

export class DownloadManager {
  private readonly attachedSessions = new WeakSet<Electron.Session>();
  private readonly entries = new Map<string, TrackedDownloadEntry>();
  private readonly activeHandles = new Map<string, { sessionTag: string; item: Electron.DownloadItem }>();
  private throttleTimer: NodeJS.Timeout | null = null;

  constructor(private readonly onChange: () => void) {}

  attachToSession(ses: Electron.Session, sessionTag = 'default'): void {
    if (this.attachedSessions.has(ses)) return;
    this.attachedSessions.add(ses);
    const isIncognito = sessionTag !== 'default';

    ses.on('will-download', (_event, item) => {
      const id = `dl-${randomUUID().slice(0, 8)}`;
      const entry: TrackedDownloadEntry = {
        sessionTag,
        isIncognito,
        item: {
          id,
          fileName: item.getFilename() || 'download',
          url: item.getURL(),
          savePath: item.getSavePath() || '',
          receivedBytes: item.getReceivedBytes(),
          totalBytes: item.getTotalBytes(),
          state: 'progressing',
          startedAt: Date.now()
        }
      };

      this.entries.set(id, entry);
      this.activeHandles.set(id, { sessionTag, item });
      this.onChange();

      item.on('updated', () => {
        const cur = this.entries.get(id);
        if (!cur) return;
        cur.item.receivedBytes = item.getReceivedBytes();
        cur.item.totalBytes = item.getTotalBytes();
        cur.item.savePath = item.getSavePath() || cur.item.savePath;
        this.scheduleNotify();
      });

      item.once('done', (_e, state) => {
        this.activeHandles.delete(id);
        const cur = this.entries.get(id);
        if (cur) {
          cur.item.receivedBytes = item.getReceivedBytes();
          cur.item.totalBytes = item.getTotalBytes();
          cur.item.savePath = item.getSavePath() || cur.item.savePath;
          cur.item.state =
            state === 'completed' ? 'completed' : state === 'cancelled' ? 'cancelled' : 'interrupted';
        }
        this.pruneFinished();
        this.onChange();
      });
    });
  }

  private pruneFinished(): void {
    const finished = Array.from(this.entries.entries())
      .filter(([, entry]) => entry.item.state !== 'progressing')
      .sort(([, a], [, b]) => b.item.startedAt - a.item.startedAt);
    for (const [id] of finished.slice(MAX_FINISHED_DOWNLOADS)) {
      this.entries.delete(id);
    }
  }

  getDownloads(sessionTag = 'default'): DownloadItemState[] {
    const scopeIncognito = sessionTag !== 'default';
    return Array.from(this.entries.values())
      .filter((entry) =>
        scopeIncognito ? entry.sessionTag === sessionTag : !entry.isIncognito
      )
      .map((entry) => entry.item)
      .sort((a, b) => b.startedAt - a.startedAt)
      .slice(0, 30);
  }

  purgeSession(sessionTag: string): void {
    let changed = false;
    for (const [id, handle] of this.activeHandles.entries()) {
      if (handle.sessionTag === sessionTag) {
        try {
          handle.item.cancel();
        } catch {
          // Ignore
        }
        this.activeHandles.delete(id);
      }
    }
    for (const [id, entry] of this.entries.entries()) {
      if (entry.sessionTag === sessionTag) {
        this.entries.delete(id);
        changed = true;
      }
    }
    if (changed) {
      this.onChange();
    }
  }

  cancel(downloadId: string): void {
    const handle = this.activeHandles.get(downloadId);
    if (handle) {
      try {
        handle.item.cancel();
      } catch {
        // Ignore
      }
    }
  }

  showInFolder(downloadId: string): void {
    const cur = this.entries.get(downloadId);
    if (cur?.item.savePath && fs.existsSync(cur.item.savePath)) {
      shell.showItemInFolder(cur.item.savePath);
    }
  }

  clearCompleted(sessionTag = 'default'): void {
    const scopeIncognito = sessionTag !== 'default';
    for (const [id, entry] of this.entries.entries()) {
      const matchesScope = scopeIncognito ? entry.sessionTag === sessionTag : !entry.isIncognito;
      if (matchesScope && entry.item.state !== 'progressing') {
        this.entries.delete(id);
      }
    }
    this.onChange();
  }

  dispose(): void {
    if (this.throttleTimer) {
      clearTimeout(this.throttleTimer);
      this.throttleTimer = null;
    }
    this.activeHandles.clear();
  }

  private scheduleNotify(): void {
    if (this.throttleTimer) return;
    this.throttleTimer = setTimeout(() => {
      this.throttleTimer = null;
      this.onChange();
    }, 250);
  }
}
