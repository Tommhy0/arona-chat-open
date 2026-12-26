import { useEffect, useState } from "react";
import { Clock3 } from "lucide-react";

type BottomDockProps = {
  onNewSession: () => void;
  onToggleSettings: () => void;
  onToggleSidebar: () => void;
  onOpenLibrary: () => void;
  showUsageInfo: boolean;
  usageOpacity: number;
  usageSimpleText: string;
  usageDetailText: string;
  usageCurrencyText: string;
};

const formatTime = (date: Date): string =>
  `${date.getHours().toString().padStart(2, "0")}:${date.getMinutes().toString().padStart(2, "0")}`;

/**
 * Half-raised action dock obeying ba-frontend-style-next navigation.md:
 * - Uses .ba-float-dock[data-ba-dock="actions"] from ba-workspace.css
 * - Original blue-white layered SVG icons protrude above the slanted plate
 * - Action mode: NO persistent yellow selection underline, NO last-click memory
 * - No bottom-right large CTA button (double condition not requested)
 */
export const BottomDock = ({
  onNewSession,
  onToggleSettings,
  onToggleSidebar,
  onOpenLibrary,
  showUsageInfo,
  usageOpacity,
  usageSimpleText,
  usageDetailText,
  usageCurrencyText,
}: BottomDockProps) => {
  const [timeText, setTimeText] = useState(() => formatTime(new Date()));
  const [usageExpanded, setUsageExpanded] = useState(false);

  useEffect(() => {
    const timer = window.setInterval(() => setTimeText(formatTime(new Date())), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const usageVisible = showUsageInfo && usageOpacity > 0.01;

  return (
    <footer className="arona-dock-bar">
      <div className="arona-dock-spacer" aria-hidden="true" />

      <div className="ba-float-dock arona-float-dock" data-ba-dock="actions" role="group" aria-label="快捷入口">
        <button type="button" onClick={onToggleSidebar}>
          <svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">
            <use href="/ba-next/arona-dock-icons.svg#dock-history" />
          </svg>
          <span>会话</span>
        </button>
        <button type="button" onClick={onNewSession}>
          <svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">
            <use href="/ba-next/arona-dock-icons.svg#dock-new" />
          </svg>
          <span>新对话</span>
        </button>
        <button type="button" onClick={onOpenLibrary} aria-haspopup="dialog">
          <svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">
            <use href="/ba-next/arona-dock-icons.svg#dock-library" />
          </svg>
          <span>资料库</span>
        </button>
        <button type="button" onClick={onToggleSettings} aria-haspopup="dialog">
          <svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">
            <use href="/ba-next/arona-dock-icons.svg#dock-settings" />
          </svg>
          <span>设置</span>
        </button>
      </div>

      <div className="arona-dock-meta">
        {usageVisible ? (
          <button
            type="button"
            className="arona-usage-pill"
            onClick={() => setUsageExpanded((v) => !v)}
            title={usageDetailText}
            aria-label={usageExpanded ? usageDetailText : usageSimpleText}
          >
            {usageExpanded ? usageCurrencyText : usageSimpleText}
          </button>
        ) : null}
        <div className="arona-clock-pill" aria-label={`当前时间 ${timeText}`}>
          <Clock3 size={13} aria-hidden="true" />
          <time>{timeText}</time>
        </div>
      </div>
    </footer>
  );
};
