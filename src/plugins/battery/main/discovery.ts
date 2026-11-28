import type { Logger } from "../../../main/logger";
import type { BatteryLiveDevice } from "../shared/types";
import type { BatteryStore } from "./store";
import type { BatteryHidClient } from "./hid/client";
import { detectDriver } from "./hid/drivers";
import { routesOf } from "./identity";
import { scanSystemBatteries } from "./system-batteries";

export async function listBatteryCandidates(
  hid: BatteryHidClient,
  store: BatteryStore,
  logger: Logger,
): Promise<BatteryLiveDevice[]> {
  let hidDevices;
  let systemDevices;
  try {
    [hidDevices, systemDevices] = await Promise.all([
      hid.enumerate(),
      scanSystemBatteries(),
    ]);
  } catch (error) {
    logger.error("电量设备扫描失败", { error });
    throw error;
  }
  logger.info("电量设备扫描完成", {
    hidCount: hidDevices.length,
    windowsCount: systemDevices.length,
  });
  const claimed = new Set(
    Object.values(store.getDevices()).flatMap(
      (device) => routesOf(device).map((route) => route.id),
    ),
  );
  const hidCandidates = hidDevices.map((device) => {
    const suggestedDriver = detectDriver(device)?.id ?? null;
    return {
      id: device.id,
      product:
        suggestedDriver === "gamesir-connect"
          ? "GameSir Nova 2 Lite（启明星2）"
          : device.product,
      manufacturer:
        suggestedDriver === "gamesir-connect"
          ? "GameSir"
          : device.manufacturer,
      serialNumber: device.serialNumber,
      vendorId: device.vendorId,
      productId: device.productId,
      channelCount: device.channels.length,
      suggestedDriver,
    };
  });
  const windowsCandidates = systemDevices.map((device) => ({
    id: device.id,
    product: device.name,
    manufacturer:
      device.kind === "xinput" ? "Xbox 无线控制器" : "Bluetooth",
    channelCount: 0,
    suggestedDriver: "system",
  }));
  return [...windowsCandidates, ...hidCandidates]
    .filter((device) => !claimed.has(device.id))
    .sort(
      (a, b) =>
        Number(!!b.suggestedDriver) - Number(!!a.suggestedDriver),
    );
}
