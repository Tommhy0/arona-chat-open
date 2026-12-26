type BottomDockProps = {
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  onNewSession: () => void;
  onOpenLibrary: () => void;
  onOpenAttachments: () => void;
};

/**
 * Half-raised action dock obeying ba-frontend-style-next navigation.md:
 * - Centered .ba-float-dock[data-ba-dock="actions"] from ba-workspace.css
 * - 4 unique high-frequency actions with zero duplication against header/sidebar
 * - Original blue-white layered SVG icons protrude above the slanted plate
 * - Action mode: NO persistent yellow selection underline, NO bottom-right CTA, NO usage pills
 */
export const BottomDock = ({
  sidebarOpen,
  onToggleSidebar,
  onNewSession,
  onOpenLibrary,
  onOpenAttachments,
}: BottomDockProps) => {
  return (
    <footer className="arona-dock-bar">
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
    </footer>
  );
};
