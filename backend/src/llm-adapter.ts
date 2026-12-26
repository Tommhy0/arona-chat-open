import type { AiProviderProtocol, ReasoningEffort, ServiceTier } from "@arona-chat/shared";

export type ResolvedLlmProtocol = Exclude<AiProviderProtocol, "auto">;

export type GenericMessageContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string } }
  | { type: "file"; file: { filename: string; file_data: string } }
  | { type: "input_audio"; input_audio: { data: string; format: string } };

export type GenericChatMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content: string | GenericMessageContentPart[];
  tool_calls?: Array<{
    id: string;
    type?: string;
    function: { name: string; arguments: string };
  }>;
  tool_call_id?: string;
};

export type GenericToolDefinition = {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
};

export type NormalizedUsage = {
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
  cost?: number;
};

export type ParsedStreamToolCall = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
};

export type ParsedStreamChunk = {
  contentDelta?: string;
  reasoningDelta?: string;
  model?: string;
  usage?: NormalizedUsage | null;
  error?: string;
};

const VALID_PROTOCOLS = new Set<AiProviderProtocol>([
  "auto",
  "openai-chat",
  "openai-responses",
  "anthropic",
  "gemini",
  "azure-openai",
]);

export function normalizeProviderProtocol(value: unknown): AiProviderProtocol {
  if (typeof value === "string") {
    const trimmed = value.trim().toLowerCase() as AiProviderProtocol;
    if (VALID_PROTOCOLS.has(trimmed)) {
      return trimmed;
    }
  }
  return "auto";
}

export function sanitizeApiKey(raw: string): string {
  const cleaned = raw.replace(/[\r\n]+/g, "").trim();
  return cleaned.replace(/^bearer\s+/i, "").trim();
}

function safeParseUrl(raw: string): URL | null {
  try {
    return new URL(raw.trim());
  } catch {
    return null;
  }
}

export function isOpenRouterEndpoint(endpoint: string): boolean {
  const url = safeParseUrl(endpoint);
  if (!url) return false;
  const host = url.hostname.toLowerCase();
  return host === "openrouter.ai" || host.endsWith(".openrouter.ai");
}

export function isOpenAiOfficialEndpoint(endpoint: string): boolean {
  const url = safeParseUrl(endpoint);
  if (!url) return false;
  const host = url.hostname.toLowerCase();
  return host === "api.openai.com";
}

export function isAzureOpenAiEndpoint(endpoint: string): boolean {
  const url = safeParseUrl(endpoint);
  if (!url) return false;
  const host = url.hostname.toLowerCase();
  return (
    host.endsWith(".openai.azure.com") ||
    host.endsWith(".cognitiveservices.azure.com") ||
    url.pathname.includes("/openai/deployments/")
  );
}

export function isGeminiOpenAiCompatEndpoint(endpoint: string): boolean {
  const url = safeParseUrl(endpoint);
  if (!url) return false;
  const host = url.hostname.toLowerCase();
  return host === "generativelanguage.googleapis.com" && url.pathname.toLowerCase().includes("/openai");
}

export function resolveProviderProtocol(
  endpoint: string,
  apiKey?: string | null,
  explicitProtocol?: AiProviderProtocol | string | null,
): ResolvedLlmProtocol {
  const normalizedExplicit = normalizeProviderProtocol(explicitProtocol);
  if (normalizedExplicit !== "auto") {
    return normalizedExplicit;
  }

  const url = safeParseUrl(endpoint);
  const host = url?.hostname.toLowerCase() ?? "";
  const pathname = (url?.pathname ?? endpoint.split("?")[0] ?? "").replace(/\/+$/, "").toLowerCase();
  const cleanKey = apiKey ? sanitizeApiKey(apiKey) : "";

  if (isAzureOpenAiEndpoint(endpoint)) {
    return "azure-openai";
  }

  if (host === "generativelanguage.googleapis.com") {
    return pathname.includes("/openai") ? "openai-chat" : "gemini";
  }

  if (
    host === "api.anthropic.com" ||
    pathname.endsWith("/v1/messages") ||
    (pathname.endsWith("/messages") && !pathname.endsWith("/chat/completions"))
  ) {
    return "anthropic";
  }

  if (pathname.endsWith("/responses")) {
    return "openai-responses";
  }

  if (
    cleanKey.startsWith("sk-ant-") &&
    !isOpenRouterEndpoint(endpoint) &&
    !pathname.endsWith("/chat/completions") &&
    !pathname.includes("/v1/chat")
  ) {
    return "anthropic";
  }

  return "openai-chat";
}

const DIRECT_HOST_VENDOR_PREFIXES: Array<[RegExp, RegExp]> = [
  [/^api\.openai\.com$/i, /^openai\//i],
  [/^api\.anthropic\.com$/i, /^anthropic\//i],
  [/^api\.deepseek\.com$/i, /^deepseek\//i],
  [/^generativelanguage\.googleapis\.com$/i, /^(?:google\/|models\/)/i],
  [/^api\.x\.ai$/i, /^(?:x-ai|xai)\//i],
  [/^api\.moonshot\.(?:cn|ai)$/i, /^moonshotai\//i],
  [/^api\.mistral\.ai$/i, /^mistralai\//i],
  [/^api\.groq\.com$/i, /^groq\//i],
  [/^open\.bigmodel\.cn$/i, /^z-ai\//i],
  [/^dashscope(?:-intl)?\.aliyuncs\.com$/i, /^qwen\//i],
];

export function normalizeModelForProvider(
  endpoint: string,
  protocol: ResolvedLlmProtocol,
  modelName: string,
): string {
  const trimmed = modelName.trim();
  if (!trimmed) return trimmed;
  if (protocol === "gemini") {
    return trimmed.replace(/^(?:google\/|models\/)+/i, "");
  }
  const url = safeParseUrl(endpoint);
  if (!url) return trimmed;
  const host = url.hostname.toLowerCase();
  for (const [hostPattern, prefixPattern] of DIRECT_HOST_VENDOR_PREFIXES) {
    if (hostPattern.test(host)) {
      return trimmed.replace(prefixPattern, "");
    }
  }
  return trimmed;
}

export function resolveChatEndpointUrl(
  endpoint: string,
  protocol: ResolvedLlmProtocol,
  modelName: string,
  streaming: boolean,
): string {
  const url = safeParseUrl(endpoint);
  if (!url) return endpoint.trim();
  const cleanPath = url.pathname.replace(/\/+$/, "");
  const lowerPath = cleanPath.toLowerCase();
  const host = url.hostname.toLowerCase();

  if (protocol === "azure-openai") {
    if (lowerPath.endsWith("/chat/completions") || lowerPath.endsWith("/responses")) {
      return url.toString();
    }
    if (lowerPath.endsWith("/openai/v1") || lowerPath.endsWith("/v1")) {
      url.pathname = `${cleanPath}/chat/completions`;
      return url.toString();
    }
    return url.toString();
  }

  if (protocol === "anthropic") {
    if (lowerPath.endsWith("/messages")) {
      return url.toString();
    }
    if (lowerPath.endsWith("/v1") || lowerPath.endsWith("/api/v1")) {
      url.pathname = `${cleanPath}/messages`;
      return url.toString();
    }
    if (!cleanPath || cleanPath === "/") {
      url.pathname = "/v1/messages";
      return url.toString();
    }
    url.pathname = `${cleanPath}/v1/messages`;
    return url.toString();
  }

  if (protocol === "gemini") {
    const cleanModel = normalizeModelForProvider(endpoint, "gemini", modelName);
    const action = streaming ? "streamGenerateContent" : "generateContent";
    if (lowerPath.includes(":streamgeneratecontent") || lowerPath.includes(":generatecontent")) {
      url.pathname = cleanPath.replace(/:(stream)?generatecontent$/i, `:${action}`);
    } else if (lowerPath.endsWith("/models")) {
      url.pathname = `${cleanPath}/${encodeURIComponent(cleanModel)}:${action}`;
    } else if (/\/v1(?:beta|alpha)?$/i.test(cleanPath)) {
      url.pathname = `${cleanPath}/models/${encodeURIComponent(cleanModel)}:${action}`;
    } else if (!cleanPath || cleanPath === "/") {
      url.pathname = `/v1beta/models/${encodeURIComponent(cleanModel)}:${action}`;
    } else {
      url.pathname = `${cleanPath}/models/${encodeURIComponent(cleanModel)}:${action}`;
    }
    if (streaming) {
      url.searchParams.set("alt", "sse");
    } else {
      url.searchParams.delete("alt");
    }
    return url.toString();
  }

  if (protocol === "openai-responses") {
    if (lowerPath.endsWith("/responses")) {
      return url.toString();
    }
    if (!cleanPath || cleanPath === "/") {
      url.pathname = host === "openrouter.ai" ? "/api/v1/responses" : "/v1/responses";
      return url.toString();
    }
    url.pathname = `${cleanPath}/responses`;
    return url.toString();
  }

  // openai-chat
  if (lowerPath.endsWith("/chat/completions")) {
    return url.toString();
  }

  if (!cleanPath || cleanPath === "/") {
    if (host === "openrouter.ai") {
      url.pathname = "/api/v1/chat/completions";
    } else if (host === "api.groq.com") {
      url.pathname = "/openai/v1/chat/completions";
    } else if (host === "open.bigmodel.cn") {
      url.pathname = "/api/paas/v4/chat/completions";
    } else if (host === "dashscope.aliyuncs.com" || host === "dashscope-intl.aliyuncs.com") {
      url.pathname = "/compatible-mode/v1/chat/completions";
    } else {
      url.pathname = "/v1/chat/completions";
    }
    return url.toString();
  }

  if (
    /\/v\d+(?:beta\d*)?(?:\/openai)?$/i.test(cleanPath) ||
    /\/openai$/i.test(cleanPath) ||
    /\/compatible-mode\/v\d+$/i.test(cleanPath) ||
    /\/api(?:\/v\d+|\/paas\/v\d+)?$/i.test(cleanPath)
  ) {
    url.pathname = `${cleanPath}/chat/completions`;
    return url.toString();
  }

  return url.toString();
}

export function resolveModelsEndpointUrl(
  endpoint: string,
  protocol: ResolvedLlmProtocol,
): string {
  const url = safeParseUrl(endpoint);
  if (!url) return endpoint.trim();
  const cleanPath = url.pathname.replace(/\/+$/, "");
  const lowerPath = cleanPath.toLowerCase();
  const host = url.hostname.toLowerCase();

  if (protocol === "gemini") {
    if (lowerPath.includes("/models/")) {
      url.pathname = cleanPath.replace(/\/models\/.*$/i, "/models");
    } else if (lowerPath.endsWith("/models")) {
      url.pathname = cleanPath;
    } else if (/\/v1(?:beta|alpha)?$/i.test(cleanPath)) {
      url.pathname = `${cleanPath}/models`;
    } else {
      url.pathname = `${cleanPath || ""}/v1beta/models`;
    }
    url.searchParams.delete("alt");
    return url.toString();
  }

  if (protocol === "anthropic") {
    if (lowerPath.endsWith("/messages")) {
      url.pathname = cleanPath.replace(/\/messages$/i, "/models");
    } else if (lowerPath.endsWith("/v1")) {
      url.pathname = `${cleanPath}/models`;
    } else if (!cleanPath || cleanPath === "/") {
      url.pathname = "/v1/models";
    } else {
      url.pathname = `${cleanPath}/models`;
    }
    return url.toString();
  }

  if (protocol === "azure-openai") {
    if (lowerPath.includes("/openai/deployments/")) {
      url.pathname = "/openai/models";
      return url.toString();
    }
    if (lowerPath.endsWith("/chat/completions")) {
      url.pathname = cleanPath.replace(/\/chat\/completions$/i, "/models");
      return url.toString();
    }
    url.pathname = `${cleanPath || "/openai/v1"}/models`;
    return url.toString();
  }

  if (lowerPath.endsWith("/chat/completions")) {
    url.pathname = cleanPath.replace(/\/chat\/completions$/i, "/models");
    return url.toString();
  }
  if (lowerPath.endsWith("/responses")) {
    url.pathname = cleanPath.replace(/\/responses$/i, "/models");
    return url.toString();
  }
  if (!cleanPath || cleanPath === "/") {
    if (host === "openrouter.ai") url.pathname = "/api/v1/models";
    else if (host === "api.groq.com") url.pathname = "/openai/v1/models";
    else if (host === "open.bigmodel.cn") url.pathname = "/api/paas/v4/models";
    else if (host === "dashscope.aliyuncs.com" || host === "dashscope-intl.aliyuncs.com") url.pathname = "/compatible-mode/v1/models";
    else url.pathname = "/v1/models";
    return url.toString();
  }
  url.pathname = `${cleanPath}/models`;
  return url.toString();
}

export function buildUpstreamHeaders(
  endpoint: string,
  protocol: ResolvedLlmProtocol,
  rawApiKey: string,
  requestUrl?: string | null,
): Record<string, string> {
  const apiKey = sanitizeApiKey(rawApiKey);
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };

  if (protocol === "anthropic") {
    headers["x-api-key"] = apiKey;
    headers["anthropic-version"] = "2023-06-01";
    return headers;
  }

  if (protocol === "gemini") {
    headers["x-goog-api-key"] = apiKey;
    return headers;
  }

  if (protocol === "azure-openai") {
    headers["api-key"] = apiKey;
    return headers;
  }

  headers.Authorization = `Bearer ${apiKey}`;
  if (isOpenRouterEndpoint(endpoint)) {
    const origin = requestUrl ? safeParseUrl(requestUrl)?.origin : null;
    if (origin) {
      headers["HTTP-Referer"] = origin;
    }
    headers["X-Title"] = "Arona Chat";
  }
  return headers;
}

function isOpenAiReasoningOrGpt5Model(modelName: string): boolean {
  const lower = modelName.trim().toLowerCase().replace(/^openai\//, "");
  return /^(?:o1|o3|o4|gpt-5|gpt-6)(?:$|[-._])/.test(lower);
}

function supportsOpenAiChatReasoningEffort(endpoint: string, protocol: ResolvedLlmProtocol): boolean {
  if (protocol === "azure-openai") return true;
  if (isOpenAiOfficialEndpoint(endpoint) || isGeminiOpenAiCompatEndpoint(endpoint)) return true;
  const host = safeParseUrl(endpoint)?.hostname.toLowerCase() ?? "";
  return host === "api.x.ai";
}

function supportsStreamIncludeUsage(endpoint: string, protocol: ResolvedLlmProtocol): boolean {
  if (protocol === "azure-openai") return true;
  if (protocol !== "openai-chat") return false;
  const host = safeParseUrl(endpoint)?.hostname.toLowerCase() ?? "";
  return (
    isOpenRouterEndpoint(endpoint) ||
    isOpenAiOfficialEndpoint(endpoint) ||
    host === "api.deepseek.com" ||
    host === "dashscope.aliyuncs.com" ||
    host === "dashscope-intl.aliyuncs.com" ||
    host === "api.moonshot.cn" ||
    host === "api.moonshot.ai" ||
    host === "api.siliconflow.cn" ||
    host === "api.siliconflow.com" ||
    host === "api.x.ai" ||
    host === "api.groq.com" ||
    host === "generativelanguage.googleapis.com" ||
    host.endsWith(".volces.com")
  );
}

function extractPlainTextFromContent(content: GenericChatMessage["content"]): string {
  if (typeof content === "string") return content;
  return content
    .map((part) => (part.type === "text" ? part.text : ""))
    .filter(Boolean)
    .join("\n");
}

function parseDataUri(value: string): { mimeType: string; data: string } | null {
  const match = /^data:([^;,]+);base64,(.+)$/i.exec(value.trim());
  if (!match) return null;
  return { mimeType: match[1].trim(), data: match[2].trim() };
}

function reasoningEffortToBudget(effort: ReasoningEffort): number | null {
  switch (effort) {
    case "minimal":
      return 1024;
    case "low":
      return 2048;
    case "medium":
      return 8192;
    case "high":
      return 16384;
    case "xhigh":
      return 24576;
    default:
      return null;
  }
}

function toResponsesRoleContent(
  role: GenericChatMessage["role"],
  content: GenericChatMessage["content"],
): Array<Record<string, unknown>> {
  const textType = role === "assistant" ? "output_text" : "input_text";
  if (typeof content === "string") {
    return [{ type: textType, text: content || " " }];
  }
  const mapped: Array<Record<string, unknown>> = [];
  for (const part of content) {
    if (part.type === "text") {
      mapped.push({ type: textType, text: part.text || " " });
    } else if (part.type === "image_url" && role !== "assistant") {
      mapped.push({ type: "input_image", image_url: part.image_url.url });
    } else if (part.type === "file" && role !== "assistant") {
      mapped.push({
        type: "input_file",
        filename: part.file.filename,
        file_data: part.file.file_data,
      });
    } else if (part.type === "input_audio" && role !== "assistant") {
      mapped.push({
        type: "input_audio",
        input_audio: { data: part.input_audio.data, format: part.input_audio.format },
      });
    }
  }
  return mapped.length > 0 ? mapped : [{ type: textType, text: " " }];
}

function buildAnthropicMessagesPayload(
  messages: GenericChatMessage[],
): { system: string | undefined; messages: Array<{ role: "user" | "assistant"; content: Array<Record<string, unknown>> }> } {
  const systemParts: string[] = [];
  const out: Array<{ role: "user" | "assistant"; content: Array<Record<string, unknown>> }> = [];

  const pushBlocks = (role: "user" | "assistant", blocks: Array<Record<string, unknown>>) => {
    if (blocks.length === 0) return;
    const prev = out[out.length - 1];
    if (prev && prev.role === role) {
      prev.content.push(...blocks);
    } else {
      out.push({ role, content: [...blocks] });
    }
  };

  for (const msg of messages) {
    if (msg.role === "system") {
      const text = extractPlainTextFromContent(msg.content).trim();
      if (text) systemParts.push(text);
      continue;
    }

    if (msg.role === "tool") {
      const resultText = extractPlainTextFromContent(msg.content);
      pushBlocks("user", [
        {
          type: "tool_result",
          tool_use_id: msg.tool_call_id || "tool_call",
          content: resultText || "(empty result)",
        },
      ]);
      continue;
    }

    const blocks: Array<Record<string, unknown>> = [];
    if (typeof msg.content === "string") {
      if (msg.content.trim().length > 0) {
        blocks.push({ type: "text", text: msg.content });
      }
    } else {
      for (const part of msg.content) {
        if (part.type === "text" && part.text.trim().length > 0) {
          blocks.push({ type: "text", text: part.text });
        } else if (part.type === "image_url") {
          const parsed = parseDataUri(part.image_url.url);
          if (parsed) {
            blocks.push({
              type: "image",
              source: { type: "base64", media_type: parsed.mimeType, data: parsed.data },
            });
          } else {
            blocks.push({
              type: "image",
              source: { type: "url", url: part.image_url.url },
            });
          }
        } else if (part.type === "file") {
          const parsed = parseDataUri(part.file.file_data);
          if (parsed && parsed.mimeType === "application/pdf") {
            blocks.push({
              type: "document",
              source: { type: "base64", media_type: "application/pdf", data: parsed.data },
            });
          } else {
            blocks.push({
              type: "text",
              text: `[Attached file: ${part.file.filename}] (${part.file.file_data})`,
            });
          }
        }
      }
    }

    if (msg.role === "assistant" && Array.isArray(msg.tool_calls) && msg.tool_calls.length > 0) {
      for (const tc of msg.tool_calls) {
        let parsedInput: Record<string, unknown> = {};
        try {
          parsedInput = JSON.parse(tc.function.arguments || "{}") as Record<string, unknown>;
        } catch {
          parsedInput = {};
        }
        blocks.push({
          type: "tool_use",
          id: tc.id || crypto.randomUUID(),
          name: tc.function.name,
          input: parsedInput,
        });
      }
    }

    if (blocks.length === 0) {
      blocks.push({ type: "text", text: " " });
    }
    pushBlocks(msg.role === "assistant" ? "assistant" : "user", blocks);
  }

  return {
    system: systemParts.length > 0 ? systemParts.join("\n\n") : undefined,
    messages: out,
  };
}

function buildGeminiPayload(
  messages: GenericChatMessage[],
): { systemInstruction?: { parts: Array<{ text: string }> }; contents: Array<{ role: "user" | "model"; parts: Array<Record<string, unknown>> }> } {
  const systemParts: string[] = [];
  const contents: Array<{ role: "user" | "model"; parts: Array<Record<string, unknown>> }> = [];

  const pushParts = (role: "user" | "model", parts: Array<Record<string, unknown>>) => {
    if (parts.length === 0) return;
    const prev = contents[contents.length - 1];
    if (prev && prev.role === role) {
      prev.parts.push(...parts);
    } else {
      contents.push({ role, parts: [...parts] });
    }
  };

  for (const msg of messages) {
    if (msg.role === "system") {
      const text = extractPlainTextFromContent(msg.content).trim();
      if (text) systemParts.push(text);
      continue;
    }

    if (msg.role === "tool") {
      pushParts("user", [
        {
          functionResponse: {
            name: msg.tool_call_id || "tool",
            response: { result: extractPlainTextFromContent(msg.content) },
          },
        },
      ]);
      continue;
    }

    const parts: Array<Record<string, unknown>> = [];
    if (typeof msg.content === "string") {
      if (msg.content.trim().length > 0) {
        parts.push({ text: msg.content });
      }
    } else {
      for (const part of msg.content) {
        if (part.type === "text" && part.text.trim().length > 0) {
          parts.push({ text: part.text });
        } else if (part.type === "image_url") {
          const parsed = parseDataUri(part.image_url.url);
          if (parsed) {
            parts.push({ inlineData: { mimeType: parsed.mimeType, data: parsed.data } });
          } else {
            parts.push({ text: `[Image URL: ${part.image_url.url}]` });
          }
        } else if (part.type === "file") {
          const parsed = parseDataUri(part.file.file_data);
          if (parsed) {
            parts.push({ inlineData: { mimeType: parsed.mimeType, data: parsed.data } });
          } else {
            parts.push({ text: `[Attached file: ${part.file.filename}] (${part.file.file_data})` });
          }
        } else if (part.type === "input_audio") {
          parts.push({
            inlineData: {
              mimeType: `audio/${part.input_audio.format || "mp3"}`,
              data: part.input_audio.data,
            },
          });
        }
      }
    }

    if (msg.role === "assistant" && Array.isArray(msg.tool_calls) && msg.tool_calls.length > 0) {
      for (const tc of msg.tool_calls) {
        let args: Record<string, unknown> = {};
        try {
          args = JSON.parse(tc.function.arguments || "{}") as Record<string, unknown>;
        } catch {
          args = {};
        }
        parts.push({
          functionCall: {
            name: tc.function.name,
            args,
          },
        });
      }
    }

    if (parts.length === 0) {
      parts.push({ text: " " });
    }
    pushParts(msg.role === "assistant" ? "model" : "user", parts);
  }

  return {
    ...(systemParts.length > 0 ? { systemInstruction: { parts: [{ text: systemParts.join("\n\n") }] } } : {}),
    contents,
  };
}

export type BuildChatRequestParams = {
  endpoint: string;
  protocol: ResolvedLlmProtocol;
  modelName: string;
  messages: GenericChatMessage[];
  stream: boolean;
  maxOutputTokens: number;
  disableMaxOutputTokens: boolean;
  reasoningEffort: ReasoningEffort;
  excludeReasoning: boolean;
  serviceTier?: ServiceTier;
  isBuiltIn?: boolean;
  tools?: GenericToolDefinition[];
  hasPdfAttachment?: boolean;
};

export function buildChatRequestBody(params: BuildChatRequestParams): Record<string, unknown> {
  const {
    endpoint,
    protocol,
    modelName,
    messages,
    stream,
    maxOutputTokens,
    disableMaxOutputTokens,
    reasoningEffort,
    excludeReasoning,
    serviceTier,
    isBuiltIn,
    tools = [],
    hasPdfAttachment = false,
  } = params;

  const effectiveModel = normalizeModelForProvider(endpoint, protocol, modelName);
  const includeReasoning = !excludeReasoning && reasoningEffort && reasoningEffort !== "default";
  const openRouter = isOpenRouterEndpoint(endpoint);

  if (protocol === "anthropic") {
    const converted = buildAnthropicMessagesPayload(messages);
    const thinkingBudget = includeReasoning ? reasoningEffortToBudget(reasoningEffort) : null;
    const baseMax = disableMaxOutputTokens ? 8192 : Math.max(256, maxOutputTokens);
    const finalMaxTokens = thinkingBudget ? Math.max(baseMax, thinkingBudget + 2048) : baseMax;
    const anthropicTools = tools.map((t) => ({
      name: t.function.name,
      description: t.function.description,
      input_schema: t.function.parameters,
    }));
    return {
      model: effectiveModel,
      max_tokens: finalMaxTokens,
      stream,
      ...(converted.system ? { system: converted.system } : {}),
      messages: converted.messages,
      ...(thinkingBudget ? { thinking: { type: "enabled", budget_tokens: thinkingBudget } } : {}),
      ...(anthropicTools.length > 0 ? { tools: anthropicTools } : {}),
    };
  }

  if (protocol === "gemini") {
    const converted = buildGeminiPayload(messages);
    const generationConfig: Record<string, unknown> = {};
    if (!disableMaxOutputTokens) {
      generationConfig.maxOutputTokens = maxOutputTokens;
    }
    if (includeReasoning) {
      const budget = reasoningEffortToBudget(reasoningEffort);
      if (budget) {
        generationConfig.thinkingConfig = {
          includeThoughts: false,
          thinkingBudget: budget,
        };
      }
    }
    const geminiTools =
      tools.length > 0
        ? [
            {
              functionDeclarations: tools.map((t) => ({
                name: t.function.name,
                description: t.function.description,
                parameters: t.function.parameters,
              })),
            },
          ]
        : [];
    return {
      ...converted,
      ...(Object.keys(generationConfig).length > 0 ? { generationConfig } : {}),
      ...(geminiTools.length > 0 ? { tools: geminiTools } : {}),
    };
  }

  if (protocol === "openai-responses") {
    const inputItems: Array<Record<string, unknown>> = [];
    for (const msg of messages) {
      if (msg.role === "tool") {
        inputItems.push({
          type: "function_call_output",
          call_id: msg.tool_call_id || "call",
          output: extractPlainTextFromContent(msg.content),
        });
        continue;
      }
      if (msg.role === "assistant" && Array.isArray(msg.tool_calls) && msg.tool_calls.length > 0) {
        const text = extractPlainTextFromContent(msg.content);
        if (text.trim()) {
          inputItems.push({
            type: "message",
            role: "assistant",
            content: [{ type: "output_text", text }],
          });
        }
        for (const tc of msg.tool_calls) {
          inputItems.push({
            type: "function_call",
            call_id: tc.id,
            name: tc.function.name,
            arguments: tc.function.arguments || "{}",
          });
        }
        continue;
      }
      inputItems.push({
        type: "message",
        role: msg.role,
        content: toResponsesRoleContent(msg.role, msg.content),
      });
    }
    const responsesTools = tools.map((t) => ({
      type: "function",
      name: t.function.name,
      description: t.function.description,
      parameters: t.function.parameters,
    }));
    const plugins = openRouter && hasPdfAttachment ? [{ id: "file-parser", pdf: { engine: "mistral-ocr" } }] : [];
    return {
      model: effectiveModel,
      input: inputItems,
      stream,
      ...(!disableMaxOutputTokens ? { max_output_tokens: maxOutputTokens } : {}),
      ...(isBuiltIn && openRouter && serviceTier ? { service_tier: serviceTier } : {}),
      ...(includeReasoning ? { reasoning: { effort: reasoningEffort } } : {}),
      ...(responsesTools.length > 0 ? { tools: responsesTools } : {}),
      ...(plugins.length > 0 ? { plugins } : {}),
    };
  }

  // openai-chat & azure-openai
  const useMaxCompletionTokens =
    (isOpenAiOfficialEndpoint(endpoint) || protocol === "azure-openai") &&
    isOpenAiReasoningOrGpt5Model(effectiveModel);
  const tokenLimitField = disableMaxOutputTokens
    ? {}
    : useMaxCompletionTokens
      ? { max_completion_tokens: maxOutputTokens }
      : { max_tokens: maxOutputTokens };

  const reasoningField = !includeReasoning
    ? {}
    : openRouter
      ? { reasoning: { effort: reasoningEffort } }
      : supportsOpenAiChatReasoningEffort(endpoint, protocol)
        ? { reasoning_effort: reasoningEffort }
        : {};

  const plugins = openRouter && hasPdfAttachment ? [{ id: "file-parser", pdf: { engine: "mistral-ocr" } }] : [];
  const includeStreamUsage = stream && supportsStreamIncludeUsage(endpoint, protocol);

  return {
    model: effectiveModel,
    messages,
    stream,
    ...tokenLimitField,
    ...(includeStreamUsage ? { stream_options: { include_usage: true } } : {}),
    ...(isBuiltIn && openRouter && serviceTier ? { service_tier: serviceTier } : {}),
    ...reasoningField,
    ...(tools.length > 0 ? { tools, tool_choice: "auto" } : {}),
    ...(plugins.length > 0 ? { plugins } : {}),
  };
}

export function buildTitleRequestBody(
  endpoint: string,
  protocol: ResolvedLlmProtocol,
  modelName: string,
  userSnippet: string,
  assistantSnippet: string,
): Record<string, unknown> {
  const messages: GenericChatMessage[] = [
    {
      role: "system",
      content:
        "Generate a short chat title in the same language as the user. Return only the title text. No quotes, no punctuation at the end. Keep it within 12 words.",
    },
    {
      role: "user",
      content: `User message:\n${userSnippet}\n\nAssistant reply:\n${assistantSnippet}`,
    },
  ];
  return buildChatRequestBody({
    endpoint,
    protocol,
    modelName,
    messages,
    stream: false,
    maxOutputTokens: 256,
    disableMaxOutputTokens: false,
    reasoningEffort: "default",
    excludeReasoning: true,
  });
}

function toFinite(value: unknown): number | undefined {
  const num = Number(value);
  return Number.isFinite(num) && num >= 0 ? num : undefined;
}

export function normalizeAnyUsage(value: unknown): NormalizedUsage | null {
  if (!value || typeof value !== "object") return null;
  const rec = value as Record<string, unknown>;
  const promptTokens = toFinite(rec.prompt_tokens ?? rec.input_tokens ?? rec.promptTokenCount);
  const completionTokens = toFinite(rec.completion_tokens ?? rec.output_tokens ?? rec.candidatesTokenCount);
  const totalTokens =
    toFinite(rec.total_tokens ?? rec.totalTokenCount) ??
    (promptTokens !== undefined || completionTokens !== undefined
      ? (promptTokens ?? 0) + (completionTokens ?? 0)
      : undefined);
  const cost = toFinite(rec.cost ?? rec.total_cost);
  if (
    promptTokens === undefined &&
    completionTokens === undefined &&
    totalTokens === undefined &&
    cost === undefined
  ) {
    return null;
  }
  return {
    ...(promptTokens !== undefined ? { prompt_tokens: promptTokens } : {}),
    ...(completionTokens !== undefined ? { completion_tokens: completionTokens } : {}),
    ...(totalTokens !== undefined ? { total_tokens: totalTokens } : {}),
    ...(cost !== undefined ? { cost } : {}),
  };
}

export function extractNonStreamCompletion(
  protocol: ResolvedLlmProtocol,
  payload: Record<string, unknown>,
  fallbackModel: string,
): { text: string; usage: NormalizedUsage | null; model: string } {
  const model =
    typeof payload.model === "string" && payload.model.trim().length > 0
      ? payload.model.trim()
      : fallbackModel;

  if (protocol === "anthropic") {
    const blocks = Array.isArray(payload.content) ? payload.content : [];
    const text = blocks
      .map((block) => {
        if (block && typeof block === "object" && (block as Record<string, unknown>).type === "text") {
          const val = (block as Record<string, unknown>).text;
          return typeof val === "string" ? val : "";
        }
        return "";
      })
      .join("")
      .trim();
    return { text, usage: normalizeAnyUsage(payload.usage), model };
  }

  if (protocol === "gemini") {
    const candidates = Array.isArray(payload.candidates) ? payload.candidates : [];
    const first = candidates[0] as Record<string, unknown> | undefined;
    const content = first?.content as Record<string, unknown> | undefined;
    const parts = Array.isArray(content?.parts) ? content.parts : [];
    const text = parts
      .map((part) => {
        if (!part || typeof part !== "object") return "";
        const rec = part as Record<string, unknown>;
        if (rec.thought === true) return "";
        return typeof rec.text === "string" ? rec.text : "";
      })
      .join("")
      .trim();
    return { text, usage: normalizeAnyUsage(payload.usageMetadata), model };
  }

  if (protocol === "openai-responses") {
    let text = typeof payload.output_text === "string" ? payload.output_text : "";
    if (!text && Array.isArray(payload.output)) {
      const chunks: string[] = [];
      for (const item of payload.output) {
        if (!item || typeof item !== "object") continue;
        const content = (item as Record<string, unknown>).content;
        if (Array.isArray(content)) {
          for (const part of content) {
            if (part && typeof part === "object" && typeof (part as Record<string, unknown>).text === "string") {
              chunks.push((part as Record<string, unknown>).text as string);
            }
          }
        }
      }
      text = chunks.join("");
    }
    return { text: text.trim(), usage: normalizeAnyUsage(payload.usage), model };
  }

  // openai-chat & azure-openai
  const choices = Array.isArray(payload.choices) ? payload.choices : [];
  const first = choices[0] as Record<string, unknown> | undefined;
  const message = first?.message as Record<string, unknown> | undefined;
  let text = "";
  if (typeof message?.content === "string") {
    text = message.content;
  } else if (Array.isArray(message?.content)) {
    text = message.content
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part === "object" && typeof (part as Record<string, unknown>).text === "string") {
          return (part as Record<string, unknown>).text as string;
        }
        return "";
      })
      .join("");
  }
  return { text: text.trim(), usage: normalizeAnyUsage(payload.usage), model };
}

export class UnifiedSseParser {
  private readonly protocol: ResolvedLlmProtocol;
  private readonly toolCallsByIndex = new Map<number, ParsedStreamToolCall>();
  private readonly toolCallsById = new Map<string, ParsedStreamToolCall>();
  private emittedContentChars = 0;
  private anthropicInputTokens = 0;
  private anthropicOutputTokens = 0;
  private latestUsage: NormalizedUsage | null = null;

  constructor(protocol: ResolvedLlmProtocol) {
    this.protocol = protocol;
  }

  getToolCalls(): ParsedStreamToolCall[] {
    if (this.toolCallsByIndex.size > 0) {
      return [...this.toolCallsByIndex.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([, tc]) => tc)
        .filter((tc) => Boolean(tc.function.name));
    }
    return [...this.toolCallsById.values()].filter((tc) => Boolean(tc.function.name));
  }

  getUsage(): NormalizedUsage | null {
    return this.latestUsage;
  }

  parseJsonPayload(parsed: any): ParsedStreamChunk {
    if (!parsed || typeof parsed !== "object") {
      return {};
    }

    if (parsed.error) {
      const message =
        typeof parsed.error === "string"
          ? parsed.error
          : typeof parsed.error.message === "string"
            ? parsed.error.message
            : JSON.stringify(parsed.error);
      return { error: message || "Upstream streaming error" };
    }

    if (this.protocol === "anthropic") {
      return this.parseAnthropic(parsed);
    }
    if (this.protocol === "gemini") {
      return this.parseGemini(parsed);
    }
    if (this.protocol === "openai-responses") {
      return this.parseOpenAiResponses(parsed);
    }
    return this.parseOpenAiChat(parsed);
  }

  private parseOpenAiChat(parsed: any): ParsedStreamChunk {
    const out: ParsedStreamChunk = {};
    if (typeof parsed.model === "string" && parsed.model.trim()) {
      out.model = parsed.model.trim();
    }
    const parsedUsage = normalizeAnyUsage(parsed.usage);
    if (parsedUsage) {
      this.latestUsage = parsedUsage;
      out.usage = parsedUsage;
    }

    const choices = parsed.choices;
    if (Array.isArray(choices) && choices.length > 0) {
      const delta = choices[0]?.delta;
      if (delta && typeof delta === "object") {
        if (typeof delta.content === "string" && delta.content.length > 0) {
          out.contentDelta = delta.content;
          this.emittedContentChars += delta.content.length;
        } else if (Array.isArray(delta.content)) {
          const joined = delta.content
            .map((p: any) => (typeof p === "string" ? p : typeof p?.text === "string" ? p.text : ""))
            .join("");
          if (joined) {
            out.contentDelta = joined;
            this.emittedContentChars += joined.length;
          }
        }

        let reasoningText = "";
        if (typeof delta.reasoning_content === "string" && delta.reasoning_content.length > 0) {
          reasoningText += delta.reasoning_content;
        }
        if (typeof delta.reasoning === "string" && delta.reasoning.length > 0) {
          reasoningText += delta.reasoning;
        } else if (Array.isArray(delta.reasoning_details)) {
          for (const detail of delta.reasoning_details) {
            if (typeof detail === "string") reasoningText += detail;
            else if (detail && typeof detail === "object" && typeof detail.text === "string") {
              reasoningText += detail.text;
            }
          }
        }
        if (reasoningText) {
          out.reasoningDelta = reasoningText;
        }

        if (Array.isArray(delta.tool_calls)) {
          for (const tc of delta.tool_calls) {
            const idx = Number.isInteger(tc.index) ? tc.index : this.toolCallsByIndex.size;
            let entry = this.toolCallsByIndex.get(idx);
            if (!entry) {
              entry = {
                id: tc.id || `call_${idx}`,
                type: "function",
                function: { name: "", arguments: "" },
              };
              this.toolCallsByIndex.set(idx, entry);
            }
            if (tc.id) entry.id = tc.id;
            if (tc.function?.name) entry.function.name += tc.function.name;
            if (tc.function?.arguments) entry.function.arguments += tc.function.arguments;
          }
        }
      }
    }
    return out;
  }

  private parseOpenAiResponses(parsed: any): ParsedStreamChunk {
    const out: ParsedStreamChunk = {};
    const type = typeof parsed.type === "string" ? parsed.type : "";
    if (typeof parsed.response?.model === "string" && parsed.response.model.trim()) {
      out.model = parsed.response.model.trim();
    }

    if (type === "response.output_text.delta" && typeof parsed.delta === "string" && parsed.delta.length > 0) {
      out.contentDelta = parsed.delta;
      this.emittedContentChars += parsed.delta.length;
      return out;
    }

    if (
      (type === "response.reasoning_summary_text.delta" || type === "response.reasoning_text.delta") &&
      typeof parsed.delta === "string" &&
      parsed.delta.length > 0
    ) {
      out.reasoningDelta = parsed.delta;
      return out;
    }

    if (type === "response.output_item.added" && parsed.item?.type === "function_call") {
      const idx = Number.isInteger(parsed.output_index) ? parsed.output_index : this.toolCallsByIndex.size;
      const callId = parsed.item.call_id || parsed.item.id || `call_${idx}`;
      const entry: ParsedStreamToolCall = {
        id: callId,
        type: "function",
        function: {
          name: parsed.item.name || "",
          arguments: typeof parsed.item.arguments === "string" ? parsed.item.arguments : "",
        },
      };
      this.toolCallsByIndex.set(idx, entry);
      this.toolCallsById.set(callId, entry);
      if (parsed.item.id) this.toolCallsById.set(parsed.item.id, entry);
      return out;
    }

    if (type === "response.function_call_arguments.delta" && typeof parsed.delta === "string") {
      const entry =
        (parsed.item_id ? this.toolCallsById.get(parsed.item_id) : undefined) ??
        (Number.isInteger(parsed.output_index) ? this.toolCallsByIndex.get(parsed.output_index) : undefined);
      if (entry) {
        entry.function.arguments += parsed.delta;
      }
      return out;
    }

    if (type === "response.output_item.done" && parsed.item?.type === "function_call") {
      const idx = Number.isInteger(parsed.output_index) ? parsed.output_index : this.toolCallsByIndex.size;
      const callId = parsed.item.call_id || parsed.item.id || `call_${idx}`;
      const entry: ParsedStreamToolCall = {
        id: callId,
        type: "function",
        function: {
          name: parsed.item.name || "",
          arguments: typeof parsed.item.arguments === "string" ? parsed.item.arguments : "{}",
        },
      };
      this.toolCallsByIndex.set(idx, entry);
      this.toolCallsById.set(callId, entry);
      return out;
    }

    if (type === "response.failed") {
      const msg = parsed.response?.error?.message || "Responses API request failed.";
      return { error: msg };
    }

    if (type === "response.completed" && parsed.response && typeof parsed.response === "object") {
      const usage = normalizeAnyUsage(parsed.response.usage);
      if (usage) {
        this.latestUsage = usage;
        out.usage = usage;
      }
      if (this.emittedContentChars === 0) {
        const extracted = extractNonStreamCompletion("openai-responses", parsed.response, "");
        if (extracted.text) {
          out.contentDelta = extracted.text;
          this.emittedContentChars += extracted.text.length;
        }
      }
      return out;
    }

    // Fallback: some proxies forward Chat Completions chunks even on custom URLs.
    if (Array.isArray(parsed.choices)) {
      return this.parseOpenAiChat(parsed);
    }

    return out;
  }

  private parseAnthropic(parsed: any): ParsedStreamChunk {
    const out: ParsedStreamChunk = {};
    const type = typeof parsed.type === "string" ? parsed.type : "";

    if (type === "message_start" && parsed.message && typeof parsed.message === "object") {
      if (typeof parsed.message.model === "string") {
        out.model = parsed.message.model;
      }
      const inTokens = toFinite(parsed.message.usage?.input_tokens);
      if (inTokens !== undefined) {
        this.anthropicInputTokens = inTokens;
        this.latestUsage = {
          prompt_tokens: this.anthropicInputTokens,
          completion_tokens: this.anthropicOutputTokens,
          total_tokens: this.anthropicInputTokens + this.anthropicOutputTokens,
        };
        out.usage = this.latestUsage;
      }
      return out;
    }

    if (type === "content_block_start" && parsed.content_block?.type === "tool_use") {
      const idx = Number.isInteger(parsed.index) ? parsed.index : this.toolCallsByIndex.size;
      const entry: ParsedStreamToolCall = {
        id: parsed.content_block.id || `toolu_${idx}`,
        type: "function",
        function: {
          name: parsed.content_block.name || "",
          arguments: "",
        },
      };
      this.toolCallsByIndex.set(idx, entry);
      return out;
    }

    if (type === "content_block_delta" && parsed.delta && typeof parsed.delta === "object") {
      if (parsed.delta.type === "text_delta" && typeof parsed.delta.text === "string" && parsed.delta.text.length > 0) {
        out.contentDelta = parsed.delta.text;
        this.emittedContentChars += parsed.delta.text.length;
      } else if (
        parsed.delta.type === "thinking_delta" &&
        typeof parsed.delta.thinking === "string" &&
        parsed.delta.thinking.length > 0
      ) {
        out.reasoningDelta = parsed.delta.thinking;
      } else if (parsed.delta.type === "input_json_delta" && typeof parsed.delta.partial_json === "string") {
        const entry = Number.isInteger(parsed.index) ? this.toolCallsByIndex.get(parsed.index) : undefined;
        if (entry) {
          entry.function.arguments += parsed.delta.partial_json;
        }
      }
      return out;
    }

    if (type === "message_delta" && parsed.usage && typeof parsed.usage === "object") {
      const outTokens = toFinite(parsed.usage.output_tokens);
      if (outTokens !== undefined) {
        this.anthropicOutputTokens = outTokens;
        this.latestUsage = {
          prompt_tokens: this.anthropicInputTokens,
          completion_tokens: this.anthropicOutputTokens,
          total_tokens: this.anthropicInputTokens + this.anthropicOutputTokens,
        };
        out.usage = this.latestUsage;
      }
      return out;
    }

    return out;
  }

  private parseGemini(parsed: any): ParsedStreamChunk {
    const out: ParsedStreamChunk = {};
    if (typeof parsed.modelVersion === "string" && parsed.modelVersion.trim()) {
      out.model = parsed.modelVersion.trim();
    }
    const usage = normalizeAnyUsage(parsed.usageMetadata);
    if (usage) {
      this.latestUsage = usage;
      out.usage = usage;
    }
    const candidates = Array.isArray(parsed.candidates) ? parsed.candidates : [];
    const parts = candidates[0]?.content?.parts;
    if (Array.isArray(parts)) {
      let content = "";
      let reasoning = "";
      for (const part of parts) {
        if (!part || typeof part !== "object") continue;
        if (part.thought === true && typeof part.text === "string") {
          reasoning += part.text;
        } else if (typeof part.text === "string") {
          content += part.text;
        } else if (part.functionCall && typeof part.functionCall === "object") {
          const idx = this.toolCallsByIndex.size;
          const name = typeof part.functionCall.name === "string" ? part.functionCall.name : "";
          if (name) {
            this.toolCallsByIndex.set(idx, {
              id: name,
              type: "function",
              function: {
                name,
                arguments: JSON.stringify(part.functionCall.args ?? {}),
              },
            });
          }
        }
      }
      if (content) {
        out.contentDelta = content;
        this.emittedContentChars += content.length;
      }
      if (reasoning) {
        out.reasoningDelta = reasoning;
      }
    }
    return out;
  }
}

export function parseUpstreamModelsPayload(
  protocol: ResolvedLlmProtocol,
  payload: any,
): Array<{ id: string; name: string; pricing?: { prompt?: number; completion?: number } }> {
  if (!payload || typeof payload !== "object") return [];

  if (protocol === "gemini" && Array.isArray(payload.models)) {
    return payload.models
      .filter((m: any) => {
        const methods: unknown[] = Array.isArray(m?.supportedGenerationMethods) ? m.supportedGenerationMethods : [];
        return methods.length === 0 || methods.includes("generateContent") || methods.includes("streamGenerateContent");
      })
      .map((m: any) => {
        const rawId = typeof m?.name === "string" ? m.name.replace(/^models\//i, "") : "";
        return {
          id: rawId,
          name: typeof m?.displayName === "string" && m.displayName.trim() ? m.displayName.trim() : rawId,
        };
      })
      .filter((m: { id: string }) => Boolean(m.id));
  }

  const list = Array.isArray(payload.data) ? payload.data : Array.isArray(payload.models) ? payload.models : [];
  return list
    .map((m: any) => {
      const id = typeof m?.id === "string" ? m.id.trim() : "";
      const name =
        (typeof m?.display_name === "string" && m.display_name.trim()) ||
        (typeof m?.name === "string" && m.name.trim()) ||
        id;
      const pricing =
        m?.pricing && typeof m.pricing === "object"
          ? {
              prompt: Number(m.pricing.prompt ?? m.pricing.input ?? 0) || 0,
              completion: Number(m.pricing.completion ?? m.pricing.output ?? 0) || 0,
            }
          : undefined;
      return { id, name, ...(pricing ? { pricing } : {}) };
    })
    .filter((m: { id: string }) => Boolean(m.id));
}
