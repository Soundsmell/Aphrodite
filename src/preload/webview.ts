import { contextBridge, ipcRenderer, webFrame } from 'electron';
import { IPC_CHANNELS } from '@shared/ipc/channels';
import { buildUaDataOverrideScript } from '@shared/utils/userAgent';

interface SyncScriptletBundle {
  css?: string;
  script?: string;
}

function isSecureAutofillOrigin(): boolean {
  try {
    const loc = window.location;
    return (
      loc.protocol === 'https:' ||
      (loc.protocol === 'http:' &&
        (loc.hostname === 'localhost' ||
          loc.hostname === '127.0.0.1' ||
          loc.hostname === '[::1]' ||
          loc.hostname === '::1'))
    );
  } catch {
    return false;
  }
}

// 0. Keep navigator.userAgentData consistent with the clean Chrome UA.
// Google's sign-in flow rejects Electron's UA client hints even when the
// navigation User-Agent string itself has been cleaned.
try {
  if (typeof window !== 'undefined' && /^https?:/i.test(window.location.protocol)) {
    void webFrame.executeJavaScript(buildUaDataOverrideScript());
  }
} catch {
  // Ignore on restricted frames
}

// 1. Synchronous document_start cosmetic CSS + YouTube MAIN-world ad scriptlet injection.
try {
  const currentHref = typeof window !== 'undefined' ? window.location.href : '';
  if (currentHref && /^https?:\/\//i.test(currentHref)) {
    const bundle = ipcRenderer.sendSync(
      IPC_CHANNELS.ADBLOCK_SYNC_SCRIPTLETS,
      currentHref
    ) as SyncScriptletBundle | null;

    if (bundle?.css) {
      webFrame.insertCSS(bundle.css, { cssOrigin: 'user' });
    }
    if (bundle?.script) {
      void webFrame.executeJavaScript(bundle.script);
    }
  }
} catch {
  // Ignore on restricted frames
}

// 2. Dirty-form tracking (Tab Sleep protection) & DPAPI login/autofill hooks (isolated world).
let reportedDirty = false;
let lastFocusedField: HTMLInputElement | null = null;
const nativeValueSetter = Object.getOwnPropertyDescriptor(
  window.HTMLInputElement.prototype,
  'value'
)?.set;

function setInputValueSafely(input: HTMLInputElement, val: string): void {
  if (nativeValueSetter) {
    nativeValueSetter.call(input, val);
  } else {
    input.value = val;
  }
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

function findUsernameInput(scope: ParentNode, passwordInput: HTMLInputElement): HTMLInputElement | null {
  const candidates = Array.from(
    scope.querySelectorAll<HTMLInputElement>(
      'input[autocomplete="username"], input[type="email"], input[name*="user" i], input[name*="login" i], input[name*="id" i], input[type="text"], input:not([type])'
    )
  ).filter((el) => el !== passwordInput && !el.disabled && el.getClientRects().length > 0);

  if (candidates.length === 0) return null;
  const preceding = candidates.filter(
    (el) => Boolean(el.compareDocumentPosition(passwordInput) & Node.DOCUMENT_POSITION_FOLLOWING)
  );
  return preceding[preceding.length - 1] ?? candidates[0] ?? null;
}

if (typeof window !== 'undefined') {
  window.addEventListener(
    'input',
    (ev) => {
      if (reportedDirty) return;
      const target = ev.target as HTMLElement | null;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target?.isContentEditable
      ) {
        reportedDirty = true;
        ipcRenderer.send(IPC_CHANNELS.WEBVIEW_FORM_DIRTY, true);
      }
    },
    { capture: true, passive: true }
  );

  if (window === window.top && isSecureAutofillOrigin()) {
    window.addEventListener(
      'focusin',
      (ev) => {
        const target = ev.target;
        if (!(target instanceof HTMLInputElement)) return;
        const form = target.form ?? target.closest('form');
        const hasPassword =
          target.type === 'password' || Boolean(form?.querySelector('input[type="password"]'));
        if (!hasPassword) return;
        if (target.type !== 'password' && target.type !== 'email' && target.type !== 'text') {
          return;
        }
        lastFocusedField = target;
        const rect = target.getBoundingClientRect();
        ipcRenderer.send(IPC_CHANNELS.WEBVIEW_PASSWORD_FIELD_FOCUS, {
          x: Math.round(rect.left),
          y: Math.round(rect.bottom),
          width: Math.round(rect.width),
          height: Math.round(rect.height)
        });
      },
      { capture: true, passive: true }
    );

    window.addEventListener(
      'submit',
      (ev) => {
        const form = ev.target;
        if (!(form instanceof HTMLFormElement)) return;
        const pwInput = form.querySelector<HTMLInputElement>('input[type="password"]');
        if (!pwInput || !pwInput.value) return;
        const userInput = findUsernameInput(form, pwInput);
        const username = userInput?.value.trim() ?? '';
        if (!username) return;

        ipcRenderer.send(IPC_CHANNELS.WEBVIEW_PASSWORD_SUBMITTED, {
          username,
          password: pwInput.value
        });
      },
      { capture: true, passive: true }
    );

    ipcRenderer.on(
      IPC_CHANNELS.WEBVIEW_FILL_CREDENTIAL,
      (_event, payload: { username?: string; password?: string } | null) => {
        if (!payload || typeof payload.password !== 'string') return;
        const scope: ParentNode =
          lastFocusedField?.form ?? lastFocusedField?.closest('form') ?? document;
        const pwInput =
          (lastFocusedField?.type === 'password' ? lastFocusedField : null) ??
          scope.querySelector<HTMLInputElement>('input[type="password"]');
        if (!pwInput) return;

        const userInput = findUsernameInput(scope, pwInput);
        if (userInput && typeof payload.username === 'string') {
          setInputValueSafely(userInput, payload.username);
        }
        setInputValueSafely(pwInput, payload.password);
      }
    );
  }
}

// Isolated preload for webview tabs (Layer 2).
contextBridge.exposeInMainWorld('__aphroditeWebview', {
  version: '0.4.0'
});
