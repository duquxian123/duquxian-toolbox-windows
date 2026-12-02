import * as HID from "node-hid";
import { buildApplyPlan } from "../shared/protocol";
import type {
  ApplyResult,
  DeviceCommand,
  MouseDeviceCandidate,
  MouseDeviceStatus,
  MouseProfile,
} from "../shared/types";
import {
  commandAckMatches,
  encodeCommandFrame,
  INPUT_REPORT_ID,
  OUTPUT_REPORT_ID,
  REPORT_LENGTH,
} from "../shared/wire";

const VENDOR_ID = 0x369b;
const PRODUCT_ID = 0x04f4;
const USAGE_PAGE = 0xffa0;
const USAGE = 2;
const ACK_TIMEOUT_MS = 2500;
const COMMAND_GAP_MS = 200;
const debugEnabled = () => process.env.JZM7_DEBUG === "1";
const trace = (...values: unknown[]) => {
  if (debugEnabled()) console.error("[JZM7 HID]", ...values);
};

interface OpenDevice {
  id: string;
  path: string;
  handle: HID.HIDAsync;
}

const sessions = new Map<string, OpenDevice>();

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function deviceId(path: string, serialNumber?: string): string {
  return serialNumber?.trim() || path;
}

function candidates(): MouseDeviceCandidate[] {
  return HID.devices()
    .filter(
      (device) =>
        device.vendorId === VENDOR_ID &&
        device.productId === PRODUCT_ID &&
        device.usagePage === USAGE_PAGE &&
        device.usage === USAGE &&
        typeof device.path === "string",
    )
    .map((device) => ({
      id: deviceId(device.path!, device.serialNumber),
      product: device.product || "JZ M7 Receiver",
      manufacturer: device.manufacturer || "ITON Corp.",
      serialNumber: device.serialNumber || null,
      vendorId: VENDOR_ID,
      productId: PRODUCT_ID,
    }));
}

export function enumerate(): MouseDeviceCandidate[] {
  return candidates();
}

async function open(id?: string): Promise<OpenDevice> {
  const available = candidates();
  const target = id
    ? available.find((device) => device.id === id)
    : available[0];
  if (!target) throw new Error("未找到 JZM7 接收器，请确认鼠标和接收器已连接");
  const raw = HID.devices().find(
    (device) =>
      device.vendorId === VENDOR_ID &&
      device.productId === PRODUCT_ID &&
      device.usagePage === USAGE_PAGE &&
      device.usage === USAGE &&
      deviceId(device.path!, device.serialNumber) === target.id,
  );
  if (!raw?.path) throw new Error("JZM7 厂商 HID 通道不可用");
  const existing = sessions.get(target.id);
  if (existing?.path === raw.path) return existing;
  if (existing) {
    sessions.delete(target.id);
    await existing.handle.close().catch(() => undefined);
  }
  try {
    const handle = await HID.HIDAsync.open(raw.path);
    const opened = { id: target.id, path: raw.path, handle };
    sessions.set(target.id, opened);
    return opened;
  } catch (error) {
    throw new Error(
      `无法打开 JZM7 厂商通道。请先关闭原 JZM7 驱动后重试：${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
}

function report(command: number, data: number[]): Buffer {
  const bytes = Buffer.alloc(REPORT_LENGTH);
  bytes[0] = OUTPUT_REPORT_ID;
  bytes[1] = command;
  for (let index = 0; index < Math.min(data.length, REPORT_LENGTH - 2); index += 1) {
    bytes[index + 2] = data[index] & 0xff;
  }
  return bytes;
}

async function drain(device: OpenDevice): Promise<void> {
  for (let index = 0; index < 64; index += 1) {
    const frame = await device.handle.read(0);
    if (!frame?.length) return;
  }
}

async function invalidate(device: OpenDevice): Promise<void> {
  if (sessions.get(device.id)?.handle === device.handle) {
    sessions.delete(device.id);
  }
  await device.handle.close().catch(() => undefined);
}

async function readUntil(
  handle: HID.HIDAsync,
  accept: (frame: number[]) => boolean,
  timeoutMs = ACK_TIMEOUT_MS,
): Promise<number[]> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const frame = await handle.read(100);
    if (!frame?.length) continue;
    const bytes = Array.from(frame);
    if (accept(bytes)) return bytes;
  }
  throw new Error("等待鼠标确认超时");
}

function commandFrame(command: DeviceCommand): Buffer {
  const bytes = Buffer.alloc(REPORT_LENGTH);
  Buffer.from(encodeCommandFrame(command)).copy(bytes);
  return bytes;
}

async function execute(device: OpenDevice, command: DeviceCommand): Promise<void> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      await device.handle.write(commandFrame(command));
      await readUntil(device.handle, (frame) =>
        commandAckMatches(command, frame),
      );
      await wait(COMMAND_GAP_MS);
      return;
    } catch (error) {
      lastError = error;
      await wait(120);
    }
  }
  throw new Error(
    `${command.label} 写入失败：${
      lastError instanceof Error ? lastError.message : String(lastError)
    }`,
  );
}

function disconnectedStatus(): MouseDeviceStatus {
  return {
    connected: false,
    id: null,
    product: "JZ M7 Receiver",
    manufacturer: "ITON Corp.",
    serialNumber: null,
    battery: null,
    workMode: null,
    dpiIndex: null,
    firmware: null,
    raw: [],
    readAt: Date.now(),
  };
}

function parseStatus(
  candidate: MouseDeviceCandidate,
  frame: number[],
): MouseDeviceStatus {
  const data = frame[0] === INPUT_REPORT_ID ? frame.slice(1) : frame;
  const version = data.slice(14, 18);
  const firmware =
    version.length === 4 && version.some((value) => value !== 0)
      ? version.join(".")
      : null;
  return {
    connected: true,
    id: candidate.id,
    product: candidate.product,
    manufacturer: candidate.manufacturer,
    serialNumber: candidate.serialNumber,
    battery:
      typeof data[7] === "number" && data[7] > 0 && data[7] <= 100
        ? data[7]
        : null,
    workMode: typeof data[1] === "number" ? data[1] : null,
    dpiIndex:
      typeof data[10] === "number" && data[10] > 0 ? data[10] - 1 : null,
    firmware,
    raw: frame,
    readAt: Date.now(),
  };
}

async function readStatusAttempt(id?: string): Promise<MouseDeviceStatus> {
  const available = candidates();
  const candidate = id
    ? available.find((device) => device.id === id)
    : available[0];
  if (!candidate) return disconnectedStatus();
  trace("status candidate", candidate.id);
  const device = await open(candidate.id);
  try {
    trace("status opened", device.path);
    await drain(device);
    trace("status drained");
    await device.handle.write(report(0x50, []));
    trace("status query written");
    const frame = await readUntil(
      device.handle,
      (bytes) => bytes[0] === INPUT_REPORT_ID && bytes[1] === 0x50,
      4000,
    );
    trace("status response", frame.slice(0, 20));
    return parseStatus(candidate, frame);
  } catch (error) {
    await invalidate(device);
    throw error;
  }
}

export async function readStatus(id?: string): Promise<MouseDeviceStatus> {
  try {
    return await readStatusAttempt(id);
  } catch {
    return readStatusAttempt(id);
  }
}

async function applyProfileAttempt(
  id: string,
  profile: MouseProfile,
): Promise<ApplyResult> {
  const device = await open(id);
  try {
    await drain(device);
    const plan = buildApplyPlan(profile);
    for (const command of plan) {
      await execute(device, command);
    }
    return {
      message: `${profile.name} 已写入并确认`,
      commandCount: plan.length,
    };
  } catch (error) {
    await invalidate(device);
    throw error;
  }
}

export async function applyProfile(
  id: string,
  profile: MouseProfile,
): Promise<ApplyResult> {
  try {
    return await applyProfileAttempt(id, profile);
  } catch {
    return applyProfileAttempt(id, profile);
  }
}

export async function applyDiagnosticMappings(id: string): Promise<ApplyResult> {
  const device = await open(id);
  try {
    await drain(device);
    const commands: DeviceCommand[] = [
      {
        type: "keymap",
        label: "诊断：后侧按键 → F13",
        index: 4,
        code: [0x00, 0x68, 0x00, 0x00, 0x00],
      },
      {
        type: "keymap",
        label: "诊断：靠近滚轮按键 → F14",
        index: 5,
        code: [0x00, 0x69, 0x00, 0x00, 0x00],
      },
    ];
    for (const command of commands) {
      await execute(device, command);
    }
    return {
      message: "诊断映射已写入",
      commandCount: commands.length,
    };
  } catch (error) {
    await invalidate(device);
    throw error;
  }
}

export async function shutdown(): Promise<void> {
  const openDevices = [...sessions.values()];
  sessions.clear();
  await Promise.allSettled(openDevices.map((device) => device.handle.close()));
}
