import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const paths = vi.hoisted(() => ({ userData: "" }));
const roots = new Set<string>();

vi.mock("electron", () => ({
  app: {
    getPath: () => paths.userData,
  },
}));

describe("SettingsService", () => {
  beforeEach(async () => {
    const root = await mkdtemp(join(tmpdir(), "toolbox-settings-"));
    roots.add(root);
    paths.userData = join(root, "user-data");
    await mkdir(paths.userData, { recursive: true });
  });

  afterEach(async () => {
    await Promise.all(
      [...roots].map((root) => rm(root, { recursive: true, force: true })),
    );
    roots.clear();
  });

  it("serializes concurrent updates against the latest settings", async () => {
    const { SettingsService } = await import("../src/main/settings-service");
    const service = await SettingsService.create();

    await Promise.all([
      service.update({ theme: "dark" }),
      service.update({ launchAtLogin: true }),
    ]);

    expect(service.get()).toMatchObject({
      theme: "dark",
      launchAtLogin: true,
    });
  });

  it("keeps the previous in-memory value when persistence fails", async () => {
    const { rm: remove, mkdir: createDirectory } = await import(
      "node:fs/promises"
    );
    const { SettingsService } = await import("../src/main/settings-service");
    const service = await SettingsService.create();
    const original = service.get();

    await remove(service.filePath, { force: true });
    await createDirectory(service.filePath);
    try {
      await expect(service.update({ theme: "dark" })).rejects.toThrow();
      expect(service.get()).toEqual(original);
    } finally {
      await remove(service.filePath, { recursive: true, force: true });
    }
  });
});
