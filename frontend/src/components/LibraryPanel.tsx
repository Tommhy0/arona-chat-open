import { useRef, useState } from "react";
import { Download, ExternalLink, RefreshCw, Trash2, Upload } from "lucide-react";
import type { LibraryItem } from "../store/useStore";
import { BaConfirmDialog, BaDialog } from "./BaDialog";

type LibraryPanelProps = {
  open: boolean;
  loading: boolean;
  items: LibraryItem[];
  onClose: () => void;
  onRefresh: () => Promise<void>;
  onUploadFiles: (files: File[]) => Promise<void>;
  onDeleteItem: (attachmentId: string) => Promise<void>;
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

export const LibraryPanel = ({
  open,
  loading,
  items,
  onClose,
  onRefresh,
  onUploadFiles,
  onDeleteItem,
}: LibraryPanelProps) => {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmItem, setConfirmItem] = useState<LibraryItem | null>(null);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  return (
    <>
      <BaDialog
        open={open}
        title="资料库"
        subtitle="一次上传，在任意对话中随时引用"
        wide
        closeLabel="关闭资料库"
        onClose={onClose}
        footer={
          <>
            <div style={{ display: "flex", gap: "0.65rem", flexWrap: "wrap" }}>
              <button
                type="button"
                className={`ba-button${uploading ? " ba-button--loading" : ""}`}
                disabled={uploading}
                onClick={() => fileRef.current?.click()}
              >
                <Upload size={15} aria-hidden="true" />
                <span>上传文件</span>
              </button>
              <button
                type="button"
                className="ba-button ba-button--secondary"
                disabled={loading}
                onClick={() => void onRefresh()}
              >
                <RefreshCw size={15} aria-hidden="true" />
                <span>刷新</span>
              </button>
            </div>
            <button type="button" className="ba-button ba-button--accent" onClick={onClose}>
              完成
            </button>
          </>
        }
      >
        <input
          ref={fileRef}
          type="file"
          className="arona-sr-only"
          multiple
          onChange={(event) => {
            const files = Array.from(event.target.files ?? []).filter((file) => file.size > 0);
            event.currentTarget.value = "";
            if (files.length === 0) return;
            setUploading(true);
            void onUploadFiles(files).finally(() => setUploading(false));
          }}
        />

        {items.length === 0 ? (
          <div className="ba-content-empty">
            {loading ? "正在加载资料库…" : "资料库暂无文件。点击下方「上传文件」添加常用参考文档或图片。"}
          </div>
        ) : (
          <ul className="ba-content-list">
            {items.map((item, idx) => {
              const deleting = busyId === item.id;
              return (
                <li key={item.id} className="ba-content-row ba-content-row--accent">
                  <span className="ba-content-row__code">{String(idx + 1).padStart(2, "0")}</span>
                  <div className="ba-content-row__body">
                    <h3 title={item.file_name}>{item.file_name}</h3>
                    <p>
                      {item.mime_type} · {formatSize(item.size)} · {formatTime(item.created_at)}
                    </p>
                  </div>
                  <div className="arona-row-actions">
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noreferrer"
                      className="ba-button ba-button--secondary ba-button--flat ba-button--sm"
                    >
                      <ExternalLink size={14} aria-hidden="true" />
                      <span>预览</span>
                    </a>
                    <a
                      href={item.url}
                      download={item.file_name}
                      className="ba-button ba-button--white ba-button--flat ba-button--sm"
                    >
                      <Download size={14} aria-hidden="true" />
                      <span>下载</span>
                    </a>
                    <button
                      type="button"
                      className="ba-button ba-button--outline ba-button--sm arona-btn-warn"
                      disabled={deleting}
                      onClick={() => setConfirmItem(item)}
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
        open={Boolean(confirmItem)}
        title="删除资料库文件"
        message={`确定要从资料库中删除「${confirmItem?.file_name || ""}」吗？删除后无法撤销。`}
        confirmLabel="确认删除"
        busy={Boolean(confirmItem && busyId === confirmItem.id)}
        onCancel={() => setConfirmItem(null)}
        onConfirm={async () => {
          if (!confirmItem) return;
          const targetId = confirmItem.id;
          setBusyId(targetId);
          try {
            await onDeleteItem(targetId);
            setConfirmItem(null);
          } finally {
            setBusyId((current) => (current === targetId ? null : current));
          }
        }}
      />
    </>
  );
};
