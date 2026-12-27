import { useEffect } from "react";

const CALM_BOOT_HOLD_MS = 620;

const waitMs = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

const waitPaintedFrames = () =>
  Promise.race([
    new Promise<void>((resolve) => {
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => resolve());
      });
    }),
    waitMs(160),
  ]);

const waitVisibleBriefly = () => {
  if (typeof document === "undefined" || document.visibilityState === "visible") {
    return Promise.resolve();
  }
  return Promise.race([
    new Promise<void>((resolve) => {
      const onVis = () => {
        if (document.visibilityState === "visible") {
          document.removeEventListener("visibilitychange", onVis);
          resolve();
        }
      };
      document.addEventListener("visibilitychange", onVis);
    }),
    waitMs(450),
  ]);
};

export const BootLoader = ({
  onComplete,
  preload,
}: {
  onComplete: () => void;
  preload?: () => Promise<unknown>;
}) => {
  useEffect(() => {
    let active = true;
    const reduced =
      typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const run = async () => {
      const preloadTask = preload ? preload().catch(() => undefined) : Promise.resolve();
      if (reduced) {
        await preloadTask;
        if (active) onComplete();
        return;
      }
      // Wait for first visible paint, then hold calmly while BA-Motion 1.0.0 textures,
      // fonts, and lazy workspace chunks finish warming up so startup never feels rushed.
      await waitVisibleBriefly();
      await waitPaintedFrames();
      await Promise.all([waitMs(CALM_BOOT_HOLD_MS), preloadTask]);
      if (active) onComplete();
    };

    void run();
    return () => {
      active = false;
    };
  }, [onComplete, preload]);

  return (
    <div className="arona-boot-loader" role="status" aria-live="polite" data-boot-splash="true">
      <div className="arona-boot-card ba-panel">
        <span className="ba-spinner arona-boot-spinner" aria-hidden="true" />
        <p className="ba-eyebrow" style={{ marginBottom: 4 }}>SHITTIM CHEST</p>
        <h1 className="ba-heading" style={{ fontSize: "1.35rem" }}>正在连接什亭之匣…</h1>
      </div>
    </div>
  );
};
