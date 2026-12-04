/**
 * Chrome-compatible User-Agent and User-Agent Client Hint values.
 *
 * Electron appends its own product token to the default UA and advertises
 * "Electron" through `navigator.userAgentData` / `Sec-CH-UA-*`. Google's
 * account flow treats that mismatch as an unsupported embedded browser and
 * refuses to sign in. Keep every surface (navigation UA, request headers,
 * navigator.userAgentData) on the same plain Chrome identity.
 */

const fallbackChromeVersion = '142.0.0.0';

function resolveChromeVersion(): string {
  if (typeof process !== 'undefined' && process.versions?.chrome) {
    return process.versions.chrome;
  }
  if (typeof navigator !== 'undefined') {
    const match = /Chrome\/([\d.]+)/.exec(navigator.userAgent);
    if (match?.[1]) return match[1];
  }
  return fallbackChromeVersion;
}

export const CHROME_FULL_VERSION = resolveChromeVersion();
export const CHROME_MAJOR_VERSION = CHROME_FULL_VERSION.split('.')[0] || '142';

export const WINDOWS_CHROME_UA =
  `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ` +
  `(KHTML, like Gecko) Chrome/${CHROME_MAJOR_VERSION}.0.0.0 Safari/537.36`;

export const WINDOWS_CHROME_APP_VERSION =
  `5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ` +
  `(KHTML, like Gecko) Chrome/${CHROME_MAJOR_VERSION}.0.0.0 Safari/537.36`;

// Both Electron's session.setUserAgent and CDP's UserAgentOverride expect
// bare language codes. Chromium generates the Accept-Language quality weights.
// Supplying q-values here duplicates them on the wire (e.g. `q=0.9;q=0.9`).
export const ACCEPT_LANGUAGES = 'ko-KR,ko,en-US,en';

export interface UaBrand {
  brand: string;
  version: string;
}

export const UA_BRANDS: UaBrand[] = [
  { brand: 'Google Chrome', version: CHROME_MAJOR_VERSION },
  { brand: 'Chromium', version: CHROME_MAJOR_VERSION },
  { brand: 'Not_A Brand', version: '24' }
];

export const UA_FULL_VERSION_LIST: UaBrand[] = [
  { brand: 'Google Chrome', version: CHROME_FULL_VERSION },
  { brand: 'Chromium', version: CHROME_FULL_VERSION },
  { brand: 'Not_A Brand', version: '24.0.0.0' }
];

export const UA_PLATFORM = 'Windows';
export const UA_PLATFORM_VERSION = '10.0.0';

function formatBrandList(brands: UaBrand[]): string {
  return brands.map(({ brand, version }) => `"${brand}";v="${version}"`).join(', ');
}

export const SEC_CH_UA = formatBrandList(UA_BRANDS);
export const SEC_CH_UA_FULL_VERSION_LIST = formatBrandList(UA_FULL_VERSION_LIST);

export function buildClientHintHeaders(): Record<string, string> {
  return {
    'sec-ch-ua': SEC_CH_UA,
    'sec-ch-ua-full-version-list': SEC_CH_UA_FULL_VERSION_LIST,
    'sec-ch-ua-full-version': `"${CHROME_FULL_VERSION}"`,
    'sec-ch-ua-mobile': '?0',
    'sec-ch-ua-platform': `"${UA_PLATFORM}"`,
    'sec-ch-ua-platform-version': `"${UA_PLATFORM_VERSION}"`,
    'sec-ch-ua-arch': '"x86"',
    'sec-ch-ua-bitness': '"64"',
    'sec-ch-ua-model': '""',
    'sec-ch-ua-wow64': '?0'
  };
}

/**
 * Runs in the page's main world at document_start. Electron's isolated
 * preload world cannot change `Navigator.prototype`, so the preload injects
 * this through `webFrame.executeJavaScript` instead.
 */
export function buildUaDataOverrideScript(): string {
  return `(() => {
    try {
      const brands = ${JSON.stringify(UA_BRANDS)};
      const fullVersionList = ${JSON.stringify(UA_FULL_VERSION_LIST)};
      const highEntropy = {
        brands,
        fullVersionList,
        mobile: false,
        platform: ${JSON.stringify(UA_PLATFORM)},
        platformVersion: ${JSON.stringify(UA_PLATFORM_VERSION)},
        architecture: 'x86',
        bitness: '64',
        model: '',
        uaFullVersion: ${JSON.stringify(CHROME_FULL_VERSION)},
        wow64: false
      };
      const uaData = {
        brands,
        mobile: false,
        platform: ${JSON.stringify(UA_PLATFORM)},
        getHighEntropyValues: (hints) => {
          if (!Array.isArray(hints)) {
            return Promise.resolve({ ...highEntropy });
          }
          const result = {
            brands,
            mobile: false,
            platform: ${JSON.stringify(UA_PLATFORM)}
          };
          for (const hint of hints) {
            if (typeof hint === 'string' && Object.hasOwn(highEntropy, hint)) {
              result[hint] = highEntropy[hint];
            }
          }
          return Promise.resolve(result);
        },
        toJSON: () => ({ brands, mobile: false, platform: ${JSON.stringify(UA_PLATFORM)} })
      };
      const define = (target, key, value) => {
        try {
          Object.defineProperty(target, key, { configurable: true, enumerable: true, get: () => value });
          return true;
        } catch {
          return false;
        }
      };
      if (!define(Navigator.prototype, 'userAgentData', uaData)) {
        define(navigator, 'userAgentData', uaData);
      }
      if (!define(Navigator.prototype, 'userAgent', ${JSON.stringify(WINDOWS_CHROME_UA)})) {
        define(navigator, 'userAgent', ${JSON.stringify(WINDOWS_CHROME_UA)});
      }
      if (!define(Navigator.prototype, 'appVersion', ${JSON.stringify(WINDOWS_CHROME_APP_VERSION)})) {
        define(navigator, 'appVersion', ${JSON.stringify(WINDOWS_CHROME_APP_VERSION)});
      }
      define(Navigator.prototype, 'webdriver', false);
    } catch {
      // Never break the page for a fingerprint cleanup failure.
    }
  })();`;
}
