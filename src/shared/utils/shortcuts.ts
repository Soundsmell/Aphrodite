import {
  DEFAULT_SHORTCUT_BINDINGS,
  SHORTCUT_ACTIONS,
  type ShortcutAction,
  type ShortcutBindings
} from '../types/settings';

interface ShortcutEventLike {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  control?: boolean;
  meta?: boolean;
  alt?: boolean;
  shift?: boolean;
}

const KEY_NAMES: Record<string, string> = {
  ' ': 'Space',
  '+': 'Plus',
  plus: 'Plus',
  spacebar: 'Space',
  arrowup: 'ArrowUp',
  arrowdown: 'ArrowDown',
  arrowleft: 'ArrowLeft',
  arrowright: 'ArrowRight',
  pageup: 'PageUp',
  pagedown: 'PageDown',
  escape: 'Escape',
  esc: 'Escape',
  enter: 'Enter',
  tab: 'Tab',
  backspace: 'Backspace',
  delete: 'Delete',
  home: 'Home',
  end: 'End'
};

function canonicalKey(rawKey: string): string | null {
  const key = rawKey.trim();
  if (!key || /^(control|ctrl|shift|alt|meta|os|cmd|command)$/i.test(key)) return null;
  const named = KEY_NAMES[key.toLowerCase()];
  if (named) return named;
  if (/^f([1-9]|1\d|2[0-4])$/i.test(key)) return key.toUpperCase();
  if (key.length === 1) return key.toUpperCase();
  return key[0].toUpperCase() + key.slice(1);
}

export function shortcutFromKeyboardEvent(event: ShortcutEventLike): string | null {
  const key = canonicalKey(event.key);
  if (!key) return null;
  const parts: string[] = [];
  if (event.ctrlKey || event.control || event.metaKey || event.meta) parts.push('Ctrl');
  if (event.altKey || event.alt) parts.push('Alt');
  if (event.shiftKey || event.shift) parts.push('Shift');
  parts.push(key);
  if (parts.length === 1 && !/^F(?:[1-9]|1\d|2[0-4])$/.test(key)) return null;
  return parts.join('+');
}

export function normalizeShortcut(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  const tokens = raw.split('+').map((part) => part.trim()).filter(Boolean);
  if (tokens.length === 0) return null;
  const rawKey = tokens.pop() ?? '';
  const key = canonicalKey(rawKey);
  if (!key) return null;
  const modifiers = new Set(tokens.map((token) => token.toLowerCase()));
  const parts: string[] = [];
  if (
    modifiers.has('ctrl') ||
    modifiers.has('control') ||
    modifiers.has('cmd') ||
    modifiers.has('command') ||
    modifiers.has('meta') ||
    modifiers.has('win')
  ) {
    parts.push('Ctrl');
  }
  if (modifiers.has('alt')) parts.push('Alt');
  if (modifiers.has('shift')) parts.push('Shift');
  if (modifiers.size > parts.length) return null;
  parts.push(key);
  if (parts.length === 1 && !/^F(?:[1-9]|1\d|2[0-4])$/.test(key)) return null;
  return parts.join('+');
}

export function matchesShortcut(event: ShortcutEventLike, binding: string): boolean {
  const pressed = shortcutFromKeyboardEvent({
    key: event.key,
    ctrlKey: event.ctrlKey || event.control || event.metaKey || event.meta,
    altKey: event.altKey || event.alt,
    shiftKey: event.shiftKey || event.shift,
    metaKey: false,
    meta: false
  });
  return pressed !== null && pressed === normalizeShortcut(binding);
}

export function sanitizeShortcutBindings(
  input: unknown,
  base: ShortcutBindings = DEFAULT_SHORTCUT_BINDINGS
): ShortcutBindings {
  const candidate = input && typeof input === 'object'
    ? input as Partial<Record<ShortcutAction, unknown>>
    : {};
  const output = { ...base };
  const assigned = new Set<ShortcutAction>();
  const used = new Set<string>();

  // Pass 1: apply valid explicit overrides without duplicates
  for (const action of SHORTCUT_ACTIONS) {
    const value = candidate[action];
    if (typeof value !== 'string') continue;
    const normalized = normalizeShortcut(value);
    if (normalized && !used.has(normalized)) {
      output[action] = normalized;
      assigned.add(action);
      used.add(normalized);
    }
  }

  // Pass 2: fill remaining actions from base, then defaults, avoiding collisions
  const fallbackPool = Object.values(DEFAULT_SHORTCUT_BINDINGS);
  for (const action of SHORTCUT_ACTIONS) {
    if (assigned.has(action)) continue;
    const baseVal = normalizeShortcut(base[action]);
    const defaultVal = DEFAULT_SHORTCUT_BINDINGS[action];
    if (baseVal && !used.has(baseVal)) {
      output[action] = baseVal;
      used.add(baseVal);
    } else if (!used.has(defaultVal)) {
      output[action] = defaultVal;
      used.add(defaultVal);
    } else {
      const spare = fallbackPool.find((val) => !used.has(val));
      if (spare) {
        output[action] = spare;
        used.add(spare);
      }
    }
  }
  return output;
}
