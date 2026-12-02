import { join } from "node:path";
import { readJson } from "../../../main/fs-utils";
import { JsonWriteQueue } from "../../../main/json-write-queue";
import type { Logger } from "../../../main/logger";
import {
  createDefaultState,
  sanitizeProfile,
} from "../shared/protocol";
import type { MouseProfile, MouseState } from "../shared/types";
import { readLegacyState } from "./legacy";

function normalizeState(input: unknown): MouseState | null {
  if (!input || typeof input !== "object") return null;
  const source = input as Partial<MouseState>;
  if (!Array.isArray(source.profiles)) return null;
  const defaults = createDefaultState();
  const profiles = source.profiles
    .slice(0, 3)
    .map((profile, index) => {
      const fallback =
        defaults.profiles.find((candidate) => candidate.id === profile?.id) ??
        defaults.profiles[index];
      return sanitizeProfile(profile ?? {}, fallback);
    });
  while (profiles.length < 3) {
    profiles.push(createDefaultState().profiles[profiles.length]);
  }
  const activeProfileId = profiles.some(
    (profile) => profile.id === source.activeProfileId,
  )
    ? source.activeProfileId!
    : profiles[0].id;
  return {
    version: 1,
    activeProfileId,
    profiles,
    legacyImported: source.legacyImported === true,
  };
}

export class MouseJzm7Store {
  readonly filePath: string;
  private data: MouseState = createDefaultState();
  private readonly writes: JsonWriteQueue;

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
    const existing = normalizeState(await readJson<unknown>(store.filePath));
    if (existing) {
      store.data = existing;
      return store;
    }
    const legacy =
      process.env.TOOLBOX_TEST_USER_DATA
        ? null
        : await readLegacyState().catch(() => null);
    store.data = legacy ?? createDefaultState();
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

  async saveProfile(input: Partial<MouseProfile>, id: string): Promise<MouseState> {
    const index = this.data.profiles.findIndex((profile) => profile.id === id);
    if (index < 0) throw new Error("预设不存在");
    this.data.profiles[index] = sanitizeProfile(
      { ...input, id },
      this.data.profiles[index],
    );
    await this.persist();
    return this.getState();
  }

  async setActiveProfile(id: string): Promise<MouseState> {
    if (!this.data.profiles.some((profile) => profile.id === id)) {
      throw new Error("预设不存在");
    }
    this.data.activeProfileId = id;
    await this.persist();
    return this.getState();
  }

  async importLegacy(): Promise<{ imported: boolean; state: MouseState }> {
    const legacy = await readLegacyState();
    if (!legacy) return { imported: false, state: this.getState() };
    this.data = legacy;
    await this.persist();
    return { imported: true, state: this.getState() };
  }

  async flush(): Promise<void> {
    await this.persist();
  }

  private persist(): Promise<void> {
    return this.writes.enqueue(this.data);
  }
}
