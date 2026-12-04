import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { net, protocol } from 'electron';
import { isSafeNavigationUrl } from '@shared/utils/url';

const ALLOWED_MEDIA_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.avif',
  '.gif',
  '.mp4',
  '.webm'
]);

const MAX_FAVICON_BYTES = 262_144;
const MAX_FAVICON_CACHE_ENTRIES = 128;
const faviconCache = new Map<string, string | null>();
const faviconInFlight = new Map<string, Promise<string | null>>();

export function registerMediaSchemePrivilege(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: 'aphrodite-media',
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        stream: true
      }
    }
  ]);
}

export function registerMediaProtocolHandler(getApprovedPath: () => string): void {
  protocol.handle('aphrodite-media', async (request) => {
    const approvedPath = getApprovedPath().trim();
    if (!approvedPath) {
      return new Response('Not Found', { status: 404 });
    }

    const ext = path.extname(approvedPath).toLowerCase();
    if (!ALLOWED_MEDIA_EXTENSIONS.has(ext)) {
      return new Response('Not Found', { status: 404 });
    }

    try {
      const st = await fs.promises.stat(approvedPath);
      if (!st.isFile()) {
        return new Response('Not Found', { status: 404 });
      }
      return await net.fetch(pathToFileURL(approvedPath).toString(), {
        headers: request.headers
      });
    } catch {
      return new Response('Not Found', { status: 404 });
    }
  });
}

async function cancelResponseBody(response: Response): Promise<void> {
  try {
    await response.body?.cancel();
  } catch {
    // Ignore an already closed or consumed response body.
  }
}

function cacheFaviconResult(key: string, value: string | null): string | null {
  if (faviconCache.size >= MAX_FAVICON_CACHE_ENTRIES) {
    const oldestKey = faviconCache.keys().next().value;
    if (oldestKey !== undefined) {
      faviconCache.delete(oldestKey);
    }
  }
  faviconCache.set(key, value);
  return value;
}

async function fetchAndCacheFaviconDataUrl(rawUrl: string): Promise<string | null> {
  try {
    const response = await net.fetch(rawUrl, {
      signal: AbortSignal.timeout(2500)
    });
    if (!response.ok) {
      await cancelResponseBody(response);
      return cacheFaviconResult(rawUrl, null);
    }

    const rawContentType = response.headers.get('content-type') ?? '';
    const mime = rawContentType.split(';')[0]?.trim().toLowerCase() ?? '';
    if (!mime.startsWith('image/')) {
      await cancelResponseBody(response);
      return cacheFaviconResult(rawUrl, null);
    }

    const declaredLength = Number(response.headers.get('content-length'));
    if (Number.isFinite(declaredLength) && declaredLength > MAX_FAVICON_BYTES) {
      await cancelResponseBody(response);
      return cacheFaviconResult(rawUrl, null);
    }
    if (!response.body) return cacheFaviconResult(rawUrl, null);

    // Stop at the limit instead of buffering an arbitrarily large response.
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let byteLength = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      byteLength += value.byteLength;
      if (byteLength > MAX_FAVICON_BYTES) {
        await reader.cancel();
        return cacheFaviconResult(rawUrl, null);
      }
      chunks.push(value);
    }
    if (byteLength === 0) return cacheFaviconResult(rawUrl, null);

    const base64 = Buffer.concat(chunks, byteLength).toString('base64');
    return cacheFaviconResult(rawUrl, `data:${mime};base64,${base64}`);
  } catch {
    return cacheFaviconResult(rawUrl, null);
  }
}

export async function fetchSafeFaviconDataUrl(rawUrl: string): Promise<string | null> {
  if (!rawUrl || !isSafeNavigationUrl(rawUrl) || /^about:/i.test(rawUrl)) {
    return null;
  }
  if (faviconCache.has(rawUrl)) return faviconCache.get(rawUrl) ?? null;

  const existing = faviconInFlight.get(rawUrl);
  if (existing) return existing;

  const request = fetchAndCacheFaviconDataUrl(rawUrl);
  faviconInFlight.set(rawUrl, request);
  try {
    return await request;
  } finally {
    if (faviconInFlight.get(rawUrl) === request) faviconInFlight.delete(rawUrl);
  }
}
