import { app } from "electron";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import type {
  BatteryCalibrationProfile,
  BatteryDevice,
  BatteryDeviceRoute,
  BatteryHistoryPoint,
  BatteryReading,
  BatterySettings,
} from "../shared/types";
import { readJsonRecovering } from "../../../main/fs-utils";
import { JsonWriteQueue } from "../../../main/json-write-queue";
import type { Logger } from "../../../main/logger";
import {
  DEFAULT_BATTERY_SETTINGS,
  sanitizeBatterySettings,
} from "./settings";

interface BatteryStoreData {
  version: 1;
  migratedFromBatteryHub: boolean;
  devices: Record<string, BatteryDevice>;
  settings: BatterySettings;
}

const EMPTY_DATA = (): BatteryStoreData => ({
  version: 1,
  migratedFromBatteryHub: false,
  devices: {},
  settings: { ...DEFAULT_BATTERY_SETTINGS },
});

function objectOf(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function text(value: unknown, maxLength: number): string | null {
  return typeof value === "string"
    ? value.slice(0, maxLength)
    : null;
}

function finite(
  value: unknown,
  min = Number.NEGATIVE_INFINITY,
  max = Number.POSITIVE_INFINITY,
): number | null {
  return typeof value === "number" &&
    Number.isFinite(value) &&
    value >= min &&
    value <= max
    ? value
    : null;
}

function byteArray(value: unknown, maxLength = 1024): number[] | null {
  if (!Array.isArray(value)) return null;
  return value
    .slice(0, maxLength)
    .filter((item): item is number =>
      Number.isInteger(item) && item >= 0 && item <= 255,
    );
}

function sanitizeProfile(value: unknown): BatteryCalibrationProfile | null {
  const source = objectOf(value);
  if (!source) return null;
  const usagePage = finite(source.usagePage, 0, 0xffff);
  const usage = finite(source.usage, 0, 0xffff);
  const reportId = finite(source.reportId, 0, 0xff);
  const readLength = finite(source.readLength, 1, 1024);
  const byteOffset = finite(source.byteOffset, 0, 1023);
  const scaleMin = finite(source.scaleMin);
  const scaleMax = finite(source.scaleMax);
  if (
    usagePage === null ||
    reportId === null ||
    readLength === null ||
    byteOffset === null ||
    scaleMin === null ||
    scaleMax === null ||
    (source.reportKind !== "feature" && source.reportKind !== "input")
  ) {
    return null;
  }
  return {
    usagePage: Math.round(usagePage),
    ...(usage === null ? {} : { usage: Math.round(usage) }),
    reportKind: source.reportKind,
    reportId: Math.round(reportId),
    readLength: Math.round(readLength),
    trigger:
      source.trigger === null ? null : byteArray(source.trigger, 1024),
    byteOffset: Math.min(Math.round(byteOffset), Math.round(readLength) - 1),
    scaleMin,
    scaleMax,
  };
}

function sanitizeRoute(value: unknown): BatteryDeviceRoute | null {
  const source = objectOf(value);
  if (!source) return null;
  const id = text(source.id, 256)?.trim();
  const driverId = text(source.driverId, 80)?.trim();
  if (!id || !driverId) return null;
  return {
    id,
    driverId,
    profile: sanitizeProfile(source.profile),
  };
}

function sanitizeReading(value: unknown): BatteryReading | null {
  const source = objectOf(value);
  if (!source) return null;
  const capacity = finite(source.capacity, 0, 100);
  if (capacity === null) return null;
  const voltageMv = finite(source.voltageMv, 0, 100_000);
  const raw = byteArray(source.raw);
  return {
    capacity: Math.round(capacity),
    charging:
      typeof source.charging === "boolean" ? source.charging : null,
    ...(voltageMv === null ? {} : { voltageMv }),
    ...(raw === null ? {} : { raw }),
  };
}

function sanitizeHistory(value: unknown): BatteryHistoryPoint[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((entry): BatteryHistoryPoint | null => {
      const source = objectOf(entry);
      if (!source) return null;
      const time = finite(source.t, 0);
      const capacity = finite(source.c, 0, 100);
      if (
        time === null ||
        capacity === null ||
        (source.ch !== 0 && source.ch !== 1)
      ) {
        return null;
      }
      return {
        t: Math.round(time),
        c: Math.round(capacity),
        ch: source.ch,
      };
    })
    .filter((entry): entry is BatteryHistoryPoint => entry !== null)
    .slice(-300);
}

function sanitizeDevice(
  id: string,
  value: unknown,
  includeRuntime: boolean,
): BatteryDevice | null {
  if (
    !id.trim() ||
    id === "__proto__" ||
    id === "constructor" ||
    id === "prototype"
  ) {
    return null;
  }
  const source = objectOf(value);
  if (!source) return null;
  const order = finite(source.order);
  const alertThreshold = finite(source.alertThreshold, 5, 95);
  const customName = text(source.customName, 40);
  const customIcon = text(source.customIcon, 16);
  const identity = text(source.identity, 256);
  const reading = includeRuntime
    ? sanitizeReading(source.lastReading)
    : null;
  const lastReadingAt = includeRuntime
    ? finite(source.lastReadingAt, 0)
    : null;
  const lastError = includeRuntime ? text(source.lastError, 500) : null;
  const failedReads = includeRuntime
    ? finite(source.failedReads, 0, Number.MAX_SAFE_INTEGER)
    : null;

  return {
    id,
    product: text(source.product, 160)?.trim() || "未知设备",
    manufacturer: text(source.manufacturer, 160)?.trim() || "",
    driverId: text(source.driverId, 80)?.trim() || "generic",
    profile: sanitizeProfile(source.profile),
    customName: customName?.trim() || null,
    customIcon: customIcon?.trim() || null,
    order: order === null ? null : Math.round(order),
    hidden: source.hidden === true,
    alertThreshold:
      alertThreshold === null ? null : Math.round(alertThreshold / 5) * 5,
    ...(includeRuntime
      ? {
          lastReading: reading,
          lastReadingAt: lastReadingAt === null ? null : Math.round(lastReadingAt),
          lastError,
          online: typeof source.online === "boolean" ? source.online : undefined,
          failedReads:
            failedReads === null ? 0 : Math.round(failedReads),
          history: sanitizeHistory(source.history),
        }
      : {}),
    links: Array.isArray(source.links)
      ? source.links
          .map(sanitizeRoute)
          .filter((route): route is BatteryDeviceRoute => route !== null)
          .slice(0, 32)
      : [],
    identity: identity?.trim() || null,
  };
}

export function sanitizeStoredDevices(
  value: unknown,
): Record<string, BatteryDevice> {
  const source = objectOf(value);
  if (!source) return {};
  const devices: Record<string, BatteryDevice> = Object.create(null);
  for (const [key, raw] of Object.entries(source)) {
    const rawObject = objectOf(raw);
    const id =
      text(rawObject?.id, 256)?.trim() ||
      key.trim();
    const device = sanitizeDevice(id, raw, true);
    if (device) devices[id] = device;
  }
  return devices;
}

export function migrateDevices(source: unknown): Record<string, BatteryDevice> {
  const root = objectOf(source);
  if (!root) return {};
  const devices = objectOf(root.devices);
  if (!devices) return {};
  const migrated: Record<string, BatteryDevice> = Object.create(null);
  for (const [key, raw] of Object.entries(devices)) {
    const rawObject = objectOf(raw);
    const id = text(rawObject?.id, 256)?.trim() || key.trim();
    const device = sanitizeDevice(id, raw, false);
    if (device) migrated[id] = device;
  }
  return migrated;
}

export class BatteryStore {
  readonly filePath: string;
  private data: BatteryStoreData = EMPTY_DATA();
  private readonly writes: JsonWriteQueue;
  private mutations: Promise<void> = Promise.resolve();

  private constructor(
    rootDir: string,
    logger: Logger | null = null,
  ) {
    this.filePath = join(rootDir, "battery-hub.json");
    this.writes = new JsonWriteQueue(this.filePath, (error) => {
      logger?.error("电量数据保存失败", { error });
      console.error("电量数据保存失败", error);
    });
  }

  static async create(
    rootDir: string,
    logger: Logger | null = null,
  ): Promise<BatteryStore> {
    const store = new BatteryStore(rootDir, logger);
    const legacyToolboxPath = join(
      app.getPath("userData"),
      "battery-hub.json",
    );
    let existing = await readJsonRecovering<BatteryStoreData>(
      store.filePath,
      (backupPath, error) => {
        logger?.warn("电量配置损坏，已隔离", { backupPath, error });
      },
    );
    const migratedFromToolbox = !existing;
    if (!existing) {
      existing = await readJsonRecovering<BatteryStoreData>(
        legacyToolboxPath,
        (backupPath, error) => {
          logger?.warn("旧电量配置损坏，已隔离", { backupPath, error });
        },
      );
    }
    if (existing) {
      store.data = {
        version: 1,
        migratedFromBatteryHub: !!existing.migratedFromBatteryHub,
        devices: sanitizeStoredDevices(existing.devices),
        settings: sanitizeBatterySettings(existing.settings),
      };
      if (migratedFromToolbox) {
        await store.persist();
        await rm(legacyToolboxPath, { force: true });
      }
      return store;
    }

    const legacyPath = join(app.getPath("appData"), "battery-hub", "battery-hub.json");
    const legacy = (
      process.env.TOOLBOX_DISABLE_BATTERY_MIGRATION === "1" ||
      !!process.env.TOOLBOX_TEST_USER_DATA
    )
      ? null
      : await readJsonRecovering<unknown>(
          legacyPath,
          (backupPath, error) => {
            logger?.warn("Battery Hub 旧配置损坏，已隔离", {
              backupPath,
              error,
            });
          },
        ).catch(() => null);
    store.data = {
      ...EMPTY_DATA(),
      migratedFromBatteryHub: !!legacy,
      devices: migrateDevices(legacy),
    };
    await store.persist();
    return store;
  }

  getDevices(): Record<string, BatteryDevice> {
    return structuredClone(this.data.devices);
  }

  getDevice(id: string): BatteryDevice | null {
    const device = this.data.devices[id];
    return device ? structuredClone(device) : null;
  }

  upsertDevice(id: string, patch: Partial<BatteryDevice>): BatteryDevice {
    const device = {
      ...(this.data.devices[id] ?? {}),
      ...patch,
      id,
    } as BatteryDevice;
    this.data.devices[id] = device;
    this.queuePersist();
    return structuredClone(device);
  }

  removeDevice(id: string): void {
    delete this.data.devices[id];
    this.queuePersist();
  }

  mergeDevices(keepId: string, dropId: string): void {
    const keep = this.data.devices[keepId];
    const drop = this.data.devices[dropId];
    if (!keep || !drop) return;
    const newest = (drop.lastReadingAt ?? 0) > (keep.lastReadingAt ?? 0) ? drop : keep;
    const history = [...(keep.history ?? []), ...(drop.history ?? [])]
      .sort((a, b) => a.t - b.t);
    this.data.devices[keepId] = {
      ...keep,
      customName: keep.customName ?? drop.customName ?? null,
      customIcon: keep.customIcon ?? drop.customIcon ?? null,
      alertThreshold: keep.alertThreshold ?? drop.alertThreshold ?? null,
      product: /_/.test(keep.product) ? drop.product : keep.product,
      identity: keep.identity ?? drop.identity,
      order: Math.min(keep.order ?? 1e9, drop.order ?? 1e9),
      hidden: !!(keep.hidden && drop.hidden),
      lastReading: newest.lastReading,
      lastReadingAt: newest.lastReadingAt,
      history,
      links: [...(keep.links ?? []), {
        id: drop.id,
        driverId: drop.driverId,
        profile: drop.profile ?? null,
      }, ...(drop.links ?? [])],
    };
    delete this.data.devices[dropId];
    this.queuePersist();
  }

  async reorderDevices(ids: string[]): Promise<void> {
    await this.serializeMutation(async () => {
      const next = structuredClone(this.data);
      ids.forEach((id, index) => {
        if (next.devices[id]) next.devices[id].order = index;
      });
      await this.persist(next);
      ids.forEach((id, index) => {
        if (this.data.devices[id]) this.data.devices[id].order = index;
      });
    });
  }

  getSettings(): BatterySettings {
    return { ...this.data.settings };
  }

  async updateSettings(patch: Partial<BatterySettings>): Promise<BatterySettings> {
    return this.serializeMutation(async () => {
      const settings = sanitizeBatterySettings(
        { ...this.data.settings, ...patch },
        this.data.settings,
      );
      const next = {
        ...this.data,
        settings,
      };
      await this.persist(next);
      this.data.settings = settings;
      return this.getSettings();
    });
  }

  async flush(): Promise<void> {
    await this.mutations.catch(() => undefined);
    await this.persist();
    await this.writes.flush();
  }

  private async persist(value: BatteryStoreData = this.data): Promise<void> {
    await this.writes.enqueue(value);
  }

  private queuePersist(): void {
    void this.persist().catch(() => undefined);
  }

  private async serializeMutation<T>(task: () => Promise<T>): Promise<T> {
    let result!: T;
    const operation = this.mutations.then(async () => {
      result = await task();
    });
    this.mutations = operation.catch(() => undefined);
    await operation;
    return result;
  }
}
