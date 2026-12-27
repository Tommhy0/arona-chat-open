import { useEffect, useId, useRef, useState } from "react";
import { Sparkles } from "lucide-react";
import type { ChatPersona } from "@arona-chat/shared";
import { PERSONA_CHOICES } from "../utils/persona";
import { BaDialog } from "./BaDialog";

declare global {
  interface Window {
    BAMotion?: {
      VERSION?: string;
      STAGE?: { width: number; height: number };
      timelines?: Record<
        "arona" | "plana" | "sweep",
        { duration: number; covered?: number; keysEnd?: number; clear: number }
      >;
      load?: () => Promise<unknown>;
      isReady?: () => boolean;
      draw?: (
        target: HTMLCanvasElement | CanvasRenderingContext2D,
        id: "arona" | "plana" | "sweep",
        t: number,
        opts?: {
          width?: number;
          height?: number;
          fit?: "contain" | "cover";
          renderer?: "webgl2" | "2d";
          clear?: boolean;
          trace?: boolean;
        },
      ) => "webgl2" | "2d" | undefined;
      play: (
        target: HTMLCanvasElement | CanvasRenderingContext2D,
        id: "arona" | "plana" | "sweep",
        opts?: {
          speed?: number;
          fit?: "contain" | "cover";
          renderer?: "webgl2" | "2d";
          reducedMotion?: boolean;
          onCovered?: () => void | Promise<void>;
          onCurtain?: () => void | Promise<void>;
        },
      ) => { cancel: () => void; finished: Promise<"complete" | "cancelled" | "reduced"> };
      prefersReducedMotion?: () => boolean;
    };
    BAUpstreamEffects?: {
      install: (options?: { root?: Document | Element; enabled?: boolean }) => {
        ready: () => Promise<unknown>;
        clear: () => void;
        emit: (x: number, y: number) => Promise<void>;
        setEnabled: (value: boolean) => void;
        destroy: () => void;
      };
    };
    baEffects?: ReturnType<NonNullable<Window["BAUpstreamEffects"]>["install"]>;
  }
}

type HeaderProps = {
  title: string;
  workspace: string;
  onSettings: () => void;
  onHelp: () => void;
  sending: boolean;
  persona: ChatPersona;
  onPersonaChange: (persona: ChatPersona) => void;
};

export function BaHeader({
  title,
  workspace,
  onSettings,
  onHelp,
  sending,
  persona,
  onPersonaChange,
}: HeaderProps) {
  const [fullscreenSupported] = useState(() => typeof document !== "undefined" && Boolean(document.fullscreenEnabled));
  const [isFullscreen, setIsFullscreen] = useState(() => typeof document !== "undefined" && Boolean(document.fullscreenElement));
  const personaGroupName = useId();
  const activeTopPersona: "arona" | "plana" = persona === "plana" ? "plana" : "arona";

  useEffect(() => {
    const syncFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", syncFs);
    return () => document.removeEventListener("fullscreenchange", syncFs);
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await document.documentElement.requestFullscreen();
      }
    } catch {
      /* browser declined fullscreen */
    }
  };

  return (
    <header className="arona-header">
      <div className="arona-brand-plate">
        <div className="arona-brand-logo-wrap">
          <img
            data-ba-brand-logo="true"
            src="/ba-next/brand-logo/arona-chat-logo.png"
            alt="Arona Chat"
            className="arona-brand-logo"
          />
          <span className="arona-brand-fallback">Arona Chat</span>
        </div>

        <span className="arona-plate-sep" aria-hidden="true" />

        <div className="arona-location">
          <span className="arona-location__ws">{workspace}</span>
          <strong className="arona-location__title" title={title}>
            {title}
          </strong>
        </div>
      </div>

      <div className="arona-header-controls">
        <fieldset className="arona-persona-fieldset" disabled={sending}>
          <legend className="arona-sr-only">选择对话人设</legend>
          <div
            className="ba-radio-group--segment arona-persona-segment"
            role="radiogroup"
            aria-label="对话人设"
            title="切换阿罗娜或普拉娜（不会修改历史消息归属）"
          >
            {PERSONA_CHOICES.map((choice) => (
              <label key={choice.value} className="ba-radio ba-radio--segment" title={choice.title}>
                <input
                  type="radio"
                  name={personaGroupName}
                  value={choice.value}
                  checked={activeTopPersona === choice.value}
                  disabled={sending}
                  onChange={() => onPersonaChange(choice.value)}
                />
                <span>{choice.label}</span>
              </label>
            ))}
          </div>
        </fieldset>
      </div>

      {/* Strict AA standalone quick-tools slanted plate (quick-tools.md) */}
      <nav className="ba-quick arona-quick-tools" aria-label="辅助工具">
        <button type="button" onClick={onHelp} aria-label="帮助与快捷键" title="帮助与快捷键" aria-haspopup="dialog">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
            <circle cx="12" cy="12" r="9.5" />
            <path d="M9.3 9.2a2.8 2.8 0 0 1 5.3 1c0 1.8-2.6 2.3-2.6 4" />
            <circle cx="12" cy="17.2" r=".8" fill="currentColor" stroke="none" />
          </svg>
        </button>
        {fullscreenSupported && (
          <button
            type="button"
            onClick={() => void toggleFullscreen()}
            aria-label={isFullscreen ? "退出全屏" : "进入全屏"}
            title={isFullscreen ? "退出全屏" : "进入全屏"}
            aria-pressed={isFullscreen}
          >
            {isFullscreen ? (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
                <path d="M8 3v5H3M21 8h-5V3M3 16h5v5M16 21v-5h5" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
                <path d="M3 9V3h6M15 3h6v6M21 15v6h-6M9 21H3v-6" />
              </svg>
            )}
          </button>
        )}
        <button type="button" onClick={onSettings} aria-label="打开设置" title="打开设置" aria-haspopup="dialog">
          <span className="ba-quick__option" aria-hidden="true" />
        </button>
      </nav>
    </header>
  );
}

/**
 * Official BA-Motion 1.0.0 (ba-frontend-style-next 4.8.0) Shittim Chest transition canvas.
 * Uses independent arona (8 triangles, covered frame 34) and plana (11 triangles, covered frame 35)
 * timelines, native 1.0s duration, WebGL2 linear blending with 2D fallback, and onCovered page swap.
 * Plana purple is strictly confined to this transition curtain.
 */
export function BaTransitionCurtain({
  variant,
  speed = 1,
  onCovered,
  onDone,
}: {
  variant: "arona" | "plana";
  speed?: number;
  onCovered?: () => void | Promise<void>;
  onDone: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const onCoveredRef = useRef(onCovered);
  const onDoneRef = useRef(onDone);
  onCoveredRef.current = onCovered;
  onDoneRef.current = onDone;

  useEffect(() => {
    let cancelled = false;
    let coveredInvoked = false;

    const invokeCoveredOnce = () => {
      if (coveredInvoked) return;
      coveredInvoked = true;
      return onCoveredRef.current?.();
    };

    const canvas = canvasRef.current;
    const motion = window.BAMotion;
    if (!canvas || !motion) {
      Promise.resolve()
        .then(() => invokeCoveredOnce())
        .catch(() => {})
        .finally(() => {
          if (!cancelled) onDoneRef.current();
        });
      return () => {
        cancelled = true;
      };
    }

    const resize = () => {
      const scale = Math.min(window.devicePixelRatio || 1, 2);
      const cw = canvas.clientWidth || window.innerWidth;
      const ch = canvas.clientHeight || window.innerHeight;
      canvas.width = Math.max(1, Math.round(cw * scale));
      canvas.height = Math.max(1, Math.round(ch * scale));
    };
    resize();
    window.addEventListener("resize", resize);

    const anim = motion.play(canvas, variant, {
      speed,
      fit: "cover",
      onCovered: () => invokeCoveredOnce(),
    });

    void anim.finished
      .catch(() => {
        // Never lose the underlying screen/persona switch if texture decode or GL fails.
        if (!cancelled) return Promise.resolve(invokeCoveredOnce()).catch(() => {});
      })
      .finally(() => {
        if (!cancelled) onDoneRef.current();
      });

    return () => {
      cancelled = true;
      window.removeEventListener("resize", resize);
      anim.cancel();
    };
  }, [variant, speed]);

  return (
    <canvas
      ref={canvasRef}
      className="arona-motion-curtain"
      data-transition-variant={variant}
      data-transition-version={typeof window !== "undefined" ? window.BAMotion?.VERSION ?? "1.0.0" : "1.0.0"}
      aria-hidden="true"
    />
  );
}

/**
 * Mounts unmodified upstream ba-click-fx 1.3.9 once on document root (homepage-study.md).
 */
export function BaUpstreamClickBridge({ enabled = true }: { enabled?: boolean }) {
  useEffect(() => {
    let active = true;
    let pollId: number | null = null;
    const attach = () => {
      if (!active) return false;
      if (window.BAUpstreamEffects) {
        const fx = window.baEffects || window.BAUpstreamEffects.install({ enabled });
        window.baEffects = fx;
        fx.setEnabled(enabled);
        return true;
      }
      return false;
    };

    if (!attach()) {
      pollId = window.setInterval(() => {
        if (attach() && pollId !== null) {
          window.clearInterval(pollId);
          pollId = null;
        }
      }, 60);
    }

    return () => {
      active = false;
      if (pollId !== null) window.clearInterval(pollId);
    };
  }, [enabled]);

  return null;
}

export function BaHelpDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <BaDialog
      open={open}
      title="使用说明与快捷键"
      subtitle="什亭之匣终端 · Arona Chat"
      closeLabel="关闭帮助"
      onClose={onClose}
      footer={
        <>
          <span className="ba-help" style={{ margin: 0 }}>
            <Sparkles size={14} style={{ display: "inline", verticalAlign: "-2px", marginRight: 4 }} />
            支持 OpenRouter / OpenAI / Claude / Gemini / DeepSeek / 通义千问 / 智谱 / Kimi 等主流 API
          </span>
          <button type="button" className="ba-button ba-button--accent" onClick={onClose}>
            知道了
          </button>
        </>
      }
    >
      <div className="ba-option-group">
        <h3 className="ba-option-title">常用快捷键</h3>
        <div className="ba-setting-row">
          <div className="ba-setting-row__label">
            <strong>发送消息</strong>
            <small>可在「设置 → 资料与空间」中切换 Enter 或 Ctrl/⌘ + Enter 发送；中文输入法候选期间不会误发送。</small>
          </div>
          <span className="ba-tag">Ctrl / ⌘ + Enter</span>
        </div>
        <div className="ba-setting-row">
          <div className="ba-setting-row__label">
            <strong>新建对话</strong>
            <small>随时开启一段全新会话。</small>
          </div>
          <span className="ba-tag">Ctrl / ⌘ + K</span>
        </div>
        <div className="ba-setting-row">
          <div className="ba-setting-row__label">
            <strong>关闭当前弹窗</strong>
            <small>关闭后自动将焦点恢复到原触发按钮。</small>
          </div>
          <span className="ba-tag">Esc</span>
        </div>
      </div>

      <div className="ba-option-group">
        <h3 className="ba-option-title">阿罗娜与普拉娜大互动模式与日常任务</h3>
        <p className="ba-help">
          顶栏可随时切换「阿罗娜 / 普拉娜」，切换仅作用于后续新回复与重新生成，历史旧消息保持原始人设标识。在「大互动版」中两位角色会放大常驻在聊天主体区，回复气泡自然从当前角色引出，空闲时支持安全区跑动、打盹惊醒、喝草莓牛奶、静坐发呆与双人互动；也可在「设置 → 界面外观」随时切回「原版」，快捷开场任务统一收纳在底栏「日常」页。
        </p>
      </div>

      <div className="ba-option-group">
        <h3 className="ba-option-title">模型设置、分支对话（Fork）与侧边聊（BTW）</h3>
        <p className="ba-help">
          当前对话模型切换与第三方 API 密钥配置统一收纳在右上角「设置 → 模型与生成 / API 与厂商」中；在任意消息下方可一键「分支 (Fork)」开启不改原记录的独立会话，或点「侧聊 (BTW)」在不污染主线的前提下展开临时讨论。
        </p>
      </div>
    </BaDialog>
  );
}
