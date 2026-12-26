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
    return "老师，普拉娜已接入。\n\n**本地预览模式（Preview Mode）：这是预设示例回复，并非模型生成。** 当前可以切换人设、模型、会话以及配置第三方 API 提供商；连接后端与真实密钥后，我会按所选人设为您协助。";
  }
  if (value === "arona") {
    return "老师，阿罗娜来啦！\n\n**本地预览模式（Preview Mode）：这是预设示例回复，并非模型生成。** 现在可以畅快体验人设切换、对话界面、资料库与 API 厂商设置啦！";
  }
  return fallback;
}
