import { BrowserWindow } from "electron";
import { join } from "node:path";

export class WindowManager {
  mainWindow: BrowserWindow | null = null;
  private quitting = false;

  constructor(
    private readonly preloadPath = join(__dirname, "../preload/index.cjs"),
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
    void this.loadRoute(window);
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
      if (!url.startsWith(allowedPrefix)) {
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
}
