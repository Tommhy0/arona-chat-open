import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startLocalServer } from "../../desktop/src/local-server.ts";

function createMockUpstream() {
  const requests: Array<{ url: string; headers: http.IncomingHttpHeaders; body: any }> = [];
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      const parsed = raw ? JSON.parse(raw) : null;
      requests.push({ url: req.url || "/", headers: req.headers, body: parsed });

      if (req.url === "/v1/models" && req.method === "GET") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ data: [{ id: "deepseek-reasoner", name: "DeepSeek R1" }] }));
        return;
      }

      if (req.url === "/v1/chat/completions" && req.method === "POST") {
        if (parsed?.stream === false) {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({
              choices: [{ message: { content: "什亭之匣测试会话" } }],
            }),
          );
          return;
        }
        res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8" });
        if (parsed?.model === "qwen3-oss-think") {
          // Prompt-prefilled thinking arrives without an opening tag; long attributes exceed the old 36-char tail.
          for (const content of ["SYNTHETIC_ORPHAN_PREFIX", "</th", "ink>", "<think attr=\"", "x".repeat(150), "\">", "SYNTHETIC_LONG_ATTRIBUTE_THOUGHT", "</think>", "\n\n老师，写法是 `<th"]) {
            res.write(`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`);
          }
          res.write(
            `data: ${JSON.stringify({ choices: [{ delta: { content: "ink>正文</think>` 与：\n~~" } }] })}\n\n`,
          );
          res.write(
            `data: ${JSON.stringify({ choices: [{ delta: { content: "~xml\n<think>围栏正文</think>\n~~~\n开源模型已就绪！" } }] })}\n\n`,
          );
          res.write(
            `data: ${JSON.stringify({
              choices: [],
              usage: { prompt_tokens: 40, completion_tokens: 10, total_tokens: 50 },
            })}\n\n`,
          );
          res.write("data: [DONE]\n\n");
          res.end();
          return;
        }
        res.write(
          `data: ${JSON.stringify({ choices: [{ delta: { reasoning_content: "先确认老师的问题。" } }] })}\n\n`,
        );
        res.write(
          `data: ${JSON.stringify({ choices: [{ delta: { content: "老师，阿罗娜收到啦！" } }] })}\n\n`,
        );
        res.write(
          `data: ${JSON.stringify({
            choices: [],
            usage: { prompt_tokens: 120, completion_tokens: 30, total_tokens: 150 },
          })}\n\n`,
        );
        res.write("data: [DONE]\n\n");
        res.end();
        return;
      }

      if (req.url === "/v1/messages" && req.method === "POST") {
        res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8" });
        res.write(
          `event: message_start\ndata: ${JSON.stringify({ type: "message_start", message: { usage: { input_tokens: 80 } } })}\n\n`,
        );
        res.write(
          `event: content_block_delta\ndata: ${JSON.stringify({ type: "content_block_delta", delta: { type: "thinking_delta", thinking: "校验边界条件。" } })}\n\n`,
        );
        res.write(
          `event: content_block_delta\ndata: ${JSON.stringify({ type: "content_block_delta", delta: { type: "text_delta", text: "老师，普拉娜确认完成。" } })}\n\n`,
        );
        res.write(
          `event: message_delta\ndata: ${JSON.stringify({ type: "message_delta", usage: { output_tokens: 20 } })}\n\n`,
        );
        res.end();
        return;
      }

      res.writeHead(404);
      res.end("Not found");
    });
  });

  return new Promise<{ url: string; getRequests: () => typeof requests; close: () => Promise<void> }>((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      resolve({
        url: `http://127.0.0.1:${port}`,
        getRequests: () => requests,
        close: () =>
          new Promise((r) => {
            server.closeAllConnections?.();
            server.close(() => r());
          }),
      });
    });
  });
}

test("desktop local server supports auth, provider test, file upload, OpenAI/Anthropic SSE, and disk persistence", async () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "arona-desktop-test-"));
  const dataDir = path.join(tempRoot, "data");
  const frontendDir = path.join(tempRoot, "frontend");
  fs.mkdirSync(frontendDir, { recursive: true });
  fs.writeFileSync(path.join(frontendDir, "index.html"), "<!doctype html><title>Arona Chat</title>", "utf8");

  const upstream = await createMockUpstream();
  const token = "desktop-test-secret-token";
  let desktop = await startLocalServer({ dataDir, frontendDir, authToken: token, version: "1.0.0" });

  try {
    // 1. Health check works without token; protected API rejects without token
    const health = await fetch(`${desktop.url}/api/health`);
    assert.equal(health.status, 200);
    const unauth = await fetch(`${desktop.url}/api/auth/me`);
    assert.equal(unauth.status, 401);

    const authHeaders = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

    // 2. Auto-auth bootstrap returns ready desktop profile
    const meRes = await fetch(`${desktop.url}/api/auth/me`, { headers: authHeaders });
    assert.equal(meRes.status, 200);
    const me = (await meRes.json()) as any;
    assert.equal(me.is_admin, true);
    assert.equal(me.profile.username, "老师");

    // 3. Test provider connection against mock OpenAI upstream & save provider + model
    const testRes = await fetch(`${desktop.url}/api/settings/ai-providers/test`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        endpoint: `${upstream.url}/v1`,
        api_key: "Bearer sk-test-1234567890abcdef",
        protocol: "openai-chat",
      }),
    });
    const testJson = (await testRes.json()) as any;
    assert.equal(testJson.ok, true);
    assert.equal(testJson.model_count, 1);

    const createProv = await fetch(`${desktop.url}/api/settings/ai-providers`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        name: "Mock DeepSeek",
        endpoint: `${upstream.url}/v1`,
        api_key: "Bearer sk-test-1234567890abcdef",
        protocol: "openai-chat",
      }),
    });
    const provJson = (await createProv.json()) as any;
    assert.equal(provJson.success, true);

    const createModel = await fetch(`${desktop.url}/api/settings/ai-models`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        provider_id: provJson.id,
        model_id: "deepseek-reasoner",
        name: "DeepSeek R1",
        input_usd_per_million: 0.55,
        output_usd_per_million: 2.19,
      }),
    });
    const modelJson = (await createModel.json()) as any;
    assert.equal(modelJson.success, true);

    // 4. Upload a text attachment through the 3-step upload session flow
    const initUpload = await fetch(`${desktop.url}/api/upload-sessions`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        intended_type: "attachment",
        file_name: "notes.txt",
        mime_type: "text/plain",
        size: 16,
        conversation_id: "sess-1",
      }),
    });
    const upSess = (await initUpload.json()) as any;
    const putRes = await fetch(upSess.upload_url, {
      method: "PUT",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "text/plain" },
      body: "hello from file!",
    });
    assert.equal(putRes.status, 200);
    const confirmRes = await fetch(`${desktop.url}/api/upload-sessions/${upSess.session_id}/confirm`, {
      method: "POST",
      headers: authHeaders,
    });
    const confirmed = (await confirmRes.json()) as any;
    assert.equal(confirmed.success, true);

    // 5. Stream chat with Arona persona + attachment, verify SSE events + XML extraction + usage
    const submitRes = await fetch(`${desktop.url}/api/chat/stream`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        session_id: "sess-1",
        message: "帮我看看附件内容",
        persona: "arona",
        model: modelJson.id,
        attachments: [
          {
            id: confirmed.id,
            file_name: "notes.txt",
            mime_type: "text/plain",
            size: 16,
            url: confirmed.access_url,
            type: "file",
          },
        ],
      }),
    });
    const submitJson = (await submitRes.json()) as any;
    const sseRes = await fetch(
      `${desktop.url}/api/chat/stream/events?session_id=sess-1&job_id=${encodeURIComponent(submitJson.job_id)}&cursor=`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    const sseText = await sseRes.text();
    assert.doesNotMatch(sseText, /reasoning_delta/);
    assert.doesNotMatch(sseText, /先确认老师的问题/);
    assert.match(sseText, /老师，阿罗娜收到啦/);
    assert.match(sseText, /"type":"job_completed"/);

    // Confirm upstream received Arona system prompt + cleaned Bearer key + extracted XML file
    const sent = upstream.getRequests().find((r) => r.url === "/v1/chat/completions" && r.body?.stream === true);
    assert.ok(sent);
    assert.equal(sent.headers.authorization, "Bearer sk-test-1234567890abcdef");
    assert.match(sent.body.messages[0].content, /Arona/);
    assert.match(sent.body.messages[1].content, /hello from file!/);

    // 6. Add Anthropic native provider & verify Plana prompt + x-api-key + SSE thinking_delta
    const antProv = (await (
      await fetch(`${desktop.url}/api/settings/ai-providers`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          name: "Mock Anthropic",
          endpoint: `${upstream.url}/v1/messages`,
          api_key: "sk-ant-test-000011112222",
          protocol: "anthropic",
        }),
      })
    ).json()) as any;
    const antModel = (await (
      await fetch(`${desktop.url}/api/settings/ai-models`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          provider_id: antProv.id,
          model_id: "claude-sonnet-4-5",
          name: "Claude Sonnet 4.5",
        }),
      })
    ).json()) as any;

    const planaSub = (await (
      await fetch(`${desktop.url}/api/chat/stream`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          session_id: "sess-plana",
          message: "汇报状态",
          persona: "plana",
          model: antModel.id,
        }),
      })
    ).json()) as any;
    const planaSse = await (
      await fetch(
        `${desktop.url}/api/chat/stream/events?session_id=sess-plana&job_id=${encodeURIComponent(planaSub.job_id)}&cursor=`,
        { headers: { Authorization: `Bearer ${token}` } },
      )
    ).text();
    assert.doesNotMatch(planaSse, /reasoning_delta/);
    assert.doesNotMatch(planaSse, /校验边界条件/);
    assert.match(planaSse, /老师，普拉娜确认完成/);
    const antReq = upstream.getRequests().find((r) => r.url === "/v1/messages" && r.body?.stream === true);
    assert.equal(antReq?.headers["x-api-key"], "sk-ant-test-000011112222");
    assert.equal(antReq?.headers["anthropic-version"], "2023-06-01");
    assert.match(antReq?.body.system, /Plana/);

    // 6b. Open-source model emitting chunk-split <think>...</think> tags must have all thinking stripped
    const ossModel = (await (
      await fetch(`${desktop.url}/api/settings/ai-models`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          provider_id: provJson.id,
          model_id: "qwen3-oss-think",
          name: "Qwen3 Local OSS",
        }),
      })
    ).json()) as any;
    const ossSub = (await (
      await fetch(`${desktop.url}/api/chat/stream`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          session_id: "sess-oss",
          message: "开源模型测试",
          persona: "arona",
          model: ossModel.id,
        }),
      })
    ).json()) as any;
    const ossSse = await (
      await fetch(
        `${desktop.url}/api/chat/stream/events?session_id=sess-oss&job_id=${encodeURIComponent(ossSub.job_id)}&cursor=`,
        { headers: { Authorization: `Bearer ${token}` } },
      )
    ).text();
    assert.doesNotMatch(ossSse, /SYNTHETIC_ORPHAN_PREFIX|SYNTHETIC_LONG_ATTRIBUTE_THOUGHT|<think attr=/);
    const ossVisible = ossSse
      .split("\n")
      .filter((line) => line.startsWith("data: ") && line !== "data: [DONE]")
      .map((line) => JSON.parse(line.slice(6)))
      .filter((event) => event.type === "content_delta")
      .map((event) => event.payload?.content_delta ?? "")
      .join("");
    assert.equal(ossVisible, "老师，写法是 `<think>正文</think>` 与：\n~~~xml\n<think>围栏正文</think>\n~~~\n开源模型已就绪！");
    assert.match(ossSse, /开源模型已就绪/);
    assert.match(ossSse, /`<think>正文<\/think>`/);
    assert.match(ossSse, /<think>围栏正文<\/think>/);

    // 7. Restart desktop server on same dataDir and verify full persistence + zero reasoning_summary
    await desktop.close();
    desktop = await startLocalServer({ dataDir, frontendDir, authToken: token, version: "1.0.0" });

    const msgsRes = await fetch(`${desktop.url}/api/sessions/sess-1/messages`, { headers: authHeaders });
    const msgsJson = (await msgsRes.json()) as any;
    assert.equal(msgsJson.messages.length, 2);
    assert.equal(msgsJson.messages[1].content, "老师，阿罗娜收到啦！");
    assert.equal(msgsJson.messages[1].reasoning_summary, null);

    const ossMsgsRes = await fetch(`${desktop.url}/api/sessions/sess-oss/messages`, { headers: authHeaders });
    const ossMsgsJson = (await ossMsgsRes.json()) as any;
    assert.equal(
      ossMsgsJson.messages[1].content,
      "老师，写法是 `<think>正文</think>` 与：\n~~~xml\n<think>围栏正文</think>\n~~~\n开源模型已就绪！",
    );
    assert.equal(ossMsgsJson.messages[1].reasoning_summary, null);

    const usageRes = await fetch(`${desktop.url}/api/stats/usage`, { headers: authHeaders });
    const usageJson = (await usageRes.json()) as any;
    assert.equal(usageJson.summary.total_tokens, 300);

    // 8. Profile persona_idle_actions_enabled & ui_mode persist cleanly across restart (invalid ui_mode ignored)
    const initialProfRes = await fetch(`${desktop.url}/api/profile`, { headers: authHeaders });
    const initialProfJson = (await initialProfRes.json()) as any;
    assert.equal(initialProfJson.profile.ui_mode, "interactive");

    const putProf = await fetch(`${desktop.url}/api/profile`, {
      method: "PUT",
      headers: authHeaders,
      body: JSON.stringify({ persona_idle_actions_enabled: false, ui_mode: "classic" }),
    });
    assert.equal(putProf.status, 200);
    const putProfJson = (await putProf.json()) as any;
    assert.equal(putProfJson.profile.persona_idle_actions_enabled, false);
    assert.equal(putProfJson.profile.ui_mode, "classic");

    // Invalid ui_mode must be ignored cleanly without clobbering saved preference
    await fetch(`${desktop.url}/api/profile`, {
      method: "PUT",
      headers: authHeaders,
      body: JSON.stringify({ ui_mode: "invalid-mode" }),
    });
    await desktop.close();
    desktop = await startLocalServer({ dataDir, frontendDir, authToken: token, version: "1.0.0" });
    const reloadedProfJson = (await (await fetch(`${desktop.url}/api/profile`, { headers: authHeaders })).json()) as any;
    assert.equal(reloadedProfJson.profile.persona_idle_actions_enabled, false);
    assert.equal(reloadedProfJson.profile.ui_mode, "classic");

    // 9. Add a second turn in sess-1, then FORK from turn 1 assistant reply:
    //    - Must copy ONLY turn 1 (2 messages) including attachment reference
    //    - Must NOT copy turn 2 (future messages)
    //    - Must keep parent sess-1 intact (4 messages)
    const turn2Sub = (await (
      await fetch(`${desktop.url}/api/chat/stream`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          session_id: "sess-1",
          message: "第二轮问题，分支不应复制我",
          persona: "arona",
          model: modelJson.id,
        }),
      })
    ).json()) as any;
    await (
      await fetch(
        `${desktop.url}/api/chat/stream/events?session_id=sess-1&job_id=${encodeURIComponent(turn2Sub.job_id)}&cursor=`,
        { headers: { Authorization: `Bearer ${token}` } },
      )
    ).text();

    const parentMsgsBefore = ((await (await fetch(`${desktop.url}/api/sessions/sess-1/messages`, { headers: authHeaders })).json()) as any)
      .messages;
    assert.equal(parentMsgsBefore.length, 4);
    const forkAnchorId = parentMsgsBefore[1].id;

    const forkRes = await fetch(`${desktop.url}/api/sessions/sess-1/fork`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ message_id: forkAnchorId }),
    });
    assert.equal(forkRes.status, 200);
    const forkJson = (await forkRes.json()) as any;
    assert.equal(forkJson.session.parent_session_id, "sess-1");
    assert.equal(forkJson.session.forked_from_message_id, forkAnchorId);
    assert.equal(forkJson.messages.length, 2);
    assert.equal(forkJson.messages[0].attachments.length, 1);
    assert.equal(forkJson.messages[0].attachments[0].file_name, "notes.txt");
    assert.doesNotMatch(JSON.stringify(forkJson.messages), /分支不应复制我/);

    const parentMsgsAfterFork = ((await (await fetch(`${desktop.url}/api/sessions/sess-1/messages`, { headers: authHeaders })).json()) as any)
      .messages;
    assert.equal(parentMsgsAfterFork.length, 4);

    // 10. BTW side chat streams independently with thinking stripped & NEVER pollutes parent session
    const btwRes = await fetch(`${desktop.url}/api/chat/btw/stream`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        session_id: "sess-1",
        anchor_messages: [
          { role: "user", content: parentMsgsBefore[0].content },
          { role: "assistant", content: parentMsgsBefore[1].content },
        ],
        btw_messages: [{ role: "user", content: "侧聊追问：请确认思考已被过滤" }],
        persona: "plana",
        model: ossModel.id,
      }),
    });
    assert.equal(btwRes.status, 200);
    const btwSse = await btwRes.text();
    assert.doesNotMatch(btwSse, /SYNTHETIC_ORPHAN_PREFIX|SYNTHETIC_LONG_ATTRIBUTE_THOUGHT|<think attr=/);
    const btwVisible = btwSse
      .split("\n")
      .filter((line) => line.startsWith("data: ") && line !== "data: [DONE]")
      .map((line) => JSON.parse(line.slice(6)))
      .filter((event) => event.type === "content_delta")
      .map((event) => event.content_delta ?? "")
      .join("");
    assert.equal(btwVisible, "老师，写法是 `<think>正文</think>` 与：\n~~~xml\n<think>围栏正文</think>\n~~~\n开源模型已就绪！");
    assert.match(btwSse, /开源模型已就绪/);
    assert.match(btwSse, /`<think>正文<\/think>`/);
    assert.match(btwSse, /"type":"done"/);

    // Confirm parent session is untouched by BTW
    const parentMsgsAfterBtw = ((await (await fetch(`${desktop.url}/api/sessions/sess-1/messages`, { headers: authHeaders })).json()) as any)
      .messages;
    assert.equal(parentMsgsAfterBtw.length, 4);

    // 11. Promote BTW thread into a standalone persisted session via /api/sessions/import
    const importRes = await fetch(`${desktop.url}/api/sessions/import`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        title: "侧聊转正测试 (侧聊)",
        parent_session_id: "sess-1",
        forked_from_message_id: forkAnchorId,
        messages: [
          { role: "user", content: "侧聊独立问题" },
          { role: "assistant", content: "侧聊独立回答", persona: "plana", model: "Qwen3 Local OSS" },
        ],
      }),
    });
    assert.equal(importRes.status, 200);
    const importJson = (await importRes.json()) as any;
    assert.equal(importJson.session.parent_session_id, "sess-1");
    assert.equal(importJson.messages.length, 2);
    assert.equal(importJson.messages[1].persona, "plana");

    // 12. Edit first user message in the forked session & resend (truncates later reply, keeps attachments)
    const editedUserId = forkJson.messages[0].id;
    const editSub = (await (
      await fetch(`${desktop.url}/api/chat/stream`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          session_id: forkJson.session.id,
          message: "编辑后的用户提问",
          attachments: forkJson.messages[0].attachments,
          request_source: "edit_message",
          edit_user_message_id: editedUserId,
          persona: "arona",
          model: modelJson.id,
        }),
      })
    ).json()) as any;
    await (
      await fetch(
        `${desktop.url}/api/chat/stream/events?session_id=${encodeURIComponent(forkJson.session.id)}&job_id=${encodeURIComponent(editSub.job_id)}&cursor=`,
        { headers: { Authorization: `Bearer ${token}` } },
      )
    ).text();

    const editedMsgs = ((await (await fetch(`${desktop.url}/api/sessions/${encodeURIComponent(forkJson.session.id)}/messages`, { headers: authHeaders })).json()) as any)
      .messages;
    assert.equal(editedMsgs.length, 2);
    assert.equal(editedMsgs[0].id, editedUserId);
    assert.equal(editedMsgs[0].content, "编辑后的用户提问");
    assert.equal(editedMsgs[0].attachments.length, 1);

    // 13. Restart again and verify fork lineage + imported session + profile setting survived disk persistence
    await desktop.close();
    desktop = await startLocalServer({ dataDir, frontendDir, authToken: token, version: "1.0.0" });
    const meReload = (await (await fetch(`${desktop.url}/api/auth/me`, { headers: authHeaders })).json()) as any;
    assert.equal(meReload.profile.persona_idle_actions_enabled, false);
    const sessionsReload = (await (await fetch(`${desktop.url}/api/sessions`, { headers: authHeaders })).json()) as any;
    const persistedFork = sessionsReload.sessions.find((s: any) => s.id === forkJson.session.id);
    assert.ok(persistedFork);
    assert.equal(persistedFork.parent_session_id, "sess-1");
    assert.equal(persistedFork.forked_from_message_id, forkAnchorId);
    const persistedImport = sessionsReload.sessions.find((s: any) => s.id === importJson.session.id);
    assert.ok(persistedImport);
  } finally {
    await desktop.close();
    await upstream.close();
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});
