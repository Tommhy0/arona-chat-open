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

export interface BtwSliceState {
  btwOpen: boolean;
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

let btwAbortController: AbortController | null = null;
let btwRequestSeq = 0;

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

export const createBtwSlice: StateCreator<Store, [], [], BtwSlice> = (set, get) => {
  const executeBtwTurn = async (promptText: string, existingHistory: BtwMessage[]) => {
    const reqSeq = ++btwRequestSeq;
    const persona = get().btwPersona;
    const anchorSessionId = get().btwAnchorSessionId;
    const useAnchor = get().btwUseAnchorContext;
    const anchorSnapshot = useAnchor ? get().btwAnchorSnapshot : [];
    const selectedModelId = get().selectedModel;
    const selectedModelLabel = get().models.find((m) => m.id === selectedModelId)?.name || selectedModelId || null;

    const controller = new AbortController();
    btwAbortController = controller;

    set({
      btwStreaming: true,
      btwStreamingContent: "",
      btwError: null,
    });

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
          if (controller.signal.aborted || reqSeq !== btwRequestSeq) return;
          await new Promise<void>((resolve) => window.setTimeout(resolve, PREVIEW_STREAM_CHUNK_DELAY_MS));
          if (controller.signal.aborted || reqSeq !== btwRequestSeq) return;
          streamed += baseReply.slice(i, i + 6);
          set({ btwStreamingContent: streamed });
        }
        if (reqSeq !== btwRequestSeq) return;
        const assistantMsg: BtwMessage = {
          id: crypto.randomUUID(),
          role: "assistant",
          content: stripThinkingContent(streamed),
          created_at: Date.now(),
          persona,
          model: selectedModelLabel,
        };
        set((state) => ({
          btwMessages: [...state.btwMessages, assistantMsg],
          btwStreaming: false,
          btwStreamingContent: "",
        }));
      } catch (err) {
        if (controller.signal.aborted || reqSeq !== btwRequestSeq) return;
        set({ btwStreaming: false, btwError: getErrorMessage(err) });
      } finally {
        if (btwAbortController === controller) btwAbortController = null;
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
          if (reqSeq === btwRequestSeq) {
            set({ btwStreamingContent: stripThinkingContent(accumulated) });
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
        if (controller.signal.aborted || reqSeq !== btwRequestSeq) break;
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
      if (buffer.trim() && !controller.signal.aborted && reqSeq === btwRequestSeq) {
        handleBlock(buffer);
      }

      if (controller.signal.aborted || reqSeq !== btwRequestSeq) {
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
      set((state) => ({
        btwMessages: [...state.btwMessages, assistantMsg],
        btwStreaming: false,
        btwStreamingContent: "",
        btwError: null,
      }));
    } catch (error) {
      if (controller.signal.aborted || reqSeq !== btwRequestSeq) {
        return;
      }
      const message = getErrorMessage(error);
      set({
        btwStreaming: false,
        btwStreamingContent: "",
        btwError: message,
      });
    } finally {
      if (btwAbortController === controller) {
        btwAbortController = null;
      }
    }
  };

  return {
    btwOpen: false,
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
      const activePersona: "arona" | "plana" = state.selectedPersona === "plana" ? "plana" : "arona";
      const currentSessionId = state.sessionId;
      const anchorChanged =
        anchorMessageId !== null
          ? anchorMessageId !== state.btwAnchorMessageId || currentSessionId !== state.btwAnchorSessionId
          : !state.btwOpen && currentSessionId !== state.btwAnchorSessionId;

      if (anchorChanged || !state.btwAnchorLabel) {
        const { snapshot, resolvedAnchorId, label } = buildAnchorSnapshot(state.messages, anchorMessageId);
        // Only reset side-chat thread when explicitly re-anchoring to a different message or session while not streaming
        const shouldResetThread =
          !state.btwStreaming &&
          (anchorMessageId !== null &&
            (resolvedAnchorId !== state.btwAnchorMessageId || currentSessionId !== state.btwAnchorSessionId));
        set({
          btwOpen: true,
          btwAnchorSessionId: currentSessionId,
          btwAnchorMessageId: resolvedAnchorId,
          btwAnchorLabel: label,
          btwAnchorSnapshot: snapshot,
          btwPersona: state.btwMessages.length === 0 ? activePersona : state.btwPersona,
          ...(shouldResetThread
            ? { btwMessages: [], btwStreamingContent: "", btwError: null }
            : {}),
        });
      } else {
        set({
          btwOpen: true,
          btwPersona: state.btwMessages.length === 0 ? activePersona : state.btwPersona,
        });
      }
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

    setBtwUseAnchorContext: (useAnchor) => {
      set({ btwUseAnchorContext: useAnchor });
    },

    setBtwPersona: (persona) => {
      if (get().btwStreaming) return;
      set({ btwPersona: persona });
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
      if (!trimmed || get().btwStreaming) return;
      const userMsg: BtwMessage = {
        id: crypto.randomUUID(),
        role: "user",
        content: trimmed,
        created_at: Date.now(),
      };
      const nextHistory = [...get().btwMessages, userMsg];
      set({ btwMessages: nextHistory, btwError: null });
      await executeBtwTurn(trimmed, nextHistory);
    },

    stopBtwStreaming: () => {
      if (!get().btwStreaming) return;
      btwRequestSeq += 1;
      if (btwAbortController) {
        btwAbortController.abort();
        btwAbortController = null;
      }
      const partial = stripThinkingContent(get().btwStreamingContent).trim();
      const persona = get().btwPersona;
      if (partial) {
        const partialMsg: BtwMessage = {
          id: crypto.randomUUID(),
          role: "assistant",
          content: partial,
          created_at: Date.now(),
          persona,
          model: get().models.find((m) => m.id === get().selectedModel)?.name || get().selectedModel || null,
        };
        set((state) => ({
          btwMessages: [...state.btwMessages, partialMsg],
          btwStreaming: false,
          btwStreamingContent: "",
        }));
      } else {
        set({
          btwStreaming: false,
          btwStreamingContent: "",
        });
      }
      get().pushToast("已停止侧聊输出。", "info");
    },

    retryLastBtwMessage: async () => {
      if (get().btwStreaming) return;
      const msgs = get().btwMessages;
      let lastUserIdx = -1;
      for (let i = msgs.length - 1; i >= 0; i -= 1) {
        if (msgs[i].role === "user") {
          lastUserIdx = i;
          break;
        }
      }
      if (lastUserIdx < 0) return;
      const trimmedHistory = msgs.slice(0, lastUserIdx + 1);
      set({ btwMessages: trimmedHistory, btwError: null });
      await executeBtwTurn(trimmedHistory[lastUserIdx].content, trimmedHistory);
    },

    clearBtwMessages: () => {
      if (get().btwStreaming) {
        get().stopBtwStreaming();
      }
      set({ btwMessages: [], btwStreamingContent: "", btwError: null });
    },

    promoteBtwToSession: async () => {
      const state = get();
      if (state.btwStreaming) return null;
      const valid = state.btwMessages.filter((m) => !m.error && m.content.trim().length > 0);
      if (valid.length === 0) {
        state.pushToast("侧聊还没有可保存的对话内容。", "info");
        return null;
      }

      const firstUser = valid.find((m) => m.role === "user")?.content.trim() || "侧聊对话";
      const suggestedTitle = `${firstUser.slice(0, 32)} (侧聊)`;

      if (state.previewMode) {
        const newSessionId = crypto.randomUUID();
        const now = Date.now();
        const newSession: Session = {
          id: newSessionId,
          title: suggestedTitle,
          created_at: now,
          archived_at: null,
          pinned_at: null,
          parent_session_id: state.btwAnchorSessionId,
          forked_from_message_id: state.btwAnchorMessageId,
          forked_at: state.btwAnchorSessionId ? now : null,
        };
        const persisted: Message[] = valid.map((m, idx) => ({
          id: crypto.randomUUID(),
          session_id: newSessionId,
          role: m.role,
          content: m.content,
          attachments: [],
          created_at: m.created_at || now + idx,
          model: m.role === "assistant" ? (m.model ?? null) : null,
          persona: m.role === "assistant" ? ((m.persona ?? state.btwPersona) as ChatPersona) : null,
          reasoning_summary: null,
        }));
        previewSessionMessages.set(newSessionId, persisted);
        set((curr) => ({
          sessions: [newSession, ...curr.sessions],
          sessionId: newSessionId,
          messages: persisted,
          btwOpen: false,
          btwMessages: [],
          btwStreamingContent: "",
          btwError: null,
        }));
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
            parent_session_id: state.btwAnchorSessionId,
            forked_from_message_id: state.btwAnchorMessageId,
            messages: valid.map((m) => ({
              role: m.role,
              content: m.content,
              persona: m.role === "assistant" ? (m.persona ?? state.btwPersona) : null,
              model: m.role === "assistant" ? (m.model ?? null) : null,
              created_at: m.created_at,
            })),
          }),
        });
        set((curr) => ({
          sessions: [data.session, ...curr.sessions.filter((s) => s.id !== data.session.id)],
          sessionId: data.session.id,
          messages: data.messages,
          btwOpen: false,
          btwMessages: [],
          btwStreamingContent: "",
          btwError: null,
        }));
        state.pushToast("已将侧聊保存为独立对话。", "success");
        return data.session;
      } catch (error) {
        state.pushToast(getErrorMessage(error), "error");
        return null;
      }
    },
  };
};
