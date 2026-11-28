import { _electron as electron, expect, test } from "@playwright/test";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

type ElectronApp = Awaited<ReturnType<typeof electron.launch>>;

async function expectCaptureOverlayHidden(
  electronApp: ElectronApp,
): Promise<void> {
  await expect
    .poll(() =>
      electronApp.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().some(
          (window) =>
            window.isVisible() &&
            /view=capture(?:%3A|:)capture/.test(
              window.webContents.getURL(),
            ),
        ),
      ),
    )
    .toBe(false);
}

test("launches and completes a region screenshot", async () => {
  const userData = await mkdtemp(join(tmpdir(), "toolbox-e2e-"));
  const electronApp = await electron.launch({
    args: [resolve(".")],
    env: {
      ...process.env,
      ELECTRON_DISABLE_SECURITY_WARNINGS: "true",
      TOOLBOX_TEST_USER_DATA: userData,
    },
  });

  try {
    const mainPage = await electronApp.firstWindow();
    await mainPage
      .getByRole("button", { name: "截图", exact: true })
      .click();
    await expect(mainPage.getByRole("button", { name: /开始截图/ }).first()).toBeVisible();

    await mainPage.evaluate(() =>
      window.toolbox.invokePlugin("capture", "start", { mode: "region" }),
    );
    const overlay = electronApp
      .windows()
      .find((page) => /view=capture(?:%3A|:)capture/.test(page.url()));
    if (!overlay) {
      throw new Error("找不到截图覆盖层");
    }
    overlay.on("pageerror", (error) => {
      console.error("OVERLAY_PAGE_ERROR", error.message);
    });
    overlay.on("console", (message) => {
      if (message.type() === "error") {
        console.error("OVERLAY_CONSOLE", message.text());
      }
    });
    await overlay.waitForLoadState("domcontentloaded");
    await expect(overlay.locator(".capture-overlay")).toBeVisible();
    expect(
      await electronApp.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().some(
          (window) =>
            window.isVisible() &&
            !window.webContents.getURL().includes("view="),
        ),
      ),
    ).toBe(true);
    const firstSessionId =
      (await overlay
        .locator(".capture-overlay")
        .getAttribute("data-session-id")) ?? "";
    const firstSession = await overlay.evaluate(
      (id) =>
        window.toolbox.invokePlugin("capture", "get-session", {
          sessionId: id,
        }),
      firstSessionId,
    );
    expect(
      firstSession.windows.some(
        (window: { title: string }) => window.title === "独去闲工具箱",
      ),
    ).toBe(true);
    const viewport = await overlay.evaluate(() => ({
      width: window.innerWidth,
      height: window.innerHeight,
    }));
    expect(viewport).toEqual({
      width: firstSession.virtualBounds.width,
      height: firstSession.virtualBounds.height,
    });
    const captureLog = (
      await mainPage.evaluate(() => window.toolbox.getLogs())
    ).content
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line))
      .find((entry) => entry.message === "截图快照完成");
    if (!captureLog) {
      throw new Error("缺少截图快照日志");
    }
    expect(JSON.parse(captureLog.data).backend).toBe("wgc");
    await overlay.screenshot({ path: "test-results/capture-overlay.png" });

    await overlay.mouse.move(260, 180);
    await overlay.mouse.down();
    await overlay.mouse.move(960, 680, { steps: 8 });
    await expect(overlay.locator(".selection-preview")).toBeVisible();
    expect(await overlay.locator(".capture-dim").count()).toBe(0);
    expect(
      await overlay.evaluate(() => {
        const preview = document
          .querySelector(".selection-preview")
          ?.getBoundingClientRect();
        if (!preview) {
          return false;
        }
        const centerX = preview.left + preview.width / 2;
        const centerY = preview.top + preview.height / 2;
        return [...document.querySelectorAll(".shade")].every((element) => {
          const rect = element.getBoundingClientRect();
          return !(
            centerX >= rect.left &&
            centerX <= rect.right &&
            centerY >= rect.top &&
            centerY <= rect.bottom
          );
        });
      }),
    ).toBe(true);
    await overlay.mouse.up();
    await expect(overlay.locator(".annotation-toolbar")).toBeVisible();

    await overlay.locator('button[title="矩形"]').click();
    await overlay.mouse.move(320, 240);
    await overlay.mouse.down();
    await overlay.mouse.move(540, 360, { steps: 5 });
    await overlay.mouse.up();
    await overlay.screenshot({ path: "test-results/capture-editor.png" });
    await overlay.locator(".toolbar-primary").click();

    await expectCaptureOverlayHidden(electronApp);
    expect(
      await electronApp.evaluate(async ({ clipboard }) =>
        clipboard.has("image/png"),
      ),
    ).toBe(true);
    expect(
      await mainPage.evaluate(() => "plugins" in window),
    ).toBe(false);

    await mainPage.evaluate(() =>
      window.toolbox.invokePlugin("capture", "start", { mode: "region" }),
    );
    const edgeOverlay = overlay;
    await edgeOverlay.locator(".capture-overlay").waitFor({ state: "visible" });
    expect(await edgeOverlay.locator(".annotation-toolbar").count()).toBe(0);
    await edgeOverlay.mouse.move(viewport.width - 520, 180);
    await edgeOverlay.mouse.down();
    await edgeOverlay.mouse.move(viewport.width - 8, 680, { steps: 8 });
    await edgeOverlay.mouse.up();
    await expect(edgeOverlay.locator(".annotation-toolbar")).toBeVisible();
    await expect
      .poll(() =>
        edgeOverlay.evaluate(() => {
          const toolbar = document
            .querySelector(".annotation-toolbar")
            ?.getBoundingClientRect();
          return toolbar ? toolbar.right : Number.POSITIVE_INFINITY;
        }),
      )
      .toBeLessThanOrEqual(viewport.width);
    const edgeBounds = await edgeOverlay.evaluate(() => {
      const toolbar = document
        .querySelector(".annotation-toolbar")
        ?.getBoundingClientRect();
      return toolbar ? { left: toolbar.left, right: toolbar.right } : null;
    });
    expect(edgeBounds).not.toBeNull();
    expect(edgeBounds?.left).toBeGreaterThanOrEqual(0);
    expect(edgeBounds?.right).toBeLessThanOrEqual(viewport.width);
    await expect(edgeOverlay.getByRole("button", { name: /保存/ })).toBeVisible();
    await expect(edgeOverlay.getByRole("button", { name: /贴图/ })).toBeVisible();
    await expect(edgeOverlay.getByRole("button", { name: /复制/ })).toBeVisible();
    await expect(edgeOverlay.locator(".toolbar-close")).toBeVisible();
    await edgeOverlay.locator(".toolbar-close").click();
    await expectCaptureOverlayHidden(electronApp);

    await mainPage.evaluate(() =>
      window.toolbox.invokePlugin("capture", "start", { mode: "repeat" }),
    );
    const repeatOverlay = overlay;
    await expect(repeatOverlay.locator(".annotation-toolbar")).toBeVisible();
    await electronApp.evaluate(({ clipboard }) => clipboard.clear());
    await repeatOverlay.keyboard.press("Enter");
    await expectCaptureOverlayHidden(electronApp);
    expect(
      await electronApp.evaluate(async ({ clipboard }) =>
        clipboard.has("image/png"),
      ),
    ).toBe(true);

    await electronApp.evaluate(({ BrowserWindow }) => {
      const mainWindow = BrowserWindow.getAllWindows().find(
        (window) => !window.webContents.getURL().includes("view="),
      );
      mainWindow?.show();
      mainWindow?.moveTop();
      mainWindow?.focus();
    });
    await mainPage.waitForTimeout(500);
    await mainPage.evaluate(() =>
      window.toolbox.invokePlugin("capture", "start", { mode: "region" }),
    );
    const windowOverlay = overlay;
    await windowOverlay.locator(".capture-overlay").waitFor({ state: "visible" });
    const sessionId =
      (await windowOverlay
        .locator(".capture-overlay")
        .getAttribute("data-session-id")) ?? "";
    const captureSession = await windowOverlay.evaluate(
      (id) =>
        window.toolbox.invokePlugin("capture", "get-session", {
          sessionId: id,
        }),
      sessionId,
    );
    expect(captureSession.windows.length).toBeGreaterThan(0);
    const ownWindow = captureSession.windows.find(
      (window: { title: string }) => window.title === "独去闲工具箱",
    );
    expect(ownWindow).toBeDefined();
    const topWindow = captureSession.windows[0];
    const topCenter = {
      x: topWindow.localBounds.x + topWindow.localBounds.width / 2,
      y: topWindow.localBounds.y + topWindow.localBounds.height / 2,
    };
    await windowOverlay.mouse.move(topCenter.x, topCenter.y);
    await windowOverlay.waitForTimeout(300);
    await windowOverlay.screenshot({ path: "test-results/window-hover.png" });
    await expect(windowOverlay.locator(".window-highlight")).toBeVisible();
    await expect(windowOverlay.locator(".window-highlight span")).toHaveText(
      topWindow.title,
    );
    expect(await windowOverlay.locator(".capture-dim").count()).toBe(0);
    expect(await windowOverlay.locator(".shade").count()).toBe(4);
    await windowOverlay.mouse.click(topCenter.x, topCenter.y);
    await expect(windowOverlay.locator(".annotation-toolbar")).toBeVisible();
    await windowOverlay.locator(".toolbar-close").click();
    await expectCaptureOverlayHidden(electronApp);

    const saveDirectory = join(userData, "saved");
    await mainPage.evaluate(
      (directory) =>
        window.toolbox.invokePlugin("capture", "update-settings", {
          saveDirectory: directory,
        }),
      saveDirectory,
    );
    await mainPage.evaluate(() =>
      window.toolbox.invokePlugin("capture", "start", {
        mode: "fullscreen",
      }),
    );
    const saveOverlay = overlay;
    await expect(saveOverlay.locator(".annotation-toolbar")).toBeVisible();
    await saveOverlay.getByRole("button", { name: /保存/ }).click();
    await expectCaptureOverlayHidden(electronApp);
    expect(existsSync(saveDirectory)).toBe(true);
    expect((await readdir(saveDirectory)).some((name) => name.endsWith(".png"))).toBe(true);

    await mainPage.evaluate(() =>
      window.toolbox.invokePlugin("capture", "start", {
        mode: "fullscreen",
      }),
    );
    const pinOverlay = overlay;
    await expect(pinOverlay.locator(".annotation-toolbar")).toBeVisible();
    const pinWindowPromise = electronApp.waitForEvent("window");
    await pinOverlay.getByRole("button", { name: /贴图/ }).click();
    const pinWindow = await pinWindowPromise;
    await expect(pinWindow.locator(".pin-window img")).toBeVisible();
    await pinWindow.locator('button[title="关闭"]').click();
  } finally {
    await electronApp.close();
    await rm(userData, { recursive: true, force: true });
  }
});

