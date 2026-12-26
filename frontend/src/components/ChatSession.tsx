import { useEffect, useMemo, useRef, useState, memo } from "react";
import { useShallow } from "zustand/react/shallow";
import type { MouseEvent } from "react";
import { ArrowDown, Check, ChevronLeft, ChevronRight, Copy, FileText, Quote, RefreshCw } from "lucide-react";
import { stripThinkingContent, type ChatPersona, type Message, type MessageAttachment } from "@arona-chat/shared";
import { useStore } from "../store/useStore";
import { personaName } from "../utils/persona";
import { LazyMarkdown } from "./LazyMarkdown";
import { normalizeMessageMarkdown } from "../utils/normalizeMarkdown";
import { PersonaAvatar, SenseiAvatar } from "./PersonaAvatar";
import { PersonaSpritePlayer } from "./PersonaSpritePlayer";
import { isExplicitPersona } from "../utils/personaAssets";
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

const STARTER_CARDS: Record<
  ChatPersona,
  Array<{ num: string; tag: string; title: string; desc: string; prompt: string }>
> = {
  default: [
    {
      num: "01",
      tag: "快速开始",
      title: "梳理今日待办与重点",
      desc: "轻松开启今天在什亭之匣的对话",
      prompt: "帮我一起规划一下今天最重要的三件事吧。",
    },
    {
      num: "02",
      tag: "代码排错",
      title: "精准定位 Bug 与最小修复",
      desc: "区分静态分析与已验证结果，给出简洁补丁",
      prompt: "帮我检查一段逻辑问题：请告诉我排查思路和最小修复方案。",
    },
    {
      num: "03",
      tag: "学习辅导",
      title: "分步推导或只给一点提示",
      desc: "保留你的原解并独立核对，支持完整 LaTeX 排版",
      prompt: "我想练习一道微积分题，先给我一个思路提示，不要直接剧透最终答案。",
    },
  ],
  arona: [
    {
      num: "01",
      tag: "阿罗娜",
      title: "什亭之匣日常签到",
      desc: "顺便问问今天的草莓牛奶还在不在",
      prompt: "阿罗娜，早上好！今天的草莓牛奶没有偷偷喝光吧？我们开始处理今天的任务吧。",
    },
    {
      num: "02",
      tag: "协作整理",
      title: "拆解复杂待办清单",
      desc: "把一团乱麻理成清晰的执行步骤",
      prompt: "帮我把下面这个大目标拆成今天就能落地的 3 个小步骤，每一步简洁明了。",
    },
    {
      num: "03",
      tag: "答疑核对",
      title: "检查解题步骤",
      desc: "先看我的答案再指出最早出错的地方",
      prompt: "我做了一道数学推导，请帮我逐行核对是否有错并保留我原来的答案。",
    },
  ],
  plana: [
    {
      num: "01",
      tag: "普拉娜",
      title: "简明汇报与快速启动",
      desc: "直接切入重点、梳理风险与边界",
      prompt: "普拉娜，确认上线。请帮我用最精炼的要点梳理当前方案的潜在边界风险。",
    },
    {
      num: "02",
      tag: "技术评审",
      title: "架构取舍与方案对比",
      desc: "给出关键权衡维度与明确推荐",
      prompt: "我有两种实现路径，请帮我提炼最核心的权衡点并直接给出推荐意见。",
    },
    {
      num: "03",
      tag: "前辈日常",
      title: "聊聊阿罗娜前辈",
      desc: "不含主线剧透的什亭之匣日常交流",
      prompt: "普拉娜，阿罗娜前辈现在是不是又趴在课桌上打盹啦？顺便跟我说说你今天的状态吧。",
    },
  ],
};

const UserMessageRow = memo(
  ({
    message,
    username,
    avatarUrl,
    onCopy,
  }: {
    message: Message;
    username: string;
    avatarUrl?: string | null;
    onCopy: (text: string) => void;
  }) => {
    const [copied, setCopied] = useState(false);
    const messageTime = formatMessageTime(message.created_at);

    return (
      <div className="arona-msg-row is-user">
        <div className="arona-msg is-user">
          <div className="arona-msg__head">
            <span className="arona-msg__author">{username}</span>
            {messageTime ? <span className="arona-msg__time">{messageTime}</span> : null}
          </div>
          <MessageAttachments attachments={message.attachments ?? []} />
          <div className="arona-markdown">
            <LazyMarkdown content={normalizeMessageMarkdown(message.content)} />
          </div>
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
          </div>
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
    isQuoteSelected,
    bubbleStyle,
    onRegenerate,
    onSetSelectedIndex,
    onCaptureSelection,
    onApplyQuoteSelection,
    onCopyText,
  }: {
    group: AssistantGroup;
    selectedIndex: number;
    canRegenerate: boolean;
    isQuoteSelected: boolean;
    bubbleStyle: "none" | "border";
    onRegenerate: (groupKey: string, count: number) => void;
    onSetSelectedIndex: (groupKey: string, index: number) => void;
    onCaptureSelection: (event: MouseEvent<HTMLDivElement>, messageId: string) => void;
    onApplyQuoteSelection: () => void;
    onCopyText: (content: string) => void;
  }) => {
    const [copied, setCopied] = useState(false);
    const message = group.messages[selectedIndex];
    const displayContent = useMemo(() => stripThinkingContent(message.content), [message.content]);
    const messageTime = formatMessageTime(message.created_at);
    const canSwitchVersion = group.messages.length > 1;
    const isLatestVersion = selectedIndex >= group.messages.length - 1;

    return (
      <div className="arona-msg-row is-assistant">
        <PersonaAvatar persona={message.persona} />
        <div className={`arona-msg is-assistant${bubbleStyle === "none" ? " is-clean" : " is-bordered"}`}>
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
                {/* Fixed inverted disabled condition from upstream! */}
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
    sendMessage,
    previewAronaAngry,
    regenerateLastMessage,
    reconnectStream,
    waitForStreamCompletion,
    pushToast,
  } = useStore(
    useShallow((state) => ({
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
      sendMessage: state.sendMessage,
      previewAronaAngry: state.previewAronaAngry,
      regenerateLastMessage: state.regenerateLastMessage,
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
  const [welcomeGreetingDone, setWelcomeGreetingDone] = useState(true);
  const [welcomePlayKey, setWelcomePlayKey] = useState(0);
  const prevWelcomePersonaRef = useRef<ChatPersona>(selectedPersona);

  useEffect(() => {
    if (prevWelcomePersonaRef.current !== selectedPersona) {
      prevWelcomePersonaRef.current = selectedPersona;
      if (isExplicitPersona(selectedPersona)) {
        const reduced =
          typeof window !== "undefined" &&
          typeof window.matchMedia === "function" &&
          window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        if (!reduced) {
          setWelcomeGreetingDone(false);
          setWelcomePlayKey((k) => k + 1);
          return;
        }
      }
      setWelcomeGreetingDone(true);
    }
  }, [selectedPersona]);

  const visibleMessages = useMemo(() => messages.filter((item) => item.role !== "system"), [messages]);
  const renderItems = useMemo(() => buildRenderItems(visibleMessages), [visibleMessages]);
  const lastVisibleCountRef = useRef<number | null>(null);
  const lastSessionIdRef = useRef<typeof sessionId | null>(null);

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
  }, [sessionId, visibleMessages.length, streamingMessage, isUserScrolledUp]);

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

  const starterCards = STARTER_CARDS[selectedPersona] || STARTER_CARDS.default;
  const welcomePersonaExplicit = isExplicitPersona(selectedPersona);
  const isWelcomeAngryPreview =
    selectedPersona === "arona" && visibleLifecycle.phase === "angry" && visibleMessages.length === 0;
  const welcomeVisualMode = isWelcomeAngryPreview
    ? "angry"
    : welcomePersonaExplicit && !welcomeGreetingDone
      ? "greeting"
      : "idle";
  const showPostRequestFeedback =
    !hasStreamingAssistant &&
    !activeStreamFailure &&
    !activeRecovery &&
    !isWelcomeAngryPreview &&
    (visibleLifecycle.phase === "success" ||
      visibleLifecycle.phase === "angry" ||
      visibleLifecycle.phase === "cancelled" ||
      visibleLifecycle.phase === "error");

  return (
    <div className="arona-chat-area">
      <div ref={chatlogRef} className="arona-chatlog" onScroll={handleScroll}>
        <div className="arona-chatlog__inner">
          {visibleMessages.length === 0 && !loadingMessages && !hasStreamingAssistant ? (
            <div className="arona-welcome">
              <div
                className="arona-welcome__hero"
                data-welcome-persona={selectedPersona}
                data-lifecycle-phase={isWelcomeAngryPreview ? "angry" : "idle"}
              >
                {welcomePersonaExplicit ? (
                  <PersonaSpritePlayer
                    persona={selectedPersona}
                    mode={welcomeVisualMode}
                    size="hero"
                    playKey={isWelcomeAngryPreview ? visibleLifecycle.seq : welcomePlayKey}
                    onClipComplete={() => {
                      if (!isWelcomeAngryPreview) setWelcomeGreetingDone(true);
                    }}
                    label={
                      isWelcomeAngryPreview
                        ? "阿罗娜气鼓鼓表情预览"
                        : selectedPersona === "plana"
                          ? "普拉娜待机动作"
                          : "阿罗娜待机动作"
                    }
                  />
                ) : (
                  <PersonaAvatar persona="default" size="lg" />
                )}
                <div className="arona-welcome__body">
                  <div className="arona-welcome__eyebrow-row">
                    <p className="ba-eyebrow">
                      SHITTIM CHEST ·{" "}
                      {selectedPersona === "plana"
                        ? "PLANA READY"
                        : selectedPersona === "arona"
                          ? "ARONA READY"
                          : "SCHALE TERMINAL"}
                    </p>
                    {selectedPersona === "arona" ? (
                      <button
                        type="button"
                        className="ba-button ba-button--ghost ba-button--sm arona-angry-preview-btn"
                        data-action="preview-arona-angry"
                        disabled={sendingMessage || isWelcomeAngryPreview}
                        onClick={previewAronaAngry}
                        title="主动预览阿罗娜罕用生气表情（单次播放约 1.86 秒后恢复待机）"
                      >
                        {isWelcomeAngryPreview ? "气鼓鼓中…" : "表情预览：气鼓鼓"}
                      </button>
                    ) : null}
                  </div>
                  <h2 className="ba-heading arona-welcome__title">
                    {isWelcomeAngryPreview
                      ? "哼，阿罗娜气鼓鼓的！"
                      : selectedPersona === "plana"
                        ? "老师，普拉娜已就绪。"
                        : `欢迎回来，${profile?.username?.trim() || "老师"}！`}
                  </h2>
                  <p className="arona-welcome__sub">
                    {isWelcomeAngryPreview
                      ? "罕用角色情绪表现，约 1.86 秒单次播放后自动恢复正常待机。"
                      : selectedPersona === "plana"
                        ? "需要处理技术排查、方案权衡还是日常事务？随时告诉我。"
                        : selectedPersona === "arona"
                          ? "阿罗娜在什亭之匣随时待命！直接输入问题，或点选下方快捷任务开始。"
                          : "什亭之匣终端已就绪，遵循当前默认人设配置；可在顶栏随时切换阿罗娜或普拉娜。"}
                  </p>
                </div>
              </div>

              <div className="arona-starter-grid" role="list" aria-label="快捷开场任务">
                {starterCards.map((card) => (
                  <article key={card.num} className="ba-card arona-starter-card" role="listitem">
                    <span className="ba-card__number" aria-hidden="true">
                      {card.num}
                    </span>
                    <div className="ba-card__content">
                      <span className="ba-tag">{card.tag}</span>
                      <h3>{card.title}</h3>
                      <p>{card.desc}</p>
                    </div>
                    <button
                      type="button"
                      className="ba-button ba-button--card"
                      disabled={sendingMessage}
                      onClick={() => void sendMessage(card.prompt)}
                    >
                      开始
                    </button>
                  </article>
                ))}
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
              return (
                <UserMessageRow
                  key={item.message.id}
                  message={item.message}
                  username={profile?.username || "老师"}
                  avatarUrl={profile?.avatar_url}
                  onCopy={handleCopy}
                />
              );
            }
            const { group } = item;
            const selectedIndex = clampVersionIndex(selectedAssistantIndexByGroup[group.groupKey], group.messages.length - 1);
            const message = group.messages[selectedIndex];
            return (
              <AssistantMessageRow
                key={group.groupKey}
                group={group}
                selectedIndex={selectedIndex}
                canRegenerate={!hasRegenerateInProgress && latestAssistantGroupKey === group.groupKey}
                isQuoteSelected={quoteSelection?.messageId === message.id}
                bubbleStyle={bubbleStyle}
                onRegenerate={handleRegenerateClick}
                onSetSelectedIndex={(key, index) =>
                  setSelectedAssistantIndexByGroup((current) => ({ ...current, [key]: index }))
                }
                onCaptureSelection={captureAssistantSelection}
                onApplyQuoteSelection={applyQuoteSelection}
                onCopyText={handleCopy}
              />
            );
          })}

          {activeStreamFailure ? (
            <div className="arona-msg-row is-assistant" data-persona-stage={visibleLifecycle.persona} data-lifecycle-phase="error">
              <PersonaAvatar persona={visibleLifecycle.persona} />
              <div className="arona-msg is-assistant is-error">
                <div className="arona-msg__head">
                  <span className="arona-msg__author">{personaName(visibleLifecycle.persona)}</span>
                  <span className="ba-error">回复中断（未保存）</span>
                </div>
                <div className="arona-presence-stage is-phase-error" role="status" aria-live="polite">
                  {isExplicitPersona(visibleLifecycle.persona) ? (
                    <PersonaSpritePlayer
                      persona={visibleLifecycle.persona}
                      mode="error"
                      size="stage"
                      playKey={visibleLifecycle.seq}
                      label={lifecycleCopy.ariaLabel}
                    />
                  ) : null}
                  <div className="arona-presence-stage__copy">
                    <strong>{lifecycleCopy.title}</strong>
                    <span>{lifecycleCopy.subtitle}</span>
                  </div>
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

          {showPostRequestFeedback ? (
            <div
              className={`arona-persona-feedback is-phase-${visibleLifecycle.phase}`}
              role="status"
              aria-live="polite"
              data-persona-stage={visibleLifecycle.persona}
              data-lifecycle-phase={visibleLifecycle.phase}
            >
              {isExplicitPersona(visibleLifecycle.persona) ? (
                <PersonaSpritePlayer
                  persona={visibleLifecycle.persona}
                  mode={visibleLifecycle.phase}
                  size={visibleLifecycle.phase === "error" || visibleLifecycle.phase === "angry" ? "stage" : "compact"}
                  playKey={visibleLifecycle.seq}
                  label={lifecycleCopy.ariaLabel}
                />
              ) : (
                <PersonaAvatar persona="default" size="sm" />
              )}
              <div className="arona-persona-feedback__copy">
                <strong>{lifecycleCopy.title}</strong>
                <span>{visibleLifecycle.detail || lifecycleCopy.subtitle}</span>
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
              className="arona-msg-row is-assistant is-live"
              data-persona-stage={visibleLifecycle.persona}
              data-lifecycle-phase={visibleLifecycle.phase}
            >
              <PersonaAvatar persona={visibleLifecycle.persona} />
              <div className={`arona-msg is-assistant is-live${bubbleStyle === "none" ? " is-clean" : " is-bordered"}`}>
                <div className="arona-msg__head arona-msg__head--live">
                  <div className="arona-msg__head-main">
                    <span className="arona-msg__author">{personaName(visibleLifecycle.persona)}</span>
                    {streamingDisplay ? (
                      <span className={`arona-streaming-badge is-phase-${visibleLifecycle.phase}`}>
                        <span>{lifecycleCopy.title}</span>
                      </span>
                    ) : null}
                  </div>

                  {streamingDisplay ? (
                    <div className="arona-live-companion is-responding" aria-live="polite">
                      {isExplicitPersona(visibleLifecycle.persona) ? (
                        <PersonaSpritePlayer
                          persona={visibleLifecycle.persona}
                          mode="responding"
                          size="compact"
                          playKey={visibleLifecycle.seq}
                          label={lifecycleCopy.ariaLabel}
                        />
                      ) : (
                        <span className="ba-spinner" aria-hidden="true" />
                      )}
                    </div>
                  ) : null}
                </div>

                {streamingDisplay ? (
                  <div className="arona-markdown is-streaming">
                    <LazyMarkdown content={normalizeMessageMarkdown(`${streamingDisplay} ▌`)} />
                  </div>
                ) : (
                  <div className={`arona-presence-stage is-phase-${visibleLifecycle.phase}`} role="status" aria-live="polite">
                    {isExplicitPersona(visibleLifecycle.persona) ? (
                      <PersonaSpritePlayer
                        persona={visibleLifecycle.persona}
                        mode={visibleLifecycle.phase}
                        size="stage"
                        playKey={visibleLifecycle.seq}
                        label={lifecycleCopy.ariaLabel}
                      />
                    ) : (
                      <span className="arona-presence-spinner">
                        <span className="ba-spinner" aria-hidden="true" />
                      </span>
                    )}
                    <div className="arona-presence-stage__copy">
                      <strong>{lifecycleCopy.title}</strong>
                      <span>{lifecycleCopy.subtitle}</span>
                      <span className="arona-calm-dots" aria-hidden="true">
                        <i />
                        <i />
                        <i />
                      </span>
                    </div>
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
  );
};
