import { session } from 'electron';
import type { CookieSiteInfo } from '@shared/types/settings';
import { getHostname } from '@shared/utils/url';

const SITE_DATA_TYPES: Electron.ClearDataOptions['dataTypes'] = [
  'cookies',
  'localStorage',
  'indexedDB',
  'serviceWorkers',
  'fileSystems',
  'webSQL'
];

function normalizeCookieDomain(rawDomain: string): string | null {
  const candidate = rawDomain.trim().replace(/^\./, '').toLowerCase();
  if (!candidate || candidate.length > 253) return null;
  return getHostname(`https://${candidate}`) === candidate ? candidate : null;
}

/** Chromium-owned browsing data. Cookie values never cross the IPC boundary. */
export class SiteDataManager {
  async listCookieSites(): Promise<CookieSiteInfo[]> {
    const cookies = await session.defaultSession.cookies.get({});
    const sites = new Map<string, CookieSiteInfo>();
    for (const cookie of cookies) {
      const domain = normalizeCookieDomain(cookie.domain ?? '');
      if (!domain) continue;
      const current = sites.get(domain) ?? {
        domain,
        cookieCount: 0,
        sessionCookieCount: 0,
        persistentCookieCount: 0
      };
      current.cookieCount += 1;
      if (cookie.session) current.sessionCookieCount += 1;
      else current.persistentCookieCount += 1;
      sites.set(domain, current);
    }
    return Array.from(sites.values()).sort((a, b) => a.domain.localeCompare(b.domain));
  }

  async clearAllCookies(): Promise<void> {
    await session.defaultSession.clearData({ dataTypes: ['cookies'] });
    await session.defaultSession.cookies.flushStore();
  }

  async clearSiteData(rawDomain: string): Promise<boolean> {
    const domain = normalizeCookieDomain(rawDomain);
    if (!domain) return false;
    await session.defaultSession.clearData({
      origins: [
        `https://${domain}`,
        `http://${domain}`,
        `https://www.${domain}`,
        `http://www.${domain}`
      ],
      dataTypes: SITE_DATA_TYPES
    });
    const cookies = await session.defaultSession.cookies.get({});
    const matching = cookies.filter((cookie) => normalizeCookieDomain(cookie.domain ?? '') === domain);
    if (matching.length > 0) {
      await Promise.allSettled(
        matching.map((cookie) => {
          const host = (cookie.domain ?? domain).replace(/^\./, '');
          const cookieUrl = `${cookie.secure ? 'https' : 'http'}://${host}${cookie.path || '/'}`;
          return session.defaultSession.cookies.remove(cookieUrl, cookie.name);
        })
      );
    }
    await session.defaultSession.cookies.flushStore();
    return true;
  }

  async clearCache(): Promise<void> {
    await session.defaultSession.clearData({ dataTypes: ['cache'] });
  }
}
