import { _electron as electron, expect, test } from "@playwright/test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test("launches the shell and opens core settings", async () => {
  const userData = await mkdtemp(join(tmpdir(), "toolbox-shell-e2e-"));
  const electronApp = await electron.launch({
    args: [resolve(".")],
    env: {
      ...process.env,
      ELECTRON_DISABLE_SECURITY_WARNINGS: "true",
      TOOLBOX_TEST_USER_DATA: userData,
    },
  });

  try {
    const page = await electronApp.firstWindow();
    await expect(page.locator(".sidebar")).toBeVisible();
    await expect(page.locator(".sidebar-tools .nav-item").first()).toBeVisible();
    await expect(
      page.locator(".sidebar-tools .nav-item span"),
    ).toHaveText(["Battery Hub", "JZM7鼠标驱动", "媒体整理"]);

    await page.getByRole("button", { name: "JZM7鼠标驱动" }).click();
    await expect(
      page.getByRole("heading", { name: "JZM7 鼠标驱动" }),
    ).toBeVisible();
    await expect(page.getByRole("tab")).toHaveText(["性能", "侧键", "宏"]);
    await expect(
      page.locator(".jzm7-field select").filter({ hasText: "1000 Hz" }),
    ).toHaveCount(1);
    await page.getByRole("tab", { name: "侧键" }).click();
    await expect(
      page.getByRole("heading", { name: "侧键映射" }),
    ).toBeVisible();
    await expect(page.locator(".jzm7-side-config-box")).toHaveCount(2);
    const sideKey = page.locator(".jzm7-side-config-box").first();
    await sideKey.locator("select").selectOption("custom");
    await sideKey.getByRole("button", { name: "组合键" }).click();
    await page.keyboard.press("Control+W");
    await expect(sideKey.getByRole("button", { name: "Ctrl+W" })).toBeVisible();
    await page.getByRole("button", { name: "取消修改" }).click();
    await expect(sideKey.locator("select")).toHaveValue("forward");

    const logPath = join(userData, "logs", "toolbox.log");
    await expect
      .poll(async () => {
        try {
          return await readFile(logPath, "utf8");
        } catch {
          return "";
        }
      })
      .toContain("插件初始化开始");
    const logs = await readFile(logPath, "utf8");
    expect(logs).toContain("应用启动");
    expect(logs).toContain("插件已就绪");

    await page.getByRole("button", { name: "系统设置", exact: true }).click();
    await expect(page.getByRole("heading", { name: "系统设置" })).toBeVisible();
    await expect(page.getByText("所有数据只保存在本机")).toBeVisible();

    await page.getByRole("button", { name: "查看日志" }).click();
    await expect(page.getByRole("heading", { name: "运行日志" })).toBeVisible();
    await expect(page.getByLabel("运行日志内容")).toContainText("应用启动");
    await page.getByRole("button", { name: "复制日志" }).click();
    await expect
      .poll(() =>
        electronApp.evaluate(({ clipboard }) => clipboard.readText()),
      )
      .toContain("应用启动");
    await page.getByRole("button", { name: "关闭" }).click();
    await expect(page.getByRole("heading", { name: "运行日志" })).toHaveCount(0);
  } finally {
    await electronApp.close();
    await rm(userData, { recursive: true, force: true });
  }
});
