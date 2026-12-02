import { app, utilityProcess } from "electron";
import { join } from "node:path";
import type {
  ApplyResult,
  MouseDeviceCandidate,
  MouseDeviceStatus,
  MouseProfile,
} from "../shared/types";
import type {
  MouseWorkerPayload,
  MouseWorkerResponse,
} from "./worker-protocol";

const WORKER = join(app.getAppPath(), "out", "main", "mouse_JZM7-worker.js");
const WORKER_EXITED = "JZM7 HID worker exited";

interface Pending {
  resolve(value: unknown): void;
  reject(error: Error): void;
  timer: NodeJS.Timeout;
}

function workerExited(error: unknown): boolean {
  return error instanceof Error && error.message.startsWith(WORKER_EXITED);
}

export class MouseJzm7Client {
  private child: Electron.UtilityProcess | null = null;
  private sequence = 0;
  private workerError = "";
  private readonly pending = new Map<number, Pending>();

  enumerate(): Promise<MouseDeviceCandidate[]> {
    return this.call(5000, { cmd: "enumerate" });
  }

  status(id?: string): Promise<MouseDeviceStatus> {
    return this.call(6000, { cmd: "status", id });
  }

  async apply(profile: MouseProfile): Promise<ApplyResult> {
    const devices = await this.enumerate();
    const device = devices[0];
    if (!device) throw new Error("未找到 JZM7 接收器");
    const call = () =>
      this.call<ApplyResult>(30000, {
        cmd: "apply",
        id: device.id,
        profile,
      });
    try {
      return await call();
    } catch (error) {
      if (workerExited(error)) return call();
      throw error;
    }
  }

  async diagnostic(): Promise<ApplyResult> {
    const devices = await this.enumerate();
    const device = devices[0];
    if (!device) throw new Error("未找到 JZM7 接收器");
    return this.call<ApplyResult>(10000, {
      cmd: "diagnostic",
      id: device.id,
    });
  }

  stop(): void {
    this.kill();
    this.rejectAll("JZM7 HID client stopped");
  }

  private spawn(): void {
    const child = utilityProcess.fork(WORKER, [], { stdio: "pipe" });
    this.child = child;
    this.workerError = "";
    child.stderr?.on("data", (chunk: Buffer) => {
      const detail = chunk.toString();
      this.workerError = `${this.workerError}${detail}`.slice(-2000);
      if (process.env.JZM7_DEBUG === "1") {
        console.error("JZM7 HID worker stderr", detail);
      }
    });
    child.on("message", (message: MouseWorkerResponse) => {
      if (process.env.JZM7_DEBUG === "1") {
        console.error("[JZM7 client] message", message);
      }
      const pending = this.pending.get(message.requestId);
      if (!pending) return;
      this.pending.delete(message.requestId);
      clearTimeout(pending.timer);
      if (message.ok) pending.resolve(message.result);
      else pending.reject(new Error(message.error));
    });
    child.on("exit", (code) => {
      if (this.child !== child) return;
      this.child = null;
      const detail = this.workerError.trim();
      this.rejectAll(
        `${WORKER_EXITED} (${code})${detail ? `: ${detail}` : ""}`,
      );
    });
  }

  private call<T>(
    timeoutMs: number,
    payload: MouseWorkerPayload,
  ): Promise<T> {
    return new Promise((resolve, reject) => {
      if (!this.child) {
        try {
          this.spawn();
        } catch (error) {
          reject(error);
          return;
        }
      }
      const id = ++this.sequence;
      const timer = setTimeout(() => {
        if (!this.pending.has(id)) return;
        this.pending.delete(id);
        reject(new Error(`${payload.cmd} 超时`));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (value) => resolve(value as T),
        reject,
        timer,
      });
      try {
        this.child!.postMessage({ ...payload, requestId: id });
      } catch (error) {
        this.pending.delete(id);
        clearTimeout(timer);
        reject(error);
      }
    });
  }

  private kill(): void {
    if (!this.child) return;
    try {
      this.child.kill();
    } catch {
      // already gone
    }
    this.child = null;
  }

  private rejectAll(reason: string): void {
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(new Error(reason));
    }
    this.pending.clear();
  }
}
