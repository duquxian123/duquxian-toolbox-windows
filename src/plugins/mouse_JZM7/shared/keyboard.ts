import type { MacroStep } from "./types";

const HID_BY_WINDOWS_KEY: Record<number, number> = {
  8: 0x2a,
  9: 0x2b,
  13: 0x28,
  27: 0x29,
  32: 0x2c,
  33: 0x4b,
  34: 0x4e,
  35: 0x4d,
  36: 0x4a,
  37: 0x50,
  38: 0x52,
  39: 0x4f,
  40: 0x51,
  45: 0x49,
  46: 0x4c,
  48: 0x27,
  49: 0x1e,
  50: 0x1f,
  51: 0x20,
  52: 0x21,
  53: 0x22,
  54: 0x23,
  55: 0x24,
  56: 0x25,
  57: 0x26,
  65: 0x04,
  66: 0x05,
  67: 0x06,
  68: 0x07,
  69: 0x08,
  70: 0x09,
  71: 0x0a,
  72: 0x0b,
  73: 0x0c,
  74: 0x0d,
  75: 0x0e,
  76: 0x0f,
  77: 0x10,
  78: 0x11,
  79: 0x12,
  80: 0x13,
  81: 0x14,
  82: 0x15,
  83: 0x16,
  84: 0x17,
  85: 0x18,
  86: 0x19,
  87: 0x1a,
  88: 0x1b,
  89: 0x1c,
  90: 0x1d,
  112: 0x3a,
  113: 0x3b,
  114: 0x3c,
  115: 0x3d,
  116: 0x3e,
  117: 0x3f,
  118: 0x40,
  119: 0x41,
  120: 0x42,
  121: 0x43,
  122: 0x44,
  123: 0x45,
  186: 0x33,
  187: 0x2e,
  188: 0x36,
  189: 0x2d,
  190: 0x37,
  191: 0x38,
  192: 0x35,
  219: 0x2f,
  220: 0x31,
  221: 0x30,
  222: 0x34,
};

const SPECIAL_MACRO_KEYS: Record<number, string> = {
  91: "010800",
  92: "018000",
  160: "010200",
  161: "012000",
  162: "010100",
  163: "011000",
  164: "010400",
  165: "014000",
};

const VK_BY_LABEL: Record<string, number> = {
  backspace: 8,
  tab: 9,
  enter: 13,
  return: 13,
  escape: 27,
  esc: 27,
  space: 32,
  pageup: 33,
  pagedown: 34,
  end: 35,
  home: 36,
  left: 37,
  up: 38,
  right: 39,
  down: 40,
  insert: 45,
  delete: 46,
  "leftshift": 160,
  "rightshift": 161,
  "leftctrl": 162,
  "rightctrl": 163,
  "leftalt": 164,
  "rightalt": 165,
  "lshift": 160,
  "rshift": 161,
  "lctrl": 162,
  "rctrl": 163,
  "lalt": 164,
  "ralt": 165,
  "leftwin": 91,
  "rightwin": 92,
  "lwin": 91,
  "rwin": 92,
};

const SHORTCUT_KEYS: Record<string, number> = {
  backspace: 8,
  tab: 9,
  enter: 13,
  escape: 27,
  esc: 27,
  space: 32,
  pageup: 33,
  pagedown: 34,
  end: 35,
  home: 36,
  left: 37,
  up: 38,
  right: 39,
  down: 40,
  insert: 45,
  delete: 46,
  "-": 189,
  "=": 187,
  "[": 219,
  "]": 221,
  "\\": 220,
  ";": 186,
  "'": 222,
  ",": 188,
  ".": 190,
  "/": 191,
  "`": 192,
};

export interface RecordedKey {
  label: string;
  windowsKeyCode: number;
}

export function bindingFromKeyboardEvent(event: {
  code: string;
  key: string;
  keyCode: number;
  location?: number;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  metaKey: boolean;
}): { code: string; title: string } | null {
  if (["Shift", "Control", "Alt", "Meta"].includes(event.key)) return null;
  const key = keyFromKeyboardEvent(event);
  const usage = hidUsageForWindowsKey(key.windowsKeyCode);
  if (!usage) return null;
  let mask = 0;
  const labels: string[] = [];
  if (event.ctrlKey) {
    mask |= 0x01;
    labels.push("Ctrl");
  }
  if (event.shiftKey) {
    mask |= 0x02;
    labels.push("Shift");
  }
  if (event.altKey) {
    mask |= 0x04;
    labels.push("Alt");
  }
  if (event.metaKey) {
    mask |= 0x08;
    labels.push("Win");
  }
  labels.push(key.label);
  return {
    code: mask
      ? `05${mask.toString(16).padStart(2, "0").toUpperCase()}${usage
          .toString(16)
          .padStart(2, "0")
          .toUpperCase()}`
      : `00${usage.toString(16).padStart(2, "0").toUpperCase()}00`,
    title: labels.join("+"),
  };
}

export function normalizeHex(value: string, maxBytes = 16): string {
  const normalized = value.replace(/[^0-9a-f]/gi, "").toUpperCase();
  return normalized.slice(0, maxBytes * 2);
}

export function hidUsageForWindowsKey(keyCode: number): number | null {
  return HID_BY_WINDOWS_KEY[keyCode] ?? null;
}

export function keyFromKeyboardEvent(event: {
  code: string;
  key: string;
  keyCode: number;
  location?: number;
}): RecordedKey {
  const code = event.code;
  const left = event.location !== 2;
  const special: Record<string, number> = {
    ShiftLeft: 160,
    ShiftRight: 161,
    ControlLeft: 162,
    ControlRight: 163,
    AltLeft: 164,
    AltRight: 165,
    MetaLeft: 91,
    MetaRight: 92,
  };
  const detectedWindowsKey =
    special[code] ??
    (code.startsWith("Shift") ? (left ? 160 : 161) : 0);
  const windowsKeyCode = detectedWindowsKey || event.keyCode;
  const label =
    code === "Space"
      ? "Space"
      : code.startsWith("Key")
        ? code.slice(3)
        : code.startsWith("Digit")
          ? code.slice(5)
          : code === "NumpadAdd"
            ? "+"
            : code === "NumpadSubtract"
              ? "-"
              : code === "NumpadMultiply"
                ? "*"
                : code === "NumpadDivide"
                  ? "/"
                  : code === "NumpadDecimal"
                    ? "."
                    : code.replace(/^Numpad/, "");
  return {
    label: label || event.key,
    windowsKeyCode: windowsKeyCode || event.keyCode,
  };
}

export function windowsKeyCodeFromLabel(label: string): number {
  const normalized = label.trim().toLowerCase();
  if (VK_BY_LABEL[normalized]) return VK_BY_LABEL[normalized];
  if (/^f([1-9]|1[0-2])$/.test(normalized)) {
    return 111 + Number(normalized.slice(1));
  }
  if (/^[a-z]$/.test(normalized)) return normalized.toUpperCase().charCodeAt(0);
  if (/^[0-9]$/.test(normalized)) return normalized.charCodeAt(0);
  return SHORTCUT_KEYS[normalized] ?? 0;
}

export function shortcutFromText(
  input: string,
): { code: string; title: string } | null {
  const parts = input
    .split("+")
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length === 0) return null;
  const key = parts.at(-1) ?? "";
  const modifiers = new Set(parts.slice(0, -1).map((part) => part.toLowerCase()));
  let windowsKey = SHORTCUT_KEYS[key.toLowerCase()] ?? 0;
  if (!windowsKey && /^[a-z]$/i.test(key)) {
    windowsKey = key.toUpperCase().charCodeAt(0);
  }
  if (!windowsKey && /^[0-9]$/.test(key)) {
    windowsKey = key.charCodeAt(0);
  }
  if (!windowsKey && /^f([1-9]|1[0-2])$/i.test(key)) {
    windowsKey = 111 + Number(key.slice(1));
  }
  const usage = hidUsageForWindowsKey(windowsKey);
  if (!usage) return null;
  let mask = 0;
  if (modifiers.has("ctrl") || modifiers.has("control")) mask |= 0x01;
  if (modifiers.has("shift")) mask |= 0x02;
  if (modifiers.has("alt")) mask |= 0x04;
  if (modifiers.has("win") || modifiers.has("meta")) mask |= 0x08;
  const code = mask
    ? `05${mask.toString(16).padStart(2, "0").toUpperCase()}${usage
        .toString(16)
        .padStart(2, "0")
        .toUpperCase()}`
    : `00${usage.toString(16).padStart(2, "0").toUpperCase()}00`;
  const labels: string[] = [];
  if (mask & 0x01) labels.push("Ctrl");
  if (mask & 0x02) labels.push("Shift");
  if (mask & 0x04) labels.push("Alt");
  if (mask & 0x08) labels.push("Win");
  labels.push(key);
  return { code, title: labels.join("+") };
}

export function macroCode(
  keyCode: number,
  down: boolean,
  delayMs: number,
): number[] {
  const special = SPECIAL_MACRO_KEYS[keyCode];
  const usage = hidUsageForWindowsKey(keyCode);
  if (!special && usage === null) return [];
  const token = special
    ? [
        Number.parseInt(special.slice(0, 2), 16),
        Number.parseInt(special.slice(2, 4), 16),
        Number.parseInt(special.slice(4, 6), 16),
      ]
    : [0x00, usage!, 0x00];
  if (down) {
    if (special) token[2] |= 0x80;
    else token[1] |= 0x80;
  }
  const delay = Math.max(0, Math.min(0xffff, Math.round(delayMs)));
  return [...token, delay & 0xff, (delay >> 8) & 0xff];
}

export function parseLegacyMacroStep(value: string): MacroStep | null {
  const match = value
    .trim()
    .match(/^\S+\s+(\d+)ms\s{1,}([↓↑])\s+(.+?)\s+(\d+)$/);
  if (!match) return null;
  const windowsKeyCode = Number(match[4]);
  const label = match[3].trim();
  return {
    delayMs: Number(match[1]),
    down: match[2] === "↓",
    label,
    windowsKeyCode:
      windowsKeyCode || windowsKeyCodeFromLabel(label),
  };
}
