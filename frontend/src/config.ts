export interface DesktopBridge {
  apiUrl: string;
  token: string;
  version: string;
  platform: string;
  dataDir: string;
  openDataDir?: () => Promise<void>;
}

declare global {
  interface Window {
    __ARONA_DESKTOP__?: DesktopBridge;
  }
}

const desktopBridge = typeof window !== "undefined" ? window.__ARONA_DESKTOP__ : undefined;

export const IS_DESKTOP_APP = Boolean(desktopBridge?.apiUrl);

export const DESKTOP_TOKEN = desktopBridge?.token || "";

export const DESKTOP_DATA_DIR = desktopBridge?.dataDir || "";

export const DESKTOP_VERSION = desktopBridge?.version || "";

export const openDesktopDataDir = async (): Promise<void> => {
  if (desktopBridge?.openDataDir) {
    await desktopBridge.openDataDir();
  }
};

export const API_URL =
  desktopBridge?.apiUrl ||
  (typeof import.meta !== "undefined" && import.meta.env ? import.meta.env.VITE_API_URL : undefined) ||
  "http://localhost:8787";

export const BUILD_HASH =
  (typeof import.meta !== "undefined" && import.meta.env ? import.meta.env.VITE_BUILD_HASH?.trim() : undefined) ||
  (desktopBridge?.version ? `desktop-v${desktopBridge.version}` : "unknown");

export const BUILD_TIME =
  (typeof import.meta !== "undefined" && import.meta.env ? import.meta.env.VITE_BUILD_TIME?.trim() : undefined) || "";

export const CLERK_PUBLISHABLE_KEY = IS_DESKTOP_APP
  ? ""
  : (typeof import.meta !== "undefined" && import.meta.env ? import.meta.env.VITE_CLERK_PUBLISHABLE_KEY : undefined) ||
    "";

export const IS_CLERK_AVAILABLE = Boolean(CLERK_PUBLISHABLE_KEY);

export const PREVIEW_PASSWORD = IS_DESKTOP_APP
  ? ""
  : (typeof import.meta !== "undefined" && import.meta.env ? import.meta.env.VITE_PREVIEW_PASSWORD?.trim() : undefined) ||
    "";

export const isPreviewAvailable = (): boolean => Boolean(PREVIEW_PASSWORD);

export const YEARCAKES_ACCOUNT_URL =
  (typeof import.meta !== "undefined" && import.meta.env ? import.meta.env.VITE_YEARCAKES_ACCOUNT_URL : undefined) || "";

export const CLERK_USER_PROFILE_URL =
  (typeof import.meta !== "undefined" && import.meta.env ? import.meta.env.VITE_CLERK_USER_PROFILE_URL : undefined) ||
  "";

export const ACCOUNT_OR_PROFILE_URL = IS_DESKTOP_APP ? "" : YEARCAKES_ACCOUNT_URL || CLERK_USER_PROFILE_URL;
