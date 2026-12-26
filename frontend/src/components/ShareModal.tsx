import { useEffect, useState } from "react";
import { Check, Copy, ExternalLink, Globe, Trash2 } from "lucide-react";
import type { AppTheme, ChatShare } from "@arona-chat/shared";
import { BaDialog } from "./BaDialog";

interface ShareModalProps {
  sessionId: string;
  sessionTitle: string;
  userTheme?: AppTheme;
  onClose: () => void;
  listShares: (sessionId: string) => Promise<ChatShare[]>;
  createShare: (sessionId: string, payload?: { allow_attachments?: boolean; theme?: string; expires_in_seconds?: number | null }) => Promise<ChatShare>;
  updateShare: (token: string, payload: { allow_attachments?: boolean; theme?: string; expires_in_seconds?: number | null }) => Promise<void>;
  deleteShare: (token: string) => Promise<void>;
  pushToast: (message: string, type?: "success" | "error" | "info") => void;
}

const EXPIRE_OPTIONS = [
  { label: "1 小时", value: 3600 },
  { label: "1 天", value: 86400 },
  { label: "7 天（默认）", value: 604800 },
  { label: "30 天", value: 2592000 },
  { label: "永不过期", value: null },
];

export function ShareModal({
  sessionId,
  sessionTitle,
  onClose,
  listShares,
  createShare,
  updateShare,
  deleteShare,
  pushToast,
}: ShareModalProps) {
  const [shares, setShares] = useState<ChatShare[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [copiedToken, setCopiedToken] = useState<string | null>(null);
  const [allowAttachments, setAllowAttachments] = useState(false);
  const [expiresInSeconds, setExpiresInSeconds] = useState<number | null>(604800);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        setLoading(true);
        const data = await listShares(sessionId);
        if (active) setShares(data);
      } catch (err) {
        if (active) pushToast(err instanceof Error ? err.message : "加载分享链接失败", "error");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [sessionId, listShares, pushToast]);

  const handleCreate = async () => {
    try {
      setCreating(true);
      const newShare = await createShare(sessionId, {
        allow_attachments: allowAttachments,
        theme: "ethereal-light",
        expires_in_seconds: expiresInSeconds,
      });
      setShares((prev) => [newShare, ...prev]);
      pushToast("已生成分享链接。", "success");
    } catch (err) {
      pushToast(err instanceof Error ? err.message : "生成分享链接失败", "error");
    } finally {
      setCreating(false);
    }
  };

  const handleToggleAttachments = async (share: ChatShare) => {
    try {
      const nextAllow = !share.allow_attachments;
      await updateShare(share.token, { allow_attachments: nextAllow, theme: "ethereal-light" });
      setShares((prev) =>
        prev.map((s) => (s.token === share.token ? { ...s, allow_attachments: nextAllow, theme: "ethereal-light" } : s)),
      );
      pushToast("已更新附件访问权限。", "success");
    } catch (err) {
      pushToast(err instanceof Error ? err.message : "更新分享设置失败", "error");
    }
  };

  const handleDelete = async (token: string) => {
    try {
      await deleteShare(token);
      setShares((prev) => prev.filter((s) => s.token !== token));
      pushToast("已撤销该分享链接。", "success");
    } catch (err) {
      pushToast(err instanceof Error ? err.message : "撤销失败", "error");
    }
  };

  const getShareUrl = (token: string) => `${window.location.origin}/share/${token}`;

  const copyToClipboard = (token: string) => {
    void navigator.clipboard.writeText(getShareUrl(token));
    setCopiedToken(token);
    pushToast("已复制分享链接。", "success");
    window.setTimeout(() => setCopiedToken(null), 1800);
  };

  return (
    <BaDialog
      open
      title="分享对话"
      subtitle={sessionTitle || "未命名对话"}
      closeLabel="关闭分享弹窗"
      onClose={onClose}
      footer={
        <>
          <span className="ba-help" style={{ margin: 0 }}>访客仅可只读浏览公开快照</span>
          <button type="button" className="ba-button ba-button--accent" onClick={onClose}>
            完成
          </button>
        </>
      }
    >
      <div className="ba-option-group">
        <h3 className="ba-option-title">创建新的只读链接</h3>
        <label className="ba-field">
          <span>有效期</span>
          <select
            className="ba-input"
            value={expiresInSeconds === null ? "null" : expiresInSeconds}
            onChange={(e) => setExpiresInSeconds(e.target.value === "null" ? null : Number(e.target.value))}
          >
            {EXPIRE_OPTIONS.map((opt) => (
              <option key={opt.label} value={opt.value === null ? "null" : opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>

        <div className="ba-setting-row">
          <label className="ba-switch">
            <input
              type="checkbox"
              checked={allowAttachments}
              onChange={(e) => setAllowAttachments(e.target.checked)}
            />
            <span>允许访客查看对话附件</span>
          </label>
          <button
            type="button"
            className={`ba-button${creating ? " ba-button--loading" : ""}`}
            disabled={creating}
            onClick={() => void handleCreate()}
          >
            <Globe size={15} aria-hidden="true" />
            <span>生成链接</span>
          </button>
        </div>
      </div>

      <div className="ba-option-group">
        <h3 className="ba-option-title">已生效链接（{shares.length}）</h3>
        {loading ? (
          <p className="ba-help">正在加载链接…</p>
        ) : shares.length === 0 ? (
          <div className="ba-content-empty">暂无公开链接，点击上方「生成链接」创建。</div>
        ) : (
          <ul className="ba-content-list">
            {shares.map((share) => {
              const isExpired = Boolean(share.expires_at && Date.now() > share.expires_at);
              return (
                <li key={share.token} className="ba-content-row ba-content-row--accent arona-share-row">
                  <div className="ba-content-row__body">
                    <input
                      type="text"
                      readOnly
                      className="ba-input arona-mono-input"
                      value={getShareUrl(share.token)}
                      onFocus={(e) => e.currentTarget.select()}
                    />
                    <div className="ba-content-row__meta">
                      <label className="ba-switch" style={{ minHeight: 36 }}>
                        <input
                          type="checkbox"
                          checked={share.allow_attachments}
                          onChange={() => void handleToggleAttachments(share)}
                        />
                        <span>包含附件</span>
                      </label>
                      <span className={isExpired ? "ba-error" : "ba-help"} style={{ margin: 0 }}>
                        {isExpired
                          ? "已过期"
                          : share.expires_at
                            ? `到期时间：${new Date(share.expires_at).toLocaleDateString("zh-CN")}`
                            : "永不过期"}
                      </span>
                    </div>
                  </div>
                  <div className="arona-row-actions">
                    <button
                      type="button"
                      className="ba-button ba-button--secondary ba-button--flat ba-button--sm"
                      onClick={() => copyToClipboard(share.token)}
                    >
                      {copiedToken === share.token ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                      <span>{copiedToken === share.token ? "已复制" : "复制"}</span>
                    </button>
                    <a
                      href={getShareUrl(share.token)}
                      target="_blank"
                      rel="noreferrer"
                      className="ba-button ba-button--white ba-button--flat ba-button--sm"
                    >
                      <ExternalLink size={14} aria-hidden="true" />
                      <span>打开</span>
                    </a>
                    <button
                      type="button"
                      className="ba-button ba-button--outline ba-button--sm arona-btn-warn"
                      onClick={() => void handleDelete(share.token)}
                    >
                      <Trash2 size={14} aria-hidden="true" />
                      <span>撤销</span>
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </BaDialog>
  );
}
