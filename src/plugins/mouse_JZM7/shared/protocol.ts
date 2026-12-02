import {
  MOUSE_BUTTON_IDS,
  type ButtonBinding,
  type DeviceCommand,
  type MouseButtonId,
  type MouseMacro,
  type MouseProfile,
  type MouseSensitivity,
  type MouseState,
} from "./types";
import {
  hidUsageForWindowsKey,
  macroCode,
  normalizeHex,
} from "./keyboard";

export const POLLING_RATES = [125, 250, 500, 1000];
export const DEBOUNCE_VALUES = [2, 4, 8];
export const DEFAULT_SENSITIVITIES: MouseSensitivity[] = [
  { level: 1, value: 400, color: "#FF0000" },
  { level: 2, value: 800, color: "#FFFF00" },
  { level: 3, value: 1600, color: "#0000FF" },
  { level: 4, value: 2400, color: "#00FF00" },
  { level: 5, value: 3200, color: "#00FFFF" },
  { level: 6, value: 5000, color: "#3815FB" },
  { level: 7, value: 12000, color: "#FF8000" },
];

const DEFAULT_CODES: Record<MouseButtonId, string> = {
  left: "040100",
  right: "040200",
  wheel_click: "040400",
  key_4: "040800",
  key_5: "041000",
  dpi_key: "ffffff",
};

const DEFAULT_TITLES: Record<MouseButtonId, string> = {
  left: "鼠标左键",
  right: "鼠标右键",
  wheel_click: "鼠标中键",
  key_4: "后退",
  key_5: "前进",
  dpi_key: "DPI 键",
};

const MACRO_CHUNK_BYTES = 55;

function binding(id: MouseButtonId): ButtonBinding {
  return {
    id,
    title: DEFAULT_TITLES[id],
    code: DEFAULT_CODES[id],
    macroId: "",
    macroLoopCount: "0",
  };
}

export function createDefaultProfile(index: number): MouseProfile {
  return {
    id: String(index),
    name: `配置 ${index}`,
    rateIndex: 3,
    dpiIndex: 2,
    levelIndex: 4,
    lodIndex: 0,
    debounceIndex: 1,
    batteryLed: false,
    wakeUp: false,
    sensitivities: structuredClone(DEFAULT_SENSITIVITIES),
    bindings: Object.fromEntries(
      MOUSE_BUTTON_IDS.map((id) => [id, binding(id)]),
    ) as Record<MouseButtonId, ButtonBinding>,
    macros: [],
    presetTexts: [],
  };
}

export function createDefaultState(): MouseState {
  return {
    version: 1,
    activeProfileId: "1",
    profiles: [1, 2, 3].map(createDefaultProfile),
    legacyImported: false,
  };
}

function clampInteger(value: unknown, min: number, max: number, fallback: number) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.max(min, Math.min(max, Math.round(number)));
}

function color(value: unknown, fallback: string): string {
  const normalized = typeof value === "string" ? value.trim().toUpperCase() : "";
  return /^#[0-9A-F]{6}$/.test(normalized) ? normalized : fallback;
}

export function sanitizeProfile(
  input: Partial<MouseProfile>,
  fallback: MouseProfile,
): MouseProfile {
  const sensitivities = Array.from({ length: 7 }, (_, index) => {
    const source = input.sensitivities?.[index];
    const base = fallback.sensitivities[index] ?? DEFAULT_SENSITIVITIES[index];
    return {
      level: index + 1,
      value: clampInteger(source?.value, 100, 12000, base.value),
      color: color(source?.color, base.color),
    };
  });
  const bindings = Object.fromEntries(
    MOUSE_BUTTON_IDS.map((id) => {
      const source = input.bindings?.[id];
      const base = fallback.bindings[id] ?? binding(id);
      return [
        id,
        {
          id,
          title:
            typeof source?.title === "string"
              ? source.title.slice(0, 80)
              : base.title,
          code: normalizeHex(source?.code ?? base.code) || "ffffff",
          macroId:
            typeof source?.macroId === "string"
              ? source.macroId.slice(0, 80)
              : base.macroId,
          macroLoopCount:
            typeof source?.macroLoopCount === "string"
              ? source.macroLoopCount.slice(0, 8)
              : base.macroLoopCount,
        } satisfies ButtonBinding,
      ] as const;
    }),
  ) as Record<MouseButtonId, ButtonBinding>;
  return {
    id: fallback.id,
    name:
      typeof input.name === "string" && input.name.trim()
        ? input.name.trim().slice(0, 30)
        : fallback.name,
    rateIndex: clampInteger(input.rateIndex, 0, 3, fallback.rateIndex),
    dpiIndex: clampInteger(input.dpiIndex, 0, 6, fallback.dpiIndex),
    levelIndex: clampInteger(input.levelIndex, 0, 4, fallback.levelIndex),
    lodIndex: clampInteger(input.lodIndex, 0, 1, fallback.lodIndex),
    debounceIndex: clampInteger(
      input.debounceIndex,
      0,
      2,
      fallback.debounceIndex,
    ),
    batteryLed: !!input.batteryLed,
    wakeUp: !!input.wakeUp,
    sensitivities,
    bindings,
    macros: Array.isArray(input.macros)
      ? input.macros.slice(0, 100).map((macro, index) => ({
          id:
            typeof macro.id === "string" && macro.id
              ? macro.id.slice(0, 80)
              : String(Date.now() + index),
          title:
            typeof macro.title === "string" && macro.title.trim()
              ? macro.title.trim().slice(0, 40)
              : `宏 ${index + 1}`,
          steps: Array.isArray(macro.steps)
            ? macro.steps.slice(0, 500).map((step) => ({
                delayMs: clampInteger(step.delayMs, 0, 60000, 0),
                down: !!step.down,
                label:
                  typeof step.label === "string"
                    ? step.label.slice(0, 40)
                    : "Key",
                windowsKeyCode: clampInteger(
                  step.windowsKeyCode,
                  0,
                  255,
                  0,
                ),
              }))
            : [],
          loopCount: clampInteger(macro.loopCount, 0, 0xffff, 0),
        }))
      : [],
    presetTexts: Array.isArray(input.presetTexts)
      ? input.presetTexts.slice(0, 100).map((preset, index) => ({
          id:
            typeof preset.id === "string" && preset.id
              ? preset.id.slice(0, 80)
              : String(Date.now() + index),
          title:
            typeof preset.title === "string" && preset.title.trim()
              ? preset.title.trim().slice(0, 40)
              : `文本 ${index + 1}`,
          content:
            typeof preset.content === "string"
              ? preset.content.slice(0, 10000)
              : "",
        }))
      : [],
  };
}

function hexBytes(value: string): number[] {
  const normalized = normalizeHex(value);
  const even = normalized.length % 2 === 0
    ? normalized
    : `${normalized}0`;
  return Array.from({ length: even.length / 2 }, (_, index) =>
    Number.parseInt(even.slice(index * 2, index * 2 + 2), 16),
  );
}

export function encodeMacro(macro: MouseMacro): number[] {
  return macro.steps.flatMap((step) =>
    macroCode(step.windowsKeyCode, step.down, step.delayMs),
  );
}

export function validateProfileForApply(profile: MouseProfile): string[] {
  const errors: string[] = [];
  const checked = new Set<string>();
  for (const id of ["key_4", "key_5"] as const) {
    const binding = profile.bindings[id];
    if (!binding.code.startsWith("10")) continue;
    const macro = profile.macros.find(
      (candidate) =>
        candidate.id === binding.macroId ||
        candidate.title === binding.title,
    );
    if (!macro || macro.steps.length === 0 || checked.has(macro.id)) {
      continue;
    }
    checked.add(macro.id);
    if (macroAsShortcut(macro)) continue;
    const length = encodeMacro(macro).length;
    if (length > 255) {
      errors.push(
        `宏“${macro.title}”编码后为 ${length} 字节，超过设备上限 255 字节，请拆分`,
      );
    }
  }
  return errors;
}

function modifierMask(keyCode: number): number | null {
  return (
    {
      91: 0x08,
      92: 0x80,
      160: 0x02,
      161: 0x20,
      162: 0x01,
      163: 0x10,
      164: 0x04,
      165: 0x40,
    }[keyCode] ?? null
  );
}

export function macroAsShortcut(macro: MouseMacro): string | null {
  if (macro.steps.length !== 4) return null;
  const [modifierDown, keyDown, keyUp, modifierUp] = macro.steps;
  if (
    !modifierDown.down ||
    !keyDown.down ||
    keyUp.down ||
    modifierUp.down ||
    modifierDown.windowsKeyCode !== modifierUp.windowsKeyCode ||
    keyDown.windowsKeyCode !== keyUp.windowsKeyCode
  ) {
    return null;
  }
  const mask = modifierMask(modifierDown.windowsKeyCode);
  const usage = hidUsageForWindowsKey(keyDown.windowsKeyCode);
  if (!mask || !usage) return null;
  return `05${mask.toString(16).padStart(2, "0").toUpperCase()}${usage
    .toString(16)
    .padStart(2, "0")
    .toUpperCase()}`;
}

export function buildPerformancePlan(profile: MouseProfile): DeviceCommand[] {
  const activeIndex = Math.max(
    0,
    Math.min(profile.dpiIndex, profile.levelIndex + 1),
  );
  const levelCount = profile.levelIndex + 2;
  const dpiBytes: number[] = [activeIndex + 1];
  const colors: number[] = [];
  for (let index = 0; index < 7; index += 1) {
    if (index < levelCount) {
      const value = Math.max(
        100,
        Math.min(12000, profile.sensitivities[index]?.value ?? DEFAULT_SENSITIVITIES[index].value),
      );
      dpiBytes.push(Math.floor(value / 50) & 0xff, 0x00);
    } else {
      dpiBytes.push(0x00, 0x00);
    }
    colors.push(index + 1);
  }
  dpiBytes.push(0x00, ...colors);
  for (let index = 0; index < 7; index += 1) {
    if (index < levelCount) {
      const value = color(
        profile.sensitivities[index]?.color,
        DEFAULT_SENSITIVITIES[index].color,
      );
      dpiBytes.push(
        Number.parseInt(value.slice(1, 3), 16),
        Number.parseInt(value.slice(3, 5), 16),
        Number.parseInt(value.slice(5, 7), 16),
      );
    } else {
      dpiBytes.push(0x00, 0x00, 0x00);
    }
  }
  const dpiInner = [0x44, dpiBytes.length, ...dpiBytes];
  const lodValue = profile.lodIndex > 0 ? 0x02 : 0x01;
  const debounce = DEBOUNCE_VALUES[profile.debounceIndex] ?? 4;
  const rate = profile.rateIndex < 0 ? 2 : profile.rateIndex;
  return [
    {
      type: "vendor",
      label: "DPI",
      payload: [0x01, dpiInner.length, ...dpiInner],
    },
    {
      type: "vendor",
      label: "LOD",
      payload: [0x01, 0x03, 0x4c, 0x03, lodValue],
    },
    {
      type: "vendor",
      label: "防抖",
      payload: [0x01, 0x03, 0x4e, 0x03, debounce],
    },
    {
      type: "vendor",
      label: "轮询率",
      payload: [0x01, 0x03, 0x40, 0x03, rate],
    },
  ];
}

export function buildButtonPlan(profile: MouseProfile): DeviceCommand[] {
  const commands: DeviceCommand[] = [];
  let macroIndex = 0;
  for (const id of ["key_4", "key_5"] as const) {
    const position = MOUSE_BUTTON_IDS.indexOf(id) + 1;
    const setting = profile.bindings[id];
    if (setting.code.startsWith("10")) {
      const macro = profile.macros.find(
        (candidate) =>
          candidate.id === setting.macroId ||
          candidate.title === setting.title,
      );
      if (macro && macro.steps.length > 0) {
        const shortcut = macroAsShortcut(macro);
        if (shortcut) {
          const keycode = hexBytes(shortcut);
          while (keycode.length < 5) keycode.push(0);
          commands.push({
            type: "keymap",
            label: `${macro.title} 快捷键`,
            index: position,
            code: keycode,
          });
          continue;
        }
        const bytes = encodeMacro(macro);
        for (let offset = 0; offset < bytes.length; offset += MACRO_CHUNK_BYTES) {
          commands.push({
            type: "macro",
            label: `${macro.title} ${offset + 1}-${Math.min(
              offset + MACRO_CHUNK_BYTES,
              bytes.length,
            )}`,
            index: macroIndex,
            offset,
            total: bytes.length,
            code: bytes.slice(offset, offset + MACRO_CHUNK_BYTES),
          });
        }
        const loop = Math.max(
          0,
          Math.min(0xffff, Number(setting.macroLoopCount) || macro.loopCount || 0),
        );
        const loopBytes = [
          (loop >> 8) & 0xff,
          loop & 0xff,
        ];
        const keycode = [
          0x10,
          macroIndex & 0xff,
          0x77,
          ...loopBytes,
        ];
        commands.push({
          type: "keymap",
          label: `${macro.title} 按键槽`,
          index: position,
          code: keycode,
        });
        macroIndex += 1;
        continue;
      }
      commands.push({
        type: "keymap",
        label: `${id} 默认`,
        index: position,
        code: [0xff, 0xff, 0xff, 0x00, 0x00],
      });
      continue;
    }
    const code = (
      setting.code.toUpperCase() === DEFAULT_CODES[id].toUpperCase()
        ? "ffffff"
        : setting.code || "ffffff"
    );
    const keycode = hexBytes(code).slice(0, 5);
    while (keycode.length < 5) keycode.push(0);
    commands.push({
      type: "keymap",
      label: `${id} 映射`,
      index: position,
      code: keycode,
    });
  }
  return commands;
}

export function buildApplyPlan(profile: MouseProfile): DeviceCommand[] {
  return [...buildPerformancePlan(profile), ...buildButtonPlan(profile)];
}

export function profileDataIsValid(profile: MouseProfile): boolean {
  return (
    profile.id.length > 0 &&
    profile.bindings &&
    MOUSE_BUTTON_IDS.every((id) => !!profile.bindings[id]) &&
    profile.sensitivities.length >= 2
  );
}
