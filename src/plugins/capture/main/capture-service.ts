import {
  clipboard,
  ClipboardItem,
  desktopCapturer,
  nativeImage,
  screen,
} from "electron";
import type {
  BrowserWindow,
  BrowserWindowConstructorOptions,
} from "electron";
import { existsSync } from "node:fs";
import { mkdir, readdir, rm, stat, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import {
  atomicJsonWrite,
  ensureDirectory,
  readJson,
} from "../../../main/fs-utils";
import type { Logger } from "../../../main/logger";
import type { PluginWindowSpec } from "../../../main/plugin/types";
import type { PluginMediaSource } from "../../../main/plugin/types";
import { nextAvailableFilename } from "../shared/filename";
import {
  containsPoint,
  intersectRects,
  localizeRect,
  unionRects,
} from "../shared/geometry";
import type {
  CaptureMode,
  CaptureSession,
  CaptureSettings,
  CommitRequest,
  CommitResult,
  DisplaySnapshot,
  PinInfo,
  Rectangle,
  WindowTarget,
} from "../shared/types";
import {
  findDisplaySource,
  thumbnailSizeForDisplays,
} from "./display-capture";
import { NativeCaptureClient } from "./native-capture";
import { matchNativeMonitors } from "./native-monitor";
import { NativeWindows } from "./native-windows";

interface LastSelectionState {
  displayId: string;
  selection: Rectangle;
}

interface SessionRecord {
  session: CaptureSession;
}

interface ReadyWaiter {
  sessionId: string;
  timer: NodeJS.Timeout;
  resolve: () => void;
  reject: (error: Error) => void;
}

export interface CaptureWindowHost {
  getMain(): BrowserWindow | null;
  create(spec: PluginWindowSpec): Promise<BrowserWindow>;
  close(window: BrowserWindow): void;
  send(window: BrowserWindow, channel: string, payload?: unknown): void;
}

export interface CaptureSettingsProvider {
  get(): CaptureSettings;
}

const READY_TIMEOUT_MS = 2_000;

const OVERLAY_OPTIONS: BrowserWindowConstructorOptions = {
  show: false,
  frame: false,
  transparent: true,
  backgroundColor: "#00000000",
  resizable: false,
  movable: false,
  minimizable: false,
  maximizable: false,
  fullscreenable: false,
  skipTaskbar: true,
  alwaysOnTop: true,
  hasShadow: false,
  roundedCorners: false,
  enableLargerThanScreen: true,
};

export class CaptureService {
  private readonly sessions = new Map<string, SessionRecord>();
  private readonly nativeWindows = new NativeWindows();
  private readonly statePath: string;
  private readonly intentionalOverlayCloses =
    new WeakSet<BrowserWindow>();
  private overlay: BrowserWindow | null = null;
  private overlayCreation: Promise<BrowserWindow> | null = null;
  private activeSessionId: string | null = null;
  private readyWaiter: ReadyWaiter | null = null;
  private disposed = false;
  private readonly nativeCapture: NativeCaptureClient;

  constructor(
    private readonly windows: CaptureWindowHost,
    private readonly settings: CaptureSettingsProvider,
    private readonly userDataPath: string,
    private readonly pinsRoot: string,
    private readonly onPin: (pin: PinInfo) => Promise<PinInfo>,
    private readonly sessionMedia: PluginMediaSource,
    private readonly pinMedia: PluginMediaSource,
    private readonly logger: Logger,
  ) {
    this.statePath = join(userDataPath, "capture-state.json");
    this.nativeCapture = new NativeCaptureClient(logger.child("native"));
  }

  async initialize(): Promise<void> {
    this.nativeCapture.start();
    const sessionsRoot = join(this.userDataPath, "sessions");
    await ensureDirectory(sessionsRoot);
    await rm(this.pinsRoot, { recursive: true, force: true });
    await ensureDirectory(this.pinsRoot);
    const entries = await readdir(sessionsRoot, { withFileTypes: true });
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    await Promise.all(
      entries
        .filter((entry) => entry.isDirectory())
        .map(async (entry) => {
          const path = join(sessionsRoot, entry.name);
          try {
            const info = await stat(path);
            if (info.mtimeMs < cutoff) {
              await rm(path, { recursive: true, force: true });
            }
          } catch {
            // A concurrent cleanup or manual deletion is harmless here.
          }
        }),
    );
    try {
      await this.ensureOverlay();
    } catch (error) {
      this.logger.warn("截图覆盖层预热失败", { error });
    }
  }

  currentSessionId(): string | null {
    return this.activeSessionId;
  }

  async start(mode: CaptureMode): Promise<void> {
    if (this.activeSessionId || this.sessions.size > 0) {
      throw new Error("已有截图正在进行");
    }

    const sessionId = randomUUID();
    const startedAt = performance.now();
    this.activeSessionId = sessionId;
    this.logger.info("开始截图", { mode, sessionId });

    try {
      const [captureResult, overlayResult] = await Promise.allSettled([
        this.captureSession(mode, sessionId, startedAt),
        this.ensureOverlay(),
      ]);
      if (captureResult.status === "rejected") {
        throw captureResult.reason;
      }
      if (overlayResult.status === "rejected") {
        throw overlayResult.reason;
      }

      const session = captureResult.value;
      const record: SessionRecord = { session };
      this.sessions.set(sessionId, record);
      this.activeSessionId = sessionId;
      await this.presentOverlay(overlayResult.value, session, startedAt);
    } catch (error) {
      this.sessionMedia.removeRecord(sessionId);
      this.clearReadyWaiter();
      this.hideOverlay();
      if (this.activeSessionId === sessionId) {
        this.activeSessionId = null;
      }
      this.sessions.delete(sessionId);
      this.logger.error("截图启动失败", { mode, sessionId, error });
      throw error;
    }
  }

  markRendererReady(sessionId: string): void {
    const waiter = this.readyWaiter;
    if (!waiter || waiter.sessionId !== sessionId) {
      return;
    }
    this.readyWaiter = null;
    clearTimeout(waiter.timer);
    waiter.resolve();
  }

  private async captureSession(
    mode: CaptureMode,
    sessionId: string,
    startedAt: number,
  ): Promise<CaptureSession> {
    const displays = screen.getAllDisplays();
    if (displays.length === 0) {
      throw new Error("未找到可截图的显示器");
    }
    const virtualBounds = unionRects(displays.map((display) => display.bounds));
    const {
      capturedDisplays,
      backend,
      sourcesDurationMs,
      encodingDurationMs,
    } = await this.captureDisplays(sessionId, displays, virtualBounds);

    const windowsStartedAt = performance.now();
    const windows = this.readWindows(virtualBounds);
    const windowsDurationMs = Math.round(
      performance.now() - windowsStartedAt,
    );
    const mainTitle = this.windows.getMain()?.getTitle();
    this.logger.info("截图窗口候选已生成", {
      windowCount: windows.length,
      ownWindowIncluded: mainTitle
        ? windows.some((window) => window.title === mainTitle)
        : false,
    });
    const cursorPoint = screen.getCursorScreenPoint();
    const cursorVisible = this.nativeWindows.cursorVisible();
    const settings = this.settings.get();
    const initialSelection =
      mode === "repeat"
        ? await this.repeatSelectionForDisplays(capturedDisplays, virtualBounds)
        : this.initialSelectionForMode(
            mode,
            capturedDisplays,
            cursorPoint,
            virtualBounds,
          );
    const session: CaptureSession = {
      id: sessionId,
      createdAt: new Date().toISOString(),
      mode,
      virtualBounds,
      displays: capturedDisplays,
      windows,
      cursor: {
        x: cursorPoint.x - virtualBounds.x,
        y: cursorPoint.y - virtualBounds.y,
        visible: cursorVisible,
      },
      initialSelection,
      autoCopy: settings.autoCopy && initialSelection === null,
      captureCursor: settings.captureCursor,
      primaryScaleFactor: screen.getPrimaryDisplay().scaleFactor,
    };
    this.logger.info("截图快照完成", {
      sessionId,
      displayCount: capturedDisplays.length,
      backend,
      durationMs: Math.round(performance.now() - startedAt),
      sourcesDurationMs,
      encodingDurationMs,
      windowsDurationMs,
    });
    return session;
  }

  private async captureDisplays(
    sessionId: string,
    displays: Electron.Display[],
    virtualBounds: Rectangle,
  ): Promise<{
    capturedDisplays: DisplaySnapshot[];
    backend: "wgc" | "wgc+gdi" | "gdi" | "electron";
    sourcesDurationMs: number;
    encodingDurationMs: number;
  }> {
    const nativeStartedAt = performance.now();
    try {
      const nativeImages = await this.nativeCapture.capture();
      const sourcesDurationMs = Math.round(
        performance.now() - nativeStartedAt,
      );
      const physicalDisplays = displays.map((display) => ({
        ...display,
        bounds: screen.dipToScreenRect(null, display.bounds),
      }));
      const matches = matchNativeMonitors(physicalDisplays, nativeImages);
      const encodingStartedAt = performance.now();
      const capturedDisplays = matches.map(({ display, image }, index) => {
        const bitmap = nativeImage.createFromBitmap(image.data, {
          width: image.width,
          height: image.height,
        });
        if (bitmap.isEmpty()) {
          throw new Error(`无法读取显示器 ${index + 1} 的原生截图`);
        }
        const fileName = `display-${index}.png`;
        this.sessionMedia.put(
          sessionId,
          fileName,
          bitmap.toPNG(),
          "image/png",
        );
        return {
          id: String(display.id),
          label: display.label || `显示器 ${index + 1}`,
          globalBounds: { ...display.bounds },
          localBounds: localizeRect(display.bounds, virtualBounds),
          scaleFactor: display.scaleFactor,
          pixelWidth: image.width,
          pixelHeight: image.height,
          imageUrl: this.sessionMedia.url(sessionId, fileName),
        };
      });
      return {
        capturedDisplays,
        backend:
          nativeImages.every((image) => image.backend === "gdi")
            ? "gdi"
            : nativeImages.some((image) => image.backend === "gdi")
              ? "wgc+gdi"
              : "wgc",
        sourcesDurationMs,
        encodingDurationMs: Math.round(
          performance.now() - encodingStartedAt,
        ),
      };
    } catch (error) {
      this.sessionMedia.removeRecord(sessionId);
      this.logger.warn("原生截图失败，回退 Electron 抓屏", { error });
    }

    const fallbackStartedAt = performance.now();
    const sources = await desktopCapturer.getSources({
      types: ["screen"],
      thumbnailSize: thumbnailSizeForDisplays(displays),
    });
    const sourcesDurationMs = Math.round(
      performance.now() - fallbackStartedAt,
    );
    const encodingStartedAt = performance.now();
    const capturedDisplays = displays.map((display, index) => {
      const source = findDisplaySource(sources, String(display.id), index);
      if (!source || source.thumbnail.isEmpty()) {
        throw new Error(`无法捕获显示器 ${index + 1}`);
      }
      const imageSize = source.thumbnail.getSize();
      const fileName = `display-${index}.png`;
      this.sessionMedia.put(
        sessionId,
        fileName,
        source.thumbnail.toPNG(),
        "image/png",
      );
      return {
        id: String(display.id),
        label: display.label || `显示器 ${index + 1}`,
        globalBounds: { ...display.bounds },
        localBounds: localizeRect(display.bounds, virtualBounds),
        scaleFactor: display.scaleFactor,
        pixelWidth: imageSize.width,
        pixelHeight: imageSize.height,
        imageUrl: this.sessionMedia.url(sessionId, fileName),
      };
    });
    return {
      capturedDisplays,
      backend: "electron",
      sourcesDurationMs,
      encodingDurationMs: Math.round(
        performance.now() - encodingStartedAt,
      ),
    };
  }

  private async presentOverlay(
    initialOverlay: BrowserWindow,
    session: CaptureSession,
    startedAt: number,
  ): Promise<void> {
    let overlay = initialOverlay;
    try {
      await this.prepareOverlay(overlay, session, true);
    } catch (error) {
      this.logger.warn("复用截图覆盖层失败，正在重建", { error });
      this.closeOverlayWindow(overlay);
      overlay = await this.createOverlay(session.id);
      try {
        await this.prepareOverlay(overlay, session, false);
      } catch (fallbackError) {
        this.closeOverlayWindow(overlay);
        throw fallbackError;
      }
    }

    if (
      this.disposed ||
      this.activeSessionId !== session.id ||
      overlay.isDestroyed()
    ) {
      throw new Error("截图覆盖层已关闭");
    }
    this.overlay = overlay;
    this.showOverlay(overlay, session.virtualBounds);
    this.logger.info("截图覆盖层已显示", {
      sessionId: session.id,
      durationMs: Math.round(performance.now() - startedAt),
    });
  }

  private async prepareOverlay(
    overlay: BrowserWindow,
    session: CaptureSession,
    announce: boolean,
  ): Promise<void> {
    if (overlay.isDestroyed()) {
      throw new Error("截图覆盖层不可用");
    }
    this.overlay = overlay;
    this.placeOverlay(overlay, session.virtualBounds);
    const readyStartedAt = performance.now();
    const ready = this.waitForRendererReady(session.id);
    try {
      if (announce) {
        this.windows.send(overlay, "session-ready", {
          sessionId: session.id,
        });
      }
      await ready;
      this.logger.info("截图覆盖层已就绪", {
        sessionId: session.id,
        durationMs: Math.round(performance.now() - readyStartedAt),
      });
    } catch (error) {
      this.clearReadyWaiter();
      throw error;
    }
  }

  private waitForRendererReady(sessionId: string): Promise<void> {
    this.clearReadyWaiter();
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.readyWaiter?.sessionId !== sessionId) {
          return;
        }
        this.readyWaiter = null;
        reject(new Error("截图覆盖层响应超时"));
      }, READY_TIMEOUT_MS);
      this.readyWaiter = {
        sessionId,
        timer,
        resolve,
        reject,
      };
    });
  }

  private clearReadyWaiter(): void {
    const waiter = this.readyWaiter;
    if (!waiter) {
      return;
    }
    this.readyWaiter = null;
    clearTimeout(waiter.timer);
    waiter.reject(new Error("截图会话已取消"));
  }

  private async ensureOverlay(): Promise<BrowserWindow> {
    if (this.disposed) {
      throw new Error("截图插件已停止");
    }
    if (this.overlay && !this.overlay.isDestroyed()) {
      return this.overlay;
    }
    if (this.overlayCreation) {
      return this.overlayCreation;
    }

    const creation = this.createOverlay();
    this.overlayCreation = creation;
    try {
      return await creation;
    } finally {
      if (this.overlayCreation === creation) {
        this.overlayCreation = null;
      }
    }
  }

  private async createOverlay(sessionId?: string): Promise<BrowserWindow> {
    let created: BrowserWindow | null = null;
    created = await this.windows.create({
      role: "overlay",
      view: "capture",
      params: sessionId ? { sessionId } : {},
      show: false,
      options: OVERLAY_OPTIONS,
      onClosed: () => {
        const overlay = created;
        if (!overlay) {
          return;
        }
        if (this.overlay === overlay) {
          this.overlay = null;
        }
        if (
          !this.disposed &&
          !this.intentionalOverlayCloses.has(overlay) &&
          this.activeSessionId
        ) {
          const sessionIdToCancel = this.activeSessionId;
          this.logger.warn("截图覆盖层意外关闭", {
            sessionId: sessionIdToCancel,
          });
          void this.cancel(sessionIdToCancel);
        }
      },
    });
    this.overlay = created;
    if (this.disposed && !created.isDestroyed()) {
      this.intentionalOverlayCloses.add(created);
      this.windows.close(created);
      throw new Error("截图插件已停止");
    }
    return created;
  }

  private closeOverlayWindow(overlay: BrowserWindow): void {
    if (overlay.isDestroyed()) {
      return;
    }
    this.intentionalOverlayCloses.add(overlay);
    if (this.overlay === overlay) {
      this.overlay = null;
    }
    this.windows.close(overlay);
  }

  private placeOverlay(overlay: BrowserWindow, bounds: Rectangle): void {
    if (overlay.isDestroyed()) {
      return;
    }
    overlay.setBounds({
      x: Math.round(bounds.x),
      y: Math.round(bounds.y),
      width: Math.round(bounds.width),
      height: Math.round(bounds.height),
    });
  }

  private showOverlay(overlay: BrowserWindow, bounds: Rectangle): void {
    this.placeOverlay(overlay, bounds);
    overlay.setAlwaysOnTop(true, "screen-saver");
    overlay.show();
    overlay.focus();
  }

  getSession(sessionId: string): CaptureSession {
    const record = this.sessions.get(sessionId);
    if (!record) {
      throw new Error("截图会话不存在或已结束");
    }
    return structuredClone(record.session);
  }

  async commit(request: CommitRequest): Promise<CommitResult> {
    const record = this.sessions.get(request.sessionId);
    if (!record) {
      throw new Error("截图会话不存在或已结束");
    }
    validateCommitRequest(request);

    const finalBuffer = Buffer.from(request.finalImage);
    const originalBuffer = Buffer.from(request.originalImage);
    const finalImage = nativeImage.createFromBuffer(finalBuffer);
    if (finalImage.isEmpty()) {
      throw new Error("截图内容无效");
    }

    const createdAt = new Date();
    const settings = this.settings.get();
    this.logger.info("提交截图", {
      sessionId: request.sessionId,
      operation: request.operation,
      width: request.width,
      height: request.height,
    });
    let savedPath: string | undefined;
    let pinId: string | undefined;
    let pinDirectory: string | undefined;
    if (request.operation === "save") {
      savedPath = await this.reserveSavePath(settings, createdAt);
    }

    try {
      if (request.operation === "copy") {
        await clipboard.write([
          new ClipboardItem({
            "image/png": new Blob([finalBuffer], { type: "image/png" }),
          }),
        ]);
      } else if (request.operation === "copy-original") {
        if (nativeImage.createFromBuffer(originalBuffer).isEmpty()) {
          throw new Error("原始截图内容无效");
        }
        await clipboard.write([
          new ClipboardItem({
            "image/png": new Blob([originalBuffer], { type: "image/png" }),
          }),
        ]);
      } else if (request.operation === "save") {
        await ensureDirectory(settings.saveDirectory);
        if (!savedPath) {
          throw new Error("无法生成保存路径");
        }
        await writeFile(savedPath, finalBuffer);
      } else if (request.operation === "pin") {
        const nextPinId = randomUUID();
        pinDirectory = join(this.pinsRoot, nextPinId);
        await ensureDirectory(pinDirectory);
        const imagePath = join(pinDirectory, "final.png");
        await writeFile(imagePath, finalBuffer);
        const pin = await this.onPin({
          id: nextPinId,
          imagePath,
          imageUrl: this.pinMedia.url(nextPinId, "final.png"),
          width: request.width,
          height: request.height,
        });
        pinId = pin.id;
      }
    } catch (error) {
      if (pinDirectory) {
        await rm(pinDirectory, { recursive: true, force: true });
      }
      if (savedPath && existsSync(savedPath)) {
        await rm(savedPath, { force: true });
      }
      this.logger.error("截图处理失败", {
        sessionId: request.sessionId,
        operation: request.operation,
        error,
      });
      throw error;
    }

    await this.rememberSelection(record.session, request.selection);
    await this.finishSession(request.sessionId);
    this.logger.info("截图处理完成", {
      sessionId: request.sessionId,
      operation: request.operation,
      saved: Boolean(savedPath),
      pinned: Boolean(pinId),
    });
    return {
      operation: request.operation,
      savedPath,
      pinId,
    };
  }

  async cancel(sessionId: string): Promise<void> {
    const record = this.sessions.get(sessionId);
    if (!record) {
      if (this.activeSessionId === sessionId) {
        this.activeSessionId = null;
      }
      this.sessionMedia.removeRecord(sessionId);
      this.hideOverlay();
      this.clearReadyWaiter();
      return;
    }
    this.logger.info("取消截图", { sessionId });
    this.hideOverlay();
    this.clearReadyWaiter();
    this.sessions.delete(sessionId);
    if (this.activeSessionId === sessionId) {
      this.activeSessionId = null;
    }
    this.sessionMedia.removeRecord(sessionId);
  }

  async dispose(): Promise<void> {
    this.disposed = true;
    this.nativeCapture.stop();
    this.clearReadyWaiter();
    const sessionIds = [
      ...new Set([
        ...this.sessions.keys(),
        ...(this.activeSessionId ? [this.activeSessionId] : []),
      ]),
    ];
    await Promise.all(sessionIds.map((sessionId) => this.cancel(sessionId)));
    this.activeSessionId = null;
    if (this.overlay) {
      this.closeOverlayWindow(this.overlay);
    }
    this.overlay = null;
  }

  private hideOverlay(): void {
    if (this.overlay && !this.overlay.isDestroyed()) {
      this.overlay.hide();
    }
  }

  private readWindows(virtualBounds: Rectangle): WindowTarget[] {
    return this.nativeWindows
      .listTopLevelWindows({ includeCurrentProcess: true })
      .filter((window) => intersectRects(window.globalBounds, virtualBounds))
      .map((window) => ({
        ...window,
        localBounds: localizeRect(window.globalBounds, virtualBounds),
      }));
  }

  private initialSelectionForMode(
    mode: CaptureMode,
    displays: DisplaySnapshot[],
    cursorPoint: { x: number; y: number },
    virtualBounds: Rectangle,
  ): Rectangle | null {
    if (mode === "fullscreen") {
      const cursorDisplay = screen.getDisplayNearestPoint(cursorPoint);
      const captured = displays.find(
        (display) => display.id === String(cursorDisplay.id),
      );
      return captured
        ? { ...captured.localBounds }
        : localizeRect(cursorDisplay.bounds, virtualBounds);
    }
    return null;
  }

  private async repeatSelectionForDisplays(
    displays: DisplaySnapshot[],
    virtualBounds: Rectangle,
  ): Promise<Rectangle | null> {
    const state = await this.readLastSelection();
    if (!state) {
      return null;
    }
    const display = displays.find((candidate) => candidate.id === state.displayId);
    if (!display) {
      return null;
    }
    const selection = {
      x: display.globalBounds.x + state.selection.x,
      y: display.globalBounds.y + state.selection.y,
      width: state.selection.width,
      height: state.selection.height,
    };
    const clamped = intersectRects(selection, display.globalBounds);
    return clamped ? localizeRect(clamped, virtualBounds) : null;
  }

  async startRepeat(): Promise<void> {
    await this.start("repeat");
  }

  private async rememberSelection(
    session: CaptureSession,
    selection: Rectangle,
  ): Promise<void> {
    const globalSelection = {
      x: session.virtualBounds.x + selection.x,
      y: session.virtualBounds.y + selection.y,
      width: selection.width,
      height: selection.height,
    };
    const center = {
      x: globalSelection.x + globalSelection.width / 2,
      y: globalSelection.y + globalSelection.height / 2,
    };
    const display =
      session.displays.find((candidate) =>
        containsPoint(candidate.globalBounds, center),
      ) ?? session.displays[0];
    if (!display) {
      return;
    }
    const state: LastSelectionState = {
      displayId: display.id,
      selection: {
        x: globalSelection.x - display.globalBounds.x,
        y: globalSelection.y - display.globalBounds.y,
        width: globalSelection.width,
        height: globalSelection.height,
      },
    };
    await atomicJsonWrite(this.statePath, state);
  }

  private async readLastSelection(): Promise<LastSelectionState | null> {
    try {
      const state = await readJson<LastSelectionState>(this.statePath);
      return state &&
        typeof state.displayId === "string" &&
        state.selection &&
        state.selection.width > 0 &&
        state.selection.height > 0
        ? state
        : null;
    } catch {
      return null;
    }
  }

  private async reserveSavePath(
    settings: CaptureSettings,
    createdAt: Date,
  ): Promise<string> {
    await mkdir(settings.saveDirectory, { recursive: true });
    const pad = (value: number) => String(value).padStart(2, "0");
    const baseName = `${createdAt.getFullYear()}-${pad(
      createdAt.getMonth() + 1,
    )}-${pad(createdAt.getDate())}_${pad(createdAt.getHours())}-${pad(
      createdAt.getMinutes(),
    )}-${pad(createdAt.getSeconds())}`;
    return nextAvailableFilename(
      settings.saveDirectory,
      baseName,
      ".png",
      existsSync,
    );
  }

  private async finishSession(sessionId: string): Promise<void> {
    const record = this.sessions.get(sessionId);
    if (!record) {
      return;
    }
    this.hideOverlay();
    this.clearReadyWaiter();
    this.sessions.delete(sessionId);
    if (this.activeSessionId === sessionId) {
      this.activeSessionId = null;
    }
    this.sessionMedia.removeRecord(sessionId);
  }
}

function validateCommitRequest(request: CommitRequest): void {
  if (
    !request.selection ||
    request.selection.width <= 0 ||
    request.selection.height <= 0
  ) {
    throw new Error("截图选区无效");
  }
  if (
    !Number.isFinite(request.width) ||
    !Number.isFinite(request.height) ||
    request.width <= 0 ||
    request.height <= 0 ||
    request.width > 20_000 ||
    request.height > 20_000
  ) {
    throw new Error("截图尺寸超出允许范围");
  }
  if (
    request.finalImage.byteLength === 0 ||
    request.originalImage.byteLength === 0 ||
    request.finalImage.byteLength > 100 * 1024 * 1024 ||
    request.originalImage.byteLength > 100 * 1024 * 1024
  ) {
    throw new Error("截图数据为空或过大");
  }
}
