import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { Search, Sparkles, X } from "lucide-react";
import { stripThinkingContent } from "@arona-chat/shared";
import { useStore } from "../store/useStore";
import type { ExplicitPersona, PersonaVisualMode } from "../utils/personaAssets";
import {
  getPersonaPhaseCopy,
  resolveVisibleSessionLifecycle,
  toLifecycleSessionKey,
} from "../utils/personaLifecycle";
import {
  createInitialIdleState,
  getIdleActionCopy,
  interruptIdleAction,
  pickNextQuietDelayMs,
  selectNextIdleAction,
  startIdleAction,
  triggerWakeFromNap,
  type IdleActionKind,
  type IdleSchedulerState,
  type StageSlot,
} from "../utils/personaIdleScheduler";
import { PersonaSpritePlayer } from "./PersonaSpritePlayer";
import { TeleportParticleCanvas, type TeleportBurstSpec } from "./TeleportParticles";

const SLOT_NORM_X: Record<StageSlot, number> = {
  left: 0.24,
  center: 0.5,
  right: 0.76,
};

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
      : false,
  );
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const q = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReduced(q.matches);
    q.addEventListener("change", sync);
    return () => q.removeEventListener("change", sync);
  }, []);
  return reduced;
}

export interface PersonaCompanionStageProps {
  messageSearch: string;
  onMessageSearchChange: (q: string) => void;
  hasMessages: boolean;
  matchCount: number;
}

declare global {
  interface Window {
    __aronaStageTest?: {
      triggerIdleAction: (kind: Exclude<IdleActionKind, "none" | "startled">) => void;
      wakeNap: () => void;
      getState: () => { persona: ExplicitPersona; action: IdleActionKind; slot: StageSlot; phase: string };
    };
  }
}

/**
 * Persistent lightweight Arona / Plana character stage pinned gently at the top of the chat pane.
 * - Always visible during welcome and active chat without blocking message prose or scrolling.
 * - Real request lifecycle always preempts autonomous idle actions; hidden thinking is NEVER read.
 * - Idle scheduler runs weighted/cooldown/mutex behaviors (nap + clickable startled wakeup,
 *   strawberry milk, Plana sitting daydream, duo interaction, BA geometric particle teleport).
 * - Pauses timers & RAF when tab/window is hidden; honors prefers-reduced-motion & user setting.
 */
export function PersonaCompanionStage({
  messageSearch,
  onMessageSearchChange,
  hasMessages,
  matchCount,
}: PersonaCompanionStageProps) {
  const {
    sessionId,
    selectedPersona,
    sendingMessage,
    streamingSessionId,
    streamingPersona,
    streamingMessage,
    personaLifecycle,
    streamFailure,
    streamRecovery,
    profile,
    previewAronaAngry,
  } = useStore(
    useShallow((state) => ({
      sessionId: state.sessionId,
      selectedPersona: state.selectedPersona,
      sendingMessage: state.sendingMessage,
      streamingSessionId: state.streamingSessionId,
      streamingPersona: state.streamingPersona,
      streamingMessage: state.streamingMessage,
      personaLifecycle: state.personaLifecycle,
      streamFailure: state.streamFailure,
      streamRecovery: state.streamRecovery,
      profile: state.profile,
      previewAronaAngry: state.previewAronaAngry,
    })),
  );

  const reducedMotion = usePrefersReducedMotion();
  const idleEnabled = (profile?.persona_idle_actions_enabled ?? true) && !reducedMotion;

  const activeStreamFailure = streamFailure?.session_id === sessionId ? streamFailure : null;
  const activeRecovery = streamRecovery?.session_id === sessionId ? streamRecovery : null;
  const isCurrentSessionStreaming =
    sendingMessage &&
    (streamingSessionId === null || toLifecycleSessionKey(streamingSessionId) === toLifecycleSessionKey(sessionId));
  const visibleStreamingText = useMemo(
    () => (isCurrentSessionStreaming ? stripThinkingContent(streamingMessage) : ""),
    [isCurrentSessionStreaming, streamingMessage],
  );

  const lifecycle = useMemo(
    () =>
      resolveVisibleSessionLifecycle({
        entry: personaLifecycle,
        currentSessionId: sessionId,
        selectedPersona,
        sendingMessage,
        streamingSessionId,
        streamingPersona,
        visibleStreamingText,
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
      visibleStreamingText,
      activeStreamFailure,
      activeRecovery,
    ],
  );

  const stagePersona: ExplicitPersona = lifecycle.persona === "plana" ? "plana" : "arona";

  const [idleState, setIdleState] = useState<IdleSchedulerState>(() => createInitialIdleState(stagePersona));
  const [teleportBurst, setTeleportBurst] = useState<TeleportBurstSpec | null>(null);
  const [teleportPhase, setTeleportPhase] = useState<"none" | "out" | "in">("none");
  const [searchOpen, setSearchOpen] = useState(false);
  const [pageHidden, setPageHidden] = useState(() => (typeof document !== "undefined" ? document.hidden : false));

  const prevPersonaRef = useRef<ExplicitPersona>(stagePersona);
  const burstIdRef = useRef(0);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const idleTimerRef = useRef<number | null>(null);
  const teleportTimerRef = useRef<number | null>(null);
  const idleStateRef = useRef(idleState);
  idleStateRef.current = idleState;

  const fireTeleport = useCallback(
    (persona: ExplicitPersona, fromSlot: StageSlot, toSlot: StageSlot, kind: TeleportBurstSpec["kind"]) => {
      if (reducedMotion) return;
      if (teleportTimerRef.current !== null) {
        window.clearTimeout(teleportTimerRef.current);
        teleportTimerRef.current = null;
      }
      burstIdRef.current += 1;
      setTeleportBurst({
        id: burstIdRef.current,
        persona,
        fromX: SLOT_NORM_X[fromSlot],
        toX: SLOT_NORM_X[toSlot],
        kind,
      });
      setTeleportPhase("out");
      teleportTimerRef.current = window.setTimeout(() => {
        setTeleportPhase("in");
        teleportTimerRef.current = window.setTimeout(() => {
          setTeleportPhase("none");
          setTeleportBurst(null);
          teleportTimerRef.current = null;
        }, 420);
      }, 220);
    },
    [reducedMotion],
  );

  // Page visibility watcher — zero background timers/CPU when page is hidden
  useEffect(() => {
    if (typeof document === "undefined") return;
    const onVisibility = () => setPageHidden(document.hidden);
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  // Persona switch triggers geometric fragment teleport swap + clean idle reset
  useEffect(() => {
    if (prevPersonaRef.current !== stagePersona) {
      const prevSlot = idleStateRef.current.slot;
      prevPersonaRef.current = stagePersona;
      setIdleState(createInitialIdleState(stagePersona));
      fireTeleport(stagePersona, prevSlot, "center", "swap");
    }
  }, [stagePersona, fireTeleport]);

  // Any non-idle request lifecycle phase immediately interrupts autonomous leisure actions
  useEffect(() => {
    if (lifecycle.phase !== "idle") {
      setIdleState((curr) => interruptIdleAction(curr, stagePersona));
    }
  }, [lifecycle.phase, stagePersona]);

  // User typing in main composer immediately interrupts idle behaviors (never blocks typing)
  useEffect(() => {
    const onComposerActivity = () => {
      setIdleState((curr) => (curr.action !== "none" ? interruptIdleAction(curr, curr.persona) : curr));
    };
    window.addEventListener("ba:composer-activity", onComposerActivity);
    return () => window.removeEventListener("ba:composer-activity", onComposerActivity);
  }, []);

  // If user disables idle actions in settings or enables reduced-motion, stop current leisure clip
  useEffect(() => {
    if (!idleEnabled) {
      setIdleState((curr) => (curr.action !== "none" && curr.action !== "startled" ? interruptIdleAction(curr, curr.persona) : curr));
    }
  }, [idleEnabled]);

  // Autonomous idle scheduler timer loop
  useEffect(() => {
    if (idleTimerRef.current !== null) {
      window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
    if (pageHidden) return;

    // Settle startled wakeup or any active idle action at its natural duration end
    if (idleState.action !== "none") {
      const remaining = Math.max(120, idleState.endsAt - Date.now());
      idleTimerRef.current = window.setTimeout(() => {
        idleTimerRef.current = null;
        const finishedAction = idleStateRef.current.action;
        if (finishedAction === "duo") {
          const guest: ExplicitPersona = stagePersona === "arona" ? "plana" : "arona";
          fireTeleport(guest, "center", "right", "guest-exit");
        }
        setIdleState((curr) => interruptIdleAction(curr, stagePersona));
      }, remaining);
      return () => {
        if (idleTimerRef.current !== null) {
          window.clearTimeout(idleTimerRef.current);
          idleTimerRef.current = null;
        }
      };
    }

    // Schedule next weighted idle action only during calm idle when enabled
    if (lifecycle.phase !== "idle" || !idleEnabled) {
      return;
    }

    const delay = pickNextQuietDelayMs();
    idleTimerRef.current = window.setTimeout(() => {
      idleTimerRef.current = null;
      const picked = selectNextIdleAction(idleStateRef.current, Date.now());
      if (!picked) return;

      const prevSlot = idleStateRef.current.slot;
      const nextState = startIdleAction(idleStateRef.current, picked.definition.kind, Date.now());
      if (picked.definition.kind === "teleport") {
        fireTeleport(stagePersona, prevSlot, nextState.slot, "reposition");
      } else if (picked.definition.kind === "duo") {
        const guest: ExplicitPersona = stagePersona === "arona" ? "plana" : "arona";
        fireTeleport(guest, "right", "center", "guest-enter");
      }
      setIdleState(nextState);
    }, delay);

    return () => {
      if (idleTimerRef.current !== null) {
        window.clearTimeout(idleTimerRef.current);
        idleTimerRef.current = null;
      }
    };
  }, [idleState, lifecycle.phase, idleEnabled, pageHidden, stagePersona, fireTeleport]);

  useEffect(() => {
    return () => {
      if (teleportTimerRef.current !== null) window.clearTimeout(teleportTimerRef.current);
      if (idleTimerRef.current !== null) window.clearTimeout(idleTimerRef.current);
    };
  }, []);

  const handleStageCharacterActivate = useCallback(() => {
    const curr = idleStateRef.current;
    if (lifecycle.phase !== "idle") return;
    if (stagePersona === "arona" && curr.action === "nap") {
      setIdleState((s) => triggerWakeFromNap(s, Date.now()));
      return;
    }
    // Gentle non-model local interaction: clicking awake idle companion triggers a cheerful wave (never angry)
    if (curr.action === "none") {
      setIdleState((s) => startIdleAction(s, "greeting", Date.now()));
    }
  }, [lifecycle.phase, stagePersona]);

  // Lightweight deterministic hook for automated Playwright / EXE verification (never calls any model)
  useEffect(() => {
    window.__aronaStageTest = {
      triggerIdleAction: (kind) => {
        const curr = idleStateRef.current;
        const prevSlot = curr.slot;
        const next = startIdleAction(
          { ...curr, persona: stagePersona, cooldownUntil: {}, lastAction: "none" },
          kind,
          Date.now(),
        );
        if (kind === "teleport") {
          fireTeleport(stagePersona, prevSlot, next.slot, "reposition");
        } else if (kind === "duo") {
          const guest: ExplicitPersona = stagePersona === "arona" ? "plana" : "arona";
          fireTeleport(guest, "right", "center", "guest-enter");
        }
        setIdleState(next);
      },
      wakeNap: () => {
        setIdleState((s) => triggerWakeFromNap(s, Date.now()));
      },
      getState: () => ({
        persona: stagePersona,
        action: idleStateRef.current.action,
        slot: idleStateRef.current.slot,
        phase: lifecycle.phase,
      }),
    };
    return () => {
      delete window.__aronaStageTest;
    };
  }, [stagePersona, lifecycle.phase, fireTeleport]);

  // Resolve visual sprite mode & caption
  const isLifecycleActive = lifecycle.phase !== "idle";
  const resolvedVisualMode: PersonaVisualMode = useMemo(() => {
    if (isLifecycleActive) {
      return lifecycle.phase;
    }
    switch (idleState.action) {
      case "nap":
        return "nap";
      case "startled":
        return "startled";
      case "milk":
        return "milk";
      case "sit":
        return "sit";
      case "duo":
        return "duo";
      case "greeting":
        return "greeting";
      case "happy":
        return "happy";
      case "stroll":
        return idleState.slot === "left" ? "strollLeft" : "strollRight";
      case "teleport":
      case "none":
      default:
        return "idle";
    }
  }, [isLifecycleActive, lifecycle.phase, idleState.action, idleState.slot]);

  const phaseCopy = useMemo(
    () => getPersonaPhaseCopy(stagePersona, lifecycle.phase),
    [stagePersona, lifecycle.phase],
  );
  const idleCopy = useMemo(
    () => (!isLifecycleActive ? getIdleActionCopy(stagePersona, idleState.action) : null),
    [isLifecycleActive, stagePersona, idleState.action],
  );

  const isNappingArona = !isLifecycleActive && stagePersona === "arona" && idleState.action === "nap";
  const isInteractive = !isLifecycleActive && (isNappingArona || idleState.action === "none");
  const effectiveSlot: StageSlot = isLifecycleActive || idleState.action === "duo" ? "center" : idleState.slot;

  const stageTitle = idleCopy ? idleCopy.badge : phaseCopy.title;
  const stageSubtitle =
    lifecycle.phase === "error" && lifecycle.detail
      ? lifecycle.detail
      : idleCopy
        ? idleCopy.hint
          ? `${idleCopy.caption} · ${idleCopy.hint}`
          : idleCopy.caption
        : phaseCopy.subtitle;

  return (
    <section
      className={`arona-companion-stage is-persona-${stagePersona} is-phase-${lifecycle.phase} is-idle-${idleState.action}`}
      aria-label="常驻角色动态舞台"
      data-companion-stage="true"
      data-persona-stage={stagePersona}
      data-lifecycle-phase={lifecycle.phase}
      data-idle-action={idleState.action}
      data-stage-slot={effectiveSlot}
    >
      <div className="arona-companion-stage__arena">
        <TeleportParticleCanvas burst={teleportBurst} reducedMotion={reducedMotion} />

        <div
          className={`arona-companion-actor is-slot-${effectiveSlot} is-tp-${teleportPhase}${isNappingArona ? " is-clickable-nap" : ""}${isInteractive ? " is-interactive" : ""}`}
          role={isInteractive ? "button" : undefined}
          tabIndex={isInteractive ? 0 : undefined}
          aria-label={
            isNappingArona
              ? "阿罗娜正在课桌上打盹，点击或按回车叫醒她"
              : isInteractive
                ? `${stagePersona === "plana" ? "普拉娜" : "阿罗娜"}待机中，点击打招呼`
                : phaseCopy.ariaLabel
          }
          title={isNappingArona ? "点一下叫醒打盹的阿罗娜～" : undefined}
          onClick={isInteractive ? handleStageCharacterActivate : undefined}
          onKeyDown={
            isInteractive
              ? (event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    handleStageCharacterActivate();
                  }
                }
              : undefined
          }
        >
          <PersonaSpritePlayer
            persona={stagePersona}
            mode={resolvedVisualMode}
            size="stage"
            playKey={isLifecycleActive ? lifecycle.seq : idleState.playSeq}
            label={idleCopy ? idleCopy.caption : phaseCopy.ariaLabel}
          />
        </div>
      </div>

      <div className="arona-companion-stage__info" role="status" aria-live="polite">
        <div className="arona-companion-stage__title-row">
          <span className={`arona-stage-pill is-persona-${stagePersona}`}>
            {stagePersona === "plana" ? "PLANA" : "ARONA"}
          </span>
          <strong className="arona-companion-stage__title">{stageTitle}</strong>
          {(lifecycle.phase === "submitting" || lifecycle.phase === "thinking") ? (
            <span className="arona-calm-dots" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
          ) : null}
        </div>
        <span className="arona-companion-stage__sub">{stageSubtitle}</span>
      </div>

      <div className="arona-companion-stage__tools">
        {hasMessages ? (
          searchOpen ? (
            <div className="arona-inline-msg-search">
              <Search size={13} aria-hidden="true" />
              <input
                ref={searchInputRef}
                type="search"
                value={messageSearch}
                onChange={(e) => onMessageSearchChange(e.target.value)}
                placeholder="搜本会话…"
                aria-label="在当前对话中搜索消息"
              />
              {messageSearch.trim() ? (
                <span className="arona-inline-msg-search__count">{matchCount}</span>
              ) : null}
              <button
                type="button"
                className="arona-stage-mini-btn"
                aria-label="关闭对话搜索"
                onClick={() => {
                  onMessageSearchChange("");
                  setSearchOpen(false);
                }}
              >
                <X size={13} aria-hidden="true" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="ba-button ba-button--ghost ba-button--sm arona-stage-tool-btn"
              title="在当前对话中搜索关键词"
              aria-label="搜索当前对话"
              onClick={() => {
                setSearchOpen(true);
                window.setTimeout(() => searchInputRef.current?.focus(), 20);
              }}
            >
              <Search size={14} aria-hidden="true" />
              <span className="arona-stage-tool-label">搜消息</span>
            </button>
          )
        ) : null}

        {stagePersona === "arona" ? (
          <button
            type="button"
            className="ba-button ba-button--ghost ba-button--sm arona-angry-preview-btn"
            data-action="preview-arona-angry"
            disabled={sendingMessage || lifecycle.phase === "angry"}
            onClick={previewAronaAngry}
            title="主动预览阿罗娜罕用生气光环（单次播放约 1.86 秒后恢复）"
          >
            <Sparkles size={13} aria-hidden="true" />
            <span>{lifecycle.phase === "angry" ? "气鼓鼓中…" : "气鼓鼓"}</span>
          </button>
        ) : null}
      </div>
    </section>
  );
}
