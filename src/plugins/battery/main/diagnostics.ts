import type { Logger } from "../../../main/logger";
import type {
  BatteryDiagnosticCheck,
  BatteryDiagnosticResult,
} from "../shared/types";
import type { BatteryStore } from "./store";
import type { BatteryHidClient } from "./hid/client";
import {
  hasSystemBatteryScan,
} from "./system-batteries";

export async function runBatteryDiagnostics(
  hid: BatteryHidClient,
  store: BatteryStore,
  logger: Logger,
): Promise<BatteryDiagnosticResult> {
  const checks: BatteryDiagnosticCheck[] = [];
  let devices = [];
  try {
    devices = await hid.enumerate();
    checks.push({
      id: "hid",
      title: "HID 电量读取",
      status: "ok",
      detail: "node-hid 工作进程能够枚举外设。",
    });
  } catch (error) {
    logger.warn("HID 电量读取检查失败", { error });
    checks.push({
      id: "hid",
      title: "HID 电量读取",
      status: "fail",
      detail: error instanceof Error ? error.message : String(error),
      fix: "重新启动工具箱；如果仍然失败，请重新安装包含 node-hid 的版本。",
    });
  }

  const deviceCount = Object.keys(store.getDevices()).length;
  checks.push({
    id: "devices",
    title: "已添加设备",
    status: deviceCount ? "ok" : "warn",
    detail: deviceCount
      ? `已配置 ${deviceCount} 个设备。`
      : "尚未添加无线外设。",
  });
  checks.push({
    id: "windows-battery",
    title: "Windows 电量回退",
    status: hasSystemBatteryScan() ? "ok" : "warn",
    detail: hasSystemBatteryScan()
      ? "Windows 蓝牙与 Xbox 电量读取可用。"
      : "尚未取得 Windows 电量快照。",
  });

  const failed = checks.filter((check) => check.status === "fail").length;
  const warned = checks.some((check) => check.status === "warn");
  return {
    verdict: failed
      ? {
          tone: "bad",
          title: "电量模块存在问题",
          detail: "请根据下方检查结果处理后再试。",
        }
      : warned
        ? {
            tone: "warn",
            title: "基本正常",
            detail: "当前没有失败项，但还有信息未准备完成。",
          }
        : {
            tone: "good",
            title: "电量模块工作正常",
            detail: `已发现 ${devices.length} 个 HID 通道组。`,
          },
    checks,
  };
}
