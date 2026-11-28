# 独去闲工具箱

Windows 10/11 · Electron + React + TypeScript · v1.1.3

本地工具箱，集中处理两件日常任务：查看无线外设电量，按拍摄时间整理照片和视频。应用不要求账号，不上传文件，也不包含遥测。

## 一眼看懂

主窗口左侧固定显示插件入口，右侧是当前功能页面。

| 入口 | 能做什么 | 典型入口 |
| --- | --- | --- |
| **Battery Hub** | 集中查看鼠标、键盘、耳机和手柄电量；查看历史、估算续航、设置提醒 | 左侧第一项，通常为默认首页 |
| **媒体整理** | 预览照片和视频按年份及拍摄日期移动后的结果 | 左侧第二项 |
| **系统设置** | 修改主题、开机启动、运行日志及插件选项 | 左侧底部 |

## 界面预览

### Battery Hub

设备页把外设电量显示为独立卡片。侧栏保留设备快捷入口，卡片中的圆环、颜色和文字共同表示电量状态。

![Battery Hub 设备页](docs/images/battery-hub.png)

- 点击卡片进入详情页，可查看 24 小时或 7 天电量历史、耗电速度、预计可用时间和最后充电时间。
- “添加设备”会扫描已连接的 HID 设备；已支持设备可直接添加，未知设备可执行 30 秒报文扫描完成校准。
- 设备支持改名、更换 emoji 图标、隐藏、移除和手动排序。
- 低电量阈值可按设备单独设置；托盘只显示工具箱汇总状态，不为每个设备额外创建图标。
- 内置协议覆盖 JZ M7、GameSir 启明星2、罗技、雷蛇、PlayStation、SteelSeries、HyperX、Corsair、Audeze 等设备族。GameSir Nova 2 Lite 通过本机 HID 直接查询，不要求官方软件运行。

### 系统设置

应用设置提供浅色、深色、跟随系统主题，以及登录 Windows 后自动启动到托盘。

![系统设置](docs/images/settings.png)

## 媒体整理

媒体整理不是图库。它读取源文件夹中的照片和视频，按拍摄时间生成移动计划：

1. 选择“待整理文件夹”和“输出文件夹”。
2. 点击“生成预览”，检查每项的目标年份和文件名。
3. 确认后执行移动。

执行前必须检查预览。确认操作会移动文件，并且不能撤销。

## 数据与隐私

| 数据 | 默认位置 |
| --- | --- |
| 应用设置 | Electron 应用数据目录 |
| 运行日志 | Electron 应用数据目录下的 `logs\toolbox.log` |
| Battery Hub 数据 | Electron 应用数据目录下的 `battery-hub.json` |

设置和电量数据只保存在本机，不上传，也不包含遥测。日志记录启动、插件和异常，不记录剪贴板内容或其他软件的窗口标题。

日志每个文件最多 2 MB，最多保留 5 个历史文件。“系统设置 > 诊断 > 运行日志”可查看最近 512 KB 日志并一键复制。Battery Hub 会记录电量读取、HID 原始电池报文、解码结果和读取失败。

首次启用电量模块时，只从原 Battery Hub 迁移设备配置，不迁移历史与模块设置。

## 运行与开发

要求 Node.js 20 或更高版本。依赖安装在项目内 `node_modules`。

```powershell
npm install
npm run dev
```

开发启动前会自动构建 Windows 蓝牙/Xbox 电量辅助程序。单独构建：

```powershell
node src/plugins/battery/scripts/build.mjs
```

生产预览：

```powershell
npm run build
npm start
```

验证与打包：

```powershell
npm run typecheck
npm test
npm run test:e2e
npm run test:plugin-isolation
```

生成 Windows 便携 EXE：

```powershell
npm run package
```

便携产物位于：

```text
dist\独去闲工具箱-<version>-x64.exe
```

需要直接检查最终应用目录时：

```powershell
npm run package:dir
```

目录版输出到 `dist\win-unpacked`，运行其中的 `独去闲工具箱.exe`。目录版必须保留完整文件夹，不能只复制 EXE。

项目规则要求每次完成代码改动后运行 `npm run package` 并验证便携 EXE，详见 `AGENTS.md`。

## 架构

```text
React 渲染进程
  ↕ 受限 preload IPC
Electron 主进程
  ├─ Battery Hub 电量轮询、历史与通知
  ├─ 类型化的 node-hid 工作进程协议和设备驱动
  ├─ HID 驱动：JZ M7、GameSir Nova 2 Lite、Logitech、Razer、Sony 等
  ├─ Windows 蓝牙与 Xbox 电量辅助程序
  ├─ 异步日志与串行 JSON 文件写入
  ├─ 托盘
  └─ 插件注册与隔离
```

渲染进程启用 `contextIsolation` 和 sandbox，不开启 Node.js 集成。应用资源通过受控的 `toolbox://` 自定义协议读取，正式版不运行本地 HTTP 服务。

## 已知限制

媒体整理只生成并执行文件移动计划，不提供图库、去重或撤销。

部分第三方 Xbox 360 兼容接收器会被 Windows 识别为有线控制器，可能不提供标准电量。

未识别设备需要校准，仍有少数设备会隐藏或拒绝公开电量查询。

便携 EXE 尚未代码签名，Windows SmartScreen 可能提示未知发布者。当前没有安装器和自动更新。

## 第三方来源

外设电量模块基于 [Battery Hub](https://github.com/battery-hub/battery-hub)，遵循 MIT 许可证。许可证和来源说明见 `THIRD_PARTY_NOTICES.md` 与 `licenses/`。
