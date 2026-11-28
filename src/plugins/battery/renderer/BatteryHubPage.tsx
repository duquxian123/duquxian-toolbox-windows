import {
  useEffect,
  useMemo,
  useState,
} from "react";
import type {
  BatteryDevice,
  BatteryLiveDevice,
  BatterySettings,
} from "../shared/types";
import { urgencyCompare } from "../shared/estimate";
import {
  DeviceEditor,
  DevicesView,
  type DeviceEditorState,
} from "./BatteryDeviceViews";
import { DiscoverView } from "./DiscoverView";
import { CalibrationView } from "./CalibrationView";
import { BatterySettingsView } from "./BatterySettingsView";
import {
  capacityTone,
  deviceIcon,
  displayName,
} from "./batteryDisplay";
import { Icon } from "./icons";
import type { Notify } from "../../../renderer/src/plugin/types";
import { notifyError } from "../../../renderer/src/utils";
import { batteryApi } from "./api";

type BatteryView = "devices" | "discover" | "settings" | "calibrate" | "detail";

export function BatteryHubPage({
  notify,
}: {
  notify: Notify;
}) {
  const [view, setView] = useState<BatteryView>("devices");
  const [devices, setDevices] = useState<Record<string, BatteryDevice>>({});
  const [settings, setSettings] = useState<BatterySettings | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [calibrationDevice, setCalibrationDevice] = useState<BatteryLiveDevice | null>(null);
  const [editor, setEditor] = useState<DeviceEditorState | null>(null);
  const [showHidden, setShowHidden] = useState(false);
  const [busy, setBusy] = useState(false);

  const loadDevices = async () => {
    try {
      setDevices(await batteryApi.listDevices());
    } catch (error) {
      notifyError(notify, error);
    }
  };

  const loadSettings = async () => {
    try {
      setSettings(await batteryApi.getSettings());
    } catch (error) {
      notifyError(notify, error);
    }
  };

  useEffect(() => {
    void loadDevices();
    void loadSettings();
    const offUpdate = batteryApi.onUpdate((device) => {
      setDevices((current) => ({ ...current, [device.id]: device }));
    });
    const offChanged = batteryApi.onDevicesChanged(() => {
      void loadDevices();
    });
    return () => {
      offUpdate();
      offChanged();
    };
  }, []);

  const selected = selectedId ? devices[selectedId] : null;
  const visibleDevices = useMemo(() => {
    const list = Object.values(devices).filter((device) => showHidden || !device.hidden);
    return list.sort((a, b) => {
      if (settings?.sortMode === "manual") return (a.order ?? 1e9) - (b.order ?? 1e9);
      return urgencyCompare(a, b);
    });
  }, [devices, settings?.sortMode, showHidden]);
  const hiddenCount = Object.values(devices).filter((device) => device.hidden).length;

  const openDevice = (id: string) => {
    setSelectedId(id);
    setView("detail");
  };

  const showDevices = (id?: string) => {
    setSelectedId(id ?? null);
    setView(id ? "detail" : "devices");
  };

  const update = async (id: string, patch: Partial<BatteryDevice>) => {
    let saved: BatteryDevice;
    if ("customName" in patch) {
      saved = await batteryApi.renameDevice(id, patch.customName ?? "");
    } else if ("customIcon" in patch) {
      saved = await batteryApi.setDeviceIcon(id, patch.customIcon ?? null);
    } else if ("hidden" in patch) {
      saved = await batteryApi.setDeviceHidden(id, !!patch.hidden);
    } else if ("alertThreshold" in patch) {
      saved = await batteryApi.setDeviceAlert(
        id,
        typeof patch.alertThreshold === "number" ? patch.alertThreshold : null,
      );
    } else {
      return;
    }
    setDevices((current) => ({ ...current, [id]: saved }));
  };

  const remove = async (device: BatteryDevice) => {
    const name = displayName(device);
    if (!window.confirm(`确定从 Battery Hub 移除“${name}”吗？`)) return;
    try {
      await batteryApi.removeDevice(device.id);
      setSelectedId(null);
      setView("devices");
      await loadDevices();
      notify("设备已移除");
    } catch (error) {
      notifyError(notify, error);
    }
  };

  const refresh = async () => {
    setBusy(true);
    try {
      await batteryApi.pollNow();
      await loadDevices();
      notify("外设电量已刷新");
    } catch (error) {
      notifyError(notify, error);
    } finally {
      setBusy(false);
    }
  };

  const moveDevice = async (id: string, direction: -1 | 1) => {
    const ids = visibleDevices.map((device) => device.id);
    const index = ids.indexOf(id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= ids.length) return;
    [ids[index], ids[target]] = [ids[target], ids[index]];
    try {
      await batteryApi.reorderDevices(ids);
      await loadDevices();
    } catch (error) {
      notifyError(notify, error);
    }
  };

  return (
    <div className="battery-hub">
      <aside className="battery-nav">
        <div className="battery-nav-main">
          <div className="battery-device-nav">
            <button
              className={`battery-device-link ${view === "devices" ? "selected" : ""}`}
              onClick={() => showDevices()}
            >
              全部设备 <small>{Object.keys(devices).length}</small>
            </button>
            {visibleDevices.map((device) => (
              <button
                key={device.id}
                className={`battery-device-link ${selectedId === device.id && view === "detail" ? "selected" : ""}`}
                onClick={() => openDevice(device.id)}
              >
                <span className="battery-device-link-name">
                  <span className="battery-device-mini-icon">
                    {device.customIcon || <Icon name={deviceIcon(device)} size={14} />}
                  </span>
                  <span>{displayName(device)}</span>
                </span>
                <small className={capacityTone(device)}>
                  {device.online === false
                    ? "离线"
                    : typeof device.lastReading?.capacity === "number"
                      ? `${device.lastReading.capacity}%`
                      : "…"}
                </small>
              </button>
            ))}
          </div>
        </div>
      </aside>

      <section className="battery-content">
        {(view === "devices" || view === "detail") && (
          <DevicesView
            devices={devices}
            visibleDevices={visibleDevices}
            selected={selected}
            settings={settings}
            hiddenCount={hiddenCount}
            showHidden={showHidden}
            busy={busy}
            onShowHidden={() => setShowHidden((value) => !value)}
            onOpen={openDevice}
            onBack={() => showDevices()}
            onRefresh={refresh}
            onUpdate={update}
            onRemove={remove}
            onMove={moveDevice}
            onAdd={() => setView("discover")}
            onSettings={() => setView("settings")}
            onEdit={(device, kind) => setEditor({
              id: device.id,
              kind,
              value: kind === "name" ? displayName(device) : device.customIcon ?? "",
            })}
            onRecalibrate={(device) => {
              setCalibrationDevice({
                id: device.id,
                product: device.product,
                manufacturer: device.manufacturer,
                channelCount: 0,
                suggestedDriver: device.driverId,
              });
              setView("calibrate");
            }}
            notify={notify}
          />
        )}
        {view === "discover" && (
          <DiscoverView
            notify={notify}
            onAdded={async () => {
              await loadDevices();
              setView("devices");
            }}
            onCalibrate={(device) => {
              setCalibrationDevice(device);
              setView("calibrate");
            }}
            onBack={() => setView("devices")}
          />
        )}
        {view === "calibrate" && calibrationDevice && (
          <CalibrationView
            device={calibrationDevice}
            notify={notify}
            onCancel={() => setView("discover")}
            onSaved={async () => {
              await loadDevices();
              setCalibrationDevice(null);
              setView("devices");
            }}
          />
        )}
        {view === "settings" && settings && (
          <BatterySettingsView
            settings={settings}
            notify={notify}
            onChange={setSettings}
            onBack={() => setView("devices")}
          />
        )}
      </section>
      {editor && devices[editor.id] && (
        <DeviceEditor
          editor={editor}
          device={devices[editor.id]}
          onClose={() => setEditor(null)}
          onSave={async (value) => {
            try {
              await update(
                editor.id,
                editor.kind === "name"
                  ? { customName: value.trim() || null }
                  : { customIcon: value.trim() || null },
              );
              setEditor(null);
              notify(editor.kind === "name" ? "设备名称已更新" : "设备图标已更新");
            } catch (error) {
              notifyError(notify, error);
            }
          }}
        />
      )}
    </div>
  );
}
