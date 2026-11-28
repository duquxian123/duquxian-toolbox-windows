import type {
  BrowserWindow,
  IpcMainInvokeEvent,
  MenuItemConstructorOptions,
} from "electron";
import type { Logger } from "../logger";

export interface TrayContribution {
  tooltipLines?: string[];
  items?: MenuItemConstructorOptions[];
}

export interface PluginIpc {
  handle<T>(
    channel: string,
    handler: (payload: unknown, event: IpcMainInvokeEvent) => T | Promise<T>,
  ): void;
  send(channel: string, payload?: unknown): void;
}

export interface PluginWindows {
  getMain(): BrowserWindow | null;
  showMain(section?: string): Promise<void>;
}

export interface PluginContext {
  readonly userDataDir: string;
  ipc: PluginIpc;
  windows: PluginWindows;
  tray: {
    contribute(provider: () => TrayContribution | null): () => void;
    refresh(): void;
  };
  log: Logger;
}

export interface PluginMainModule {
  setup(ctx: PluginContext): void | Promise<void>;
  start?(): void | Promise<void>;
  stop?(): void | Promise<void>;
}

export interface PluginContextHandle {
  context: PluginContext;
  dispose(): void;
}
