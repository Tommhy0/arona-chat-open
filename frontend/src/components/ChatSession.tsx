import { useEffect, useMemo, useRef, useState, memo } from "react";
import { useShallow } from "zustand/react/shallow";
import type { MouseEvent } from "react";
import {
  ArrowDown,
  ArrowUpLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Edit3,
  FileText,
  GitBranch,
  MessageSquareMore,
  Quote,
  RefreshCw,
} from "lucide-react";
import { stripThinkingContent, type Message, type MessageAttachment } from "@arona-chat/shared";
import { useStore } from "../store/useStore";
import { personaName } from "../utils/persona";
import { LazyMarkdown } from "./LazyMarkdown";
import { normalizeMessageMarkdown } from "../utils/normalizeMarkdown";
import { PersonaAvatar, SenseiAvatar } from "./PersonaAvatar";
import { PersonaCompanionStage } from "./PersonaCompanionStage";
import { PersonaInteractiveStage } from "./PersonaInteractiveStage";
import { getPersonaPhaseCopy, resolveVisibleSessionLifecycle, toLifecycleSessionKey } from "../utils/personaLifecycle";

export { normalizeMessageMarkdown };

export const truncateIncompleteMathBlocks = (text: string): string => {
  const doubleDollarMatches = [...text.matchAll(/(?<!\\)\$\$/g)];
  if (doubleDollarMatches.length % 2 !== 0) {
    const lastIdx = doubleDollarMatches[doubleDollarMatches.length - 1].index;
    if (typeof lastIdx === "number") {
      text = text.slice(0, lastIdx);
    }
  }
  return text;
};

const formatMessageTime = (value: number | null | undefined): string | null => {
  if (!Number.isFinite(value)) return null;
  const date = new Date(Number(value));
  if (Number.isNaN(date.getTime())) return null;
  const now = new Date();
  const sameDay =
    now.getFullYear() === date.getFullYear() &&
    now.getMonth() === date.getMonth() &&
    now.getDate() === date.getDate();
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  if (sameDay) return `${hh}:${mm}`;
  return `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()} ${hh}:${mm}`;
};

const MessageAttachments = ({ attachments }: { attachments: MessageAttachment[] }) => {
  if (attachments.length === 0) return null;
  return (
    <div className="arona-msg-attachments">
      {attachments.map((attachment) => (
        <a
          key={attachment.id}
          href={attachment.url}
          target="_blank"
          rel="noreferrer"
          className={`arona-msg-attachment is-${attachment.type}`}
          title={attachment.file_name}
        >
          {attachment.type === "image" ? (
            <img src={attachment.url} alt={attachment.file_name} className="arona-msg-attachment__img" />
          ) : (
            <span className="arona-msg-attachment__icon">
              <FileText size={16} aria-hidden="true" />
            </span>
          )}
          <span className="arona-msg-attachment__name">{attachment.file_name}</span>
        </a>
      ))}
    </div>
  );
};

type ChatSessionProps = {
  onScrollYChange?: (scrollY: number) => void;
};

type AssistantGroup = {
  groupKey: string;
  messages: Message[];
};

type RenderItem =
  | { kind: "user"; message: Message }
  | { kind: "assistant-group"; group: AssistantGroup };

type QuoteSelection = {
  messageId: string;
  text: string;
};

const buildRenderItems = (messages: Message[]): RenderItem[] => {
  const items: RenderItem[] = [];
  let currentGroup: AssistantGroup | null = null;
  let lastUserId: string | null = null;

  for (const message of messages) {
    if (message.role === "user") {
      currentGroup = null;
      lastUserId = message.id;
      items.push({ kind: "user", message });
      continue;
    }
    if (message.role !== "assistant") continue;

    const groupKey = lastUserId ? `assistant-group-${lastUserId}` : `assistant-group-orphan-${message.id}`;
    if (!currentGroup || currentGroup.groupKey !== groupKey) {
      currentGroup = { groupKey, messages: [] };
      items.push({ kind: "assistant-group", group: currentGroup });
    }
    currentGroup.messages.push(message);
  }
  return items;
};

const buildQuoteMarkdown = (text: string): string =>
  text
    .split(/\r?\n/)
    .map((line) => `> ${line}`)
    .join("\n");

const clampVersionIndex = (rawIndex: number | undefined, maxIndex: number): number => {
  if (!Number.isFinite(rawIndex)) return maxIndex;
  return Math.min(Math.max(Number(rawIndex), 0), maxIndex);
};

const isSelectionWithinTarget = (selection: Selection, target: HTMLElement): boolean => {
  const { anchorNode, focusNode } = selection;
  return Boolean(anchorNode && focusNode && target.contains(anchorNode) && target.contains(focusNode));
};

const UserMessageRow = memo(
  ({
    message,
    username,
    avatarUrl,
    canMutate,
    isSearchMatch,
    onCopy,
    onEditSubmit,
    onFork,
    onOpenBtw,
  }: {
    message: Message;
    username: string;
    avatarUrl?: string | null;
    canMutate: boolean;
    isSearchMatch: boolean;
    onCopy: (text: string) => void;
    onEditSubmit: (messageId: string, nextContent: string) => void;
    onFork: (messageId: string) => void;
    onOpenBtw: (messageId: string) => void;
  }) => {
    const [copied, setCopied] = useState(false);
    const [editing, setEditing] = useState(false);
    const [editText, setEditText] = useState(message.content);
    const messageTime = formatMessageTime(message.created_at);

    useEffect(() => {
      setEditText(message.content);
    }, [message.content]);

    return (
      <div
        className={`arona-msg-row is-user${isSearchMatch ? " is-search-match" : ""}`}
        data-message-id={message.id}
        data-message-role="user"
      >
        <div className="arona-msg is-user">
          <div className="arona-msg__head">
            <span className="arona-msg__author">{username}</span>
            {messageTime ? <span className="arona-msg__time">{messageTime}</span> : null}
          </div>
          <MessageAttachments attachments={message.attachments ?? []} />

          {editing ? (
            <div className="arona-msg-edit-box">
              <textarea
                className="ba-input arona-msg-edit-input"
                rows={3}
                value={editText}
                aria-label="编辑用户消息"
                onChange={(e) => setEditText(e.target.value)}
              />
              <div className="arona-msg-edit-actions">
                <button
                  type="button"
                  className="ba-button ba-button--secondary ba-button--flat ba-button--sm"
                  onClick={() => {
                    setEditText(message.content);
                    setEditing(false);
                  }}
                >
                  取消
                </button>
                <button
                  type="button"
                  className="ba-button ba-button--sm"
                  disabled={!editText.trim()}
                  onClick={() => {
                    const next = editText.trim();
                    if (!next) return;
                    setEditing(false);
                    onEditSubmit(message.id, next);
                  }}
                >
                  保存并重发
                </button>
              </div>
            </div>
          ) : (
            <div className="arona-markdown">
              <LazyMarkdown content={normalizeMessageMarkdown(message.content)} />
            </div>
          )}

          {!editing ? (
            <div className="arona-msg__actions">
              <button
                type="button"
                className="ba-button ba-button--ghost ba-button--sm arona-msg-btn"
                aria-label="复制用户消息"
                onClick={() => {
                  onCopy(message.content);
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1600);
                }}
              >
                {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                <span>{copied ? "已复制" : "复制"}</span>
              </button>

              {canMutate ? (
                <button
                  type="button"
                  className="ba-button ba-button--ghost ba-button--sm arona-msg-btn"
                  aria-label="编辑并重发消息"
                  data-action="edit-message"
                  onClick={() => {
                    setEditText(message.content);
                    setEditing(true);
                  }}
                >
                  <Edit3 size={14} aria-hidden="true" />
                  <span>编辑</span>
                </button>
              ) : null}

              <button
                type="button"
                className="ba-button ba-button--ghost ba-button--sm arona-msg-btn"
                aria-label="从此消息创建分支对话"
                data-action="fork-message"
                disabled={!canMutate}
                onClick={() => onFork(message.id)}
              >
                <GitBranch size={14} aria-hidden="true" />
                <span>分支</span>
              </button>

              <button
                type="button"
                className="ba-button ba-button--ghost ba-button--sm arona-msg-btn"
                aria-label="从此消息打开侧边聊"
                data-action="btw-message"
                onClick={() => onOpenBtw(message.id)}
              >
                <MessageSquareMore size={14} aria-hidden="true" />
                <span>侧聊</span>
              </button>
            </div>
          ) : null}
        </div>
        <SenseiAvatar avatarUrl={avatarUrl} alt={username} className="arona-avatar" />
      </div>
    );
  },
);

const AssistantMessageRow = memo(
  ({
    group,
    selectedIndex,
    canRegenerate,
    canFork,
    isQuoteSelected,
    isSearchMatch,
    anchoredToStage,
    bubbleStyle,
    onRegenerate,
    onSetSelectedIndex,
    onCaptureSelection,
    onApplyQuoteSelection,
    onCopyText,
    onFork,
    onOpenBtw,
  }: {
    group: AssistantGroup;
    selectedIndex: number;
    canRegenerate: boolean;
    canFork: boolean;
    isQuoteSelected: boolean;
    isSearchMatch: boolean;
    anchoredToStage: boolean;
    bubbleStyle: "none" | "border";
    onRegenerate: (groupKey: string, count: number) => void;
    onSetSelectedIndex: (groupKey: string, index: number) => void;
    onCaptureSelection: (event: MouseEvent<HTMLDivElement>, messageId: string) => void;
    onApplyQuoteSelection: () => void;
    onCopyText: (content: string) => void;
    onFork: (messageId: string) => void;
    onOpenBtw: (messageId: string) => void;
  }) => {
    const [copied, setCopied] = useState(false);
    const message = group.messages[selectedIndex];
    const displayContent = useMemo(() => stripThinkingContent(message.content), [message.content]);
    const messageTime = formatMessageTime(message.created_at);
    const canSwitchVersion = group.messages.length > 1;
    const isLatestVersion = selectedIndex >= group.messages.length - 1;

    return (
      <div
        className={`arona-msg-row is-assistant${isSearchMatch ? " is-search-match" : ""}${anchoredToStage ? " is-stage-linked" : ""}`}
        data-message-id={message.id}
        data-message-role="assistant"
        data-message-persona={message.persona ?? "default"}
        data-bubble-anchor={anchoredToStage ? "stage" : "avatar"}
      >
        {!anchoredToStage ? <PersonaAvatar persona={message.persona} /> : null}
        <div
          className={`arona-msg is-assistant${bubbleStyle === "none" ? " is-clean" : " is-bordered"}${anchoredToStage ? " arona-msg--from-stage" : ""}`}
        >
          <div className="arona-msg__head">
            <span className="arona-msg__author">{personaName(message.persona)}</span>
            {message.model ? <span className="arona-msg__model">{message.model}</span> : null}
            {messageTime ? <span className="arona-msg__time">{messageTime}</span> : null}
          </div>

          <MessageAttachments attachments={message.attachments ?? []} />

          <div className="arona-markdown" onMouseUp={(event) => onCaptureSelection(event, message.id)}>
            <LazyMarkdown content={normalizeMessageMarkdown(displayContent)} />
          </div>

          <div className="arona-msg__actions">
            <button
              type="button"
              className="ba-button ba-button--ghost ba-button--sm arona-msg-btn"
              aria-label="复制回复"
              onClick={() => {
                onCopyText(displayContent);
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1600);
              }}
            >
              {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
              <span>{copied ? "已复制" : "复制"}</span>
            </button>

            {canRegenerate ? (
              <button
                type="button"
                className="ba-button ba-button--ghost ba-button--sm arona-msg-btn"
                aria-label="重新生成"
                onClick={() => onRegenerate(group.groupKey, group.messages.length)}
              >
                <RefreshCw size={14} aria-hidden="true" />
                <span>重新生成</span>
              </button>
            ) : null}

            <button
              type="button"
              className="ba-button ba-button--ghost ba-button--sm arona-msg-btn"
              aria-label="从此回复创建分支对话"
              data-action="fork-message"
              disabled={!canFork}
              onClick={() => onFork(message.id)}
            >
              <GitBranch size={14} aria-hidden="true" />
              <span>分支</span>
            </button>

            <button
              type="button"
              className="ba-button ba-button--ghost ba-button--sm arona-msg-btn"
              aria-label="从此回复打开侧边聊"
              data-action="btw-message"
              onClick={() => onOpenBtw(message.id)}
            >
              <MessageSquareMore size={14} aria-hidden="true" />
              <span>侧聊</span>
            </button>

            {isQuoteSelected ? (
              <button
                type="button"
                className="ba-button ba-button--secondary ba-button--flat ba-button--sm arona-msg-btn"
                onClick={onApplyQuoteSelection}
              >
                <Quote size={14} aria-hidden="true" />
                <span>引用选中</span>
              </button>
            ) : null}

            {canSwitchVersion ? (
              <span className="arona-version-bar" aria-label={`当前第 ${selectedIndex + 1} / ${group.messages.length} 版`}>
                <button
                  type="button"
                  className="ba-button ba-button--ghost ba-button--sm arona-msg-btn"
                  aria-label="上一版本"
                  disabled={selectedIndex <= 0}
                  onClick={() => onSetSelectedIndex(group.groupKey, Math.max(0, selectedIndex - 1))}
                >
                  <ChevronLeft size={14} aria-hidden="true" />
                </button>
                <span className="arona-version-count">
                  {selectedIndex + 1} / {group.messages.length}
                </span>
                <button
                  type="button"
                  className="ba-button ba-button--ghost ba-button--sm arona-msg-btn"
                  aria-label="下一版本"
                  disabled={isLatestVersion}
                  onClick={() => onSetSelectedIndex(group.groupKey, Math.min(group.messages.length - 1, selectedIndex + 1))}
                >
                  <ChevronRight size={14} aria-hidden="true" />
                </button>
                {!isLatestVersion ? (
                  <button
                    type="button"
                    className="ba-button ba-button--ghost ba-button--sm arona-msg-btn"
                    onClick={() => onSetSelectedIndex(group.groupKey, group.messages.length - 1)}
                  >
                    最新
                  </button>
                ) : null}
              </span>
            ) : null}
          </div>
        </div>
      </div>
    );
  },
);

export const ChatSession = ({ onScrollYChange }: ChatSessionProps) => {
  const {
    sessions,
    sessionId,
    messages,
    streamingMessage,
    streamingSessionId,
    streamingPersona,
    personaLifecycle,
    selectedPersona,
    streamRecovery,
    streamFailure,
    loadingMessages,
    sendingMessage,
    profile,
    regenerateLastMessage,
    editUserMessageAndResend,
    forkSessionFromMessage,
    selectSession,
    openBtw,
    reconnectStream,
    waitForStreamCompletion,
    pushToast,
  } = useStore(
    useShallow((state) => ({
      sessions: state.sessions,
      sessionId: state.sessionId,
      messages: state.messages,
      streamingMessage: state.streamingMessage,
      streamingSessionId: state.streamingSessionId,
      streamingPersona: state.streamingPersona,
      personaLifecycle: state.personaLifecycle,
      selectedPersona: state.selectedPersona,
      streamRecovery: state.streamRecovery,
      streamFailure: state.streamFailure,
      loadingMessages: state.loadingMessages,
      sendingMessage: state.sendingMessage,
      profile: state.profile,
      regenerateLastMessage: state.regenerateLastMessage,
      editUserMessageAndResend: state.editUserMessageAndResend,
      forkSessionFromMessage: state.forkSessionFromMessage,
      selectSession: state.selectSession,
      openBtw: state.openBtw,
      reconnectStream: state.reconnectStream,
      waitForStreamCompletion: state.waitForStreamCompletion,
      pushToast: state.pushToast,
    })),
  );

  const bubbleStyle = profile?.arona_bubble_style || "border";
  const bottomRef = useRef<HTMLDivElement>(null);
  const chatlogRef = useRef<HTMLDivElement>(null);
  const lastReportedScrollRef = useRef<number>(-1);
  const scrollRafRef = useRef<number | null>(null);
  const pendingScrollRef = useRef<number>(0);
  const [isUserScrolledUp, setIsUserScrolledUp] = useState(false);
  const [selectedAssistantIndexByGroup, setSelectedAssistantIndexByGroup] = useState<Record<string, number>>({});
  const [quoteSelection, setQuoteSelection] = useState<QuoteSelection | null>(null);
  const [messageSearch, setMessageSearch] = useState("");

  useEffect(() => {
    setMessageSearch("");
  }, [sessionId]);

  const visibleMessages = useMemo(() => messages.filter((item) => item.role !== "system"), [messages]);
  const renderItems = useMemo(() => buildRenderItems(visibleMessages), [visibleMessages]);
  const lastVisibleCountRef = useRef<number | null>(null);
  const lastSessionIdRef = useRef<typeof sessionId | null>(null);

  const activeSession = useMemo(
    () => (sessionId ? sessions.find((s) => s.id === sessionId) ?? null : null),
    [sessions, sessionId],
  );
  const parentSession = useMemo(
    () =>
      activeSession?.parent_session_id
        ? sessions.find((s) => s.id === activeSession.parent_session_id) ?? null
        : null,
    [sessions, activeSession?.parent_session_id],
  );

  const normalizedSearch = messageSearch.trim().toLowerCase();
  const matchedMessageIds = useMemo(() => {
    if (!normalizedSearch) return new Set<string>();
    const ids = new Set<string>();
    for (const msg of visibleMessages) {
      const body = msg.role === "assistant" ? stripThinkingContent(msg.content) : msg.content;
      if (body.toLowerCase().includes(normalizedSearch)) {
        ids.add(msg.id);
      }
    }
    return ids;
  }, [visibleMessages, normalizedSearch]);

  const lastVisibleMessage = visibleMessages.length > 0 ? visibleMessages[visibleMessages.length - 1] : null;
  const lastMessageIsAssistant = lastVisibleMessage?.role === "assistant";
  const activeStreamFailure = streamFailure?.session_id === sessionId ? streamFailure : null;
  const isCurrentSessionStreaming =
    sendingMessage &&
    (streamingSessionId === null || toLifecycleSessionKey(streamingSessionId) === toLifecycleSessionKey(sessionId));
  const streamingDisplay = useMemo(
    () => (isCurrentSessionStreaming ? truncateIncompleteMathBlocks(stripThinkingContent(streamingMessage)) : ""),
    [isCurrentSessionStreaming, streamingMessage],
  );
  const hasStreamingAssistant =
    (isCurrentSessionStreaming || Boolean(activeStreamFailure)) && !lastMessageIsAssistant;
  const streamFailureBody = activeStreamFailure
    ? stripThinkingContent(activeStreamFailure.content).trim() || activeStreamFailure.error
    : "";
  const hasRegenerateInProgress = loadingMessages || sendingMessage || hasStreamingAssistant;
  const activeRecovery = streamRecovery?.session_id === sessionId ? streamRecovery : null;
  const showCenteredRegenerate =
    !activeRecovery && !hasRegenerateInProgress && !activeStreamFailure && lastVisibleMessage?.role === "user";
  const lastRenderItem = renderItems.length > 0 ? renderItems[renderItems.length - 1] : null;
  const latestAssistantGroupKey =
    lastRenderItem && lastRenderItem.kind === "assistant-group" && lastVisibleMessage?.role === "assistant"
      ? lastRenderItem.group.groupKey
      : null;
  const canReconnectSse = Boolean(activeRecovery?.job_id) && activeRecovery?.mode === "disconnected";
  const canWaitForCompletion = Boolean(activeRecovery) && activeRecovery.mode === "disconnected";

  const visibleLifecycle = useMemo(
    () =>
      resolveVisibleSessionLifecycle({
        entry: personaLifecycle,
        currentSessionId: sessionId,
        selectedPersona,
        sendingMessage,
        streamingSessionId,
        streamingPersona,
        visibleStreamingText: streamingDisplay,
        hasActiveFailure: Boolean(activeStreamFailure),
        failurePersona: activeStreamFailure?.persona ?? null,
        failureError: activeStreamFailure?.error ?? null,
        hasActiveRecovery: Boolean(activeRecovery),
      }),
    [
      personaLifecycle,
      sessionId,
      selectedPersona,
      sendingMessage,
      streamingSessionId,
      streamingPersona,
      streamingDisplay,
      activeStreamFailure,
      activeRecovery,
    ],
  );
  const lifecycleCopy = useMemo(
    () => getPersonaPhaseCopy(visibleLifecycle.persona, visibleLifecycle.phase),
    [visibleLifecycle.persona, visibleLifecycle.phase],
  );

  useEffect(() => {
    const sessionChanged = sessionId !== lastSessionIdRef.current;
    lastSessionIdRef.current = sessionId;
    const countChanged = lastVisibleCountRef.current === null || visibleMessages.length !== lastVisibleCountRef.current;
    lastVisibleCountRef.current = visibleMessages.length;

    if (visibleMessages.length === 0 && !hasStreamingAssistant) {
      setIsUserScrolledUp(false);
      if (chatlogRef.current) {
        chatlogRef.current.scrollTop = 0;
      }
      return;
    }

    if (sessionChanged || countChanged) {
      setIsUserScrolledUp(false);
      bottomRef.current?.scrollIntoView({ behavior: sessionChanged ? "auto" : "smooth" });
      return;
    }

    if (streamingMessage && !isUserScrolledUp) {
      bottomRef.current?.scrollIntoView({ behavior: "auto" });
    }
  }, [sessionId, visibleMessages.length, streamingMessage, isUserScrolledUp, hasStreamingAssistant]);

  useEffect(() => {
    return () => {
      if (scrollRafRef.current !== null) window.cancelAnimationFrame(scrollRafRef.current);
    };
  }, []);

  useEffect(() => {
    if (quoteSelection && !visibleMessages.some((m) => m.id === quoteSelection.messageId)) {
      setQuoteSelection(null);
    }
  }, [quoteSelection, visibleMessages]);

  const handleRegenerateClick = (groupKey?: string, currentVersionCount?: number) => {
    if (groupKey && Number.isFinite(currentVersionCount)) {
      setSelectedAssistantIndexByGroup((current) => ({
        ...current,
        [groupKey]: Number(currentVersionCount),
      }));
    }
    void regenerateLastMessage().catch((error) => {
      console.error("Failed to regenerate message", error);
    });
  };

  const captureAssistantSelection = (event: MouseEvent<HTMLDivElement>, messageId: string) => {
    const selection = window.getSelection();
    if (!selection) {
      setQuoteSelection(null);
      return;
    }
    const selectedText = selection.toString().trim();
    if (!selectedText) {
      setQuoteSelection((current) => (current?.messageId === messageId ? null : current));
      return;
    }
    if (!isSelectionWithinTarget(selection, event.currentTarget)) return;
    setQuoteSelection({ messageId, text: selectedText });
  };

  const applyQuoteSelection = () => {
    if (!quoteSelection) return;
    window.dispatchEvent(new CustomEvent("ba:insert-quote", { detail: { text: buildQuoteMarkdown(quoteSelection.text) } }));
    setQuoteSelection(null);
    window.getSelection()?.removeAllRanges();
  };

  const handleScroll = (event: React.UIEvent<HTMLDivElement>) => {
    const el = event.currentTarget;
    const distanceFromBottom = el.scrollHeight - el.clientHeight - el.scrollTop;
    setIsUserScrolledUp(distanceFromBottom > 96);
    pendingScrollRef.current = el.scrollTop;
    if (scrollRafRef.current !== null) return;
    scrollRafRef.current = window.requestAnimationFrame(() => {
      scrollRafRef.current = null;
      if (pendingScrollRef.current !== lastReportedScrollRef.current) {
        lastReportedScrollRef.current = pendingScrollRef.current;
        onScrollYChange?.(pendingScrollRef.current);
      }
    });
  };

  const handleCopy = (content: string) => {
    void navigator.clipboard
      .writeText(content)
      .then(() => pushToast("已复制到剪贴板。", "success"))
      .catch(() => pushToast("复制失败。", "error"));
  };

  const activeStagePersona: "arona" | "plana" = visibleLifecycle.persona === "plana" ? "plana" : "arona";
  const activeWelcomePersona: "arona" | "plana" = selectedPersona === "plana" ? "plana" : "arona";
  const uiMode = profile?.ui_mode === "classic" ? "classic" : "interactive";
  const isInteractiveMode = uiMode === "interactive";
  const isWelcomeState = visibleMessages.length === 0 && !loadingMessages && !hasStreamingAssistant;

  return (
    <div
      className={`arona-chat-area${isInteractiveMode ? " is-interactive-mode" : " is-classic-mode"}`}
      data-chat-ui-mode={uiMode}
    >
      {/* Classic ("原版") compact top companion stage */}
      {!isInteractiveMode ? (
        <PersonaCompanionStage
          messageSearch={messageSearch}
          onMessageSearchChange={setMessageSearch}
          hasMessages={visibleMessages.length > 0}
          matchCount={matchedMessageIds.size}
        />
      ) : null}

      {activeSession?.parent_session_id ? (
        <div className="arona-fork-banner" role="region" aria-label="分支来源信息" data-fork-parent={activeSession.parent_session_id}>
          <span className="arona-fork-banner__info">
            <GitBranch size={14} aria-hidden="true" />
            <span>
              分支自：<strong>{parentSession?.title || "原对话"}</strong>（原会话保持不变）
            </span>
          </span>
          {parentSession ? (
            <button
              type="button"
              className="ba-button ba-button--secondary ba-button--flat ba-button--sm"
              data-action="return-parent-session"
              onClick={() => void selectSession(parentSession.id)}
            >
              <ArrowUpLeft size={14} aria-hidden="true" />
              <span>返回原会话</span>
            </button>
          ) : null}
        </div>
      ) : null}

      <div className="arona-chatlog-wrap">
        <div ref={chatlogRef} className="arona-chatlog" onScroll={handleScroll}>
        <div className={`arona-chatlog__inner${isWelcomeState ? " is-welcome" : ""}`}>
          {isWelcomeState ? (
            <div className="arona-welcome">
              <div className="arona-welcome__hero" data-welcome-persona={activeWelcomePersona}>
                <div className="arona-welcome__body">
                  <p className="ba-eyebrow">
                    SHITTIM CHEST · {activeWelcomePersona === "plana" ? "PLANA READY" : "ARONA READY"}
                  </p>
                  <h2 className="ba-heading arona-welcome__title">
                    {activeWelcomePersona === "plana"
                      ? "老师，普拉娜已就绪。"
                      : `欢迎回来，${profile?.username?.trim() || "老师"}！`}
                  </h2>
                  <p className="arona-welcome__sub">
                    {activeWelcomePersona === "plana"
                      ? "需要处理技术排查、方案权衡还是日常事务？在下方输入消息，或打开底栏「日常」查看快捷任务。"
                      : isInteractiveMode
                        ? "阿罗娜与普拉娜正在下方舞台待命！直接输入问题，或打开底栏「日常」挑选快捷任务；需要切换模型请打开右上角设置。"
                        : "阿罗娜在顶部随时待命！直接输入问题，或打开底栏「日常」挑选快捷任务；需要切换模型请打开右上角设置。"}
                  </p>
                </div>
              </div>
            </div>
          ) : null}

          {loadingMessages ? (
            <div className="arona-chat-loading" role="status">
              <span className="ba-spinner" aria-hidden="true" />
              <span>正在载入对话记录…</span>
            </div>
          ) : null}

          {renderItems.map((item) => {
            if (item.kind === "user") {
              const isMatch = matchedMessageIds.has(item.message.id);
              if (normalizedSearch && !isMatch) return null;
              return (
                <UserMessageRow
                  key={item.message.id}
                  message={item.message}
                  username={profile?.username || "老师"}
                  avatarUrl={profile?.avatar_url}
                  canMutate={!hasRegenerateInProgress}
                  isSearchMatch={isMatch}
                  onCopy={handleCopy}
                  onEditSubmit={(id, next) => void editUserMessageAndResend(id, next)}
                  onFork={(id) => void forkSessionFromMessage(id)}
                  onOpenBtw={(id) => openBtw(id)}
                />
              );
            }
            const { group } = item;
            const selectedIndex = clampVersionIndex(selectedAssistantIndexByGroup[group.groupKey], group.messages.length - 1);
            const message = group.messages[selectedIndex];
            const isMatch = matchedMessageIds.has(message.id);
            if (normalizedSearch && !isMatch) return null;
            const isAnchoredToStage =
              isInteractiveMode &&
              !hasStreamingAssistant &&
              !activeStreamFailure &&
              !normalizedSearch &&
              latestAssistantGroupKey === group.groupKey &&
              (message.persona === "arona" || message.persona === "plana") &&
              message.persona === activeStagePersona;
            return (
              <AssistantMessageRow
                key={group.groupKey}
                group={group}
                selectedIndex={selectedIndex}
                canRegenerate={!hasRegenerateInProgress && latestAssistantGroupKey === group.groupKey}
                canFork={!hasRegenerateInProgress}
                isQuoteSelected={quoteSelection?.messageId === message.id}
                isSearchMatch={isMatch}
                anchoredToStage={isAnchoredToStage}
                bubbleStyle={bubbleStyle}
                onRegenerate={handleRegenerateClick}
                onSetSelectedIndex={(key, index) =>
                  setSelectedAssistantIndexByGroup((current) => ({ ...current, [key]: index }))
                }
                onCaptureSelection={captureAssistantSelection}
                onApplyQuoteSelection={applyQuoteSelection}
                onCopyText={handleCopy}
                onFork={(id) => void forkSessionFromMessage(id)}
                onOpenBtw={(id) => openBtw(id)}
              />
            );
          })}

          {normalizedSearch && matchedMessageIds.size === 0 && visibleMessages.length > 0 ? (
            <div className="ba-content-empty">当前对话中未找到包含「{messageSearch.trim()}」的消息。</div>
          ) : null}

          {activeStreamFailure ? (
            <div
              className={`arona-msg-row is-assistant${isInteractiveMode ? " is-stage-linked" : ""}`}
              data-lifecycle-phase="error"
              data-bubble-anchor={isInteractiveMode ? "stage" : "avatar"}
            >
              {!isInteractiveMode ? <PersonaAvatar persona={visibleLifecycle.persona} /> : null}
              <div className={`arona-msg is-assistant is-error${isInteractiveMode ? " arona-msg--from-stage" : ""}`}>
                <div className="arona-msg__head">
                  <span className="arona-msg__author">{personaName(visibleLifecycle.persona)}</span>
                  <span className="ba-error">回复中断（未保存）</span>
                </div>
                <div className="arona-markdown">
                  <LazyMarkdown content={normalizeMessageMarkdown(streamFailureBody)} />
                </div>
                <div className="arona-msg__actions">
                  <button
                    type="button"
                    className="ba-button ba-button--secondary ba-button--sm"
                    onClick={() => void regenerateLastMessage()}
                  >
                    <RefreshCw size={14} aria-hidden="true" />
                    <span>重试</span>
                  </button>
                </div>
              </div>
            </div>
          ) : null}

          {showCenteredRegenerate ? (
            <div className="arona-regenerate-bar">
              <button
                type="button"
                className="ba-button ba-button--secondary"
                onClick={() => handleRegenerateClick()}
              >
                <RefreshCw size={15} aria-hidden="true" />
                <span>重新生成回复</span>
              </button>
            </div>
          ) : null}

          {activeRecovery ? (
            <div className="ba-option-note arona-recovery-banner" role="status" aria-live="polite">
              <div>
                <strong>{activeRecovery.mode === "waiting" ? "正在等待后台生成完成…" : "流式连接已中断"}</strong>
                <p className="ba-help" style={{ margin: "2px 0 0" }}>
                  {activeRecovery.last_error || "服务端可能仍在继续生成，可以重新连接流或等待结果。"}
                </p>
              </div>
              <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                {canReconnectSse ? (
                  <button type="button" className="ba-button ba-button--sm" onClick={() => void reconnectStream()}>
                    重连流
                  </button>
                ) : null}
                {canWaitForCompletion ? (
                  <button
                    type="button"
                    className="ba-button ba-button--secondary ba-button--sm"
                    onClick={() => void waitForStreamCompletion()}
                  >
                    继续等待
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}

          {hasStreamingAssistant && !activeStreamFailure ? (
            <div
              className={`arona-msg-row is-assistant is-live${isInteractiveMode ? " is-stage-linked" : ""}`}
              data-lifecycle-phase={visibleLifecycle.phase}
              data-bubble-anchor={isInteractiveMode ? "stage" : "avatar"}
            >
              {!isInteractiveMode ? <PersonaAvatar persona={visibleLifecycle.persona} /> : null}
              <div
                className={`arona-msg is-assistant is-live${bubbleStyle === "none" ? " is-clean" : " is-bordered"}${isInteractiveMode ? " arona-msg--from-stage" : ""}`}
              >
                <div className="arona-msg__head arona-msg__head--live">
                  <div className="arona-msg__head-main">
                    <span className="arona-msg__author">{personaName(visibleLifecycle.persona)}</span>
                    <span className={`arona-streaming-badge is-phase-${visibleLifecycle.phase}`}>
                      <span>{lifecycleCopy.title}</span>
                    </span>
                  </div>
                </div>

                {streamingDisplay ? (
                  <div className="arona-markdown is-streaming">
                    <LazyMarkdown content={normalizeMessageMarkdown(`${streamingDisplay} ▌`)} />
                  </div>
                ) : (
                  <div className="arona-live-placeholder" role="status" aria-live="polite">
                    <span>{lifecycleCopy.subtitle}</span>
                    <span className="arona-calm-dots" aria-hidden="true">
                      <i />
                      <i />
                      <i />
                    </span>
                  </div>
                )}
              </div>
            </div>
          ) : null}

          <div ref={bottomRef} className="arona-chatlog-bottom" />
        </div>
      </div>

      {isUserScrolledUp && visibleMessages.length > 0 ? (
          <div className="arona-scroll-bottom-wrap">
            <button
              type="button"
              className="ba-button ba-button--white ba-button--pill ba-button--sm"
              onClick={() => {
                setIsUserScrolledUp(false);
                bottomRef.current?.scrollIntoView({ behavior: "smooth" });
              }}
            >
              <ArrowDown size={15} aria-hidden="true" />
              <span>回到底部</span>
            </button>
          </div>
        ) : null}
      </div>

      {/* Interactive ("大互动版") enlarged dual-character stage + safe patrol runway directly above composer */}
      {isInteractiveMode ? (
        <PersonaInteractiveStage
          messageSearch={messageSearch}
          onMessageSearchChange={setMessageSearch}
          hasMessages={visibleMessages.length > 0}
          matchCount={matchedMessageIds.size}
        />
      ) : null}
    </div>
  );
};
