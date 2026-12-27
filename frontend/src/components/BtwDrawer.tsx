import { useEffect, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import type { FormEvent, KeyboardEvent } from "react";
import { Check, Copy, CornerUpLeft, MessageSquarePlus, Quote, RefreshCw, Send, Square, Trash2, X } from "lucide-react";
import { stripThinkingContent } from "@arona-chat/shared";
import { useStore } from "../store/useStore";
import { personaName } from "../utils/persona";
import { toLifecycleSessionKey } from "../utils/personaLifecycle";
import { LazyMarkdown } from "./LazyMarkdown";
import { normalizeMessageMarkdown } from "../utils/normalizeMarkdown";
import { PersonaAvatar } from "./PersonaAvatar";

const buildQuoteMarkdown = (text: string): string =>
  text
    .split(/\r?\n/)
    .map((line) => `> ${line}`)
    .join("\n");

/**
 * Independent Side Chat (BTW) drawer:
 * - Inherits a frozen read-only anchor context snapshot from the main thread (toggleable).
 * - Own isolated stream, abort/stop, retry, persona toggle, and per-session input draft.
 * - NEVER writes into or pollutes the main conversation history.
 * - Supports quoting any BTW reply back to the main composer or promoting the BTW thread
 *   into a standalone persisted conversation.
 * - Docks alongside the chat workspace on desktop and presents as a clean overlay sheet on narrow viewports.
 */
export function BtwDrawer() {
  const {
    sessionId,
    btwOpen,
    btwAnchorLabel,
    btwAnchorSnapshot,
    btwUseAnchorContext,
    btwPersona,
    btwMessages,
    btwStreaming,
    btwStreamingContent,
    btwError,
    btwDraftBySession,
    sendShortcut,
    closeBtw,
    setBtwUseAnchorContext,
    setBtwPersona,
    setBtwDraft,
    sendBtwMessage,
    stopBtwStreaming,
    retryLastBtwMessage,
    clearBtwMessages,
    promoteBtwToSession,
    pushToast,
  } = useStore(
    useShallow((state) => ({
      sessionId: state.sessionId,
      btwOpen: state.btwOpen,
      btwAnchorLabel: state.btwAnchorLabel,
      btwAnchorSnapshot: state.btwAnchorSnapshot,
      btwUseAnchorContext: state.btwUseAnchorContext,
      btwPersona: state.btwPersona,
      btwMessages: state.btwMessages,
      btwStreaming: state.btwStreaming,
      btwStreamingContent: state.btwStreamingContent,
      btwError: state.btwError,
      btwDraftBySession: state.btwDraftBySession,
      sendShortcut: state.profile?.send_shortcut ?? "ctrl_enter",
      closeBtw: state.closeBtw,
      setBtwUseAnchorContext: state.setBtwUseAnchorContext,
      setBtwPersona: state.setBtwPersona,
      setBtwDraft: state.setBtwDraft,
      sendBtwMessage: state.sendBtwMessage,
      stopBtwStreaming: state.stopBtwStreaming,
      retryLastBtwMessage: state.retryLastBtwMessage,
      clearBtwMessages: state.clearBtwMessages,
      promoteBtwToSession: state.promoteBtwToSession,
      pushToast: state.pushToast,
    })),
  );

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [promoting, setPromoting] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const sessionKey = toLifecycleSessionKey(sessionId);
  const draft = btwDraftBySession[sessionKey] ?? "";

  useEffect(() => {
    if (!btwOpen) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape" && !document.querySelector("dialog[open]")) {
        closeBtw();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [btwOpen, closeBtw]);

  useEffect(() => {
    if (btwOpen) {
      bottomRef.current?.scrollIntoView({ behavior: "auto" });
    }
  }, [btwOpen, btwMessages.length, btwStreamingContent]);

  if (!btwOpen) return null;

  const submitDraft = async () => {
    const text = draft.trim();
    if (!text || btwStreaming) return;
    setBtwDraft(sessionId, "");
    await sendBtwMessage(text);
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (btwStreaming) {
      stopBtwStreaming();
      return;
    }
    void submitDraft();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    const sendByCtrlEnter = sendShortcut === "ctrl_enter";
    const shouldSend = sendByCtrlEnter
      ? event.key === "Enter" && (event.ctrlKey || event.metaKey)
      : event.key === "Enter" && !event.shiftKey;
    if (shouldSend) {
      event.preventDefault();
      void submitDraft();
    }
  };

  const handleQuoteToMain = (content: string) => {
    const clean = stripThinkingContent(content).trim();
    if (!clean) return;
    window.dispatchEvent(new CustomEvent("ba:insert-quote", { detail: { text: buildQuoteMarkdown(clean) } }));
    pushToast("已引用到主对话输入框。", "success");
  };

  return (
    <>
      <button
        type="button"
        className="arona-btw-mask"
        aria-label="关闭侧边聊遮罩"
        onClick={closeBtw}
      />

      <aside
        id="arona-btw-drawer"
        className="arona-btw-panel"
        aria-label="侧边聊天 (BTW)"
        data-btw-open="true"
      >
        <header className="arona-btw__head">
          <div className="arona-btw__title-wrap">
            <span className="ba-tag">BTW</span>
            <strong>侧边聊天</strong>
          </div>
          <div className="arona-btw__head-actions">
            <div className="arona-btw__persona-switch" role="group" aria-label="侧聊人设">
              <button
                type="button"
                className={btwPersona === "arona" ? "is-active" : ""}
                disabled={btwStreaming}
                onClick={() => setBtwPersona("arona")}
              >
                阿罗娜
              </button>
              <button
                type="button"
                className={btwPersona === "plana" ? "is-active" : ""}
                disabled={btwStreaming}
                onClick={() => setBtwPersona("plana")}
              >
                普拉娜
              </button>
            </div>
            {btwMessages.length > 0 ? (
              <button
                type="button"
                className="ba-button ba-button--ghost ba-button--icon ba-button--sm"
                onClick={clearBtwMessages}
                aria-label="清空侧聊记录"
                title="清空侧聊记录"
              >
                <Trash2 size={15} aria-hidden="true" />
              </button>
            ) : null}
            <button
              type="button"
              className="ba-button ba-button--ghost ba-button--icon ba-button--sm"
              onClick={closeBtw}
              aria-label="关闭侧边聊天"
              title="关闭侧边聊天 (Esc)"
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        </header>

        <div className="arona-btw__anchor-bar">
          <label className="arona-btw__anchor-toggle">
            <input
              type="checkbox"
              checked={btwUseAnchorContext}
              disabled={btwAnchorSnapshot.length === 0}
              onChange={(e) => setBtwUseAnchorContext(e.target.checked)}
            />
            <span>
              {btwAnchorSnapshot.length > 0
                ? `继承主线锚点快照（${btwAnchorSnapshot.length} 条）`
                : "当前为独立临时侧聊（无主线快照）"}
            </span>
          </label>
          {btwAnchorLabel ? (
            <p className="arona-btw__anchor-snippet" title={btwAnchorLabel}>
              锚点：{btwAnchorLabel}
            </p>
          ) : null}
        </div>

        <div className="arona-btw__messages">
          {btwMessages.length === 0 && !btwStreaming ? (
            <div className="arona-btw__empty">
              <p>
                <strong>不打断主线的随手提问</strong>
              </p>
              <p>
                侧聊继承主线上下文快照但完全独立，不会污染主会话记录；需要时可将答复引用回主线，或一键保存为独立新对话。
              </p>
            </div>
          ) : null}

          {btwMessages.map((msg) => {
            const isUser = msg.role === "user";
            const visible = isUser ? msg.content : stripThinkingContent(msg.content);
            return (
              <div key={msg.id} className={`arona-btw-msg ${isUser ? "is-user" : "is-assistant"}`}>
                <div className="arona-btw-msg__head">
                  {!isUser ? <PersonaAvatar persona={msg.persona ?? btwPersona} size="sm" /> : null}
                  <span>{isUser ? "老师" : personaName(msg.persona ?? btwPersona)}</span>
                </div>
                <div className="arona-markdown arona-btw-msg__body">
                  <LazyMarkdown content={normalizeMessageMarkdown(visible)} />
                </div>
                {!isUser ? (
                  <div className="arona-btw-msg__actions">
                    <button
                      type="button"
                      className="ba-button ba-button--ghost ba-button--sm arona-msg-btn"
                      onClick={() => {
                        void navigator.clipboard.writeText(visible);
                        setCopiedId(msg.id);
                        window.setTimeout(() => setCopiedId((cur) => (cur === msg.id ? null : cur)), 1500);
                      }}
                    >
                      {copiedId === msg.id ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
                      <span>{copiedId === msg.id ? "已复制" : "复制"}</span>
                    </button>
                    <button
                      type="button"
                      className="ba-button ba-button--ghost ba-button--sm arona-msg-btn"
                      onClick={() => handleQuoteToMain(visible)}
                    >
                      <Quote size={13} aria-hidden="true" />
                      <span>引用到主线</span>
                    </button>
                  </div>
                ) : null}
              </div>
            );
          })}

          {btwStreaming ? (
            <div className="arona-btw-msg is-assistant is-live">
              <div className="arona-btw-msg__head">
                <PersonaAvatar persona={btwPersona} size="sm" />
                <span>{personaName(btwPersona)}</span>
              </div>
              <div className="arona-markdown arona-btw-msg__body">
                {btwStreamingContent ? (
                  <LazyMarkdown content={normalizeMessageMarkdown(`${btwStreamingContent} ▌`)} />
                ) : (
                  <span className="arona-btw-thinking" role="status">正在回复…</span>
                )}
              </div>
            </div>
          ) : null}

          {btwError ? (
            <div className="arona-btw__error" role="alert">
              <p>{btwError}</p>
              <button
                type="button"
                className="ba-button ba-button--secondary ba-button--sm"
                onClick={() => void retryLastBtwMessage()}
              >
                <RefreshCw size={13} aria-hidden="true" />
                <span>重试侧聊</span>
              </button>
            </div>
          ) : null}

          <div ref={bottomRef} />
        </div>

        <footer className="arona-btw__foot">
          {btwMessages.length > 0 ? (
            <div className="arona-btw__promote-bar">
              <button
                type="button"
                className="ba-button ba-button--secondary ba-button--flat ba-button--sm"
                disabled={btwStreaming || promoting}
                data-action="btw-promote"
                onClick={async () => {
                  setPromoting(true);
                  try {
                    await promoteBtwToSession();
                  } finally {
                    setPromoting(false);
                  }
                }}
              >
                <MessageSquarePlus size={14} aria-hidden="true" />
                <span>保存为独立对话</span>
              </button>
              <button
                type="button"
                className="ba-button ba-button--ghost ba-button--sm"
                disabled={btwStreaming}
                onClick={() => {
                  const lastAssistant = [...btwMessages].reverse().find((m) => m.role === "assistant");
                  if (lastAssistant) handleQuoteToMain(lastAssistant.content);
                }}
              >
                <CornerUpLeft size={14} aria-hidden="true" />
                <span>引用末条</span>
              </button>
            </div>
          ) : null}

          <form className="arona-btw__composer" onSubmit={handleSubmit}>
            <textarea
              ref={inputRef}
              className="arona-btw__input"
              rows={2}
              placeholder={`顺便问问${btwPersona === "plana" ? "普拉娜" : "阿罗娜"}…（不写入主对话）`}
              aria-label="侧边聊输入"
              value={draft}
              onChange={(e) => setBtwDraft(sessionId, e.target.value)}
              onKeyDown={handleKeyDown}
              disabled={btwStreaming}
            />
            {btwStreaming ? (
              <button
                type="submit"
                className="ba-button ba-button--white ba-button--sm arona-btw__send"
                aria-label="停止侧聊输出"
              >
                <Square size={14} aria-hidden="true" />
                <span>停止</span>
              </button>
            ) : (
              <button
                type="submit"
                className="ba-button ba-button--sm arona-btw__send"
                disabled={!draft.trim()}
                aria-label="发送侧聊消息"
              >
                <Send size={14} aria-hidden="true" />
                <span>发送</span>
              </button>
            )}
          </form>
        </footer>
      </aside>
    </>
  );
}
