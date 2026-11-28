import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";
import type { Logger } from "../../../main/logger";

const PROTOCOL_MAGIC = 0x31504757;
const CAPTURE_COMMAND = 1;
const HEADER_BYTES = 20;
const MONITOR_HEADER_BYTES = 28;
const CAPTURE_TIMEOUT_MS = 1_500;
const MAX_IMAGE_BYTES = 512 * 1024 * 1024;

export interface NativeMonitorImage {
  left: number;
  top: number;
  width: number;
  height: number;
  backend: "wgc" | "gdi";
  data: Buffer;
}

interface PendingCapture {
  resolve(images: NativeMonitorImage[]): void;
  reject(error: Error): void;
  timer: NodeJS.Timeout;
}

export function nativeCapturePath(): string {
  const root = app.isPackaged
    ? join(process.resourcesPath, "plugins", "capture", "resources")
    : join(app.getAppPath(), "src", "plugins", "capture", "resources");
  return join(root, "wgc-capture.exe");
}

export class NativeCaptureClient {
  private child: ChildProcessWithoutNullStreams | null = null;
  private chunks: Buffer[] = [];
  private bufferedBytes = 0;
  private pending: PendingCapture | null = null;
  private stderr = "";

  constructor(private readonly logger: Logger) {}

  start(): void {
    if (process.platform !== "win32") {
      return;
    }
    const executable = nativeCapturePath();
    if (!existsSync(executable)) {
      this.logger.warn("原生截图辅助程序不存在", { executable });
      return;
    }
    if (this.child && !this.child.killed) {
      return;
    }
    this.chunks = [];
    this.bufferedBytes = 0;
    this.stderr = "";
    const child = spawn(
      executable,
      [
        "--parent",
        String(process.pid),
        ...(process.env.TOOLBOX_FORCE_GDI_CAPTURE === "1"
          ? ["--force-gdi"]
          : []),
      ],
      {
        windowsHide: true,
        stdio: ["pipe", "pipe", "pipe"],
      },
    );
    this.child = child;
    child.stdout.on("data", (chunk: Buffer) => this.onData(chunk));
    child.stderr.on("data", (chunk: Buffer) => {
      this.stderr = `${this.stderr}${chunk.toString("utf8")}`.slice(-4_000);
    });
    child.on("error", (error) => {
      this.failPending(error);
    });
    child.on("exit", (code, signal) => {
      if (this.child === child) {
        this.child = null;
      }
      this.failPending(
        new Error(
          `原生截图辅助程序已退出：${signal ?? code ?? "unknown"}${
            this.stderr ? `；${this.stderr.trim()}` : ""
          }`,
        ),
      );
    });
    this.logger.info("原生截图辅助程序已启动", { executable });
  }

  async capture(): Promise<NativeMonitorImage[]> {
    if (this.pending) {
      throw new Error("已有原生截图正在进行");
    }
    this.start();
    const child = this.child;
    if (!child || child.killed) {
      throw new Error("原生截图辅助程序不可用");
    }

    const request = Buffer.alloc(8);
    request.writeUInt32LE(PROTOCOL_MAGIC, 0);
    request.writeUInt32LE(CAPTURE_COMMAND, 4);
    const startedAt = performance.now();
    const result = new Promise<NativeMonitorImage[]>((resolve, reject) => {
      const timer = setTimeout(() => {
        const error = new Error("原生截图响应超时");
        this.failPending(error);
        this.stop();
      }, CAPTURE_TIMEOUT_MS);
      this.pending = { resolve, reject, timer };
    });
    child.stdin.write(request);
    const images = await result;
    this.logger.info("原生截图完成", {
      monitors: images.length,
      durationMs: Math.round(performance.now() - startedAt),
    });
    return images;
  }

  stop(): void {
    this.failPending(new Error("原生截图辅助程序已停止"));
    const child = this.child;
    this.child = null;
    if (child && !child.killed) {
      child.kill();
    }
  }

  private onData(chunk: Buffer): void {
    this.chunks.push(chunk);
    this.bufferedBytes += chunk.length;
    while (this.pending) {
      const parsed = this.tryParse();
      if (!parsed) {
        return;
      }
      const pending = this.pending;
      this.pending = null;
      clearTimeout(pending.timer);
      if (parsed.error) {
        pending.reject(parsed.error);
      } else {
        pending.resolve(parsed.images);
      }
    }
  }

  private tryParse():
    | { images: NativeMonitorImage[]; error?: never }
    | { error: Error; images?: never }
    | null {
    if (this.bufferedBytes < HEADER_BYTES) {
      return null;
    }
    const header = this.peek(HEADER_BYTES);
    if (header.readUInt32LE(0) !== PROTOCOL_MAGIC) {
      this.resetOutput();
      return { error: new Error("原生截图协议不匹配") };
    }

    const status = header.readInt32LE(4);
    const totalLength = header.readUInt32LE(8);
    const count = header.readUInt32LE(12);
    const messageLength = header.readUInt32LE(16);
    if (totalLength < HEADER_BYTES || totalLength > MAX_IMAGE_BYTES) {
      this.resetOutput();
      return { error: new Error("原生截图响应长度异常") };
    }
    if (this.bufferedBytes < totalLength) {
      return null;
    }
    const output = Buffer.concat(this.chunks, this.bufferedBytes);
    const response = output.subarray(0, totalLength);
    const remaining = output.subarray(totalLength);
    this.chunks = remaining.length > 0 ? [remaining] : [];
    this.bufferedBytes = remaining.length;

    if (status !== 0) {
      if (messageLength > totalLength - HEADER_BYTES) {
        return { error: new Error("原生截图错误信息长度异常") };
      }
      const message = response.toString(
        "utf8",
        HEADER_BYTES,
        HEADER_BYTES + messageLength,
      );
      return { error: new Error(message || "原生截图失败") };
    }
    if (count > 16) {
      this.resetOutput();
      return { error: new Error("原生截图显示器数量异常") };
    }

    let offset = HEADER_BYTES;
    const headers: Array<{
      left: number;
      top: number;
      width: number;
      height: number;
      stride: number;
      dataLength: number;
      dataOffset: number;
      backend: "wgc" | "gdi";
    }> = [];
    for (let index = 0; index < count; index += 1) {
      if (response.length < offset + MONITOR_HEADER_BYTES) {
        this.resetOutput();
        return { error: new Error("原生截图响应不完整") };
      }
      const header = {
        left: response.readInt32LE(offset),
        top: response.readInt32LE(offset + 4),
        width: response.readUInt32LE(offset + 8),
        height: response.readUInt32LE(offset + 12),
        stride: response.readUInt32LE(offset + 16),
        dataLength: response.readUInt32LE(offset + 20),
        backend:
          response.readUInt32LE(offset + 24) === 1
            ? ("gdi" as const)
            : ("wgc" as const),
      };
      if (
        header.width === 0 ||
        header.height === 0 ||
        header.stride !== header.width * 4 ||
        header.dataLength > MAX_IMAGE_BYTES ||
        header.dataLength !== header.stride * header.height
      ) {
        this.resetOutput();
        return { error: new Error("原生截图图像尺寸异常") };
      }
      offset += MONITOR_HEADER_BYTES;
      if (response.length < offset + header.dataLength) {
        this.resetOutput();
        return { error: new Error("原生截图图像数据不完整") };
      }
      headers.push({ ...header, dataOffset: offset });
      offset += header.dataLength;
    }

    const images = headers.map((header) => {
      const data = Buffer.from(
        response.subarray(
          header.dataOffset,
          header.dataOffset + header.dataLength,
        ),
      );
      return {
        left: header.left,
        top: header.top,
        width: header.width,
        height: header.height,
        backend: header.backend,
        data,
      };
    });
    return { images };
  }

  private peek(length: number): Buffer {
    const result = Buffer.allocUnsafe(length);
    let offset = 0;
    for (const chunk of this.chunks) {
      const copied = Math.min(chunk.length, length - offset);
      chunk.copy(result, offset, 0, copied);
      offset += copied;
      if (offset === length) {
        break;
      }
    }
    return result;
  }

  private resetOutput(): void {
    this.chunks = [];
    this.bufferedBytes = 0;
  }

  private failPending(error: Error): void {
    const pending = this.pending;
    this.pending = null;
    if (pending) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
  }
}
