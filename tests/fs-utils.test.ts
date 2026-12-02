import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readJsonRecovering } from "../src/main/fs-utils";

describe("JSON recovery", () => {
  it("quarantines malformed JSON and returns defaults to the caller", async () => {
    const root = await mkdtemp(join(tmpdir(), "toolbox-json-recovery-"));
    const filePath = join(root, "state.json");
    try {
      await writeFile(filePath, "{broken", "utf8");
      let backupPath = "";
      const value = await readJsonRecovering(filePath, (backup) => {
        backupPath = backup;
      });

      expect(value).toBeNull();
      expect(backupPath).toContain(".corrupt-");
      expect(await readFile(backupPath, "utf8")).toBe("{broken");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
