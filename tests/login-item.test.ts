import { describe, expect, it } from "vitest";
import { resolveLoginItemSettings } from "../src/main/login-item";

describe("login item settings", () => {
  it("uses the original portable executable when provided", () => {
    expect(
      resolveLoginItemSettings(true, {
        isPackaged: true,
        execPath: "C:\\Temp\\app\\toolbox.exe",
        appPath: "C:\\Temp\\app\\resources\\app.asar",
        portableExecutableFile: "D:\\Tools\\toolbox.exe",
      }),
    ).toEqual({
      openAtLogin: true,
      path: "D:\\Tools\\toolbox.exe",
    });
  });

  it("uses the app path in development", () => {
    expect(
      resolveLoginItemSettings(false, {
        isPackaged: false,
        execPath: "C:\\node_modules\\electron\\electron.exe",
        appPath: "C:\\project",
      }),
    ).toEqual({
      openAtLogin: false,
      path: "C:\\node_modules\\electron\\electron.exe",
      args: ["C:\\project"],
    });
  });

  it("falls back to process.execPath for other packaged layouts", () => {
    expect(
      resolveLoginItemSettings(true, {
        isPackaged: true,
        execPath: "C:\\Apps\\toolbox.exe",
        appPath: "C:\\Apps\\resources\\app.asar",
      }),
    ).toEqual({
      openAtLogin: true,
      path: "C:\\Apps\\toolbox.exe",
    });
  });
});
