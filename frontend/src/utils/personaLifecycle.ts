import { stripThinkingContent, type ChatPersona } from "@arona-chat/shared";

/**
 * Real request lifecycle phases driving Arona / Plana character motion & expression.
 * Driven ONLY by request/stream lifecycle events — NEVER reads or analyzes hidden thinking text.
 * `angry` is an independent rare Arona-only one-shot state triggered strictly by explicit
 * visible roleplay markers or explicit user expression preview.
 */
export type PersonaLifecyclePhase =
  | "idle"
  | "submitting"
  | "thinking"
  | "responding"
  | "success"
  | "cancelled"
  | "error"
  | "angry";

export const NEW_SESSION_LIFECYCLE_KEY = "__new__";

/** Delay before shifting from initial submit/waiting motion into deep thinking pose (ms). */
export const SUBMIT_TO_THINKING_DELAY_MS = 850;
/** Duration to play the short celebratory success pose before settling back to idle (ms). */
export const SUCCESS_SETTLE_DELAY_MS = 1600;
/** Duration to display calm cancelled feedback before settling back to idle (ms). */
export const CANCELLED_SETTLE_DELAY_MS = 2400;
/** Duration to play Arona's 6-frame rare angry strip (~1860ms) before returning cleanly to idle. */
export const ANGRY_SETTLE_DELAY_MS = 2050;

export interface PersonaLifecycleEntry {
  sessionKey: string;
  persona: ChatPersona;
  phase: PersonaLifecyclePhase;
  updatedAt: number;
  seq: number;
  /** Optional short user-facing reason (never internal thinking content) */
  detail?: string | null;
}

/**
 * Extremely strict visible-roleplay marker detector for Arona's rare angry expression.
 * - Matches ONLY explicit parenthetical/bracketed roleplay pouting markers in visible prose
 *   (outside Markdown code blocks and inline code spans).
 * - NEVER triggers for Plana or Default.
 * - NEVER triggers on hidden thinking/reasoning, teacher corrections, ordinary errors,
 *   cancellation, latency, or randomly.
 */
const STRICT_ARONA_ANGRY_MARKER_RE =
  /[（(【\[]\s*(?:气鼓鼓地?|鼓起腮帮子?|鼓着腮帮子?|鼓腮帮子?|小生气|有点生气|真生气了?|生闷气|生气地?嘟嘴|哼[！!]?\s*气鼓鼓|pout(?:s|ing)?|puffs?\s+(?:her\s+)?cheeks?)\s*[）)】\]]/i;

function stripMarkdownCodeForMarkerCheck(text: string): string {
  // Remove fenced code blocks (``` or ~~~) and inline code spans before scanning for roleplay stage directions
  return text
    .replace(/^ {0,3}(`{3,}|~{3,})[^\r\n]*\r?\n[\s\S]*?(?:^ {0,3}\1[ \t]*(?:\r?\n|$)|$)/gm, " ")
    .replace(/(`+)[^\r\n]*?\1/g, " ");
}

export function shouldTriggerAronaAngryFromVisibleReply(
  persona: ChatPersona | null | undefined,
  rawOrVisibleReply: string,
): boolean {
  if (persona !== "arona" || !rawOrVisibleReply) return false;
  const visibleOnly = stripThinkingContent(rawOrVisibleReply);
  if (!visibleOnly.trim()) return false;
  const proseOnly = stripMarkdownCodeForMarkerCheck(visibleOnly);
  return STRICT_ARONA_ANGRY_MARKER_RE.test(proseOnly);
}

export function toLifecycleSessionKey(sessionId: string | null | undefined): string {
  const trimmed = sessionId?.trim();
  return trimmed ? trimmed : NEW_SESSION_LIFECYCLE_KEY;
}

export function createLifecycleEntry(
  prev: PersonaLifecycleEntry | null,
  sessionId: string | null | undefined,
  persona: ChatPersona,
  phase: PersonaLifecyclePhase,
  detail: string | null = null,
  now = Date.now(),
): PersonaLifecycleEntry {
  return {
    sessionKey: toLifecycleSessionKey(sessionId),
    persona,
    phase,
    updatedAt: now,
    seq: (prev?.seq ?? 0) + 1,
    detail,
  };
}

/**
 * Transitions `submitting -> thinking` only if the same request sequence is still waiting.
 */
export function advanceSubmittingToThinking(
  current: PersonaLifecycleEntry | null,
  expectedSeq: number,
  now = Date.now(),
): PersonaLifecycleEntry | null {
  if (!current || current.seq !== expectedSeq || current.phase !== "submitting") {
    return current;
  }
  return {
    ...current,
    phase: "thinking",
    updatedAt: now,
    seq: current.seq + 1,
  };
}

/**
 * Transitions `submitting | thinking -> responding` when the first visible output token arrives.
 */
export function advanceToResponding(
  current: PersonaLifecycleEntry | null,
  sessionId: string | null | undefined,
  persona: ChatPersona,
  now = Date.now(),
): PersonaLifecycleEntry {
  const key = toLifecycleSessionKey(sessionId);
  if (current && current.sessionKey === key && current.persona === persona && current.phase === "responding") {
    return current;
  }
  return createLifecycleEntry(current, sessionId, persona, "responding", null, now);
}

/**
 * Settles a transient post-request phase (`success`, `cancelled`, or one-shot `angry`) back to `idle`
 * if no newer transition occurred.
 */
export function settleTransientLifecycle(
  current: PersonaLifecycleEntry | null,
  expectedSeq: number,
): PersonaLifecycleEntry | null {
  if (!current || current.seq !== expectedSeq) {
    return current;
  }
  if (current.phase === "success" || current.phase === "cancelled" || current.phase === "angry") {
    return null;
  }
  return current;
}

/**
 * Resolves the post-completion terminal phase for a finished assistant turn:
 * Arona plays one-shot `angry` ONLY on strict explicit visible roleplay marker; otherwise `success`.
 */
export function resolveCompletionLifecyclePhase(
  persona: ChatPersona,
  visibleFinalReply: string,
): "success" | "angry" {
  return shouldTriggerAronaAngryFromVisibleReply(persona, visibleFinalReply) ? "angry" : "success";
}

/**
 * Clears transient states when switching sessions or switching active persona so states
 * NEVER leak across conversations or between Arona / Plana / Default.
 */
export function isolateLifecycleOnSessionSwitch(
  current: PersonaLifecycleEntry | null,
  nextSessionId: string | null | undefined,
): PersonaLifecycleEntry | null {
  if (!current) return null;
  const nextKey = toLifecycleSessionKey(nextSessionId);
  if (current.sessionKey === nextKey) {
    return current;
  }
  if (current.phase === "submitting" || current.phase === "thinking" || current.phase === "responding") {
    return current;
  }
  return null;
}

export function isolateLifecycleOnPersonaSwitch(
  current: PersonaLifecycleEntry | null,
  nextPersona: ChatPersona,
): PersonaLifecycleEntry | null {
  if (!current) return null;
  if (current.persona === nextPersona) return current;
  return null;
}

export interface ResolvedSessionLifecycle {
  phase: PersonaLifecyclePhase;
  persona: ChatPersona;
  seq: number;
  detail: string | null;
}

/**
 * Computes the effective lifecycle phase for the CURRENTLY VIEWED session and selected persona,
 * guaranteeing strict isolation across session and persona switches.
 */
export function resolveVisibleSessionLifecycle(params: {
  entry: PersonaLifecycleEntry | null;
  currentSessionId: string | null;
  selectedPersona: ChatPersona;
  sendingMessage: boolean;
  streamingSessionId: string | null;
  streamingPersona: ChatPersona | null;
  visibleStreamingText: string;
  hasActiveFailure: boolean;
  failurePersona?: ChatPersona | null;
  failureError?: string | null;
  hasActiveRecovery: boolean;
}): ResolvedSessionLifecycle {
  const {
    entry,
    currentSessionId,
    selectedPersona,
    sendingMessage,
    streamingSessionId,
    streamingPersona,
    visibleStreamingText,
    hasActiveFailure,
    failurePersona,
    failureError,
    hasActiveRecovery,
  } = params;

  const currentKey = toLifecycleSessionKey(currentSessionId);
  const entryMatchesSession = Boolean(entry && entry.sessionKey === currentKey);
  const streamMatchesSession =
    sendingMessage &&
    (streamingSessionId === null || toLifecycleSessionKey(streamingSessionId) === currentKey);

  // 1. Explicit stream failure on this session takes precedence (never triggers angry)
  if (hasActiveFailure) {
    const errPersona =
      failurePersona ??
      (entryMatchesSession && entry?.phase === "error" ? entry.persona : null) ??
      (streamMatchesSession ? streamingPersona : null) ??
      selectedPersona;
    return {
      phase: "error",
      persona: errPersona,
      seq: entryMatchesSession && entry ? entry.seq : 0,
      detail: failureError ?? (entryMatchesSession ? entry?.detail ?? null : null),
    };
  }

  // 2. Active streaming request belonging to THIS session
  if (streamMatchesSession) {
    const activePersona = streamingPersona ?? (entryMatchesSession ? entry?.persona : null) ?? selectedPersona;
    if (visibleStreamingText.trim().length > 0) {
      return {
        phase: "responding",
        persona: activePersona,
        seq: entryMatchesSession && entry ? entry.seq : 0,
        detail: null,
      };
    }
    if (entryMatchesSession && entry && (entry.phase === "submitting" || entry.phase === "thinking")) {
      return {
        phase: entry.phase,
        persona: activePersona,
        seq: entry.seq,
        detail: null,
      };
    }
    return {
      phase: "thinking",
      persona: activePersona,
      seq: entryMatchesSession && entry ? entry.seq : 0,
      detail: null,
    };
  }

  // 3. Disconnected recovery banner on this session -> error attention (never triggers angry)
  if (hasActiveRecovery) {
    return {
      phase: "error",
      persona: (entryMatchesSession && entry ? entry.persona : null) ?? selectedPersona,
      seq: entryMatchesSession && entry ? entry.seq : 0,
      detail: "流式连接已中断",
    };
  }

  // 4. Scoped transient post-request or explicit preview state (`success` / `cancelled` / `error` / `angry`)
  if (entryMatchesSession && entry && entry.phase !== "idle") {
    return {
      phase: entry.phase,
      persona: entry.persona,
      seq: entry.seq,
      detail: entry.detail ?? null,
    };
  }

  // 5. Calm idle state bound to currently selected persona
  return {
    phase: "idle",
    persona: selectedPersona,
    seq: 0,
    detail: null,
  };
}

export interface PersonaPhaseCopy {
  title: string;
  subtitle: string;
  ariaLabel: string;
}

export function getPersonaPhaseCopy(persona: ChatPersona, phase: PersonaLifecyclePhase): PersonaPhaseCopy {
  if (persona === "arona") {
    switch (phase) {
      case "submitting":
        return {
          title: "阿罗娜正在接收指令…",
          subtitle: "什亭之匣已建立连接，稍等一下下哦",
          ariaLabel: "阿罗娜正在接收指令",
        };
      case "thinking":
        return {
          title: "阿罗娜正在整理思路…",
          subtitle: "请稍候，整理好后立刻回复老师",
          ariaLabel: "阿罗娜正在思考等待回复",
        };
      case "responding":
        return {
          title: "阿罗娜正在回复…",
          subtitle: "正在持续输出内容",
          ariaLabel: "阿罗娜正在输出回复",
        };
      case "success":
        return {
          title: "阿罗娜回复完成！",
          subtitle: "已整理完毕，请老师查阅",
          ariaLabel: "阿罗娜已完成本次回复",
        };
      case "angry":
        return {
          title: "阿罗娜气鼓鼓的！",
          subtitle: "罕用角色情绪表现，片刻后恢复正常",
          ariaLabel: "阿罗娜气鼓鼓表情",
        };
      case "cancelled":
        return {
          title: "已暂停本次回复",
          subtitle: "阿罗娜已停止接收，随时可以继续提问",
          ariaLabel: "已取消阿罗娜本次回复",
        };
      case "error":
        return {
          title: "哎呀，通信好像中断了",
          subtitle: "连接遇到异常，可以点击下方重试",
          ariaLabel: "阿罗娜回复遇到异常",
        };
      case "idle":
      default:
        return {
          title: "阿罗娜待命中",
          subtitle: "随时准备协助老师",
          ariaLabel: "阿罗娜待命中",
        };
    }
  }

  if (persona === "plana") {
    switch (phase) {
      case "submitting":
        return {
          title: "普拉娜正在接收指令…",
          subtitle: "请求已提交，正在建立响应链路",
          ariaLabel: "普拉娜正在接收指令",
        };
      case "thinking":
        return {
          title: "普拉娜正在推演方案…",
          subtitle: "正在准备答复，请稍候",
          ariaLabel: "普拉娜正在思考等待回复",
        };
      case "responding":
        return {
          title: "普拉娜正在输出…",
          subtitle: "正在同步回复内容",
          ariaLabel: "普拉娜正在输出回复",
        };
      case "success":
        return {
          title: "普拉娜已完成输出",
          subtitle: "请老师确认结果",
          ariaLabel: "普拉娜已完成本次回复",
        };
      case "cancelled":
        return {
          title: "已终止当前输出",
          subtitle: "等待老师的下一条指示",
          ariaLabel: "已取消普拉娜本次回复",
        };
      case "error":
        return {
          title: "响应链路异常中断",
          subtitle: "请检查配置或点击重试",
          ariaLabel: "普拉娜回复遇到异常",
        };
      case "idle":
      default:
        return {
          title: "普拉娜待命中",
          subtitle: "随时等待指示",
          ariaLabel: "普拉娜待命中",
        };
    }
  }

  // Neutral default persona — never misclassified as Arona or Plana
  switch (phase) {
    case "submitting":
      return {
        title: "正在发送请求…",
        subtitle: "等待模型建立响应",
        ariaLabel: "正在发送请求",
      };
    case "thinking":
      return {
        title: "正在准备回复…",
        subtitle: "模型正在处理中，请稍候",
        ariaLabel: "模型正在准备回复",
      };
    case "responding":
      return {
        title: "正在输出回复…",
        subtitle: "内容持续生成中",
        ariaLabel: "正在输出回复",
      };
    case "success":
      return {
        title: "回复已完成",
        subtitle: "本次生成已结束",
        ariaLabel: "回复已完成",
      };
    case "cancelled":
      return {
        title: "已停止生成",
        subtitle: "已取消本次流式输出",
        ariaLabel: "已停止生成",
      };
    case "error":
      return {
        title: "回复中断",
        subtitle: "请检查网络或配置后重试",
        ariaLabel: "回复遇到异常",
      };
    case "idle":
    default:
      return {
        title: "终端就绪",
        subtitle: "等待输入",
        ariaLabel: "终端就绪",
      };
  }
}
