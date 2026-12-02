import { describe, expect, it } from "vitest";
import {
  isSystemBatterySnapshotFresh,
  SYSTEM_BATTERY_STALE_MS,
} from "../main/system-batteries";

describe("system battery snapshots", () => {
  it("expires stale snapshots after 45 seconds", () => {
    const now = 1_000_000;
    expect(isSystemBatterySnapshotFresh(now, now)).toBe(true);
    expect(
      isSystemBatterySnapshotFresh(now, now + SYSTEM_BATTERY_STALE_MS),
    ).toBe(true);
    expect(
      isSystemBatterySnapshotFresh(now, now + SYSTEM_BATTERY_STALE_MS + 1),
    ).toBe(false);
    expect(isSystemBatterySnapshotFresh(0, now)).toBe(false);
  });
});
