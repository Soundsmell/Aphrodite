import type { Session, WebContents } from 'electron';
import {
  ACCEPT_LANGUAGES,
  buildClientHintHeaders,
  WINDOWS_CHROME_UA
} from '@shared/utils/userAgent';

const configuredSessions = new WeakSet<Session>();

function isSecureClientHintTarget(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'https:') return true;
    return (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' ||
        parsed.hostname === '127.0.0.1' ||
        parsed.hostname === '[::1]' ||
        parsed.hostname === '::1')
    );
  } catch {
    return false;
  }
}

/** Keep HTTP request User-Agent, Accept-Language, and Sec-CH-UA headers consistent with Chrome. */
export function configureChromeUserAgent(ses: Session): void {
  if (configuredSessions.has(ses)) return;
  configuredSessions.add(ses);

  try {
    // Electron expects bare language codes and generates q-values itself.
    ses.setUserAgent(WINDOWS_CHROME_UA, ACCEPT_LANGUAGES);
  } catch (err) {
    console.warn('[ChromeUserAgent] Failed to set session user agent:', err);
  }

  const clientHints = buildClientHintHeaders();

  ses.webRequest.onBeforeSendHeaders({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
    const headers: Record<string, string> = {};
    let hasUserAgent = false;

    for (const [key, value] of Object.entries(details.requestHeaders ?? {})) {
      const lower = key.toLowerCase();
      if (lower === 'user-agent') {
        hasUserAgent = true;
        headers[key] =
          typeof value === 'string' && !/(?:Electron|Aphrodite)\//i.test(value)
            ? value
            : WINDOWS_CHROME_UA;
        continue;
      }
      if (lower.startsWith('sec-ch-ua')) {
        if (Object.hasOwn(clientHints, lower)) {
          headers[lower] = clientHints[lower];
        }
        continue;
      }
      headers[key] = value;
    }

    if (!hasUserAgent) {
      headers['User-Agent'] = WINDOWS_CHROME_UA;
    }

    if (isSecureClientHintTarget(details.url)) {
      headers['sec-ch-ua'] = clientHints['sec-ch-ua'];
      headers['sec-ch-ua-mobile'] = clientHints['sec-ch-ua-mobile'];
      headers['sec-ch-ua-platform'] = clientHints['sec-ch-ua-platform'];
    }

    callback({ requestHeaders: headers });
  });
}

/**
 * Retained for compatibility; Client Hints are now enforced persistently via
 * session webRequest headers without temporary CDP attach/detach overhead.
 */
export function configureChromeUserAgentForWebContents(_webContents: WebContents): Promise<void> {
  return Promise.resolve();
}

export { WINDOWS_CHROME_UA };
