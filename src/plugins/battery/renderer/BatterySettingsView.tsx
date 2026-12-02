import { useEffect, useState } from "react";
import {
  Button,
  PageHeader,
  Section,
  SettingsRow,
  Toggle,
} from "@renderer/ui";
import type { BatteryDiagnosticResult, BatterySettings } from "../shared/types";
import type { Notify } from "../../../renderer/src/plugin/types";
import { notifyError } from "../../../renderer/src/utils";
import { batteryApi } from "./api";

export function BatterySettingsView({
  settings,
  notify,
  onChange,
  onBack,
}: {
  settings: BatterySettings;
  notify: Notify;
  onChange: (settings: BatterySettings) => void;
  onBack: () => void;
}) {
  const [diagnostics, setDiagnostics] = useState<BatteryDiagnosticResult | null>(null);
  const [checking, setChecking] = useState(false);

  const update = async (patch: Partial<BatterySettings>) => {
    try {
      onChange(await batteryApi.updateSettings(patch));
    } catch (error) {
      notifyError(notify, error);
    }
  };

  const check = async () => {
    setChecking(true);
    try {
      setDiagnostics(await batteryApi.runDiagnostics());
    } catch (error) {
      notifyError(notify, error);
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="battery-page-stack battery-settings-page">
      <PageHeader
        title="Battery Hub 设置"
        description="控制电量刷新、提示和托盘显示。"
        actions={
          <Button variant="ghost" onClick={onBack}>
            返回设备
          </Button>
        }
      />

      <Section title="显示与刷新">
        <SettingsRow title="卡片密度" description="详细卡片或更紧凑的网格。">
          <select className="ui-select" value={settings.density} onChange={(event) => void update({ density: event.target.value as BatterySettings["density"] })}>
            <option value="detailed">详细</option>
            <option value="compact">紧凑</option>
          </select>
        </SettingsRow>
        <SettingsRow title="排序方式" description="最紧急优先，或按照手动顺序。">
          <select className="ui-select" value={settings.sortMode} onChange={(event) => void update({ sortMode: event.target.value as BatterySettings["sortMode"] })}>
            <option value="urgent">最紧急优先</option>
            <option value="manual">我的顺序</option>
          </select>
        </SettingsRow>
        <SettingsRow title="刷新间隔" description="可轮询设备重新检查电量的频率。">
          <label className="battery-number-control">
            <NumberSetting
              value={settings.pollIntervalSec}
              min={10}
              max={3600}
              step={5}
              onCommit={(value) => void update({ pollIntervalSec: value })}
            />
            <span>秒</span>
          </label>
        </SettingsRow>
        <SettingsRow title="工具箱托盘显示电量" description="在现有工具箱托盘中汇总设备状态。">
          <Toggle label="工具箱托盘显示电量" checked={settings.trayEnabled} onChange={(checked) => void update({ trayEnabled: checked })} />
        </SettingsRow>
      </Section>

      <Section title="提醒">
        <SettingsRow title="低电量提醒" description="设备低于阈值时发送 Windows 通知。">
          <Toggle label="低电量提醒" checked={settings.notifyEnabled} onChange={(checked) => void update({ notifyEnabled: checked })} />
        </SettingsRow>
        <SettingsRow title="默认提醒阈值" description="没有单独设置阈值的设备使用此数值。">
          <label className="battery-number-control">
            <NumberSetting
              value={settings.notifyThreshold}
              min={5}
              max={95}
              step={5}
              onCommit={(value) => void update({ notifyThreshold: value })}
            />
            <span>%</span>
          </label>
        </SettingsRow>
        <SettingsRow title="开始充电提醒" description="设备开始充电时通知。">
          <Toggle label="开始充电提醒" checked={settings.notifyCharging} onChange={(checked) => void update({ notifyCharging: checked })} />
        </SettingsRow>
        <SettingsRow title="充电完成提醒" description="设备接近满电并停止充电时通知。">
          <Toggle label="充电完成提醒" checked={settings.notifyCharged} onChange={(checked) => void update({ notifyCharged: checked })} />
        </SettingsRow>
      </Section>

      <Section title="检查">
        <SettingsRow title="运行本地检查" description="检查 HID 工作进程、设备配置和 Windows 电量回退。">
          <Button variant="secondary" disabled={checking} onClick={() => void check()}>
            {checking ? "检查中…" : "开始检查"}
          </Button>
        </SettingsRow>
        {diagnostics && (
          <div className="battery-diagnostics">
            <strong className={diagnostics.verdict.tone}>{diagnostics.verdict.title}</strong>
            <p>{diagnostics.verdict.detail}</p>
            {diagnostics.checks.map((checkItem) => (
              <div className="battery-check" key={checkItem.id} data-status={checkItem.status}>
                <span>{checkItem.status === "ok" ? "✓" : checkItem.status === "warn" ? "!" : "×"}</span>
                <div>
                  <strong>{checkItem.title}</strong>
                  <p>{checkItem.detail}</p>
                  {checkItem.fix && <small>{checkItem.fix}</small>}
                </div>
              </div>
            ))}
          </div>
        )}
      </Section>
      <p className="battery-data-note">
        外设电量模块基于开源项目 Battery Hub，遵循 MIT 许可证。
      </p>
    </div>
  );
}

function NumberSetting({
  value,
  min,
  max,
  step,
  onCommit,
}: {
  value: number;
  min: number;
  max: number;
  step: number;
  onCommit: (value: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));

  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  const commit = () => {
    const next = Number(draft);
    if (!draft.trim() || !Number.isFinite(next)) {
      setDraft(String(value));
      return;
    }
    onCommit(next);
  };

  return (
    <input
      type="number"
      min={min}
      max={max}
      step={step}
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.currentTarget.blur();
        } else if (event.key === "Escape") {
          setDraft(String(value));
          event.currentTarget.blur();
        }
      }}
    />
  );
}

