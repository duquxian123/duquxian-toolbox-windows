import { describe, expect, it } from "vitest";
import {
  findDisplaySource,
  thumbnailSizeForDisplays,
} from "../main/display-capture";

describe("display capture geometry", () => {
  it("uses the largest physical display size for one capture request", () => {
    expect(
      thumbnailSizeForDisplays([
        {
          bounds: { x: 0, y: 0, width: 1920, height: 1080 },
          scaleFactor: 1,
        },
        {
          bounds: { x: 1920, y: 0, width: 1707, height: 960 },
          scaleFactor: 1.5,
        },
      ]),
    ).toEqual({ width: 2561, height: 1440 });
  });

  it("maps capture sources by display id", () => {
    const sources = [
      { id: "screen:1:0", display_id: "101" },
      { id: "screen:2:0", display_id: "202" },
    ];
    expect(findDisplaySource(sources, "202", 0)).toBe(sources[1]);
  });

  it("falls back to source order when display id is unavailable", () => {
    const sources = [
      { id: "screen:1:0", display_id: "" },
      { id: "screen:2:0", display_id: "" },
    ];
    expect(findDisplaySource(sources, "missing", 1)).toBe(sources[1]);
  });
});
