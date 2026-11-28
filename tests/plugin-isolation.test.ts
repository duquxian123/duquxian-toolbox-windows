import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { removeOrphanPluginData } from "../src/main/plugin/cleanup";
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
  it("deletes only orphan directories and preserves known plugin data", async () => {
    const root = await mkdtemp(join(tmpdir(), "toolbox-plugin-cleanup-"));
    try {
      await mkdir(join(root, "known"), { recursive: true });
      await mkdir(join(root, "removed"), { recursive: true });
      await writeFile(join(root, "known", "settings.json"), "{}");
      await writeFile(join(root, "removed", "state.json"), "{}");
      await writeFile(join(root, "not-a-plugin.txt"), "keep");

      await removeOrphanPluginData(root, new Set(["known"]));

      expect(await readFile(join(root, "known", "settings.json"), "utf8")).toBe(
        "{}",
      );
      await expect(readFile(join(root, "removed", "state.json"))).rejects.toThrow();
      expect(await readFile(join(root, "not-a-plugin.txt"), "utf8")).toBe(
        "keep",
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
