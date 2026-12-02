import { useEffect, useState } from "react";
import {
  Button,
  EmptyState,
  PageHeader,
} from "@renderer/ui";
import type { BatteryLiveDevice } from "../shared/types";
import { Icon } from "./icons";
import type { Notify } from "../../../renderer/src/plugin/types";
import { notifyError } from "../../../renderer/src/utils";
import { batteryApi } from "./api";
import { deviceIconFromName } from "./batteryDisplay";

export function DiscoverView({
  notify,
  onAdded,
  onCalibrate,
  onBack,
}: {
  notify: Notify;
  onAdded: () => Promise<void>;
  onCalibrate: (device: BatteryLiveDevice) => void;
  onBack: () => void;
}) {
  const [candidates, setCandidates] = useState<BatteryLiveDevice[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const scan = async () => {
    setLoading(true);
    try {
      setCandidates(await batteryApi.listCandidates());
    } catch (error) {
      notifyError(notify, error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void scan();
  }, []);

  const add = async (device: BatteryLiveDevice) => {
    if (!device.suggestedDriver) {
      onCalibrate(device);
      return;
    }
    setBusyId(device.id);
    try {
      await batteryApi.addDevice({
        id: device.id,
        driverId: device.suggestedDriver,
        profile: null,
        product: device.product,
        manufacturer: device.manufacturer,
      });
      notify(`${device.product} 已添加`);
      await onAdded();
    } catch (error) {
      notifyError(notify, error);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="battery-page-stack">
      <PageHeader
        title="添加设备"
        description="选择已识别设备直接添加；其他设备可以通过校准读取电量。"
        actions={
          <>
          <Button variant="ghost" onClick={onBack}>返回设备</Button>
          <Button variant="secondary" disabled={loading} onClick={() => void scan()}>
            <Icon name="repeat" size={15} /> {loading ? "扫描中…" : "重新扫描"}
          </Button>
          </>
        }
      />
      {loading ? (
        <div className="battery-empty"><span className="battery-spinner" /><strong>正在扫描外设</strong></div>
      ) : candidates.length ? (
        <div className="battery-candidate-list">
          {candidates.map((device) => (
            <div className="battery-candidate" key={device.id}>
              <span className="battery-candidate-icon"><Icon name={deviceIconFromName(device.product)} size={20} /></span>
              <div>
                <strong>{device.product}</strong>
                <p>{device.manufacturer || "未知厂商"} · {device.channelCount} 个 HID 通道</p>
              </div>
              {device.suggestedDriver ? <span className="battery-supported">已支持</span> : <span className="battery-generic">可校准</span>}
              <Button
                variant="primary"
                disabled={busyId === device.id}
                onClick={() => void add(device)}
              >
                {device.suggestedDriver ? "添加" : "开始设置"}
              </Button>
            </div>
          ))}
        </div>
      ) : (
        <EmptyState
          icon={<Icon name="search" size={30} />}
          title="没有发现新设备"
          description="确认接收器已连接，并打开无线设备的电源。"
        />
      )}
    </div>
  );
}

