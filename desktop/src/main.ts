import { app, BrowserWindow, ipcMain, Menu, safeStorage, shell } from "electron";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { startLocalServer, type LocalServerHandle, type SecretCodec } from "./local-server";

const isSmokeCheck = process.argv.includes("--smoke-check");
let mainWindow: BrowserWindow | null = null;
let localServer: LocalServerHandle | null = null;

interface WindowBounds {
  width: number;
  height: number;
  x?: number;
  y?: number;
  maximized?: boolean;
}

function getWindowStatePath(): string {
  return path.join(app.getPath("userData"), "window-state.json");
}

function loadWindowBounds(): WindowBounds {
  try {
    const raw = fs.readFileSync(getWindowStatePath(), "utf8");
    const parsed = JSON.parse(raw) as Partial<WindowBounds>;
    return {
      width: Math.max(420, Number(parsed.width) || 1280),
      height: Math.max(600, Number(parsed.height) || 840),
      ...(Number.isFinite(parsed.x) ? { x: Number(parsed.x) } : {}),
      ...(Number.isFinite(parsed.y) ? { y: Number(parsed.y) } : {}),
      maximized: Boolean(parsed.maximized),
    };
  } catch {
    return { width: 1280, height: 840 };
  }
}

function saveWindowBounds(win: BrowserWindow): void {
  try {
    const maximized = win.isMaximized();
    const bounds = win.getNormalBounds();
    fs.writeFileSync(
      getWindowStatePath(),
      JSON.stringify({ width: bounds.width, height: bounds.height, x: bounds.x, y: bounds.y, maximized }, null, 2),
      "utf8",
    );
  } catch {
    /* non-fatal */
  }
}

function resolveFrontendDir(): string {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, "frontend");
  }
  return path.resolve(__dirname, "../../frontend/dist");
}

function resolveIconPath(): string | undefined {
  const candidates = [
    path.join(process.resourcesPath, "icon.ico"),
    path.resolve(__dirname, "../build/icon.ico"),
  ];
  return candidates.find((p) => fs.existsSync(p));
}

function createElectronSecretCodec(): SecretCodec {
  const available = typeof safeStorage?.isEncryptionAvailable === "function" && safeStorage.isEncryptionAvailable();
  return {
    isStrong: available,
    encrypt: (plain: string) => {
      if (!plain) return "";
      if (available) {
        return `dpapi:${safeStorage.encryptString(plain).toString("base64")}`;
      }
      return `b64:${Buffer.from(plain, "utf8").toString("base64")}`;
    },
    decrypt: (cipher: string) => {
      if (!cipher) return "";
      if (cipher.startsWith("dpapi:") && available) {
        try {
          return safeStorage.decryptString(Buffer.from(cipher.slice(6), "base64"));
        } catch {
          return "";
        }
      }
      if (cipher.startsWith("b64:")) {
        return Buffer.from(cipher.slice(4), "base64").toString("utf8");
      }
      return cipher;
    },
  };
}

function buildAppMenu(dataDir: string) {
  const template: Electron.MenuItemConstructorOptions[] = [
    {
      label: "文件",
      submenu: [
        {
          label: "打开本地数据目录",
          click: () => void shell.openPath(dataDir),
        },
        { type: "separator" },
        { role: "quit", label: "退出 Arona Chat" },
      ],
    },
    {
      label: "编辑",
      submenu: [
        { role: "undo", label: "撤销" },
        { role: "redo", label: "重做" },
        { type: "separator" },
        { role: "cut", label: "剪切" },
        { role: "copy", label: "复制" },
        { role: "paste", label: "粘贴" },
        { role: "selectAll", label: "全选" },
      ],
    },
    {
      label: "视图",
      submenu: [
        { role: "reload", label: "刷新界面" },
        { role: "togglefullscreen", label: "切换全屏" },
        { type: "separator" },
        { role: "zoomIn", label: "放大" },
        { role: "zoomOut", label: "缩小" },
        { role: "resetZoom", label: "重置缩放" },
        { type: "separator" },
        { role: "toggleDevTools", label: "开发者工具" },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

const gotSingleLock = isSmokeCheck ? true : app.requestSingleInstanceLock();
if (!gotSingleLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    const dataDir = isSmokeCheck
      ? path.join(app.getPath("temp"), `arona-chat-smoke-${Date.now()}`)
      : app.getPath("userData");
    const frontendDir = resolveFrontendDir();
    const authToken = crypto.randomBytes(32).toString("hex");
    const version = app.getVersion();

    localServer = await startLocalServer({
      dataDir,
      frontendDir,
      authToken,
      version,
      secretCodec: createElectronSecretCodec(),
    });

    ipcMain.on("arona:get-bootstrap", (event) => {
      event.returnValue = {
        apiUrl: localServer!.url,
        token: authToken,
        version,
        platform: process.platform,
        dataDir,
      };
    });

    ipcMain.handle("arona:open-data-dir", async () => {
      await shell.openPath(dataDir);
    });

    buildAppMenu(dataDir);

    const bounds = loadWindowBounds();
    mainWindow = new BrowserWindow({
      width: bounds.width,
      height: bounds.height,
      x: bounds.x,
      y: bounds.y,
      minWidth: 420,
      minHeight: 600,
      title: "Arona Chat",
      icon: resolveIconPath(),
      backgroundColor: "#eaf4fb",
      autoHideMenuBar: true,
      show: false,
      webPreferences: {
        preload: path.join(__dirname, "preload.cjs"),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });

    if (!isSmokeCheck) {
      mainWindow.once("ready-to-show", () => {
        if (!mainWindow || mainWindow.isDestroyed()) return;
        if (bounds.maximized) {
          mainWindow.maximize();
        }
        mainWindow.show();
      });
    }

    mainWindow.webContents.setWindowOpenHandler(({ url }) => {
      if (url.startsWith("http://") || url.startsWith("https://")) {
        void shell.openExternal(url);
      }
      return { action: "deny" };
    });

    mainWindow.on("close", () => {
      if (mainWindow && !isSmokeCheck) {
        saveWindowBounds(mainWindow);
      }
    });

    mainWindow.on("closed", () => {
      mainWindow = null;
    });

    await mainWindow.loadURL(localServer.url);

    if (isSmokeCheck) {
      const deadline = Date.now() + 8000;
      let summary: Record<string, unknown> | null = null;
      while (Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 250));
        summary = await mainWindow.webContents.executeJavaScript(`(() => {
          const logo = document.querySelector('img[data-ba-brand-logo="true"]');
          const quick = document.querySelector('.ba-quick');
          const dock = document.querySelector('.ba-float-dock[data-ba-dock="actions"]');
          const composer = document.querySelector('.arona-composer');
          const curtain = document.querySelector('.arona-motion-curtain');
          return {
            title: document.title,
            hasDesktopBridge: Boolean(window.__ARONA_DESKTOP__?.apiUrl),
            motionVersion: window.BAMotion?.VERSION || null,
            logoLoaded: Boolean(logo && logo.naturalWidth > 200),
            hasQuick: Boolean(quick),
            hasDock: Boolean(dock),
            hasComposer: Boolean(composer),
            curtainActive: Boolean(curtain),
            bodyPreview: (document.body.innerText || '').slice(0, 140),
          };
        })()`);
        if (summary && summary.hasComposer && !summary.curtainActive) {
          break;
        }
      }
      console.log("ARONA_SMOKE_OK:" + JSON.stringify(summary));
      fs.rmSync(dataDir, { recursive: true, force: true });
      app.quit();
    }
  });

  app.on("window-all-closed", () => {
    void (async () => {
      if (localServer) {
        await localServer.close();
        localServer = null;
      }
      app.quit();
    })();
  });
}
