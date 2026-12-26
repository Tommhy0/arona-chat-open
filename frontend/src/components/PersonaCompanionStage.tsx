import { useRef, useState } from "react";
import { Search, Sparkles, X } from "lucide-react";
import { usePersonaStageController } from "../hooks/usePersonaStageController";
import { PersonaSpritePlayer } from "./PersonaSpritePlayer";
import { TeleportParticleCanvas } from "./TeleportParticles";

export interface PersonaCompanionStageProps {
  messageSearch: string;
  onMessageSearchChange: (q: string) => void;
  hasMessages: boolean;
  matchCount: number;
}

/**
 * Classic ("原版") persistent lightweight Arona / Plana character stage pinned at the top of the chat pane.
 * Uses the shared `usePersonaStageController` so lifecycle preemption, idle scheduler, particle teleport,
 * reduced-motion compliance, and click-to-wake nap work identically across Classic and Interactive modes.
 */
export function PersonaCompanionStage({
  messageSearch,
  onMessageSearchChange,
  hasMessages,
  matchCount,
}: PersonaCompanionStageProps) {
  const [searchOpen, setSearchOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const {
    lifecycle,
    stagePersona,
    idleState,
    teleportBurst,
    teleportPhase,
    reducedMotion,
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
    handleStageCharacterActivate,
  } = usePersonaStageController();

  return (
    <section
      className={`arona-companion-stage is-persona-${stagePersona} is-phase-${lifecycle.phase} is-idle-${idleState.action}`}
      aria-label="常驻角色动态舞台"
      data-companion-stage="true"
      data-classic-stage="true"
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
          {lifecycle.phase === "submitting" || lifecycle.phase === "thinking" ? (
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
