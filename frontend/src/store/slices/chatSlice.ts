import type { StateCreator } from "zustand";
import {
  type Store,
  type Session,
  type Message,
  type StreamRecoveryState,
  type StreamFailureState,
  type StreamSubmitResponse,
  type MessageAttachment,
  type StreamRecoveryLookupResponse,
  ZERO_SESSION_USAGE,
  STREAM_INFLIGHT_MAX_AGE_MS,
  ensureToken,
  requestJson,
  fetchSessionMessages,
  loadInflightStream,
  isRecentUserMessage,
  consumeChatStream,
  abortActiveChatStream,
  API_URL,
  extractLastThinkingTopic,
  normalizeCursorSequence,
  persistInflightStream,
  buildStreamFailureState,
  resolveRecoveryUserMessageCreatedAt,
  buildDisconnectedRecoveryState,
  fetchStreamRecovery,
  waitForAssistantMessage,
  calcBudgetStatus,
  resolveMaxOutputTokensOverride,
  warnBudget,
  replaceMessageId,
  getErrorMessage,
  PREVIEW_RESPONSE_TEXTS,
  PREVIEW_STREAM_CHUNK_DELAY_MS,
  previewSessionMessages,
} from "../useStore";
import { stripThinkingContent, type ChatPersona } from "@arona-chat/shared";
import { readPersona, savePersona, previewPersonaReply } from "../../utils/persona";
import {
  advanceSubmittingToThinking,
  advanceToResponding,
  ANGRY_SETTLE_DELAY_MS,
  CANCELLED_SETTLE_DELAY_MS,
  createLifecycleEntry,
  isolateLifecycleOnPersonaSwitch,
  isolateLifecycleOnSessionSwitch,
  resolveCompletionLifecyclePhase,
  settleTransientLifecycle,
  SUBMIT_TO_THINKING_DELAY_MS,
  SUCCESS_SETTLE_DELAY_MS,
  type PersonaLifecycleEntry,
} from "../../utils/personaLifecycle";
import { SESSION_TITLE_MAX_LENGTH } from "../../constants/session";

export interface ChatSliceState {
  sessions: Session[];
  sessionsHasMore: boolean;
  sessionsLoadingMore: boolean;
  sessionId: string | null;
  messages: Message[];
  loadingMessages: boolean;
  sendingMessage: boolean;
  selectedPersona: ChatPersona;
  streamingSessionId: string | null;
  streamingPersona: ChatPersona | null;
  personaLifecycle: PersonaLifecycleEntry | null;
  streamingMessage: string;
  streamingReasoning: string;
  streamingThinkingTopic: string;
  streamRecovery: StreamRecoveryState | null;
  streamFailure: StreamFailureState | null;
}

export interface ChatSliceActions {
  setSelectedPersona: (persona: ChatPersona) => void;
  previewAronaAngry: () => void;
  refreshSessions: () => Promise<void>;
  loadMoreSessions: () => Promise<void>;
  selectSession: (sessionId: string) => Promise<void>;
  clearSession: () => void;
  sendMessage: (content: string, attachments?: MessageAttachment[]) => Promise<void>;
  stopStreaming: () => void;
  regenerateLastMessage: () => Promise<void>;
  editUserMessageAndResend: (userMessageId: string, nextContent: string) => Promise<void>;
  forkSessionFromMessage: (messageId: string) => Promise<Session | null>;
  reconnectStream: () => Promise<void>;
  waitForStreamCompletion: () => Promise<void>;
  renameSession: (sessionId: string, title: string) => Promise<void>;
  autoGenerateSessionTitle: (sessionId: string) => Promise<void>;
  archiveSession: (sessionId: string, archived?: boolean) => Promise<void>;
  pinSession: (sessionId: string, pinned?: boolean) => Promise<void>;
  listShares: (sessionId: string) => Promise<import("@arona-chat/shared").ChatShare[]>;
  createShare: (sessionId: string, payload?: { allow_attachments?: boolean; theme?: string; expires_in_seconds?: number | null }) => Promise<import("@arona-chat/shared").ChatShare>;
  updateShare: (token: string, payload: { allow_attachments?: boolean; theme?: string; expires_in_seconds?: number | null }) => Promise<void>;
  deleteShare: (token: string) => Promise<void>;
}

export type ChatSlice = ChatSliceState & ChatSliceActions;

let previewStreamCancelRequested = false;
let lifecycleThinkingTimer: ReturnType<typeof setTimeout> | null = null;
let lifecycleSettleTimer: ReturnType<typeof setTimeout> | null = null;

const clearLifecycleTimers = () => {
  if (lifecycleThinkingTimer !== null) {
    clearTimeout(lifecycleThinkingTimer);
    lifecycleThinkingTimer = null;
  }
  if (lifecycleSettleTimer !== null) {
    clearTimeout(lifecycleSettleTimer);
    lifecycleSettleTimer = null;
  }
};

export const createChatSlice: StateCreator<Store, [], [], ChatSlice> = (set, get) => {
  const beginRequestLifecycle = (sessionId: string | null, persona: ChatPersona, thinkingDelayMs = SUBMIT_TO_THINKING_DELAY_MS) => {
    clearLifecycleTimers();
    const entry = createLifecycleEntry(get().personaLifecycle, sessionId, persona, "submitting");
    set({
      streamingSessionId: sessionId,
      streamingPersona: persona,
      personaLifecycle: entry,
    });
    lifecycleThinkingTimer = setTimeout(() => {
      lifecycleThinkingTimer = null;
      set((state) => ({
        personaLifecycle: advanceSubmittingToThinking(state.personaLifecycle, entry.seq),
      }));
    }, thinkingDelayMs);
  };

  const markRespondingIfVisible = (sessionId: string | null, persona: ChatPersona, nextContent: string) => {
    if (!stripThinkingContent(nextContent).trim()) return;
    if (lifecycleThinkingTimer !== null) {
      clearTimeout(lifecycleThinkingTimer);
      lifecycleThinkingTimer = null;
    }
    set((state) => ({
      personaLifecycle: advanceToResponding(state.personaLifecycle, sessionId, persona),
    }));
  };

  const finishRequestLifecycle = (
    sessionId: string | null,
    persona: ChatPersona,
    terminalPhase: "success" | "cancelled" | "error" | "angry",
    detail: string | null = null,
  ) => {
    clearLifecycleTimers();
    const entry = createLifecycleEntry(get().personaLifecycle, sessionId, persona, terminalPhase, detail);
    set({
      streamingSessionId: null,
      personaLifecycle: entry,
    });
    if (terminalPhase === "success" || terminalPhase === "cancelled" || terminalPhase === "angry") {
      const delay =
        terminalPhase === "angry"
          ? ANGRY_SETTLE_DELAY_MS
          : terminalPhase === "success"
            ? SUCCESS_SETTLE_DELAY_MS
            : CANCELLED_SETTLE_DELAY_MS;
      lifecycleSettleTimer = setTimeout(() => {
        lifecycleSettleTimer = null;
        set((state) => ({
          personaLifecycle: settleTransientLifecycle(state.personaLifecycle, entry.seq),
        }));
      }, delay);
    }
  };

  return {
  sessions: [],
  sessionsHasMore: false,
  sessionsLoadingMore: false,
  sessionId: null,
  messages: [],
  loadingMessages: false,
  sendingMessage: false,
  selectedPersona: readPersona(),
  streamingSessionId: null,
  streamingPersona: null,
  personaLifecycle: null,
  setSelectedPersona: (persona) => {
    if (get().sendingMessage) return;
    clearLifecycleTimers();
    savePersona(persona);
    set((state) => ({
      selectedPersona: persona,
      personaLifecycle: isolateLifecycleOnPersonaSwitch(state.personaLifecycle, persona),
    }));
  },
  previewAronaAngry: () => {
    if (get().sendingMessage || get().selectedPersona !== "arona") return;
    finishRequestLifecycle(get().sessionId, "arona", "angry");
  },
  streamingMessage: "",
  streamingReasoning: "",
  streamingThinkingTopic: "",
  streamRecovery: null,
  streamFailure: null,

  refreshSessions: async () => {
    if (get().previewMode) {
      return;
    }
    const token = ensureToken(get().token);
    const includeArchived = get().showArchivedSessions ? "1" : "0";
    const data = await requestJson<{ sessions: Session[]; has_more: boolean }>(
      `/api/sessions?include_archived=${includeArchived}&limit=50&offset=0`,
      {
        method: "GET",
        token,
      },
    );
    set({ sessions: data.sessions || [], sessionsHasMore: Boolean(data.has_more) });
  },

  loadMoreSessions: async () => {
    if (get().previewMode || !get().sessionsHasMore || get().sessionsLoadingMore) {
      return;
    }
    set({ sessionsLoadingMore: true });
    try {
      const token = ensureToken(get().token);
      const includeArchived = get().showArchivedSessions ? "1" : "0";
      const offset = get().sessions.length;
      const data = await requestJson<{ sessions: Session[]; has_more: boolean }>(
        `/api/sessions?include_archived=${includeArchived}&limit=50&offset=${offset}`,
        {
          method: "GET",
          token,
        },
      );
      set((state) => ({
        sessions: [...state.sessions, ...(data.sessions || [])],
        sessionsHasMore: Boolean(data.has_more),
      }));
    } finally {
      set({ sessionsLoadingMore: false });
    }
  },

  selectSession: async (sessionId) => {
    if (get().previewMode) {
      const messages = previewSessionMessages.get(sessionId) ?? [];
      set((state) => ({
        sessionId,
        messages,
        streamingPersona: state.streamingSessionId === sessionId ? state.streamingPersona : null,
        personaLifecycle: isolateLifecycleOnSessionSwitch(state.personaLifecycle, sessionId),
        loadingMessages: false,
        streamingMessage: state.streamingSessionId === sessionId ? state.streamingMessage : "",
        streamingReasoning: "",
        streamingThinkingTopic: "",
        sessionUsage: ZERO_SESSION_USAGE,
        streamRecovery: null,
        streamFailure: null,
      }));
      get().syncBtwForSession(sessionId, messages);
      return;
    }
    const token = ensureToken(get().token);
    const isSameSession = get().sessionId === sessionId;
    set((state) => ({
      sessionId,
      streamingPersona: isSameSession || state.streamingSessionId === sessionId ? state.streamingPersona : null,
      personaLifecycle: isolateLifecycleOnSessionSwitch(state.personaLifecycle, sessionId),
      loadingMessages: true,
      streamingMessage: isSameSession || state.streamingSessionId === sessionId ? state.streamingMessage : "",
      streamingReasoning: "",
      streamRecovery: null,
      streamFailure: null,
    }));
    try {
      const currentMessages = await fetchSessionMessages(token, sessionId);
      set({ messages: currentMessages });
      get().syncBtwForSession(sessionId, currentMessages);
      try {
        await get().refreshUsage();
        await get().refreshSessionUsage(sessionId);
      } catch {
        set({ sessionUsage: ZERO_SESSION_USAGE });
      }
      const inflight = loadInflightStream(sessionId);
      const latestVisibleMessage = [...currentMessages].reverse().find((message) => message.role !== "system");
      const recentUserMessage = isRecentUserMessage(latestVisibleMessage)
        && Date.now() - Number(latestVisibleMessage.created_at) <= STREAM_INFLIGHT_MAX_AGE_MS
        ? latestVisibleMessage
        : null;

      if (inflight && inflight.job_id) {
        const currentContent = get().streamingMessage;
        const currentReasoning = get().streamingReasoning;
        const resumePersona = get().streamingPersona ?? get().selectedPersona;
        set({ sendingMessage: true, streamFailure: null });
        beginRequestLifecycle(sessionId, resumePersona);
        try {
          const resumeCursor = normalizeCursorSequence(inflight.cursor);
          const cursorToUse = (currentContent || currentReasoning) ? resumeCursor.cursor : "";
          const streamResult = await consumeChatStream(
            get().token,
            sessionId,
            inflight.job_id,
            cursorToUse,
            get().logLevel,
            (nextContent) => {
              markRespondingIfVisible(sessionId, resumePersona, nextContent);
              if (get().sessionId === sessionId) set({ streamingMessage: nextContent });
            },
            (nextReasoning) => {
              if (get().sessionId === sessionId) set({ streamingReasoning: nextReasoning, streamingThinkingTopic: extractLastThinkingTopic(nextReasoning) });
            },
            currentContent,
            currentReasoning,
          );
          const persistedUserMessageId = streamResult.userMessageId ?? inflight.user_message_id;
          if (streamResult.failure) {
            persistInflightStream(sessionId, null);
            finishRequestLifecycle(sessionId, resumePersona, "error", streamResult.failure);
            set({
              messages: currentMessages,
              streamingMessage: streamResult.content,
              streamingReasoning: streamResult.reasoning,
              streamRecovery: null,
              streamFailure: buildStreamFailureState(
                sessionId,
                inflight.job_id,
                persistedUserMessageId,
                resolveRecoveryUserMessageCreatedAt(currentMessages, persistedUserMessageId),
                streamResult.failure,
                streamResult.content,
                streamResult.reasoning,
                resumePersona,
              ),
            });
            await get().refreshSessions();
            await get().refreshUsage();
            await get().refreshSessionUsage(sessionId);
            return;
          }
          if (streamResult.warning) {
            const latestCursor = normalizeCursorSequence(streamResult.cursor).cursor;
            persistInflightStream(sessionId, {
              session_id: sessionId,
              job_id: inflight.job_id,
              cursor: latestCursor,
              user_message_id: persistedUserMessageId,
              created_at: Date.now(),
            });
            finishRequestLifecycle(sessionId, resumePersona, "error", "流式连接已中断");
            set({
              streamRecovery: {
                session_id: sessionId,
                job_id: inflight.job_id,
                cursor: latestCursor,
                user_message_id: persistedUserMessageId,
                user_message_created_at: resolveRecoveryUserMessageCreatedAt(get().messages, persistedUserMessageId),
                new_session: false,
                created_at: Date.now(),
                mode: "disconnected",
                last_error: "SSE disconnected. You can reconnect to Durable Object or wait for completion.",
              },
            });
          } else {
            persistInflightStream(sessionId, null);
            const refreshedMessages = await fetchSessionMessages(ensureToken(get().token), sessionId);
            finishRequestLifecycle(sessionId, resumePersona, "success");
            set({
              messages: refreshedMessages,
              streamingMessage: "",
              streamingReasoning: "",
              streamRecovery: null,
            });
            await get().refreshSessions();
            await get().refreshUsage();
            await get().refreshSessionUsage(sessionId);
          }
        } catch (resumeError) {
          persistInflightStream(sessionId, {
            session_id: sessionId,
            job_id: inflight.job_id,
            cursor: normalizeCursorSequence(inflight.cursor).cursor,
            user_message_id: inflight.user_message_id,
            created_at: Date.now(),
          });
          finishRequestLifecycle(sessionId, resumePersona, "error", getErrorMessage(resumeError));
          set({
            streamRecovery: {
              session_id: sessionId,
              job_id: inflight.job_id,
              cursor: normalizeCursorSequence(inflight.cursor).cursor,
              user_message_id: inflight.user_message_id,
              user_message_created_at: resolveRecoveryUserMessageCreatedAt(get().messages, inflight.user_message_id),
              new_session: false,
              created_at: Date.now(),
              mode: "disconnected",
              last_error: `Failed to recover streaming session: ${getErrorMessage(resumeError)}`,
            },
            streamingMessage: "",
            streamingReasoning: "",
          });
          get().pushToast(`Failed to recover streaming session: ${getErrorMessage(resumeError)}`, "error");
        } finally {
          set({ sendingMessage: false });
        }
      } else if (inflight || recentUserMessage) {
        let recoveryRecord: StreamRecoveryLookupResponse | null = null;
        for (let attempt = 0; attempt < 6; attempt += 1) {
          recoveryRecord = await fetchStreamRecovery(token, sessionId);
          if (recoveryRecord) {
            break;
          }
          if (attempt < 5) {
            await new Promise((resolve) => { window.setTimeout(resolve, 500); });
          }
        }

        if (recoveryRecord && (recoveryRecord.state === "queued" || recoveryRecord.state === "running")) {
          const resolvedCursor = normalizeCursorSequence(recoveryRecord.cursor).cursor;
          persistInflightStream(sessionId, {
            session_id: sessionId,
            job_id: recoveryRecord.job_id,
            cursor: resolvedCursor,
            user_message_id: recoveryRecord.user_message_id,
            created_at: Date.now(),
          });
          set({
            streamRecovery: buildDisconnectedRecoveryState(
              sessionId,
              recoveryRecord.job_id,
              resolvedCursor,
              recoveryRecord.user_message_id,
              resolveRecoveryUserMessageCreatedAt(currentMessages, recoveryRecord.user_message_id),
              "SSE disconnected. You can reconnect to Durable Object or wait for completion.",
            ),
            streamFailure: null,
          });
          return;
        }

        const recoveryUserMessageId = inflight?.user_message_id ?? recentUserMessage?.id ?? null;
        const hasRecoveryJob = Boolean(inflight?.job_id);
        const recoveryCreatedAt = resolveRecoveryUserMessageCreatedAt(currentMessages, recoveryUserMessageId)
          ?? (inflight ? Number(inflight.created_at) : null)
          ?? (recentUserMessage ? Number(recentUserMessage.created_at) : null);
        if (hasRecoveryJob && recoveryUserMessageId) {
          set({
            streamRecovery: buildDisconnectedRecoveryState(
              sessionId,
              inflight?.job_id ?? null,
              normalizeCursorSequence(inflight?.cursor ?? "").cursor,
              recoveryUserMessageId,
              Number.isFinite(recoveryCreatedAt) ? recoveryCreatedAt : null,
              inflight?.job_id
                ? "SSE disconnected. You can reconnect to Durable Object or wait for completion."
                : "The backend may still be generating. You can wait for completion.",
            ),
            streamFailure: null,
          });
        }
      }
    } catch (error) {
      get().pushToast(getErrorMessage(error), "error");
      throw error;
    } finally {
      set({ loadingMessages: false });
    }
  },

  clearSession: () => {
    previewStreamCancelRequested = true;
    clearLifecycleTimers();
    warnBudget(get());
    set((state) => ({
      sessionId: null,
      streamingPersona: null,
      personaLifecycle: isolateLifecycleOnSessionSwitch(state.personaLifecycle, null),
      messages: [],
      streamingMessage: "",
      streamingReasoning: "",
      loadingMessages: false,
      sessionUsage: ZERO_SESSION_USAGE,
      streamRecovery: null,
      streamFailure: null,
    }));
    get().syncBtwForSession(null, []);
  },

  stopStreaming: () => {
    if (!get().sendingMessage) return;
    previewStreamCancelRequested = true;
    abortActiveChatStream();
    const partial = get().streamingMessage;
    const currentSessionId = get().sessionId;
    const token = get().token;
    if (currentSessionId && !get().previewMode && token) {
      void fetch(`${API_URL}/api/chat/stream/cancel`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ session_id: currentSessionId }),
      }).catch(() => {});
    }
    const persona = get().streamingPersona ?? get().selectedPersona;
    const selectedModelId = get().selectedModel;
    const selectedModelLabel = get().models.find((m) => m.id === selectedModelId)?.name || selectedModelId;
    if (partial.trim() && currentSessionId) {
      const partialMessage: Message = {
        id: crypto.randomUUID(),
        session_id: currentSessionId,
        role: "assistant",
        content: stripThinkingContent(partial),
        attachments: [],
        created_at: Date.now(),
        model: selectedModelLabel,
        persona,
        reasoning_summary: null,
      };
      set((state) => ({
        messages: [...state.messages, partialMessage],
        streamingMessage: "",
        streamingReasoning: "",
        streamingThinkingTopic: "",
        sendingMessage: false,
      }));
    } else {
      set({
        streamingMessage: "",
        streamingReasoning: "",
        streamingThinkingTopic: "",
        sendingMessage: false,
      });
    }
    finishRequestLifecycle(currentSessionId, persona, "cancelled");
    get().pushToast("已停止当前流式接收。", "info");
  },

  sendMessage: async (content, attachments = []) => {
    const persona = get().selectedPersona;
    const trimmedContent = content.trim();
    if ((trimmedContent.length === 0 && attachments.length === 0) || get().sendingMessage) {
      return;
    }

    if (get().previewMode) {
      let currentSessionId = get().sessionId;
      let newSession = false;
      if (!currentSessionId) {
        currentSessionId = crypto.randomUUID();
        newSession = true;
        set({ sessionId: currentSessionId, sessionUsage: ZERO_SESSION_USAGE });
      }
      const userMessage: Message = {
        id: crypto.randomUUID(),
        session_id: currentSessionId,
        role: "user",
        content: trimmedContent,
        attachments,
        created_at: Date.now(),
        model: null,
      };
      set((state) => ({
        sendingMessage: true,
        streamingSessionId: currentSessionId,
        streamingPersona: persona,
        streamingMessage: "",
        streamingReasoning: "",
        streamingThinkingTopic: "",
        streamFailure: null,
        streamRecovery: null,
        messages: [...state.messages, userMessage]
      }));
      beginRequestLifecycle(currentSessionId, persona, 160);
      previewStreamCancelRequested = false;
      try {
        // Brief realistic waiting/thinking beat before synthetic preview chunks begin
        await new Promise<void>((resolve) => { window.setTimeout(resolve, 260); });
        if (previewStreamCancelRequested) {
          return;
        }
        const responseText = previewPersonaReply(persona, PREVIEW_RESPONSE_TEXTS[Math.floor(Math.random() * PREVIEW_RESPONSE_TEXTS.length)]);
        let streamed = "";
        const chunkSize = 4;
        for (let i = 0; i < responseText.length; i += chunkSize) {
          if (previewStreamCancelRequested) {
            return;
          }
          await new Promise<void>((resolve) => { window.setTimeout(resolve, PREVIEW_STREAM_CHUNK_DELAY_MS); });
          if (previewStreamCancelRequested) {
            return;
          }
          streamed += responseText.slice(i, i + chunkSize);
          markRespondingIfVisible(currentSessionId, persona, streamed);
          set({ streamingMessage: streamed });
        }
        const assistantMessage: Message = {
          id: crypto.randomUUID(),
          session_id: currentSessionId,
          role: "assistant",
          content: streamed,
          attachments: [],
          created_at: Date.now(),
          model: get().selectedModel,
          persona,
          reasoning_summary: null,
        };
        set((state) => ({
          messages: [...state.messages, assistantMessage],
          streamingMessage: "",
          streamingReasoning: "",
          sessionUsage: { total_tokens: state.sessionUsage.total_tokens + 50, total_cost_usd: state.sessionUsage.total_cost_usd + 0.0001 },
        }));
        finishRequestLifecycle(currentSessionId, persona, resolveCompletionLifecyclePhase(persona, streamed));
        const finalMessages = get().messages.filter((m) => m.session_id === currentSessionId);
        previewSessionMessages.set(currentSessionId, finalMessages);
        if (newSession) {
          const newSessionItem: Session = { id: currentSessionId, title: trimmedContent.slice(0, 40) || "New Chat", created_at: Date.now(), archived_at: null, pinned_at: null };
          set((state) => ({ sessions: [newSessionItem, ...state.sessions] }));
        }
      } finally {
        set({ sendingMessage: false });
      }
      return;
    }

    const token = ensureToken(get().token);
    let sessionId = get().sessionId;
    let newSession = false;

    if (!sessionId) {
      sessionId = crypto.randomUUID();
      newSession = true;
      set({ sessionId, sessionUsage: ZERO_SESSION_USAGE });
    }

    const userMessage: Message = {
      id: crypto.randomUUID(),
      session_id: sessionId,
      role: "user",
      content: trimmedContent,
      attachments,
      created_at: Date.now(),
      model: null,
    };

    set((state) => ({
      sendingMessage: true,
      streamingSessionId: sessionId,
      streamingPersona: persona,
      streamingMessage: "",
      streamingReasoning: "",
      streamingThinkingTopic: "",
      streamFailure: null,
      streamRecovery: null,
      messages: [...state.messages, userMessage],
    }));
    beginRequestLifecycle(sessionId, persona);

    try {
      const budgetStatus = calcBudgetStatus(
        get().dailyUsage,
        get().chatSettings,
        get().models,
        get().selectedModel,
      );
      const dynamicMax = resolveMaxOutputTokensOverride(get().chatSettings, budgetStatus);
      if (budgetStatus.available_output_tokens !== null && budgetStatus.available_output_tokens < 4000) {
        const ok = window.confirm(`当前可用输出约 ${(budgetStatus.available_output_tokens ?? 0)} tokens，继续可能被阻断。是否继续？`);
        if (!ok) {
          throw new Error("已取消发送：预算剩余不足。");
        }
      }
      persistInflightStream(sessionId, {
        session_id: sessionId,
        job_id: null,
        cursor: "",
        user_message_id: userMessage.id,
        created_at: Date.now(),
      });
      const submit = await requestJson<StreamSubmitResponse>("/api/chat/stream", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        token,
        body: JSON.stringify({
          session_id: sessionId,
          message: trimmedContent,
          attachments,
          new_session: newSession,
          request_source: "send_message",
          persona,
          model: get().selectedModel,
          max_output_tokens_override: dynamicMax,
          client_request_id: userMessage.id,
        }),
      });
      const jobId = submit.job_id;
      const normalizedSubmitCursor = normalizeCursorSequence(submit.cursor ?? "");
      const streamCursor = normalizedSubmitCursor.cursor;
      const serverUserMessageId = submit.user_message_id?.trim() || null;
      persistInflightStream(sessionId, {
        session_id: sessionId,
        job_id: jobId,
        cursor: streamCursor,
        user_message_id: serverUserMessageId,
        created_at: Date.now(),
      });
      const streamResult = await consumeChatStream(
        get().token,
        sessionId,
        jobId,
        streamCursor,
        get().logLevel,
        (nextContent) => {
          markRespondingIfVisible(sessionId, persona, nextContent);
          if (get().sessionId === sessionId) set({ streamingMessage: nextContent });
        },
        (nextReasoning) => {
          if (get().sessionId === sessionId) set({ streamingReasoning: nextReasoning, streamingThinkingTopic: extractLastThinkingTopic(nextReasoning) });
        },
        get().streamingMessage,
        get().streamingReasoning,
      );
      persistInflightStream(sessionId, null);
      const persistedUserMessageId = streamResult.userMessageId ?? serverUserMessageId ?? userMessage.id;

      // If the user explicitly clicked Stop while this stream was running, do not overwrite cancelled state
      if (get().personaLifecycle?.phase === "cancelled" && !get().sendingMessage) {
        return;
      }

      if (streamResult.failure) {
        finishRequestLifecycle(sessionId, persona, "error", streamResult.failure);
        set((state) => ({
          messages: replaceMessageId(state.messages, userMessage.id, persistedUserMessageId),
          streamingMessage: streamResult.content,
          streamingReasoning: streamResult.reasoning,
          sendingMessage: false,
          streamFailure: buildStreamFailureState(
            sessionId,
            jobId,
            persistedUserMessageId,
            Number.isFinite(Number(userMessage.created_at)) ? Number(userMessage.created_at) : null,
            streamResult.failure,
            streamResult.content,
            streamResult.reasoning,
            persona,
          ),
        }));
        if (newSession) {
          await get().refreshSessions();
        }
        await get().refreshUsage();
        await get().refreshSessionUsage(sessionId);
        return;
      }

      let assistantMessage: Message;
      if (streamResult.warning) {
        const recoveredAssistant = await waitForAssistantMessage(token, sessionId, userMessage.created_at, get().logLevel);
        assistantMessage = {
          ...recoveredAssistant,
          attachments: recoveredAssistant.attachments ?? [],
        };
      } else {
        const selectedModelId = get().selectedModel;
        const selectedModelLabel = get().models.find((m) => m.id === selectedModelId)?.name || selectedModelId;
        assistantMessage = {
          id: streamResult.assistantMessageId || crypto.randomUUID(),
          session_id: sessionId,
          role: "assistant",
          content: stripThinkingContent(streamResult.content),
          created_at: Date.now(),
          model: selectedModelLabel,
          persona,
          reasoning_summary: null,
        };
      }

      set((state) => ({
        messages: [
          ...replaceMessageId(state.messages, userMessage.id, persistedUserMessageId),
          assistantMessage,
        ],
        streamingMessage: "",
        streamingReasoning: "",
        streamingThinkingTopic: "",
        streamFailure: null,
        sendingMessage: false,
      }));
      finishRequestLifecycle(sessionId, persona, resolveCompletionLifecyclePhase(persona, assistantMessage.content));
      if (!streamResult.warning && !streamResult.assistantMessageId && get().sessionId === sessionId) {
        void fetchSessionMessages(token, sessionId)
          .then((synced) => {
            if (get().sessionId === sessionId && !get().sendingMessage && synced.length > 0) {
              set({ messages: synced });
            }
          })
          .catch(() => {});
      }

      if (newSession) {
        await get().refreshSessions();
      }
      await get().refreshUsage();
      await get().refreshSessionUsage(sessionId);

      warnBudget(get());
      if (streamResult.warning) {
        get().pushToast(streamResult.warning, "info");
      }
    } catch (error) {
      persistInflightStream(sessionId, null);
      const errMessage = getErrorMessage(error);
      finishRequestLifecycle(sessionId, persona, "error", errMessage);
      get().pushToast(errMessage, "error");
      set({ streamingMessage: "", streamingReasoning: "", streamingThinkingTopic: "", streamFailure: null, streamRecovery: null, sendingMessage: false });
      throw error;
    }
  },

  regenerateLastMessage: async () => {
    if (get().sendingMessage) {
      return;
    }

    const messages = get().messages;
    let lastVisibleIndex = -1;
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      if (messages[index].role !== "system") {
        lastVisibleIndex = index;
        break;
      }
    }
    if (lastVisibleIndex < 0) {
      return;
    }

    const lastVisibleMessage = messages[lastVisibleIndex];
    let sourceUserMessage: Message | null = null;

    if (lastVisibleMessage.role === "assistant") {
      for (let index = lastVisibleIndex - 1; index >= 0; index -= 1) {
        if (messages[index].role === "user") {
          sourceUserMessage = messages[index];
          break;
        }
      }
      if (!sourceUserMessage) {
        return;
      }
    } else if (lastVisibleMessage.role === "user") {
      sourceUserMessage = lastVisibleMessage;
    }

    if (!sourceUserMessage) {
      return;
    }

    const trimmedContent = sourceUserMessage.content.trim();
    const attachments = sourceUserMessage.attachments ?? [];
    if (trimmedContent.length === 0 && attachments.length === 0) {
      return;
    }

    const filteredMessages = messages.slice(0, lastVisibleMessage.role === "assistant" ? lastVisibleIndex : lastVisibleIndex + 1);
    const persona = get().selectedPersona;

    const sessionId = sourceUserMessage.session_id || get().sessionId;
    set({
      sendingMessage: true,
      streamingSessionId: sessionId,
      streamingPersona: persona,
      streamingMessage: "",
      streamingReasoning: "",
      streamingThinkingTopic: "",
      streamFailure: null,
      streamRecovery: null,
      messages: filteredMessages,
    });

    if (get().previewMode) {
      if (!sessionId) {
        set({ sendingMessage: false });
        return;
      }
      beginRequestLifecycle(sessionId, persona, 160);
      previewStreamCancelRequested = false;
      try {
        await new Promise<void>((resolve) => {
          window.setTimeout(resolve, 260);
        });
        if (previewStreamCancelRequested) {
          return;
        }
        const responseText = previewPersonaReply(persona, PREVIEW_RESPONSE_TEXTS[Math.floor(Math.random() * PREVIEW_RESPONSE_TEXTS.length)]);
        let streamed = "";
        const chunkSize = 4;
        for (let i = 0; i < responseText.length; i += chunkSize) {
          if (previewStreamCancelRequested) {
            return;
          }
          await new Promise<void>((resolve) => {
            window.setTimeout(resolve, PREVIEW_STREAM_CHUNK_DELAY_MS);
          });
          if (previewStreamCancelRequested) {
            return;
          }
          streamed += responseText.slice(i, i + chunkSize);
          markRespondingIfVisible(sessionId, persona, streamed);
          set({ streamingMessage: streamed });
        }
        const assistantMessage: Message = {
          id: crypto.randomUUID(),
          session_id: sessionId,
          role: "assistant",
          content: streamed,
          attachments: [],
          created_at: Date.now(),
          model: get().selectedModel,
          persona,
          reasoning_summary: null,
        };
        set((state) => ({
          messages: [...state.messages, assistantMessage],
          streamingMessage: "",
          streamingReasoning: "",
          streamingThinkingTopic: "",
          sessionUsage: { total_tokens: state.sessionUsage.total_tokens + 50, total_cost_usd: state.sessionUsage.total_cost_usd + 0.0001 },
        }));
        finishRequestLifecycle(sessionId, persona, resolveCompletionLifecyclePhase(persona, streamed));
        const finalMessages = get().messages.filter((message) => message.session_id === sessionId);
        previewSessionMessages.set(sessionId, finalMessages);
      } finally {
        set({ sendingMessage: false });
      }
      return;
    }

    if (!sessionId) {
      set({ sendingMessage: false });
      return;
    }
    beginRequestLifecycle(sessionId, persona);

    try {
      const token = ensureToken(get().token);
      const budgetStatus = calcBudgetStatus(
        get().dailyUsage,
        get().chatSettings,
        get().models,
        get().selectedModel,
      );
      if (budgetStatus.available_output_tokens !== null && budgetStatus.available_output_tokens < 4000) {
        const ok = window.confirm(`当前可用输出约 ${(budgetStatus.available_output_tokens ?? 0)} tokens，继续可能被阻断。是否继续？`);
        if (!ok) {
          throw new Error("已取消发送：预算剩余不足。");
        }
      }
      persistInflightStream(sessionId, {
        session_id: sessionId,
        job_id: null,
        cursor: "",
        user_message_id: sourceUserMessage.id,
        created_at: Date.now(),
      });
      const submit = await requestJson<{ job_id: string; cursor?: string; user_message_id?: string }>("/api/chat/stream", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        token,
        body: JSON.stringify({
          session_id: sessionId,
          message: trimmedContent,
          attachments,
          new_session: false,
          request_source: "regenerate_message",
          persona,
          model: get().selectedModel,
          regenerate_user_message_id: sourceUserMessage.id,
          max_output_tokens_override: resolveMaxOutputTokensOverride(
            get().chatSettings,
            budgetStatus,
          ),
          client_request_id: sourceUserMessage.id,
        }),
      });
      const normalizedSubmitCursor = normalizeCursorSequence(submit.cursor ?? "");
      persistInflightStream(sessionId, {
        session_id: sessionId,
        job_id: submit.job_id,
        cursor: normalizedSubmitCursor.cursor,
        user_message_id: submit.user_message_id?.trim() || null,
        created_at: Date.now(),
      });
      const streamResult = await consumeChatStream(
        get().token,
        sessionId,
        submit.job_id,
        normalizedSubmitCursor.cursor,
        get().logLevel,
        (nextContent) => {
          markRespondingIfVisible(sessionId, persona, nextContent);
          if (get().sessionId === sessionId) set({ streamingMessage: nextContent });
        },
        (nextReasoning) => {
          if (get().sessionId === sessionId) set({ streamingReasoning: nextReasoning, streamingThinkingTopic: extractLastThinkingTopic(nextReasoning) });
        },
        get().streamingMessage,
        get().streamingReasoning,
      );
      persistInflightStream(sessionId, null);
      const persistedUserMessageId = streamResult.userMessageId ?? submit.user_message_id ?? sourceUserMessage.id;

      if (get().personaLifecycle?.phase === "cancelled" && !get().sendingMessage) {
        return;
      }

      if (streamResult.failure) {
        finishRequestLifecycle(sessionId, persona, "error", streamResult.failure);
        set((state) => ({
          messages: replaceMessageId(state.messages, sourceUserMessage.id, persistedUserMessageId),
          streamingMessage: streamResult.content,
          streamingReasoning: streamResult.reasoning,
          streamFailure: buildStreamFailureState(
            sessionId,
            submit.job_id,
            persistedUserMessageId,
            sourceUserMessage.created_at,
            streamResult.failure,
            streamResult.content,
            streamResult.reasoning,
            persona,
          ),
        }));
        await get().refreshUsage();
        await get().refreshSessionUsage(sessionId);

        return;
      }

      const selectedModelId = get().selectedModel;
      const selectedModelLabel = get().models.find((m) => m.id === selectedModelId)?.name || selectedModelId;
      const assistantMessage: Message = {
        id: streamResult.assistantMessageId || crypto.randomUUID(),
        session_id: sessionId,
        role: "assistant",
        content: stripThinkingContent(streamResult.content),
        attachments: [],
        created_at: Date.now(),
        model: selectedModelLabel,
        persona,
        reasoning_summary: null,
      };

      set((state) => {
        const nextMessages = replaceMessageId(state.messages, sourceUserMessage!.id, persistedUserMessageId);
        return {
          messages: [
            ...nextMessages,
            assistantMessage,
          ],
          streamingMessage: "",
          streamingReasoning: "",
          streamingThinkingTopic: "",
          streamFailure: null,
        };
      });
      finishRequestLifecycle(sessionId, persona, resolveCompletionLifecyclePhase(persona, assistantMessage.content));
      if (!streamResult.assistantMessageId && get().sessionId === sessionId) {
        void fetchSessionMessages(token, sessionId)
          .then((synced) => {
            if (get().sessionId === sessionId && !get().sendingMessage && synced.length > 0) {
              set({ messages: synced });
            }
          })
          .catch(() => {});
      }

      await get().refreshUsage();
      await get().refreshSessionUsage(sessionId);
      if (streamResult.warning) {
        get().pushToast(streamResult.warning, "info");
      }
    } catch (error) {
      persistInflightStream(sessionId, null);
      const errMessage = getErrorMessage(error);
      finishRequestLifecycle(sessionId, persona, "error", errMessage);
      get().pushToast(`Failed to regenerate message: ${errMessage}`, "error");
      set({ streamingMessage: "", streamingReasoning: "", streamingThinkingTopic: "", streamFailure: null, streamRecovery: null });
      throw error;
    } finally {
      set({ sendingMessage: false });
    }
  },

  editUserMessageAndResend: async (userMessageId, nextContent) => {
    if (get().sendingMessage) return;
    const trimmedContent = nextContent.trim();
    const sessionId = get().sessionId;
    if (!sessionId || !trimmedContent) return;

    const currentMessages = get().messages;
    const targetIdx = currentMessages.findIndex((m) => m.id === userMessageId && m.role === "user");
    if (targetIdx < 0) return;

    const targetMessage = currentMessages[targetIdx];
    const attachments = targetMessage.attachments ?? [];
    const updatedUserMessage: Message = { ...targetMessage, content: trimmedContent };
    const truncatedMessages = [...currentMessages.slice(0, targetIdx), updatedUserMessage];
    const persona = get().selectedPersona;

    set({
      sendingMessage: true,
      streamingSessionId: sessionId,
      streamingPersona: persona,
      streamingMessage: "",
      streamingReasoning: "",
      streamingThinkingTopic: "",
      streamFailure: null,
      streamRecovery: null,
      messages: truncatedMessages,
    });

    if (get().previewMode) {
      beginRequestLifecycle(sessionId, persona, 160);
      previewStreamCancelRequested = false;
      try {
        await new Promise<void>((resolve) => window.setTimeout(resolve, 220));
        if (previewStreamCancelRequested) return;
        const responseText = previewPersonaReply(
          persona,
          `已根据编辑后的内容「${trimmedContent.slice(0, 32)}」重新生成回复。`,
        );
        let streamed = "";
        for (let i = 0; i < responseText.length; i += 4) {
          if (previewStreamCancelRequested) return;
          await new Promise<void>((resolve) => window.setTimeout(resolve, PREVIEW_STREAM_CHUNK_DELAY_MS));
          if (previewStreamCancelRequested) return;
          streamed += responseText.slice(i, i + 4);
          markRespondingIfVisible(sessionId, persona, streamed);
          set({ streamingMessage: streamed });
        }
        const assistantMessage: Message = {
          id: crypto.randomUUID(),
          session_id: sessionId,
          role: "assistant",
          content: streamed,
          attachments: [],
          created_at: Date.now(),
          model: get().selectedModel,
          persona,
          reasoning_summary: null,
        };
        set((state) => ({
          messages: [...state.messages, assistantMessage],
          streamingMessage: "",
          streamingReasoning: "",
          streamingThinkingTopic: "",
        }));
        finishRequestLifecycle(sessionId, persona, resolveCompletionLifecyclePhase(persona, streamed));
        previewSessionMessages.set(sessionId, get().messages.filter((m) => m.session_id === sessionId));
      } finally {
        set({ sendingMessage: false });
      }
      return;
    }

    beginRequestLifecycle(sessionId, persona);
    try {
      const token = ensureToken(get().token);
      const budgetStatus = calcBudgetStatus(get().dailyUsage, get().chatSettings, get().models, get().selectedModel);
      const submit = await requestJson<{ job_id: string; cursor?: string; user_message_id?: string }>("/api/chat/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        token,
        body: JSON.stringify({
          session_id: sessionId,
          message: trimmedContent,
          attachments,
          new_session: false,
          request_source: "edit_message",
          edit_user_message_id: userMessageId,
          persona,
          model: get().selectedModel,
          max_output_tokens_override: resolveMaxOutputTokensOverride(get().chatSettings, budgetStatus),
          client_request_id: userMessageId,
        }),
      });
      const normalizedSubmitCursor = normalizeCursorSequence(submit.cursor ?? "");
      const streamResult = await consumeChatStream(
        get().token,
        sessionId,
        submit.job_id,
        normalizedSubmitCursor.cursor,
        get().logLevel,
        (nextContentStream) => {
          markRespondingIfVisible(sessionId, persona, nextContentStream);
          if (get().sessionId === sessionId) set({ streamingMessage: nextContentStream });
        },
        (nextReasoning) => {
          if (get().sessionId === sessionId) set({ streamingReasoning: nextReasoning, streamingThinkingTopic: extractLastThinkingTopic(nextReasoning) });
        },
        "",
        "",
      );
      if (get().personaLifecycle?.phase === "cancelled" && !get().sendingMessage) {
        return;
      }
      if (streamResult.failure) {
        finishRequestLifecycle(sessionId, persona, "error", streamResult.failure);
        set({
          streamingMessage: streamResult.content,
          streamingReasoning: streamResult.reasoning,
          streamFailure: buildStreamFailureState(
            sessionId,
            submit.job_id,
            userMessageId,
            targetMessage.created_at,
            streamResult.failure,
            streamResult.content,
            streamResult.reasoning,
            persona,
          ),
        });
        return;
      }
      const selectedModelId = get().selectedModel;
      const selectedModelLabel = get().models.find((m) => m.id === selectedModelId)?.name || selectedModelId;
      const assistantMessage: Message = {
        id: streamResult.assistantMessageId || crypto.randomUUID(),
        session_id: sessionId,
        role: "assistant",
        content: stripThinkingContent(streamResult.content),
        attachments: [],
        created_at: Date.now(),
        model: selectedModelLabel,
        persona,
        reasoning_summary: null,
      };
      set((state) => ({
        messages: [...state.messages, assistantMessage],
        streamingMessage: "",
        streamingReasoning: "",
        streamingThinkingTopic: "",
        streamFailure: null,
      }));
      finishRequestLifecycle(sessionId, persona, resolveCompletionLifecyclePhase(persona, assistantMessage.content));
      if (!streamResult.assistantMessageId && get().sessionId === sessionId) {
        void fetchSessionMessages(token, sessionId)
          .then((synced) => {
            if (get().sessionId === sessionId && !get().sendingMessage && synced.length > 0) {
              set({ messages: synced });
            }
          })
          .catch(() => {});
      }
      await get().refreshUsage();
      await get().refreshSessionUsage(sessionId);
    } catch (error) {
      const errMessage = getErrorMessage(error);
      finishRequestLifecycle(sessionId, persona, "error", errMessage);
      get().pushToast(`编辑重发失败：${errMessage}`, "error");
      set({ streamingMessage: "", streamingReasoning: "", streamingThinkingTopic: "", streamFailure: null });
      throw error;
    } finally {
      set({ sendingMessage: false });
    }
  },

  forkSessionFromMessage: async (messageId) => {
    const state = get();
    if (state.sendingMessage) {
      state.pushToast("请等待当前回复完成后再创建分支。", "info");
      return null;
    }
    const sourceSessionId = state.sessionId;
    if (!sourceSessionId) return null;

    if (state.previewMode) {
      const sourceMessages = state.messages;
      const idx = sourceMessages.findIndex((m) => m.id === messageId);
      if (idx < 0) return null;
      const sourceSession = state.sessions.find((s) => s.id === sourceSessionId);
      const newSessionId = crypto.randomUUID();
      const now = Date.now();
      const nextSession: Session = {
        id: newSessionId,
        title: `${(sourceSession?.title || "新对话").replace(/\s*\(分支\)\s*$/, "")} (分支)`.slice(0, 60),
        created_at: now,
        archived_at: null,
        pinned_at: null,
        parent_session_id: sourceSessionId,
        forked_from_message_id: messageId,
        forked_at: now,
      };
      const copied = sourceMessages.slice(0, idx + 1).map((m) => ({
        ...m,
        id: crypto.randomUUID(),
        session_id: newSessionId,
        content: m.role === "assistant" ? stripThinkingContent(m.content || "") : m.content,
        reasoning_summary: null,
        attachments: (m.attachments ?? []).map((att) => ({ ...att })),
      }));
      previewSessionMessages.set(newSessionId, copied);
      set((curr) => ({
        sessions: [nextSession, ...curr.sessions],
        sessionId: newSessionId,
        messages: copied,
        streamingMessage: "",
        streamingReasoning: "",
        streamFailure: null,
        streamRecovery: null,
        personaLifecycle: isolateLifecycleOnSessionSwitch(curr.personaLifecycle, newSessionId),
      }));
      get().syncBtwForSession(newSessionId, copied);
      state.pushToast("已从选定消息创建独立分支对话。", "success");
      return nextSession;
    }

    try {
      const token = ensureToken(state.token);
      const data = await requestJson<{ session: Session; messages: Message[] }>(
        `/api/sessions/${encodeURIComponent(sourceSessionId)}/fork`,
        {
          method: "POST",
          token,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message_id: messageId }),
        },
      );
      set((curr) => ({
        sessions: [data.session, ...curr.sessions.filter((s) => s.id !== data.session.id)],
        sessionId: data.session.id,
        messages: data.messages,
        streamingMessage: "",
        streamingReasoning: "",
        streamingThinkingTopic: "",
        streamFailure: null,
        streamRecovery: null,
        sessionUsage: ZERO_SESSION_USAGE,
        personaLifecycle: isolateLifecycleOnSessionSwitch(curr.personaLifecycle, data.session.id),
      }));
      get().syncBtwForSession(data.session.id, data.messages);
      state.pushToast("已创建独立分支对话，原会话保持不变。", "success");
      return data.session;
    } catch (error) {
      state.pushToast(getErrorMessage(error), "error");
      return null;
    }
  },

  reconnectStream: async () => {
    if (get().previewMode) {
      return;
    }
    const recovery = get().streamRecovery;
    const currentSessionId = get().sessionId;
    if (!recovery || recovery.mode !== "disconnected" || !currentSessionId || recovery.session_id !== currentSessionId || !recovery.job_id) {
      return;
    }
    const currentContent = get().streamingMessage;
    const currentReasoning = get().streamingReasoning;
    const reconnectPersona = get().streamingPersona ?? get().selectedPersona;
    set({
      sendingMessage: true,
      streamRecovery: { ...recovery, mode: "reconnecting", last_error: null },
      streamFailure: null,
    });
    beginRequestLifecycle(recovery.session_id, reconnectPersona);
    try {
      const resumeCursor = normalizeCursorSequence(recovery.cursor);
      const cursorToUse = (currentContent || currentReasoning) ? resumeCursor.cursor : "";
      const streamResult = await consumeChatStream(
        get().token,
        recovery.session_id,
        recovery.job_id,
        cursorToUse,
        get().logLevel,
        (nextContent) => {
          markRespondingIfVisible(recovery.session_id, reconnectPersona, nextContent);
          if (get().sessionId === recovery.session_id) set({ streamingMessage: nextContent });
        },
        (nextReasoning) => {
          if (get().sessionId === recovery.session_id) set({ streamingReasoning: nextReasoning, streamingThinkingTopic: extractLastThinkingTopic(nextReasoning) });
        },
        currentContent,
        currentReasoning,
      );
      const persistedUserMessageId = streamResult.userMessageId ?? recovery.user_message_id;
      if (streamResult.failure) {
        persistInflightStream(recovery.session_id, null);
        finishRequestLifecycle(recovery.session_id, reconnectPersona, "error", streamResult.failure);
        set({
          messages: get().messages,
          streamingMessage: streamResult.content,
          streamingReasoning: streamResult.reasoning,
          streamRecovery: null,
          streamFailure: buildStreamFailureState(
            recovery.session_id,
            recovery.job_id,
            persistedUserMessageId,
            recovery.user_message_created_at ?? resolveRecoveryUserMessageCreatedAt(get().messages, persistedUserMessageId),
            streamResult.failure,
            streamResult.content,
            streamResult.reasoning,
            reconnectPersona,
          ),
        });
        await get().refreshSessions();
        await get().refreshSessionUsage(recovery.session_id);
        return;
      }
      if (streamResult.warning) {
        const latestCursor = normalizeCursorSequence(streamResult.cursor).cursor;
        persistInflightStream(recovery.session_id, {
          session_id: recovery.session_id,
          job_id: recovery.job_id,
          cursor: latestCursor,
          user_message_id: persistedUserMessageId,
          created_at: Date.now(),
        });
        finishRequestLifecycle(recovery.session_id, reconnectPersona, "error", "SSE disconnected again.");
        set((state) => ({
          streamRecovery: state.streamRecovery
            ? {
                ...state.streamRecovery,
                cursor: latestCursor,
                user_message_id: persistedUserMessageId,
                mode: "disconnected",
                last_error: "SSE disconnected again. You can reconnect or wait for completion.",
                created_at: Date.now(),
              }
            : null,
        }));
        return;
      }
      persistInflightStream(recovery.session_id, null);
      const refreshedMessages = await fetchSessionMessages(ensureToken(get().token), recovery.session_id);
      finishRequestLifecycle(recovery.session_id, reconnectPersona, "success");
      set({
        messages: refreshedMessages,
        streamingMessage: "",
        streamingReasoning: "",
        streamingThinkingTopic: "",
        streamRecovery: null,
        streamFailure: null,
      });
      await get().refreshSessions();
      await get().refreshSessionUsage(recovery.session_id);
    } catch (error) {
      finishRequestLifecycle(recovery.session_id, reconnectPersona, "error", getErrorMessage(error));
      set((state) => ({
        streamRecovery: state.streamRecovery
          ? {
              ...state.streamRecovery,
              mode: "disconnected",
              last_error: `Failed to reconnect: ${getErrorMessage(error)}`,
              created_at: Date.now(),
            }
          : null,
      }));
      get().pushToast(`Failed to reconnect stream: ${getErrorMessage(error)}`, "error");
    } finally {
      set({ sendingMessage: false });
    }
  },

  waitForStreamCompletion: async () => {
    if (get().previewMode) {
      return;
    }
    const recovery = get().streamRecovery;
    const currentSessionId = get().sessionId;
    if (!recovery || recovery.mode !== "disconnected" || !currentSessionId || recovery.session_id !== currentSessionId) {
      return;
    }
    set({
      sendingMessage: true,
      streamRecovery: { ...recovery, mode: "waiting", last_error: null },
      streamingMessage: "",
      streamingReasoning: "",
      streamingThinkingTopic: "",
      streamFailure: null,
    });
    try {
      const token = ensureToken(get().token);
      const userMessageCreatedAt =
        recovery.user_message_created_at
        ?? resolveRecoveryUserMessageCreatedAt(get().messages, recovery.user_message_id)
        ?? Date.now();
      await waitForAssistantMessage(token, recovery.session_id, userMessageCreatedAt, get().logLevel);
      persistInflightStream(recovery.session_id, null);
      const refreshedMessages = await fetchSessionMessages(token, recovery.session_id);
      set({
        messages: refreshedMessages,
        streamingMessage: "",
        streamingReasoning: "",
        streamingThinkingTopic: "",
        streamFailure: null,
        streamRecovery: null,
      });
      await get().refreshSessions();
      await get().refreshSessionUsage(recovery.session_id);
    } catch (error) {
      set((state) => ({
        streamRecovery: state.streamRecovery
          ? {
              ...state.streamRecovery,
              mode: "disconnected",
              last_error: getErrorMessage(error),
              created_at: Date.now(),
            }
          : null,
      }));
      throw error;
    } finally {
      set({ sendingMessage: false });
    }
  },

  renameSession: async (sessionId, title) => {
    const normalizedTitle = title.trim();
    if (!normalizedTitle) {
      throw new Error("Title is required.");
    }
    if (get().previewMode) {
      set((state) => ({
        sessions: state.sessions.map((s) => (s.id === sessionId ? { ...s, title: normalizedTitle } : s)),
      }));
      return;
    }
    const token = ensureToken(get().token);
    const data = await requestJson<{ success: boolean; title: string }>(`/api/sessions/${encodeURIComponent(sessionId)}/title`, {
      method: "PUT",
      token,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: normalizedTitle }),
    });
    set((state) => ({
      sessions: state.sessions.map((s) => (s.id === sessionId ? { ...s, title: data.title || normalizedTitle } : s)),
    }));
  },

  autoGenerateSessionTitle: async (sessionId) => {
    if (!sessionId.trim()) {
      throw new Error("Session id is required.");
    }
    if (get().previewMode) {
      const transcript = get().messages
        .filter((message) => message.session_id === sessionId && (message.role === "user" || message.role === "assistant"))
        .map((message) => message.content.trim())
        .filter((content) => content.length > 0)
        .join("\n\n");
      const title = transcript ? transcript.slice(0, SESSION_TITLE_MAX_LENGTH) : "New Chat";
      set((state) => ({
        sessions: state.sessions.map((s) => (s.id === sessionId ? { ...s, title } : s)),
      }));
      return;
    }
    const token = ensureToken(get().token);
    const data = await requestJson<{ success: boolean; title: string }>(`/api/sessions/${encodeURIComponent(sessionId)}/title/auto`, {
      method: "POST",
      token,
    });
    set((state) => ({
      sessions: state.sessions.map((s) => (s.id === sessionId ? { ...s, title: data.title || s.title } : s)),
    }));
    if (get().sessionId === sessionId) {
      await get().refreshUsage();
      await get().refreshSessionUsage(sessionId);
    }
  },

  archiveSession: async (sessionId, archived = true) => {
    if (get().previewMode) {
      const showArchived = get().showArchivedSessions;
      set((state) => ({
        sessions: state.sessions
          .map((s) => (s.id === sessionId ? { ...s, archived_at: archived ? Date.now() : null } : s))
          .filter((s) => showArchived || !s.archived_at),
      }));
      if (archived && !showArchived && get().sessionId === sessionId) {
        get().clearSession();
      }
      return;
    }
    const token = ensureToken(get().token);
    await requestJson<{ success: boolean }>(`/api/sessions/${encodeURIComponent(sessionId)}/archive`, {
      method: "PUT",
      token,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ archived }),
    });
    if (archived && !get().showArchivedSessions && get().sessionId === sessionId) {
      get().clearSession();
    }
    await get().refreshSessions();
  },

  pinSession: async (sessionId, pinned = true) => {
    if (get().previewMode) {
      set((state) => ({
        sessions: state.sessions.map((s) => (s.id === sessionId ? { ...s, pinned_at: pinned ? Date.now() : null } : s)),
      }));
      return;
    }
    const token = ensureToken(get().token);
    await requestJson<{ success: boolean }>(`/api/sessions/${encodeURIComponent(sessionId)}/pin`, {
      method: "PUT",
      token,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pinned }),
    });
    await get().refreshSessions();
  },

  listShares: async (sessionId) => {
    if (get().previewMode) {
      return [];
    }
    const token = ensureToken(get().token);
    const data = await requestJson<{ shares: import("@arona-chat/shared").ChatShare[] }>(
      `/api/sessions/${encodeURIComponent(sessionId)}/shares`,
      { method: "GET", token }
    );
    return data.shares || [];
  },

  createShare: async (sessionId, payload = {}) => {
    if (get().previewMode) {
      throw new Error("Sharing is not available in preview mode.");
    }
    const token = ensureToken(get().token);
    const data = await requestJson<{ share: import("@arona-chat/shared").ChatShare }>(
      `/api/sessions/${encodeURIComponent(sessionId)}/shares`,
      {
        method: "POST",
        token,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }
    );
    return data.share;
  },

  updateShare: async (tokenParam, payload) => {
    if (get().previewMode) {
      return;
    }
    const token = ensureToken(get().token);
    await requestJson<{ success: boolean }>(
      `/api/shares/${encodeURIComponent(tokenParam)}`,
      {
        method: "PUT",
        token,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }
    );
  },

  deleteShare: async (tokenParam) => {
    if (get().previewMode) {
      return;
    }
    const token = ensureToken(get().token);
    await requestJson<{ success: boolean }>(
      `/api/shares/${encodeURIComponent(tokenParam)}`,
      {
        method: "DELETE",
        token,
      }
    );
  },
};
};
