import { app } from "electron";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { readJson } from "../../../main/fs-utils";
import { parseLegacyMacroStep } from "../shared/keyboard";
import {
  createDefaultProfile,
  sanitizeProfile,
} from "../shared/protocol";
import {
  MOUSE_BUTTON_IDS,
  type ButtonBinding,
  type MacroStep,
  type MouseButtonId,
  type MouseMacro,
  type MousePresetText,
  type MouseProfile,
  type MouseState,
} from "../shared/types";

type JsonObject = Record<string, unknown>;

function objectOf(value: unknown): JsonObject {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as JsonObject)
    : {};
}

function parseJsonString(value: unknown): unknown {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function friendlyTitle(value: unknown, fallback: string): string {
  const title = typeof value === "string" ? value : fallback;
  const labels: Record<string, string> = {
    button_left: "鼠标左键",
    button_right: "鼠标右键",
    button_middle: "鼠标中键",
    button_forward: "前进",
    button_backward: "后退",
    button_dpi: "DPI 键",
    button_copy: "复制",
    button_paste: "粘贴",
    button_play: "播放/暂停",
    button_vol_down: "音量减",
    button_vol_up: "音量加",
    button_vol_mute: "静音",
    button_player: "播放器",
    button_previous: "上一曲",
    button_next: "下一曲",
    button_email: "邮件",
    button_calculator: "计算器",
    button_none: "无动作",
    button_custom: "组合键",
  };
  return labels[title] ?? title;
}

function parseMacroSteps(value: unknown): MacroStep[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((entry) =>
      typeof entry === "string" ? parseLegacyMacroStep(entry) : null,
    )
    .filter((entry): entry is MacroStep => !!entry);
}

function parseMacros(value: unknown): MouseMacro[] {
  const parsed = parseJsonString(value);
  if (!Array.isArray(parsed)) return [];
  return parsed
    .map((raw, index) => {
      const macro = objectOf(raw);
      const id =
        typeof macro.id === "string" && macro.id
          ? macro.id
          : `${Date.now()}-${index}`;
      return {
        id,
        title:
          typeof macro.title === "string" && macro.title.trim()
            ? macro.title.trim()
            : `宏 ${index + 1}`,
        steps: parseMacroSteps(macro.MacroInfos),
        loopCount: 0,
      } satisfies MouseMacro;
    })
    .filter((macro) => macro.steps.length > 0);
}

function parsePresetTexts(value: unknown): MousePresetText[] {
  const parsed = parseJsonString(value);
  if (!Array.isArray(parsed)) return [];
  return parsed
    .map((raw, index) => {
      const preset = objectOf(raw);
      return {
        id:
          typeof preset.id === "string" && preset.id
            ? preset.id
            : `${Date.now()}-${index}`,
        title:
          typeof preset.title === "string" && preset.title.trim()
            ? preset.title.trim()
            : `文本 ${index + 1}`,
        content: typeof preset.content === "string" ? preset.content : "",
      } satisfies MousePresetText;
    })
    .filter((preset) => preset.title.length > 0);
}

function parseSensitivities(value: unknown) {
  const parsed = parseJsonString(value);
  if (!Array.isArray(parsed)) return [];
  return parsed.map((raw, index) => {
    const sensitivity = objectOf(raw);
    return {
      level: index + 1,
      value: Number(sensitivity.value) || 0,
      color:
        typeof sensitivity.color === "string"
          ? sensitivity.color
          : "#FFFFFF",
    };
  });
}

function parseBindings(raw: JsonObject): Partial<Record<MouseButtonId, ButtonBinding>> {
  const bindings: Partial<Record<MouseButtonId, ButtonBinding>> = {};
  for (const id of MOUSE_BUTTON_IDS) {
    const source = objectOf(raw[id]);
    if (Object.keys(source).length === 0) continue;
    bindings[id] = {
      id,
      title: friendlyTitle(source.title, id),
      code:
        typeof source.code === "string" && source.code
          ? source.code
          : "ffffff",
      macroId:
        typeof source.macro_id === "string" ? source.macro_id : "",
      macroLoopCount:
        typeof source.macro_loop_count === "string"
          ? source.macro_loop_count
          : "0",
    };
  }
  return bindings;
}

function parseProfile(raw: unknown, index: number): MouseProfile {
  const source = objectOf(raw);
  const fallback = createDefaultProfile(index);
  return sanitizeProfile(
    {
      id: String(index),
      name: `配置 ${index}`,
      rateIndex: Number(source.rateIndex),
      dpiIndex: Number(source.dpiIndex),
      levelIndex: Number(source.levelIndex),
      lodIndex: Number(source.lodIndex),
      debounceIndex: Number(source.debounceIndex),
      batteryLed: Number(source.batteryLed) !== 0,
      wakeUp: Number(source.wakeUp) !== 0,
      sensitivities: parseSensitivities(source.mousesensitys),
      bindings: parseBindings(source) as Record<MouseButtonId, ButtonBinding>,
      macros: parseMacros(source.mousemacro),
      presetTexts: parsePresetTexts(source.mousepresettext),
    },
    fallback,
  );
}

export function legacyConfigRoot(): string {
  return join(
    app.getPath("appData"),
    "JZM7Driver",
    "A10NearLink",
    "configs",
  );
}

export async function readLegacyState(): Promise<MouseState | null> {
  const root = legacyConfigRoot();
  let entries: string[];
  try {
    entries = (await readdir(root, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory() && /^Profile\d+$/i.test(entry.name))
      .map((entry) => entry.name)
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  } catch {
    return null;
  }
  if (entries.length === 0) return null;

  const profiles: MouseProfile[] = [];
  for (const entry of entries) {
    const index = Number(entry.replace(/\D/g, ""));
    const user = await readJson<unknown>(join(root, entry, "user.json"));
    if (!user) continue;
    profiles.push(parseProfile(user, index));
  }
  if (profiles.length === 0) return null;

  const module = objectOf(await readJson<unknown>(join(root, "module.json")));
  const active = String(module.module ?? profiles[0].id);
  return {
    version: 1,
    activeProfileId: profiles.some((profile) => profile.id === active)
      ? active
      : profiles[0].id,
    profiles,
    legacyImported: true,
  };
}
