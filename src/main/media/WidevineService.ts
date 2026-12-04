import * as electron from 'electron';
import { WINDOWS_CHROME_UA } from '@shared/utils/userAgent';
import type { SitePermissionManager } from '../privacy/SitePermissionManager';
import { configureChromeUserAgent } from './ChromeUserAgent';

interface CastLabsComponents {
  whenReady?: () => Promise<void>;
}

export class WidevineService {
  private static ready = false;

  static isReady(): boolean {
    return this.ready;
  }

  static getNormalizedUserAgent(): string {
    return WINDOWS_CHROME_UA;
  }

  static async initialize(
    permissionManager: SitePermissionManager,
    onReady?: () => void
  ): Promise<void> {
    this.configureSession(electron.session.defaultSession, permissionManager);

    const maybeComponents = (electron as unknown as { components?: CastLabsComponents }).components;
    if (!maybeComponents?.whenReady) {
      return;
    }

    let timer: NodeJS.Timeout | null = null;
    try {
      await Promise.race([
        maybeComponents.whenReady().then(() => {
          this.ready = true;
          // CDM setup can finish after the startup grace period. Refresh the
          // settings snapshot then as well so its status never stays stale.
          onReady?.();
        }),
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, 4000);
        })
      ]);
    } catch (err) {
      console.warn('[WidevineService] Widevine component initialization warning:', err);
    } finally {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    }
  }

  /**
   * Apply clean Chrome User-Agent and least-privilege permission handlers
   * to any session (defaultSession as well as ephemeral Incognito sessions).
   */
  static configureSession(
    ses: Electron.Session,
    permissionManager: SitePermissionManager
  ): void {
    configureChromeUserAgent(ses);
    permissionManager.configureSession(ses);
  }
}
