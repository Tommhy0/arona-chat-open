import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Message, Session } from "@arona-chat/shared";
import { startLocalServer } from "../../desktop/src/local-server.ts";

// Provide minimal browser globals when running frontend Zustand store under Node test runner
if (typeof (globalThis as any).window === "undefined") {
  const mem = new Map<string, string>();
  const storage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)); },
    removeItem: (k: string) => { mem.delete(k); },
    clear: () => { mem.clear(); },
  };
  (globalThis as any).localStorage = storage;
  (globalThis as any).sessionStorage = storage;
  (globalThis as any).window = {
    setTimeout,
    clearTimeout,
    localStorage: storage,
    sessionStorage: storage,
    location: { origin: "http://127.0.0.1", pathname: "/", search: "", hash: "" },
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => true,
  };
}

const { useStore } = await import("../../frontend/src/store/useStore.ts");

function makeMessage(id: string, sessionId: string, role: "user" | "assistant", content: string, persona: "arona" | "plana" | null = null): Message {
  return {
    id,
    session_id: sessionId,
    role,
    content,
    attachments: [],
    created_at: Date.now(),
    model: role === "assistant" ? "mock-model" : null,
    persona: role === "assistant" ? persona : null,
    reasoning_summary: null,
  };
}

function makeSseResponse(chunks: Array<{ delayMs?: number; payload: Record<string, unknown> }>): {
  response: Response;
  release: () => void;
  holdPromise: Promise<void>;
} {
  let releaseFn!: () => void;
  const holdPromise = new Promise<void>((resolve) => {
    releaseFn = resolve;
  });
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      for (const item of chunks) {
        if (item.delayMs === -1) {
          await holdPromise;
        } else if (item.delayMs && item.delayMs > 0) {
          await new Promise((r) => setTimeout(r, item.delayMs));
        }
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(item.payload)}\n\n`));
      }
      controller.close();
    },
  });
  return {
    response: new Response(stream, {
      status: 200,
      headers: { "Content-Type": "text/event-stream; charset=utf-8" },
    }),
    release: releaseFn,
    holdPromise,
  };
}

function createHarnessStore(initialSessionId: string, initialMessages: Message[]) {
  const toasts: Array<{ message: string; type: string }> = [];
  useStore.setState({
    previewMode: false,
    token: "synthetic-btw-test-token",
    sessionId: initialSessionId,
    sessions: [
      { id: "sess-a", title: "Session A", created_at: 1000, archived_at: null, pinned_at: null } as Session,
      { id: "sess-b", title: "Session B", created_at: 2000, archived_at: null, pinned_at: null } as Session,
    ],
    messages: initialMessages,
    selectedPersona: "arona",
    selectedModel: "mock-model",
    models: [{ id: "mock-model", name: "Mock Model" }],
    btwOpen: false,
    btwActiveThreadKey: null,
    btwThreadsByKey: {},
    btwLastThreadKeyBySession: {},
    btwAnchorSessionId: null,
    btwAnchorMessageId: null,
    btwAnchorLabel: null,
    btwAnchorSnapshot: [],
    btwUseAnchorContext: true,
    btwPersona: "arona",
    btwMessages: [],
    btwStreaming: false,
    btwStreamingContent: "",
    btwError: null,
    btwDraftBySession: {},
    pushToast: (message: string, type = "info") => {
      toasts.push({ message, type });
    },
  } as any);
  return { store: useStore, toasts };
}

test("BTW global reopen across sessions A -> B strictly isolates thread history and anchor snapshots", async () => {
  const msgsA = [
    makeMessage("a-u1", "sess-a", "user", "SESSION_A_SECRET_QUESTION"),
    makeMessage("a-a1", "sess-a", "assistant", "SESSION_A_SECRET_ANSWER", "arona"),
  ];
  const msgsB = [
    makeMessage("b-u1", "sess-b", "user", "SESSION_B_PUBLIC_QUESTION"),
    makeMessage("b-a1", "sess-b", "assistant", "SESSION_B_PUBLIC_ANSWER", "plana"),
  ];

  const capturedBodies: Array<Record<string, any>> = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (_input: any, init?: any) => {
    const body = JSON.parse(String(init?.body || "{}"));
    capturedBodies.push(body);
    const lastBtw = body.btw_messages?.[body.btw_messages.length - 1]?.content || "";
    const { response } = makeSseResponse([
      { payload: { type: "content_delta", content_delta: `REPLY_FOR_${lastBtw}` } },
      { payload: { type: "done", model: "Mock Model" } },
    ]);
    return response;
  }) as typeof fetch;

  try {
    const { store } = createHarnessStore("sess-a", msgsA);

    // 1. In Session A: open global BTW, chat, then close BTW
    store.getState().openBtw(null);
    assert.equal(store.getState().btwAnchorSessionId, "sess-a");
    await store.getState().sendBtwMessage("A_SIDE_Q1");
    assert.equal(store.getState().btwMessages.length, 2);
    assert.equal(store.getState().btwMessages[1].content, "REPLY_FOR_A_SIDE_Q1");
    store.getState().closeBtw();

    // 2. Switch main view to Session B, then reopen BTW via global dock button openBtw(null)
    store.setState({ sessionId: "sess-b", messages: msgsB });
    store.getState().openBtw(null);

    assert.equal(store.getState().btwAnchorSessionId, "sess-b");
    assert.equal(store.getState().btwMessages.length, 0, "Session A BTW messages MUST NOT bleed into Session B");
    assert.ok(
      store.getState().btwAnchorSnapshot.every((m: any) => !m.content.includes("SESSION_A_SECRET")),
      "Session B anchor snapshot must only contain Session B messages",
    );

    // 3. Send a BTW message in Session B and verify outgoing request body has ZERO Session A leakage
    await store.getState().sendBtwMessage("B_SIDE_Q1");
    assert.equal(capturedBodies.length, 2);
    const reqB = capturedBodies[1];
    assert.equal(reqB.session_id, "sess-b");
    assert.doesNotMatch(JSON.stringify(reqB), /SESSION_A_SECRET|A_SIDE_Q1|REPLY_FOR_A_SIDE_Q1/);
    assert.match(JSON.stringify(reqB.anchor_messages), /SESSION_B_PUBLIC_QUESTION/);
    assert.deepEqual(reqB.btw_messages, [{ role: "user", content: "B_SIDE_Q1" }]);

    // 4. Return to Session A and reopen global BTW: Session A's own BTW thread is still preserved cleanly
    store.getState().closeBtw();
    store.setState({ sessionId: "sess-a", messages: msgsA });
    store.getState().openBtw(null);
    assert.equal(store.getState().btwAnchorSessionId, "sess-a");
    assert.equal(store.getState().btwMessages.length, 2);
    assert.equal(store.getState().btwMessages[0].content, "A_SIDE_Q1");
    assert.equal(store.getState().btwMessages[1].content, "REPLY_FOR_A_SIDE_Q1");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("BTW in-flight stream keeps immutable ownership when re-anchoring or switching sessions mid-stream", async () => {
  const msgsA = [
    makeMessage("a-u1", "sess-a", "user", "A_TURN_1_USER"),
    makeMessage("a-a1", "sess-a", "assistant", "A_TURN_1_ASSISTANT", "arona"),
    makeMessage("a-u2", "sess-a", "user", "A_TURN_2_USER"),
    makeMessage("a-a2", "sess-a", "assistant", "A_TURN_2_ASSISTANT", "arona"),
  ];
  const msgsB = [
    makeMessage("b-u1", "sess-b", "user", "B_TURN_1_USER"),
    makeMessage("b-a1", "sess-b", "assistant", "B_TURN_1_ASSISTANT", "plana"),
  ];

  const slowStream = makeSseResponse([
    { payload: { type: "content_delta", content_delta: "SLOW_A2_PART1_" } },
    { delayMs: -1, payload: { type: "content_delta", content_delta: "SLOW_A2_PART2" } },
    { payload: { type: "done", model: "Mock Model" } },
  ]);

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => slowStream.response) as typeof fetch;

  try {
    const { store } = createHarnessStore("sess-a", msgsA);

    // 1. Anchor explicitly on a-a2 and begin slow streaming BTW request
    store.getState().openBtw("a-a2");
    assert.equal(store.getState().btwAnchorMessageId, "a-a2");
    assert.equal(store.getState().btwAnchorSnapshot.length, 4);

    const inflightPromise = store.getState().sendBtwMessage("SLOW_A2_QUESTION");
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(store.getState().btwStreaming, true);

    // 2. While A:a-a2 is still streaming, explicitly re-anchor to a-a1 in the SAME session
    store.getState().openBtw("a-a1");
    assert.equal(store.getState().btwAnchorSessionId, "sess-a");
    assert.equal(store.getState().btwAnchorMessageId, "a-a1");
    assert.equal(store.getState().btwAnchorSnapshot.length, 2);
    assert.equal(store.getState().btwStreaming, false, "Re-anchoring must NOT inherit another anchor's in-flight stream");
    assert.equal(store.getState().btwMessages.length, 0);

    // 3. Switch to Session B and open BTW while A:a-a2 is STILL streaming
    store.setState({ sessionId: "sess-b", messages: msgsB });
    store.getState().openBtw(null);
    assert.equal(store.getState().btwAnchorSessionId, "sess-b");
    assert.equal(store.getState().btwStreaming, false);
    assert.equal(store.getState().btwMessages.length, 0);

    // 4. Let A:a-a2 slow stream finish while user is viewing Session B's BTW
    slowStream.release();
    await inflightPromise;

    // Session B's BTW view MUST remain completely untouched
    assert.equal(store.getState().btwAnchorSessionId, "sess-b");
    assert.equal(store.getState().btwMessages.length, 0, "Delayed reply from A:a-a2 MUST NOT append into Session B");
    assert.equal(store.getState().btwStreaming, false);

    // Returning to Session A anchor a-a1 MUST also stay untouched
    store.setState({ sessionId: "sess-a", messages: msgsA });
    store.getState().openBtw("a-a1");
    assert.equal(store.getState().btwMessages.length, 0, "Delayed reply from A:a-a2 MUST NOT append into A:a-a1");

    // Returning to original anchor A:a-a2 shows the completed reply safely recorded under its immutable owner!
    store.getState().openBtw("a-a2");
    assert.equal(store.getState().btwAnchorMessageId, "a-a2");
    assert.equal(store.getState().btwMessages.length, 2);
    assert.equal(store.getState().btwMessages[0].content, "SLOW_A2_QUESTION");
    assert.equal(store.getState().btwMessages[1].content, "SLOW_A2_PART1_SLOW_A2_PART2");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("main-thread slow stream is NOT cancelled by concurrent BTW open/send/close and follow-up main turn has zero side-chat leakage", async () => {
  const upstreamRequests: Array<{ body: any }> = [];
  const upstream = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      const parsed = raw ? JSON.parse(raw) : {};
      upstreamRequests.push({ body: parsed });

      if (req.url === "/v1/chat/completions" && req.method === "POST") {
        if (parsed.stream === false) {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ choices: [{ message: { content: "并发隔离测试" } }] }));
          return;
        }
        const userMsgs = (parsed.messages || []).filter((m: any) => m.role === "user");
        const lastUser = String(userMsgs[userMsgs.length - 1]?.content || "");
        res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8" });

        if (lastUser.includes("[SLOW_MAIN]")) {
          const pieces = ["主线第一段、", "主线第二段、", "主线第三段、", "主线完整结束！"];
          const timers: ReturnType<typeof setTimeout>[] = [];
          pieces.forEach((p, idx) => {
            timers.push(
              setTimeout(() => {
                if (!res.writableEnded) {
                  res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: p } }] })}\n\n`);
                }
              }, 80 + idx * 140),
            );
          });
          timers.push(
            setTimeout(() => {
              if (!res.writableEnded) {
                res.write("data: [DONE]\n\n");
                res.end();
              }
            }, 700),
          );
          res.on("close", () => timers.forEach(clearTimeout));
          return;
        }

        if (lastUser.includes("BTW_SIDE_MARKER_991")) {
          res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: "<think>侧聊隐藏思考</think>侧聊独立答复_BTW_REPLY_991" } }] })}\n\n`);
          res.write("data: [DONE]\n\n");
          res.end();
          return;
        }

        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: "主线第二轮正常回复" } }] })}\n\n`);
        res.write("data: [DONE]\n\n");
        res.end();
        return;
      }

      res.writeHead(404);
      res.end("Not found");
    });
  });

  await new Promise<void>((resolve) => upstream.listen(0, "127.0.0.1", () => resolve()));
  const addr = upstream.address();
  const upstreamUrl = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}`;

  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "arona-btw-concurrency-"));
  const dataDir = path.join(tempRoot, "data");
  const frontendDir = path.join(tempRoot, "frontend");
  fs.mkdirSync(frontendDir, { recursive: true });
  fs.writeFileSync(path.join(frontendDir, "index.html"), "<!doctype html><title>Test</title>", "utf8");

  const token = "btw-concurrency-token";
  const desktop = await startLocalServer({ dataDir, frontendDir, authToken: token, version: "1.0.0" });
  const authHeaders = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

  try {
    const prov = (await (
      await fetch(`${desktop.url}/api/settings/ai-providers`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          name: "Local Slow Mock",
          endpoint: `${upstreamUrl}/v1`,
          api_key: "sk-local-synthetic",
          protocol: "openai-chat",
        }),
      })
    ).json()) as any;
    const model = (await (
      await fetch(`${desktop.url}/api/settings/ai-models`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          provider_id: prov.id,
          model_id: "slow-mock-model",
          name: "Slow Mock",
        }),
      })
    ).json()) as any;

    // 1. Start slow main-thread stream
    const mainSubmit = (await (
      await fetch(`${desktop.url}/api/chat/stream`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          session_id: "sess-main",
          message: "[SLOW_MAIN] 请缓慢输出主线回复",
          persona: "arona",
          model: model.id,
        }),
      })
    ).json()) as any;

    const mainSsePromise = fetch(
      `${desktop.url}/api/chat/stream/events?session_id=sess-main&job_id=${encodeURIComponent(mainSubmit.job_id)}&cursor=`,
      { headers: { Authorization: `Bearer ${token}` } },
    ).then((r) => r.text());

    // 2. While main stream is actively running (~120ms), execute a full independent BTW turn AND an aborted BTW turn
    await new Promise((r) => setTimeout(r, 120));
    const btwRes = await fetch(`${desktop.url}/api/chat/btw/stream`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        session_id: "sess-main",
        anchor_messages: [{ role: "user", content: "[SLOW_MAIN] 请缓慢输出主线回复" }],
        btw_messages: [{ role: "user", content: "顺便问一句 BTW_SIDE_MARKER_991" }],
        persona: "plana",
        model: model.id,
      }),
    });
    assert.equal(btwRes.status, 200);
    const btwSse = await btwRes.text();
    assert.match(btwSse, /侧聊独立答复_BTW_REPLY_991/);
    assert.doesNotMatch(btwSse, /侧聊隐藏思考/);

    // 3. Wait for slow main-thread stream to complete intact (NEVER cancelled by BTW!)
    const mainSse = await mainSsePromise;
    assert.match(mainSse, /"type":"job_completed"/);
    assert.match(mainSse, /主线第一段、主线第二段、主线第三段、主线完整结束！/);

    // 4. Verify persisted main session messages have ZERO side-chat leakage
    const mainMsgs = ((await (await fetch(`${desktop.url}/api/sessions/sess-main/messages`, { headers: authHeaders })).json()) as any)
      .messages;
    assert.equal(mainMsgs.length, 2);
    assert.doesNotMatch(JSON.stringify(mainMsgs), /BTW_SIDE_MARKER_991|BTW_REPLY_991/);

    // 5. Send a follow-up main turn and inspect upstream payload to prove zero side-chat contamination
    const followUpSub = (await (
      await fetch(`${desktop.url}/api/chat/stream`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          session_id: "sess-main",
          message: "主线第二轮确认",
          persona: "arona",
          model: model.id,
        }),
      })
    ).json()) as any;
    const followUpSse = await (
      await fetch(
        `${desktop.url}/api/chat/stream/events?session_id=sess-main&job_id=${encodeURIComponent(followUpSub.job_id)}&cursor=`,
        { headers: { Authorization: `Bearer ${token}` } },
      )
    ).text();
    assert.match(followUpSse, /主线第二轮正常回复/);

    const followUpUpstreamReq = upstreamRequests.find(
      (r) => r.body?.stream === true && JSON.stringify(r.body?.messages || []).includes("主线第二轮确认"),
    );
    assert.ok(followUpUpstreamReq, "Expected follow-up main turn upstream request");
    assert.doesNotMatch(
      JSON.stringify(followUpUpstreamReq.body.messages),
      /BTW_SIDE_MARKER_991|BTW_REPLY_991/,
      "Follow-up main request MUST NOT include any BTW side-chat markers or replies",
    );
  } finally {
    await desktop.close();
    await new Promise<void>((r) => {
      upstream.closeAllConnections?.();
      upstream.close(() => r());
    });
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});

test("BTW syncBtwForSession and promoteBtwToSession keep sibling sessions' threads and lineage intact", async () => {
  const msgsA = [
    makeMessage("a-u1", "sess-a", "user", "A_PROMPT"),
    makeMessage("a-a1", "sess-a", "assistant", "A_ANSWER", "arona"),
  ];
  const msgsB = [
    makeMessage("b-u1", "sess-b", "user", "B_PROMPT"),
    makeMessage("b-a1", "sess-b", "assistant", "B_ANSWER", "plana"),
  ];

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: any, init?: any) => {
    const url = String(input);
    const body = JSON.parse(String(init?.body || "{}"));
    if (url.endsWith("/api/sessions/import")) {
      return new Response(
        JSON.stringify({
          session: {
            id: "promoted-a",
            title: body.title,
            created_at: Date.now(),
            archived_at: null,
            pinned_at: null,
            parent_session_id: body.parent_session_id,
            forked_from_message_id: body.forked_from_message_id,
            forked_at: Date.now(),
          },
          messages: body.messages.map((m: any, idx: number) =>
            makeMessage(`imp-${idx}`, "promoted-a", m.role, m.content, m.persona ?? null),
          ),
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    const lastBtw = body.btw_messages?.[body.btw_messages.length - 1]?.content || "";
    const { response } = makeSseResponse([
      { payload: { type: "content_delta", content_delta: `ANS_${lastBtw}` } },
      { payload: { type: "done", model: "Mock Model" } },
    ]);
    return response;
  }) as typeof fetch;

  try {
    const { store } = createHarnessStore("sess-a", msgsA);

    // Build BTW thread in A while drawer stays open
    store.getState().openBtw("a-a1");
    await store.getState().sendBtwMessage("A_PROMOTE_ME");
    assert.equal(store.getState().btwMessages.length, 2);

    // Switch to B while drawer stays open -> syncBtwForSession swaps cleanly to B's isolated BTW
    store.setState({ sessionId: "sess-b", messages: msgsB });
    store.getState().syncBtwForSession("sess-b", msgsB);
    assert.equal(store.getState().btwOpen, true);
    assert.equal(store.getState().btwAnchorSessionId, "sess-b");
    assert.equal(store.getState().btwMessages.length, 0);
    await store.getState().sendBtwMessage("B_KEEP_ME");
    assert.equal(store.getState().btwMessages.length, 2);

    // Switch back to A -> promote A's BTW thread -> B's BTW thread MUST remain preserved!
    store.setState({ sessionId: "sess-a", messages: msgsA });
    store.getState().syncBtwForSession("sess-a", msgsA);
    assert.equal(store.getState().btwMessages[0].content, "A_PROMOTE_ME");

    const promoted = await store.getState().promoteBtwToSession();
    assert.ok(promoted);
    assert.equal(promoted.parent_session_id, "sess-a");
    assert.equal(promoted.forked_from_message_id, "a-a1");

    // Verify B's saved BTW thread was NOT wiped when A's BTW thread was promoted
    store.setState({ sessionId: "sess-b", messages: msgsB });
    store.getState().openBtw(null);
    assert.equal(store.getState().btwAnchorSessionId, "sess-b");
    assert.equal(store.getState().btwMessages.length, 2);
    assert.equal(store.getState().btwMessages[0].content, "B_KEEP_ME");
  } finally {
    globalThis.fetch = originalFetch;
  }
});
