import type { BatteryDevice } from "../shared/types";
import { lastChargedAt } from "../shared/estimate";

export function displayName(device: BatteryDevice): string {
  return device.customName || device.product || "无线外设";
}

export function deviceIcon(device: BatteryDevice): string {
  return deviceIconFromName(`${device.product} ${device.manufacturer}`);
}

export function deviceIconFromName(name: string): string {
  if (/headset|耳机|arctis|cloud|maxwell|virtuoso|void/i.test(name)) return "headset";
  if (/controller|dualsense|dualshock|xbox/i.test(name)) return "controller";
  if (/mouse|receiver|鼠标|m7/i.test(name)) return "mouse";
  return "battery";
}

export function capacityTone(device: BatteryDevice): "good" | "warn" | "low" | "off" {
  const capacity = device.lastReading?.capacity;
  if (capacity == null) return "off";
  if (capacity <= 20) return "low";
  if (capacity <= 45) return "warn";
  return "good";
}

export function batteryStatus(device: BatteryDevice): string {
  const tone = capacityTone(device);
  if (tone === "low") return "电量低";
  if (tone === "warn") return "电量偏低";
  if (tone === "off") return "等待读数";
  return "电量充足";
}

export function timeAgo(timestamp: number | null | undefined): string {
  if (!timestamp) return "从未";
  const seconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (seconds < 60) return `${seconds} 秒前`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时前`;
  return `${Math.floor(hours / 24)} 天前`;
}

export function formatDuration(hours: number): string {
  if (hours >= 24) {
    const days = Math.floor(hours / 24);
    const rest = Math.round(hours - days * 24);
    return rest ? `${days} 天 ${rest} 小时` : `${days} 天`;
  }
  if (hours >= 1) return `${Math.round(hours)} 小时`;
  return `${Math.max(5, Math.round(hours * 60))} 分钟`;
}

export function formatLastCharged(history: BatteryDevice["history"]): string {
  const timestamp = lastChargedAt(history);
  return timestamp ? timeAgo(timestamp) : "未知";
}

export function formatRate(rate: number | null): string {
  if (!rate) return "仍在学习";
  const daily = rate * 24;
  return daily >= 100 ? `${rate.toFixed(1)}% / 小时` : `${daily.toFixed(1)}% / 天`;
}

