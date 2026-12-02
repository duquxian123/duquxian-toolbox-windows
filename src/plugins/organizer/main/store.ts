import { app } from "electron";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import type { OrganizerState } from "../shared/types";
import { readJsonRecovering } from "../../../main/fs-utils";
import { JsonWriteQueue } from "../../../main/json-write-queue";
import type { Logger } from "../../../main/logger";

interface OrganizerStoreData extends OrganizerState {
  version: 1;
}

export class OrganizerStore {
  readonly filePath: string;
  private state: OrganizerState = { lastSourceDir: null, lastOutputDir: null };
  private readonly writes: JsonWriteQueue;

  private constructor(rootDir: string, logger: Logger | null) {
    this.filePath = join(rootDir, "state.json");
    this.writes = new JsonWriteQueue(this.filePath, (error) => {
      logger?.error("媒体整理设置保存失败", { error });
      console.error("媒体整理设置保存失败", error);
    });
  }

  static async create(
    rootDir: string,
    logger: Logger | null = null,
  ): Promise<OrganizerStore> {
    const store = new OrganizerStore(rootDir, logger);
    const legacyPath = join(app.getPath("userData"), "organizer.json");
    let existing = await readJsonRecovering<OrganizerStoreData>(
      store.filePath,
      (backupPath, error) => {
        logger?.warn("媒体整理设置损坏，已隔离", { backupPath, error });
      },
    );
    const migrated = !existing;
    if (!existing) {
      existing = await readJsonRecovering<OrganizerStoreData>(
        legacyPath,
        (backupPath, error) => {
          logger?.warn("旧媒体整理设置损坏，已隔离", { backupPath, error });
        },
      );
    }
    if (existing) {
      store.state = {
        lastSourceDir:
          typeof existing.lastSourceDir === "string" && existing.lastSourceDir.trim()
            ? existing.lastSourceDir
            : null,
        lastOutputDir:
          typeof existing.lastOutputDir === "string" && existing.lastOutputDir.trim()
            ? existing.lastOutputDir
            : null,
      };
      if (migrated) {
        await store.writes.enqueue({
          version: 1,
          ...store.state,
        });
        await rm(legacyPath, { force: true });
      }
    }
    return store;
  }

  getState(): OrganizerState {
    return { ...this.state };
  }

  async update(patch: Partial<OrganizerState>): Promise<OrganizerState> {
    const next = { ...this.state, ...patch };
    await this.writes.enqueue({ version: 1, ...next });
    this.state = next;
    return this.getState();
  }

  async flush(): Promise<void> {
    await this.writes.flush();
  }
}
