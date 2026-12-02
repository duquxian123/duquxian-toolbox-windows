import { describe, expect, it } from "vitest";
import {
  bindingFromKeyboardEvent,
  macroCode,
  parseLegacyMacroStep,
  shortcutFromText,
} from "../shared/keyboard";

describe("JZM7 keyboard encoding", () => {
  it("parses a modified shortcut", () => {
    expect(shortcutFromText("Ctrl+W")).toEqual({
      code: "05011A",
      title: "Ctrl+W",
    });
  });

  it("captures a shortcut directly from a keyboard event", () => {
    expect(
      bindingFromKeyboardEvent({
        code: "KeyW",
        key: "w",
        keyCode: 87,
        ctrlKey: true,
        shiftKey: false,
        altKey: false,
        metaKey: false,
      }),
    ).toEqual({ code: "05011A", title: "Ctrl+W" });
  });

  it("encodes a macro key with little-endian delay", () => {
    expect(macroCode(70, true, 0)).toEqual([0x00, 0x89, 0x00, 0x00, 0x00]);
    expect(macroCode(70, false, 30)).toEqual([0x00, 0x09, 0x00, 0x1e, 0x00]);
  });

  it("sets the down flag on the third byte for special modifier keys", () => {
    expect(macroCode(165, true, 50)).toEqual([
      0x01, 0x40, 0x80, 0x32, 0x00,
    ]);
    expect(macroCode(165, false, 5)).toEqual([
      0x01, 0x40, 0x00, 0x05, 0x00,
    ]);
  });

  it("imports the legacy macro text format", () => {
    expect(
      parseLegacyMacroStep(
        "63931738628514 57ms  ↓ G 71",
      ),
    ).toEqual({
      delayMs: 57,
      down: true,
      label: "G",
      windowsKeyCode: 71,
    });
  });
});
