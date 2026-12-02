import { describe, expect, it, vi } from "vitest";
import { PluginRegistry, type PluginLoaders } from "../src/main/plugin/registry";
import type { PluginContextHandle, PluginMainModule } from "../src/main/plugin/types";
import type { Logger } from "../src/main/logger";

function logger(): Logger {
  const target: Logger = {
    filePath: "",
    child: () => target,
    info: () => {},
    warn: () => {},
    error: () => {},
    flush: async () => {},
  };
  return target;
}

function contextHandle(dispose = vi.fn()): PluginContextHandle {
  return {
    context: {
      userDataDir: "",
      ipc: {
        handle: () => {},
        send: () => {},
      },
      windows: {
        getMain: () => null,
        showMain: async () => {},
      },
      tray: {
        contribute: () => () => {},
        refresh: () => {},
      },
      log: logger(),
    },
    dispose,
  };
}

function loaders(module: PluginMainModule): PluginLoaders {
  return {
    metaLoaders: {
      "../../plugins/demo/plugin.ts": async () => ({
        meta: { id: "demo", order: 0, navTitle: "Demo" },
      }),
    },
    moduleLoaders: {
      "../../plugins/demo/main/index.ts": async () => ({
        default: module,
      }),
    },
  };
}

describe("PluginRegistry lifecycle", () => {
  it("stops and disposes a plugin that fails during setup", async () => {
    const dispose = vi.fn();
    const stop = vi.fn();
    const registry = new PluginRegistry(
      () => contextHandle(dispose),
      logger(),
      () => {},
      loaders({
        setup: () => {
          throw new Error("setup failed");
        },
        stop,
      }),
    );

    await registry.initialize();

    expect(registry.statuses()[0]).toMatchObject({
      id: "demo",
      state: "failed",
      error: "setup failed",
    });
    expect(stop).toHaveBeenCalledTimes(1);
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it("retries a failed plugin and can stop it once after recovery", async () => {
    const dispose = vi.fn();
    const stop = vi.fn();
    let starts = 0;
    const loadersForDemo = loaders({
      setup: () => {},
      start: () => {
        starts += 1;
        if (starts === 1) {
          throw new Error("start failed");
        }
      },
      stop,
    });
    const registry = new PluginRegistry(
      () => contextHandle(dispose),
      logger(),
      () => {},
      loadersForDemo,
    );

    await registry.initialize();
    expect(registry.statuses()[0].state).toBe("failed");
    expect(stop).toHaveBeenCalledTimes(1);

    await registry.retry("demo");

    expect(registry.statuses()[0].state).toBe("ready");
    expect(dispose).toHaveBeenCalledTimes(1);
    await registry.stopAll();
    expect(stop).toHaveBeenCalledTimes(2);
    expect(dispose).toHaveBeenCalledTimes(2);
  });
});
