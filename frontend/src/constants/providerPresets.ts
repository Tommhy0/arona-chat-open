import type { AiProviderProtocol } from "@arona-chat/shared";

export interface ProviderPreset {
  id: string;
  label: string;
  name: string;
  endpoint: string;
  protocol: AiProviderProtocol;
  keyPlaceholder: string;
  hint: string;
  sampleModels: Array<{ id: string; name: string; input: number; output: number }>;
}

export const PROVIDER_PROTOCOL_OPTIONS: Array<{ value: AiProviderProtocol; label: string; desc: string }> = [
  { value: "auto", label: "自动识别 (推荐)", desc: "按接口地址与密钥前缀自动匹配 OpenAI / Anthropic / Gemini / Azure" },
  { value: "openai-chat", label: "OpenAI 兼容 (Chat Completions)", desc: "OpenRouter / OpenAI / DeepSeek / 通义千问 / 智谱 / Kimi / 硅基流动等" },
  { value: "openai-responses", label: "OpenAI Responses API", desc: "使用 /v1/responses 流式协议" },
  { value: "anthropic", label: "Anthropic 原生 (Messages)", desc: "使用 x-api-key 与 anthropic-version 请求头" },
  { value: "gemini", label: "Google Gemini 原生", desc: "使用 x-goog-api-key 与 streamGenerateContent" },
  { value: "azure-openai", label: "Azure OpenAI", desc: "使用 api-key 请求头与部署 URL" },
];

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: "openrouter",
    label: "OpenRouter",
    name: "OpenRouter",
    endpoint: "https://openrouter.ai/api/v1/chat/completions",
    protocol: "openai-chat",
    keyPlaceholder: "sk-or-v1-...",
    hint: "支持多厂商聚合模型、PDF 插件与推理强度参数。",
    sampleModels: [
      { id: "anthropic/claude-sonnet-4.5", name: "Claude Sonnet 4.5", input: 3, output: 15 },
      { id: "openai/gpt-5-mini", name: "GPT-5 Mini", input: 0.25, output: 2 },
      { id: "google/gemini-2.5-flash", name: "Gemini 2.5 Flash", input: 0.3, output: 2.5 },
      { id: "deepseek/deepseek-chat", name: "DeepSeek Chat", input: 0.28, output: 0.42 },
    ],
  },
  {
    id: "openai",
    label: "OpenAI",
    name: "OpenAI",
    endpoint: "https://api.openai.com/v1",
    protocol: "openai-chat",
    keyPlaceholder: "sk-proj-...",
    hint: "填 /v1 或 /v1/chat/completions 或 /v1/responses 均可；自动适配 o 系列 / GPT-5 参数。",
    sampleModels: [
      { id: "gpt-4.1", name: "GPT-4.1", input: 2, output: 8 },
      { id: "gpt-4o", name: "GPT-4o", input: 2.5, output: 10 },
      { id: "gpt-5-mini", name: "GPT-5 Mini", input: 0.25, output: 2 },
      { id: "o4-mini", name: "o4-mini", input: 1.1, output: 4.4 },
    ],
  },
  {
    id: "anthropic",
    label: "Anthropic (Claude)",
    name: "Anthropic",
    endpoint: "https://api.anthropic.com/v1/messages",
    protocol: "anthropic",
    keyPlaceholder: "sk-ant-api03-...",
    hint: "原生 Messages 协议，自动附带 x-api-key 与 anthropic-version 请求头（自动隐藏内部思考过程）。",
    sampleModels: [
      { id: "claude-sonnet-4-5", name: "Claude Sonnet 4.5", input: 3, output: 15 },
      { id: "claude-opus-4-1", name: "Claude Opus 4.1", input: 15, output: 75 },
      { id: "claude-3-5-haiku-latest", name: "Claude 3.5 Haiku", input: 0.8, output: 4 },
    ],
  },
  {
    id: "gemini-native",
    label: "Google Gemini (原生)",
    name: "Google Gemini",
    endpoint: "https://generativelanguage.googleapis.com/v1beta",
    protocol: "gemini",
    keyPlaceholder: "AIzaSy...",
    hint: "原生 AI Studio 协议，自动使用 x-goog-api-key，并隐藏内部思考内容仅输出最终答复。",
    sampleModels: [
      { id: "gemini-2.5-pro", name: "Gemini 2.5 Pro", input: 1.25, output: 10 },
      { id: "gemini-2.5-flash", name: "Gemini 2.5 Flash", input: 0.3, output: 2.5 },
      { id: "gemini-2.0-flash", name: "Gemini 2.0 Flash", input: 0.1, output: 0.4 },
    ],
  },
  {
    id: "deepseek",
    label: "DeepSeek",
    name: "DeepSeek",
    endpoint: "https://api.deepseek.com/v1",
    protocol: "openai-chat",
    keyPlaceholder: "sk-...",
    hint: "完整兼容 deepseek-chat / deepseek-reasoner，自动过滤不兼容字段并隐藏思考过程。",
    sampleModels: [
      { id: "deepseek-chat", name: "DeepSeek V3 (Chat)", input: 0.27, output: 1.1 },
      { id: "deepseek-reasoner", name: "DeepSeek R1 (Reasoner)", input: 0.55, output: 2.19 },
    ],
  },
  {
    id: "dashscope",
    label: "通义千问 (DashScope)",
    name: "Alibaba DashScope",
    endpoint: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    protocol: "openai-chat",
    keyPlaceholder: "sk-...",
    hint: "阿里云百炼 OpenAI 兼容端点，国际版可改 dashscope-intl.aliyuncs.com。",
    sampleModels: [
      { id: "qwen-max", name: "Qwen Max", input: 0.35, output: 1.4 },
      { id: "qwen-plus", name: "Qwen Plus", input: 0.12, output: 0.36 },
      { id: "qwq-plus", name: "QwQ Plus (思考)", input: 0.25, output: 0.7 },
    ],
  },
  {
    id: "zhipu",
    label: "智谱 GLM",
    name: "Zhipu GLM",
    endpoint: "https://open.bigmodel.cn/api/paas/v4",
    protocol: "openai-chat",
    keyPlaceholder: "id.secret",
    hint: "智谱开放平台 v4 端点，自动补全 /chat/completions。",
    sampleModels: [
      { id: "glm-4.5", name: "GLM-4.5", input: 0.4, output: 1.6 },
      { id: "glm-4-plus", name: "GLM-4 Plus", input: 0.7, output: 0.7 },
      { id: "glm-4-flash", name: "GLM-4 Flash", input: 0, output: 0 },
    ],
  },
  {
    id: "moonshot",
    label: "Moonshot (Kimi)",
    name: "Moonshot Kimi",
    endpoint: "https://api.moonshot.cn/v1",
    protocol: "openai-chat",
    keyPlaceholder: "sk-...",
    hint: "月之暗面开放平台（海外密钥请用 api.moonshot.ai/v1）。",
    sampleModels: [
      { id: "kimi-k2-0905-preview", name: "Kimi K2", input: 0.6, output: 2.5 },
      { id: "moonshot-v1-auto", name: "Moonshot v1 Auto", input: 1.5, output: 1.5 },
    ],
  },
  {
    id: "ark",
    label: "火山方舟 (豆包)",
    name: "Volcengine Ark",
    endpoint: "https://ark.cn-beijing.volces.com/api/v3",
    protocol: "openai-chat",
    keyPlaceholder: "xxxxxxxx-xxxx-...",
    hint: "模型 ID 填写方舟接入点 ID (ep-...) 或支持直连的模型名。",
    sampleModels: [
      { id: "doubao-1-5-pro-32k-250115", name: "Doubao 1.5 Pro", input: 0.11, output: 0.28 },
    ],
  },
  {
    id: "siliconflow",
    label: "硅基流动 (SiliconFlow)",
    name: "SiliconFlow",
    endpoint: "https://api.siliconflow.cn/v1",
    protocol: "openai-chat",
    keyPlaceholder: "sk-...",
    hint: "支持直接拉取模型列表，自动屏蔽 DeepSeek / Qwen 等开源模型的思考过程标签。",
    sampleModels: [
      { id: "deepseek-ai/DeepSeek-V3", name: "DeepSeek-V3", input: 0.28, output: 1.1 },
      { id: "deepseek-ai/DeepSeek-R1", name: "DeepSeek-R1", input: 0.55, output: 2.2 },
    ],
  },
  {
    id: "xai",
    label: "xAI (Grok)",
    name: "xAI",
    endpoint: "https://api.x.ai/v1",
    protocol: "openai-chat",
    keyPlaceholder: "xai-...",
    hint: "xAI 官方 OpenAI 兼容接口。",
    sampleModels: [
      { id: "grok-3", name: "Grok 3", input: 3, output: 15 },
      { id: "grok-3-mini", name: "Grok 3 Mini", input: 0.3, output: 0.5 },
    ],
  },
  {
    id: "groq",
    label: "Groq",
    name: "Groq",
    endpoint: "https://api.groq.com/openai/v1",
    protocol: "openai-chat",
    keyPlaceholder: "gsk_...",
    hint: "高速推理 API，自动补全 /chat/completions。",
    sampleModels: [
      { id: "llama-3.3-70b-versatile", name: "Llama 3.3 70B", input: 0.59, output: 0.79 },
    ],
  },
  {
    id: "azure",
    label: "Azure OpenAI",
    name: "Azure OpenAI",
    endpoint: "https://YOUR_RESOURCE.openai.azure.com/openai/deployments/YOUR_DEPLOYMENT/chat/completions?api-version=2024-10-21",
    protocol: "azure-openai",
    keyPlaceholder: "32位 Azure API Key",
    hint: "自动使用 api-key 请求头并保留 URL 中的 api-version。",
    sampleModels: [
      { id: "gpt-4o", name: "Azure GPT-4o", input: 2.5, output: 10 },
    ],
  },
  {
    id: "ollama",
    label: "Ollama (本地)",
    name: "Ollama Local",
    endpoint: "http://127.0.0.1:11434/v1",
    protocol: "openai-chat",
    keyPlaceholder: "本地模型可留空或填 ollama",
    hint: "Windows 桌面版支持直连本机 Ollama，自动拉取已下载模型，零 API 费用。",
    sampleModels: [
      { id: "qwen2.5:14b", name: "Qwen 2.5 14B", input: 0, output: 0 },
      { id: "deepseek-r1:14b", name: "DeepSeek R1 14B", input: 0, output: 0 },
    ],
  },
  {
    id: "lmstudio",
    label: "LM Studio (本地)",
    name: "LM Studio",
    endpoint: "http://127.0.0.1:1234/v1",
    protocol: "openai-chat",
    keyPlaceholder: "本地模型可留空或填 lm-studio",
    hint: "Windows 桌面版直连 LM Studio 本地 OpenAI 兼容服务。",
    sampleModels: [
      { id: "local-model", name: "LM Studio Local Model", input: 0, output: 0 },
    ],
  },
];
