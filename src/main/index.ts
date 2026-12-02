import { app, dialog } from "electron";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { CoreSettings, LogLevel } from "../shared/types";
import type { PluginMeta } from "../shared/plugin";
import { errorMessage } from "./fs-utils";
import { IpcBus } from "./ipc-bus";
import { resolveLoginItemSettings } from "./login-item";
import {
  createLogger,
  readLogSnapshot,
  type Logger,
} from "./logger";
import { quarantineOrphanPluginData } from "./plugin/cleanup";
import {
  pluginChannel,
} from "./plugin/namespace";
import { PluginRegistry } from "./plugin/registry";
import type {
  PluginContext,
  PluginContextHandle,
} from "./plugin/types";
import { installToolboxProtocol, registerToolboxScheme } from "./protocol";
import { SettingsService } from "./settings-service";
import { TrayService } from "./tray-service";
import { WindowManager } from "./window-manager";

registerToolboxScheme();

if (process.env.TOOLBOX_TEST_USER_DATA) {
  app.setPath("userData", process.env.TOOLBOX_TEST_USER_DATA);
}

const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) {
  app.quit();
} else {
  registerApplicationLifecycle();
}

let settings: SettingsService;
let windows: WindowManager;
let ipcBus: IpcBus;
let tray: TrayService;
let registry: PluginRegistry;
let logger: Logger | null = null;
let quitting = false;
let shutdownPromise: Promise<void> | null = null;
let shutdownComplete = false;

function registerApplicationLifecycle(): void {
  app.on("second-instance", () => {
    logger?.info("检测到第二实例，显示主窗口");
    void windows?.showMain();
  });

  app.on("window-all-closed", () => {
    // The tray keeps the application alive.
  });

  app.on("activate", () => {
    logger?.info("应用被重新激活");
    void windows?.showMain();
  });

  app.on("before-quit", (event) => {
    if (shutdownComplete) {
      return;
    }
    event.preventDefault();
    if (shutdownPromise) {
      return;
    }
    quitting = true;
    windows?.prepareToQuit();
    shutdownPromise = (async () => {
      try {
        await registry?.stopAll();
      } finally {
        await logger?.flush();
        shutdownComplete = true;
        app.quit();
      }
    })();
  });

  app.on("will-quit", () => {
    if (!quitting) {
      return;
    }
    tray?.dispose();
  });

  app.whenReady().then(initialize).catch((error) => {
    logger?.error("应用启动失败", { error });
    dialog.showErrorBox("独去闲工具箱启动失败", errorMessage(error));
    app.quit();
  });
}

async function initialize(): Promise<void> {
  app.setAppUserModelId("com.duquxian.toolbox.app");
  const userDataPath = app.getPath("userData");
  const appLogger = createLogger(join(userDataPath, "logs"));
  logger = appLogger;
  appLogger.info("应用启动", {
    version: app.getVersion(),
    platform: process.platform,
    arch: process.arch,
    electron: process.versions.electron,
  });
  process.once("uncaughtExceptionMonitor", (error) => {
    logger?.error("主进程未捕获异常", { error });
  });

  settings = await SettingsService.create(appLogger.child("settings"));
  windows = new WindowManager(
    join(__dirname, "../preload/index.cjs"),
    (error) => {
      appLogger.error("主窗口加载失败", { error });
      console.error("主窗口加载失败", error);
    },
  );
  ipcBus = new IpcBus(windows);
  tray = new TrayService(windows, quit, appLogger.child("tray"));
  installToolboxProtocol({
    rendererRoot: join(__dirname, "../renderer"),
  });

  registry = new PluginRegistry(
    (meta) =>
      createPluginContext(meta, {
        userDataPath,
        ipcBus,
        windows,
        tray,
        logger: appLogger,
      }),
    appLogger.child("plugins"),
    (plugins) => ipcBus.send("toolbox:plugins-changed", plugins),
  );

  registerCoreIpc();
  await quarantineOrphanPluginData(
    join(userDataPath, "plugins"),
    registry.knownIds,
    appLogger.child("cleanup"),
  );
  windows.createMainWindow();
  tray.init();
  void registry.initialize().catch((error) => {
    logger?.error("插件初始化失败", { error });
    console.error("插件初始化失败", error);
  });
  applyLoginItem(settings.get().launchAtLogin);
}

function createPluginContext(
  meta: PluginMeta,
  services: {
    userDataPath: string;
    ipcBus: IpcBus;
    windows: WindowManager;
    tray: TrayService;
    logger: Logger;
  },
): PluginContextHandle {
  const userDataDir = join(services.userDataPath, "plugins", meta.id);
  mkdirSync(userDataDir, { recursive: true });
  const disposers: Array<() => void> = [];
  let disposed = false;

  const addDisposer = (dispose: () => void): void => {
    if (disposed) {
      dispose();
      return;
    }
    disposers.push(dispose);
  };

  const context: PluginContext = {
    userDataDir,
    ipc: {
      handle: (channel, handler) => {
        const namespacedChannel = pluginChannel(meta.id, channel);
        services.ipcBus.handle(namespacedChannel, handler);
        addDisposer(() => services.ipcBus.remove(namespacedChannel));
      },
      send: (channel, payload) =>
        services.ipcBus.send(pluginChannel(meta.id, channel), payload),
    },
    windows: {
      getMain: () => services.windows.mainWindow,
      showMain: (section) => services.windows.showMain(section),
    },
    tray: {
      contribute: (provider) => {
        const remove = services.tray.contribute(provider);
        addDisposer(remove);
        return remove;
      },
      refresh: () => services.tray.refresh(),
    },
    log: services.logger.child(meta.id),
  };

  return {
    context,
    dispose: () => {
      if (disposed) {
        return;
      }
      disposed = true;
      for (const dispose of disposers.splice(0).reverse()) {
        try {
          dispose();
        } catch (error) {
          console.error(`插件 ${meta.id} 清理失败`, error);
        }
      }
    },
  };
}

function registerCoreIpc(): void {
  ipcBus.handle(
    "toolbox:get-logs",
    () => {
      if (!logger) {
        throw new Error("日志系统尚未就绪");
      }
      return readLogSnapshot(logger.filePath);
    },
  );

  ipcBus.handle(
    "toolbox:report-log",
    (payload, _event) => {
      if (!payload || typeof payload !== "object") {
        throw new Error("日志参数无效");
      }
      const { level, message, data } = payload as {
        level?: unknown;
        message?: unknown;
        data?: unknown;
      };
      if (
        level !== "info" &&
        level !== "warn" &&
        level !== "error"
      ) {
        throw new Error("日志级别无效");
      }
      if (
        typeof message !== "string" ||
        message.length === 0 ||
        message.length > 4_000
      ) {
        throw new Error("日志消息无效");
      }
      if (data !== undefined) {
        let serialized = "";
        try {
          serialized = JSON.stringify(data) ?? "";
        } catch {
          throw new Error("日志数据无法序列化");
        }
        if (serialized.length > 16_000) {
          throw new Error("日志数据过大");
        }
      }

      const details = {
        ...(data === undefined ? {} : { data }),
      };
      const rendererLog = logger?.child("renderer");
      writeLog(rendererLog, level, message, details);
    },
  );

  ipcBus.handle(
    "toolbox:get-bootstrap",
    () => ({
      settings: settings.get(),
      platform: process.platform,
      version: app.getVersion(),
      plugins: registry.statuses(),
    }),
  );

  ipcBus.handle(
    "toolbox:retry-plugin",
    async (payload) => {
      const id = (payload as { id?: unknown } | null)?.id;
      if (typeof id !== "string" || !id) {
        throw new Error("插件 ID 无效");
      }
      return registry.retry(id);
    },
  );

  ipcBus.handle(
    "settings:update",
    async (payload) => {
      if (!payload || typeof payload !== "object") {
        throw new Error("设置参数无效");
      }
      const patch = payload as Partial<CoreSettings>;
      logger?.info("更新应用设置", { keys: Object.keys(patch) });
      const updated = await settings.update(patch);
      if (Object.prototype.hasOwnProperty.call(patch, "launchAtLogin")) {
        applyLoginItem(updated.launchAtLogin);
      }
      return updated;
    },
  );

  ipcBus.handle(
    "app:quit",
    () => {
      quit();
    },
  );
}

function quit(): void {
  logger?.info("收到退出请求");
  quitting = true;
  windows.prepareToQuit();
  app.quit();
}

function applyLoginItem(openAtLogin: boolean): void {
  const options = resolveLoginItemSettings(openAtLogin, {
    isPackaged: app.isPackaged,
    execPath: process.execPath,
    appPath: app.getAppPath(),
    portableExecutableFile: process.env.PORTABLE_EXECUTABLE_FILE,
  });
  app.setLoginItemSettings(options);
}

function writeLog(
  target: Logger | null | undefined,
  level: LogLevel,
  message: string,
  data?: unknown,
): void {
  if (!target) {
    return;
  }
  if (level === "info") {
    target.info(message, data);
  } else if (level === "warn") {
    target.warn(message, data);
  } else {
    target.error(message, data);
  }
}
