import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { loadPluginModules } from "./plugin/registry";
import "./styles/base.css";
import "./styles/shell.css";
import "./styles/pages.css";
import "./ui/ui.css";

const root = createRoot(document.getElementById("root")!);

window.addEventListener("error", (event) => {
  void window.toolbox
    .reportLog("error", "渲染器未捕获异常", {
      message: event.message,
      filename: event.filename,
      line: event.lineno,
      column: event.colno,
      error: describeError(event.error),
    })
    .catch(() => undefined);
});

window.addEventListener("unhandledrejection", (event) => {
  void window.toolbox
    .reportLog("error", "渲染器 Promise 未处理拒绝", {
      error: describeError(event.reason),
    })
    .catch(() => undefined);
});

async function boot(): Promise<void> {
  await loadPluginModules();
  root.render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

void boot();

function describeError(error: unknown): unknown {
  return error instanceof Error
    ? {
        name: error.name,
        message: error.message,
        stack: error.stack,
      }
    : String(error);
}
