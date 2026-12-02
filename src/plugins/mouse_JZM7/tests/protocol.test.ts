import { describe, expect, it } from "vitest";
import {
  buildApplyPlan,
  buildButtonPlan,
  buildPerformancePlan,
  createDefaultProfile,
  encodeMacro,
  macroAsShortcut,
  sanitizeProfile,
  validateProfileForApply,
} from "../shared/protocol";
import { encodeCommandFrame } from "../shared/wire";

describe("JZM7 profile protocol", () => {
  it("builds the original performance command order", () => {
    const profile = createDefaultProfile(1);
    const plan = buildPerformancePlan(profile);
    expect(plan.map((command) => command.label)).toEqual([
      "DPI",
      "LOD",
      "防抖",
      "轮询率",
    ]);
    expect(
      Buffer.from(plan[0].payload ?? []).toString("hex").toUpperCase(),
    ).toBe(
      "012E442C0308001000200030004000640000000001020304050607FF0000FFFF000000FF00FF0000FFFF3815FB000000",
    );
    expect(plan[1].payload).toEqual([0x01, 0x03, 0x4c, 0x03, 0x01]);
    expect(plan[2].payload).toEqual([0x01, 0x03, 0x4e, 0x03, 0x04]);
    expect(plan[3].payload).toEqual([0x01, 0x03, 0x40, 0x03, 0x03]);
  });

  it("maps a macro to a dedicated key slot before the remaining buttons", () => {
    const profile = createDefaultProfile(1);
    profile.macros = [
      {
        id: "macro-1",
        title: "F",
        steps: [
          { delayMs: 0, down: true, label: "F", windowsKeyCode: 70 },
          { delayMs: 30, down: false, label: "F", windowsKeyCode: 70 },
        ],
        loopCount: 0,
      },
    ];
    profile.bindings.key_5 = {
      ...profile.bindings.key_5,
      code: "100077",
      title: "F",
      macroId: "macro-1",
      macroLoopCount: "0",
    };

    const plan = buildButtonPlan(profile);
    expect(plan[0]).toMatchObject({
      type: "keymap",
      index: 4,
      code: [0xff, 0xff, 0xff, 0x00, 0x00],
    });
    expect(plan[1]).toMatchObject({
      type: "macro",
      index: 0,
      offset: 0,
      total: 10,
    });
    expect(plan[1].code).toEqual([
      0x00, 0x89, 0x00, 0x00, 0x00,
      0x00, 0x09, 0x00, 0x1e, 0x00,
    ]);
    expect(plan[2]).toMatchObject({
      type: "keymap",
      index: 5,
      code: [0x10, 0x00, 0x77, 0x00, 0x00],
    });
  });

  it("keeps apply ordering deterministic and rejects malformed values", () => {
    const profile = sanitizeProfile(
      {
        name: "  Side keys  ",
        rateIndex: 99,
        dpiIndex: 2,
        sensitivities: [{ level: 1, value: 20, color: "red" }],
      },
      createDefaultProfile(2),
    );
    expect(profile.name).toBe("Side keys");
    expect(profile.rateIndex).toBe(3);
    expect(profile.sensitivities[0].value).toBe(100);
    expect(profile.sensitivities[0].color).toBe("#FF0000");
    expect(buildApplyPlan(profile).map((command) => command.type)).toEqual([
      "vendor",
      "vendor",
      "vendor",
      "vendor",
      "keymap",
      "keymap",
    ]);
  });

  it("writes set_keymap without an extra length byte", () => {
    const frame = encodeCommandFrame({
      type: "keymap",
      label: "macro slot",
      index: 5,
      code: [0x10, 0x00, 0x77, 0x00, 0x00],
    });
    expect(frame).toEqual([
      0xa0,
      0x48,
      0x05,
      0x10,
      0x00,
      0x77,
      0x00,
      0x00,
    ]);
  });

  it("writes set_macro with one-byte offset and length fields", () => {
    const frame = encodeCommandFrame({
      type: "macro",
      label: "macro",
      index: 0,
      offset: 0,
      total: 20,
      code: [0x01, 0x40, 0x80, 0x32, 0x00],
    });
    expect(frame).toEqual([
      0xa0,
      0x4a,
      0x00,
      0x00,
      0x14,
      0x01,
      0x40,
      0x80,
      0x32,
      0x00,
    ]);
  });

  it("encodes RightAlt+Space with the modifier down flag on byte three", () => {
    expect(
      encodeMacro({
        id: "alt-space",
        title: "右Alt+Space",
        steps: [
          { delayMs: 50, down: true, label: "RightAlt", windowsKeyCode: 165 },
          { delayMs: 50, down: true, label: "Space", windowsKeyCode: 32 },
          { delayMs: 50, down: false, label: "Space", windowsKeyCode: 32 },
          { delayMs: 5, down: false, label: "RightAlt", windowsKeyCode: 165 },
        ],
        loopCount: 0,
      }),
    ).toEqual([
      0x01, 0x40, 0x80, 0x32, 0x00,
      0x00, 0xac, 0x00, 0x32, 0x00,
      0x00, 0x2c, 0x00, 0x32, 0x00,
      0x01, 0x40, 0x00, 0x05, 0x00,
    ]);
  });

  it("uses a direct shortcut for a simple modifier chord macro", () => {
    expect(
      macroAsShortcut({
        id: "alt-space",
        title: "右Alt+Space",
        steps: [
          { delayMs: 0, down: true, label: "RightAlt", windowsKeyCode: 165 },
          { delayMs: 0, down: true, label: "Space", windowsKeyCode: 32 },
          { delayMs: 0, down: false, label: "Space", windowsKeyCode: 32 },
          { delayMs: 0, down: false, label: "RightAlt", windowsKeyCode: 165 },
        ],
        loopCount: 0,
      }),
    ).toBe("05402C");
  });

  it("rejects only macros used by side keys above 255 encoded bytes", () => {
    const profile = createDefaultProfile(1);
    const macro = {
      id: "long",
      title: "长宏",
      steps: Array.from({ length: 51 }, (_, index) => ({
        delayMs: index,
        down: index % 2 === 0,
        label: "G",
        windowsKeyCode: 71,
      })),
      loopCount: 0,
    };
    profile.macros = [macro];
    profile.bindings.key_4 = {
      ...profile.bindings.key_4,
      code: "100077",
      title: macro.title,
      macroId: macro.id,
    };

    expect(validateProfileForApply(profile)).toEqual([]);
    profile.macros[0].steps.push({
      delayMs: 0,
      down: true,
      label: "G",
      windowsKeyCode: 71,
    });
    expect(validateProfileForApply(profile)).toHaveLength(1);

    profile.bindings.key_4 = {
      ...profile.bindings.key_4,
      code: "ffffff",
      macroId: "",
    };
    expect(validateProfileForApply(profile)).toEqual([]);
  });
});
