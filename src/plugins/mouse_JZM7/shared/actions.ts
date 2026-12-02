export interface MouseAction {
  id: string;
  label: string;
  code: string;
}

export const MOUSE_ACTIONS: MouseAction[] = [
  { id: "left", label: "鼠标左键", code: "040100" },
  { id: "right", label: "鼠标右键", code: "040200" },
  { id: "middle", label: "鼠标中键", code: "040400" },
  { id: "forward", label: "前进", code: "041000" },
  { id: "backward", label: "后退", code: "040800" },
  { id: "copy", label: "复制", code: "050106" },
  { id: "paste", label: "粘贴", code: "050119" },
  { id: "play", label: "播放/暂停", code: "02CD00" },
  { id: "volume_down", label: "音量减", code: "02EA00" },
  { id: "volume_up", label: "音量加", code: "02E900" },
  { id: "mute", label: "静音", code: "02E200" },
  { id: "player", label: "播放器", code: "028301" },
  { id: "previous", label: "上一曲", code: "02B600" },
  { id: "next", label: "下一曲", code: "02B500" },
  { id: "email", label: "邮件", code: "028A01" },
  { id: "calculator", label: "计算器", code: "029201" },
  { id: "none", label: "无动作", code: "0F0001" },
];

export const ACTION_BY_CODE = new Map(
  MOUSE_ACTIONS.map((action) => [action.code.toUpperCase(), action] as const),
);
