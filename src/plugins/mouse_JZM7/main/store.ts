import { join } from "node:path";
import {
  atomicJsonWrite,
  readJsonRecovering,
} from "../../../main/fs-utils";
import { JsonWriteQueue } from "../../../main/json-write-queue";
import type { Logger } from "../../../main/logger";
import {
  createDefaultState,
  sanitizeProfile,
} from "../shared/protocol";
import type { MouseProfile, MouseState } from "../shared/types";
import { readLegacyState } from "./legacy";
import {
  normalizeState,
  profileCount,
} from "./normalize";

export class MouseJzm7Store {
  readonly filePath: string;
  private data: MouseState = createDefaultState();
  private readonly writes: JsonWriteQueue;
  private mutations: Promise<void> = Promise.resolve();

  private constructor(rootDir: string, logger: Logger | null) {
    this.filePath = join(rootDir, "jzm7.json");
    this.writes = new JsonWriteQueue(this.filePath, (error) => {
      logger?.error("JZM7 配置保存失败", { error });
    });
  }

  static async create(
    rootDir: string,
    logger: Logger | null = null,
  ): Promise<MouseJzm7Store> {
    const store = new MouseJzm7Store(rootDir, logger);
    const raw = await readJsonRecovering<unknown>(
      store.filePath,
      (backupPath, error) => {
        logger?.warn("JZM7 配置损坏，已隔离", { backupPath, error });
      },
    );
    const existing = normalizeState(raw);
    if (profileCount(raw) > 3) {
      await atomicJsonWrite(
        join(rootDir, `jzm7-migration-backup-${Date.now()}.json`),
        raw,
      ).catch((error) => {
        logger?.error("JZM7 超出三个预设的迁移备份失败", { error });
      });
      logger?.warn("JZM7 旧配置超过三个预设，已生成备份", {
        profileCount: profileCount(raw),
      });
    }
    if (existing) {
      store.data = existing;
      return store;
    }
    const legacy =
      process.env.TOOLBOX_TEST_USER_DATA
        ? null
        : await readLegacyState().catch(() => null);
    if (legacy && legacy.profiles.length > 3) {
      await atomicJsonWrite(
        join(rootDir, `jzm7-migration-backup-${Date.now()}.json`),
        legacy,
      ).catch((error) => {
        logger?.error("JZM7 旧驱动迁移备份失败", { error });
      });
      logger?.warn("JZM7 旧驱动预设超过三个，已生成备份", {
        profileCount: legacy.profiles.length,
      });
    }
    store.data = legacy
      ? normalizeState(legacy) ?? createDefaultState()
      : createDefaultState();
    await store.persist();
    return store;
  }

  getState(): MouseState {
    return structuredClone(this.data);
  }

  getProfile(id: string): MouseProfile | null {
    const profile = this.data.profiles.find((candidate) => candidate.id === id);
    return profile ? structuredClone(profile) : null;
  }

  prepareProfile(input: Partial<MouseProfile>, id: string): MouseProfile {
    const fallback = this.data.profiles.find((profile) => profile.id === id);
    if (!fallback) throw new Error("预设不存在");
    return sanitizeProfile({ ...input, id }, fallback);
  }

  async saveProfile(input: Partial<MouseProfile>, id: string): Promise<MouseState> {
    return this.commit((next) => {
      const index = next.profiles.findIndex((profile) => profile.id === id);
      if (index < 0) throw new Error("预设不存在");
      next.profiles[index] = sanitizeProfile(
        { ...input, id },
        next.profiles[index],
      );
      return next;
    });
  }

  async setActiveProfile(id: string): Promise<MouseState> {
    return this.commit((next) => {
      if (!next.profiles.some((profile) => profile.id === id)) {
        throw new Error("预设不存在");
      }
      next.activeProfileId = id;
      return next;
    });
  }

  async commitAppliedProfile(
    profile: MouseProfile,
    id: string,
  ): Promise<MouseState> {
    return this.commit((next) => {
      const index = next.profiles.findIndex((candidate) => candidate.id === id);
      if (index < 0) throw new Error("预设不存在");
      next.profiles[index] = profile;
      next.activeProfileId = id;
      return next;
    });
  }

  async importLegacy(): Promise<{ imported: boolean; state: MouseState }> {
    const legacy = await readLegacyState();
    if (!legacy) return { imported: false, state: this.getState() };
    const state = normalizeState(legacy) ?? createDefaultState();
    return {
      imported: true,
      state: await this.commit(() => state),
    };
  }

  async flush(): Promise<void> {
    await this.mutations.catch(() => undefined);
    await this.persist();
    await this.writes.flush();
  }

  private persist(): Promise<void> {
    return this.writes.enqueue(this.data);
  }

  private async commit(
    update: (next: MouseState) => MouseState,
  ): Promise<MouseState> {
    let result = this.getState();
    const operation = this.mutations.then(async () => {
      const next = update(structuredClone(this.data));
      await this.writes.enqueue(next);
      this.data = next;
      result = this.getState();
    });
    this.mutations = operation.catch(() => undefined);
    await operation;
    return result;
  }
}
