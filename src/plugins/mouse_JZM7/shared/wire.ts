import type { DeviceCommand } from "./types";

export const OUTPUT_REPORT_ID = 0xa0;
export const INPUT_REPORT_ID = 0xa1;
export const REPORT_LENGTH = 64;

export function encodeCommandFrame(command: DeviceCommand): number[] {
  let data: number[];
  if (command.type === "vendor") {
    data = [0xdf, ...(command.payload ?? [])];
  } else if (command.type === "keymap") {
    // The device protocol carries the key index followed directly by keycode.
    data = [0x48, command.index ?? 0, ...(command.code ?? [])];
  } else {
    const offset = command.offset ?? 0;
    data = [
      0x4a,
      command.index ?? 0,
      offset & 0xff,
      command.total ?? 0,
      ...(command.code ?? []),
    ];
  }
  return [OUTPUT_REPORT_ID, ...data].slice(0, REPORT_LENGTH);
}

export function commandAckMatches(
  command: DeviceCommand,
  frame: number[],
): boolean {
  if (frame[0] !== INPUT_REPORT_ID) return false;
  if (command.type === "vendor") {
    if (frame[1] !== 0xdf) return false;
    const expected = command.payload ?? [];
    return expected.slice(0, Math.min(4, expected.length)).every(
      (value, index) => frame[index + 2] === value,
    );
  }
  if (command.type === "keymap") {
    return (
      frame[1] === 0x48 &&
      frame[2] === (command.index ?? 0) &&
      (command.code ?? []).slice(0, 3).every(
        (value, index) => frame[index + 3] === value,
      )
    );
  }
  return (
    frame[1] === 0x4a &&
    frame[2] === (command.index ?? 0) &&
    frame[3] === ((command.offset ?? 0) & 0xff) &&
    frame[4] === (command.total ?? 0)
  );
}
