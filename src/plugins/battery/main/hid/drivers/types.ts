import type {
  BatteryCalibrationProfile,
  BatteryReading,
} from "../../../shared/types";
import type {
  BatteryHidChannel,
  BatteryLogicalDevice,
} from "../catalog";

export type BatteryFrame = number[];

export type BatteryParseResult =
  | (Partial<BatteryReading> & { offline?: boolean })
  | null;

export type BatteryChannelMatcher = (
  device: BatteryLogicalDevice,
) => BatteryHidChannel | undefined;

export interface BatteryDriver {
  id: string;
  eventDriven?: boolean;
  hasWiredIdentity?: boolean;
  needsIdentify?: boolean;
  matches?(device: BatteryLogicalDevice): boolean;
  readBattery?(
    device: BatteryLogicalDevice,
    profile?: BatteryCalibrationProfile | null,
  ): Promise<BatteryReading>;
  identify?(device: BatteryLogicalDevice): Promise<string | null>;
}
