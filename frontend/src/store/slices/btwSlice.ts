import type { StateCreator } from "zustand";
import {
  stripThinkingContent,
  type BtwContextMessage,
  type BtwMessage,
  type ChatPersona,
  type Message,
  type Session,
} from "@arona-chat/shared";
import {
  API_URL,
  PREVIEW_STREAM_CHUNK_DELAY_MS,
  ensureToken,
  getErrorMessage,
  previewSessionMessages,
  requestJson,
  type Store,
} from "../useStore";
import { previewPersonaReply } from "../../utils/persona";
import { toLifecycleSessionKey } from "../../utils/personaLifecycle";

export interface BtwThreadRecord {
  key: string;
  anchorSessionId: string | null;
  anchorMessageId: string | null;
  anchorLabel: string | null;
  anchorSnapshot: BtwContextMessage[];
  useAnchorContext: boolean;
  persona: "arona" | "plana";
  messages: BtwMessage[];
  streaming: boolean;
  streamingContent: string;
  error: string | null;
}

export interface BtwSliceState {
  btwOpen: boolean;
  btwActiveThreadKey: string | null;
  btwThreadsByKey: Record<string, BtwThreadRecord>;
  btwLastThreadKeyBySession: Record<string, string>;
  btwAnchorSessionId: string | null;
  btwAnchorMessageId: string | null;
  btwAnchorLabel: string | null;
  btwAnchorSnapshot: BtwContextMessage[];
  btwUseAnchorContext: boolean;
  btwPersona: "arona" | "plana";
  btwMessages: BtwMessage[];
  btwStreaming: boolean;
  btwStreamingContent: string;
  btwError: string | null;
  btwDraftBySession: Record<string, string>;
}

export interface BtwSliceActions {
  openBtw: (anchorMessageId?: string | null) => void;
  closeBtw: () => void;
  toggleBtw: () => void;
  syncBtwForSession: (sessionId: string | null, messages?: Message[]) => void;
  setBtwUseAnchorContext: (useAnchor: boolean) => void;
  setBtwPersona: (persona: "arona" | "plana") => void;
  setBtwDraft: (sessionId: string | null, draft: string) => void;
  sendBtwMessage: (content: string) => Promise<void>;
  stopBtwStreaming: () => void;
  retryLastBtwMessage: () => Promise<void>;
  clearBtwMessages: () => void;
  promoteBtwToSession: () => Promise<Session | null>;
}

export type BtwSlice = BtwSliceState & BtwSliceActions;

const btwAbortControllersByKey = new Map<string, AbortController>();
const btwRequestSeqByKey = new Map<string, number>();

function buildBtwThreadKey(sessionId: string | null, anchorMessageId: string | null): string {
  return `${toLifecycleSessionKey(sessionId)}::${anchorMessageId ?? "__standalone__"}`;
}

function nextBtwSeqForKey(key: string): number {
  const next = (btwRequestSeqByKey.get(key) ?? 0) + 1;
  btwRequestSeqByKey.set(key, next);
  return next;
}

function isLatestBtwSeq(key: string, seq: number): boolean {
  return btwRequestSeqByKey.get(key) === seq;
}

function buildAnchorSnapshot(
  messages: Message[],
  anchorMessageId?: string | null,
): { snapshot: BtwContextMessage[]; resolvedAnchorId: string | null; label: string | null } {
  const visible = messages.filter((m) => m.role === "user" || m.role === "assistant");
  if (visible.length === 0) {
    return { snapshot: [], resolvedAnchorId: null, label: null };
  }
  let endIndex = visible.length - 1;
  if (anchorMessageId) {
    const idx = visible.findIndex((m) => m.id === anchorMessageId);
    if (idx >= 0) endIndex = idx;
  }
  const sliced = visible.slice(0, endIndex + 1);
  const anchorMsg = sliced[sliced.length - 1];
  const cleanPreview = stripThinkingContent(anchorMsg.content).replace(/\s+/g, " ").trim().slice(0, 36);
  const roleLabel = anchorMsg.role === "user" ? "老师提问" : "助手回复";
  const snapshot: BtwContextMessage[] = sliced
    .map((m) => ({
      role: m.role as "user" | "assistant",
      content: m.role === "assistant" ? stripThinkingContent(m.content) : m.content,
    }))
    .filter((m) => m.content.trim().length > 0);
  return {
    snapshot,
    resolvedAnchorId: anchorMsg.id,
    label: cleanPreview ? `${roleLabel}：${cleanPreview}${cleanPreview.length >= 36 ? "…" : ""}` : roleLabel,
  };
}

function projectThread(thread: BtwThreadRecord | null, fallbackPersona: "arona" | "plana" = "arona") {
  if (!thread) {
    return {
      btwAnchorSessionId: null,
      btwAnchorMessageId: null,
      btwAnchorLabel: null,
      btwAnchorSnapshot: [] as BtwContextMessage[],
      btwUseAnchorContext: true,
      btwPersona: fallbackPersona,
      btwMessages: [] as BtwMessage[],
      btwStreaming: false,
      btwStreamingContent: "",
      btwError: null as string | null,
    };
  }
  return {
    btwAnchorSessionId: thread.anchorSessionId,
    btwAnchorMessageId: thread.anchorMessageId,
    btwAnchorLabel: thread.anchorLabel,
    btwAnchorSnapshot: thread.anchorSnapshot,
    btwUseAnchorContext: thread.useAnchorContext,
    btwPersona: thread.persona,
    btwMessages: thread.messages,
    btwStreaming: thread.streaming,
    btwStreamingContent: thread.streamingContent,
    btwError: thread.error,
  };
}

function createFreshThread(
  sessionId: string | null,
  messages: Message[],
  anchorMessageId: string | null,
  persona: "arona" | "plana",
): BtwThreadRecord {
  const { snapshot, resolvedAnchorId, label } = buildAnchorSnapshot(messages, anchorMessageId);
  return {
    key: buildBtwThreadKey(sessionId, resolvedAnchorId),
    anchorSessionId: sessionId,
    anchorMessageId: resolvedAnchorId,
    anchorLabel: label,
    anchorSnapshot: snapshot,
    useAnchorContext: true,
    persona,
    messages: [],
    streaming: false,
    streamingContent: "",
    error: null,
  };
}

export const createBtwSlice: StateCreator<Store, [], [], BtwSlice> = (set, get) => {
  /**
   * Mutates a single BTW thread strictly by its immutable `ownerKey`,
   * projecting onto the visible panel fields ONLY if `ownerKey` is still active.
   */
  const patchThreadByKey = (
    ownerKey: string,
    updater: (thread: BtwThreadRecord) => BtwThreadRecord,
  ) => {
    set((state) => {
      const existing = state.btwThreadsByKey[ownerKey];
      if (!existing) return state;
      const updated = updater(existing);
      const nextThreads = {
        ...state.btwThreadsByKey,
        [ownerKey]: updated,
      };
      if (state.btwActiveThreadKey === ownerKey) {
        return {
          btwThreadsByKey: nextThreads,
          ...projectThread(updated, state.btwPersona),
        };
      }
      return { btwThreadsByKey: nextThreads };
    });
  };

  const resolveThreadForSession = (
    state: Store,
    sessionId: string | null,
    messages: Message[],
    explicitAnchorId: string | null,
  ): BtwThreadRecord => {
    const activePersona: "arona" | "plana" = state.selectedPersona === "plana" ? "plana" : "arona";
    const sessKey = toLifecycleSessionKey(sessionId);

    if (explicitAnchorId !== null) {
      const { snapshot, resolvedAnchorId, label } = buildAnchorSnapshot(messages, explicitAnchorId);
      const targetKey = buildBtwThreadKey(sessionId, resolvedAnchorId);
      const existing = state.btwThreadsByKey[targetKey];
      if (existing) return existing;
      return {
        key: targetKey,
        anchorSessionId: sessionId,
        anchorMessageId: resolvedAnchorId,
        anchorLabel: label,
        anchorSnapshot: snapshot,
        useAnchorContext: true,
        persona: activePersona,
        messages: [],
        streaming: false,
        streamingContent: "",
        error: null,
      };
    }

    // Global dock reopen (`explicitAnchorId === null`):
    // Restore this session's own last BTW thread if it already has history or an in-flight stream;
    // NEVER reuse another session's BTW messages or overwrite an active thread's frozen anchor.
    const lastKey = state.btwLastThreadKeyBySession[sessKey];
    const saved = lastKey ? state.btwThreadsByKey[lastKey] : undefined;
    if (saved && saved.anchorSessionId === sessionId && (saved.messages.length > 0 || saved.streaming)) {
      return saved;
    }

    // Fresh empty thread anchored to this session's current latest message (or reuse if exact key already has history)
    const fresh = createFreshThread(sessionId, messages, null, saved?.persona ?? activePersona);
    const existingAtFresh = state.btwThreadsByKey[fresh.key];
    if (existingAtFresh && existingAtFresh.anchorSessionId === sessionId && (existingAtFresh.messages.length > 0 || existingAtFresh.streaming)) {
      return existingAtFresh;
    }
    return fresh;
  };

  const executeBtwTurn = async (ownerKey: string, promptText: string, existingHistory: BtwMessage[]) => {
    const snapshotThread = get().btwThreadsByKey[ownerKey];
    if (!snapshotThread) return;

    // Capture immutable request ownership at dispatch time so session/anchor switches NEVER relabel this request
    const reqSeq = nextBtwSeqForKey(ownerKey);
    const persona = snapshotThread.persona;
    const anchorSessionId = snapshotThread.anchorSessionId;
    const useAnchor = snapshotThread.useAnchorContext;
    const anchorSnapshot = useAnchor ? snapshotThread.anchorSnapshot : [];
    const selectedModelId = get().selectedModel;
    const selectedModelLabel = get().models.find((m) => m.id === selectedModelId)?.name || selectedModelId || null;

    const controller = new AbortController();
    btwAbortControllersByKey.set(ownerKey, controller);

    patchThreadByKey(ownerKey, (t) => ({
      ...t,
      streaming: true,
      streamingContent: "",
      error: null,
    }));

    if (get().previewMode) {
      try {
        await new Promise<void>((resolve, reject) => {
          const timer = window.setTimeout(resolve, 180);
          controller.signal.addEventListener(
            "abort",
            () => {
              window.clearTimeout(timer);
              reject(new DOMException("Aborted", "AbortError"));
            },
            { once: true },
          );
        });
        const baseReply = previewPersonaReply(
          persona,
          `（侧聊 BTW 预览回复）针对「${promptText.slice(0, 28)}」已基于${anchorSnapshot.length > 0 ? `主线前 ${anchorSnapshot.length} 条上下文快照` : "独立侧聊上下文"}做出独立回复，不会影响主对话记录。`,
        );
        let streamed = "";
        for (let i = 0; i < baseReply.length; i += 6) {
          if (controller.signal.aborted || !isLatestBtwSeq(ownerKey, reqSeq)) return;
          await new Promise<void>((resolve) => window.setTimeout(resolve, PREVIEW_STREAM_CHUNK_DELAY_MS));
          if (controller.signal.aborted || !isLatestBtwSeq(ownerKey, reqSeq)) return;
          streamed += baseReply.slice(i, i + 6);
          patchThreadByKey(ownerKey, (t) => ({ ...t, streamingContent: streamed }));
        }
        if (controller.signal.aborted || !isLatestBtwSeq(ownerKey, reqSeq)) return;
        const assistantMsg: BtwMessage = {
          id: crypto.randomUUID(),
          role: "assistant",
          content: stripThinkingContent(streamed),
          created_at: Date.now(),
          persona,
          model: selectedModelLabel,
        };
        patchThreadByKey(ownerKey, (t) => ({
          ...t,
          messages: [...t.messages, assistantMsg],
          streaming: false,
          streamingContent: "",
          error: null,
        }));
      } catch (err) {
        if (controller.signal.aborted || !isLatestBtwSeq(ownerKey, reqSeq)) return;
        patchThreadByKey(ownerKey, (t) => ({
          ...t,
          streaming: false,
          streamingContent: "",
          error: getErrorMessage(err),
        }));
      } finally {
        if (btwAbortControllersByKey.get(ownerKey) === controller) {
          btwAbortControllersByKey.delete(ownerKey);
        }
      }
      return;
    }

    try {
      let token = get().token;
      if (!token) {
        token = await get().refreshClerkToken(false);
      }
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (token) headers.Authorization = `Bearer ${token}`;

      const btwPayloadMessages: BtwContextMessage[] = existingHistory
        .filter((m) => !m.error && m.content.trim().length > 0)
        .map((m) => ({
          role: m.role,
          content: m.role === "assistant" ? stripThinkingContent(m.content) : m.content,
        }));

      const response = await fetch(`${API_URL}/api/chat/btw/stream`, {
        method: "POST",
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          session_id: anchorSessionId,
          anchor_messages: anchorSnapshot,
          btw_messages: btwPayloadMessages,
          persona,
          model: selectedModelId,
        }),
      });

      if (!response.ok) {
        let errMsg = `HTTP ${response.status}`;
        try {
          const j = (await response.json()) as { error?: string };
          if (j.error) errMsg = j.error;
        } catch {
          /* ignore */
        }
        throw new Error(errMsg);
      }
      if (!response.body) {
        throw new Error("侧聊响应流为空。");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let accumulated = "";
      let resolvedModel: string | null = selectedModelLabel;

      const handleBlock = (rawBlock: string) => {
        const lines = rawBlock
          .split(/\r?\n/)
          .filter((line) => line.startsWith("data:"))
          .map((line) => (line.slice(5).startsWith(" ") ? line.slice(6) : line.slice(5)));
        const joined = lines.join("\n").trim();
        if (!joined || joined === "[DONE]") return;
        let parsed: Record<string, unknown>;
        try {
          parsed = JSON.parse(joined) as Record<string, unknown>;
        } catch {
          return;
        }
        const type = typeof parsed.type === "string" ? parsed.type : "";
        if (type === "content_delta" && typeof parsed.content_delta === "string") {
          accumulated += parsed.content_delta;
          if (isLatestBtwSeq(ownerKey, reqSeq)) {
            const visible = stripThinkingContent(accumulated);
            patchThreadByKey(ownerKey, (t) => ({ ...t, streamingContent: visible }));
          }
        } else if (type === "done" && typeof parsed.model === "string" && parsed.model.trim()) {
          resolvedModel = parsed.model.trim();
        } else if (type === "error") {
          throw new Error(typeof parsed.error === "string" ? parsed.error : "侧聊请求失败。");
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (controller.signal.aborted || !isLatestBtwSeq(ownerKey, reqSeq)) break;
        buffer += decoder.decode(value, { stream: true });
        while (true) {
          const match = /\r?\n\r?\n/.exec(buffer);
          if (!match || match.index === undefined) break;
          const block = buffer.slice(0, match.index);
          buffer = buffer.slice(match.index + match[0].length);
          handleBlock(block);
        }
      }
      buffer += decoder.decode();
      if (buffer.trim() && !controller.signal.aborted && isLatestBtwSeq(ownerKey, reqSeq)) {
        handleBlock(buffer);
      }

      if (controller.signal.aborted || !isLatestBtwSeq(ownerKey, reqSeq)) {
        return;
      }

      const finalVisible = stripThinkingContent(accumulated).trim() || "（侧聊未返回正文内容。）";
      const assistantMsg: BtwMessage = {
        id: crypto.randomUUID(),
        role: "assistant",
        content: finalVisible,
        created_at: Date.now(),
        persona,
        model: resolvedModel,
      };
      patchThreadByKey(ownerKey, (t) => ({
        ...t,
        messages: [...t.messages, assistantMsg],
        streaming: false,
        streamingContent: "",
        error: null,
      }));
    } catch (error) {
      if (controller.signal.aborted || !isLatestBtwSeq(ownerKey, reqSeq)) {
        return;
      }
      const message = getErrorMessage(error);
      patchThreadByKey(ownerKey, (t) => ({
        ...t,
        streaming: false,
        streamingContent: "",
        error: message,
      }));
    } finally {
      if (btwAbortControllersByKey.get(ownerKey) === controller) {
        btwAbortControllersByKey.delete(ownerKey);
      }
    }
  };

  return {
    btwOpen: false,
    btwActiveThreadKey: null,
    btwThreadsByKey: {},
    btwLastThreadKeyBySession: {},
    btwAnchorSessionId: null,
    btwAnchorMessageId: null,
    btwAnchorLabel: null,
    btwAnchorSnapshot: [],
    btwUseAnchorContext: true,
    btwPersona: "arona",
    btwMessages: [],
    btwStreaming: false,
    btwStreamingContent: "",
    btwError: null,
    btwDraftBySession: {},

    openBtw: (anchorMessageId = null) => {
      const state = get();
      const sessKey = toLifecycleSessionKey(state.sessionId);
      const target = resolveThreadForSession(state, state.sessionId, state.messages, anchorMessageId);
      set((curr) => ({
        btwOpen: true,
        btwActiveThreadKey: target.key,
        btwThreadsByKey: {
          ...curr.btwThreadsByKey,
          [target.key]: target,
        },
        btwLastThreadKeyBySession: {
          ...curr.btwLastThreadKeyBySession,
          [sessKey]: target.key,
        },
        ...projectThread(target, curr.btwPersona),
      }));
    },

    closeBtw: () => {
      set({ btwOpen: false });
    },

    toggleBtw: () => {
      if (get().btwOpen) {
        get().closeBtw();
      } else {
        get().openBtw(null);
      }
    },

    syncBtwForSession: (sessionId, messagesOverride) => {
      const state = get();
      const msgs = messagesOverride ?? state.messages;
      const sessKey = toLifecycleSessionKey(sessionId);
      const activePersona: "arona" | "plana" = state.selectedPersona === "plana" ? "plana" : "arona";

      if (state.btwOpen) {
        const target = resolveThreadForSession(state, sessionId, msgs, null);
        set((curr) => ({
          btwActiveThreadKey: target.key,
          btwThreadsByKey: {
            ...curr.btwThreadsByKey,
            [target.key]: target,
          },
          btwLastThreadKeyBySession: {
            ...curr.btwLastThreadKeyBySession,
            [sessKey]: target.key,
          },
          ...projectThread(target, activePersona),
        }));
        return;
      }

      // Even when drawer is closed, keep the projected fields aligned with the active session's
      // own saved BTW thread (or clean empty state) so dock badge counts never leak across sessions.
      const lastKey = state.btwLastThreadKeyBySession[sessKey];
      const saved = lastKey ? state.btwThreadsByKey[lastKey] : undefined;
      if (saved && saved.anchorSessionId === sessionId) {
        set({
          btwActiveThreadKey: saved.key,
          ...projectThread(saved, activePersona),
        });
      } else {
        set({
          btwActiveThreadKey: null,
          ...projectThread(null, activePersona),
        });
      }
    },

    setBtwUseAnchorContext: (useAnchor) => {
      const key = get().btwActiveThreadKey;
      if (!key) {
        set({ btwUseAnchorContext: useAnchor });
        return;
      }
      patchThreadByKey(key, (t) => ({ ...t, useAnchorContext: useAnchor }));
    },

    setBtwPersona: (persona) => {
      const state = get();
      if (state.btwStreaming) return;
      const key = state.btwActiveThreadKey;
      if (!key) {
        set({ btwPersona: persona });
        return;
      }
      patchThreadByKey(key, (t) => (t.streaming ? t : { ...t, persona }));
    },

    setBtwDraft: (sessionId, draft) => {
      const key = toLifecycleSessionKey(sessionId);
      set((state) => ({
        btwDraftBySession: {
          ...state.btwDraftBySession,
          [key]: draft,
        },
      }));
    },

    sendBtwMessage: async (content) => {
      const trimmed = content.trim();
      if (!trimmed) return;
      if (!get().btwActiveThreadKey || !get().btwThreadsByKey[get().btwActiveThreadKey!]) {
        get().openBtw(null);
      }
      const ownerKey = get().btwActiveThreadKey;
      if (!ownerKey) return;
      const activeThread = get().btwThreadsByKey[ownerKey];
      if (!activeThread || activeThread.streaming) return;

      const userMsg: BtwMessage = {
        id: crypto.randomUUID(),
        role: "user",
        content: trimmed,
        created_at: Date.now(),
      };
      const nextHistory = [...activeThread.messages, userMsg];
      patchThreadByKey(ownerKey, (t) => ({
        ...t,
        messages: nextHistory,
        error: null,
      }));
      await executeBtwTurn(ownerKey, trimmed, nextHistory);
    },

    stopBtwStreaming: () => {
      const ownerKey = get().btwActiveThreadKey;
      if (!ownerKey) return;
      const activeThread = get().btwThreadsByKey[ownerKey];
      if (!activeThread || !activeThread.streaming) return;

      nextBtwSeqForKey(ownerKey);
      const controller = btwAbortControllersByKey.get(ownerKey);
      if (controller) {
        controller.abort();
        btwAbortControllersByKey.delete(ownerKey);
      }
      const partial = stripThinkingContent(activeThread.streamingContent).trim();
      const persona = activeThread.persona;
      if (partial) {
        const partialMsg: BtwMessage = {
          id: crypto.randomUUID(),
          role: "assistant",
          content: partial,
          created_at: Date.now(),
          persona,
          model: get().models.find((m) => m.id === get().selectedModel)?.name || get().selectedModel || null,
        };
        patchThreadByKey(ownerKey, (t) => ({
          ...t,
          messages: [...t.messages, partialMsg],
          streaming: false,
          streamingContent: "",
        }));
      } else {
        patchThreadByKey(ownerKey, (t) => ({
          ...t,
          streaming: false,
          streamingContent: "",
        }));
      }
      get().pushToast("已停止侧聊输出。", "info");
    },

    retryLastBtwMessage: async () => {
      const ownerKey = get().btwActiveThreadKey;
      if (!ownerKey) return;
      const activeThread = get().btwThreadsByKey[ownerKey];
      if (!activeThread || activeThread.streaming) return;

      const msgs = activeThread.messages;
      let lastUserIdx = -1;
      for (let i = msgs.length - 1; i >= 0; i -= 1) {
        if (msgs[i].role === "user") {
          lastUserIdx = i;
          break;
        }
      }
      if (lastUserIdx < 0) return;
      const trimmedHistory = msgs.slice(0, lastUserIdx + 1);
      patchThreadByKey(ownerKey, (t) => ({
        ...t,
        messages: trimmedHistory,
        error: null,
      }));
      await executeBtwTurn(ownerKey, trimmedHistory[lastUserIdx].content, trimmedHistory);
    },

    clearBtwMessages: () => {
      const ownerKey = get().btwActiveThreadKey;
      if (!ownerKey) {
        set({ btwMessages: [], btwStreamingContent: "", btwError: null });
        return;
      }
      if (get().btwThreadsByKey[ownerKey]?.streaming) {
        get().stopBtwStreaming();
      }
      patchThreadByKey(ownerKey, (t) => ({
        ...t,
        messages: [],
        streamingContent: "",
        error: null,
      }));
    },

    promoteBtwToSession: async () => {
      const state = get();
      const ownerKey = state.btwActiveThreadKey;
      const activeThread = ownerKey ? state.btwThreadsByKey[ownerKey] : null;
      if (!activeThread || activeThread.streaming) return null;
      const valid = activeThread.messages.filter((m) => !m.error && m.content.trim().length > 0);
      if (valid.length === 0) {
        state.pushToast("侧聊还没有可保存的对话内容。", "info");
        return null;
      }

      const firstUser = valid.find((m) => m.role === "user")?.content.trim() || "侧聊对话";
      const suggestedTitle = `${firstUser.slice(0, 32)} (侧聊)`;
      const originSessionId = activeThread.anchorSessionId;
      const originAnchorId = activeThread.anchorMessageId;
      const originPersona = activeThread.persona;

      const removePromotedThread = (
        threads: Record<string, BtwThreadRecord>,
        lastMap: Record<string, string>,
      ) => {
        const nextThreads = { ...threads };
        delete nextThreads[activeThread.key];
        const nextLast = { ...lastMap };
        const originSessKey = toLifecycleSessionKey(originSessionId);
        if (nextLast[originSessKey] === activeThread.key) {
          delete nextLast[originSessKey];
        }
        return { nextThreads, nextLast };
      };

      if (state.previewMode) {
        const newSessionId = crypto.randomUUID();
        const now = Date.now();
        const newSession: Session = {
          id: newSessionId,
          title: suggestedTitle,
          created_at: now,
          archived_at: null,
          pinned_at: null,
          parent_session_id: originSessionId,
          forked_from_message_id: originAnchorId,
          forked_at: originSessionId ? now : null,
        };
        const persisted: Message[] = valid.map((m, idx) => ({
          id: crypto.randomUUID(),
          session_id: newSessionId,
          role: m.role,
          content: m.role === "assistant" ? stripThinkingContent(m.content) : m.content,
          attachments: [],
          created_at: m.created_at || now + idx,
          model: m.role === "assistant" ? (m.model ?? null) : null,
          persona: m.role === "assistant" ? ((m.persona ?? originPersona) as ChatPersona) : null,
          reasoning_summary: null,
        }));
        previewSessionMessages.set(newSessionId, persisted);
        set((curr) => {
          const { nextThreads, nextLast } = removePromotedThread(curr.btwThreadsByKey, curr.btwLastThreadKeyBySession);
          return {
            sessions: [newSession, ...curr.sessions],
            sessionId: newSessionId,
            messages: persisted,
            btwOpen: false,
            btwActiveThreadKey: null,
            btwThreadsByKey: nextThreads,
            btwLastThreadKeyBySession: nextLast,
            ...projectThread(null, originPersona),
          };
        });
        state.pushToast("已将侧聊保存为独立对话。", "success");
        return newSession;
      }

      try {
        const token = ensureToken(state.token);
        const data = await requestJson<{ session: Session; messages: Message[] }>("/api/sessions/import", {
          method: "POST",
          token,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: suggestedTitle,
            parent_session_id: originSessionId,
            forked_from_message_id: originAnchorId,
            messages: valid.map((m) => ({
              role: m.role,
              content: m.role === "assistant" ? stripThinkingContent(m.content) : m.content,
              persona: m.role === "assistant" ? (m.persona ?? originPersona) : null,
              model: m.role === "assistant" ? (m.model ?? null) : null,
              created_at: m.created_at,
            })),
          }),
        });
        set((curr) => {
          const { nextThreads, nextLast } = removePromotedThread(curr.btwThreadsByKey, curr.btwLastThreadKeyBySession);
          return {
            sessions: [data.session, ...curr.sessions.filter((s) => s.id !== data.session.id)],
            sessionId: data.session.id,
            messages: data.messages,
            btwOpen: false,
            btwActiveThreadKey: null,
            btwThreadsByKey: nextThreads,
            btwLastThreadKeyBySession: nextLast,
            ...projectThread(null, originPersona),
          };
        });
        state.pushToast("已将侧聊保存为独立对话。", "success");
        return data.session;
      } catch (error) {
        state.pushToast(getErrorMessage(error), "error");
        return null;
      }
    },
  };
};
