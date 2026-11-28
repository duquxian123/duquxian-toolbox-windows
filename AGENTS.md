# 项目级 Codex 指令

## 便携版产物

- 每次完成代码改动后，必须运行 `npm run package` 生成便携 EXE。
- 验证产物位于 `dist\独去闲工具箱-<version>-x64.exe`。
- 最终回复必须报告便携 EXE 的完整路径。
- 若打包失败，先修复问题并重新打包，不能只交付源码。

## 验证顺序

1. `npm run typecheck`
2. `npm test`
3. 涉及界面或启动流程时运行 `npm run test:e2e`
4. `npm run package`
