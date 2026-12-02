import type { MouseJzm7Api } from "../shared/api";
import type {
  ApplyResult,
  MouseDeviceStatus,
  MouseProfile,
  MouseState,
} from "../shared/types";

const invoke = <T>(channel: string, payload?: unknown): Promise<T> =>
  window.toolbox.invokePlugin<T>("mouse_JZM7", channel, payload);

export const mouseApi: MouseJzm7Api = {
  getState: () => invoke<MouseState>("get-state"),
  saveProfile: (profile: MouseProfile) =>
    invoke<MouseState>("save-profile", { profile }),
  setActiveProfile: (id: string) =>
    invoke<MouseState>("set-active-profile", { id }),
  importLegacy: () =>
    invoke<{ imported: boolean; state: MouseState }>("import-legacy"),
  refreshDevice: () => invoke<MouseDeviceStatus>("refresh-device"),
  applyProfile: (profile: MouseProfile) =>
    invoke<ApplyResult>("apply-profile", { profile }),
  startDiagnostic: () => invoke<ApplyResult>("start-diagnostic"),
};
