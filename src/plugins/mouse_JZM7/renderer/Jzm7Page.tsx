import { useEffect, useMemo, useRef, useState } from "react";
import { Button, Card, PageHeader } from "@renderer/ui";
import type { NoticeType } from "../../../renderer/src/plugin/types";
import {
  bindingFromKeyboardEvent,
  keyFromKeyboardEvent,
} from "../shared/keyboard";
import {
  createDefaultProfile,
  validateProfileForApply,
} from "../shared/protocol";
import type {
  ButtonBinding,
  MouseButtonId,
  MouseDeviceStatus,
  MouseMacro,
  MouseProfile,
  MouseState,
} from "../shared/types";
import { mouseApi } from "./api";
import {
  ButtonEditor,
  MacroEditor,
  PerformanceEditor,
} from "./Jzm7Editors";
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
  onDirtyChange,
}: {
  notify(message: string, type?: NoticeType): void;
  onDirtyChange?: (dirty: boolean) => void;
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
  const validationErrors = useMemo(
    () => validateProfileForApply(activeProfile),
    [activeProfile],
  );

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  useEffect(
    () => () => {
      onDirtyChange?.(false);
    },
    [onDirtyChange],
  );

  useEffect(() => {
    if (!dirty) {
      return;
    }
    const protectReload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", protectReload);
    return () => window.removeEventListener("beforeunload", protectReload);
  }, [dirty]);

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
    if (validationErrors.length > 0) {
      notify(validationErrors.join("\n"), "error");
      return;
    }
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
      <PageHeader
        className="jzm7-page-header"
        title="JZM7 鼠标驱动"
        description="配置 DPI、侧键、宏与轮询参数，写入后由设备确认。"
        actions={
          <div className="jzm7-actions">
            {dirty && <span className="jzm7-dirty">未保存</span>}
            {dirty && (
              <Button
                variant="secondary"
                onClick={cancelChanges}
                disabled={busy}
              >
                取消修改
              </Button>
            )}
            <Button
              variant="primary"
              onClick={() => void applyProfile()}
              disabled={busy || validationErrors.length > 0}
            >
              {busy ? "正在与鼠标通信..." : "应用到鼠标"}
            </Button>
            <div className="jzm7-battery-pill" aria-label="鼠标电量">
              <BatteryIcon />
              <strong>
                {device.battery === null ? "--" : `${device.battery}%`}
              </strong>
              <span>电量</span>
            </div>
          </div>
        }
      />

      {validationErrors.length > 0 && (
        <div className="jzm7-validation" role="alert">
          {validationErrors.map((error) => (
            <span key={error}>{error}</span>
          ))}
        </div>
      )}

      <div className="jzm7-layout">
        <Card as="aside" className="jzm7-config-rail">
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
        </Card>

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

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
