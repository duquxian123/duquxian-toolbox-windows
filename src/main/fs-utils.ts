import {
  mkdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { dirname, relative, resolve, sep } from "node:path";

let temporarySequence = 0;

async function ensureDirectory(path: string): Promise<void> {
  await mkdir(path, { recursive: true });
}

export async function readJson<T>(path: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(path, "utf8")) as T;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

export async function atomicJsonWrite(path: string, value: unknown): Promise<void> {
  await ensureDirectory(dirname(path));
  temporarySequence += 1;
  const temporaryPath =
    `${path}.${process.pid}.${Date.now()}.${temporarySequence}.tmp`;
  await writeFile(temporaryPath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  try {
    await rename(temporaryPath, path);
  } catch (error) {
    await rm(temporaryPath, { force: true }).catch(() => undefined);
    throw error;
  }
}

export async function quarantineJsonFile(path: string): Promise<string> {
  temporarySequence += 1;
  const backupPath = `${path}.corrupt-${Date.now()}.${temporarySequence}`;
  await rename(path, backupPath);
  return backupPath;
}

export async function readJsonRecovering<T>(
  path: string,
  onCorrupt: (backupPath: string, error: unknown) => void,
): Promise<T | null> {
  try {
    return await readJson<T>(path);
  } catch (error) {
    try {
      const backupPath = await quarantineJsonFile(path);
      onCorrupt(backupPath, error);
      return null;
    } catch (quarantineError) {
      onCorrupt(path, quarantineError);
      throw quarantineError;
    }
  }
}

export function assertPathWithin(root: string, candidate: string): string {
  const resolvedRoot = resolve(root);
  const resolvedCandidate = resolve(candidate);
  const relativePath = relative(resolvedRoot, resolvedCandidate);
  if (
    relativePath === ".." ||
    relativePath.startsWith(`..${sep}`) ||
    resolve(resolvedRoot, relativePath) !== resolvedCandidate
  ) {
    throw new Error("路径超出允许目录");
  }
  return resolvedCandidate;
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

