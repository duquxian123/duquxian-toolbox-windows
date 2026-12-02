# 独去闲工具箱

Windows 本地工具箱，使用 Electron + React + TypeScript。

## 功能

- **Battery Hub**：查看无线外设电量、历史与提醒。
- **JZM7 鼠标驱动**：配置 DPI、侧键、宏和响应参数。
- **媒体整理**：按拍摄时间预览并移动照片和视频。
- **系统设置**：主题、启动、日志与插件选项。

## 运行

需要 Node.js `^20.19.0` 或 `>=22.12.0`。

```powershell
npm install
npm run dev
```

## 验证

```powershell
npm run typecheck
npm test
npm run test:e2e
npm run test:plugin-isolation
```

## 打包

```powershell
npm run package
```

便携产物：

```text
dist\独去闲工具箱-<version>-x64.exe
```

便携版无需安装。配置和日志保存在 `%APPDATA%\duquxian-toolbox-windows`。

当前 EXE 未进行数字签名，从网络下载或转发后可能触发 Windows SmartScreen。

## 隐私

所有数据在本机处理，不上传文件，不包含遥测。

第三方来源与许可证见 `THIRD_PARTY_NOTICES.md` 和 `licenses/`。
