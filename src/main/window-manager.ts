import { BrowserWindow } from "electron";
import { join } from "node:path";

export class WindowManager {
  mainWindow: BrowserWindow | null = null;
  private quitting = false;

  constructor(
    private readonly preloadPath = join(__dirname, "../preload/index.cjs"),
    private readonly onLoadError: (error: unknown) => void = (error) => {
      console.error("主窗口加载失败", error);
    },
  ) {}

  createMainWindow(): BrowserWindow {
    if (this.mainWindow && !this.mainWindow.isDestroyed()) {
      return this.mainWindow;
    }

    const window = new BrowserWindow({
      width: 1180,
      height: 780,
      minWidth: 860,
      minHeight: 620,
      show: false,
      title: "独去闲工具箱",
      icon: join(__dirname, "../../resources/icon.png"),
      backgroundColor: "#f4f6f2",
      autoHideMenuBar: true,
      webPreferences: this.webPreferences(),
    });
    this.mainWindow = window;
    this.hardenWindow(window);
    window.once("ready-to-show", () => {
      if (!window.isDestroyed()) {
        window.show();
      }
    });
    window.on("close", (event) => {
      if (!this.quitting) {
        event.preventDefault();
        window.hide();
      }
    });
    void this.loadRoute(window).catch((error) => {
      this.onLoadError(error);
      void this.showLoadError(window, error).catch((fallbackError) => {
        this.onLoadError(fallbackError);
      });
    });
    return window;
  }

  async showMain(section?: string): Promise<void> {
    const window = this.createMainWindow();
    if (window.isMinimized()) {
      window.restore();
    }
    window.show();
    window.focus();
    if (section) {
      window.webContents.send("toolbox:navigate", section);
    }
  }

  prepareToQuit(): void {
    this.quitting = true;
  }

  private webPreferences(): Electron.WebPreferences {
    return {
      preload: this.preloadPath,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
    };
  }

  private hardenWindow(window: BrowserWindow): void {
    window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    window.webContents.on("will-navigate", (event, url) => {
      const allowedPrefix = process.env.ELECTRON_RENDERER_URL ?? "toolbox://app/";
      if (
        !url.startsWith(allowedPrefix) &&
        !url.startsWith("data:text/html")
      ) {
        event.preventDefault();
      }
    });
  }

  private async loadRoute(window: BrowserWindow): Promise<void> {
    if (process.env.ELECTRON_RENDERER_URL) {
      await window.loadURL(process.env.ELECTRON_RENDERER_URL);
      return;
    }
    await window.loadURL("toolbox://app/index.html");
  }

  async showLoadError(window: BrowserWindow, error: unknown): Promise<void> {
    const message = error instanceof Error ? error.message : String(error);
    const escaped = message
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
    const html = `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
      <style>
        body{margin:0;display:grid;min-height:100vh;place-items:center;background:#f4f6f2;color:#1f2a24;font:14px system-ui}
        main{max-width:620px;padding:28px;border:1px solid #cbd5ce;border-radius:14px;background:#fff}
        h1{margin:0 0 12px;font-size:20px}p{margin:0;color:#5b685f;white-space:pre-wrap}
      </style>
      <main><h1>主窗口加载失败</h1><p>${escaped}</p></main></html>`;
    await window.loadURL(`data:text/html;charset=UTF-8,${encodeURIComponent(html)}`);
    if (!window.isDestroyed()) window.show();
  }
}
