import { listLogicalDevices } from "./hid/catalog";
import { driverById, readBattery } from "./hid/drivers";
import { capture } from "./hid/inspector";
import type {
  BatteryWorkerRequest,
  BatteryWorkerResult,
  BatteryWorkerResponse,
} from "./hid/protocol";

const parentPort = process.parentPort;

async function handle(request: BatteryWorkerRequest): Promise<unknown> {
  if (request.cmd === "enumerate") {
    return listLogicalDevices();
  }
  if (request.cmd === "readBattery") {
    return readBattery(...request.args);
  }
  if (request.cmd === "identify") {
    const [driverId, device] = request.args;
    const driver = driverById(driverId);
    if (!driver.identify) throw new Error("driver cannot identify");
    return driver.identify(device);
  }
  if (request.cmd === "capture") {
    return capture(request.args[0]);
  }
  throw new Error("unknown hid command");
}

parentPort.on("message", ({ data }) => {
  const request = data as BatteryWorkerRequest;
  void handle(request)
    .then((result) => {
      const response: BatteryWorkerResponse = {
        id: request.id,
        ok: true,
        result: result as BatteryWorkerResult,
      };
      parentPort.postMessage(response);
    })
    .catch((error: unknown) => {
      const response: BatteryWorkerResponse = {
        id: request.id,
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
      parentPort.postMessage(response);
    });
});
