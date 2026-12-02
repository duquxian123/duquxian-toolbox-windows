import { useState } from "react";
import { Button, PageHeader } from "@renderer/ui";
import type { BatteryCalibrationFrame, BatteryLiveDevice } from "../shared/types";
import type { Notify } from "../../../renderer/src/plugin/types";
import { notifyError } from "../../../renderer/src/utils";
import { batteryApi } from "./api";

export function CalibrationView({
  device,
  notify,
  onCancel,
  onSaved,
}: {
  device: BatteryLiveDevice;
  notify: Notify;
  onCancel: () => void;
  onSaved: () => Promise<void>;
}) {
  const [frames, setFrames] = useState<BatteryCalibrationFrame[]>([]);
  const [scanning, setScanning] = useState(false);
  const [remaining, setRemaining] = useState(30);
  const [selectedFrame, setSelectedFrame] = useState<number | null>(null);
  const [selectedByte, setSelectedByte] = useState<number | null>(null);
  const [passthrough, setPassthrough] = useState(true);
  const [knownPercent, setKnownPercent] = useState(100);
  const [saving, setSaving] = useState(false);

  const scan = async () => {
    setScanning(true);
    setRemaining(30);
    setFrames([]);
    const startedAt = Date.now();
    const timer = setInterval(() => {
      setRemaining(Math.max(0, 30 - Math.floor((Date.now() - startedAt) / 1000)));
    }, 250);
    try {
      setFrames(await batteryApi.captureCalibration(device.id));
    } catch (error) {
      notifyError(notify, error);
    } finally {
      clearInterval(timer);
      setScanning(false);
    }
  };

  const save = async () => {
    if (selectedFrame == null || selectedByte == null) return;
    const frame = frames[selectedFrame];
    const raw = frame.bytes[selectedByte];
    const scaleMax = passthrough || knownPercent <= 0
      ? 100
      : Math.round((raw * 100) / knownPercent);
    setSaving(true);
    try {
      await batteryApi.addDevice({
        id: device.id,
        driverId: "generic",
        profile: {
          usagePage: frame.usagePage,
          usage: frame.usage,
          reportKind: frame.reportKind,
          reportId: frame.reportId,
          readLength: frame.bytes.length,
          trigger: frame.reportKind === "input" ? Array(frame.bytes.length).fill(0) : null,
          byteOffset: selectedByte,
          scaleMin: 0,
          scaleMax,
        },
        product: device.product,
        manufacturer: device.manufacturer,
      });
      notify(`${device.product} 已添加`);
      await onSaved();
    } catch (error) {
      notifyError(notify, error);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="battery-page-stack">
      <PageHeader
        title={`设置 ${device.product}`}
        description="扫描期间关闭再打开设备，通常能捕获只在开机时发送的电量报文。"
        actions={
          <Button variant="ghost" onClick={onCancel}>
            返回
          </Button>
        }
      />

      <section className="battery-panel battery-calibration-step">
        <strong>1. 扫描设备</strong>
        <p>扫描持续 30 秒。请在期间关闭并重新打开外设一到两次。</p>
        {scanning ? (
          <div className="battery-scan-progress">
            <span><span className="battery-spinner" /> 正在监听设备报文</span>
            <strong>{remaining} 秒</strong>
            <div><i style={{ width: `${((30 - remaining) / 30) * 100}%` }} /></div>
          </div>
        ) : (
          <Button variant="primary" onClick={() => void scan()}>
            {frames.length ? "重新扫描" : "开始扫描"}
          </Button>
        )}
      </section>

      {frames.length > 0 && (
        <section className="battery-panel battery-calibration-step">
          <strong>2. 选择电量值</strong>
          <p>每行是一条设备报文。点击最像当前电量、通常为 0 到 100 的数字。</p>
          <div className="battery-frames">
            {frames.map((frame, frameIndex) => (
              <div
                className="battery-frame"
                key={`${frame.usagePage}-${frame.usage}-${frame.reportKind}-${frame.reportId}-${frame.hex}`}
              >
                <div>通道 0x{frame.usagePage.toString(16)} · {frame.reportKind} report {frame.reportId} · 出现 {frame.count} 次</div>
                <div className="battery-bytes">
                  {frame.bytes.map((byte, byteIndex) => (
                    <button
                      key={byteIndex}
                      className={selectedFrame === frameIndex && selectedByte === byteIndex ? "selected" : ""}
                      onClick={() => {
                        setSelectedFrame(frameIndex);
                        setSelectedByte(byteIndex);
                      }}
                    >
                      {byte}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {selectedFrame != null && selectedByte != null && (
        <section className="battery-panel battery-calibration-step">
          <strong>3. 确认</strong>
          <p>已选原始值：<b>{frames[selectedFrame].bytes[selectedByte]}</b></p>
          <label className="battery-check-row">
            <input type="checkbox" checked={passthrough} onChange={(event) => setPassthrough(event.target.checked)} />
            这个数字就是电量百分比
          </label>
          {!passthrough && (
            <label className="battery-inline-field">
              <span>设备实际电量</span>
              <input type="number" min={1} max={100} value={knownPercent} onChange={(event) => setKnownPercent(Number(event.target.value))} />
              <span>%</span>
            </label>
          )}
          <Button variant="primary" disabled={saving} onClick={() => void save()}>
            {saving ? "保存中…" : "保存并添加"}
          </Button>
        </section>
      )}
    </div>
  );
}

