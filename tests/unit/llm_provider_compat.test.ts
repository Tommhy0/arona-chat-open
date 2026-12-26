import test from "node:test";
import assert from "node:assert/strict";
import {
  buildChatRequestBody,
  buildTitleRequestBody,
  buildUpstreamHeaders,
  extractNonStreamCompletion,
  normalizeModelForProvider,
  parseUpstreamModelsPayload,
  resolveChatEndpointUrl,
  resolveModelsEndpointUrl,
  resolveProviderProtocol,
  sanitizeApiKey,
  UnifiedSseParser,
} from "../../backend/src/llm-adapter";
import { maskApiKey } from "../../backend/src/backend-utils";

test("sanitizeApiKey strips accidental Bearer prefix and whitespace/newlines", () => {
  assert.equal(sanitizeApiKey("  Bearer sk-proj-1234567890abcdef  \n"), "sk-proj-1234567890abcdef");
  assert.equal(sanitizeApiKey("bearer\tsk-ant-api03-xyz"), "sk-ant-api03-xyz");
  assert.equal(sanitizeApiKey("AIzaSyABCDEF123456"), "AIzaSyABCDEF123456");
  assert.equal(maskApiKey("Bearer sk-ant-api03-abcdefgh1234"), "sk-ant...1234");
  assert.equal(maskApiKey("shortkey"), "********");
});

test("protocol auto-detection covers OpenRouter, OpenAI, Responses, Anthropic, Gemini, DeepSeek, Azure, and CN providers", () => {
  assert.equal(resolveProviderProtocol("https://openrouter.ai/api/v1", "sk-or-v1-xxx"), "openai-chat");
  assert.equal(resolveProviderProtocol("https://api.openai.com/v1", "sk-proj-xxx"), "openai-chat");
  assert.equal(resolveProviderProtocol("https://api.openai.com/v1/responses", "sk-proj-xxx"), "openai-responses");
  assert.equal(resolveProviderProtocol("https://api.anthropic.com/v1", "sk-ant-api03-xxx"), "anthropic");
  assert.equal(resolveProviderProtocol("https://proxy.example.com/v1/messages", "sk-custom"), "anthropic");
  assert.equal(resolveProviderProtocol("https://proxy.example.com", "sk-ant-api03-xxx"), "anthropic");
  assert.equal(resolveProviderProtocol("https://generativelanguage.googleapis.com/v1beta", "AIzaSy123"), "gemini");
  assert.equal(resolveProviderProtocol("https://generativelanguage.googleapis.com/v1beta/openai", "AIzaSy123"), "openai-chat");
  assert.equal(resolveProviderProtocol("https://myres.openai.azure.com/openai/deployments/gpt4/chat/completions?api-version=2024-08-01-preview", "abc"), "azure-openai");
  assert.equal(resolveProviderProtocol("https://api.deepseek.com", "sk-ds"), "openai-chat");
  assert.equal(resolveProviderProtocol("https://dashscope.aliyuncs.com/compatible-mode/v1", "sk-qwen"), "openai-chat");
  assert.equal(resolveProviderProtocol("https://open.bigmodel.cn/api/paas/v4", "id.secret"), "openai-chat");
  assert.equal(resolveProviderProtocol("https://ark.cn-beijing.volces.com/api/v3", "uuid-key"), "openai-chat");
  // Explicit override wins over auto-detection
  assert.equal(resolveProviderProtocol("https://relay.example.com/custom", "sk-123", "anthropic"), "anthropic");
  assert.equal(resolveProviderProtocol("https://relay.example.com/custom", "AIza123", "gemini"), "gemini");
});

test("endpoint normalization resolves base URLs for all mainstream providers", () => {
  assert.equal(resolveChatEndpointUrl("https://api.openai.com/v1", "openai-chat", "gpt-4o", true), "https://api.openai.com/v1/chat/completions");
  assert.equal(resolveChatEndpointUrl("https://api.deepseek.com", "openai-chat", "deepseek-chat", true), "https://api.deepseek.com/v1/chat/completions");
  assert.equal(resolveChatEndpointUrl("https://openrouter.ai", "openai-chat", "openai/gpt-4o", true), "https://openrouter.ai/api/v1/chat/completions");
  assert.equal(resolveChatEndpointUrl("https://dashscope.aliyuncs.com/compatible-mode/v1", "openai-chat", "qwen-max", true), "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions");
  assert.equal(resolveChatEndpointUrl("https://open.bigmodel.cn/api/paas/v4", "openai-chat", "glm-4-plus", true), "https://open.bigmodel.cn/api/paas/v4/chat/completions");
  assert.equal(resolveChatEndpointUrl("https://ark.cn-beijing.volces.com/api/v3", "openai-chat", "ep-123", true), "https://ark.cn-beijing.volces.com/api/v3/chat/completions");
  assert.equal(resolveChatEndpointUrl("https://api.groq.com", "openai-chat", "llama-3.3-70b-versatile", true), "https://api.groq.com/openai/v1/chat/completions");
  assert.equal(resolveChatEndpointUrl("https://generativelanguage.googleapis.com/v1beta/openai", "openai-chat", "gemini-2.5-flash", true), "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions");
  assert.equal(resolveChatEndpointUrl("https://api.anthropic.com", "anthropic", "claude-sonnet-4-5", true), "https://api.anthropic.com/v1/messages");
  assert.equal(resolveChatEndpointUrl("https://api.anthropic.com/v1", "anthropic", "claude-sonnet-4-5", true), "https://api.anthropic.com/v1/messages");
  assert.equal(
    resolveChatEndpointUrl("https://generativelanguage.googleapis.com/v1beta", "gemini", "google/gemini-2.5-pro", true),
    "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-pro:streamGenerateContent?alt=sse",
  );
  assert.equal(
    resolveChatEndpointUrl("https://generativelanguage.googleapis.com/v1beta", "gemini", "google/gemini-2.5-pro", false),
    "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-pro:generateContent",
  );
  assert.equal(resolveModelsEndpointUrl("https://api.anthropic.com/v1/messages", "anthropic"), "https://api.anthropic.com/v1/models");
  assert.equal(resolveModelsEndpointUrl("https://generativelanguage.googleapis.com/v1beta", "gemini"), "https://generativelanguage.googleapis.com/v1beta/models");
  assert.equal(resolveModelsEndpointUrl("https://api.deepseek.com/v1/chat/completions", "openai-chat"), "https://api.deepseek.com/v1/models");
});

test("upstream headers match each provider authentication scheme", () => {
  const anthropicHeaders = buildUpstreamHeaders("https://api.anthropic.com/v1/messages", "anthropic", "Bearer sk-ant-123");
  assert.equal(anthropicHeaders["x-api-key"], "sk-ant-123");
  assert.equal(anthropicHeaders["anthropic-version"], "2023-06-01");
  assert.equal(anthropicHeaders.Authorization, undefined);

  const geminiHeaders = buildUpstreamHeaders("https://generativelanguage.googleapis.com/v1beta", "gemini", "AIzaSy123");
  assert.equal(geminiHeaders["x-goog-api-key"], "AIzaSy123");
  assert.equal(geminiHeaders.Authorization, undefined);

  const azureHeaders = buildUpstreamHeaders("https://res.openai.azure.com/openai/deployments/d/chat/completions?api-version=2024-06-01", "azure-openai", "azkey");
  assert.equal(azureHeaders["api-key"], "azkey");
  assert.equal(azureHeaders.Authorization, undefined);

  const openRouterHeaders = buildUpstreamHeaders("https://openrouter.ai/api/v1/chat/completions", "openai-chat", "sk-or-1", "https://chat.example.com/api/chat/stream");
  assert.equal(openRouterHeaders.Authorization, "Bearer sk-or-1");
  assert.equal(openRouterHeaders["HTTP-Referer"], "https://chat.example.com");
  assert.equal(openRouterHeaders["X-Title"], "Arona Chat");
});

test("request body avoids cross-provider unsupported parameters and formats each protocol properly", () => {
  // 1. Direct OpenAI o3/gpt-5 uses max_completion_tokens & reasoning_effort, NO plugins, NO OpenRouter reasoning object
  const openaiBody = buildChatRequestBody({
    endpoint: "https://api.openai.com/v1",
    protocol: "openai-chat",
    modelName: "openai/gpt-5-mini",
    messages: [{ role: "user", content: "hi" }],
    stream: true,
    maxOutputTokens: 4096,
    disableMaxOutputTokens: false,
    reasoningEffort: "medium",
    excludeReasoning: false,
    hasPdfAttachment: true,
  });
  assert.equal(openaiBody.model, "gpt-5-mini");
  assert.equal(openaiBody.max_completion_tokens, 4096);
  assert.equal(openaiBody.max_tokens, undefined);
  assert.equal(openaiBody.reasoning_effort, "medium");
  assert.equal(openaiBody.reasoning, undefined);
  assert.equal(openaiBody.plugins, undefined);
  assert.deepEqual(openaiBody.stream_options, { include_usage: true });

  // 2. DeepSeek does NOT receive reasoning, reasoning_effort, service_tier, or plugins
  const deepseekBody = buildChatRequestBody({
    endpoint: "https://api.deepseek.com/v1",
    protocol: "openai-chat",
    modelName: "deepseek/deepseek-reasoner",
    messages: [{ role: "user", content: "hi" }],
    stream: true,
    maxOutputTokens: 4096,
    disableMaxOutputTokens: false,
    reasoningEffort: "high",
    excludeReasoning: false,
    serviceTier: "priority",
    hasPdfAttachment: true,
  });
  assert.equal(deepseekBody.model, "deepseek-reasoner");
  assert.equal(deepseekBody.max_tokens, 4096);
  assert.equal(deepseekBody.reasoning, undefined);
  assert.equal(deepseekBody.reasoning_effort, undefined);
  assert.equal(deepseekBody.service_tier, undefined);
  assert.equal(deepseekBody.plugins, undefined);

  // 3. OpenRouter retains plugins, reasoning object, and service_tier when built-in
  const orBody = buildChatRequestBody({
    endpoint: "https://openrouter.ai/api/v1/chat/completions",
    protocol: "openai-chat",
    modelName: "openai/gpt-5-mini",
    messages: [{ role: "user", content: "hi" }],
    stream: true,
    maxOutputTokens: 4096,
    disableMaxOutputTokens: false,
    reasoningEffort: "low",
    excludeReasoning: false,
    serviceTier: "flex",
    isBuiltIn: true,
    hasPdfAttachment: true,
  });
  assert.equal(orBody.model, "openai/gpt-5-mini");
  assert.deepEqual(orBody.reasoning, { effort: "low" });
  assert.equal(orBody.service_tier, "flex");
  assert.ok(Array.isArray(orBody.plugins) && orBody.plugins.length === 1);

  // 4. Anthropic maps system top-level, thinking budget, images/PDFs, and always sets max_tokens
  const anthropicBody = buildChatRequestBody({
    endpoint: "https://api.anthropic.com/v1/messages",
    protocol: "anthropic",
    modelName: "anthropic/claude-sonnet-4-5",
    messages: [
      { role: "system", content: "You are Arona." },
      {
        role: "user",
        content: [
          { type: "text", text: "Check image" },
          { type: "image_url", image_url: { url: "data:image/png;base64,AAAA" } },
        ],
      },
    ],
    stream: true,
    maxOutputTokens: 2048,
    disableMaxOutputTokens: true,
    reasoningEffort: "medium",
    excludeReasoning: false,
  });
  assert.equal(anthropicBody.model, "claude-sonnet-4-5");
  assert.equal(anthropicBody.system, "You are Arona.");
  assert.deepEqual(anthropicBody.thinking, { type: "enabled", budget_tokens: 8192 });
  assert.ok(Number(anthropicBody.max_tokens) >= 10240);
  const anthMsgs = anthropicBody.messages as any[];
  assert.equal(anthMsgs.length, 1);
  assert.equal(anthMsgs[0].content[1].type, "image");
  assert.equal(anthMsgs[0].content[1].source.media_type, "image/png");

  // 5. Gemini maps systemInstruction, user/model roles, inlineData, and thinkingConfig
  const geminiBody = buildChatRequestBody({
    endpoint: "https://generativelanguage.googleapis.com/v1beta",
    protocol: "gemini",
    modelName: "google/gemini-2.5-flash",
    messages: [
      { role: "system", content: "You are Plana." },
      { role: "user", content: "Hello" },
      { role: "assistant", content: "Understood." },
      { role: "user", content: "Next" },
    ],
    stream: true,
    maxOutputTokens: 4096,
    disableMaxOutputTokens: false,
    reasoningEffort: "low",
    excludeReasoning: false,
  });
  assert.deepEqual(geminiBody.systemInstruction, { parts: [{ text: "You are Plana." }] });
  const contents = geminiBody.contents as any[];
  assert.equal(contents.length, 3);
  assert.equal(contents[1].role, "model");
  assert.deepEqual((geminiBody.generationConfig as any).thinkingConfig, { includeThoughts: false, thinkingBudget: 2048 });

  // 6. OpenAI Responses API uses output_text for assistant history turns
  const respBody = buildChatRequestBody({
    endpoint: "https://api.openai.com/v1/responses",
    protocol: "openai-responses",
    modelName: "gpt-4.1",
    messages: [
      { role: "user", content: "Hi" },
      { role: "assistant", content: "Hello Sensei" },
    ],
    stream: true,
    maxOutputTokens: 2048,
    disableMaxOutputTokens: false,
    reasoningEffort: "default",
    excludeReasoning: false,
  });
  const respInput = respBody.input as any[];
  assert.equal(respInput[0].content[0].type, "input_text");
  assert.equal(respInput[1].content[0].type, "output_text");
});

test("UnifiedSseParser parses DeepSeek reasoning_content, OpenAI Responses, Anthropic, and Gemini SSE accurately", () => {
  // DeepSeek / Qwen reasoning_content + trailing null usage does NOT wipe prior usage
  const dsParser = new UnifiedSseParser("openai-chat");
  const r1 = dsParser.parseJsonPayload({ choices: [{ delta: { reasoning_content: "Step 1" } }] });
  assert.equal(r1.reasoningDelta, "Step 1");
  const r2 = dsParser.parseJsonPayload({ choices: [{ delta: { content: "Answer" } }], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } });
  assert.equal(r2.contentDelta, "Answer");
  dsParser.parseJsonPayload({ choices: [{ delta: {} }], usage: null });
  assert.deepEqual(dsParser.getUsage(), { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 });

  // OpenAI Responses API SSE
  const respParser = new UnifiedSseParser("openai-responses");
  assert.equal(respParser.parseJsonPayload({ type: "response.reasoning_summary_text.delta", delta: "Plan..." }).reasoningDelta, "Plan...");
  assert.equal(respParser.parseJsonPayload({ type: "response.output_text.delta", delta: "Done!" }).contentDelta, "Done!");
  respParser.parseJsonPayload({ type: "response.completed", response: { model: "gpt-5", usage: { input_tokens: 20, output_tokens: 8, total_tokens: 28 } } });
  assert.deepEqual(respParser.getUsage(), { prompt_tokens: 20, completion_tokens: 8, total_tokens: 28 });

  // Anthropic Messages SSE
  const anthParser = new UnifiedSseParser("anthropic");
  assert.equal(anthParser.parseJsonPayload({ type: "message_start", message: { model: "claude-sonnet-4-5", usage: { input_tokens: 30 } } }).model, "claude-sonnet-4-5");
  assert.equal(anthParser.parseJsonPayload({ type: "content_block_delta", delta: { type: "thinking_delta", thinking: "Checking..." } }).reasoningDelta, "Checking...");
  assert.equal(anthParser.parseJsonPayload({ type: "content_block_delta", delta: { type: "text_delta", text: "Hello Sensei" } }).contentDelta, "Hello Sensei");
  anthParser.parseJsonPayload({ type: "message_delta", usage: { output_tokens: 12 } });
  assert.deepEqual(anthParser.getUsage(), { prompt_tokens: 30, completion_tokens: 12, total_tokens: 42 });

  // Google Gemini SSE with thought parts
  const gemParser = new UnifiedSseParser("gemini");
  const g1 = gemParser.parseJsonPayload({
    candidates: [{ content: { parts: [{ thought: true, text: "Internal note" }, { text: "Visible reply" }] } }],
    usageMetadata: { promptTokenCount: 14, candidatesTokenCount: 6, totalTokenCount: 20 },
  });
  assert.equal(g1.reasoningDelta, "Internal note");
  assert.equal(g1.contentDelta, "Visible reply");
  assert.deepEqual(gemParser.getUsage(), { prompt_tokens: 14, completion_tokens: 6, total_tokens: 20 });
});

test("non-stream title extraction and model list normalization work across protocols", () => {
  assert.equal(extractNonStreamCompletion("anthropic", { model: "claude-3-5-haiku", content: [{ type: "text", text: "Bug Fix Plan" }], usage: { input_tokens: 10, output_tokens: 3 } }, "fallback").text, "Bug Fix Plan");
  assert.equal(extractNonStreamCompletion("gemini", { candidates: [{ content: { parts: [{ thought: true, text: "think" }, { text: "Kivotos Notes" }] } }] }, "gemini-2.5-flash").text, "Kivotos Notes");
  assert.equal(extractNonStreamCompletion("openai-responses", { output_text: "Responses Title" }, "gpt-5").text, "Responses Title");
  assert.ok(buildTitleRequestBody("https://api.anthropic.com/v1", "anthropic", "claude-3-5-haiku", "hi", "hello").max_tokens);
  assert.equal(normalizeModelForProvider("https://api.deepseek.com/v1", "openai-chat", "deepseek/deepseek-chat"), "deepseek-chat");
  assert.equal(normalizeModelForProvider("https://openrouter.ai/api/v1", "openai-chat", "deepseek/deepseek-chat"), "deepseek/deepseek-chat");

  const gemModels = parseUpstreamModelsPayload("gemini", {
    models: [
      { name: "models/gemini-2.5-pro", displayName: "Gemini 2.5 Pro", supportedGenerationMethods: ["generateContent"] },
      { name: "models/embedding-001", displayName: "Embedding", supportedGenerationMethods: ["embedContent"] },
    ],
  });
  assert.deepEqual(gemModels, [{ id: "gemini-2.5-pro", name: "Gemini 2.5 Pro" }]);
});
