import { describe, expect, it } from "vitest";
import { matchNativeMonitors } from "../main/native-monitor";
import type { NativeMonitorImage } from "../main/native-capture";

function image(
  left: number,
  top: number,
  width: number,
  height: number,
): NativeMonitorImage {
  return {
    left,
    top,
    width,
    height,
    backend: "wgc",
    data: Buffer.alloc(1),
  };
}

describe("native monitor matching", () => {
  it("matches differently ordered native images by physical bounds", () => {
    const leftDisplay = {
      bounds: { x: 0, y: 0, width: 2560, height: 1440 },
      scaleFactor: 1.5,
    };
    const rightDisplay = {
      bounds: { x: 2560, y: 0, width: 1920, height: 1080 },
      scaleFactor: 1,
    };
    const matches = matchNativeMonitors(
      [leftDisplay, rightDisplay],
      [
        image(2560, 0, 1920, 1080),
        image(0, 0, 2560, 1440),
      ],
    );

    expect(matches[0].image.width).toBe(2560);
    expect(matches[1].image.width).toBe(1920);
  });

  it("rejects partial multi-monitor captures", () => {
    expect(() =>
      matchNativeMonitors(
        [
          {
            bounds: { x: 0, y: 0, width: 1920, height: 1080 },
            scaleFactor: 1,
          },
          {
            bounds: { x: 1920, y: 0, width: 1920, height: 1080 },
            scaleFactor: 1,
          },
        ],
        [image(0, 0, 1920, 1080)],
      ),
    ).toThrow("显示器数量不匹配");
  });
});
