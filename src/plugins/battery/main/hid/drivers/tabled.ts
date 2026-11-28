import { exchange } from "../exchange";
import * as table from "./table";
import type { BatteryHidChannel, BatteryLogicalDevice } from "../catalog";
import type { BatteryReading } from "../../../shared/types";

function channelsFor(
  device: BatteryLogicalDevice,
  entry: table.TableDevice,
): BatteryHidChannel[] {
  const rule = entry.channel;
  if (!rule) return device.channels.filter((channel) => channel.usagePage >= 0xff00);
  return device.channels.filter(
    (channel) =>
      (rule.usagePage === undefined || channel.usagePage === rule.usagePage) &&
      (rule.usage === undefined || channel.usage === rule.usage) &&
      (rule.interface === undefined || channel.interface === rule.interface),
  );
}

export function matches(device: BatteryLogicalDevice): boolean {
  const entry = table.find(device);
  return !!entry && channelsFor(device, entry).length > 0;
}

async function runSteps(
  channel: BatteryHidChannel,
  entry: table.TableDevice,
  productId: number,
): Promise<BatteryReading> {
  const reading: Partial<BatteryReading> = { charging: null };
  for (const step of entry.steps) {
    const part = await exchange(channel, step.request, (frame) => step.parse(frame, productId));
    if (part.offline) throw new Error(`${entry.kind} is off`);
    Object.assign(reading, part);
  }
  if (typeof reading.capacity !== "number") throw new Error("waiting for device to report");
  return reading as BatteryReading;
}

export async function readBattery(
  device: BatteryLogicalDevice,
): Promise<BatteryReading> {
  const entry = table.find(device);
  if (!entry) throw new Error("unsupported device");
  let lastError = new Error("no command channel");
  let silent = false;
  for (const channel of channelsFor(device, entry)) {
    try {
      return await runSteps(channel, entry, device.productId);
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
      if (/^timeout/.test(lastError.message)) silent = true;
      if (/ is off$/.test(lastError.message)) break;
    }
  }
  if (silent && !entry.wired && !/ is off$/.test(lastError.message)) {
    throw new Error(`${entry.kind} is not answering`);
  }
  throw lastError;
}

export const id = "tabled";
export { channelsFor };
