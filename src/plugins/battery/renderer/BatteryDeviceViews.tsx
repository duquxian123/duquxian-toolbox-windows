import { useMemo, useState } from "react";
import {
  Button,
  EmptyState,
  PageHeader,
} from "@renderer/ui";
import type { BatteryDevice, BatterySettings } from "../shared/types";
import { drainRatePerHour, estimateHoursLeft } from "../shared/estimate";
import { Icon } from "./icons";
import type { Notify } from "../../../renderer/src/plugin/types";
import { notifyError } from "../../../renderer/src/utils";
import {
  batteryStatus,
  capacityTone,
  deviceIcon,
  displayName,
  formatDuration,
  formatLastCharged,
  formatRate,
  timeAgo,
} from "./batteryDisplay";

export type DeviceEditorState = {
  id: string;
  kind: "name" | "icon";
  value: string;
};

const GAUGE_LENGTH = 2 * Math.PI * 48;

export function DevicesView({
  devices,
  visibleDevices,
  selected,
  settings,
  hiddenCount,
  showHidden,
  busy,
  onShowHidden,
  onOpen,
  onBack,
  onRefresh,
  onUpdate,
  onRemove,
  onMove,
  onAdd,
  onSettings,
  onEdit,
  onRecalibrate,
  notify,
}: {
  devices: Record<string, BatteryDevice>;
  visibleDevices: BatteryDevice[];
  selected: BatteryDevice | null;
  settings: BatterySettings | null;
  hiddenCount: number;
  showHidden: boolean;
  busy: boolean;
  onShowHidden: () => void;
  onOpen: (id: string) => void;
  onBack: () => void;
  onRefresh: () => Promise<void>;
  onUpdate: (id: string, patch: Partial<BatteryDevice>) => Promise<void>;
  onRemove: (device: BatteryDevice) => Promise<void>;
  onMove: (id: string, direction: -1 | 1) => Promise<void>;
  onAdd: () => void;
  onSettings: () => void;
  onEdit: (device: BatteryDevice, kind: "name" | "icon") => void;
  onRecalibrate: (device: BatteryDevice) => void;
  notify: Notify;
}) {
  if (selected) {
    return (
      <DeviceDetail
        device={selected}
        allDevices={devices}
        settings={settings}
        onBack={onBack}
        onUpdate={onUpdate}
        onRemove={onRemove}
        onRecalibrate={onRecalibrate}
        notify={notify}
      />
    );
  }

  return (
    <div className="battery-page-stack">
      <PageHeader
        title="设备"
        description="集中查看无线鼠标、键盘、耳机和游戏手柄的剩余电量。"
        actions={
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => void onRefresh()}
          >
            <Icon name="repeat" size={15} />
            {busy ? "刷新中…" : "刷新"}
          </Button>
        }
      />

      {visibleDevices.length > 0 ? (
        <div className={`battery-card-grid ${settings?.density === "compact" ? "compact" : ""}`}>
          {visibleDevices.map((device) => (
            <DeviceCard
              key={device.id}
              device={device}
              onOpen={() => onOpen(device.id)}
              onUpdate={onUpdate}
              onRemove={onRemove}
              onMove={onMove}
              onEdit={onEdit}
              manualOrder={settings?.sortMode === "manual"}
              notify={notify}
            />
          ))}
        </div>
      ) : (
        <EmptyState
          icon={<Icon name="battery" size={34} />}
          title="还没有添加外设"
          description="进入“添加设备”，连接无线外设后开始记录电量。"
        />
      )}

      {hiddenCount > 0 && (
        <button className="battery-hidden-link" onClick={onShowHidden}>
          {hiddenCount} 个已隐藏设备 · {showHidden ? "收起" : "显示"}
        </button>
      )}
      <div className="battery-main-actions">
        <Button variant="secondary" onClick={onAdd}>
          <Icon name="plus" size={16} />
          添加设备
        </Button>
        <Button variant="ghost" onClick={onSettings}>
          <Icon name="settings" size={15} />
          Battery Hub 设置
        </Button>
      </div>
    </div>
  );
}

function DeviceCard({
  device,
  onOpen,
  onUpdate,
  onRemove,
  onMove,
  onEdit,
  manualOrder,
  notify,
}: {
  device: BatteryDevice;
  onOpen: () => void;
  onUpdate: (id: string, patch: Partial<BatteryDevice>) => Promise<void>;
  onRemove: (device: BatteryDevice) => Promise<void>;
  onMove: (id: string, direction: -1 | 1) => Promise<void>;
  onEdit: (device: BatteryDevice, kind: "name" | "icon") => void;
  manualOrder: boolean;
  notify: Notify;
}) {
  const capacity = device.lastReading?.capacity;
  const charging = !!device.lastReading?.charging && device.online !== false;
  const offline = device.online === false;
  const tone = offline ? "off" : charging ? "charge" : capacityTone(device);
  const hours = estimateHoursLeft(device.history, device.lastReading?.capacity);

  const run = async (action: () => Promise<void>, message?: string) => {
    try {
      await action();
      if (message) notify(message);
    } catch (error) {
      notifyError(notify, error);
    }
  };

  return (
    <article className={`battery-device-card ${device.hidden ? "is-hidden" : ""}`}>
      <div className="battery-card-menu">
        <button
          title="重命名"
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              event.stopPropagation();
              onEdit(device, "name");
            }
          }}
          onClick={(event) => {
            event.stopPropagation();
            onEdit(device, "name");
          }}
        >
          改名
        </button>
        <button
          title="更换图标"
          onClick={(event) => {
            event.stopPropagation();
            onEdit(device, "icon");
          }}
        >
          图标
        </button>
        <button
          title={device.hidden ? "显示设备" : "隐藏设备"}
          onClick={(event) => {
            event.stopPropagation();
            void run(
              () => onUpdate(device.id, { hidden: !device.hidden }),
              device.hidden ? "设备已显示" : "设备已隐藏",
            );
          }}
        >
          {device.hidden ? "显示" : "隐藏"}
        </button>
        <button
          className="danger"
          title="移除设备"
          onClick={(event) => {
            event.stopPropagation();
            void onRemove(device);
          }}
        >
          移除
        </button>
        {manualOrder && (
          <>
            <button
              title="上移"
              onClick={(event) => {
                event.stopPropagation();
                void run(() => onMove(device.id, -1));
              }}
            >
              ↑
            </button>
            <button
              title="下移"
              onClick={(event) => {
                event.stopPropagation();
                void run(() => onMove(device.id, 1));
              }}
            >
              ↓
            </button>
          </>
        )}
      </div>

      <div
        className="battery-card-open"
        role="button"
        tabIndex={0}
        aria-label={`查看 ${displayName(device)}`}
        onClick={onOpen}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") onOpen();
        }}
      >
        <BatteryGauge capacity={offline ? null : capacity} tone={tone} charging={charging} />
        <div className="battery-card-title">
          <span className="battery-card-icon">
            {device.customIcon || <Icon name={deviceIcon(device)} size={17} />}
          </span>
          <div>
            <strong>{displayName(device)}</strong>
            <span>{device.manufacturer || "无线外设"}</span>
          </div>
        </div>
        <div className="battery-card-status">
          {offline
            ? device.lastError || "未连接"
            : charging
              ? "正在充电"
              : capacity == null
                ? "等待首次读数"
                : hours
                  ? `约 ${formatDuration(hours)} 后耗尽`
                  : `更新于 ${timeAgo(device.lastReadingAt)}`}
        </div>
        {typeof capacity === "number" && !offline && (
          <div className="battery-card-track">
            <span className={tone} style={{ width: `${capacity}%` }} />
          </div>
        )}
      </div>
    </article>
  );
}

function DeviceDetail({
  device,
  allDevices,
  settings,
  onBack,
  onUpdate,
  onRemove,
  onRecalibrate,
  notify,
}: {
  device: BatteryDevice;
  allDevices: Record<string, BatteryDevice>;
  settings: BatterySettings | null;
  onBack: () => void;
  onUpdate: (id: string, patch: Partial<BatteryDevice>) => Promise<void>;
  onRemove: (device: BatteryDevice) => Promise<void>;
  onRecalibrate: (device: BatteryDevice) => void;
  notify: Notify;
}) {
  const [range, setRange] = useState<"day" | "week">("day");
  const capacity = device.lastReading?.capacity;
  const offline = device.online === false;
  const charging = !!device.lastReading?.charging && !offline;
  const hours = estimateHoursLeft(device.history, device.lastReading?.capacity);
  const rate = drainRatePerHour(device.history);
  const customAlert = typeof device.alertThreshold === "number";
  const updateAlert = async (value: number | null) => {
    try {
      await onUpdate(device.id, { alertThreshold: value });
    } catch (error) {
      notifyError(notify, error);
    }
  };

  return (
    <div className="battery-page-stack">
      <header className="battery-heading battery-detail-heading">
        <div className="battery-detail-title">
          <button className="icon-action" title="返回全部设备" onClick={onBack}>
            <Icon name="chevron" size={15} style={{ transform: "rotate(180deg)" }} />
          </button>
          <span className="battery-detail-avatar">
            {device.customIcon || <Icon name={deviceIcon(device)} size={22} />}
          </span>
          <div>
            <h1>{displayName(device)}</h1>
            <p>{device.manufacturer || "无线外设"}</p>
          </div>
        </div>
        <div className="heading-actions">
          {device.driverId === "generic" && (
            <Button variant="secondary" onClick={() => onRecalibrate(device)}>
              重新校准
            </Button>
          )}
          <Button variant="danger" onClick={() => void onRemove(device)}>
            移除设备
          </Button>
        </div>
      </header>

      <section className="battery-detail-hero">
        <BatteryGauge
          capacity={offline ? null : capacity}
          tone={offline ? "off" : charging ? "charge" : capacityTone(device)}
          charging={charging}
          large
        />
        <div className="battery-detail-summary">
          <div className="battery-detail-status">
            <span className={offline ? "off" : charging ? "charge" : capacityTone(device)}>
              {offline ? "未连接" : charging ? "正在充电" : batteryStatus(device)}
            </span>
            {device.lastError && <small>{device.lastError}</small>}
          </div>
          <div className="battery-facts">
            <Fact label="预计可用" value={charging ? "充电中" : hours ? `约 ${formatDuration(hours)}` : "仍在学习"} />
            <Fact label="耗电速度" value={formatRate(rate)} />
            <Fact
              label="最后充电"
              value={formatLastCharged(device.history)}
            />
            <Fact label="最后更新" value={timeAgo(device.lastReadingAt)} />
            {typeof device.lastReading?.voltageMv === "number" && (
              <Fact label="电压" value={`${(device.lastReading.voltageMv / 1000).toFixed(2)} V`} />
            )}
          </div>
        </div>
      </section>

      <section className="battery-panel">
        <div className="battery-panel-head">
          <div>
            <strong>电量历史</strong>
            <p>记录变化和充电区间，最多保留 7 天。</p>
          </div>
          <div className="battery-range">
            <button className={range === "day" ? "active" : ""} onClick={() => setRange("day")}>24 小时</button>
            <button className={range === "week" ? "active" : ""} onClick={() => setRange("week")}>7 天</button>
          </div>
        </div>
        <BatteryChart history={device.history} range={range} />
      </section>

      <section className="battery-panel">
        <div className="battery-panel-head">
          <div>
            <strong>低电量提醒</strong>
            <p>
              {customAlert
                ? `此设备低于 ${device.alertThreshold}% 时提醒。`
                : `跟随 Battery Hub 设置，当前为 ${settings?.notifyThreshold ?? 20}%。`}
            </p>
          </div>
          <div className="battery-range">
            <button className={!customAlert ? "active" : ""} onClick={() => void updateAlert(null)}>默认</button>
            <button
              className={customAlert ? "active" : ""}
              onClick={() => void updateAlert(device.alertThreshold ?? settings?.notifyThreshold ?? 20)}
            >
              自定义
            </button>
          </div>
        </div>
        {customAlert && (
          <label className="battery-inline-field">
            <span>提醒阈值</span>
            <input
              type="number"
              min={5}
              max={95}
              step={5}
              value={device.alertThreshold ?? 20}
              onChange={(event) => void updateAlert(Number(event.target.value))}
            />
            <span>%</span>
          </label>
        )}
      </section>
      <p className="battery-data-note">
        当前共管理 {Object.keys(allDevices).length} 个设备；最后一次读取失败次数：
        {device.failedReads ?? 0}。
      </p>
    </div>
  );
}

function BatteryGauge({
  capacity,
  tone,
  charging,
  large = false,
}: {
  capacity: number | null | undefined;
  tone: string;
  charging: boolean;
  large?: boolean;
}) {
  const value = Math.max(0, Math.min(100, capacity ?? 0));
  const offset = GAUGE_LENGTH - (value / 100) * GAUGE_LENGTH;
  return (
    <div className={`battery-gauge ${large ? "large" : ""} ${tone}`}>
      <svg viewBox="0 0 120 120" aria-hidden="true">
        <circle className="track" cx="60" cy="60" r="48" />
        <circle
          className="fill"
          cx="60"
          cy="60"
          r="48"
          strokeDasharray={GAUGE_LENGTH}
          strokeDashoffset={capacity == null ? GAUGE_LENGTH : offset}
        />
      </svg>
      <div className="battery-gauge-label">
        {charging && <Icon name="spark" size={large ? 19 : 13} />}
        <strong>{capacity == null ? "—" : `${capacity}%`}</strong>
      </div>
    </div>
  );
}

export function DeviceEditor({
  editor,
  device,
  onClose,
  onSave,
}: {
  editor: DeviceEditorState;
  device: BatteryDevice;
  onClose: () => void;
  onSave: (value: string) => Promise<void>;
}) {
  const [value, setValue] = useState(editor.value);
  const [saving, setSaving] = useState(false);
  const isName = editor.kind === "name";

  return (
    <div
      className="battery-dialog-scrim"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <form
        className="battery-dialog"
        onSubmit={(event) => {
          event.preventDefault();
          if (saving) return;
          setSaving(true);
          void onSave(value).finally(() => setSaving(false));
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") onClose();
        }}
      >
        <h2>{isName ? "重命名设备" : "更换设备图标"}</h2>
        <p>
          {isName
            ? `为 ${device.product || "这个外设"} 设置一个容易识别的名称。`
            : "输入一个 emoji，例如 🖱️、⌨️、🎧 或 🎮。"}
        </p>
        <input
          autoFocus
          maxLength={isName ? 40 : 8}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          placeholder={isName ? "设备名称" : "输入 emoji"}
        />
        <div className="battery-dialog-actions">
          <Button type="button" variant="ghost" onClick={onClose}>取消</Button>
          <Button type="submit" variant="primary" disabled={saving}>
            {saving ? "保存中…" : "保存"}
          </Button>
        </div>
      </form>
    </div>
  );
}

function BatteryChart({
  history,
  range,
}: {
  history: BatteryDevice["history"];
  range: "day" | "week";
}) {
  const points = useMemo(() => {
    const span = range === "day" ? 24 * 3600_000 : 7 * 24 * 3600_000;
    const from = Date.now() - span;
    return (history ?? []).filter((point) => point.t >= from);
  }, [history, range]);

  if (points.length < 2) {
    return <div className="battery-chart-empty">这个时间段还没有足够的读数。</div>;
  }
  const width = 720;
  const height = 190;
  const padding = { left: 34, right: 14, top: 12, bottom: 24 };
  const minTime = points[0].t;
  const maxTime = points.at(-1)!.t;
  const timeSpan = Math.max(1, maxTime - minTime);
  const x = (time: number) =>
    padding.left + ((time - minTime) / timeSpan) * (width - padding.left - padding.right);
  const y = (capacity: number) =>
    padding.top + (1 - capacity / 100) * (height - padding.top - padding.bottom);
  const line = points.map((point, index) => `${index ? "L" : "M"}${x(point.t)} ${y(point.c)}`).join(" ");
  const area = `${line} L${x(maxTime)} ${y(0)} L${x(minTime)} ${y(0)} Z`;

  return (
    <svg className="battery-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="设备电量变化图">
      {[0, 50, 100].map((level) => (
        <g key={level}>
          <line x1={padding.left} x2={width - padding.right} y1={y(level)} y2={y(level)} />
          <text x={6} y={y(level) + 4}>{level}%</text>
        </g>
      ))}
      <path className="area" d={area} />
      <path className="line" d={line} />
      {points.at(-1) && <circle cx={x(points.at(-1)!.t)} cy={y(points.at(-1)!.c)} r={4} />}
    </svg>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return <div><span>{label}</span><strong>{value}</strong></div>;
}

