import type {
  ApplyResult,
  MouseDeviceStatus,
  MouseProfile,
  MouseState,
} from "./types";

export interface MouseJzm7Api {
  getState(): Promise<MouseState>;
  saveProfile(profile: MouseProfile): Promise<MouseState>;
  setActiveProfile(profileId: string): Promise<MouseState>;
  importLegacy(): Promise<{ imported: boolean; state: MouseState }>;
  refreshDevice(): Promise<MouseDeviceStatus>;
  applyProfile(profile: MouseProfile): Promise<ApplyResult>;
  startDiagnostic(): Promise<ApplyResult>;
}
