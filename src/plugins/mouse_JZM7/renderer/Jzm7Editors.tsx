import { ACTION_BY_CODE, MOUSE_ACTIONS } from "../shared/actions";
import { Button, Card, Field } from "@renderer/ui";
import {
  DEBOUNCE_VALUES,
  POLLING_RATES,
} from "../shared/protocol";
import type {
  ButtonBinding,
  MouseButtonId,
  MouseMacro,
  MouseProfile,
} from "../shared/types";
import { MouseIcon } from "./icons";

function bindingOption(binding: ButtonBinding): string {
  if (binding.code === "ffffff") return "default";
  if (binding.code.startsWith("10")) return `macro:${binding.macroId}`;
  const action = ACTION_BY_CODE.get(binding.code.toUpperCase());
  if (action) return action.id;
  return "custom";
}

export function PerformanceEditor({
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
      <Card className="jzm7-card span-2">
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
      </Card>
      <Card className="jzm7-card">
        <div className="jzm7-section-heading">
          <div>
            <h2>响应设置</h2>
          </div>
        </div>
        <Field className="jzm7-field" label="轮询率">
          <select
            className="ui-select"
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
        </Field>
        <Field className="jzm7-field" label="抬起高度">
          <select
            className="ui-select"
            value={profile.lodIndex}
            onChange={(event) =>
              updateProfile({ lodIndex: Number(event.target.value) })
            }
          >
            <option value={0}>1 mm</option>
            <option value={1}>2 mm</option>
          </select>
        </Field>
        <Field className="jzm7-field" label="消抖时间">
          <select
            className="ui-select"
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
        </Field>
      </Card>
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

export function ButtonEditor({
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
      <Card className="jzm7-card jzm7-side-card">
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
                      <Button
                        variant={captureBinding === id ? "primary" : "secondary"}
                        onClick={() => setCaptureBinding(id)}
                      >
                        {captureBinding === id
                          ? "请按组合键"
                          : binding.title || "录入按键"}
                      </Button>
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
      </Card>
    </div>
  );
}

export function MacroEditor({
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
      <Card className="jzm7-card">
        <div className="jzm7-section-heading">
          <div>
            <h2>宏列表</h2>
            <p>{profile.macros.length} 个宏</p>
          </div>
          <Button
            variant="secondary"
            size="sm"
            className="jzm7-icon-button"
            aria-label="新建宏"
            onClick={addMacro}
          >
            +
          </Button>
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
      </Card>
      <Card className="jzm7-card span-2">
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
                <Button
                  variant={recording ? "danger" : "primary"}
                  onClick={() => setRecording(!recording)}
                >
                  {recording ? "停止录制" : "录制"}
                </Button>
                <Button
                  variant="secondary"
                  onClick={() =>
                    updateMacro(selectedMacro.id, (macro) => ({
                      ...macro,
                      steps: [],
                    }))
                  }
                  disabled={recording}
                >
                  清空
                </Button>
                <Button
                  variant="secondary"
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
                </Button>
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
      </Card>
    </div>
  );
}
