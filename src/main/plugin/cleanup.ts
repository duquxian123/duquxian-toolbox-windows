import { mkdir, readdir, rename } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import type { Logger } from "../logger";

const QUARANTINE_DIRECTORY = "plugins-quarantine";

/**
 * 将已从构建中发现列表中消失的插件数据移入回收目录。
 * Dirent.isDirectory() 对符号链接返回 false，因此不会跟随链接删除外部目录。
 */
export async function quarantineOrphanPluginData(
  pluginsRoot: string,
  knownIds: ReadonlySet<string>,
  logger: Logger | null = null,
  now = Date.now(),
): Promise<void> {
  const root = resolve(pluginsRoot);
  const quarantineRoot = join(dirname(root), QUARANTINE_DIRECTORY);
  let entries;
  try {
    entries = await readdir(root, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return;
    }
    throw error;
  }

  for (const entry of entries) {
    if (!entry.isDirectory() || knownIds.has(entry.name)) {
      continue;
    }
    const target = resolve(join(root, entry.name));
    if (!target.startsWith(`${root}${sep}`)) {
      continue;
    }
    try {
      await mkdir(quarantineRoot, { recursive: true });
      let destination = join(quarantineRoot, `${entry.name}-${now}`);
      for (let suffix = 2; ; suffix += 1) {
        try {
          await rename(target, destination);
          break;
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "EEXIST") {
            throw error;
          }
          destination = join(quarantineRoot, `${entry.name}-${now}-${suffix}`);
        }
      }
    } catch (error) {
      logger?.error("插件遗留数据移入隔离区失败", {
        pluginId: entry.name,
        error,
      });
      console.error(`插件 ${entry.name} 的遗留数据移入隔离区失败`, error);
    }
  }
}
