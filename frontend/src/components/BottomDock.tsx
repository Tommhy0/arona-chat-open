import { useEffect, useState } from "react";

type BottomDockProps = {
  sidebarOpen: boolean;
  dailyOpen: boolean;
  btwOpen: boolean;
  btwBadgeCount?: number;
  onToggleSidebar: () => void;
  onNewSession: () => void;
  onToggleDaily: () => void;
  onOpenLibrary: () => void;
  onOpenAttachments: () => void;
  onToggleBtw: () => void;
};

function formatClockHHMM(date: Date): string {
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

/**
 * Full-width BA bottom action dock adhering strictly to ba-frontend-style-next:
 * - Spans 100% of viewport width flush with bottom, left, and right window edges
 * - Completely independent of the floating glass sidebar and chat composer
 * - Half-raised action icons (data-ba-dock="actions") protrude above the slanted/textured plate;
 *   NO persistent yellow selection line, NO bottom-right CTA
 * - Live local HH:mm clock anchored at the far right with subtle BA four-motif accent
 */
export const BottomDock = ({
  sidebarOpen,
  dailyOpen,
  btwOpen,
  btwBadgeCount = 0,
  onToggleSidebar,
  onNewSession,
  onToggleDaily,
  onOpenLibrary,
  onOpenAttachments,
  onToggleBtw,
}: BottomDockProps) => {
  const [now, setNow] = useState<Date>(() => new Date());

  useEffect(() => {
    let intervalId: number | null = null;
    const sync = () => setNow(new Date());
    // Align first tick precisely to the next minute boundary, then tick every 15s for rock-solid accuracy
    const msToNextMinute = 60_000 - (Date.now() % 60_000);
    const timeoutId = window.setTimeout(() => {
      sync();
      intervalId = window.setInterval(sync, 15_000);
    }, Math.min(msToNextMinute + 80, 15_000));

    const onVisibility = () => {
      if (!document.hidden) sync();
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      window.clearTimeout(timeoutId);
      if (intervalId !== null) window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  const clockText = formatClockHHMM(now);

  return (
    <footer className="arona-dock-bar" role="contentinfo" aria-label="底部功能栏">
      <div className="arona-dock-bar__inner">
        <div className="arona-dock-spacer" aria-hidden="true" />

        <div className="ba-float-dock arona-float-dock" data-ba-dock="actions" role="group" aria-label="快捷入口">
          <button
            type="button"
            onClick={onToggleSidebar}
            aria-expanded={sidebarOpen}
            aria-controls="chat-history"
            title={sidebarOpen ? "收起历史会话栏" : "展开历史会话栏"}
          >
            <svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">
              <use href="/ba-next/arona-dock-icons.svg#dock-history" />
            </svg>
            <span>会话</span>
          </button>
          <button type="button" onClick={onNewSession} title="开启新对话 (Ctrl/⌘+K)">
            <svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">
              <use href="/ba-next/arona-dock-icons.svg#dock-new" />
            </svg>
            <span>新对话</span>
          </button>
          <button
            type="button"
            className={dailyOpen ? "is-dock-active" : undefined}
            onClick={onToggleDaily}
            aria-pressed={dailyOpen}
            title={dailyOpen ? "返回对话工作区" : "打开日常任务页"}
          >
            <svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">
              <use href="/ba-next/arona-dock-icons.svg#dock-daily" />
            </svg>
            <span>日常</span>
          </button>
          <button
            type="button"
            onClick={onToggleBtw}
            aria-expanded={btwOpen}
            aria-controls="arona-btw-drawer"
            title={btwOpen ? "关闭侧边聊天 (BTW)" : "打开侧边聊天 (BTW)"}
          >
            <svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">
              <use href="/ba-next/arona-dock-icons.svg#dock-btw" />
            </svg>
            <span>
              侧聊
              {btwBadgeCount > 0 ? <em className="arona-dock-count">{btwBadgeCount}</em> : null}
            </span>
          </button>
          <button type="button" onClick={onOpenLibrary} aria-haspopup="dialog" title="管理资料库文件">
            <svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">
              <use href="/ba-next/arona-dock-icons.svg#dock-library" />
            </svg>
            <span>资料库</span>
          </button>
          <button type="button" onClick={onOpenAttachments} aria-haspopup="dialog" title="管理对话附件">
            <svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">
              <use href="/ba-next/arona-dock-icons.svg#dock-attachments" />
            </svg>
            <span>附件</span>
          </button>
        </div>

        <div className="arona-dock-clock-slot" aria-label={`当前本地时间 ${clockText}`}>
          <svg className="ba-motifs arona-dock-motifs" viewBox="0 0 88 18" aria-hidden="true" focusable="false">
            <use href="/ba-next/navigation.svg#motifs" />
          </svg>
          <time className="arona-dock-clock" dateTime={now.toISOString()} data-dock-clock="true">
            {clockText}
          </time>
        </div>
      </div>
    </footer>
  );
};
