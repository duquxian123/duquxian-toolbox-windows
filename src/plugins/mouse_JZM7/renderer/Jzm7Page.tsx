import { useEffect, useMemo, useRef, useState } from "react";
import type { NoticeType } from "../../../renderer/src/plugin/types";
import { ACTION_BY_CODE, MOUSE_ACTIONS } from "../shared/actions";
import {
  bindingFromKeyboardEvent,
  keyFromKeyboardEvent,
} from "../shared/keyboard";
import {
  DEBOUNCE_VALUES,
  POLLING_RATES,
  createDefaultProfile,
} from "../shared/protocol";
import {
  MOUSE_BUTTON_IDS,
  type ButtonBinding,
  type MouseButtonId,
  type MouseDeviceStatus,
  type MouseMacro,
  type MouseProfile,
  type MouseState,
} from "../shared/types";
import { mouseApi } from "./api";
import { MouseIcon } from "./icons";

type Tab = "performance" | "buttons" | "macros";

const TABS: Array<{ id: Tab; label: string }> = [
  { id: "buttons", label: "侧键" },
  { id: "macros", label: "宏" },
  { id: "performance", label: "性能" },
];

const EMPTY_DEVICE: MouseDeviceStatus = {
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
  readAt: 0,
};

function bindingOption(binding: ButtonBinding): string {
  if (binding.code === "ffffff") return "default";
  if (binding.code.startsWith("10")) return `macro:${binding.macroId}`;
  const action = ACTION_BY_CODE.get(binding.code.toUpperCase());
  if (action) return action.id;
  return "custom";
}

function bindingAction(binding: ButtonBinding): string {
  return ACTION_BY_CODE.get(binding.code.toUpperCase())?.label ?? binding.title;
}

function newMacro(): MouseMacro {
  return {
    id: String(Date.now()),
    title: "新宏",
    steps: [],
    loopCount: 0,
  };
}

function timeLabel(value: number): string {
  if (!value) return "尚未读取";
  return new Intl.DateTimeFormat("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(new Date(value));
}

export function Jzm7Page({
  notify,
}: {
  notify(message: string, type?: NoticeType): void;
}) {
  const [state, setState] = useState<MouseState | null>(null);
  const [savedState, setSavedState] = useState<MouseState | null>(null);
  const [device, setDevice] = useState<MouseDeviceStatus>(EMPTY_DEVICE);
  const [tab, setTab] = useState<Tab>("performance");
  const [busy, setBusy] = useState(false);
  const [selectedMacroId, setSelectedMacroId] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [captureBinding, setCaptureBinding] = useState<MouseButtonId | null>(
    null,
  );
  const [diagnostic, setDiagnostic] = useState(false);
  const [diagnosticLog, setDiagnosticLog] = useState("");
  const recordingStart = useRef(0);
  const lastStepAt = useRef(0);

  const activeProfile = useMemo(
    () =>
      state?.profiles.find((profile) => profile.id === state.activeProfileId) ??
      state?.profiles[0] ??
      createDefaultProfile(1),
    [state],
  );
  const selectedMacro =
    activeProfile.macros.find((macro) => macro.id === selectedMacroId) ??
    activeProfile.macros[0] ??
    null;
  const dirty =
    state !== null &&
    savedState !== null &&
    JSON.stringify(state) !== JSON.stringify(savedState);

  useEffect(() => {
    let live = true;
    void mouseApi
      .getState()
      .then((next) => {
        if (live) {
          setState(next);
          setSavedState(next);
        }
      })
      .catch((error) => notify(errorMessage(error), "error"));
    void mouseApi
      .refreshDevice()
      .then((next) => {
        if (live) setDevice(next);
      })
      .catch(() => {
        if (live) setDevice({ ...EMPTY_DEVICE, readAt: Date.now() });
      });
    return () => {
      live = false;
    };
  }, [notify]);

  useEffect(() => {
    if (!recording || !selectedMacro) return;
    recordingStart.current = performance.now();
    lastStepAt.current = recordingStart.current;

    const capture = (event: KeyboardEvent, down: boolean) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.code === "Escape") {
        setRecording(false);
        return;
      }
      const now = performance.now();
      const key = keyFromKeyboardEvent(event);
      const step = {
        delayMs: Math.max(0, Math.round(now - lastStepAt.current)),
        down,
        label: key.label,
        windowsKeyCode: key.windowsKeyCode,
      };
      lastStepAt.current = now;
      updateMacro(selectedMacro.id, (macro) => ({
        ...macro,
        steps: [...macro.steps, step],
      }));
    };
    const down = (event: KeyboardEvent) => capture(event, true);
    const up = (event: KeyboardEvent) => capture(event, false);
    window.addEventListener("keydown", down, true);
    window.addEventListener("keyup", up, true);
    return () => {
      window.removeEventListener("keydown", down, true);
      window.removeEventListener("keyup", up, true);
    };
  }, [recording, selectedMacro?.id]);

  useEffect(() => {
    if (!captureBinding) return;
    const capture = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "Escape") {
        setCaptureBinding(null);
        return;
      }
      const binding = bindingFromKeyboardEvent(event);
      if (!binding) return;
      updateBinding(captureBinding, {
        ...binding,
        macroId: "",
      });
      setCaptureBinding(null);
    };
    window.addEventListener("keydown", capture, true);
    return () => window.removeEventListener("keydown", capture, true);
  }, [captureBinding]);

  useEffect(() => {
    if (!diagnostic) return;
    const log = (event: KeyboardEvent, action: string) => {
      if (!["F13", "F14"].includes(event.key)) return;
      setDiagnosticLog((current) =>
        `${current}${new Date().toLocaleTimeString("zh-CN")} ${action} ${event.key} (${event.code})\n`,
      );
    };
    const down = (event: KeyboardEvent) => log(event, "按下");
    const up = (event: KeyboardEvent) => log(event, "松开");
    window.addEventListener("keydown", down, true);
    window.addEventListener("keyup", up, true);
    const restore = () => {
      void mouseApi.applyProfile(activeProfile);
    };
    window.addEventListener("beforeunload", restore);
    return () => {
      window.removeEventListener("keydown", down, true);
      window.removeEventListener("keyup", up, true);
      window.removeEventListener("beforeunload", restore);
    };
  }, [diagnostic, activeProfile]);

  function replaceProfile(profile: MouseProfile) {
    setState((current) =>
      current
        ? {
            ...current,
            profiles: current.profiles.map((candidate) =>
              candidate.id === profile.id ? profile : candidate,
            ),
          }
        : current,
    );
  }

  function patchProfile(patch: Partial<MouseProfile>) {
    replaceProfile({ ...activeProfile, ...patch });
  }

  function updateBinding(id: MouseButtonId, patch: Partial<ButtonBinding>) {
    replaceProfile({
      ...activeProfile,
      bindings: {
        ...activeProfile.bindings,
        [id]: { ...activeProfile.bindings[id], ...patch, id },
      },
    });
  }

  function updateMacro(id: string, update: (macro: MouseMacro) => MouseMacro) {
    setState((current) => {
      if (!current) return current;
      return {
        ...current,
        profiles: current.profiles.map((profile) =>
          profile.id === current.activeProfileId
            ? {
                ...profile,
                macros: profile.macros.map((macro) =>
                  macro.id === id ? update(macro) : macro,
                ),
              }
            : profile,
        ),
      };
    });
  }

  async function addMacro() {
    const macro = newMacro();
    if (!savedState) return;
    const previousSavedState = savedState;
    const savedProfile = savedState.profiles.find(
      (profile) => profile.id === activeProfile.id,
    );
    if (!savedProfile) return;
    const savedProfileWithMacro = {
      ...savedProfile,
      macros: [...savedProfile.macros, macro],
    };
    setState((current) =>
      current
        ? {
            ...current,
            profiles: current.profiles.map((profile) =>
              profile.id === current.activeProfileId
                ? { ...profile, macros: [...profile.macros, macro] }
                : profile,
            ),
          }
        : current,
    );
    setSavedState({
      ...savedState,
      profiles: savedState.profiles.map((profile) =>
        profile.id === savedProfile.id ? savedProfileWithMacro : profile,
      ),
    });
    setSelectedMacroId(macro.id);
    setRecording(false);
    try {
      await mouseApi.saveProfile(savedProfileWithMacro);
    } catch (error) {
      setSavedState(previousSavedState);
      notify(errorMessage(error), "error");
    }
  }

  async function refreshDevice() {
    setBusy(true);
    try {
      setDevice(await mouseApi.refreshDevice());
    } catch (error) {
      setDevice({ ...EMPTY_DEVICE, readAt: Date.now() });
      notify(errorMessage(error), "error");
    } finally {
      setBusy(false);
    }
  }

  function selectProfile(profile: MouseProfile) {
    if (profile.id === activeProfile.id) return;
    setState((current) =>
      current ? { ...current, activeProfileId: profile.id } : current,
    );
    setSelectedMacroId(null);
    setRecording(false);
  }

  async function applyProfile() {
    setBusy(true);
    setRecording(false);
    try {
      const result = await mouseApi.applyProfile(activeProfile);
      if (state) setSavedState(structuredClone(state));
      notify(`${result.message}（${result.commandCount} 条命令）`);
      setDevice(await mouseApi.refreshDevice());
    } catch (error) {
      notify(errorMessage(error), "error");
    } finally {
      setBusy(false);
    }
  }

  function cancelChanges() {
    if (!savedState) return;
    setState(structuredClone(savedState));
    setCaptureBinding(null);
    setRecording(false);
    notify("已取消修改", "info");
  }

  async function startDiagnostic() {
    setBusy(true);
    try {
      const result = await mouseApi.startDiagnostic();
      setDiagnostic(true);
      setDiagnosticLog(
        `${new Date().toLocaleString("zh-CN")} 开始诊断：后侧=F13，靠近滚轮=F14\n`,
      );
      notify(`${result.message}，请保持本窗口在前台`);
    } catch (error) {
      notify(errorMessage(error), "error");
    } finally {
      setBusy(false);
    }
  }

  async function stopDiagnostic() {
    setBusy(true);
    try {
      await mouseApi.applyProfile(activeProfile);
      setDiagnostic(false);
      notify("已退出诊断并恢复当前配置");
    } catch (error) {
      notify(errorMessage(error), "error");
    } finally {
      setBusy(false);
    }
  }

  if (!state) {
    return (
      <div className="jzm7-page">
        <div className="jzm7-loading">
          <MouseIcon size={24} />
          <span>正在读取 JZM7 配置...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="jzm7-page">
      <header className="jzm7-hero">
        <div className="jzm7-hero-copy">
          <h1>JZM7 鼠标驱动</h1>
          <div className="jzm7-profile-switcher">
            {state.profiles.map((profile) => (
              <button
                key={profile.id}
                className={`jzm7-profile-chip ${
                  profile.id === activeProfile.id ? "active" : ""
                }`}
                onClick={() => selectProfile(profile)}
                disabled={busy}
              >
                <span>{profile.id.padStart(2, "0")}</span>
                <strong>{profile.name}</strong>
              </button>
            ))}
          </div>
        </div>
        <div className="jzm7-device-card">
          <div className={`jzm7-status-dot ${device.connected ? "online" : ""}`} />
          <div>
            <strong>{device.connected ? "设备已连接" : "设备未连接"}</strong>
            <span>{device.serialNumber || device.product}</span>
          </div>
          <div className="jzm7-device-stats">
            <span>
              <b>{device.battery ?? "--"}</b>
              电量 %
            </span>
            <span>
              <b>{device.firmware ?? "--"}</b>
              固件
            </span>
            <span>
              <b>{device.dpiIndex === null ? "--" : device.dpiIndex + 1}</b>
              当前 DPI 档
            </span>
          </div>
          <button
            className="jzm7-button subtle"
            onClick={() => void refreshDevice()}
            disabled={busy}
          >
            刷新状态
          </button>
        </div>
      </header>

      <div className="jzm7-commandbar">
        <div className="jzm7-tabs" role="tablist">
          {TABS.map((item) => (
            <button
              key={item.id}
              role="tab"
              aria-selected={tab === item.id}
              className={tab === item.id ? "active" : ""}
              onClick={() => setTab(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div className="jzm7-actions">
          {dirty && <span className="jzm7-dirty">未保存</span>}
          {dirty && (
            <button
              className="jzm7-button subtle"
              onClick={cancelChanges}
              disabled={busy}
            >
              取消修改
            </button>
          )}
          <button
            className="jzm7-button primary"
            onClick={() => void applyProfile()}
            disabled={busy}
          >
            {busy ? "正在与鼠标通信..." : "应用到鼠标"}
          </button>
        </div>
      </div>

      {tab === "performance" && (
        <PerformanceEditor
          profile={activeProfile}
          deviceDpiIndex={device.dpiIndex}
          updateProfile={patchProfile}
        />
      )}
      {tab === "buttons" && (
        <ButtonEditor
          profile={activeProfile}
          updateBinding={updateBinding}
          captureBinding={captureBinding}
          setCaptureBinding={setCaptureBinding}
          diagnostic={diagnostic}
          diagnosticLog={diagnosticLog}
          startDiagnostic={() => void startDiagnostic()}
          stopDiagnostic={() => void stopDiagnostic()}
          copyDiagnosticLog={() => {
            void navigator.clipboard.writeText(diagnosticLog);
            notify("诊断日志已复制");
          }}
        />
      )}
      {tab === "macros" && (
        <MacroEditor
          profile={activeProfile}
          selectedMacro={selectedMacro}
          recording={recording}
          selectMacro={setSelectedMacroId}
          setRecording={setRecording}
          replaceProfile={replaceProfile}
          updateMacro={updateMacro}
          addMacro={() => void addMacro()}
        />
      )}
    </div>
  );
}

function Overview({
  profile,
  device,
  legacyImported,
  updateProfile,
}: {
  profile: MouseProfile;
  device: MouseDeviceStatus;
  legacyImported: boolean;
  updateProfile(patch: Partial<MouseProfile>): void;
}) {
  return (
    <div className="jzm7-grid overview-grid">
      <section className="jzm7-card jzm7-profile-title-card">
        <label>
          预设名称
          <input
            value={profile.name}
            maxLength={30}
            onChange={(event) => updateProfile({ name: event.target.value })}
          />
        </label>
        <div className="jzm7-summary">
          <div>
            <span>轮询率</span>
            <strong>{POLLING_RATES[profile.rateIndex]} Hz</strong>
          </div>
          <div>
            <span>DPI 档数</span>
            <strong>{profile.levelIndex + 2}</strong>
          </div>
          <div>
            <span>当前档位</span>
            <strong>{profile.dpiIndex + 1}</strong>
          </div>
          <div>
            <span>侧键映射</span>
            <strong>
              {
                MOUSE_BUTTON_IDS.filter(
                  (id) =>
                    profile.bindings[id].code !==
                    createDefaultProfile(1).bindings[id].code,
                ).length
              }
              个自定义
            </strong>
          </div>
        </div>
      </section>
      <section className="jzm7-card">
        <div className="jzm7-section-heading">
          <div>
            <h2>设备状态</h2>
            <p>{timeLabel(device.readAt)} 读取</p>
          </div>
          <span className={`jzm7-badge ${device.connected ? "ok" : "muted"}`}>
            {device.connected ? "在线" : "离线"}
          </span>
        </div>
        <div className="jzm7-battery">
          <div
            className="jzm7-battery-fill"
            style={{ width: `${Math.max(0, device.battery ?? 0)}%` }}
          />
          <span>{device.battery === null ? "--" : `${device.battery}%`}</span>
        </div>
        <dl className="jzm7-details">
          <div>
            <dt>接收器</dt>
            <dd>{device.product}</dd>
          </div>
          <div>
            <dt>序列号</dt>
            <dd>{device.serialNumber || "--"}</dd>
          </div>
          <div>
            <dt>工作模式</dt>
            <dd>{device.workMode === 2 ? "有线" : "无线"}</dd>
          </div>
          <div>
            <dt>旧配置</dt>
            <dd>{legacyImported ? "已从驱动导入" : "未导入"}</dd>
          </div>
        </dl>
      </section>
      <section className="jzm7-card">
        <div className="jzm7-section-heading">
          <div>
            <h2>鼠标开关</h2>
            <p>旧版只保存这两个字段；新版保留兼容，不伪造硬件下发。</p>
          </div>
        </div>
        <label className="jzm7-toggle-row">
          <span>
            <strong>电量指示灯</strong>
            <small>保留旧版配置字段</small>
          </span>
          <input
            type="checkbox"
            checked={profile.batteryLed}
            onChange={(event) =>
              updateProfile({ batteryLed: event.target.checked })
            }
          />
        </label>
        <label className="jzm7-toggle-row">
          <span>
            <strong>移动唤醒</strong>
            <small>保留旧版配置字段</small>
          </span>
          <input
            type="checkbox"
            checked={profile.wakeUp}
            onChange={(event) =>
              updateProfile({ wakeUp: event.target.checked })
            }
          />
        </label>
      </section>
      <section className="jzm7-card jzm7-note-card">
        <h2>这次修复了什么</h2>
        <p>
          新版不再在切换预设时触发侧键以外的下发，也不会重复注册事件。应用时由单一队列逐条写入，
          只有收到对应 ACK 才会返回成功。
        </p>
      </section>
    </div>
  );
}

function PerformanceEditor({
  profile,
  deviceDpiIndex,
  updateProfile,
}: {
  profile: MouseProfile;
  deviceDpiIndex: number | null;
  updateProfile(patch: Partial<MouseProfile>): void;
}) {
  return (
    <div className="jzm7-grid">
      <section className="jzm7-card span-2">
        <div className="jzm7-section-heading">
          <div>
            <h2>DPI 档位</h2>
          </div>
          <div className="jzm7-level-controls">
            <label>
              档位数量
              <select
                value={profile.levelIndex}
                onChange={(event) => {
                  const levelIndex = Number(event.target.value);
                  updateProfile({
                    levelIndex,
                    dpiIndex: Math.min(profile.dpiIndex, levelIndex + 1),
                  });
                }}
              >
                {[2, 3, 4, 5, 6].map((count) => (
                  <option key={count} value={count - 2}>
                    {count}
                  </option>
                ))}
              </select>
            </label>
            {deviceDpiIndex !== null && (
              <span className="jzm7-badge ok">
                当前 {deviceDpiIndex + 1} 档
              </span>
            )}
          </div>
        </div>
        <div className="jzm7-levels">
          {profile.sensitivities
            .slice(0, profile.levelIndex + 2)
            .map((sensitivity, index) => (
              <button
                type="button"
                key={sensitivity.level}
                className={`jzm7-level ${
                  profile.dpiIndex === index ? "active" : ""
                }`}
                aria-label={`选择第 ${index + 1} 档，${sensitivity.value} DPI，颜色 ${sensitivity.color}`}
                aria-pressed={profile.dpiIndex === index}
                onClick={() => updateProfile({ dpiIndex: index })}
              >
                <span className="jzm7-level-number">
                  {sensitivity.level}
                </span>
                <span className="jzm7-level-value">
                  {sensitivity.value}
                </span>
                <span
                  className="jzm7-level-color"
                  style={{ backgroundColor: sensitivity.color }}
                  title={sensitivity.color}
                />
              </button>
            ))}
        </div>
      </section>
      <section className="jzm7-card">
        <div className="jzm7-section-heading">
          <div>
            <h2>响应设置</h2>
          </div>
        </div>
        <label className="jzm7-field">
          <span>轮询率</span>
          <select
            value={profile.rateIndex}
            onChange={(event) =>
              updateProfile({ rateIndex: Number(event.target.value) })
            }
          >
            {POLLING_RATES.map((rate, index) => (
              <option key={rate} value={index}>
                {rate} Hz
              </option>
            ))}
          </select>
        </label>
        <label className="jzm7-field">
          <span>抬起高度</span>
          <select
            value={profile.lodIndex}
            onChange={(event) =>
              updateProfile({ lodIndex: Number(event.target.value) })
            }
          >
            <option value={0}>1 mm</option>
            <option value={1}>2 mm</option>
          </select>
        </label>
        <label className="jzm7-field">
          <span>消抖时间</span>
          <select
            value={profile.debounceIndex}
            onChange={(event) =>
              updateProfile({
                debounceIndex: Number(event.target.value),
              })
            }
          >
            {DEBOUNCE_VALUES.map((value, index) => (
              <option key={value} value={index}>
                {value} ms
              </option>
            ))}
          </select>
        </label>
      </section>
    </div>
  );
}

function SideKeyMouseGraphic() {
  return (
    <div className="jzm7-side-mouse-graphic" aria-hidden="true">
      <svg viewBox="0 0 220 260">
        <path
          className="jzm7-side-mouse"
          d="M78 25c36 0 66 27 72 64l14 100c4 28-18 51-50 51H58c-32 0-54-23-49-51l14-100c7-37 30-64 55-64Z"
        />
        <rect
          className="jzm7-side-button"
          x="10"
          y="82"
          width="22"
          height="44"
          rx="5"
        />
        <rect
          className="jzm7-side-button"
          x="10"
          y="145"
          width="22"
          height="44"
          rx="5"
        />
      </svg>
    </div>
  );
}

function ButtonEditor({
  profile,
  updateBinding,
  captureBinding,
  setCaptureBinding,
  diagnostic,
  diagnosticLog,
  startDiagnostic,
  stopDiagnostic,
  copyDiagnosticLog,
}: {
  profile: MouseProfile;
  updateBinding(id: MouseButtonId, patch: Partial<ButtonBinding>): void;
  captureBinding: MouseButtonId | null;
  setCaptureBinding(id: MouseButtonId | null): void;
  diagnostic: boolean;
  diagnosticLog: string;
  startDiagnostic(): void;
  stopDiagnostic(): void;
  copyDiagnosticLog(): void;
}) {
  const sideButtons: Array<{
    id: MouseButtonId;
    label: string;
  }> = [
    { id: "key_5", label: "靠近滚轮" },
    { id: "key_4", label: "后侧" },
  ];
  return (
    <div className="jzm7-grid">
      <section className="jzm7-card span-2">
        <div className="jzm7-section-heading">
          <div>
            <h2>侧键映射</h2>
          </div>
        </div>
        <div className="jzm7-side-workspace">
          <div className="jzm7-side-config-stack">
          {sideButtons.map(({ id, label }) => {
            const binding = profile.bindings[id];
            const selected = bindingOption(binding);
            return (
              <div
                className={`jzm7-side-config-box ${
                  id === "key_5" ? "front" : "rear"
                }`}
                key={id}
              >
                <div className="jzm7-binding-name">
                  <span>{label}</span>
                  <small>{bindingAction(binding)}</small>
                </div>
                <select
                  value={
                    selected.startsWith("macro:") &&
                    !profile.macros.some(
                      (macro) => macro.id === binding.macroId,
                    )
                      ? "default"
                      : selected
                  }
                  onChange={(event) => {
                    const value = event.target.value;
                    if (value === "default") {
                      updateBinding(id, {
                        code: "ffffff",
                        title: "设备默认",
                        macroId: "",
                      });
                      return;
                    }
                    if (value === "custom") {
                      updateBinding(id, {
                        code: "050000",
                        title: "组合键",
                        macroId: "",
                      });
                      return;
                    }
                    if (value.startsWith("macro:")) {
                      const macroId = value.slice(6);
                      const macro = profile.macros.find(
                        (candidate) => candidate.id === macroId,
                      );
                      if (!macro) return;
                      updateBinding(id, {
                        code: "100077",
                        title: macro.title,
                        macroId,
                        macroLoopCount: String(macro.loopCount),
                      });
                      return;
                    }
                    const action = MOUSE_ACTIONS.find(
                      (candidate) => candidate.id === value,
                    );
                    if (action) {
                      updateBinding(id, {
                        code: action.code,
                        title: action.label,
                        macroId: "",
                      });
                    }
                  }}
                >
                  <option value="default">设备默认</option>
                  <optgroup label="鼠标与系统">
                    {MOUSE_ACTIONS.map((action) => (
                      <option key={action.id} value={action.id}>
                        {action.label}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="宏">
                    {profile.macros.map((macro) => (
                      <option key={macro.id} value={`macro:${macro.id}`}>
                        {macro.title}
                      </option>
                    ))}
                  </optgroup>
                  <option value="custom">自定义组合键</option>
                </select>
                {selected === "custom" && (
                  <button
                    className={`jzm7-button ${
                      captureBinding === id ? "primary" : "subtle"
                    }`}
                    onClick={() => setCaptureBinding(id)}
                  >
                    {captureBinding === id
                      ? "请按组合键"
                      : binding.title || "录入按键"}
                  </button>
                )}
                {selected.startsWith("macro:") && (
                  <label className="jzm7-loop">
                    循环
                    <input
                      type="number"
                      min={0}
                      max={65535}
                      value={Number(binding.macroLoopCount) || 0}
                      onChange={(event) =>
                        updateBinding(id, {
                          macroLoopCount: event.target.value,
                        })
                      }
                    />
                  </label>
                )}
              </div>
            );
          })}
          </div>
          <SideKeyMouseGraphic />
        </div>
        <div className="jzm7-diagnostic">
          {!diagnostic ? (
            <button className="jzm7-button subtle" onClick={startDiagnostic}>
              按键诊断
            </button>
          ) : (
            <>
              <div className="jzm7-diagnostic-copy">
                保持窗口在前台，分别按靠近滚轮的键和后侧的键各一次。
              </div>
              <textarea
                aria-label="按键诊断日志"
                readOnly
                value={diagnosticLog}
              />
              <div className="jzm7-diagnostic-actions">
                <button
                  className="jzm7-button subtle"
                  onClick={copyDiagnosticLog}
                >
                  复制日志
                </button>
                <button
                  className="jzm7-button primary"
                  onClick={stopDiagnostic}
                >
                  停止并恢复
                </button>
              </div>
            </>
          )}
        </div>
      </section>
    </div>
  );
}

function MacroEditor({
  profile,
  selectedMacro,
  recording,
  selectMacro,
  setRecording,
  replaceProfile,
  updateMacro,
  addMacro,
}: {
  profile: MouseProfile;
  selectedMacro: MouseMacro | null;
  recording: boolean;
  selectMacro(id: string | null): void;
  setRecording(value: boolean): void;
  replaceProfile(profile: MouseProfile): void;
  updateMacro(id: string, update: (macro: MouseMacro) => MouseMacro): void;
  addMacro(): void;
}) {
  return (
    <div className="jzm7-grid macro-grid">
      <section className="jzm7-card">
        <div className="jzm7-section-heading">
          <div>
            <h2>宏列表</h2>
            <p>{profile.macros.length} 个宏</p>
          </div>
          <button
            className="jzm7-icon-button"
            aria-label="新建宏"
            onClick={addMacro}
          >
            +
          </button>
        </div>
        <div className="jzm7-macro-list">
          {profile.macros.map((macro) => (
            <button
              key={macro.id}
              className={macro.id === selectedMacro?.id ? "active" : ""}
              onClick={() => selectMacro(macro.id)}
            >
              <span>{macro.title}</span>
              <small>{macro.steps.length} 步</small>
            </button>
          ))}
          {profile.macros.length === 0 && (
            <p className="jzm7-empty">还没有宏。新建后可按“录制”。</p>
          )}
        </div>
      </section>
      <section className="jzm7-card span-2">
        {selectedMacro ? (
          <>
            <div className="jzm7-section-heading">
              <div>
                <input
                  className="jzm7-macro-name"
                  value={selectedMacro.title}
                  onChange={(event) =>
                    updateMacro(selectedMacro.id, (macro) => ({
                      ...macro,
                      title: event.target.value,
                    }))
                  }
                />
                <p>录制时按键会写入本宏，不触发页面快捷键。</p>
              </div>
              <div className="jzm7-macro-actions">
                <button
                  className={`jzm7-button ${recording ? "danger" : "primary"}`}
                  onClick={() => setRecording(!recording)}
                >
                  {recording ? "停止录制" : "录制"}
                </button>
                <button
                  className="jzm7-button subtle"
                  onClick={() =>
                    updateMacro(selectedMacro.id, (macro) => ({
                      ...macro,
                      steps: [],
                    }))
                  }
                  disabled={recording}
                >
                  清空
                </button>
                <button
                  className="jzm7-button subtle"
                  onClick={() => {
                    replaceProfile({
                      ...profile,
                      macros: profile.macros.filter(
                        (macro) => macro.id !== selectedMacro.id,
                      ),
                    });
                    selectMacro(null);
                  }}
                  disabled={recording}
                >
                  删除
                </button>
              </div>
            </div>
            <div className="jzm7-macro-steps">
              {selectedMacro.steps.map((step, index) => (
                <div className="jzm7-macro-step" key={`${index}-${step.delayMs}`}>
                  <span className="jzm7-step-index">
                    {(index + 1).toString().padStart(2, "0")}
                  </span>
                  <span className={`jzm7-step-arrow ${step.down ? "down" : ""}`}>
                    {step.down ? "↓" : "↑"}
                  </span>
                  <strong>{step.label}</strong>
                  <small>{step.delayMs} ms</small>
                </div>
              ))}
              {selectedMacro.steps.length === 0 && (
                <p className="jzm7-empty">
                  {recording ? "正在等待按键..." : "点击录制后开始记录按键。"}
                </p>
              )}
            </div>
          </>
        ) : (
          <div className="jzm7-empty-large">
            <MouseIcon size={32} />
            <strong>选择一个宏</strong>
            <span>或点左侧加号新建。</span>
          </div>
        )}
      </section>
    </div>
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
