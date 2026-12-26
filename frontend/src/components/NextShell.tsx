import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Bot, Menu, Settings2 } from "lucide-react";
import type { ModelOption, ChatPersona } from "@arona-chat/shared";
import { PERSONA_CHOICES } from "../utils/persona";

/** Original geometric frame: no extracted game texture or font files. */
export function NextStage() {
  return <div className="next-stage" aria-hidden="true"><div className="next-grid"/><div className="next-light next-light-a"/><div className="next-light next-light-b"/><div className="next-floor"/></div>;
}

type HeaderProps = {
  title: string; workspace: string; sidebarOpen: boolean; onToggleSidebar: () => void;
  models: ModelOption[]; selectedModel: string; modelBusy: boolean; onSelectModel: (id: string) => Promise<void>;
  onSettings: () => void; sending: boolean;
  persona: ChatPersona; onPersonaChange: (persona: ChatPersona) => void;
};
export function NextHeader({ title, workspace, sidebarOpen, onToggleSidebar, models, selectedModel, modelBusy, onSelectModel, onSettings, sending, persona, onPersonaChange }: HeaderProps) {
  const [updating, setUpdating] = useState(false);
  const current = models.find(m => m.id === selectedModel);
  return (
    <header className="next-topbar">
      <button type="button" className="next-menu" onClick={onToggleSidebar} aria-label={sidebarOpen ? "Close conversation history" : "Open sidebar"} aria-controls="chat-history" aria-expanded={sidebarOpen}><Menu size={20}/></button>
      <div className="next-brand" aria-label="Arona Chat"><svg width="36" height="36" viewBox="0 0 40 40" aria-hidden="true"><path d="M20 4 36 31H4Z" fill="#EAF4FF" stroke="#466399" strokeWidth="1.7"/><path d="M20 11 30 28H10Z" fill="#72DAFF"/><ellipse cx="20" cy="9" rx="15" ry="5" fill="none" stroke="#466399" strokeWidth="1.6"/><circle cx="20" cy="24" r="3" fill="white"/></svg><div><strong>ARONA<span>CHAT</span></strong><small>SCHALE TERMINAL</small></div></div>
      <div className="next-location"><span>{workspace} / conversation</span><strong title={title}>{title}</strong></div>
      <div className="next-header-tools">
        <div className="next-persona-switch" role="group" aria-label="Active persona" title="选择下一次回复的人设；不会修改服务器默认设置">
          {PERSONA_CHOICES.map(choice => (
            <button type="button" key={choice.value} className={`next-persona-option persona-${choice.value}`} aria-pressed={persona === choice.value} disabled={sending} title={choice.title} onClick={() => onPersonaChange(choice.value)}>
              <i aria-hidden="true" />{choice.label}
            </button>
          ))}
        </div>
        <label className="next-model-select" title={current?.name || selectedModel}>
          <Bot size={18} aria-hidden="true"/><span className="next-model-label">Model</span>
          <select aria-label="Active model" value={selectedModel} disabled={modelBusy || updating || models.length === 0} onChange={async (e) => {
            const id = e.target.value; setUpdating(true);
            try { await onSelectModel(id); } finally { setUpdating(false); }
          }}>
            {!current && <option value={selectedModel}>{selectedModel || "No models"}</option>}
            {models.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </label>
        <button type="button" className="next-tool-button" onClick={onSettings} aria-label="Open settings" aria-haspopup="dialog"><Settings2 size={20}/></button>
      </div>
      <span className="next-link-state" role="status"><i className={sending ? "is-busy" : ""}/>{sending ? "Responding" : "Ready"}</span>
    </header>
  );
}

const fragments = [
  [-20,-13,42,-26], [52,-16,39,159], [84,4,35,23], [-22,27,54,81],
  [58,38,25,183], [91,37,33,-121], [10,56,51,-7], [-12,84,37,48],
  [43,78,38,120], [79,77,41,205], [31,-4,28,15], [35,34,33,147]
];
export function NextEntryCurtain() {
  return <div className="next-entry-curtain" aria-hidden="true">
    {fragments.map(([x,y,w,r],i) => <i key={i} style={{left:x+"%",top:y+"%",width:w+"vw","--turn":r+"deg","--dx":((x-45)*1.4)+"vw","--dy":((y-45)*1.4)+"vh","--delay":(i%4)*13+"ms"} as React.CSSProperties}/>)}
    <span>△</span>
  </div>;
}

const focusable = 'button:not([disabled]), a[href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
function candidates(dialog: HTMLElement) {
  return Array.from(dialog.querySelectorAll<HTMLElement>(focusable)).filter(el => el.tabIndex >= 0 && !el.closest("[inert]") && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden");
}

/** Modal focus and click layer cover the root and portals, without consuming pointer input. */
export function NextInteractionLayer() {
  const fx = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const timers = new Set<number>();
    const handlePointer = (event: PointerEvent) => {
      if (event.button !== 0 || !event.isPrimary || reduced.matches || !fx.current || (event.target instanceof Element && event.target.closest('[data-ba-fx="off"]'))) return;
      const el = document.createElement("i");
      el.className = "next-click-burst";
      el.style.left = event.clientX + "px"; el.style.top = event.clientY + "px";
      const ring = document.createElement("b");
      const tip = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      tip.setAttribute("viewBox", "0 0 80 80");
      const pieces = [
        ["path", {d:"M40 5 48 19H32Z M69 53 77 67H61Z M6 50 14 64H-2Z", fill:"#72DAFF"}],
        ["path", {d:"M18 16v10m-5-5h10M62 11l7 7m0-7-7 7", stroke:"#72DAFF","stroke-width":"2","stroke-linecap":"round",fill:"none"}],
        ["circle",{cx:"64",cy:"39",r:"4",fill:"none",stroke:"#72DAFF","stroke-width":"2"}]
      ] as const;
      for(const [kind,attrs] of pieces) {
        const node = document.createElementNS("http://www.w3.org/2000/svg",kind);
        for(const [name,value] of Object.entries(attrs)) node.setAttribute(name,value);
        tip.append(node);
      }
      el.append(ring,tip);
      fx.current.append(el);
      const timer = window.setTimeout(() => { el.remove(); timers.delete(timer); }, 650);
      timers.add(timer);
    };
    const stack: { element: HTMLElement; opener: HTMLElement | null }[] = [];
    let lastFocus: HTMLElement | null = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const onFocus = (e: FocusEvent) => {
      if (e.target instanceof HTMLElement) lastFocus = e.target;
    };
    const update = () => {
      const dialogs = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]')).filter(el => el.getClientRects().length > 0);
      let closedOpener: HTMLElement | null = null;
      while (stack.length && !dialogs.includes(stack[stack.length - 1].element)) closedOpener = stack.pop()!.opener;
      for (const dialog of dialogs) {
        if (!stack.some(item => item.element === dialog)) {
          const opener = lastFocus?.isConnected && !dialog.contains(lastFocus) ? lastFocus : null;
          stack.push({element: dialog, opener});
          if (!dialog.contains(document.activeElement)) candidates(dialog)[0]?.focus({preventScroll: true});
        }
      }
      const top = stack.at(-1)?.element;
      if (closedOpener?.isConnected && (!top || top.contains(closedOpener))) closedOpener.focus({preventScroll: true});
    };
    const topDialog = () => stack.at(-1)?.element;
    const key = (event: KeyboardEvent) => {
      const top = topDialog();
      if (!top || event.isComposing) return;
      if (event.key === "Escape") {
        const close = top.querySelector<HTMLElement>('[data-next-close], button[aria-label^="Close"]');
        if (close) { event.preventDefault(); event.stopImmediatePropagation(); close.click(); }
      }
      if (event.key === "Tab") {
        const list = candidates(top), first = list[0], last = list.at(-1);
        if (!first || !last) return;
        if (!top.contains(document.activeElement) || (event.shiftKey && document.activeElement === first) || (!event.shiftKey && document.activeElement === last)) {
          event.preventDefault(); (event.shiftKey ? last : first).focus();
        }
      }
    };
    const observer = new MutationObserver(update);
    observer.observe(document.body, {childList: true, subtree: true});
    document.addEventListener("pointerdown", handlePointer, {passive:true});
    document.addEventListener("focusin", onFocus);
    document.addEventListener("keydown", key, true);
    const clear = () => { if (reduced.matches) fx.current?.replaceChildren(); };
    reduced.addEventListener("change", clear);
    update();
    return () => { observer.disconnect(); document.removeEventListener("pointerdown", handlePointer); document.removeEventListener("focusin", onFocus); document.removeEventListener("keydown", key, true); reduced.removeEventListener("change", clear); timers.forEach(clearTimeout); };
  }, []);
  return createPortal(<div ref={fx} className="next-click-layer" aria-hidden="true"/>, document.body);
}
