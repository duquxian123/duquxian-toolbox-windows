import { describe, expect, it } from "vitest";
import {
  hasReportedCapacity,
  parseVoltage,
} from "../main/hid/drivers/hidpp";

describe("Logitech HID++ battery parsing", () => {
  it("treats zero percent as a valid reported capacity", () => {
    const reading = parseVoltage([0x0d, 0xac, 0x00]);
    expect(reading.capacity).toBe(0);
    expect(hasReportedCapacity(reading)).toBe(true);
  });
});
