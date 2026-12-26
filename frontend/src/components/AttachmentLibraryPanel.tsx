import { useState } from "react";
import { Download, ExternalLink, RefreshCw, Trash2 } from "lucide-react";
import type { AttachmentLibraryItem } from "../store/useStore";
import { BaConfirmDialog, BaDialog } from "./BaDialog";

type AttachmentLibraryPanelProps = {
  open: boolean;
  loading: boolean;
  attachments: AttachmentLibraryItem[];
  onClose: () => void;
  onRefresh: () => Promise<void>;
  onDeleteAttachment: (attachmentId: string) => Promise<void>;
};

const formatTime = (value: number): string => {
  const timestamp = Number(value);
  if (!Number.isFinite(timestamp) || timestamp <= 0) return "未知时间";
  return new Date(timestamp).toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
};

const formatSize = (size: number): string => {
  const value = Math.max(0, Number(size) || 0);
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
};

export const AttachmentLibraryPanel = ({
  open,
  loading,
  attachments,
  onClose,
  onRefresh,
  onDeleteAttachment,
}: AttachmentLibraryPanelProps) => {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<AttachmentLibraryItem | null>(null);

  return (
    <>
      <BaDialog
        open={open}
        title="对话附件"
        subtitle="各历史会话中上传的图片与文件"
        wide
        closeLabel="关闭附件管理"
        onClose={onClose}
        footer={
          <>
            <button
              type="button"
              className="ba-button ba-button--secondary"
              disabled={loading}
              onClick={() => void onRefresh()}
            >
              <RefreshCw size={15} aria-hidden="true" />
              <span>刷新列表</span>
            </button>
            <button type="button" className="ba-button ba-button--accent" onClick={onClose}>
              完成
            </button>
          </>
        }
      >
        {attachments.length === 0 ? (
          <div className="ba-content-empty">
            {loading ? "正在加载附件列表…" : "暂未上传任何对话附件。"}
          </div>
        ) : (
          <ul className="ba-content-list">
            {attachments.map((att, idx) => {
              const deleting = busyId === att.id;
              return (
                <li key={att.id} className="ba-content-row ba-content-row--accent">
                  <span className="ba-content-row__code">{String(idx + 1).padStart(2, "0")}</span>
                  <div className="ba-content-row__body">
                    <h3 title={att.file_name}>{att.file_name}</h3>
                    <p>
                      {att.mime_type} · {formatSize(att.size)} · {formatTime(att.created_at)}
                    </p>
                  </div>
                  <div className="arona-row-actions">
                    <a
                      href={att.url}
                      target="_blank"
                      rel="noreferrer"
                      className="ba-button ba-button--secondary ba-button--flat ba-button--sm"
                    >
                      <ExternalLink size={14} aria-hidden="true" />
                      <span>预览</span>
                    </a>
                    <a
                      href={att.url}
                      download={att.file_name}
                      className="ba-button ba-button--white ba-button--flat ba-button--sm"
                    >
                      <Download size={14} aria-hidden="true" />
                      <span>下载</span>
                    </a>
                    <button
                      type="button"
                      className="ba-button ba-button--outline ba-button--sm arona-btn-warn"
                      disabled={deleting}
                      onClick={() => setConfirmTarget(att)}
                    >
                      <Trash2 size={14} aria-hidden="true" />
                      <span>{deleting ? "删除中…" : "删除"}</span>
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </BaDialog>

      <BaConfirmDialog
        open={Boolean(confirmTarget)}
        title="删除附件"
        message={`确定要删除「${confirmTarget?.file_name || ""}」吗？该文件会从关联消息中移除，但不会删除对话记录本身。`}
        confirmLabel="确认删除"
        busy={Boolean(confirmTarget && busyId === confirmTarget.id)}
        onCancel={() => setConfirmTarget(null)}
        onConfirm={async () => {
          if (!confirmTarget) return;
          const id = confirmTarget.id;
          setBusyId(id);
          try {
            await onDeleteAttachment(id);
            setConfirmTarget(null);
          } finally {
            setBusyId((current) => (current === id ? null : current));
          }
        }}
      />
    </>
  );
};
