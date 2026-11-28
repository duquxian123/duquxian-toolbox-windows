import type { Rectangle } from "../shared/types";

interface DisplayGeometry {
  bounds: Rectangle;
  scaleFactor: number;
}

interface CaptureSource {
  id: string;
  display_id: string;
}

export function thumbnailSizeForDisplays(
  displays: DisplayGeometry[],
): { width: number; height: number } {
  return {
    width: Math.max(
      1,
      ...displays.map((display) =>
        Math.round(display.bounds.width * display.scaleFactor),
      ),
    ),
    height: Math.max(
      1,
      ...displays.map((display) =>
        Math.round(display.bounds.height * display.scaleFactor),
      ),
    ),
  };
}

export function findDisplaySource<T extends CaptureSource>(
  sources: T[],
  displayId: string,
  displayIndex: number,
): T | undefined {
  return (
    sources.find(
      (source) => String(source.display_id) === String(displayId),
    ) ?? sources[displayIndex]
  );
}
