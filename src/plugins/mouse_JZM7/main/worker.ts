import type { MouseProfile } from "../shared/types";
import {
  applyDiagnosticMappings,
  applyProfile,
  enumerate,
  readStatus,
} from "./hid-session";
import type {
  MouseWorkerRequest,
  MouseWorkerResponse,
} from "./worker-protocol";

let queue = Promise.resolve();

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function respond(
  request: MouseWorkerRequest,
): Promise<MouseWorkerResponse> {
  if (process.env.JZM7_DEBUG === "1") {
    console.error("[JZM7 worker] request", request.cmd);
  }
  try {
    let result;
    switch (request.cmd) {
      case "enumerate":
        result = enumerate();
        break;
      case "status":
        result = await readStatus(request.id);
        break;
      case "apply":
        result = await applyProfile(
          request.id,
          request.profile as MouseProfile,
        );
        break;
      case "diagnostic":
        result = await applyDiagnosticMappings(request.id);
        break;
    }
    if (process.env.JZM7_DEBUG === "1") {
      console.error("[JZM7 worker] response", request.cmd);
    }
    return { requestId: request.requestId, ok: true, result };
  } catch (error) {
    return { requestId: request.requestId, ok: false, error: errorMessage(error) };
  }
}

process.parentPort.on("message", (event) => {
  const request = event.data as MouseWorkerRequest;
  queue = queue
    .then(async () => {
      process.parentPort.postMessage(await respond(request));
    })
    .catch((error) => {
      process.parentPort.postMessage({
        requestId: request.requestId,
        ok: false,
        error: errorMessage(error),
      } satisfies MouseWorkerResponse);
    });
});

