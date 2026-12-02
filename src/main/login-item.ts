import type { Settings } from "electron";

export interface LoginItemEnvironment {
  isPackaged: boolean;
  execPath: string;
  appPath: string;
  portableExecutableFile?: string;
}

export function resolveLoginItemSettings(
  openAtLogin: boolean,
  environment: LoginItemEnvironment,
): Settings {
  if (!environment.isPackaged) {
    return {
      openAtLogin,
      path: environment.execPath,
      args: [environment.appPath],
    };
  }

  return {
    openAtLogin,
    path: environment.portableExecutableFile || environment.execPath,
  };
}
