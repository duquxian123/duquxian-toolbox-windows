function requiredPart(value: string, label: string): string {
  const normalized = value.trim();
  if (!normalized || normalized.includes(":")) {
    throw new Error(`${label}无效`);
  }
  return normalized;
}

export function pluginChannel(pluginId: string, channel: string): string {
  return `plugin:${requiredPart(pluginId, "插件 ID")}:${requiredPart(
    channel,
    "插件通道",
  )}`;
}
