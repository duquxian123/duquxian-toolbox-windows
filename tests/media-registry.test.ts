import { describe, expect, it } from "vitest";
import { MediaRegistry } from "../src/main/media-registry";

describe("MediaRegistry", () => {
  it("stores memory records without exposing them after cleanup", () => {
    const registry = new MediaRegistry();
    const source = registry.registerSource(
      "capture",
      "sessions",
      "C:\\capture-sessions",
    );
    const data = new Uint8Array([1, 2, 3]);

    source.put("session-1", "display-0.png", data, "image/png");

    const record = registry.getRecord(
      "capture:sessions",
      "session-1",
      "display-0.png",
    );
    expect(record?.contentType).toBe("image/png");
    expect([...new Uint8Array(record?.data ?? new ArrayBuffer())]).toEqual([
      1, 2, 3,
    ]);

    source.removeRecord("session-1");

    expect(
      registry.getRecord(
        "capture:sessions",
        "session-1",
        "display-0.png",
      ),
    ).toBeNull();
  });
});
