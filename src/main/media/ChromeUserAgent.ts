import type { Session, WebContents } from 'electron';
import {
  ACCEPT_LANGUAGES,
  buildClientHintHeaders,
  WINDOWS_CHROME_UA
} from '@shared/utils/userAgent';

const configuredSessions = new WeakSet<Session>();
const DIRTY_UA_RE = /(?:Electron|Aphrodite)\//i;

function isSecureClientHintTarget(rawUrl: string): boolean {
  if (rawUrl.startsWith('https://')) return true;
  if (rawUrl.startsWith('http://')) {
    const rest = rawUrl.slice(7);
    if (
      rest.startsWith('localhost/') ||
      rest.startsWith('localhost:') ||
      rest === 'localhost' ||
      rest.startsWith('127.0.0.1/') ||
      rest.startsWith('127.0.0.1:') ||
      rest === '127.0.0.1' ||
      rest.startsWith('[::1]/') ||
      rest.startsWith('[::1]:') ||
      rest === '[::1]'
    ) {
      return true;
    }
  }
  return false;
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
  const secChUa = clientHints['sec-ch-ua'];
  const secChUaMobile = clientHints['sec-ch-ua-mobile'];
  const secChUaPlatform = clientHints['sec-ch-ua-platform'];

  ses.webRequest.onBeforeSendHeaders({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
    const reqHeaders = details.requestHeaders;
    const rt = details.resourceType;
    const needsBaseHints =
      (rt === 'mainFrame' || rt === 'subFrame' || rt === 'xhr') &&
      isSecureClientHintTarget(details.url);

    let hasUserAgent = false;
    let hasSecChUa = false;
    let hasSecChUaMobile = false;
    let hasSecChUaPlatform = false;
    let needsClone = false;

    if (reqHeaders) {
      for (const key in reqHeaders) {
        const value = reqHeaders[key];
        const firstCode = key.charCodeAt(0);
        if (
          key === 'User-Agent' ||
          key === 'user-agent' ||
          (key.length === 10 && (firstCode === 85 || firstCode === 117) && key.toLowerCase() === 'user-agent')
        ) {
          hasUserAgent = true;
          if (typeof value !== 'string' || DIRTY_UA_RE.test(value)) {
            needsClone = true;
          }
          continue;
        }
        if (key.length >= 9 && (firstCode === 115 || firstCode === 83)) {
          const lower = key.toLowerCase();
          if (lower.startsWith('sec-ch-ua')) {
            if (!Object.hasOwn(clientHints, lower) || value !== clientHints[lower]) {
              needsClone = true;
            } else if (lower === 'sec-ch-ua') {
              hasSecChUa = true;
            } else if (lower === 'sec-ch-ua-mobile') {
              hasSecChUaMobile = true;
            } else if (lower === 'sec-ch-ua-platform') {
              hasSecChUaPlatform = true;
            }
          }
        }
      }
    }

    if (
      !needsClone &&
      hasUserAgent &&
      (!needsBaseHints || (hasSecChUa && hasSecChUaMobile && hasSecChUaPlatform))
    ) {
      callback({});
      return;
    }

    const headers: Record<string, string> = {};
    if (reqHeaders) {
      for (const key in reqHeaders) {
        const value = reqHeaders[key];
        const firstCode = key.charCodeAt(0);
        if (
          key === 'User-Agent' ||
          key === 'user-agent' ||
          (key.length === 10 && (firstCode === 85 || firstCode === 117) && key.toLowerCase() === 'user-agent')
        ) {
          headers[key] =
            typeof value === 'string' && !DIRTY_UA_RE.test(value) ? value : WINDOWS_CHROME_UA;
          continue;
        }
        if (key.length >= 9 && (firstCode === 115 || firstCode === 83)) {
          const lower = key.toLowerCase();
          if (lower.startsWith('sec-ch-ua')) {
            if (Object.hasOwn(clientHints, lower)) {
              headers[lower] = clientHints[lower];
            }
            continue;
          }
        }
        headers[key] = value;
      }
    }

    if (!hasUserAgent) {
      headers['User-Agent'] = WINDOWS_CHROME_UA;
    }

    if (needsBaseHints) {
      headers['sec-ch-ua'] = secChUa;
      headers['sec-ch-ua-mobile'] = secChUaMobile;
      headers['sec-ch-ua-platform'] = secChUaPlatform;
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
