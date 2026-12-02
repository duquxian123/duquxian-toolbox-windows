import type {
  ApplyResult,
  MouseDeviceCandidate,
  MouseDeviceStatus,
  MouseProfile,
} from "../shared/types";

export type MouseWorkerPayload =
  | { cmd: "enumerate" }
  | { cmd: "status"; id?: string }
  | { cmd: "apply"; id: string; profile: MouseProfile }
  | { cmd: "diagnostic"; id: string };

export type MouseWorkerRequest = MouseWorkerPayload & { requestId: number };

export type MouseWorkerResult =
  | MouseDeviceCandidate[]
  | MouseDeviceStatus
  | ApplyResult;

export type MouseWorkerResponse =
  | { requestId: number; ok: true; result: MouseWorkerResult }
  | { requestId: number; ok: false; error: string };
