import type { ChatPersona } from "@arona-chat/shared";

const KEY = "arona-chat.persona.v1";

/**
 * Top-bar persona selector options (strictly Arona & Plana; "default" removed from top bar).
 * Historical messages with persona === "default" | null still preserve neutral attribution.
 */
export const PERSONA_CHOICES = [
  { value: "arona", label: "阿罗娜", title: "阿罗娜 · 什亭之匣主系统（元气亲切）" },
  { value: "plana", label: "普拉娜", title: "普拉娜 · 什亭之匣同伴（沉稳精确）" },
] as const;

export function readPersona(): "arona" | "plana" {
  try {
    const value = localStorage.getItem(KEY);
    return value === "plana" ? "plana" : "arona";
  } catch {
    return "arona";
  }
}

export function savePersona(value: ChatPersona) {
  try {
    localStorage.setItem(KEY, value === "plana" ? "plana" : "arona");
  } catch {
    /* session-only fallback */
  }
}

export const personaName = (value?: ChatPersona | null) =>
  value === "plana" ? "普拉娜" : value === "arona" ? "阿罗娜" : "助手";

export const personaEnglishName = (value?: ChatPersona | null) =>
  value === "plana" ? "Plana" : value === "arona" ? "Arona" : "Assistant";

export function previewPersonaReply(value: ChatPersona, fallback: string) {
  if (value === "plana") {
    return "老师，普拉娜已接入。请把今天的安排交给我，我们先确认最紧急的那一项。";
  }
  if (value === "arona") {
    return "老师，阿罗娜来啦！今天想先做什么呢？我把笔记本都准备好啦！";
  }
  return fallback;
}
