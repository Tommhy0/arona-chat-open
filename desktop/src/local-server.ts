import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import {
  ThinkingStreamFilter,
  thinkingPrefixModeForEndpoint,
  stripThinkingContent,
  type AiModel,
  AiProvider,
  AiProviderProtocol,
  BtwContextMessage,
  ChatGenerationSettings,
  ChatPersona,
  ChatShare,
  LogLevel,
  Message,
  MessageAttachment,
  MessageAttachmentType,
  ModelOption,
  ProviderTestResult,
  Session,
  UsageModelBreakdown,
  UsageSummary,
  UserProfile,
  Workspace,
} from "@arona-chat/shared";
import { ARONA_SYSTEM_PROMPT } from "../../backend/src/prompts/arona";
import { PLANA_SYSTEM_PROMPT } from "../../backend/src/prompts/plana";
import {
  UnifiedSseParser,
  buildChatRequestBody,
  buildTitleRequestBody,
  buildUpstreamHeaders,
  extractNonStreamCompletion,
  normalizeModelForProvider,
  normalizeProviderProtocol,
  parseUpstreamModelsPayload,
  resolveChatEndpointUrl,
  resolveModelsEndpointUrl,
  resolveProviderProtocol,
  sanitizeApiKey,
  type GenericChatMessage,
  type GenericMessageContentPart,
} from "../../backend/src/llm-adapter";

export interface SecretCodec {
  encrypt: (plain: string) => string;
  decrypt: (cipher: string) => string;
  isStrong: boolean;
}

export interface LocalServerOptions {
  dataDir: string;
  frontendDir: string;
  authToken: string;
  version?: string;
  host?: string;
  port?: number;
  secretCodec?: SecretCodec;
}

export interface LocalServerHandle {
  server: http.Server;
  url: string;
  port: number;
  close: () => Promise<void>;
}

interface StoredProvider {
  id: string;
  name: string;
  endpoint: string;
  protocol: AiProviderProtocol;
  api_key_enc: string;
  api_key_masked: string;
  visibility: "private" | "global";
  created_at: number;
  updated_at: number;
}

interface StoredFile {
  id: string;
  kind: "attachment" | "library" | "avatar";
  file_name: string;
  mime_type: string;
  size: number;
  rel_path: string;
  conversation_id: string | null;
  created_at: number;
}

interface StoredUsageRecord {
  id: string;
  session_id: string;
  model: string;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  cost_usd: number;
  date_utc: string;
  created_at: number;
}

interface StoredSession extends Session {
  workspace_id: string;
}

interface UploadSession {
  id: string;
  intended_type: "attachment" | "library" | "avatar";
  file_name: string;
  mime_type: string;
  size_reserved: number;
  size_actual: number;
  conversation_id: string | null;
  rel_path: string;
  status: "reserved" | "uploaded" | "confirmed" | "abandoned";
  created_at: number;
}

interface DesktopState {
  schema_version: number;
  profile: UserProfile;
  workspaces: Workspace[];
  active_workspace_id: string;
  sessions: StoredSession[];
  messages: Record<string, Message[]>;
  providers: StoredProvider[];
  models: AiModel[];
  selected_model: string;
  title_model: string;
  chat_settings: ChatGenerationSettings;
  log_level: LogLevel;
  system_prompt_timezone: string;
  show_archived_sessions: boolean;
  api_call_mode: "sdk" | "fetch";
  files: StoredFile[];
  usage_records: StoredUsageRecord[];
  shares: ChatShare[];
}

type StreamEventRecord = {
  sequence: number;
  type: "content_delta" | "reasoning_delta" | "job_completed" | "job_failed";
  user_message_id: string;
  payload: Record<string, unknown>;
};

interface StreamJob {
  id: string;
  session_id: string;
  user_message_id: string;
  state: "running" | "completed" | "failed" | "cancelled";
  events: StreamEventRecord[];
  subscribers: Set<(ev: StreamEventRecord) => void>;
  abortController: AbortController;
  created_at: number;
  updated_at: number;
}

const DEFAULT_CHAT_SETTINGS: ChatGenerationSettings = {
  service_tier: "default",
  reasoning_effort: "default",
  max_output_tokens: 8192,
  daily_budget_usd: 10,
  temporary_daily_budget_usd: null,
  temporary_daily_budget_date_utc: null,
  web_search_enabled: false,
  web_search_max_results: 5,
  attachment_mode: "base64",
  disable_max_output_tokens: false,
  daily_budget_enabled: false,
  text_file_extraction_mode: "xml",
  image_compression_enabled: true,
  image_max_dimension: 2048,
};

const PLACEHOLDER_USERNAMES = new Set([
  "sensei",
  "老师",
  "老師",
  "先生",
  "teacher",
  "preview sensei",
  "user",
  "you",
  "null",
  "undefined",
]);

const MIME_BY_EXT: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".cjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".pdf": "application/pdf",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".mp4": "video/mp4",
};

const TEXT_MIME_PREFIXES = ["text/", "application/json", "application/xml", "application/javascript", "application/typescript", "application/x-yaml", "application/yaml"];
const TEXT_EXT_RE = /\.(txt|md|markdown|json|yaml|yml|toml|ini|cfg|conf|env|csv|tsv|xml|html|htm|css|scss|less|js|mjs|cjs|ts|tsx|jsx|py|rb|go|rs|java|kt|c|h|cpp|hpp|cs|php|sh|bash|zsh|ps1|sql|tex|log)$/i;

const defaultCodec: SecretCodec = {
  encrypt: (plain) => `b64:${Buffer.from(plain, "utf8").toString("base64")}`,
  decrypt: (cipher) => {
    if (cipher.startsWith("b64:")) {
      return Buffer.from(cipher.slice(4), "base64").toString("utf8");
    }
    return cipher;
  },
  isStrong: false,
};

function maskApiKey(rawKey: string): string {
  const trimmed = sanitizeApiKey(rawKey);
  if (!trimmed) return "(本地免密)";
  if (trimmed.length <= 12) return "********";
  return `${trimmed.slice(0, 6)}...${trimmed.slice(-4)}`;
}

function getCurrentUtcDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function resolveAttachmentType(mimeType: string): MessageAttachmentType {
  if (mimeType.startsWith("image/")) return "image";
  if (mimeType.startsWith("audio/")) return "audio";
  if (mimeType.startsWith("video/")) return "video";
  return "file";
}

function isTextLikeFile(mimeType: string, fileName: string): boolean {
  const lower = (mimeType || "").toLowerCase();
  if (TEXT_MIME_PREFIXES.some((prefix) => lower.startsWith(prefix))) return true;
  return TEXT_EXT_RE.test(fileName || "");
}

function sanitizeFileName(name: string): string {
  const cleaned = path.basename(name || "file").replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").trim();
  return cleaned.slice(0, 140) || "file";
}

function formatLocalDateTime(timezone: string): string {
  const tz = timezone?.trim() || "Asia/Shanghai";
  try {
    return new Intl.DateTimeFormat("zh-CN", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      weekday: "short",
      hour12: false,
    }).format(new Date());
  } catch {
    return new Date().toISOString();
  }
}

function buildSystemPrompt(persona: ChatPersona | undefined, timezone: string, username: string): string {
  const base = persona === "plana" ? PLANA_SYSTEM_PROMPT : ARONA_SYSTEM_PROMPT;
  const tz = timezone?.trim() || "Asia/Shanghai";
  const parts = [base, `\n\n[Current date & time (${tz}): ${formatLocalDateTime(tz)}]`];
  const cleanName = (username || "").trim();
  if (cleanName && !PLACEHOLDER_USERNAMES.has(cleanName.toLowerCase())) {
    parts.push(`[User configured display name: ${cleanName}. Address them naturally when appropriate.]`);
  }
  return parts.join("\n");
}

function createInitialState(): DesktopState {
  const now = Date.now();
  return {
    schema_version: 30,
    profile: {
      username: "老师",
      avatar_key: null,
      avatar_url: null,
      dynamic_background: true,
      theme: "ethereal-light",
      ui_mode: "interactive",
      arona_bubble_style: "border",
      ethereal_streaming_style: "buffered",
      send_shortcut: "ctrl_enter",
      conversation_library_enabled: true,
      persona_idle_actions_enabled: true,
      updated_at: now,
    },
    workspaces: [
      {
        id: "default",
        name: "夏莱办公室",
        archived_at: null,
        created_at: now,
        updated_at: now,
      },
    ],
    active_workspace_id: "default",
    sessions: [],
    messages: {},
    providers: [],
    models: [],
    selected_model: "",
    title_model: "",
    chat_settings: { ...DEFAULT_CHAT_SETTINGS },
    log_level: "INFO",
    system_prompt_timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Shanghai",
    show_archived_sessions: false,
    api_call_mode: "fetch",
    files: [],
    usage_records: [],
    shares: [],
  };
}

function readJsonBody<T = Record<string, unknown>>(req: http.IncomingMessage, maxBytes = 8 * 1024 * 1024): Promise<T> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on("data", (chunk: Buffer) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error("Request body too large."));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8").trim();
      if (!raw) {
        resolve({} as T);
        return;
      }
      try {
        resolve(JSON.parse(raw) as T);
      } catch {
        reject(new Error("Invalid JSON request body."));
      }
    });
    req.on("error", reject);
  });
}

function readRawBody(req: http.IncomingMessage, maxBytes = 100 * 1024 * 1024): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on("data", (chunk: Buffer) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error("Uploaded file exceeds 100MB limit."));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(payload);
}

function computeUsageSummary(records: StoredUsageRecord[]): UsageSummary {
  let totalRequests = 0;
  let totalPrompt = 0;
  let totalCompletion = 0;
  let totalTokens = 0;
  let totalCost = 0;
  const byModelMap = new Map<string, UsageModelBreakdown>();

  for (const r of records) {
    totalRequests += 1;
    totalPrompt += r.prompt_tokens;
    totalCompletion += r.completion_tokens;
    totalTokens += r.total_tokens;
    totalCost += r.cost_usd;

    const existing = byModelMap.get(r.model) ?? {
      model: r.model,
      requests: 0,
      prompt_tokens: 0,
      completion_tokens: 0,
      total_tokens: 0,
      cost_usd: 0,
    };
    existing.requests += 1;
    existing.prompt_tokens += r.prompt_tokens;
    existing.completion_tokens += r.completion_tokens;
    existing.total_tokens += r.total_tokens;
    existing.cost_usd += r.cost_usd;
    byModelMap.set(r.model, existing);
  }

  return {
    total_requests: totalRequests,
    total_prompt_tokens: totalPrompt,
    total_completion_tokens: totalCompletion,
    total_tokens: totalTokens,
    total_cost_usd: totalCost,
    by_model: Array.from(byModelMap.values()).sort((a, b) => b.total_tokens - a.total_tokens),
  };
}

export async function startLocalServer(options: LocalServerOptions): Promise<LocalServerHandle> {
  const dataDir = path.resolve(options.dataDir);
  const filesDir = path.join(dataDir, "files");
  const statePath = path.join(dataDir, "state.json");
  const frontendDir = path.resolve(options.frontendDir);
  const codec = options.secretCodec ?? defaultCodec;
  const version = options.version ?? "1.0.0";

  fs.mkdirSync(filesDir, { recursive: true });

  let state: DesktopState = createInitialState();
  if (fs.existsSync(statePath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(statePath, "utf8")) as Partial<DesktopState>;
      const initial = createInitialState();
      state = {
        ...initial,
        ...parsed,
        profile: { ...initial.profile, ...(parsed.profile ?? {}) },
        chat_settings: { ...DEFAULT_CHAT_SETTINGS, ...(parsed.chat_settings ?? {}) },
        workspaces: Array.isArray(parsed.workspaces) && parsed.workspaces.length > 0 ? parsed.workspaces : initial.workspaces,
        sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
        messages: parsed.messages && typeof parsed.messages === "object" ? parsed.messages : {},
        providers: Array.isArray(parsed.providers) ? parsed.providers : [],
        models: Array.isArray(parsed.models) ? parsed.models : [],
        files: Array.isArray(parsed.files) ? parsed.files : [],
        usage_records: Array.isArray(parsed.usage_records) ? parsed.usage_records : [],
        shares: Array.isArray(parsed.shares) ? parsed.shares : [],
      };
    } catch (error) {
      console.error("[desktop] Failed to load state.json, starting fresh:", error);
    }
  }

  const saveState = () => {
    const tmpPath = `${statePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), "utf8");
    fs.renameSync(tmpPath, statePath);
  };
  saveState();

  const uploadSessions = new Map<string, UploadSession>();
  const jobs = new Map<string, StreamJob>();
  const latestJobBySession = new Map<string, string>();
  let serverOrigin = "";

  const toPublicFileUrl = (fileId: string): string =>
    `${serverOrigin}/api/files/${encodeURIComponent(fileId)}?token=${encodeURIComponent(options.authToken)}`;

  const getPublicProfile = (): UserProfile => {
    const avatarFile = state.profile.avatar_key
      ? state.files.find((f) => f.id === state.profile.avatar_key || f.rel_path === state.profile.avatar_key)
      : null;
    return {
      ...state.profile,
      avatar_url: avatarFile ? toPublicFileUrl(avatarFile.id) : null,
    };
  };

  const getPublicProviders = (): AiProvider[] =>
    state.providers.map((p) => ({
      id: p.id,
      name: p.name,
      endpoint: p.endpoint,
      protocol: p.protocol || "auto",
      api_key_masked: p.api_key_masked,
      is_built_in: false,
      owner_id: "desktop-user",
      owner_email: state.profile.username || "老师",
      visibility: p.visibility || "private",
      created_at: p.created_at,
      updated_at: p.updated_at,
    }));

  const getPublicAiModels = (): AiModel[] =>
    state.models.map((m) => {
      const provider = state.providers.find((p) => p.id === m.provider_id);
      return {
        ...m,
        provider_name: provider?.name || m.provider_name || "自定义提供商",
      };
    });

  const getModelOptions = (): ModelOption[] =>
    getPublicAiModels()
      .filter((m) => m.is_active)
      .map((m) => ({
        id: m.id,
        model_id: m.model_id,
        name: `[${m.provider_name || "自定义"}] ${m.name}`,
        pricing: {
          input_usd_per_million: m.input_usd_per_million,
          output_usd_per_million: m.output_usd_per_million,
        },
      }));

  const resolveModelAndProvider = (
    requestedModelId: string,
  ): { provider: StoredProvider; model: AiModel; apiKey: string } | null => {
    const activeModels = state.models.filter((m) => m.is_active);
    const chosen =
      activeModels.find((m) => m.id === requestedModelId || m.model_id === requestedModelId) ||
      activeModels[0] ||
      state.models[0];
    if (!chosen) return null;
    const provider = state.providers.find((p) => p.id === chosen.provider_id);
    if (!provider) return null;
    const apiKey = sanitizeApiKey(codec.decrypt(provider.api_key_enc));
    return { provider, model: chosen, apiKey };
  };

  const buildGenericMessages = (
    sessionMessages: Message[],
    persona: ChatPersona | undefined,
  ): { messages: GenericChatMessage[]; hasPdf: boolean } => {
    const systemPrompt = buildSystemPrompt(persona, state.system_prompt_timezone, state.profile.username);
    const result: GenericChatMessage[] = [{ role: "system", content: systemPrompt }];
    let hasPdf = false;

    for (const msg of sessionMessages) {
      if (msg.role === "system") continue;
      if (msg.role === "assistant") {
        result.push({ role: "assistant", content: msg.content });
        continue;
      }

      const attachments = msg.attachments ?? [];
      if (attachments.length === 0) {
        result.push({ role: "user", content: msg.content });
        continue;
      }

      const parts: GenericMessageContentPart[] = [];
      let textPrefix = "";

      for (const att of attachments) {
        const stored = state.files.find((f) => f.id === att.id);
        if (!stored) continue;
        const fullPath = path.join(filesDir, stored.rel_path);
        if (!fs.existsSync(fullPath)) continue;

        try {
          const buf = fs.readFileSync(fullPath);
          const mime = stored.mime_type || att.mime_type || "application/octet-stream";

          if (state.chat_settings.text_file_extraction_mode === "xml" && isTextLikeFile(mime, stored.file_name)) {
            const textBody = buf.toString("utf8").slice(0, 120_000);
            textPrefix += `<attachment name="${stored.file_name.replace(/"/g, "'")}">\n${textBody}\n</attachment>\n\n`;
          } else if (mime.startsWith("image/")) {
            parts.push({
              type: "image_url",
              image_url: { url: `data:${mime};base64,${buf.toString("base64")}` },
            });
          } else if (mime === "application/pdf") {
            hasPdf = true;
            parts.push({
              type: "file",
              file: {
                filename: stored.file_name,
                file_data: `data:application/pdf;base64,${buf.toString("base64")}`,
              },
            });
          } else if (mime.startsWith("audio/")) {
            const fmt = mime.includes("wav") ? "wav" : mime.includes("ogg") ? "ogg" : "mp3";
            parts.push({
              type: "input_audio",
              input_audio: { data: buf.toString("base64"), format: fmt },
            });
          } else {
            parts.push({
              type: "file",
              file: {
                filename: stored.file_name,
                file_data: `data:${mime};base64,${buf.toString("base64")}`,
              },
            });
          }
        } catch (err) {
          console.warn("[desktop] Failed reading attachment", stored.file_name, err);
        }
      }

      const fullText = `${textPrefix}${msg.content || ""}`.trim();
      if (parts.length === 0) {
        result.push({ role: "user", content: fullText });
      } else {
        if (fullText) {
          parts.unshift({ type: "text", text: fullText });
        }
        result.push({ role: "user", content: parts });
      }
    }

    return { messages: result, hasPdf };
  };

  const emitJobEvent = (
    job: StreamJob,
    type: StreamEventRecord["type"],
    payload: Record<string, unknown>,
  ) => {
    const ev: StreamEventRecord = {
      sequence: job.events.length + 1,
      type,
      user_message_id: job.user_message_id,
      payload,
    };
    job.events.push(ev);
    job.updated_at = Date.now();
    for (const sub of job.subscribers) {
      try {
        sub(ev);
      } catch {
        /* ignore dead subscriber */
      }
    }
  };

  const autoTitleInBackground = async (sessionId: string) => {
    try {
      const session = state.sessions.find((s) => s.id === sessionId);
      if (!session) return;
      const msgs = (state.messages[sessionId] ?? []).filter((m) => m.role === "user" || m.role === "assistant").slice(0, 4);
      if (msgs.length === 0) return;

      const resolved = resolveModelAndProvider(state.title_model || state.selected_model);
      if (!resolved) return;

      const protocol = resolveProviderProtocol(resolved.provider.endpoint, resolved.provider.protocol);
      const modelName = normalizeModelForProvider(resolved.provider.endpoint, protocol, resolved.model.model_id);
      const url = resolveChatEndpointUrl(resolved.provider.endpoint, protocol, modelName, false);
      const headers = buildUpstreamHeaders(resolved.provider.endpoint, protocol, resolved.apiKey);
      const userSnippet = msgs.find((m) => m.role === "user")?.content.slice(0, 320) || "";
      const assistantSnippet = msgs.find((m) => m.role === "assistant")?.content.slice(0, 320) || "";
      const body = buildTitleRequestBody(resolved.provider.endpoint, protocol, modelName, userSnippet, assistantSnippet);

      const res = await fetch(url, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) return;
      const json = (await res.json()) as Record<string, unknown>;
      const rawTitle = extractNonStreamCompletion(protocol, json, modelName).text.trim();
      const cleanTitle = rawTitle.replace(/^["'「『【]+|["'」』】]+$/g, "").replace(/\s+/g, " ").slice(0, 48);
      if (cleanTitle) {
        session.title = cleanTitle;
        saveState();
      }
    } catch {
      /* optional auto-title failure is non-fatal */
    }
  };

  const runChatJob = async (
    job: StreamJob,
    sessionId: string,
    requestedModel: string,
    persona: ChatPersona | undefined,
    maxOutputTokensOverride: number | null,
    shouldAutoTitle: boolean,
  ) => {
    const resolved = resolveModelAndProvider(requestedModel || state.selected_model);
    if (!resolved) {
      const hint =
        persona === "plana"
          ? "老师，本地尚未配置可用的大模型 API 密钥或自定义模型。\n\n请点击底部或右上角 **「设置 → API 与厂商」**，任选主流厂商预设（支持 OpenRouter / OpenAI / Anthropic / Gemini / DeepSeek / 通义千问 / 智谱 / Kimi / Ollama 等），填入 API Key 后添加一个模型即可开始对话。"
          : "老师！这边还没找到配置好的大模型密钥或模型哦～\n\n请先点开 **「设置 → API 与厂商」**，选一个你常用的厂商预设（支持 OpenRouter / OpenAI / Claude / Gemini / DeepSeek / 通义千问 / 智谱 / Kimi / 本地 Ollama 等），填好 API Key 并添加模型，阿罗娜就能马上开始工作啦！";
      emitJobEvent(job, "content_delta", { content_delta: hint });
      const assistantMsg: Message = {
        id: crypto.randomUUID(),
        session_id: sessionId,
        role: "assistant",
        content: hint,
        attachments: [],
        created_at: Date.now(),
        model: null,
        persona: persona ?? "default",
        reasoning_summary: null,
      };
      state.messages[sessionId] = [...(state.messages[sessionId] ?? []), assistantMsg];
      saveState();
      job.state = "completed";
      emitJobEvent(job, "job_completed", { message_id: assistantMsg.id });
      return;
    }

    const { provider, model, apiKey } = resolved;
    const protocol = resolveProviderProtocol(provider.endpoint, provider.protocol);
    const upstreamModel = normalizeModelForProvider(provider.endpoint, protocol, model.model_id);
    const url = resolveChatEndpointUrl(provider.endpoint, protocol, upstreamModel, true);
    const headers = buildUpstreamHeaders(provider.endpoint, protocol, apiKey);

    const sessionMessages = state.messages[sessionId] ?? [];
    const { messages: genericMessages, hasPdf } = buildGenericMessages(sessionMessages, persona);

    const body = buildChatRequestBody({
      endpoint: provider.endpoint,
      protocol,
      modelName: upstreamModel,
      messages: genericMessages,
      stream: true,
      maxOutputTokens: maxOutputTokensOverride ?? state.chat_settings.max_output_tokens,
      disableMaxOutputTokens: state.chat_settings.disable_max_output_tokens,
      reasoningEffort: state.chat_settings.reasoning_effort,
      excludeReasoning: false,
      serviceTier: state.chat_settings.service_tier,
      hasPdfAttachment: hasPdf,
    });

    let fullContent = "";
    const thinkingFilter = new ThinkingStreamFilter(thinkingPrefixModeForEndpoint(provider.endpoint, protocol));

    try {
      const response = await fetch(url, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal: job.abortController.signal,
      });

      if (!response.ok) {
        const errText = await response.text().catch(() => "");
        let detail = errText.slice(0, 600);
        try {
          const parsed = JSON.parse(errText) as { error?: { message?: string } | string; message?: string };
          if (typeof parsed.error === "string") detail = parsed.error;
          else if (parsed.error?.message) detail = parsed.error.message;
          else if (parsed.message) detail = parsed.message;
        } catch {
          /* plain text error */
        }
        throw new Error(`上游模型接口返回 HTTP ${response.status}（${provider.name} / ${protocol}）：${detail || response.statusText}`);
      }

      const contentType = (response.headers.get("content-type") || "").toLowerCase();
      let usagePrompt = 0;
      let usageCompletion = 0;
      let usageTotal = 0;
      let usageCostOverride: number | null = null;

      if (contentType.includes("application/json") && !contentType.includes("text/event-stream")) {
        const json = (await response.json()) as Record<string, unknown>;
        const nonStream = extractNonStreamCompletion(protocol, json, upstreamModel);
        fullContent = stripThinkingContent(nonStream.text);
        if (nonStream.usage) {
          if (typeof nonStream.usage.prompt_tokens === "number") usagePrompt = nonStream.usage.prompt_tokens;
          if (typeof nonStream.usage.completion_tokens === "number") usageCompletion = nonStream.usage.completion_tokens;
          if (typeof nonStream.usage.total_tokens === "number") usageTotal = nonStream.usage.total_tokens;
          if (typeof nonStream.usage.cost === "number") usageCostOverride = nonStream.usage.cost;
        }
        if (fullContent) {
          emitJobEvent(job, "content_delta", { content_delta: fullContent });
        }
      } else if (response.body) {
        const parser = new UnifiedSseParser(protocol);
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let sseBuffer = "";

        const handleSseBlock = (rawBlock: string) => {
          const dataLines: string[] = [];
          for (const line of rawBlock.split(/\r?\n/)) {
            if (!line.startsWith("data:")) continue;
            const value = line.slice(5);
            dataLines.push(value.startsWith(" ") ? value.slice(1) : value);
          }
          const joined = dataLines.join("\n").trim();
          if (!joined || joined === "[DONE]") return;
          let parsed: unknown;
          try {
            parsed = JSON.parse(joined);
          } catch {
            return;
          }
          const ev = parser.parseJsonPayload(parsed);
          // Strictly suppress ALL reasoning/thinking fields & open-source <think> blocks
          if (ev.contentDelta) {
            const visible = thinkingFilter.push(ev.contentDelta);
            if (visible) {
              fullContent += visible;
              emitJobEvent(job, "content_delta", { content_delta: visible });
            }
          }
          if (ev.error) {
            throw new Error(ev.error);
          }
        };

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          sseBuffer += decoder.decode(value, { stream: true });
          while (true) {
            const match = /\r?\n\r?\n/.exec(sseBuffer);
            if (!match || match.index === undefined) break;
            const block = sseBuffer.slice(0, match.index);
            sseBuffer = sseBuffer.slice(match.index + match[0].length);
            handleSseBlock(block);
          }
        }
        sseBuffer += decoder.decode();
        if (sseBuffer.trim()) {
          handleSseBlock(sseBuffer);
        }
        const trailingVisible = thinkingFilter.flush();
        if (trailingVisible) {
          fullContent += trailingVisible;
          emitJobEvent(job, "content_delta", { content_delta: trailingVisible });
        }

        const parsedUsage = parser.getUsage();
        if (parsedUsage) {
          if (typeof parsedUsage.prompt_tokens === "number") usagePrompt = parsedUsage.prompt_tokens;
          if (typeof parsedUsage.completion_tokens === "number") usageCompletion = parsedUsage.completion_tokens;
          if (typeof parsedUsage.total_tokens === "number") usageTotal = parsedUsage.total_tokens;
          if (typeof parsedUsage.cost === "number") usageCostOverride = parsedUsage.cost;
        }
      }

      fullContent = stripThinkingContent(fullContent);
      if (!fullContent.trim()) {
        fullContent = "（模型未返回正文内容。）";
        emitJobEvent(job, "content_delta", { content_delta: fullContent });
      }

      const finalTotal = usageTotal || usagePrompt + usageCompletion;
      const estimatedCost =
        usageCostOverride !== null
          ? usageCostOverride
          : (usagePrompt / 1_000_000) * (model.input_usd_per_million || 0) +
            (usageCompletion / 1_000_000) * (model.output_usd_per_million || 0);

      const assistantMsg: Message = {
        id: crypto.randomUUID(),
        session_id: sessionId,
        role: "assistant",
        content: fullContent,
        attachments: [],
        created_at: Date.now(),
        model: `${provider.name} / ${model.model_id}`,
        persona: persona ?? "default",
        reasoning_summary: null,
      };
      state.messages[sessionId] = [...(state.messages[sessionId] ?? []), assistantMsg];

      if (finalTotal > 0 || fullContent.length > 0) {
        state.usage_records.push({
          id: crypto.randomUUID(),
          session_id: sessionId,
          model: model.model_id,
          prompt_tokens: usagePrompt,
          completion_tokens: usageCompletion,
          total_tokens: finalTotal,
          cost_usd: Number(estimatedCost.toFixed(8)),
          date_utc: getCurrentUtcDate(),
          created_at: Date.now(),
        });
      }
      saveState();

      job.state = "completed";
      emitJobEvent(job, "job_completed", { message_id: assistantMsg.id });

      if (shouldAutoTitle) {
        void autoTitleInBackground(sessionId);
      }
    } catch (error) {
      if (job.abortController.signal.aborted) {
        if (fullContent.trim()) {
          const partialMsg: Message = {
            id: crypto.randomUUID(),
            session_id: sessionId,
            role: "assistant",
            content: fullContent,
            attachments: [],
            created_at: Date.now(),
            model: `${provider.name} / ${model.model_id}`,
            persona: persona ?? "default",
            reasoning_summary: null,
          };
          state.messages[sessionId] = [...(state.messages[sessionId] ?? []), partialMsg];
          saveState();
        }
        job.state = "cancelled";
        emitJobEvent(job, "job_completed", { cancelled: true });
        return;
      }
      const message = error instanceof Error ? error.message : "调用模型失败。";
      job.state = "failed";
      emitJobEvent(job, "job_failed", { error: message });
    }
  };

  const checkAuth = (req: http.IncomingMessage, urlObj: URL): boolean => {
    const authHeader = req.headers.authorization || "";
    if (authHeader === `Bearer ${options.authToken}`) return true;
    const queryToken = urlObj.searchParams.get("token");
    if (queryToken && queryToken === options.authToken) return true;
    return false;
  };

  const serveStaticFile = (res: http.ServerResponse, pathname: string) => {
    const normalizedPath = pathname === "/" ? "/index.html" : pathname;
    const safeRel = path.normalize(decodeURIComponent(normalizedPath)).replace(/^(\.\.[/\\])+/, "");
    let filePath = path.join(frontendDir, safeRel);
    if (!filePath.startsWith(frontendDir)) {
      res.writeHead(403);
      res.end("Forbidden");
      return;
    }
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      filePath = path.join(frontendDir, "index.html");
    }
    if (!fs.existsSync(filePath)) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Frontend bundle not found. Run npm run build:frontend first.");
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      "Content-Type": MIME_BY_EXT[ext] || "application/octet-stream",
      "Cache-Control": ext === ".html" ? "no-cache" : "public, max-age=3600",
    });
    fs.createReadStream(filePath).pipe(res);
  };

  const handleRequest = async (req: http.IncomingMessage, res: http.ServerResponse) => {
    const urlObj = new URL(req.url || "/", `http://${req.headers.host || "127.0.0.1"}`);
    const pathname = urlObj.pathname;
    const method = (req.method || "GET").toUpperCase();

    // CORS headers for loopback dev
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
    if (method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }

    // Health endpoint (no auth required)
    if (pathname === "/api/health" && method === "GET") {
      sendJson(res, 200, { status: "ok", mode: "desktop", version });
      return;
    }

    // Public read-only share viewer
    const shareViewMatch = /^\/api\/share\/([^/]+)$/.exec(pathname);
    if (shareViewMatch && method === "GET") {
      const shareToken = decodeURIComponent(shareViewMatch[1]);
      const share = state.shares.find((s) => s.token === shareToken);
      if (!share || (share.expires_at && Date.now() > share.expires_at)) {
        sendJson(res, 404, { error: "分享链接不存在或已过期。" });
        return;
      }
      const session = state.sessions.find((s) => s.id === share.session_id);
      const msgs = (state.messages[share.session_id] ?? []).map((m) => ({
        ...m,
        attachments: share.allow_attachments ? m.attachments ?? [] : [],
      }));
      sendJson(res, 200, {
        title: session?.title || "分享的对话",
        messages: msgs,
        allow_attachments: share.allow_attachments,
        theme: share.theme || "ethereal-light",
        created_at: share.created_at,
      });
      return;
    }

    // Non-API paths -> serve built BA Next frontend SPA
    if (!pathname.startsWith("/api/")) {
      serveStaticFile(res, pathname);
      return;
    }

    // Require desktop Bearer token for all /api/* routes
    if (!checkAuth(req, urlObj)) {
      sendJson(res, 401, { error: "Unauthorized desktop session." });
      return;
    }

    try {
      // File serving (/api/files/:id)
      const fileMatch = /^\/api\/files\/([^/]+)$/.exec(pathname);
      if (fileMatch && method === "GET") {
        const fileId = decodeURIComponent(fileMatch[1]);
        const entry = state.files.find((f) => f.id === fileId);
        if (!entry) {
          sendJson(res, 404, { error: "文件不存在。" });
          return;
        }
        const fullPath = path.join(filesDir, entry.rel_path);
        if (!fs.existsSync(fullPath)) {
          sendJson(res, 404, { error: "本地文件已丢失。" });
          return;
        }
        res.writeHead(200, {
          "Content-Type": entry.mime_type || "application/octet-stream",
          "Cache-Control": "private, max-age=3600",
        });
        fs.createReadStream(fullPath).pipe(res);
        return;
      }

      // Auth / Bootstrap (/api/auth/me)
      if (pathname === "/api/auth/me" && method === "GET") {
        const modelOptions = getModelOptions();
        if (!state.selected_model && modelOptions.length > 0) {
          state.selected_model = modelOptions[0].id;
        }
        if (!state.title_model && modelOptions.length > 0) {
          state.title_model = state.selected_model || modelOptions[0].id;
        }
        sendJson(res, 200, {
          method: "password",
          is_admin: true,
          can_manage_ai: true,
          can_view_all_users: false,
          limits_enabled: false,
          limits: null,
          profile: getPublicProfile(),
          selected_model: state.selected_model,
          title_model: state.title_model,
          chat_settings: state.chat_settings,
          log_level: state.log_level,
          system_prompt_timezone: state.system_prompt_timezone,
          show_archived_sessions: state.show_archived_sessions,
          active_workspace_id: state.active_workspace_id,
          api_call_mode: state.api_call_mode,
          backend_build_hash: `desktop-${version}`,
          backend_build_time: new Date().toISOString(),
          instance_id: "desktop-user",
          schema_version: state.schema_version,
        });
        return;
      }

      if (pathname === "/api/auth/passkeys" && method === "GET") {
        sendJson(res, 200, { passkeys: [] });
        return;
      }

      // Profile
      if (pathname === "/api/profile" && method === "GET") {
        sendJson(res, 200, { profile: getPublicProfile() });
        return;
      }
      if (pathname === "/api/profile" && method === "PUT") {
        const body = await readJsonBody<Partial<UserProfile>>(req);
        state.profile = {
          ...state.profile,
          ...(typeof body.username === "string" ? { username: body.username.slice(0, 40) } : {}),
          ...(body.avatar_key !== undefined ? { avatar_key: body.avatar_key } : {}),
          ...(typeof body.dynamic_background === "boolean" ? { dynamic_background: body.dynamic_background } : {}),
          ...(body.theme === "standard" || body.theme === "ethereal-light" || body.theme === "ethereal-dark"
            ? { theme: body.theme }
            : {}),
          ...(body.ui_mode === "interactive" || body.ui_mode === "classic"
            ? { ui_mode: body.ui_mode }
            : {}),
          ...(body.arona_bubble_style === "none" || body.arona_bubble_style === "border"
            ? { arona_bubble_style: body.arona_bubble_style }
            : {}),
          ...(body.ethereal_streaming_style === "typewriter" || body.ethereal_streaming_style === "buffered"
            ? { ethereal_streaming_style: body.ethereal_streaming_style }
            : {}),
          ...(body.send_shortcut === "ctrl_enter" || body.send_shortcut === "enter"
            ? { send_shortcut: body.send_shortcut }
            : {}),
          ...(typeof body.conversation_library_enabled === "boolean"
            ? { conversation_library_enabled: body.conversation_library_enabled }
            : {}),
          ...(typeof body.persona_idle_actions_enabled === "boolean"
            ? { persona_idle_actions_enabled: body.persona_idle_actions_enabled }
            : {}),
          updated_at: Date.now(),
        };
        saveState();
        sendJson(res, 200, { profile: getPublicProfile() });
        return;
      }

      // Models & Settings
      if (pathname === "/api/models" && method === "GET") {
        const modelOptions = getModelOptions();
        if (!modelOptions.some((m) => m.id === state.selected_model)) {
          state.selected_model = modelOptions[0]?.id || "";
        }
        if (!modelOptions.some((m) => m.id === state.title_model)) {
          state.title_model = state.selected_model;
        }
        sendJson(res, 200, {
          models: modelOptions,
          selected_model: state.selected_model,
          title_model: state.title_model,
          chat_settings: state.chat_settings,
          log_level: state.log_level,
          system_prompt_timezone: state.system_prompt_timezone,
          show_archived_sessions: state.show_archived_sessions,
          active_workspace_id: state.active_workspace_id,
          api_call_mode: state.api_call_mode,
          backend_build_hash: `desktop-${version}`,
          backend_build_time: new Date().toISOString(),
          instance_id: "desktop-user",
          schema_version: state.schema_version,
        });
        return;
      }

      if (pathname === "/api/settings/model" && method === "PUT") {
        const body = await readJsonBody<{ model?: string }>(req);
        state.selected_model = (body.model || "").trim();
        saveState();
        sendJson(res, 200, { selected_model: state.selected_model });
        return;
      }

      if (pathname === "/api/settings/title-model" && method === "PUT") {
        const body = await readJsonBody<{ model?: string }>(req);
        state.title_model = (body.model || "").trim();
        saveState();
        sendJson(res, 200, { title_model: state.title_model });
        return;
      }

      if (pathname === "/api/settings/chat" && method === "PUT") {
        const body = await readJsonBody<Partial<ChatGenerationSettings>>(req);
        state.chat_settings = { ...state.chat_settings, ...body };
        saveState();
        sendJson(res, 200, { chat_settings: state.chat_settings });
        return;
      }

      if (pathname === "/api/settings/log-level" && method === "PUT") {
        const body = await readJsonBody<{ log_level?: LogLevel }>(req);
        state.log_level = body.log_level === "TRACE" ? "TRACE" : "INFO";
        saveState();
        sendJson(res, 200, { log_level: state.log_level });
        return;
      }

      if (pathname === "/api/settings/system-prompt-timezone" && method === "PUT") {
        const body = await readJsonBody<{ timezone?: string }>(req);
        state.system_prompt_timezone = (body.timezone || "Asia/Shanghai").trim();
        saveState();
        sendJson(res, 200, { system_prompt_timezone: state.system_prompt_timezone });
        return;
      }

      if (pathname === "/api/settings/show-archived-sessions" && method === "PUT") {
        const body = await readJsonBody<{ show_archived_sessions?: boolean }>(req);
        state.show_archived_sessions = Boolean(body.show_archived_sessions);
        saveState();
        sendJson(res, 200, { show_archived_sessions: state.show_archived_sessions });
        return;
      }

      if (pathname === "/api/settings/api-call-mode" && method === "PUT") {
        const body = await readJsonBody<{ api_call_mode?: "sdk" | "fetch" }>(req);
        state.api_call_mode = body.api_call_mode === "sdk" ? "sdk" : "fetch";
        saveState();
        sendJson(res, 200, { api_call_mode: state.api_call_mode });
        return;
      }

      if (pathname === "/api/settings/usage/sync" && method === "PUT") {
        sendJson(res, 200, { profile: getPublicProfile() });
        return;
      }

      // AI Providers
      if (pathname === "/api/settings/ai-providers" && method === "GET") {
        sendJson(res, 200, { providers: getPublicProviders(), encryption_key_ready: true });
        return;
      }

      if (pathname === "/api/settings/ai-providers" && method === "POST") {
        const body = await readJsonBody<{
          name?: string;
          endpoint?: string;
          api_key?: string;
          protocol?: AiProviderProtocol;
          visibility?: string;
        }>(req);
        const name = (body.name || "").trim();
        const endpoint = (body.endpoint || "").trim();
        const apiKey = sanitizeApiKey(body.api_key || "");
        if (!name || !endpoint) {
          sendJson(res, 400, { error: "请填写提供商名称和接口地址。" });
          return;
        }
        try {
          const parsedUrl = new URL(endpoint);
          if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
            throw new Error("invalid protocol");
          }
        } catch {
          sendJson(res, 400, { error: "接口地址格式无效，请填写以 http:// 或 https:// 开头的完整 URL。" });
          return;
        }
        const now = Date.now();
        const provider: StoredProvider = {
          id: crypto.randomUUID(),
          name,
          endpoint,
          protocol: normalizeProviderProtocol(body.protocol),
          api_key_enc: codec.encrypt(apiKey),
          api_key_masked: maskApiKey(apiKey),
          visibility: body.visibility === "global" ? "global" : "private",
          created_at: now,
          updated_at: now,
        };
        state.providers.push(provider);
        saveState();
        sendJson(res, 200, { success: true, id: provider.id });
        return;
      }

      const providerMatch = /^\/api\/settings\/ai-providers\/([^/]+)$/.exec(pathname);
      if (providerMatch && providerMatch[1] !== "test") {
        const providerId = decodeURIComponent(providerMatch[1]);
        if (method === "PUT") {
          const idx = state.providers.findIndex((p) => p.id === providerId);
          if (idx < 0) {
            sendJson(res, 404, { error: "未找到该提供商。" });
            return;
          }
          const body = await readJsonBody<{
            name?: string;
            endpoint?: string;
            api_key?: string;
            protocol?: AiProviderProtocol;
            visibility?: string;
          }>(req);
          const current = state.providers[idx];
          const nextKey = body.api_key !== undefined && body.api_key.trim() ? sanitizeApiKey(body.api_key) : null;
          state.providers[idx] = {
            ...current,
            ...(body.name?.trim() ? { name: body.name.trim() } : {}),
            ...(body.endpoint?.trim() ? { endpoint: body.endpoint.trim() } : {}),
            ...(body.protocol ? { protocol: normalizeProviderProtocol(body.protocol) } : {}),
            ...(body.visibility ? { visibility: body.visibility === "global" ? "global" : "private" } : {}),
            ...(nextKey !== null ? { api_key_enc: codec.encrypt(nextKey), api_key_masked: maskApiKey(nextKey) } : {}),
            updated_at: Date.now(),
          };
          saveState();
          sendJson(res, 200, { success: true });
          return;
        }
        if (method === "DELETE") {
          if (state.models.some((m) => m.provider_id === providerId)) {
            sendJson(res, 400, { error: "请先删除该提供商下的所有自定义模型。" });
            return;
          }
          state.providers = state.providers.filter((p) => p.id !== providerId);
          saveState();
          sendJson(res, 200, { success: true });
          return;
        }
      }

      // Test AI Provider connection (supports loopback Ollama/LM Studio as well as all cloud providers!)
      if (pathname === "/api/settings/ai-providers/test" && method === "POST") {
        const body = await readJsonBody<{
          provider_id?: string;
          endpoint?: string;
          api_key?: string;
          protocol?: AiProviderProtocol;
        }>(req);
        let endpoint = (body.endpoint || "").trim();
        let apiKey = sanitizeApiKey(body.api_key || "");
        let declaredProtocol = normalizeProviderProtocol(body.protocol);

        if (body.provider_id) {
          const existing = state.providers.find((p) => p.id === body.provider_id);
          if (!existing) {
            sendJson(res, 404, { error: "未找到该提供商。" });
            return;
          }
          endpoint = existing.endpoint;
          apiKey = sanitizeApiKey(codec.decrypt(existing.api_key_enc));
          declaredProtocol = existing.protocol || "auto";
        }

        if (!endpoint) {
          sendJson(res, 400, { error: "请先填写接口地址。" });
          return;
        }

        const protocol = resolveProviderProtocol(endpoint, declaredProtocol);
        const modelsUrl = resolveModelsEndpointUrl(endpoint, protocol);
        const headers = buildUpstreamHeaders(endpoint, protocol, apiKey);
        const started = Date.now();

        if (!modelsUrl) {
          const result: ProviderTestResult = {
            ok: true,
            protocol,
            resolved_endpoint: endpoint,
            latency_ms: Date.now() - started,
            note: "该协议不支持自动枚举 /models，格式校验已通过，请直接添加部署模型名发起对话。",
          };
          sendJson(res, 200, result);
          return;
        }

        try {
          const upstream = await fetch(modelsUrl, {
            method: "GET",
            headers,
            signal: AbortSignal.timeout(15_000),
          });
          const latency = Date.now() - started;
          const text = await upstream.text();

          if (!upstream.ok) {
            let errMsg = text.slice(0, 300);
            try {
              const j = JSON.parse(text) as { error?: { message?: string } | string; message?: string };
              errMsg = typeof j.error === "string" ? j.error : j.error?.message || j.message || errMsg;
            } catch {
              /* ignore */
            }
            const result: ProviderTestResult = {
              ok: false,
              protocol,
              resolved_endpoint: modelsUrl,
              status: upstream.status,
              latency_ms: latency,
              error: `HTTP ${upstream.status}: ${errMsg || upstream.statusText}`,
            };
            sendJson(res, 200, result);
            return;
          }

          let parsedModels: Array<{ id: string; name: string }> = [];
          try {
            const payload = JSON.parse(text);
            parsedModels = parseUpstreamModelsPayload(protocol, payload).map((m) => ({ id: m.id, name: m.name }));
          } catch {
            /* non-json ok */
          }

          const result: ProviderTestResult = {
            ok: true,
            protocol,
            resolved_endpoint: modelsUrl,
            status: upstream.status,
            latency_ms: latency,
            model_count: parsedModels.length,
            models: parsedModels.slice(0, 80),
          };
          sendJson(res, 200, result);
        } catch (err) {
          const result: ProviderTestResult = {
            ok: false,
            protocol,
            resolved_endpoint: modelsUrl,
            latency_ms: Date.now() - started,
            error: err instanceof Error ? err.message : "网络连接失败。",
          };
          sendJson(res, 200, result);
        }
        return;
      }

      // AI Models CRUD
      if (pathname === "/api/settings/ai-models" && method === "GET") {
        sendJson(res, 200, { models: getPublicAiModels() });
        return;
      }

      if (pathname === "/api/settings/ai-models" && method === "POST") {
        const body = await readJsonBody<{
          provider_id?: string;
          model_id?: string;
          name?: string;
          input_usd_per_million?: number;
          output_usd_per_million?: number;
        }>(req);
        const provider = state.providers.find((p) => p.id === body.provider_id);
        const modelId = (body.model_id || "").trim();
        const name = (body.name || "").trim();
        if (!provider || !modelId || !name) {
          sendJson(res, 400, { error: "请选择提供商并填写模型 ID 与显示名称。" });
          return;
        }
        const now = Date.now();
        const created: AiModel = {
          id: crypto.randomUUID(),
          provider_id: provider.id,
          model_id: modelId,
          name,
          input_usd_per_million: Number(body.input_usd_per_million) || 0,
          output_usd_per_million: Number(body.output_usd_per_million) || 0,
          is_active: true,
          created_at: now,
          updated_at: now,
          provider_name: provider.name,
        };
        state.models.push(created);
        if (!state.selected_model) state.selected_model = created.id;
        if (!state.title_model) state.title_model = created.id;
        saveState();
        sendJson(res, 200, { success: true, id: created.id });
        return;
      }

      if (pathname === "/api/settings/ai-models/upstream" && method === "GET") {
        const providerId = urlObj.searchParams.get("provider_id")?.trim();
        const provider = providerId
          ? state.providers.find((p) => p.id === providerId)
          : state.providers[0];
        if (!provider) {
          sendJson(res, 400, { error: "请先在上方添加并保存至少一个模型提供商。" });
          return;
        }
        const apiKey = sanitizeApiKey(codec.decrypt(provider.api_key_enc));
        const protocol = resolveProviderProtocol(provider.endpoint, provider.protocol);
        const modelsUrl = resolveModelsEndpointUrl(provider.endpoint, protocol);
        if (!modelsUrl) {
          sendJson(res, 200, { data: [] });
          return;
        }
        const headers = buildUpstreamHeaders(provider.endpoint, protocol, apiKey);
        const upstream = await fetch(modelsUrl, {
          method: "GET",
          headers,
          signal: AbortSignal.timeout(15_000),
        });
        if (!upstream.ok) {
          const text = await upstream.text().catch(() => "");
          sendJson(res, 502, { error: `拉取模型失败 (HTTP ${upstream.status}): ${text.slice(0, 200)}` });
          return;
        }
        const json = await upstream.json();
        const list = parseUpstreamModelsPayload(protocol, json);
        sendJson(res, 200, { data: list });
        return;
      }

      const modelMatch = /^\/api\/settings\/ai-models\/([^/]+)$/.exec(pathname);
      if (modelMatch) {
        const id = decodeURIComponent(modelMatch[1]);
        if (method === "PUT") {
          const idx = state.models.findIndex((m) => m.id === id);
          if (idx < 0) {
            sendJson(res, 404, { error: "未找到该模型。" });
            return;
          }
          const body = await readJsonBody<Partial<AiModel>>(req);
          state.models[idx] = { ...state.models[idx], ...body, updated_at: Date.now() };
          saveState();
          sendJson(res, 200, { success: true });
          return;
        }
        if (method === "DELETE") {
          state.models = state.models.filter((m) => m.id !== id);
          if (state.selected_model === id) {
            state.selected_model = state.models.find((m) => m.is_active)?.id || "";
          }
          if (state.title_model === id) {
            state.title_model = state.selected_model;
          }
          saveState();
          sendJson(res, 200, { success: true });
          return;
        }
      }

      // Admin users stub (single-user desktop mode)
      if (pathname === "/api/admin/users" && method === "GET") {
        const allUsage = computeUsageSummary(state.usage_records);
        sendJson(res, 200, {
          users: [
            {
              user_id: "desktop-user",
              username: state.profile.username || "老师",
              email: "本地桌面版单用户",
              is_admin: true,
              can_manage_ai: true,
              can_view_all_users: true,
              daily_budget_enabled: state.chat_settings.daily_budget_enabled,
              daily_budget_usd: state.chat_settings.daily_budget_usd,
              total_requests: allUsage.total_requests,
              total_tokens: allUsage.total_tokens,
              total_cost_usd: allUsage.total_cost_usd,
              total_self_added_requests: allUsage.total_requests,
              total_self_added_tokens: allUsage.total_tokens,
              total_self_added_cost_usd: allUsage.total_cost_usd,
            },
          ],
        });
        return;
      }

      // Workspaces
      if (pathname === "/api/workspaces" && method === "GET") {
        const includeArchived = urlObj.searchParams.get("include_archived") === "1";
        const list = includeArchived ? state.workspaces : state.workspaces.filter((w) => !w.archived_at);
        sendJson(res, 200, { workspaces: list, active_workspace_id: state.active_workspace_id });
        return;
      }
      if (pathname === "/api/workspaces" && method === "POST") {
        const body = await readJsonBody<{ name?: string }>(req);
        const name = (body.name || "").trim().slice(0, 60);
        if (!name) {
          sendJson(res, 400, { error: "工作区名称不能为空。" });
          return;
        }
        const now = Date.now();
        const ws: Workspace = { id: crypto.randomUUID(), name, archived_at: null, created_at: now, updated_at: now };
        state.workspaces.unshift(ws);
        saveState();
        sendJson(res, 200, { workspace: ws });
        return;
      }
      const wsArchiveMatch = /^\/api\/workspaces\/([^/]+)\/archive$/.exec(pathname);
      if (wsArchiveMatch && method === "PUT") {
        const wsId = decodeURIComponent(wsArchiveMatch[1]);
        const body = await readJsonBody<{ archived?: boolean }>(req);
        const ws = state.workspaces.find((w) => w.id === wsId);
        if (!ws) {
          sendJson(res, 404, { error: "未找到该工作区。" });
          return;
        }
        ws.archived_at = body.archived ? Date.now() : null;
        ws.updated_at = Date.now();
        saveState();
        sendJson(res, 200, { success: true });
        return;
      }
      const wsActivateMatch = /^\/api\/workspaces\/([^/]+)\/activate$/.exec(pathname);
      if (wsActivateMatch && method === "PUT") {
        const wsId = decodeURIComponent(wsActivateMatch[1]);
        if (!state.workspaces.some((w) => w.id === wsId && !w.archived_at)) {
          sendJson(res, 404, { error: "未找到可激活的工作区。" });
          return;
        }
        state.active_workspace_id = wsId;
        saveState();
        sendJson(res, 200, { success: true, active_workspace_id: wsId });
        return;
      }
      const wsRenameMatch = /^\/api\/workspaces\/([^/]+)$/.exec(pathname);
      if (wsRenameMatch && method === "PUT") {
        const wsId = decodeURIComponent(wsRenameMatch[1]);
        const body = await readJsonBody<{ name?: string }>(req);
        const ws = state.workspaces.find((w) => w.id === wsId);
        if (!ws || !body.name?.trim()) {
          sendJson(res, 400, { error: "无效的工作区或名称。" });
          return;
        }
        ws.name = body.name.trim().slice(0, 60);
        ws.updated_at = Date.now();
        saveState();
        sendJson(res, 200, { success: true });
        return;
      }

      // Sessions
      if (pathname === "/api/sessions" && method === "GET") {
        const includeArchived = urlObj.searchParams.get("include_archived") === "1";
        const limit = Math.min(200, Math.max(1, Number(urlObj.searchParams.get("limit") || 50)));
        const offset = Math.max(0, Number(urlObj.searchParams.get("offset") || 0));
        const filtered = state.sessions
          .filter((s) => s.workspace_id === state.active_workspace_id && (includeArchived || !s.archived_at))
          .sort((a, b) => {
            const aPin = a.pinned_at ? 1 : 0;
            const bPin = b.pinned_at ? 1 : 0;
            if (aPin !== bPin) return bPin - aPin;
            return b.created_at - a.created_at;
          });
        const page = filtered.slice(offset, offset + limit);
        sendJson(res, 200, { sessions: page, has_more: offset + page.length < filtered.length });
        return;
      }

      const sessionMsgsMatch = /^\/api\/sessions\/([^/]+)\/messages$/.exec(pathname);
      if (sessionMsgsMatch && method === "GET") {
        const sId = decodeURIComponent(sessionMsgsMatch[1]);
        const msgs = (state.messages[sId] ?? []).map((m) => ({
          ...m,
          attachments: (m.attachments ?? []).map((att) => ({
            ...att,
            url: state.files.some((f) => f.id === att.id) ? toPublicFileUrl(att.id) : att.url,
          })),
        }));
        sendJson(res, 200, { messages: msgs });
        return;
      }

      const sessionTitleMatch = /^\/api\/sessions\/([^/]+)\/title$/.exec(pathname);
      if (sessionTitleMatch && method === "PUT") {
        const sId = decodeURIComponent(sessionTitleMatch[1]);
        const body = await readJsonBody<{ title?: string }>(req);
        const session = state.sessions.find((s) => s.id === sId);
        if (!session || !body.title?.trim()) {
          sendJson(res, 400, { error: "无效的会话或标题。" });
          return;
        }
        session.title = body.title.trim().slice(0, 80);
        saveState();
        sendJson(res, 200, { success: true, title: session.title });
        return;
      }

      const sessionAutoTitleMatch = /^\/api\/sessions\/([^/]+)\/title\/auto$/.exec(pathname);
      if (sessionAutoTitleMatch && method === "POST") {
        const sId = decodeURIComponent(sessionAutoTitleMatch[1]);
        await autoTitleInBackground(sId);
        const session = state.sessions.find((s) => s.id === sId);
        sendJson(res, 200, { success: true, title: session?.title || "新对话" });
        return;
      }

      const sessionArchiveMatch = /^\/api\/sessions\/([^/]+)\/archive$/.exec(pathname);
      if (sessionArchiveMatch && method === "PUT") {
        const sId = decodeURIComponent(sessionArchiveMatch[1]);
        const body = await readJsonBody<{ archived?: boolean }>(req);
        const session = state.sessions.find((s) => s.id === sId);
        if (!session) {
          sendJson(res, 404, { error: "未找到该会话。" });
          return;
        }
        session.archived_at = body.archived ? Date.now() : null;
        saveState();
        sendJson(res, 200, { success: true });
        return;
      }

      const sessionPinMatch = /^\/api\/sessions\/([^/]+)\/pin$/.exec(pathname);
      if (sessionPinMatch && method === "PUT") {
        const sId = decodeURIComponent(sessionPinMatch[1]);
        const body = await readJsonBody<{ pinned?: boolean }>(req);
        const session = state.sessions.find((s) => s.id === sId);
        if (!session) {
          sendJson(res, 404, { error: "未找到该会话。" });
          return;
        }
        session.pinned_at = body.pinned ? Date.now() : null;
        saveState();
        sendJson(res, 200, { success: true });
        return;
      }

      // Fork session from a specific message (inclusive prefix copy, original session untouched)
      const sessionForkMatch = /^\/api\/sessions\/([^/]+)\/fork$/.exec(pathname);
      if (sessionForkMatch && method === "POST") {
        const sourceId = decodeURIComponent(sessionForkMatch[1]);
        const body = await readJsonBody<{ message_id?: string; title?: string }>(req);
        const targetMessageId = (body.message_id || "").trim();
        const sourceSession = state.sessions.find((s) => s.id === sourceId && s.workspace_id === state.active_workspace_id);
        if (!sourceSession) {
          sendJson(res, 404, { error: "未找到源会话。" });
          return;
        }
        const sourceMessages = state.messages[sourceId] ?? [];
        const targetIdx = targetMessageId
          ? sourceMessages.findIndex((m) => m.id === targetMessageId)
          : sourceMessages.length - 1;
        if (targetIdx < 0) {
          sendJson(res, 404, { error: "未找到指定的分支消息节点。" });
          return;
        }

        const now = Date.now();
        const forkedSessionId = crypto.randomUUID();
        const defaultTitle = `${(sourceSession.title || "新对话").replace(/\s*\(分支\)\s*$/, "")} (分支)`;
        const nextTitle = (body.title?.trim() || defaultTitle).slice(0, 60);
        const forkedSession: StoredSession = {
          id: forkedSessionId,
          workspace_id: sourceSession.workspace_id,
          title: nextTitle,
          created_at: now,
          archived_at: null,
          pinned_at: null,
          parent_session_id: sourceSession.id,
          forked_from_message_id: sourceMessages[targetIdx].id,
          forked_at: now,
        };
        const copiedMessages: Message[] = sourceMessages.slice(0, targetIdx + 1).map((msg, idx) => ({
          ...msg,
          id: crypto.randomUUID(),
          session_id: forkedSessionId,
          content: msg.role === "assistant" ? stripThinkingContent(msg.content || "") : msg.content,
          reasoning_summary: null,
          attachments: (msg.attachments ?? []).map((att) => ({ ...att })),
          created_at: Number.isFinite(Number(msg.created_at)) ? Number(msg.created_at) : now + idx,
        }));

        state.sessions.unshift(forkedSession);
        state.messages[forkedSessionId] = copiedMessages;
        saveState();

        const publicMessages = copiedMessages.map((m) => ({
          ...m,
          attachments: (m.attachments ?? []).map((att) => ({
            ...att,
            url: state.files.some((f) => f.id === att.id) ? toPublicFileUrl(att.id) : att.url,
          })),
        }));
        sendJson(res, 200, { session: forkedSession, messages: publicMessages });
        return;
      }

      // Promote BTW side-chat or imported messages into a brand-new standalone session
      if (pathname === "/api/sessions/import" && method === "POST") {
        const body = await readJsonBody<{
          title?: string;
          parent_session_id?: string | null;
          forked_from_message_id?: string | null;
          messages?: Array<{
            role?: "user" | "assistant";
            content?: string;
            persona?: ChatPersona | null;
            model?: string | null;
            created_at?: number;
          }>;
        }>(req);
        const rawMessages = Array.isArray(body.messages) ? body.messages : [];
        const validMessages = rawMessages.filter(
          (m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim().length > 0,
        );
        if (validMessages.length === 0) {
          sendJson(res, 400, { error: "没有可保存的消息内容。" });
          return;
        }
        const now = Date.now();
        const newSessionId = crypto.randomUUID();
        const firstUser = validMessages.find((m) => m.role === "user")?.content?.trim() || "侧聊对话";
        const newSession: StoredSession = {
          id: newSessionId,
          workspace_id: state.active_workspace_id,
          title: (body.title?.trim() || firstUser.slice(0, 40) || "侧聊对话").slice(0, 60),
          created_at: now,
          archived_at: null,
          pinned_at: null,
          parent_session_id: body.parent_session_id?.trim() || null,
          forked_from_message_id: body.forked_from_message_id?.trim() || null,
          forked_at: body.parent_session_id ? now : null,
        };
        const persistedMessages: Message[] = validMessages.map((m, idx) => ({
          id: crypto.randomUUID(),
          session_id: newSessionId,
          role: m.role as "user" | "assistant",
          content: m.role === "assistant" ? stripThinkingContent(m.content || "") : (m.content || "").trim(),
          attachments: [],
          created_at: Number.isFinite(Number(m.created_at)) ? Number(m.created_at) : now + idx,
          model: m.role === "assistant" ? (m.model ?? null) : null,
          persona: m.role === "assistant" ? (m.persona ?? null) : null,
          reasoning_summary: null,
        }));
        state.sessions.unshift(newSession);
        state.messages[newSessionId] = persistedMessages;
        saveState();
        sendJson(res, 200, { session: newSession, messages: persistedMessages });
        return;
      }

      // Shares (local read-only snapshots)
      const sessionSharesMatch = /^\/api\/sessions\/([^/]+)\/shares$/.exec(pathname);
      if (sessionSharesMatch) {
        const sId = decodeURIComponent(sessionSharesMatch[1]);
        if (method === "GET") {
          sendJson(res, 200, { shares: state.shares.filter((s) => s.session_id === sId) });
          return;
        }
        if (method === "POST") {
          const body = await readJsonBody<{ allow_attachments?: boolean; theme?: string; expires_in_seconds?: number | null }>(req);
          const now = Date.now();
          const share: ChatShare = {
            token: crypto.randomBytes(12).toString("hex"),
            session_id: sId,
            user_id: "desktop-user",
            allow_attachments: Boolean(body.allow_attachments),
            theme: body.theme || "ethereal-light",
            expires_at: body.expires_in_seconds ? now + body.expires_in_seconds * 1000 : null,
            created_at: now,
            updated_at: now,
          };
          state.shares.unshift(share);
          saveState();
          sendJson(res, 200, { share });
          return;
        }
      }
      const shareMutMatch = /^\/api\/shares\/([^/]+)$/.exec(pathname);
      if (shareMutMatch) {
        const tok = decodeURIComponent(shareMutMatch[1]);
        if (method === "PUT") {
          const body = await readJsonBody<{ allow_attachments?: boolean; theme?: string }>(req);
          const share = state.shares.find((s) => s.token === tok);
          if (share) {
            if (typeof body.allow_attachments === "boolean") share.allow_attachments = body.allow_attachments;
            if (body.theme) share.theme = body.theme;
            share.updated_at = Date.now();
            saveState();
          }
          sendJson(res, 200, { success: true });
          return;
        }
        if (method === "DELETE") {
          state.shares = state.shares.filter((s) => s.token !== tok);
          saveState();
          sendJson(res, 200, { success: true });
          return;
        }
      }

      // Upload sessions (avatar / attachment / library)
      if (pathname === "/api/upload-sessions" && method === "POST") {
        const body = await readJsonBody<{
          intended_type?: "attachment" | "library" | "avatar";
          file_name?: string;
          mime_type?: string;
          size?: number;
          conversation_id?: string;
        }>(req);
        const kind = body.intended_type;
        if (kind !== "attachment" && kind !== "library" && kind !== "avatar") {
          sendJson(res, 400, { error: "无效的上传类型。" });
          return;
        }
        const safeName = sanitizeFileName(body.file_name || "file");
        const id = crypto.randomUUID();
        const relPath = `${kind}_${id}_${safeName}`;
        const session: UploadSession = {
          id,
          intended_type: kind,
          file_name: body.file_name?.trim() || safeName,
          mime_type: (body.mime_type || "application/octet-stream").trim(),
          size_reserved: Number(body.size || 0),
          size_actual: 0,
          conversation_id: body.conversation_id || null,
          rel_path: relPath,
          status: "reserved",
          created_at: Date.now(),
        };
        uploadSessions.set(id, session);
        sendJson(res, 200, {
          session_id: id,
          object_key: relPath,
          upload_url: `${serverOrigin}/api/upload-sessions/${encodeURIComponent(id)}/upload`,
          expires_at: Date.now() + 5 * 60 * 1000,
        });
        return;
      }

      const uploadPutMatch = /^\/api\/upload-sessions\/([^/]+)\/upload$/.exec(pathname);
      if (uploadPutMatch && method === "PUT") {
        const sId = decodeURIComponent(uploadPutMatch[1]);
        const session = uploadSessions.get(sId);
        if (!session) {
          sendJson(res, 404, { error: "上传会话不存在。" });
          return;
        }
        const buf = await readRawBody(req);
        fs.writeFileSync(path.join(filesDir, session.rel_path), buf);
        session.size_actual = buf.length;
        session.status = "uploaded";
        sendJson(res, 200, { success: true, id: sId, size: buf.length });
        return;
      }

      const uploadConfirmMatch = /^\/api\/upload-sessions\/([^/]+)\/confirm$/.exec(pathname);
      if (uploadConfirmMatch && method === "POST") {
        const sId = decodeURIComponent(uploadConfirmMatch[1]);
        const session = uploadSessions.get(sId);
        if (!session || session.status !== "uploaded") {
          sendJson(res, 400, { error: "上传会话尚未完成传输。" });
          return;
        }
        const fileEntry: StoredFile = {
          id: crypto.randomUUID(),
          kind: session.intended_type,
          file_name: session.file_name,
          mime_type: session.mime_type,
          size: session.size_actual,
          rel_path: session.rel_path,
          conversation_id: session.conversation_id,
          created_at: Date.now(),
        };
        state.files.unshift(fileEntry);
        if (session.intended_type === "avatar") {
          state.profile.avatar_key = fileEntry.id;
          state.profile.updated_at = Date.now();
        }
        session.status = "confirmed";
        saveState();
        sendJson(res, 200, {
          success: true,
          id: fileEntry.id,
          object_key: fileEntry.rel_path,
          access_url: toPublicFileUrl(fileEntry.id),
          type: session.intended_type,
        });
        return;
      }

      const uploadCancelMatch = /^\/api\/upload-sessions\/([^/]+)\/cancel$/.exec(pathname);
      if (uploadCancelMatch && method === "POST") {
        const sId = decodeURIComponent(uploadCancelMatch[1]);
        const session = uploadSessions.get(sId);
        if (session) {
          const fullPath = path.join(filesDir, session.rel_path);
          if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
          uploadSessions.delete(sId);
        }
        sendJson(res, 200, { success: true });
        return;
      }

      // Attachments & Library listings
      if (pathname === "/api/attachments" && method === "GET") {
        const attachments = state.files
          .filter((f) => f.kind === "attachment")
          .map((f) => ({
            id: f.id,
            file_name: f.file_name,
            mime_type: f.mime_type,
            size: f.size,
            access_url: toPublicFileUrl(f.id),
            type: resolveAttachmentType(f.mime_type),
            created_at: f.created_at,
          }));
        sendJson(res, 200, { attachments });
        return;
      }

      const delAttMatch = /^\/api\/attachments\/([^/]+)$/.exec(pathname);
      if (delAttMatch && method === "DELETE") {
        const id = decodeURIComponent(delAttMatch[1]);
        const target = state.files.find((f) => f.id === id);
        if (target) {
          const full = path.join(filesDir, target.rel_path);
          if (fs.existsSync(full)) fs.unlinkSync(full);
          state.files = state.files.filter((f) => f.id !== id);
          saveState();
        }
        sendJson(res, 200, { success: true });
        return;
      }

      if (pathname === "/api/library" && method === "GET") {
        const files = state.files
          .filter((f) => f.kind === "library")
          .map((f) => ({
            id: f.id,
            file_name: f.file_name,
            mime_type: f.mime_type,
            size: f.size,
            access_url: toPublicFileUrl(f.id),
            type: resolveAttachmentType(f.mime_type),
            created_at: f.created_at,
          }));
        sendJson(res, 200, { files, pagination: { next_cursor: null } });
        return;
      }

      const delLibMatch = /^\/api\/library\/([^/]+)$/.exec(pathname);
      if (delLibMatch && method === "DELETE") {
        const id = decodeURIComponent(delLibMatch[1]);
        const target = state.files.find((f) => f.id === id);
        if (target) {
          const full = path.join(filesDir, target.rel_path);
          if (fs.existsSync(full)) fs.unlinkSync(full);
          state.files = state.files.filter((f) => f.id !== id);
          saveState();
        }
        sendJson(res, 200, { success: true });
        return;
      }

      // Usage stats
      if (pathname === "/api/stats/usage" && method === "GET") {
        const sessionFilter = urlObj.searchParams.get("session_id")?.trim();
        const dateFilter = urlObj.searchParams.get("date_utc")?.trim();
        let records = state.usage_records;
        if (sessionFilter) {
          records = records.filter((r) => r.session_id === sessionFilter);
        }
        if (dateFilter) {
          records = records.filter((r) => r.date_utc === dateFilter);
        }
        sendJson(res, 200, { summary: computeUsageSummary(records), limits: null });
        return;
      }

      // Ephemeral BTW side-chat streaming (never mutates main session history)
      if (pathname === "/api/chat/btw/stream" && method === "POST") {
        const body = await readJsonBody<{
          session_id?: string | null;
          anchor_messages?: BtwContextMessage[];
          btw_messages?: BtwContextMessage[];
          persona?: ChatPersona;
          model?: string;
          max_output_tokens_override?: number | null;
        }>(req);

        const persona: ChatPersona =
          body.persona === "arona" || body.persona === "plana" || body.persona === "default"
            ? body.persona
            : "arona";
        const anchorMessages = Array.isArray(body.anchor_messages)
          ? body.anchor_messages.filter(
              (m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim().length > 0,
            )
          : [];
        const btwMessages = Array.isArray(body.btw_messages)
          ? body.btw_messages.filter(
              (m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim().length > 0,
            )
          : [];

        if (btwMessages.length === 0) {
          sendJson(res, 400, { error: "侧聊消息不能为空。" });
          return;
        }

        res.writeHead(200, {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
          Connection: "keep-alive",
        });

        const sendSse = (payload: Record<string, unknown>) => {
          if (res.writableEnded) return;
          res.write(`data: ${JSON.stringify(payload)}\n\n`);
        };

        const resolved = resolveModelAndProvider(body.model || state.selected_model);
        if (!resolved) {
          const hint =
            persona === "plana"
              ? "老师，当前尚未配置可用的大模型密钥。请打开「设置 → API 与厂商」添加提供商与模型后再发起侧聊。"
              : "老师！还没配置大模型 API 密钥哦～请先在「设置 → API 与厂商」配置好模型，阿罗娜就能陪你在侧聊里随时讨论啦！";
          sendSse({ type: "content_delta", content_delta: hint });
          sendSse({ type: "done", model: null });
          res.end();
          return;
        }

        const { provider, model, apiKey } = resolved;
        const protocol = resolveProviderProtocol(provider.endpoint, provider.protocol);
        const upstreamModel = normalizeModelForProvider(provider.endpoint, protocol, model.model_id);
        const url = resolveChatEndpointUrl(provider.endpoint, protocol, upstreamModel, true);
        const headers = buildUpstreamHeaders(provider.endpoint, protocol, apiKey);

        const basePrompt = buildSystemPrompt(persona, state.system_prompt_timezone, state.profile.username);
        const btwGuidance =
          anchorMessages.length > 0
            ? "\n\n[Side-chat (BTW) mode: The earlier messages are a frozen read-only snapshot from the main conversation up to the anchor point. Answer the user's side question concisely and accurately without assuming any future edits to the main thread.]"
            : "\n\n[Side-chat (BTW) mode: This is a lightweight standalone side conversation.]";

        const genericMessages: GenericChatMessage[] = [
          { role: "system", content: `${basePrompt}${btwGuidance}` },
          ...anchorMessages.slice(-24).map((m) => ({
            role: m.role,
            content: m.role === "assistant" ? stripThinkingContent(m.content) : m.content,
          })),
          ...btwMessages.slice(-24).map((m) => ({
            role: m.role,
            content: m.role === "assistant" ? stripThinkingContent(m.content) : m.content,
          })),
        ];

        const upstreamBody = buildChatRequestBody({
          endpoint: provider.endpoint,
          protocol,
          modelName: upstreamModel,
          messages: genericMessages,
          stream: true,
          maxOutputTokens: body.max_output_tokens_override ?? state.chat_settings.max_output_tokens,
          disableMaxOutputTokens: state.chat_settings.disable_max_output_tokens,
          reasoningEffort: state.chat_settings.reasoning_effort,
          excludeReasoning: false,
          serviceTier: state.chat_settings.service_tier,
          hasPdfAttachment: false,
        });

        const abortController = new AbortController();
        res.on("close", () => {
          if (!res.writableEnded) {
            abortController.abort();
          }
        });

        const thinkingFilter = new ThinkingStreamFilter(thinkingPrefixModeForEndpoint(provider.endpoint, protocol));
        let fullContent = "";
        let usagePrompt = 0;
        let usageCompletion = 0;
        let usageTotal = 0;
        let usageCostOverride: number | null = null;

        try {
          const response = await fetch(url, {
            method: "POST",
            headers,
            body: JSON.stringify(upstreamBody),
            signal: abortController.signal,
          });
          if (!response.ok) {
            const errText = await response.text().catch(() => "");
            let detail = errText.slice(0, 400);
            try {
              const parsed = JSON.parse(errText) as { error?: { message?: string } | string; message?: string };
              if (typeof parsed.error === "string") detail = parsed.error;
              else if (parsed.error?.message) detail = parsed.error.message;
              else if (parsed.message) detail = parsed.message;
            } catch {
              /* plain text */
            }
            throw new Error(`上游模型接口返回 HTTP ${response.status}（${provider.name}）：${detail || response.statusText}`);
          }

          const contentType = (response.headers.get("content-type") || "").toLowerCase();
          if (contentType.includes("application/json") && !contentType.includes("text/event-stream")) {
            const json = (await response.json()) as Record<string, unknown>;
            const nonStream = extractNonStreamCompletion(protocol, json, upstreamModel);
            fullContent = stripThinkingContent(nonStream.text);
            if (nonStream.usage) {
              if (typeof nonStream.usage.prompt_tokens === "number") usagePrompt = nonStream.usage.prompt_tokens;
              if (typeof nonStream.usage.completion_tokens === "number") usageCompletion = nonStream.usage.completion_tokens;
              if (typeof nonStream.usage.total_tokens === "number") usageTotal = nonStream.usage.total_tokens;
              if (typeof nonStream.usage.cost === "number") usageCostOverride = nonStream.usage.cost;
            }
            if (fullContent) {
              sendSse({ type: "content_delta", content_delta: fullContent });
            }
          } else if (response.body) {
            const parser = new UnifiedSseParser(protocol);
            const reader = response.body.getReader();
            const decoder = new TextDecoder();
            let sseBuffer = "";

            const handleSseBlock = (rawBlock: string) => {
              const dataLines: string[] = [];
              for (const line of rawBlock.split(/\r?\n/)) {
                if (!line.startsWith("data:")) continue;
                const value = line.slice(5);
                dataLines.push(value.startsWith(" ") ? value.slice(1) : value);
              }
              const joined = dataLines.join("\n").trim();
              if (!joined || joined === "[DONE]") return;
              let parsed: unknown;
              try {
                parsed = JSON.parse(joined);
              } catch {
                return;
              }
              const ev = parser.parseJsonPayload(parsed);
              if (ev.contentDelta) {
                const visible = thinkingFilter.push(ev.contentDelta);
                if (visible) {
                  fullContent += visible;
                  sendSse({ type: "content_delta", content_delta: visible });
                }
              }
              if (ev.error) {
                throw new Error(ev.error);
              }
            };

            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              sseBuffer += decoder.decode(value, { stream: true });
              while (true) {
                const match = /\r?\n\r?\n/.exec(sseBuffer);
                if (!match || match.index === undefined) break;
                const block = sseBuffer.slice(0, match.index);
                sseBuffer = sseBuffer.slice(match.index + match[0].length);
                handleSseBlock(block);
              }
            }
            sseBuffer += decoder.decode();
            if (sseBuffer.trim()) handleSseBlock(sseBuffer);
            const trailingVisible = thinkingFilter.flush();
            if (trailingVisible) {
              fullContent += trailingVisible;
              sendSse({ type: "content_delta", content_delta: trailingVisible });
            }

            const parsedUsage = parser.getUsage();
            if (parsedUsage) {
              if (typeof parsedUsage.prompt_tokens === "number") usagePrompt = parsedUsage.prompt_tokens;
              if (typeof parsedUsage.completion_tokens === "number") usageCompletion = parsedUsage.completion_tokens;
              if (typeof parsedUsage.total_tokens === "number") usageTotal = parsedUsage.total_tokens;
              if (typeof parsedUsage.cost === "number") usageCostOverride = parsedUsage.cost;
            }
          }

          const finalTotal = usageTotal || usagePrompt + usageCompletion;
          if (finalTotal > 0) {
            const estimatedCost =
              usageCostOverride !== null
                ? usageCostOverride
                : (usagePrompt / 1_000_000) * (model.input_usd_per_million || 0) +
                  (usageCompletion / 1_000_000) * (model.output_usd_per_million || 0);
            state.usage_records.push({
              id: crypto.randomUUID(),
              session_id: `btw:${body.session_id || "standalone"}`,
              model: model.model_id,
              prompt_tokens: usagePrompt,
              completion_tokens: usageCompletion,
              total_tokens: finalTotal,
              cost_usd: Number(estimatedCost.toFixed(8)),
              date_utc: getCurrentUtcDate(),
              created_at: Date.now(),
            });
            saveState();
          }

          sendSse({ type: "done", model: `${provider.name} / ${model.model_id}` });
          if (!res.writableEnded) res.end();
        } catch (error) {
          if (!abortController.signal.aborted && !res.writableEnded) {
            sendSse({ type: "error", error: error instanceof Error ? error.message : "侧聊调用失败。" });
          }
          if (!res.writableEnded) res.end();
        }
        return;
      }

      // Chat stream submit
      if (pathname === "/api/chat/stream" && method === "POST") {
        const body = await readJsonBody<{
          session_id?: string;
          message?: string;
          attachments?: MessageAttachment[];
          new_session?: boolean;
          request_source?: "send_message" | "regenerate_message" | "edit_message";
          persona?: ChatPersona;
          model?: string;
          regenerate_user_message_id?: string;
          edit_user_message_id?: string;
          max_output_tokens_override?: number | null;
          client_request_id?: string;
        }>(req);

        const sessionId = (body.session_id || crypto.randomUUID()).trim();
        const content = (body.message || "").trim();
        const attachments = Array.isArray(body.attachments) ? body.attachments : [];
        const isRegenerate = body.request_source === "regenerate_message";
        const isEdit = body.request_source === "edit_message" && Boolean(body.edit_user_message_id?.trim());
        const now = Date.now();

        let existingSession = state.sessions.find((s) => s.id === sessionId);
        let shouldAutoTitle = false;
        if (!existingSession) {
          existingSession = {
            id: sessionId,
            workspace_id: state.active_workspace_id,
            title: content.slice(0, 36) || "新对话",
            created_at: now,
            archived_at: null,
            pinned_at: null,
          };
          state.sessions.unshift(existingSession);
          shouldAutoTitle = true;
        }

        const currentMsgs = state.messages[sessionId] ?? [];
        let userMessageId =
          (isEdit ? body.edit_user_message_id?.trim() : body.regenerate_user_message_id) ||
          body.client_request_id ||
          crypto.randomUUID();

        if (isEdit) {
          const targetIdx = currentMsgs.findIndex((m) => m.id === userMessageId && m.role === "user");
          if (targetIdx < 0) {
            sendJson(res, 404, { error: "未找到要编辑的历史用户消息。" });
            return;
          }
          const updatedUserMessage: Message = {
            ...currentMsgs[targetIdx],
            content,
            ...(attachments.length > 0 ? { attachments } : {}),
          };
          state.messages[sessionId] = [...currentMsgs.slice(0, targetIdx), updatedUserMessage];
        } else if (!isRegenerate) {
          const userMessage: Message = {
            id: userMessageId,
            session_id: sessionId,
            role: "user",
            content,
            attachments,
            created_at: now,
            model: null,
          };
          state.messages[sessionId] = [...currentMsgs, userMessage];
        } else {
          const targetIdx = currentMsgs.findIndex((m) => m.id === userMessageId && m.role === "user");
          if (targetIdx >= 0) {
            state.messages[sessionId] = currentMsgs.slice(0, targetIdx + 1);
          }
        }
        saveState();

        const jobId = crypto.randomUUID();
        const job: StreamJob = {
          id: jobId,
          session_id: sessionId,
          user_message_id: userMessageId,
          state: "running",
          events: [],
          subscribers: new Set(),
          abortController: new AbortController(),
          created_at: now,
          updated_at: now,
        };
        jobs.set(jobId, job);
        latestJobBySession.set(sessionId, jobId);

        void runChatJob(
          job,
          sessionId,
          body.model || state.selected_model,
          body.persona,
          body.max_output_tokens_override ?? null,
          shouldAutoTitle,
        );

        sendJson(res, 200, {
          job_id: jobId,
          state: "running",
          cursor: "",
          user_message_id: userMessageId,
        });
        return;
      }

      // Chat stream cancel
      if (pathname === "/api/chat/stream/cancel" && method === "POST") {
        const body = await readJsonBody<{ session_id?: string; job_id?: string }>(req);
        const jobId = body.job_id || (body.session_id ? latestJobBySession.get(body.session_id) : undefined);
        const job = jobId ? jobs.get(jobId) : undefined;
        if (job && job.state === "running") {
          job.abortController.abort();
        }
        sendJson(res, 200, { success: true });
        return;
      }

      // Chat stream recovery lookup
      if (pathname === "/api/chat/stream/recovery" && method === "GET") {
        const sessionId = urlObj.searchParams.get("session_id")?.trim() || "";
        const jobId = latestJobBySession.get(sessionId);
        const job = jobId ? jobs.get(jobId) : undefined;
        if (!job) {
          sendJson(res, 200, { recovery: null });
          return;
        }
        sendJson(res, 200, {
          recovery: {
            session_id: job.session_id,
            job_id: job.id,
            cursor: job.events.length > 0 ? String(job.events[job.events.length - 1].sequence) : "",
            user_message_id: job.user_message_id,
            state: job.state,
            created_at: job.created_at,
            updated_at: job.updated_at,
          },
        });
        return;
      }

      // Chat stream SSE events
      if (pathname === "/api/chat/stream/events" && method === "GET") {
        const jobId = urlObj.searchParams.get("job_id")?.trim() || "";
        const cursorRaw = Number(urlObj.searchParams.get("cursor") || "0");
        const afterSeq = Number.isFinite(cursorRaw) ? Math.floor(cursorRaw) : 0;
        const job = jobs.get(jobId);
        if (!job) {
          sendJson(res, 404, { error: "流式任务不存在或已过期。" });
          return;
        }

        res.writeHead(200, {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
          Connection: "keep-alive",
        });

        const writeEvent = (ev: StreamEventRecord) => {
          res.write(`data: ${JSON.stringify(ev)}\n\n`);
        };

        let closed = false;
        let keepAlive: ReturnType<typeof setInterval> | null = null;
        const finish = () => {
          if (closed) return;
          closed = true;
          if (keepAlive !== null) {
            clearInterval(keepAlive);
            keepAlive = null;
          }
          job.subscribers.delete(onEvent);
          try {
            res.end();
          } catch {
            /* ignore */
          }
        };

        const onEvent = (ev: StreamEventRecord) => {
          if (closed) return;
          writeEvent(ev);
          if (ev.type === "job_completed" || ev.type === "job_failed") {
            finish();
          }
        };

        for (const ev of job.events) {
          if (ev.sequence > afterSeq) {
            writeEvent(ev);
            if (ev.type === "job_completed" || ev.type === "job_failed") {
              finish();
              return;
            }
          }
        }

        if (job.state !== "running") {
          finish();
          return;
        }

        job.subscribers.add(onEvent);
        keepAlive = setInterval(() => {
          if (!closed) {
            try {
              res.write(": ping\n\n");
            } catch {
              finish();
            }
          }
        }, 15_000);

        req.on("close", () => {
          finish();
        });
        return;
      }

      sendJson(res, 404, { error: `Unknown desktop API endpoint: ${method} ${pathname}` });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Internal desktop server error.";
      sendJson(res, 500, { error: message });
    }
  };

  const server = http.createServer((req, res) => {
    void handleRequest(req, res);
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port ?? 0, options.host ?? "127.0.0.1", () => {
      server.removeListener("error", reject);
      resolve();
    });
  });

  const address = server.address();
  const boundPort = typeof address === "object" && address ? address.port : options.port ?? 0;
  serverOrigin = `http://${options.host ?? "127.0.0.1"}:${boundPort}`;

  return {
    server,
    url: serverOrigin,
    port: boundPort,
    close: () =>
      new Promise<void>((resolve) => {
        for (const job of jobs.values()) {
          if (job.state === "running") job.abortController.abort();
        }
        server.closeAllConnections?.();
        server.close(() => resolve());
      }),
  };
}
