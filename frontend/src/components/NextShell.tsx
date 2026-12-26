import { useEffect, useId, useRef, useState } from "react";
import { Bot, Menu, Sparkles } from "lucide-react";
import type { ChatPersona, ModelOption } from "@arona-chat/shared";
import { PERSONA_CHOICES } from "../utils/persona";
import { BaDialog } from "./BaDialog";

declare global {
  interface Window {
    BAMotion?: {
      play: (
        ctx: CanvasRenderingContext2D,
        id: "arona" | "plana" | "sweep",
        opts?: {
          speed?: number;
          fit?: "contain" | "cover";
          reducedMotion?: boolean;
          onCovered?: () => void | Promise<void>;
        },
      ) => { cancel: () => void; finished: Promise<void> };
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
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  models: ModelOption[];
  selectedModel: string;
  modelBusy: boolean;
  onSelectModel: (id: string) => Promise<void>;
  onSettings: () => void;
  onHelp: () => void;
  sending: boolean;
  persona: ChatPersona;
  onPersonaChange: (persona: ChatPersona) => void;
};

export function BaHeader({
  title,
  workspace,
  sidebarOpen,
  onToggleSidebar,
  models,
  selectedModel,
  modelBusy,
  onSelectModel,
  onSettings,
  onHelp,
  sending,
  persona,
  onPersonaChange,
}: HeaderProps) {
  const [updating, setUpdating] = useState(false);
  const [fullscreenSupported] = useState(() => typeof document !== "undefined" && Boolean(document.fullscreenEnabled));
  const [isFullscreen, setIsFullscreen] = useState(() => typeof document !== "undefined" && Boolean(document.fullscreenElement));
  const personaGroupName = useId();
  const current = models.find((m) => m.id === selectedModel);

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
        <button
          type="button"
          className="ba-button ba-button--flat ba-button--secondary ba-button--icon arona-sidebar-toggle"
          onClick={onToggleSidebar}
          aria-label={sidebarOpen ? "收起会话侧栏" : "展开会话侧栏"}
          aria-controls="chat-history"
          aria-expanded={sidebarOpen}
          title={sidebarOpen ? "收起会话侧栏" : "展开会话侧栏"}
        >
          <Menu size={20} aria-hidden="true" />
        </button>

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
            title="切换下一次回复的人设（不会修改服务器默认配置）"
          >
            {PERSONA_CHOICES.map((choice) => (
              <label key={choice.value} className="ba-radio ba-radio--segment" title={choice.title}>
                <input
                  type="radio"
                  name={personaGroupName}
                  value={choice.value}
                  checked={persona === choice.value}
                  disabled={sending}
                  onChange={() => onPersonaChange(choice.value)}
                />
                <span>{choice.label}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <label className="arona-model-picker" title={current?.name || selectedModel}>
          <Bot size={16} aria-hidden="true" className="arona-model-picker__icon" />
          <select
            aria-label="当前模型"
            value={selectedModel}
            disabled={modelBusy || updating || models.length === 0}
            onChange={async (event) => {
              const id = event.target.value;
              setUpdating(true);
              try {
                await onSelectModel(id);
              } finally {
                setUpdating(false);
              }
            }}
          >
            {!current && <option value={selectedModel}>{selectedModel || "未配置模型"}</option>}
            {models.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>

        <span className={`arona-status-pill${sending ? " is-busy" : ""}`} role="status" aria-live="polite">
          <i aria-hidden="true" />
          <span>{sending ? "回复中" : "就绪"}</span>
        </span>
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
 * Official BA-Motion v0.8.0 startup / persona transition canvas (transitions.md).
 * Plana purple is strictly confined to this transition curtain.
 */
export function BaTransitionCurtain({
  variant,
  speed = 1.15,
  onDone,
}: {
  variant: "arona" | "plana";
  speed?: number;
  onDone: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced || !window.BAMotion) {
      onDoneRef.current();
      return;
    }
    const canvas = canvasRef.current;
    if (!canvas) {
      onDoneRef.current();
      return;
    }
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const resize = () => {
      canvas.width = Math.max(1, Math.floor(window.innerWidth * dpr));
      canvas.height = Math.max(1, Math.floor(window.innerHeight * dpr));
    };
    resize();
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      onDoneRef.current();
      return;
    }
    let cancelled = false;
    const anim = window.BAMotion.play(ctx, variant, { speed, fit: "cover" });
    void anim.finished
      .catch(() => {})
      .finally(() => {
        if (!cancelled) onDoneRef.current();
      });
    return () => {
      cancelled = true;
      anim.cancel();
    };
  }, [variant, speed]);

  return <canvas ref={canvasRef} className="arona-motion-curtain" aria-hidden="true" />;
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
        <h3 className="ba-option-title">阿罗娜与普拉娜人设切换</h3>
        <p className="ba-help">
          顶栏可随时切换「默认 / 阿罗娜 / 普拉娜」，切换仅作用于后续新回复与重新生成，不会改写历史回复的人设标签，也不会修改服务器默认配置。
        </p>
      </div>

      <div className="ba-option-group">
        <h3 className="ba-option-title">接入自有大模型 API 密钥</h3>
        <p className="ba-help">
          打开右上角「设置 → API 密钥与厂商」，点击任意主流厂商预设即可自动填好端点与协议（支持直接填写 <code>/v1</code> 基础地址），可一键「测试连接」并直接「拉取模型列表」加入对话。
        </p>
      </div>
    </BaDialog>
  );
}
