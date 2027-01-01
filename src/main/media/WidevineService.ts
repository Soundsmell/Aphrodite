import * as electron from 'electron';
import { WINDOWS_CHROME_UA } from '@shared/utils/userAgent';
import type { SitePermissionManager } from '../privacy/SitePermissionManager';
import { configureChromeUserAgent } from './ChromeUserAgent';

interface CastLabsComponents {
  whenReady?: () => Promise<void>;
}

export class WidevineService {
  private static ready = false;
  private static componentsInitPromise: Promise<void> | null = null;

  static isReady(): boolean {
    return this.ready;
  }

  static getNormalizedUserAgent(): string {
    return WINDOWS_CHROME_UA;
  }

  /**
   * Kick off Widevine CDM component readiness in the background so cold startup
   * never blocks window creation. Invokes `onReady` once CDM becomes available.
   */
  static initializeComponentsAsync(onReady?: () => void): Promise<void> {
    if (this.ready) {
      return Promise.resolve();
    }
    if (this.componentsInitPromise) {
      return this.componentsInitPromise;
    }

    const maybeComponents = (electron as unknown as { components?: CastLabsComponents }).components;
    if (!maybeComponents?.whenReady) {
      return Promise.resolve();
    }

    this.componentsInitPromise = maybeComponents
      .whenReady()
      .then(() => {
        this.ready = true;
        onReady?.();
      })
      .catch((err) => {
        console.warn('[WidevineService] Widevine component initialization warning:', err);
      });

    return this.componentsInitPromise;
  }

  static async initialize(
    permissionManager: SitePermissionManager,
    onReady?: () => void
  ): Promise<void> {
    this.configureSession(electron.session.defaultSession, permissionManager);
    await this.initializeComponentsAsync(onReady);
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
