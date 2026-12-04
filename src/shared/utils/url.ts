import type { AddressBarFormat, SearchEngine } from '../types/settings';

export const INTERNAL_SETTINGS_URL = 'aphrodite://settings';

export interface DisplayDomainInfo {
  domain: string;
  isSecure: boolean;
  isEmpty: boolean;
}

export function isInternalSettingsUrl(rawUrl: string): boolean {
  return /^aphrodite:\/\/settings(?:[/?#].*)?$/i.test(rawUrl.trim());
}

export function isExtensionPageUrl(rawUrl: string): boolean {
  return /^chrome-extension:\/\/[a-p]{32}(?:[/?#].*)?$/i.test(rawUrl.trim());
}

export function extractDisplayDomain(rawUrl: string): DisplayDomainInfo {
  if (!rawUrl) {
    return { domain: '', isSecure: true, isEmpty: true };
  }

  if (isInternalSettingsUrl(rawUrl)) {
    return { domain: '설정', isSecure: true, isEmpty: false };
  }

  if (isExtensionPageUrl(rawUrl)) {
    return { domain: '확장 프로그램', isSecure: true, isEmpty: false };
  }

  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'file:') {
      return { domain: '로컬 파일', isSecure: true, isEmpty: false };
    }
    const cleanHost = parsed.hostname.replace(/^www\./i, '');
    return {
      domain: cleanHost || rawUrl,
      isSecure: parsed.protocol === 'https:',
      isEmpty: false
    };
  } catch {
    return { domain: rawUrl, isSecure: false, isEmpty: false };
  }
}

export function formatAddressBarUrl(rawUrl: string, format: AddressBarFormat): string {
  const display = extractDisplayDomain(rawUrl);
  if (display.isEmpty || isInternalSettingsUrl(rawUrl) || isExtensionPageUrl(rawUrl)) {
    return display.domain;
  }
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'file:') return display.domain;
    if (format === 'domain') return display.domain;
    if (format === 'host') return parsed.host || display.domain;
    if (format === 'origin') return parsed.origin;
    if (format === 'path') {
      const pathname = parsed.pathname === '/' ? '' : parsed.pathname;
      return `${parsed.host}${pathname}${parsed.search}${parsed.hash}`;
    }
    return rawUrl;
  } catch {
    return rawUrl;
  }
}

export function getHostname(rawUrl: string): string | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.hostname.toLowerCase();
  } catch {
    return null;
  }
}

const SEARCH_URLS: Record<Exclude<SearchEngine, 'custom'>, string> = {
  google: 'https://www.google.com/search?q=',
  naver: 'https://search.naver.com/search.naver?query=',
  duckduckgo: 'https://duckduckgo.com/?q='
};

function buildSearchUrl(
  query: string,
  engine: SearchEngine,
  customSearchEngineUrl = ''
): string {
  const encoded = encodeURIComponent(query);
  if (engine === 'custom') {
    const template = customSearchEngineUrl.trim();
    try {
      const parsed = new URL(template);
      const isLocalHttp =
        parsed.protocol === 'http:' &&
        (parsed.hostname === 'localhost' ||
          parsed.hostname === '127.0.0.1' ||
          parsed.hostname === '[::1]' ||
          parsed.hostname === '::1');
      if (
        template.includes('%s') &&
        (parsed.protocol === 'https:' || isLocalHttp) &&
        parsed.hostname &&
        !parsed.username &&
        !parsed.password
      ) {
        return template.split('%s').join(encoded);
      }
    } catch {
      // Fall through to Google while a custom template is incomplete or invalid.
    }
  }
  return `${SEARCH_URLS[engine === 'custom' ? 'google' : engine]}${encoded}`;
}

export function buildGoogleAiModeUrl(rawQuery: string): string {
  return `https://www.google.com/search?udm=50&q=${encodeURIComponent(rawQuery.trim())}`;
}

export function isSafeNavigationUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  if (/^about:blank$/i.test(trimmed)) return true;

  try {
    const parsed = new URL(trimmed);
    return (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      parsed.hostname.length > 0
    );
  } catch {
    return false;
  }
}

export function isAllowedBrowserTabUrl(rawUrl: string): boolean {
  return isSafeNavigationUrl(rawUrl) || isExtensionPageUrl(rawUrl);
}

export function normalizeStrictOrigin(rawUrl: string): string | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'https:') {
      return parsed.origin;
    }
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' ||
        parsed.hostname === '127.0.0.1' ||
        parsed.hostname === '[::1]' ||
        parsed.hostname === '::1')
    ) {
      return parsed.origin;
    }
    return null;
  } catch {
    return null;
  }
}

export function extractLaunchUrlFromArgv(argv: string[]): string | null {
  for (let i = 1; i < argv.length; i += 1) {
    const raw = (argv[i] ?? '').trim();
    if (!raw || raw === '.' || raw.startsWith('-')) continue;
    if (/\.(js|cjs|mjs)$/i.test(raw)) continue;
    if (/^about:blank$/i.test(raw)) continue;
    if (isSafeNavigationUrl(raw)) {
      try {
        return new URL(raw).toString();
      } catch {
        continue;
      }
    }
  }
  return null;
}

export function resolveInputToUrl(
  rawInput: string,
  engine: SearchEngine,
  customSearchEngineUrl = ''
): string {
  const input = rawInput.trim();
  if (!input) return '';

  if (isInternalSettingsUrl(input)) {
    return INTERNAL_SETTINGS_URL;
  }

  if (isExtensionPageUrl(input)) {
    return input;
  }

  if (/^about:blank$/i.test(input)) {
    return 'about:blank';
  }

  if (/^https?:\/\//i.test(input)) {
    if (isSafeNavigationUrl(input)) {
      return new URL(input).toString();
    }
    return buildSearchUrl(input, engine, customSearchEngineUrl);
  }

  // Strip/treat non-HTTP(S) schemes (e.g. file:, javascript:, vbscript:, custom OS protocols) as search text
  if (/^[a-zA-Z][a-zA-Z\d+\-.]*:/i.test(input) && !/^localhost:\d+/i.test(input)) {
    return buildSearchUrl(input, engine, customSearchEngineUrl);
  }

  const looksLikeHost =
    !/\s/.test(input) &&
    (/^localhost(:\d+)?(\/.*)?$/i.test(input) ||
      /^\[::1\](:\d+)?(\/.*)?$/.test(input) ||
      /^(\d{1,3}\.){3}\d{1,3}(:\d+)?(\/.*)?$/.test(input) ||
      /^[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+(:\d+)?(\/.*)?$/.test(input));

  if (looksLikeHost) {
    const isLocal = /^localhost|^127\.|^\[::1\]|^192\.168\.|^10\./i.test(input);
    const candidate = `${isLocal ? 'http' : 'https'}://${input}`;
    if (isSafeNavigationUrl(candidate)) {
      return candidate;
    }
  }

  return buildSearchUrl(input, engine, customSearchEngineUrl);
}
