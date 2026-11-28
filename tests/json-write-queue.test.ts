import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { JsonWriteQueue } from "../src/main/json-write-queue";

describe("JsonWriteQueue", () => {
  it("serializes writes and flushes the latest value", async () => {
    const root = await mkdtemp(join(tmpdir(), "toolbox-json-queue-"));
    const filePath = join(root, "state.json");
    const errors: unknown[] = [];
    const queue = new JsonWriteQueue(filePath, (error) => {
      errors.push(error);
    });

    try {
      void queue.enqueue({ value: 1 });
      await queue.enqueue({ value: 2 });
      await queue.flush();

      expect(JSON.parse(await readFile(filePath, "utf8"))).toEqual({
        value: 2,
      });
      expect(errors).toEqual([]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
