import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { stripThinkingContent } from "@arona-chat/shared";
import { useStore } from "../store/useStore";
import type { ExplicitPersona, PersonaVisualMode } from "../utils/personaAssets";
import {
  getPersonaPhaseCopy,
  resolveVisibleSessionLifecycle,
  toLifecycleSessionKey,
  type PersonaPhaseCopy,
} from "../utils/personaLifecycle";
import {
  createInitialIdleState,
  getIdleActionCopy,
  interruptIdleAction,
  pickNextQuietDelayMs,
  selectNextIdleAction,
  startIdleAction,
  triggerWakeFromNap,
  type IdleActionCopy,
  type IdleActionKind,
  type IdleSchedulerState,
  type StageSlot,
} from "../utils/personaIdleScheduler";
import type { TeleportBurstSpec } from "../components/TeleportParticles";

const SLOT_NORM_X: Record<StageSlot, number> = {
  left: 0.24,
  center: 0.5,
  right: 0.76,
};

export function usePrefersReducedMotion(): boolean {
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

declare global {
  interface Window {
    __aronaStageTest?: {
      triggerIdleAction: (kind: Exclude<IdleActionKind, "none" | "startled">) => void;
      wakeNap: () => void;
      getState: () => {
        persona: ExplicitPersona;
        action: IdleActionKind;
        slot: StageSlot;
        phase: string;
        patrolX?: number;
        patrolFacing?: "right" | "left";
      };
    };
  }
}

export interface PersonaStageControllerOptions {
  /** Override horizontal norm coordinates for teleport particles (e.g., interactive runway vs compact arena) */
  getTeleportCoords?: (kind: TeleportBurstSpec["kind"], fromSlot: StageSlot, toSlot: StageSlot) => { fromX: number; toX: number };
  /** Optional dynamic patrol state reader for automated tests */
  readPatrolTelemetry?: () => { patrolX: number; patrolFacing: "right" | "left" } | null;
}

export interface PersonaStageControllerResult {
  lifecycle: ReturnType<typeof resolveVisibleSessionLifecycle>;
  stagePersona: ExplicitPersona;
  companionPersona: ExplicitPersona;
  idleState: IdleSchedulerState;
  teleportBurst: TeleportBurstSpec | null;
  teleportPhase: "none" | "out" | "in";
  reducedMotion: boolean;
  idleEnabled: boolean;
  pageHidden: boolean;
  sendingMessage: boolean;
  isLifecycleActive: boolean;
  isNappingArona: boolean;
  isInteractive: boolean;
  effectiveSlot: StageSlot;
  resolvedVisualMode: PersonaVisualMode;
  phaseCopy: PersonaPhaseCopy;
  idleCopy: IdleActionCopy | null;
  stageTitle: string;
  stageSubtitle: string;
  previewAronaAngry: () => void;
  setSelectedPersona: (persona: ExplicitPersona) => void;
  handleStageCharacterActivate: () => void;
}

/**
 * Shared request-lifecycle + autonomous idle scheduler + geometric particle teleport controller
 * used identically by both Classic (`PersonaCompanionStage`) and Interactive (`PersonaInteractiveStage`) modes.
 * - Real request lifecycle & user typing ALWAYS preempt autonomous leisure actions.
 * - Hidden model thinking is NEVER read or surfaced.
 * - Pauses timers when page is hidden; honors `prefers-reduced-motion` and user setting.
 */
export function usePersonaStageController(
  options: PersonaStageControllerOptions = {},
): PersonaStageControllerResult {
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
    setSelectedPersona,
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
      setSelectedPersona: state.setSelectedPersona,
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
  const companionPersona: ExplicitPersona = stagePersona === "arona" ? "plana" : "arona";

  const [idleState, setIdleState] = useState<IdleSchedulerState>(() => createInitialIdleState(stagePersona));
  const [teleportBurst, setTeleportBurst] = useState<TeleportBurstSpec | null>(null);
  const [teleportPhase, setTeleportPhase] = useState<"none" | "out" | "in">("none");
  const [pageHidden, setPageHidden] = useState(() => (typeof document !== "undefined" ? document.hidden : false));

  const prevPersonaRef = useRef<ExplicitPersona>(stagePersona);
  const burstIdRef = useRef(0);
  const idleTimerRef = useRef<number | null>(null);
  const teleportTimerRef = useRef<number | null>(null);
  const idleStateRef = useRef(idleState);
  idleStateRef.current = idleState;

  const getTeleportCoordsRef = useRef(options.getTeleportCoords);
  getTeleportCoordsRef.current = options.getTeleportCoords;
  const readPatrolTelemetryRef = useRef(options.readPatrolTelemetry);
  readPatrolTelemetryRef.current = options.readPatrolTelemetry;

  const fireTeleport = useCallback(
    (persona: ExplicitPersona, fromSlot: StageSlot, toSlot: StageSlot, kind: TeleportBurstSpec["kind"]) => {
      if (reducedMotion) return;
      if (teleportTimerRef.current !== null) {
        window.clearTimeout(teleportTimerRef.current);
        teleportTimerRef.current = null;
      }
      burstIdRef.current += 1;
      const custom = getTeleportCoordsRef.current?.(kind, fromSlot, toSlot);
      setTeleportBurst({
        id: burstIdRef.current,
        persona,
        fromX: custom ? custom.fromX : SLOT_NORM_X[fromSlot],
        toX: custom ? custom.toX : SLOT_NORM_X[toSlot],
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
      setIdleState((curr) =>
        curr.action !== "none" && curr.action !== "startled" ? interruptIdleAction(curr, curr.persona) : curr,
      );
    }
  }, [idleEnabled]);

  // Autonomous idle scheduler timer loop
  useEffect(() => {
    if (idleTimerRef.current !== null) {
      window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
    if (pageHidden) return;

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
    if (curr.action === "none") {
      setIdleState((s) => startIdleAction(s, "greeting", Date.now()));
    }
  }, [lifecycle.phase, stagePersona]);

  // Deterministic local verification hook (never calls any model)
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
      getState: () => {
        const telemetry = readPatrolTelemetryRef.current?.() ?? null;
        return {
          persona: stagePersona,
          action: idleStateRef.current.action,
          slot: idleStateRef.current.slot,
          phase: lifecycle.phase,
          ...(telemetry ? telemetry : {}),
        };
      },
    };
    return () => {
      delete window.__aronaStageTest;
    };
  }, [stagePersona, lifecycle.phase, fireTeleport]);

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
      case "patrol":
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

  return {
    lifecycle,
    stagePersona,
    companionPersona,
    idleState,
    teleportBurst,
    teleportPhase,
    reducedMotion,
    idleEnabled,
    pageHidden,
    sendingMessage,
    isLifecycleActive,
    isNappingArona,
    isInteractive,
    effectiveSlot,
    resolvedVisualMode,
    phaseCopy,
    idleCopy,
    stageTitle,
    stageSubtitle,
    previewAronaAngry,
    setSelectedPersona,
    handleStageCharacterActivate,
  };
}
