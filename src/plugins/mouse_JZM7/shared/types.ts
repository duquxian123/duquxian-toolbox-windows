export type MouseButtonId =
  | "left"
  | "right"
  | "wheel_click"
  | "key_4"
  | "key_5"
  | "dpi_key";

export const MOUSE_BUTTON_IDS: MouseButtonId[] = [
  "left",
  "right",
  "wheel_click",
  "key_4",
  "key_5",
  "dpi_key",
];

export const MOUSE_BUTTON_LABELS: Record<MouseButtonId, string> = {
  left: "左键",
  right: "右键",
  wheel_click: "滚轮中键",
  key_4: "后侧按键",
  key_5: "靠近滚轮按键",
  dpi_key: "DPI 键",
};

export interface ButtonBinding {
  id: MouseButtonId;
  title: string;
  code: string;
  macroId: string;
  macroLoopCount: string;
}

export interface MouseSensitivity {
  level: number;
  value: number;
  color: string;
}

export interface MacroStep {
  delayMs: number;
  down: boolean;
  label: string;
  windowsKeyCode: number;
}

export interface MouseMacro {
  id: string;
  title: string;
  steps: MacroStep[];
  loopCount: number;
}

export interface MousePresetText {
  id: string;
  title: string;
  content: string;
}

export interface MouseProfile {
  id: string;
  name: string;
  rateIndex: number;
  dpiIndex: number;
  levelIndex: number;
  lodIndex: number;
  debounceIndex: number;
  batteryLed: boolean;
  wakeUp: boolean;
  sensitivities: MouseSensitivity[];
  bindings: Record<MouseButtonId, ButtonBinding>;
  macros: MouseMacro[];
  presetTexts: MousePresetText[];
}

export interface MouseState {
  version: 1;
  activeProfileId: string;
  profiles: MouseProfile[];
  legacyImported: boolean;
}

export interface MouseDeviceStatus {
  connected: boolean;
  id: string | null;
  product: string;
  manufacturer: string;
  serialNumber: string | null;
  battery: number | null;
  workMode: number | null;
  dpiIndex: number | null;
  firmware: string | null;
  raw: number[];
  readAt: number;
}

export interface MouseDeviceCandidate {
  id: string;
  product: string;
  manufacturer: string;
  serialNumber: string | null;
  vendorId: number;
  productId: number;
}

export interface ApplyResult {
  message: string;
  commandCount: number;
}

export interface DeviceCommand {
  type: "vendor" | "keymap" | "macro";
  label: string;
  payload?: number[];
  index?: number;
  offset?: number;
  total?: number;
  code?: number[];
}
