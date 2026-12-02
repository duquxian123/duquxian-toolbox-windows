import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { quarantineOrphanPluginData } from "../src/main/plugin/cleanup";
import {
  pluginChannel,
} from "../src/main/plugin/namespace";

describe("plugin namespaces", () => {
  it("prefixes all shared names with the plugin id", () => {
    expect(pluginChannel("demo", "start")).toBe(
      "plugin:demo:start",
    );
  });

  it("rejects names that already contain a namespace separator", () => {
    expect(() => pluginChannel("demo", "demo:start")).toThrow();
  });
});

describe("plugin data cleanup", () => {
  it("moves orphan data to quarantine and keeps it recoverable", async () => {
    const userData = await mkdtemp(join(tmpdir(), "toolbox-plugin-cleanup-"));
    const root = join(userData, "plugins");
    const now = Date.now();
    try {
      await mkdir(join(root, "known"), { recursive: true });
      await mkdir(join(root, "removed"), { recursive: true });
      await writeFile(join(root, "known", "settings.json"), "{}");
      await writeFile(join(root, "removed", "state.json"), "{}");
      await writeFile(join(root, "not-a-plugin.txt"), "keep");

      await quarantineOrphanPluginData(root, new Set(["known"]), null, now);

      expect(await readFile(join(root, "known", "settings.json"), "utf8")).toBe(
        "{}",
      );
      await expect(readFile(join(root, "removed", "state.json"))).rejects.toThrow();
      expect(
        await readFile(
          join(userData, "plugins-quarantine", `removed-${now}`, "state.json"),
          "utf8",
        ),
      ).toBe("{}");
      expect(await readdir(join(userData, "plugins-quarantine"))).toEqual([
        `removed-${now}`,
      ]);
      expect(await readFile(join(root, "not-a-plugin.txt"), "utf8")).toBe(
        "keep",
      );
    } finally {
      await rm(userData, { recursive: true, force: true });
    }
  });
});
