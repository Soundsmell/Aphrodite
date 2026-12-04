import { dialog, session, type BrowserWindow, type WebContents } from 'electron';
import type {
  BrowserSettings,
  SitePermissionKind,
  SitePermissionRule,
  SitePermissionSetting
} from '@shared/types/settings';
import { normalizeStrictOrigin } from '@shared/utils/url';
import type { LocalStateStore } from '../storage/LocalStateStore';

const ALWAYS_ALLOWED = new Set<string>([
  'fullscreen',
  'mediaKeySystem',
  'clipboard-sanitized-write',
  'pointerLock',
  'screen-wake-lock',
  'persistent-storage',
  'storage-access'
]);
const DEVICE_PERMISSIONS = new Set<string>(['hid', 'usb', 'serial']);
const PERMISSION_LABELS: Record<SitePermissionKind, string> = {
  camera: '카메라',
  microphone: '마이크',
  geolocation: '위치',
  notifications: '알림',
  midi: 'MIDI 장치',
  clipboard: '클립보드 읽기'
};

type Decision = Exclude<SitePermissionSetting, 'ask'>;

function permissionKinds(permission: string, details: Electron.PermissionRequest): SitePermissionKind[] {
  if (permission === 'media') {
    const media = details as Electron.MediaAccessPermissionRequest;
    const kinds: SitePermissionKind[] = [];
    if (!media.mediaTypes || media.mediaTypes.includes('video')) kinds.push('camera');
    if (!media.mediaTypes || media.mediaTypes.includes('audio')) kinds.push('microphone');
    return kinds;
  }
  if (permission === 'geolocation' || permission === 'geolocation-approximate') return ['geolocation'];
  if (permission === 'notifications') return ['notifications'];
  if (permission === 'midi' || permission === 'midiSysex') return ['midi'];
  if (permission === 'clipboard-read' || permission === 'deprecated-sync-clipboard-read') {
    return ['clipboard'];
  }
  return [];
}

export class SitePermissionManager {
  private sessionDecisions = new WeakMap<Electron.Session, Map<string, Decision>>();
  private readonly pendingPrompts = new Map<string, Promise<boolean>>();
  private promptTail: Promise<void> = Promise.resolve();

  constructor(
    private readonly stateStore: LocalStateStore,
    private readonly resolveWindow: (wc: WebContents) => BrowserWindow | null,
    private readonly onStateChange: () => void
  ) {}

  configureSession(ses: Electron.Session): void {
    ses.setPermissionCheckHandler((wc, permission, requestingOrigin, details) => {
      if (ALWAYS_ALLOWED.has(permission)) return true;
      const origin = normalizeStrictOrigin(
        requestingOrigin || (wc && !wc.isDestroyed() ? wc.getURL() : '')
      );
      if (DEVICE_PERMISSIONS.has(permission)) return Boolean(origin);
      const mediaTypes: Array<'video' | 'audio'> | undefined =
        details?.mediaType === 'video'
          ? ['video']
          : details?.mediaType === 'audio'
            ? ['audio']
            : undefined;
      const requestDetails = {
        requestingUrl: requestingOrigin,
        isMainFrame: true,
        ...(mediaTypes ? { mediaTypes } : {})
      } as Electron.MediaAccessPermissionRequest;
      const kinds = permissionKinds(permission, requestDetails);
      if (kinds.length === 0 || !origin) return false;
      return kinds.every((kind) => this.getStoredDecision(ses, origin, kind) === 'allow');
    });

    ses.setPermissionRequestHandler((wc, permission, callback, details) => {
      if (ALWAYS_ALLOWED.has(permission)) {
        callback(true);
        return;
      }
      const request = details as Electron.PermissionRequest;
      const origin = normalizeStrictOrigin(
        request.requestingUrl || (!wc.isDestroyed() ? wc.getURL() : '')
      );
      if (DEVICE_PERMISSIONS.has(permission)) {
        callback(Boolean(origin));
        return;
      }
      const kinds = permissionKinds(permission, request);
      if (kinds.length === 0 || !origin) {
        callback(false);
        return;
      }

      const decisions = kinds.map((kind) => ({
        kind,
        decision: this.getStoredDecision(ses, origin, kind) ?? 'ask'
      }));
      if (decisions.some((entry) => entry.decision === 'block')) {
        callback(false);
        return;
      }
      const askKinds = decisions
        .filter((entry) => entry.decision === 'ask')
        .map((entry) => entry.kind);
      if (askKinds.length === 0) {
        callback(true);
        return;
      }

      void this.requestPermission(ses, wc, origin, askKinds)
        .then((allowed) => callback(allowed))
        .catch(() => callback(false));
    });
  }

  handleSettingsUpdated(partial: Partial<BrowserSettings>): void {
    if ('permissionDefaults' in partial || 'sitePermissionExceptions' in partial) {
      // Session-scoped one-time choices must not mask an explicit settings change.
      this.sessionDecisions = new WeakMap<Electron.Session, Map<string, Decision>>();
    }
  }

  private getStoredDecision(
    ses: Electron.Session,
    origin: string,
    kind: SitePermissionKind
  ): Decision | null {
    const settings = this.stateStore.getSettings();
    const exception = settings.sitePermissionExceptions.find(
      (rule) => rule.origin === origin && rule.permission === kind
    );
    if (exception) return exception.setting;
    const sessionDecision = this.sessionDecisions.get(ses)?.get(`${origin}:${kind}`);
    if (sessionDecision) return sessionDecision;
    const defaultSetting = settings.permissionDefaults[kind];
    return defaultSetting === 'ask' ? null : defaultSetting;
  }

  private requestPermission(
    ses: Electron.Session,
    wc: WebContents,
    origin: string,
    kinds: SitePermissionKind[]
  ): Promise<boolean> {
    const key = `${wc.id}:${origin}:${[...kinds].sort().join(',')}`;
    const existing = this.pendingPrompts.get(key);
    if (existing) return existing;

    const prompt = this.enqueuePrompt(async () => {
      if (wc.isDestroyed()) return false;
      const isPersistentSession = ses === session.defaultSession;
      const labels = kinds.map((kind) => PERMISSION_LABELS[kind]).join(' · ');
      const options: Electron.MessageBoxOptions = {
        type: 'question',
        title: '사이트 권한 요청',
        message: `${new URL(origin).host} 사이트의 권한 요청`,
        detail: `요청 권한: ${labels}`,
        buttons: ['차단', '허용'],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
        checkboxLabel: isPersistentSession ? '이 사이트의 결정을 기억' : '',
        checkboxChecked: false
      };
      const owner = this.resolveWindow(wc);
      const result = owner && !owner.isDestroyed()
        ? await dialog.showMessageBox(owner, options)
        : await dialog.showMessageBox(options);
      const allowed = result.response === 1;
      this.rememberSessionDecision(ses, origin, kinds, allowed ? 'allow' : 'block');
      if (isPersistentSession && result.checkboxChecked) {
        this.saveExceptions(origin, kinds, allowed ? 'allow' : 'block');
      }
      return allowed;
    });
    this.pendingPrompts.set(key, prompt);
    const cleanup = () => {
      if (this.pendingPrompts.get(key) === prompt) this.pendingPrompts.delete(key);
    };
    void prompt.then(cleanup, cleanup);
    return prompt;
  }

  private enqueuePrompt(task: () => Promise<boolean>): Promise<boolean> {
    const result = this.promptTail.then(task, task);
    this.promptTail = result.then(
      () => undefined,
      () => undefined
    );
    return result;
  }

  private rememberSessionDecision(
    ses: Electron.Session,
    origin: string,
    kinds: SitePermissionKind[],
    decision: Decision
  ): void {
    const decisions = this.sessionDecisions.get(ses) ?? new Map<string, Decision>();
    for (const kind of kinds) decisions.set(`${origin}:${kind}`, decision);
    this.sessionDecisions.set(ses, decisions);
  }

  private saveExceptions(origin: string, kinds: SitePermissionKind[], setting: Decision): void {
    const current = this.stateStore.getSettings().sitePermissionExceptions;
    const keys = new Set(kinds.map((kind) => `${origin}:${kind}`));
    const added: SitePermissionRule[] = kinds.map((permission) => ({
      origin,
      permission,
      setting,
      updatedAt: Date.now()
    }));
    this.stateStore.updateSettings({
      sitePermissionExceptions: [
        ...current.filter((rule) => !keys.has(`${rule.origin}:${rule.permission}`)),
        ...added
      ]
    });
    this.onStateChange();
  }
}
