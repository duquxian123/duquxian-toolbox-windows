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

function newMacro(): MouseMacro {
  return {
    id: String(Date.now()),
    title: "新宏",
    steps: [],
    loopCount: 0,
  };
}

export function Jzm7Page({
  notify,
}: {
  notify(message: string, type?: NoticeType): void;
}) {
  const [state, setState] = useState<MouseState | null>(null);
  const [savedState, setSavedState] = useState<MouseState | null>(null);
  const [device, setDevice] = useState<MouseDeviceStatus>(EMPTY_DEVICE);
  const [tab, setTab] = useState<Tab>(TABS[0].id);
  const [busy, setBusy] = useState(false);
  const [selectedMacroId, setSelectedMacroId] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [captureBinding, setCaptureBinding] = useState<MouseButtonId | null>(
    null,
  );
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
      <header className="jzm7-page-header">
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
        <div className="jzm7-battery-pill" aria-label="鼠标电量">
          <BatteryIcon />
          <strong>
            {device.battery === null ? "--" : `${device.battery}%`}
          </strong>
          <span>电量</span>
        </div>
      </header>

      <div className="jzm7-layout">
        <aside className="jzm7-config-rail">
          <div className="jzm7-config-rail-heading">
            <strong>配置</strong>
          </div>
          <div
            className="jzm7-profile-switcher"
            role="tablist"
            aria-label="配置"
            aria-orientation="vertical"
          >
            {state.profiles.map((profile) => (
              <button
                key={profile.id}
                className={`jzm7-profile-chip ${
                  profile.id === activeProfile.id ? "active" : ""
                }`}
                role="tab"
                aria-selected={profile.id === activeProfile.id}
                onClick={() => selectProfile(profile)}
                disabled={busy}
              >
                <ProfileTabIcon />
                <span className="jzm7-profile-tab-copy">
                  <strong>{profile.name}</strong>
                  <small>独立侧键 · 宏 · 性能</small>
                </span>
                {profile.id === activeProfile.id && <em>当前</em>}
              </button>
            ))}
          </div>
        </aside>

        <main className="jzm7-workspace">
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
          </div>

          <div className="jzm7-editor">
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
        </main>
      </div>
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
      <svg viewBox="0 0 360 600">
        <path
          className="jzm7-side-mouse"
          d="M180 18C246 18 312 55 328 137C342 214 337 330 331 446C327 523 301 560 267 578C224 596 136 596 93 578C59 560 33 523 29 446C23 330 18 214 32 137C48 55 114 18 180 18Z"
        />
        <path
          className="jzm7-side-mouse-detail"
          d="M180 18V236M32 137C73 225 142 236 180 236C218 236 287 225 328 137"
        />
        <rect
          className="jzm7-side-wheel"
          x="157"
          y="72"
          width="46"
          height="90"
          rx="13"
        />
        <path
          className="jzm7-side-wheel-detail"
          d="M167 96H193M167 108H193M167 120H193M167 132H193M167 144H193"
        />
        <rect
          className="jzm7-side-wheel-button"
          x="153"
          y="169"
          width="54"
          height="49"
          rx="10"
        />
        <rect
          className="jzm7-side-button"
          x="18"
          y="214"
          width="24"
          height="67"
          rx="11"
        />
        <rect
          className="jzm7-side-button"
          x="18"
          y="278"
          width="24"
          height="67"
          rx="11"
        />
        <rect
          className="jzm7-side-led"
          x="176"
          y="196"
          width="8"
          height="8"
          rx="2"
        />
        <path
          className="jzm7-side-logo"
          d="M180 481L192 493L180 505L168 493L180 481ZM180 481V505M168 493H192"
        />
      </svg>
    </div>
  );
}

function ProfileTabIcon() {
  return (
    <svg
      className="jzm7-profile-tab-icon"
      viewBox="0 0 20 20"
      aria-hidden="true"
    >
      <path d="M2 5h16M2 10h16M2 15h16" />
      <circle cx="7" cy="5" r="2" />
      <circle cx="14" cy="10" r="2" />
      <circle cx="10" cy="15" r="2" />
    </svg>
  );
}

function BatteryIcon() {
  return (
    <svg className="jzm7-battery-icon" viewBox="0 0 28 16" aria-hidden="true">
      <rect x="1" y="1" width="23" height="14" rx="4" />
      <rect x="4" y="4" width="15" height="8" rx="2" />
      <path d="M26 5v6" />
    </svg>
  );
}

function ButtonEditor({
  profile,
  updateBinding,
  captureBinding,
  setCaptureBinding,
}: {
  profile: MouseProfile;
  updateBinding(id: MouseButtonId, patch: Partial<ButtonBinding>): void;
  captureBinding: MouseButtonId | null;
  setCaptureBinding(id: MouseButtonId | null): void;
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
      <section className="jzm7-card jzm7-side-card">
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
                <select
                  aria-label={`${label}按键映射`}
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
                <div className="jzm7-side-config-extra">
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
              </div>
            );
          })}
          </div>
          <SideKeyMouseGraphic />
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
