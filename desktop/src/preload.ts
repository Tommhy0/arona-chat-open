import { contextBridge, ipcRenderer } from "electron";

interface DesktopBootstrapConfig {
  apiUrl: string;
  token: string;
  version: string;
  platform: string;
  dataDir: string;
}

const config = ipcRenderer.sendSync("arona:get-bootstrap") as DesktopBootstrapConfig | null;

if (config && config.apiUrl) {
  contextBridge.exposeInMainWorld("__ARONA_DESKTOP__", {
    apiUrl: config.apiUrl,
    token: config.token,
    version: config.version,
    platform: config.platform,
    dataDir: config.dataDir,
    openDataDir: () => ipcRenderer.invoke("arona:open-data-dir"),
  });
}
