import { useEffect } from "react";

export const BootLoader = ({ onComplete }: { onComplete: () => void }) => {
  useEffect(() => {
    const delay = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 280;
    const timer = window.setTimeout(onComplete, delay);
    return () => window.clearTimeout(timer);
  }, [onComplete]);

  return (
    <div className="arona-boot-loader" role="status" aria-live="polite">
      <div className="arona-boot-card ba-panel">
        <span className="ba-spinner arona-boot-spinner" aria-hidden="true" />
        <p className="ba-eyebrow" style={{ marginBottom: 4 }}>SHITTIM CHEST</p>
        <h1 className="ba-heading" style={{ fontSize: "1.35rem" }}>正在连接什亭之匣…</h1>
      </div>
    </div>
  );
};
