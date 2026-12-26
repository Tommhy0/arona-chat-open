import { useEffect } from "react";

export const BootLoader = ({ onComplete }: { onComplete: () => void }) => {
  useEffect(() => {
    const timer = window.setTimeout(onComplete, window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 650);
    return () => window.clearTimeout(timer);
  }, [onComplete]);
  return (
    <div className="ba-loader next-loader" role="status" aria-live="polite">
      <div className="next-loader-core" aria-hidden="true">△</div>
      <span className="next-welcome-kicker">SCHALE TERMINAL / 01</span>
      <h1>Connecting…</h1>
      <div className="next-loader-track" aria-hidden="true"><i /></div>
    </div>
  );
};
