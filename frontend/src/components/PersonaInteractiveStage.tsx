import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Search, Sparkles, X } from "lucide-react";
import type { PersonaVisualMode } from "../utils/personaAssets";
import { computePatrolKinematics, type StageSlot } from "../utils/personaIdleScheduler";
import { usePersonaStageController } from "../hooks/usePersonaStageController";
import { PersonaSpritePlayer } from "./PersonaSpritePlayer";
import { TeleportParticleCanvas, type TeleportBurstSpec } from "./TeleportParticles";

const STATION_X = 0.06;
const COMPANION_X = 0.94;
const MAX_PATROL_X_WITH_COMPANION = 0.72;
const MAX_PATROL_X_SOLO = 0.92;

const SLOT_RUNWAY_X: Record<StageSlot, number> = {
  left: STATION_X,
  center: 0.36,
  right: 0.64,
};

export interface PersonaInteractiveStageProps {
  messageSearch: string;
  onMessageSearchChange: (q: string) => void;
  hasMessages: boolean;
  matchCount: number;
}

/**
 * Interactive ("大互动版") enlarged dual-character stage positioned directly above the composer
 * in the main chat area (to the right of the floating sidebar).
 * - Displays enlarged animated Arona and Plana on an open BA sky runway without blocking messages or buttons.
 * - During chatting/waiting/thinking/responding, active character stays cleanly anchored at left speaking station
 *   directly beneath the speech-bubble callout tail.
 * - During calm idle, supports all autonomous behaviors (nap + click wakeup, strawberry milk, Plana sitting,
 *   duo interaction, geometric particle teleport) PLUS smooth RAF back-and-forth running patrol using Arona's
 *   existing runningRight / runningLeft frames.
 * - Immediately ends patrol and returns naturally to station when user types, sends, or model responds.
 */
export function PersonaInteractiveStage({
  messageSearch,
  onMessageSearchChange,
  hasMessages,
  matchCount,
}: PersonaInteractiveStageProps) {
  const [searchOpen, setSearchOpen] = useState(false);
  const [patrolFacing, setPatrolFacing] = useState<"right" | "left">("right");
  const [isNarrowChat, setIsNarrowChat] = useState(() =>
    typeof window !== "undefined" ? window.matchMedia("(max-width: 520px)").matches : false,
  );

  const stageRef = useRef<HTMLElement | null>(null);
  const primaryActorRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const patrolTelemetryRef = useRef<{ patrolX: number; patrolFacing: "right" | "left" }>({
    patrolX: STATION_X,
    patrolFacing: "right",
  });

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(max-width: 520px)");
    const sync = () => setIsNarrowChat(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  const getTeleportCoords = useCallback(
    (kind: TeleportBurstSpec["kind"], fromSlot: StageSlot, toSlot: StageSlot) => {
      if (kind === "swap") {
        return { fromX: COMPANION_X, toX: STATION_X };
      }
      if (kind === "guest-enter") {
        return { fromX: COMPANION_X, toX: 0.5 };
      }
      if (kind === "guest-exit") {
        return { fromX: 0.5, toX: COMPANION_X };
      }
      return {
        fromX: SLOT_RUNWAY_X[fromSlot],
        toX: SLOT_RUNWAY_X[toSlot],
      };
    },
    [],
  );

  const readPatrolTelemetry = useCallback(() => ({ ...patrolTelemetryRef.current }), []);

  const {
    lifecycle,
    stagePersona,
    companionPersona,
    idleState,
    teleportBurst,
    teleportPhase,
    reducedMotion,
    pageHidden,
    sendingMessage,
    isLifecycleActive,
    isNappingArona,
    isInteractive,
    resolvedVisualMode,
    phaseCopy,
    idleCopy,
    stageTitle,
    stageSubtitle,
    previewAronaAngry,
    setSelectedPersona,
    handleStageCharacterActivate,
  } = usePersonaStageController({
    getTeleportCoords,
    readPatrolTelemetry,
  });

  // Companion is displayed alongside active persona except during duo (both are inside duo strip)
  // or ultra-narrow active chat where the active character needs full horizontal patrol runway.
  const showCompanion = idleState.action !== "duo" && !(isNarrowChat && hasMessages);

  const isPatrolRunning =
    !isLifecycleActive &&
    stagePersona === "arona" &&
    (idleState.action === "patrol" || idleState.action === "stroll") &&
    !reducedMotion &&
    !pageHidden;

  // Target resting X when not actively RAF-patrolling
  const restingX = useMemo(() => {
    if (isLifecycleActive) return STATION_X;
    if (idleState.action === "duo") return 0.5;
    if (idleState.action === "teleport") return SLOT_RUNWAY_X[idleState.slot];
    return STATION_X;
  }, [isLifecycleActive, idleState.action, idleState.slot]);

  // Smooth RAF back-and-forth patrol loop using Arona's runningRight / runningLeft frames
  useEffect(() => {
    const actorEl = primaryActorRef.current;
    const stageEl = stageRef.current;

    if (!isPatrolRunning) {
      patrolTelemetryRef.current = { patrolX: restingX, patrolFacing: "right" };
      if (actorEl) {
        actorEl.style.setProperty("--actor-x", restingX.toFixed(4));
      }
      if (stageEl) {
        stageEl.dataset.patrolX = restingX.toFixed(3);
        stageEl.dataset.patrolFacing = "right";
      }
      setPatrolFacing("right");
      return;
    }

    const durationMs = Math.max(2400, idleState.endsAt - idleState.startedAt);
    const maxPatrolX = showCompanion ? MAX_PATROL_X_WITH_COMPANION : MAX_PATROL_X_SOLO;
    const startTs = performance.now();
    let lastFacing: "right" | "left" = "right";
    let rafId = 0;

    setPatrolFacing("right");

    const step = (now: number) => {
      const elapsed = now - startTs;
      const kin = computePatrolKinematics(elapsed, durationMs, STATION_X, maxPatrolX);
      patrolTelemetryRef.current = { patrolX: kin.x, patrolFacing: kin.facing };

      if (actorEl) {
        actorEl.style.setProperty("--actor-x", kin.x.toFixed(4));
      }
      if (stageEl) {
        stageEl.dataset.patrolX = kin.x.toFixed(3);
        stageEl.dataset.patrolFacing = kin.facing;
      }
      if (kin.facing !== lastFacing) {
        lastFacing = kin.facing;
        setPatrolFacing(kin.facing);
      }

      if (elapsed < durationMs) {
        rafId = window.requestAnimationFrame(step);
      }
    };

    rafId = window.requestAnimationFrame(step);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [isPatrolRunning, idleState.startedAt, idleState.endsAt, idleState.playSeq, restingX, showCompanion]);

  const effectiveVisualMode: PersonaVisualMode = useMemo(() => {
    if (isPatrolRunning) {
      return patrolFacing === "left" ? "strollLeft" : "strollRight";
    }
    if (reducedMotion && (idleState.action === "patrol" || idleState.action === "stroll")) {
      return "idle";
    }
    return resolvedVisualMode;
  }, [isPatrolRunning, patrolFacing, reducedMotion, idleState.action, resolvedVisualMode]);

  const primaryStyle = useMemo(
    () => ({ "--actor-x": restingX.toFixed(4) }) as CSSProperties,
    [restingX],
  );
  const companionStyle = useMemo(
    () => ({ "--actor-x": COMPANION_X.toFixed(4) }) as CSSProperties,
    [],
  );

  const companionLabel = companionPersona === "plana" ? "普拉娜" : "阿罗娜";
  const canSwitchCompanion = !sendingMessage;

  return (
    <section
      ref={stageRef}
      className={[
        "arona-interactive-stage",
        `is-persona-${stagePersona}`,
        `is-phase-${lifecycle.phase}`,
        `is-idle-${idleState.action}`,
        hasMessages ? "is-chat" : "is-home",
        isPatrolRunning ? "is-patrolling" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      aria-label="大互动角色舞台"
      data-companion-stage="true"
      data-interactive-stage="true"
      data-persona-stage={stagePersona}
      data-lifecycle-phase={lifecycle.phase}
      data-idle-action={idleState.action}
      data-patrol-active={isPatrolRunning ? "true" : "false"}
      data-patrol-x={restingX.toFixed(3)}
      data-patrol-facing={patrolFacing}
    >
      <div className="arona-interactive-stage__runway">
        <div className="arona-interactive-stage__floor" aria-hidden="true" />
        <TeleportParticleCanvas burst={teleportBurst} reducedMotion={reducedMotion} />

        {/* Active enlarged character (left speaking station / full-width safe patrol runner) */}
        <div
          ref={primaryActorRef}
          style={primaryStyle}
          className={[
            "arona-interactive-actor",
            "is-primary",
            `is-tp-${teleportPhase}`,
            isPatrolRunning ? "is-patrolling" : "",
            isNappingArona ? "is-clickable-nap" : "",
            isInteractive ? "is-interactive" : "",
          ]
            .filter(Boolean)
            .join(" ")}
          data-stage-actor="primary"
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
          <span className="arona-interactive-actor__shadow" aria-hidden="true" />
          <PersonaSpritePlayer
            persona={stagePersona}
            mode={effectiveVisualMode}
            size="interactive"
            playKey={isLifecycleActive ? lifecycle.seq : idleState.playSeq}
            label={idleCopy ? idleCopy.caption : phaseCopy.ariaLabel}
          />
        </div>

        {/* Enlarged companion character on the right side (click to switch persona smoothly) */}
        {showCompanion ? (
          <div
            style={companionStyle}
            className={`arona-interactive-actor is-companion${canSwitchCompanion ? " is-interactive" : ""}`}
            data-stage-actor="companion"
            data-companion-persona={companionPersona}
            role={canSwitchCompanion ? "button" : undefined}
            tabIndex={canSwitchCompanion ? 0 : undefined}
            aria-label={canSwitchCompanion ? `点击切换为${companionLabel}对话` : `${companionLabel}待机陪伴中`}
            title={canSwitchCompanion ? `点一下切换为${companionLabel}` : `${companionLabel}陪伴待机`}
            onClick={canSwitchCompanion ? () => setSelectedPersona(companionPersona) : undefined}
            onKeyDown={
              canSwitchCompanion
                ? (event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      setSelectedPersona(companionPersona);
                    }
                  }
                : undefined
            }
          >
            <span className="arona-interactive-actor__shadow" aria-hidden="true" />
            <PersonaSpritePlayer
              persona={companionPersona}
              mode="idle"
              size="interactive-companion"
              label={`${companionLabel}待机中`}
            />
          </div>
        ) : null}
      </div>

      <div className="arona-interactive-stage__bar">
        <div className="arona-interactive-stage__status" role="status" aria-live="polite">
          <span className={`arona-stage-pill is-persona-${stagePersona}`}>
            {stagePersona === "plana" ? "PLANA" : "ARONA"}
          </span>
          <strong className="arona-interactive-stage__title">{stageTitle}</strong>
          {lifecycle.phase === "submitting" || lifecycle.phase === "thinking" ? (
            <span className="arona-calm-dots" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
          ) : null}
          <span className="arona-interactive-stage__sub">{stageSubtitle}</span>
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
      </div>
    </section>
  );
}
