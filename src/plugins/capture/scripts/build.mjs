import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const source = join(root, "native", "wgc-capture.cpp");
const outputDirectory = join(root, "resources");
const output = join(outputDirectory, "wgc-capture.exe");

const compilerCandidates = [
  process.env.TOOLBOX_CXX,
  "x86_64-w64-mingw32-clang++.exe",
  "clang++.exe",
].filter(Boolean);

function findCompiler() {
  for (const candidate of compilerCandidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
    try {
      const result = execFileSync("where.exe", [candidate], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      })
        .split(/\r?\n/)
        .find(Boolean);
      if (result) {
        return result;
      }
    } catch {
      // Try the next compiler.
    }
  }
  return null;
}

if (!existsSync(source)) {
  throw new Error(`Missing native capture source: ${source}`);
}

const compiler = findCompiler();
if (!compiler) {
  console.log(
    existsSync(output)
      ? "capture helper: compiler unavailable, keeping existing binary"
      : "capture helper: C++ compiler unavailable, Electron fallback remains active",
  );
  process.exit(0);
}

if (
  existsSync(output) &&
  statSync(output).mtimeMs >= statSync(source).mtimeMs
) {
  process.exit(0);
}

mkdirSync(outputDirectory, { recursive: true });
execFileSync(
  compiler,
  [
    "-std=c++20",
    "-O2",
    "-D_WIN32_WINNT=0x0A00",
    "-DWINVER=0x0A00",
    "-DNDEBUG",
    "-Wall",
    "-Wextra",
    "-Wno-unused-parameter",
    "-mwindows",
    "-static",
    "-static-libgcc",
    "-static-libstdc++",
    "-o",
    output,
    source,
    "-ld3d11",
    "-ldxgi",
    "-lole32",
    "-lruntimeobject",
    "-luser32",
    "-lgdi32",
    "-luuid",
  ],
  { stdio: "inherit" },
);
console.log(`capture helper: wrote ${relative(join(root, "../../.."), output)}`);
