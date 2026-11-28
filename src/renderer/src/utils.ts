import type { Notify } from "./plugin/types";

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function notifyError(notify: Notify, error: unknown): void {
  notify(errorMessage(error), "error");
}

