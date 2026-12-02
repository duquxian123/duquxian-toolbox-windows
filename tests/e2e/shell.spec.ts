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
    await expect(page.getByRole("tab")).toHaveText(["侧键", "宏", "性能"]);
    await expect(page.getByRole("tab", { name: "侧键" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(
      page.getByRole("heading", { name: "侧键映射" }),
    ).toBeVisible();
    await page.getByRole("tab", { name: "性能" }).click();
    await expect(
      page.locator(".jzm7-field select").filter({ hasText: "1000 Hz" }),
    ).toHaveCount(1);
    const dpiLevels = page.locator(".jzm7-level");
    await expect(dpiLevels).toHaveCount(6);
    await expect(dpiLevels.locator("input")).toHaveCount(0);
    const initialDpiIndex = await dpiLevels.evaluateAll((levels) =>
      levels.findIndex((level) => level.classList.contains("active")),
    );
    expect(initialDpiIndex).toBeGreaterThanOrEqual(0);
    const nextDpiIndex = (initialDpiIndex + 1) % (await dpiLevels.count());
    await dpiLevels.nth(nextDpiIndex).click();
    await expect(dpiLevels.nth(nextDpiIndex)).toHaveClass(/active/);
    await expect(page.getByRole("button", { name: "取消修改" })).toBeVisible();
    await dpiLevels.nth(initialDpiIndex).click();
    await expect(
      page.getByRole("button", { name: "取消修改" }),
    ).toHaveCount(0);

    const profileChips = page.locator(".jzm7-profile-chip");
    await expect(profileChips.first().locator("span")).toHaveCount(0);
    await profileChips.nth(1).click();
    await expect(page.getByRole("button", { name: "取消修改" })).toBeVisible();
    await page.getByRole("button", { name: "取消修改" }).click();
    await expect(profileChips.nth(0)).toHaveClass(/active/);
    await expect(
      page.getByRole("button", { name: "取消修改" }),
    ).toHaveCount(0);

    await page.getByRole("tab", { name: "侧键" }).click();
    await expect(
      page.getByRole("heading", { name: "侧键映射" }),
    ).toBeVisible();
    await expect(page.locator(".jzm7-side-config-box")).toHaveCount(2);
    const sideCard = page.locator(".jzm7-card.jzm7-side-card");
    const sideConfigBoxes = page.locator(".jzm7-side-config-box");
    const sideCardBox = await sideCard.boundingBox();
    expect(sideCardBox).not.toBeNull();
    expect(sideCardBox!.width).toBeLessThanOrEqual(760);
    await expect(sideCard.getByText("靠近滚轮", { exact: true })).toHaveCount(
      0,
    );
    await expect(sideCard.getByText("后侧", { exact: true })).toHaveCount(0);
    const initialSideBoxes = await sideConfigBoxes.evaluateAll((boxes) =>
      boxes.map((box) => ({
        width: box.getBoundingClientRect().width,
        height: box.getBoundingClientRect().height,
      })),
    );
    const sideKey = sideConfigBoxes.first();
    const sideSelect = sideKey.locator("select");
    const sideBoxBox = await sideKey.boundingBox();
    const sideSelectBox = await sideSelect.boundingBox();
    expect(sideBoxBox).not.toBeNull();
    expect(sideSelectBox).not.toBeNull();
    expect(sideSelectBox!.width).toBeLessThanOrEqual(sideBoxBox!.width * 0.55);
    await sideSelect.selectOption("custom");
    const customButton = sideKey.getByRole("button", { name: "组合键" });
    await expect(customButton).toBeVisible();
    const customButtonBox = await customButton.boundingBox();
    expect(customButtonBox).not.toBeNull();
    expect(customButtonBox!.x).toBeGreaterThanOrEqual(
      sideSelectBox!.x + sideSelectBox!.width,
    );
    const customSideBoxes = await sideConfigBoxes.evaluateAll((boxes) =>
      boxes.map((box) => ({
        width: box.getBoundingClientRect().width,
        height: box.getBoundingClientRect().height,
      })),
    );
    expect(customSideBoxes).toEqual(initialSideBoxes);
    await customButton.click();
    await page.keyboard.press("Control+W");
    await expect(sideKey.getByRole("button", { name: "Ctrl+W" })).toBeVisible();
    await page.getByRole("button", { name: "取消修改" }).click();
    await expect(sideKey.locator("select")).toHaveValue("forward");
    await expect(
      page.getByRole("button", { name: "取消修改" }),
    ).toHaveCount(0);

    await page.getByRole("tab", { name: "宏" }).click();
    await page.getByRole("button", { name: "新建宏" }).click();
    const macroName = page.locator(".jzm7-macro-name");
    await expect(macroName).toHaveValue("新宏");
    await expect(
      page.getByRole("button", { name: "取消修改" }),
    ).toHaveCount(0);
    await macroName.fill("测试宏");
    await expect(page.getByRole("button", { name: "取消修改" })).toBeVisible();
    await page.getByRole("button", { name: "取消修改" }).click();
    await expect(macroName).toHaveValue("新宏");
    await expect(
      page.getByRole("button", { name: "取消修改" }),
    ).toHaveCount(0);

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
