import { app } from "electron";
import { join } from "node:path";
import {
  createDefaultCoreSettings,
  sanitizeCoreSettings,
} from "../shared/settings";
import type { CoreSettings } from "../shared/types";
import {
  atomicJsonWrite,
  readJsonRecovering,
} from "./fs-utils";
import type { Logger } from "./logger";

export class SettingsService {
  readonly filePath = join(app.getPath("userData"), "app-settings.json");
  private settings: CoreSettings;
  private mutations: Promise<void> = Promise.resolve();

  private constructor(
    settings: CoreSettings,
    private readonly logger: Logger | null,
  ) {
    this.settings = settings;
  }

  static async create(logger: Logger | null = null): Promise<SettingsService> {
    const defaults = createDefaultCoreSettings();
    const userData = app.getPath("userData");
    let stored = await readJsonRecovering<unknown>(
      join(userData, "app-settings.json"),
      (backupPath, error) => {
        logger?.warn("应用设置损坏，已隔离并尝试旧设置", {
          backupPath,
          error,
        });
        console.warn("应用设置损坏，已隔离并尝试旧设置", error);
      },
    );

    // 首次升级：从旧 settings.json 迁移框架字段；插件自行迁移其余字段。
    if (!stored) {
      stored = await readJsonRecovering<unknown>(
        join(userData, "settings.json"),
        (backupPath, error) => {
          logger?.warn("旧应用设置损坏，已隔离", { backupPath, error });
          console.warn("旧应用设置损坏，已隔离", error);
        },
      );
    }

    const service = new SettingsService(
      sanitizeCoreSettings(stored, defaults),
      logger,
    );
    await service.persist(service.settings);
    return service;
  }

  get(): CoreSettings {
    return { ...this.settings };
  }

  async update(patch: Partial<CoreSettings>): Promise<CoreSettings> {
    const operation = this.mutations.then(async () => {
      const next = sanitizeCoreSettings(
        { ...this.settings, ...patch },
        this.settings,
      );
      await this.persist(next);
      this.settings = next;
    });
    this.mutations = operation.catch(() => undefined);
    await operation;
    return this.get();
  }

  private async persist(settings: CoreSettings): Promise<void> {
    await atomicJsonWrite(this.filePath, settings);
    this.logger?.info("应用设置已保存", {
      theme: settings.theme,
      launchAtLogin: settings.launchAtLogin,
    });
  }
}
