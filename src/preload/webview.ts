import { ipcRenderer, webFrame } from 'electron';
import { IPC_CHANNELS } from '@shared/ipc/channels';
import { buildUaDataOverrideScript } from '@shared/utils/userAgent';

interface SyncScriptletBundle {
  css?: string;
  script?: string;
}

const YOUTUBE_HOST_RE = /(^|\.)youtube\.com$|(^|\.)youtu\.be$|(^|\.)youtube-nocookie\.com$/i;

function applyScriptletBundle(bundle: SyncScriptletBundle | null): void {
  if (!bundle) return;
  if (bundle.css) {
    webFrame.insertCSS(bundle.css, { cssOrigin: 'user' });
  }
  if (bundle.script) {
    void webFrame.executeJavaScript(bundle.script);
  }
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
  if (
    typeof window !== 'undefined' &&
    (window.location.protocol === 'https:' || window.location.protocol === 'http:')
  ) {
    void webFrame.executeJavaScript(buildUaDataOverrideScript());
  }
} catch {
  // Ignore on restricted frames
}

// 1. Document-start adblock cosmetic CSS & YouTube MAIN-world scriptlet injection.
// Only YouTube hosts use synchronous IPC so the player ad shield runs before player init;
// all other top-level HTTP(S) pages use non-blocking async IPC and skip subframes/iframes.
try {
  if (typeof window !== 'undefined') {
    const protocol = window.location.protocol;
    if (protocol === 'https:' || protocol === 'http:') {
      const currentHref = window.location.href;
      const hostname = window.location.hostname;
      if (hostname && YOUTUBE_HOST_RE.test(hostname)) {
        const bundle = ipcRenderer.sendSync(
          IPC_CHANNELS.ADBLOCK_SYNC_SCRIPTLETS,
          currentHref
        ) as SyncScriptletBundle | null;
        applyScriptletBundle(bundle);
      } else if (window === window.top) {
        void ipcRenderer
          .invoke(IPC_CHANNELS.ADBLOCK_ASYNC_SCRIPTLETS, currentHref)
          .then((bundle: SyncScriptletBundle | null) => {
            applyScriptletBundle(bundle);
          })
          .catch(() => {
            // Ignore if frame navigated away or closed
          });
      }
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
      'input[autocomplete="username"], input[type="email"], input[name*="user" i], input[name*="login" i], input[type="text"], input:not([type])'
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

  if (window === window.top) {
    let isCollapsed = false;
    let lastTransitionAt = 0;
    let rafId = 0;
    let trailingTimer: ReturnType<typeof setTimeout> | null = null;

    const clearTrailingTimer = (): void => {
      if (trailingTimer) {
        clearTimeout(trailingTimer);
        trailingTimer = null;
      }
    };

    const resetScrollState = (): void => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      clearTrailingTimer();
      if (isCollapsed) {
        isCollapsed = false;
        lastTransitionAt = performance.now();
        ipcRenderer.send(IPC_CHANNELS.WEBVIEW_SCROLL_STATE, false);
      }
    };

    const flushScrollState = (): void => {
      rafId = 0;
      const now = performance.now();
      const elapsed = now - lastTransitionAt;
      if (elapsed < 320) {
        if (!trailingTimer) {
          trailingTimer = setTimeout(() => {
            trailingTimer = null;
            flushScrollState();
          }, Math.ceil(320 - elapsed));
        }
        return;
      }
      clearTrailingTimer();

      const currentY = window.scrollY || 0;
      if (!isCollapsed && currentY > 64) {
        isCollapsed = true;
        lastTransitionAt = now;
        ipcRenderer.send(IPC_CHANNELS.WEBVIEW_SCROLL_STATE, true);
      } else if (isCollapsed && currentY <= 8) {
        isCollapsed = false;
        lastTransitionAt = now;
        ipcRenderer.send(IPC_CHANNELS.WEBVIEW_SCROLL_STATE, false);
      }
    };

    const scheduleFlush = (): void => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(flushScrollState);
    };

    window.addEventListener('scroll', scheduleFlush, { passive: true });
    window.addEventListener('popstate', resetScrollState, { passive: true });
    window.addEventListener('hashchange', resetScrollState, { passive: true });
    window.addEventListener('pageshow', resetScrollState, { passive: true });

    let lastMediaPlaying = false;
    const isMediaElementPlaying = (el: HTMLMediaElement): boolean => {
      if (el.paused || el.ended || el.readyState < 2) return false;
      if (el instanceof HTMLVideoElement) {
        return el.videoWidth > 0 || el.getBoundingClientRect().width >= 120;
      }
      return true;
    };
    const updateMediaPlaying = (): void => {
      let next = false;
      const mediaEls = document.querySelectorAll<HTMLMediaElement>('video, audio');
      for (const el of mediaEls) {
        if (isMediaElementPlaying(el)) {
          next = true;
          break;
        }
      }
      if (next !== lastMediaPlaying) {
        lastMediaPlaying = next;
        ipcRenderer.send(IPC_CHANNELS.WEBVIEW_MEDIA_PLAYING, next);
      }
    };
    const resetMediaPlaying = (): void => {
      if (lastMediaPlaying) {
        lastMediaPlaying = false;
        ipcRenderer.send(IPC_CHANNELS.WEBVIEW_MEDIA_PLAYING, false);
      }
    };
    for (const evt of ['play', 'playing', 'pause', 'ended', 'emptied'] as const) {
      window.addEventListener(evt, updateMediaPlaying, { capture: true, passive: true });
    }
    window.addEventListener('pagehide', resetMediaPlaying, { capture: true, passive: true });
  }

  if (window === window.top && isSecureAutofillOrigin()) {
    const clearLastFocused = (): void => {
      lastFocusedField = null;
    };
    window.addEventListener('pagehide', clearLastFocused, { passive: true });
    window.addEventListener('popstate', clearLastFocused, { passive: true });

    window.addEventListener(
      'focusin',
      (ev) => {
        if (!ev.isTrusted) return;
        const target = ev.target;
        if (!(target instanceof HTMLInputElement)) return;
        const form = target.form ?? target.closest('form');
        const hasPassword =
          target.type === 'password' || Boolean(form?.querySelector('input[type="password"]'));
        if (!hasPassword) return;
        if (target.type !== 'password' && target.type !== 'email' && target.type !== 'text') {
          return;
        }
        const rect = target.getBoundingClientRect();
        if (
          rect.width <= 0 ||
          rect.height <= 0 ||
          rect.bottom <= 0 ||
          rect.top >= window.innerHeight ||
          rect.right <= 0 ||
          rect.left >= window.innerWidth
        ) {
          return;
        }
        lastFocusedField = target;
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
        if (ev.defaultPrevented) return;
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
        const focused = lastFocusedField?.isConnected ? lastFocusedField : null;
        if (!focused) {
          lastFocusedField = null;
          return;
        }
        const form = focused.form ?? focused.closest('form');
        const pwInput =
          (focused.type === 'password' ? focused : null) ??
          form?.querySelector<HTMLInputElement>('input[type="password"]') ??
          null;
        if (!pwInput || !pwInput.isConnected) return;

        const userInput = form ? findUsernameInput(form, pwInput) : null;
        if (userInput && typeof payload.username === 'string') {
          setInputValueSafely(userInput, payload.username);
        }
        setInputValueSafely(pwInput, payload.password);
      }
    );
  }
}
