import type {
  BatteryCalibrationFrame,
  BatteryCalibrationProfile,
  BatteryReading,
} from "../../shared/types";
import type { BatteryLogicalDevice } from "./catalog";

export type BatteryWorkerPayload =
  | { cmd: "enumerate" }
  | {
      cmd: "readBattery";
      args: [string, BatteryLogicalDevice, BatteryCalibrationProfile | null];
    }
  | { cmd: "identify"; args: [string, BatteryLogicalDevice] }
  | { cmd: "capture"; args: [BatteryLogicalDevice] };

export type BatteryWorkerRequest = BatteryWorkerPayload & { id: number };

export type BatteryWorkerResult =
  | BatteryLogicalDevice[]
  | BatteryReading
  | BatteryCalibrationFrame[]
  | string
  | null;

export type BatteryWorkerResponse =
  | { id: number; ok: true; result: BatteryWorkerResult }
  | { id: number; ok: false; error: string };
