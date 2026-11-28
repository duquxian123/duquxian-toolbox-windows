import type { BatteryDevice, BatteryHistoryPoint } from "./types";

const WOBBLE = 15;

export function drainRatePerHour(
  history: BatteryHistoryPoint[] | undefined,
): number | null {
  if (!history || history.length < 2) return null;
  let totalDrop = 0;
  let totalHours = 0;
  for (let index = 1; index < history.length; index += 1) {
    const previous = history[index - 1];
    const current = history[index];
    if (previous.ch || current.ch) continue;
    const drop = previous.c - current.c;
    const hours = (current.t - previous.t) / 3_600_000;
    if (drop < -WOBBLE || hours <= 0 || hours > 72) continue;
    totalDrop += drop;
    totalHours += hours;
  }
  return totalDrop >= 2 && totalHours >= 0.25
    ? totalDrop / totalHours
    : null;
}

export function estimateHoursLeft(
  history: BatteryHistoryPoint[] | undefined,
  capacity: number | null | undefined,
): number | null {
  if (capacity == null) return null;
  const rate = drainRatePerHour(history);
  return rate ? capacity / rate : null;
}

export function lastChargedAt(
  history: BatteryHistoryPoint[] | undefined,
): number | null {
  if (!history) return null;
  for (let index = history.length - 1; index >= 0; index -= 1) {
    if (history[index].ch) return history[index].t;
    if (index > 0 && history[index].c > history[index - 1].c) {
      return history[index].t;
    }
  }
  return null;
}

export function urgencyCompare(a: BatteryDevice, b: BatteryDevice): number {
  const rank = (device: BatteryDevice) => {
    if (device.online === false) return 3;
    if (typeof device.lastReading?.capacity !== "number") return 2;
    return device.lastReading.charging ? 1 : 0;
  };
  return (
    rank(a) - rank(b) ||
    (a.lastReading?.capacity ?? 0) - (b.lastReading?.capacity ?? 0) ||
    (a.order ?? 1e9) - (b.order ?? 1e9)
  );
}
