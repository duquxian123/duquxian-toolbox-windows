import type {
  PluginContext,
  PluginMainModule,
} from "../../../main/plugin/types";
import type { MouseDeviceStatus, MouseProfile } from "../shared/types";
import { validateProfileForApply } from "../shared/protocol";
import { MouseJzm7Client } from "./client";
import { MouseJzm7Store } from "./store";

let ctx: PluginContext;
let store: MouseJzm7Store;
const client = new MouseJzm7Client();

function disconnectedStatus(): MouseDeviceStatus {
  return {
    connected: false,
    id: null,
    product: "JZ M7 Receiver",
    manufacturer: "ITON Corp.",
    serialNumber: null,
    battery: null,
    workMode: null,
    dpiIndex: null,
    firmware: null,
    raw: [],
    readAt: Date.now(),
  };
}

function readProfilePayload(payload: unknown): MouseProfile {
  const profile = (payload as { profile?: unknown })?.profile;
  if (!profile || typeof profile !== "object") {
    throw new Error("预设数据无效");
  }
  return profile as MouseProfile;
}

export default {
  async setup(pluginCtx) {
    ctx = pluginCtx;
    store = await MouseJzm7Store.create(
      pluginCtx.userDataDir,
      pluginCtx.log.child("store"),
    );

    ctx.ipc.handle("get-state", () => store.getState());

    ctx.ipc.handle("save-profile", async (payload) => {
      const profile = readProfilePayload(payload);
      return store.saveProfile(profile, profile.id);
    });

    ctx.ipc.handle("set-active-profile", async (payload) => {
      const id = (payload as { id?: unknown })?.id;
      if (typeof id !== "string") throw new Error("预设编号无效");
      return store.setActiveProfile(id);
    });

    ctx.ipc.handle("import-legacy", async () => {
      const result = await store.importLegacy();
      ctx.log.info("JZM7 旧配置导入", { imported: result.imported });
      return result;
    });

    ctx.ipc.handle("refresh-device", async () => {
      const devices = await client.enumerate();
      if (devices.length === 0) return disconnectedStatus();
      const state = await client.status(devices[0].id);
      ctx.log.info("JZM7 设备状态已刷新", {
        connected: state.connected,
        battery: state.battery,
        firmware: state.firmware,
      });
      return state;
    });

    ctx.ipc.handle("apply-profile", async (payload) => {
      const requested = readProfilePayload(payload);
      const profile = store.prepareProfile(requested, requested.id);
      const validationErrors = validateProfileForApply(profile);
      if (validationErrors.length > 0) {
        throw new Error(validationErrors.join("\n"));
      }
      const result = await client.apply(profile);
      try {
        await store.commitAppliedProfile(profile, profile.id);
      } catch (error) {
        ctx.log.error("JZM7 硬件已写入但本地配置保存失败", {
          profileId: profile.id,
          error,
        });
        throw new Error(
          "鼠标已写入，但本地配置保存失败。请修复磁盘权限后重新应用。",
        );
      }
      ctx.log.info("JZM7 配置已应用", {
        profileId: profile.id,
        commandCount: result.commandCount,
      });
      return result;
    });

    ctx.ipc.handle("start-diagnostic", async () => {
      const result = await client.diagnostic();
      ctx.log.warn("JZM7 已进入按键诊断模式", {
        commandCount: result.commandCount,
      });
      return result;
    });
  },

  async start() {
    ctx.log.info("JZM7鼠标驱动已启动");
  },

  async stop() {
    client.stop();
    await store?.flush();
  },
} satisfies PluginMainModule;
