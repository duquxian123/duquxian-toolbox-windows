import { access, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { rcedit } from "rcedit";

const packageJson = JSON.parse(
  await readFile(resolve("package.json"), "utf8"),
);
const productName = packageJson.build.productName;
const version = packageJson.version;
const executable = resolve(`dist/win-unpacked/${productName}.exe`);
const icon = resolve("resources/icon.ico");

await Promise.all([access(executable), access(icon)]);
await rcedit(executable, {
  icon,
  "file-version": version.split(".").length === 4 ? version : `${version}.0`,
  "product-version": version,
  "version-string": {
    CompanyName: "duquxian",
    FileDescription: "Windows 个人工具箱",
    ProductName: productName,
    LegalCopyright: `Copyright © ${new Date().getFullYear()} duquxian`,
    InternalName: "duquxian-toolbox",
    OriginalFilename: "独去闲工具箱.exe",
  },
});

console.log(`已写入应用图标：${executable}`);
