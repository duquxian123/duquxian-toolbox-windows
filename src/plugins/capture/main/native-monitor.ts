import type { Rectangle } from "../shared/types";
import type { NativeMonitorImage } from "./native-capture";

export interface PhysicalDisplay {
  bounds: Rectangle;
  scaleFactor: number;
}

export function matchNativeMonitors<T extends PhysicalDisplay>(
  displays: T[],
  images: NativeMonitorImage[],
): Array<{ display: T; image: NativeMonitorImage }> {
  if (displays.length !== images.length) {
    throw new Error("原生截图显示器数量不匹配");
  }
  const unused = new Set(images.keys());
  return displays.map((display) => {
    let bestIndex = -1;
    let bestScore = Number.NEGATIVE_INFINITY;
    for (const index of unused) {
      const image = images[index];
      const score = overlapScore(display.bounds, image);
      if (score > bestScore) {
        bestScore = score;
        bestIndex = index;
      }
    }
    if (bestIndex < 0) {
      throw new Error("原生截图缺少显示器");
    }
    unused.delete(bestIndex);
    return { display, image: images[bestIndex] };
  });
}

function overlapScore(
  display: Rectangle,
  image: NativeMonitorImage,
): number {
  const left = Math.max(display.x, image.left);
  const top = Math.max(display.y, image.top);
  const right = Math.min(
    display.x + display.width,
    image.left + image.width,
  );
  const bottom = Math.min(
    display.y + display.height,
    image.top + image.height,
  );
  const overlap = Math.max(0, right - left) * Math.max(0, bottom - top);
  const displayCenterX = display.x + display.width / 2;
  const displayCenterY = display.y + display.height / 2;
  const imageCenterX = image.left + image.width / 2;
  const imageCenterY = image.top + image.height / 2;
  const distance = Math.hypot(
    displayCenterX - imageCenterX,
    displayCenterY - imageCenterY,
  );
  return overlap - distance;
}
