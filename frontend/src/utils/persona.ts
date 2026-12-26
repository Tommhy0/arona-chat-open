import type { ChatPersona } from "@arona-chat/shared";
const KEY = "arona-chat.persona.v1";
export const PERSONA_CHOICES = [
  { value: "default", label: "默认", title: "Follow server default / 使用服务器默认人设" },
  { value: "arona", label: "阿罗娜", title: "Arona / 阿罗娜" },
  { value: "plana", label: "普拉娜", title: "Plana / 普拉娜" },
] as const;
export function readPersona(): ChatPersona {
  try {
    const value = localStorage.getItem(KEY);
    return value === "arona" || value === "plana" ? value : "default";
  } catch { return "default"; }
}
export function savePersona(value: ChatPersona) {
  try { localStorage.setItem(KEY, value); } catch { /* session-only fallback */ }
}
export const personaName = (value?: ChatPersona | null) =>
  value === "plana" ? "Plana" : value === "arona" ? "Arona" : "Assistant";
export function previewPersonaReply(value: ChatPersona, fallback: string) {
  if (value === "plana") return "老师，普拉娜已接入。\n\n**界面试玩：这是预设示例，并非模型生成。** 目前可以切换人设、模型、对话和设置；接入真实后端后，我会按照所选人设回答。";
  if (value === "arona") return "老师，阿罗娜来啦！\n\n**界面试玩：这是预设示例，并非模型生成。** 现在可以体验人设切换、聊天界面与设置啦。";
  return fallback;
}
