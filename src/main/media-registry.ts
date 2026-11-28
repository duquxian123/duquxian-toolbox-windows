import { resolve } from "node:path";
import type { PluginMediaSource } from "./plugin/types";
import { pluginMediaSource } from "./plugin/namespace";

export interface PluginMediaRecord {
  data: ArrayBuffer;
  contentType: string;
}

/** 可注册的 toolbox://media 源，插件删除后命名空间自然消失。 */
export class MediaRegistry {
  private readonly sources = new Map<string, string>();
  private readonly records = new Map<
    string,
    Map<string, PluginMediaRecord>
  >();

  registerSource(
    pluginId: string,
    name: string,
    root: string,
  ): PluginMediaSource {
    if (!name || name.includes("/") || name.includes(":")) {
      throw new Error("媒体源名称无效");
    }
    const source = pluginMediaSource(pluginId, name);
    if (this.sources.has(source)) {
      throw new Error(`媒体源 ${source} 已存在`);
    }
    this.sources.set(source, resolve(root));
    return {
      url: (recordId: string, fileName: string) => {
        if (!recordId || recordId.includes("/") || recordId.includes(":")) {
          throw new Error("媒体记录 ID 无效");
        }
        if (!fileName || fileName.includes("/") || fileName.includes(":")) {
          throw new Error("媒体文件名无效");
        }
        return `toolbox://media/${encodeURIComponent(source)}/${encodeURIComponent(
          recordId,
        )}/${encodeURIComponent(fileName)}`;
      },
      put: (recordId, fileName, data, contentType) => {
        assertRecordPart(recordId, "媒体记录 ID");
        assertRecordPart(fileName, "媒体文件名");
        if (!contentType) {
          throw new Error("媒体类型无效");
        }
        let sourceRecords = this.records.get(source);
        if (!sourceRecords) {
          sourceRecords = new Map();
          this.records.set(source, sourceRecords);
        }
        const dataBuffer =
          data.byteOffset === 0 && data.byteLength === data.buffer.byteLength
            ? (data.buffer as ArrayBuffer)
            : (data.buffer.slice(
                data.byteOffset,
                data.byteOffset + data.byteLength,
              ) as ArrayBuffer);
        sourceRecords.set(recordKey(recordId, fileName), {
          data: dataBuffer,
          contentType,
        });
      },
      removeRecord: (recordId) => {
        assertRecordPart(recordId, "媒体记录 ID");
        const sourceRecords = this.records.get(source);
        if (!sourceRecords) {
          return;
        }
        const prefix = `${recordId}/`;
        for (const key of sourceRecords.keys()) {
          if (key.startsWith(prefix)) {
            sourceRecords.delete(key);
          }
        }
        if (sourceRecords.size === 0) {
          this.records.delete(source);
        }
      },
      dispose: () => {
        this.sources.delete(source);
        this.records.delete(source);
      },
    };
  }

  get(name: string): string | null {
    return this.sources.get(name) ?? null;
  }

  getRecord(
    name: string,
    recordId: string,
    fileName: string,
  ): PluginMediaRecord | null {
    return this.records.get(name)?.get(recordKey(recordId, fileName)) ?? null;
  }
}

function assertRecordPart(value: string, label: string): void {
  if (!value || value.includes("/") || value.includes(":")) {
    throw new Error(`${label}无效`);
  }
}

function recordKey(recordId: string, fileName: string): string {
  return `${recordId}/${fileName}`;
}
