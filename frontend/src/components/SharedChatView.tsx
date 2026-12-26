import { useEffect, useState } from "react";
import { AlertCircle, ArrowLeft, Brain, Check, Copy, FileText } from "lucide-react";
import type { Message, SharedChatData } from "@arona-chat/shared";
import { LazyMarkdown } from "./LazyMarkdown";
import { normalizeMessageMarkdown } from "../utils/normalizeMarkdown";
import { API_URL } from "../config";
import { PersonaAvatar } from "./PersonaAvatar";
import { personaName } from "../utils/persona";
import { BaUpstreamClickBridge } from "./NextShell";

export function SharedChatView({ token }: { token: string }) {
  const [data, setData] = useState<SharedChatData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        setLoading(true);
        setError(null);
        if (token === "preview-token" || token === "mock-token") {
          setData({
            title: "基沃托斯世界观设定探讨",
            allow_attachments: true,
            theme: "ethereal-light",
            created_at: Date.now() - 3600000,
            messages: [
              {
                id: "msg-u-0",
                session_id: "preview",
                role: "user",
                content: "阿罗娜，能简要介绍一下基沃托斯的主要学院吗？",
                created_at: Date.now() - 3500000,
              },
              {
                id: "msg-a-0",
                session_id: "preview",
                role: "assistant",
                persona: "arona",
                content: "没问题，老师！基沃托斯由各具特色的学园自治组成，夏莱则负责跨学园协调与危机支援。",
                created_at: Date.now() - 3400000,
              },
            ],
          });
          return;
        }

        const res = await fetch(`${API_URL}/api/share/${encodeURIComponent(token)}`);
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData.error || `HTTP ${res.status}`);
        }
        const json = (await res.json()) as SharedChatData;
        if (active) setData(json);
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : "加载分享对话失败。");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [token]);

  return (
    <div className="ba-theme ba-shell arona-shared-shell" data-ba-effects="3">
      <BaUpstreamClickBridge enabled />
      <header className="arona-header arona-shared-header">
        <div className="arona-brand-plate">
          <div className="arona-brand-logo-wrap">
            <img
              data-ba-brand-logo="true"
              src="/ba-next/brand-logo/arona-chat-logo.png"
              alt="Arona Chat"
              className="arona-brand-logo"
            />
          </div>
          <span className="arona-plate-sep" aria-hidden="true" />
          <div className="arona-location">
            <span className="arona-location__ws">只读分享快照</span>
            <strong className="arona-location__title">{data?.title || "分享的对话"}</strong>
          </div>
        </div>
        <a href="/" className="ba-button ba-button--secondary">
          <ArrowLeft size={15} aria-hidden="true" />
          <span>返回首页</span>
        </a>
      </header>

      <main className="arona-shared-main">
        {loading ? (
          <div className="ba-panel arona-shared-status">
            <span className="ba-spinner" aria-hidden="true" />
            <span>正在加载分享对话…</span>
          </div>
        ) : error || !data ? (
          <div className="ba-panel arona-shared-status">
            <AlertCircle size={32} aria-hidden="true" />
            <h1 className="ba-heading" style={{ fontSize: "1.4rem" }}>分享链接不可用</h1>
            <p className="ba-help">{error || "该分享链接可能已过期、被撤销或不存在。"}</p>
            <a href="/" className="ba-button">
              返回 Arona Chat
            </a>
          </div>
        ) : (
          <div className="arona-chatlog__inner">
            {data.messages.length === 0 ? (
              <div className="ba-content-empty">该会话暂无消息。</div>
            ) : (
              data.messages.map((msg) => (
                <SharedMessageRow key={msg.id} message={msg} allowAttachments={data.allow_attachments} />
              ))
            )}
          </div>
        )}
      </main>
    </div>
  );
}

function SharedMessageRow({ message, allowAttachments }: { message: Message; allowAttachments: boolean }) {
  const isUser = message.role === "user";
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    if (!message.content) return;
    void navigator.clipboard.writeText(message.content);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const formattedTime = message.created_at
    ? new Date(message.created_at).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })
    : null;

  return (
    <div className={`arona-msg-row ${isUser ? "is-user" : "is-assistant"}`}>
      {!isUser ? <PersonaAvatar persona={message.persona} /> : null}
      <div className={`arona-msg ${isUser ? "is-user" : "is-assistant is-bordered"}`}>
        <div className="arona-msg__head">
          <span className="arona-msg__author">{isUser ? "老师" : personaName(message.persona)}</span>
          {formattedTime ? <span className="arona-msg__time">{formattedTime}</span> : null}
        </div>
        {!isUser && message.reasoning_summary ? (
          <details className="arona-reasoning">
            <summary>
              <Brain size={14} aria-hidden="true" />
              <span>思考过程</span>
            </summary>
            <pre>{message.reasoning_summary}</pre>
          </details>
        ) : null}
        <div className="arona-markdown">
          <LazyMarkdown content={normalizeMessageMarkdown(message.content || "")} />
        </div>
        {allowAttachments && message.attachments && message.attachments.length > 0 ? (
          <div className="arona-msg-attachments">
            {message.attachments.map((att) => (
              <a key={att.id} href={att.url} target="_blank" rel="noreferrer" className="arona-msg-attachment">
                {att.type === "image" ? (
                  <img src={att.url} alt={att.file_name} className="arona-msg-attachment__img" loading="lazy" />
                ) : (
                  <span className="arona-msg-attachment__icon">
                    <FileText size={16} aria-hidden="true" />
                  </span>
                )}
                <span className="arona-msg-attachment__name">{att.file_name}</span>
              </a>
            ))}
          </div>
        ) : null}
        <div className="arona-msg__actions">
          <button type="button" className="ba-button ba-button--ghost ba-button--sm arona-msg-btn" onClick={handleCopy}>
            {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
            <span>{copied ? "已复制" : "复制"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
