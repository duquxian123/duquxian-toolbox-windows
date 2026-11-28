import { findChannel } from "../catalog";
import { frameToReading, toPercent } from "../scale";
import * as session from "../session";
import type {
  BatteryCalibrationProfile,
  BatteryReading,
} from "../../../shared/types";
import type { BatteryFrame } from "./types";
import type { BatteryLogicalDevice } from "../catalog";

const INPUT_TIMEOUT_MS = 8000;
const READ_SLICE_MS = 100;

function matching(
  frame: BatteryFrame,
  profile: BatteryCalibrationProfile,
): BatteryReading | null {
  return frame[0] === profile.reportId ? frameToReading(frame, profile) : null;
}

async function readInput(
  path: string,
  device: Parameters<typeof session.read>[1],
  profile: BatteryCalibrationProfile,
): Promise<BatteryReading> {
  let latest: BatteryReading | null = null;
  for (const frame of await session.readQueued(path, device)) {
    latest = matching(frame, profile) ?? latest;
  }
  if (latest) return latest;
  if (profile.trigger) await session.write(path, device, profile.trigger).catch(() => {});
  const deadline = Date.now() + INPUT_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const reading = matching(await session.read(path, device, READ_SLICE_MS), profile);
    if (reading) return reading;
  }
  throw new Error("timeout waiting for device response");
}

export async function readBattery(
  device: BatteryLogicalDevice,
  profile?: BatteryCalibrationProfile | null,
): Promise<BatteryReading> {
  if (!profile) throw new Error("device needs calibration");
  const channel = findChannel(device, profile.usagePage, profile.usage);
  if (!channel) throw new Error("calibrated channel not present on this device");
  const handle = await session.acquire(channel.path);
  if (profile.reportKind !== "feature") return readInput(channel.path, handle, profile);
  const report = await session.getFeatureReport(
    channel.path,
    handle,
    profile.reportId,
    profile.readLength,
  );
  const reading = frameToReading(report, profile);
  if (!reading) throw new Error("waiting for device to report");
  return reading;
}

export const id = "generic";
export { toPercent };
