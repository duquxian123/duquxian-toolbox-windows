import { useState } from "react";
import type { CoreSettings, ThemeMode } from "@shared/types";
import type { Notify } from "../plugin/types";
import { notifyError } from "../utils";
import {
  Button,
  PageHeader,
  Section,
  SettingsRow,
  Toggle,
} from "../ui";
import { LogViewer } from "./LogViewer";

export function SettingsPage({
  version,
  settings,
  onSettingsChanged,
  notify,
}: {
  version: string;
  settings: CoreSettings;
  onSettingsChanged: (settings: CoreSettings) => void;
  notify: Notify;
}) {
  const [logsOpen, setLogsOpen] = useState(false);

  const update = async (
    patch: Partial<CoreSettings>,
    success = "设置已保存",
  ): Promise<void> => {
    try {
      const updated = await window.toolbox.updateSettings(patch);
      onSettingsChanged(updated);
      notify(success);
    } catch (error) {
      notifyError(notify, error);
    }
  };

  return (
    <div className="page-stack settings-page">
      <PageHeader
        title="系统设置"
        description="主题、应用行为与各插件配置。"
      />

      <Section title="应用">
        <SettingsRow
          title="界面主题"
          description="主窗口与所有插件窗口共用。"
        >
          <select
            className="ui-select"
            value={settings.theme}
            onChange={(event) =>
              void update({ theme: event.target.value as ThemeMode }, "主题已更新")
            }
          >
            <option value="system">跟随系统</option>
            <option value="light">浅色</option>
            <option value="dark">深色</option>
          </select>
        </SettingsRow>
        <SettingsRow
          title="开机自动启动"
          description="登录 Windows 后自动启动到托盘。"
        >
          <Toggle
            label="开机自动启动"
            checked={settings.launchAtLogin}
            onChange={(checked) => void update({ launchAtLogin: checked })}
          />
        </SettingsRow>
      </Section>

      <Section title="诊断">
        <SettingsRow
          title="运行日志"
          description="在界面查看最近日志，并一键复制发给开发者。"
        >
          <Button
            variant="secondary"
            onClick={() => setLogsOpen(true)}
          >
            查看日志
          </Button>
        </SettingsRow>
      </Section>

      <Section title="关于">
        <SettingsRow
          title="独去闲工具箱"
          description="所有数据只保存在本机。"
        >
          <span className="about-version">{version}</span>
        </SettingsRow>
        <SettingsRow
          title="退出应用"
          description="关闭窗口后仍会在托盘运行。"
        >
          <Button
            variant="ghost"
            onClick={() => {
              if (window.confirm("确定退出独去闲工具箱？")) {
                void window.toolbox.quit();
              }
            }}
          >
            退出
          </Button>
        </SettingsRow>
      </Section>

      {logsOpen && (
        <LogViewer
          notify={notify}
          onClose={() => setLogsOpen(false)}
        />
      )}
    </div>
  );
}
