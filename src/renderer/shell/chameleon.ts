export type RgbTuple = [number, number, number];

const faviconSampleCache = new Map<string, string | null>();
const MAX_SAMPLE_CACHE = 150;
let sharedCanvas: HTMLCanvasElement | null = null;

export function parseHexRgb(rawHex: string | null | undefined): RgbTuple | null {
  if (!rawHex) return null;
  const trimmed = rawHex.trim();
  const shortMatch = /^#([0-9a-fA-F]{3})$/.exec(trimmed);
  if (shortMatch) {
    const [r, g, b] = shortMatch[1].split('').map((c) => parseInt(c + c, 16));
    return [r, g, b];
  }
  const fullMatch = /^#([0-9a-fA-F]{6})([0-9a-fA-F]{2})?$/.exec(trimmed);
  if (fullMatch) {
    const hex = fullMatch[1];
    return [
      parseInt(hex.slice(0, 2), 16),
      parseInt(hex.slice(2, 4), 16),
      parseInt(hex.slice(4, 6), 16)
    ];
  }
  const rgbMatch = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/i.exec(trimmed);
  if (rgbMatch) {
    return [
      Math.min(255, Number(rgbMatch[1])),
      Math.min(255, Number(rgbMatch[2])),
      Math.min(255, Number(rgbMatch[3]))
    ];
  }
  return null;
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;

  if (max === min) {
    return [0, 0, l];
  }

  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) {
    h = (gn - bn) / d + (gn < bn ? 6 : 0);
  } else if (max === gn) {
    h = (bn - rn) / d + 2;
  } else {
    h = (rn - gn) / d + 4;
  }
  return [h / 6, s, l];
}

function hueToRgb(p: number, q: number, t: number): number {
  let nt = t;
  if (nt < 0) nt += 1;
  if (nt > 1) nt -= 1;
  if (nt < 1 / 6) return p + (q - p) * 6 * nt;
  if (nt < 1 / 2) return q;
  if (nt < 2 / 3) return p + (q - p) * (2 / 3 - nt) * 6;
  return p;
}

function hslToRgb(h: number, s: number, l: number): RgbTuple {
  if (s === 0) {
    const v = Math.round(l * 255);
    return [v, v, v];
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [
    Math.round(hueToRgb(p, q, h + 1 / 3) * 255),
    Math.round(hueToRgb(p, q, h) * 255),
    Math.round(hueToRgb(p, q, h - 1 / 3) * 255)
  ];
}

/**
 * Clamp site or tint color into a calm atmospheric glass tint that preserves contrast.
 */
export function clampChameleonRgb(
  rgb: RgbTuple,
  effectiveDark: boolean,
  mixWeight = 0.4
): RgbTuple | null {
  const [h, s] = rgbToHsl(rgb[0], rgb[1], rgb[2]);
  if (s < 0.1) return null;

  const clampedS = Math.min(0.54, Math.max(0.24, s));
  const targetL = effectiveDark ? 0.2 : 0.91;
  const accentRgb = hslToRgb(h, clampedS, targetL);
  const neutral: RgbTuple = effectiveDark ? [24, 26, 31] : [248, 250, 254];

  return [
    Math.round(neutral[0] + (accentRgb[0] - neutral[0]) * mixWeight),
    Math.round(neutral[1] + (accentRgb[1] - neutral[1]) * mixWeight),
    Math.round(neutral[2] + (accentRgb[2] - neutral[2]) * mixWeight)
  ];
}

export function tintHexToShellRgb(hex: string, effectiveDark: boolean): string | null {
  const rgb = parseHexRgb(hex);
  if (!rgb) return null;
  const [h, s] = rgbToHsl(rgb[0], rgb[1], rgb[2]);
  const targetL = effectiveDark ? 0.18 : 0.92;
  const clamped = hslToRgb(h, Math.min(0.68, s), targetL);
  return `${clamped[0]}, ${clamped[1]}, ${clamped[2]}`;
}

function setSampleCache(key: string, value: string | null): string | null {
  if (faviconSampleCache.size >= MAX_SAMPLE_CACHE) {
    const oldest = faviconSampleCache.keys().next().value;
    if (oldest !== undefined) faviconSampleCache.delete(oldest);
  }
  faviconSampleCache.set(key, value);
  return value;
}

export async function sampleFaviconColor(faviconUrl: string): Promise<string | null> {
  if (!faviconUrl) return null;
  if (faviconSampleCache.has(faviconUrl)) {
    return faviconSampleCache.get(faviconUrl) ?? null;
  }

  try {
    const dataUrl = await window.aphrodite.fetchFaviconDataUrl(faviconUrl);
    if (!dataUrl) {
      return setSampleCache(faviconUrl, null);
    }

    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Favicon decode failed'));
      el.src = dataUrl;
    });

    if (!sharedCanvas) {
      sharedCanvas = document.createElement('canvas');
      sharedCanvas.width = 16;
      sharedCanvas.height = 16;
    }

    const ctx = sharedCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return setSampleCache(faviconUrl, null);

    ctx.clearRect(0, 0, 16, 16);
    ctx.drawImage(img, 0, 0, 16, 16);
    const { data } = ctx.getImageData(0, 0, 16, 16);

    let rSum = 0;
    let gSum = 0;
    let bSum = 0;
    let weightSum = 0;

    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3];
      if (a < 110) continue;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      if (max < 24 || min > 235) continue;

      const satWeight = 0.25 + (max - min) / 255;
      rSum += r * satWeight;
      gSum += g * satWeight;
      bSum += b * satWeight;
      weightSum += satWeight;
    }

    if (weightSum === 0) {
      return setSampleCache(faviconUrl, null);
    }

    const toHex = (n: number) => Math.round(n / weightSum).toString(16).padStart(2, '0');
    const hex = `#${toHex(rSum)}${toHex(gSum)}${toHex(bSum)}`;
    return setSampleCache(faviconUrl, hex);
  } catch {
    return setSampleCache(faviconUrl, null);
  }
}
