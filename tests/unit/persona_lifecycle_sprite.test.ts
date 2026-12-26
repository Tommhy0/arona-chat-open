import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import {
  ARONA_ANGRY_OVERLAY,
  ARONA_MILK_OVERLAY,
  ARONA_NAP_OVERLAY,
  ARONA_SPRITE_MANIFEST,
  ARONA_STARTLED_OVERLAY,
  DUO_INTERACTION_OVERLAY,
  PERSONA_VISUAL_ASSETS,
  PLANA_SIT_OVERLAY,
  PLANA_SPRITE_MANIFEST,
  getPersonaVisualAsset,
  resolvePersonaSpritePlayback,
  resolvePlaybackFrameRect,
  type PersonaVisualMode,
} from "../../frontend/src/utils/personaAssets";
import {
  computePatrolKinematics,
  createInitialIdleState,
  getIdleActionCopy,
  interruptIdleAction,
  selectNextIdleAction,
  startIdleAction,
  triggerWakeFromNap,
} from "../../frontend/src/utils/personaIdleScheduler";
import {
  advanceSubmittingToThinking,
  advanceToResponding,
  createLifecycleEntry,
  getPersonaPhaseCopy,
  isolateLifecycleOnPersonaSwitch,
  isolateLifecycleOnSessionSwitch,
  resolveCompletionLifecyclePhase,
  resolveVisibleSessionLifecycle,
  settleTransientLifecycle,
  shouldTriggerAronaAngryFromVisibleReply,
} from "../../frontend/src/utils/personaLifecycle";

function sha256File(filePath: string): { sha256: string; buf: Buffer } {
  const buf = fs.readFileSync(filePath);
  const sha256 = crypto.createHash("sha256").update(buf).digest("hex");
  return { sha256, buf };
}

test("Arona base atlas, Arona angry strip, and Plana atlas/avatar/manifest all match verified SHA-256 and PNG dimensions", () => {
  const personasDir = path.join(process.cwd(), "frontend", "public", "ba-next", "personas");

  // 1. Arona base atlas (untouched)
  const aronaPng = sha256File(path.join(personasDir, "arona", "arona-spritesheet.png"));
  assert.equal(aronaPng.sha256, ARONA_SPRITE_MANIFEST.sourceSha256);
  assert.equal(aronaPng.buf.readUInt32BE(16), 192 * 8);
  assert.equal(aronaPng.buf.readUInt32BE(20), 208 * 11);

  // 2. Arona independent rare angry strip (6x1, 1152x208, 1860ms one-shot)
  const angryPng = sha256File(path.join(personasDir, "arona", "arona-angry-strip.png"));
  assert.equal(angryPng.sha256, ARONA_ANGRY_OVERLAY.sourceSha256);
  assert.equal(angryPng.buf.readUInt32BE(16), 192 * 6);
  assert.equal(angryPng.buf.readUInt32BE(20), 208);

  const angryManifest = JSON.parse(
    fs.readFileSync(path.join(personasDir, "arona", "arona-angry-manifest.json"), "utf8"),
  );
  assert.equal(angryManifest.sha256, ARONA_ANGRY_OVERLAY.sourceSha256);
  assert.equal(angryManifest.states.angry.loop, false);
  const angryDurationMs = angryManifest.states.angry.frames.reduce((s: number, f: any) => s + f.durationMs, 0);
  assert.equal(angryDurationMs, 1860);

  // 3. Plana independent atlas (1536x2288, 8x11, 192x208), transparent avatar (256x256), and manifest
  const planaAtlas = sha256File(path.join(personasDir, "plana", "plana-atlas.png"));
  assert.equal(planaAtlas.sha256, "873d097b73c1f3f53d961ffa9e1facf95f9036aeb53affad120c80c1c39c8cbb");
  assert.equal(planaAtlas.buf.readUInt32BE(16), 192 * 8);
  assert.equal(planaAtlas.buf.readUInt32BE(20), 208 * 11);

  const planaAvatar = sha256File(path.join(personasDir, "plana", "plana-avatar.png"));
  assert.equal(planaAvatar.sha256, "72c2c0279d2278b8d284841ba3295c78064d994b4c815ed0d3f1b918e0f4d101");
  assert.equal(planaAvatar.buf.readUInt32BE(16), 256);
  assert.equal(planaAvatar.buf.readUInt32BE(20), 256);

  const planaManifestFile = sha256File(path.join(personasDir, "plana", "plana-manifest.json"));
  assert.equal(planaManifestFile.sha256, "1cc0990b88ba8326a6d8f7d98791c3633cd3ae99bfbd38b57e33934a7311eff2");
  const diskPlana = JSON.parse(planaManifestFile.buf.toString("utf8"));
  assert.deepEqual(
    diskPlana.states.idle.frames,
    PLANA_SPRITE_MANIFEST.states.idle.frames,
  );
  assert.deepEqual(
    diskPlana.states.success.frames,
    PLANA_SPRITE_MANIFEST.states.success.frames,
  );
});

test("Arona and Plana use completely independent assets and default stays strictly neutral", () => {
  assert.equal(getPersonaVisualAsset("default"), null);
  assert.equal(getPersonaVisualAsset(null), null);
  assert.equal(getPersonaVisualAsset(undefined), null);

  const arona = PERSONA_VISUAL_ASSETS.arona;
  const plana = PERSONA_VISUAL_ASSETS.plana;
  assert.ok(arona.spriteSheetUrl?.includes("/personas/arona/arona-spritesheet.png"));
  assert.ok(plana.spriteSheetUrl?.includes("/personas/plana/plana-atlas.png"));
  assert.ok(plana.portraitUrl?.includes("/personas/plana/plana-avatar.png"));
  assert.notEqual(plana.spriteSheetUrl, arona.spriteSheetUrl);
  assert.notEqual(plana.portraitUrl, arona.portraitUrl);
});

test("Plana playback uses exact per-frame durationMs and NEVER samples blank rows 9-10", () => {
  const plana = PERSONA_VISUAL_ASSETS.plana;
  const allModes: PersonaVisualMode[] = [
    "idle",
    "greeting",
    "submitting",
    "thinking",
    "responding",
    "success",
    "cancelled",
    "error",
    "angry",
  ];

  for (const mode of allModes) {
    const pb = resolvePersonaSpritePlayback(plana, mode)!;
    assert.ok(pb, `Plana playback should resolve for ${mode}`);
    assert.equal(pb.sheetUrl, "/ba-next/personas/plana/plana-atlas.png");
    for (const frame of pb.frames) {
      assert.ok(frame.rowIndex >= 0 && frame.rowIndex <= 8, `Plana ${mode} sampled blank row ${frame.rowIndex}`);
      assert.ok(frame.columnIndex >= 0 && frame.columnIndex < 8);
    }
    assert.ok(pb.reducedMotionFrame >= 0 && pb.reducedMotionFrame < pb.frames.length);
  }

  assert.equal(resolvePersonaSpritePlayback(plana, "greeting")!.clipName, "wave");
  assert.equal(resolvePersonaSpritePlayback(plana, "responding")!.clipName, "responding");
  assert.equal(resolvePersonaSpritePlayback(plana, "responding")!.frames[0].rowIndex, 2);
  assert.equal(resolvePersonaSpritePlayback(plana, "thinking")!.frames[0].rowIndex, 7);
  assert.equal(resolvePersonaSpritePlayback(plana, "success")!.totalDurationMs, 1200);
  assert.equal(resolvePersonaSpritePlayback(plana, "error")!.clipName, "concern");
  assert.equal(resolvePersonaSpritePlayback(plana, "error")!.frames[0].rowIndex, 5);
  // Plana never triggers Arona's angry strip
  assert.equal(resolvePersonaSpritePlayback(plana, "angry")!.clipName, "idle");
});

test("Arona playback maps lifecycle clips cleanly and routes angry to independent 6-frame strip", () => {
  const arona = PERSONA_VISUAL_ASSETS.arona;
  const angryPb = resolvePersonaSpritePlayback(arona, "angry")!;
  assert.equal(angryPb.clipName, "angry");
  assert.equal(angryPb.sheetUrl, "/ba-next/personas/arona/arona-angry-strip.png");
  assert.equal(angryPb.frames.length, 6);
  assert.equal(angryPb.loop, false);
  assert.equal(angryPb.totalDurationMs, 1860);
  assert.equal(angryPb.reducedMotionFrame, 2);
  assert.deepEqual(resolvePlaybackFrameRect(angryPb, 2), {
    row: 0,
    column: 2,
    sx: 384,
    sy: 0,
    sw: 192,
    sh: 208,
  });

  // Base Arona atlas stays intact for standard lifecycle states
  const thinkingPb = resolvePersonaSpritePlayback(arona, "thinking")!;
  assert.equal(thinkingPb.sheetUrl, "/ba-next/personas/arona/arona-spritesheet.png");
  assert.deepEqual(resolvePlaybackFrameRect(thinkingPb, 3), {
    row: 7,
    column: 3,
    sx: 576,
    sy: 1456,
    sw: 192,
    sh: 208,
  });
  assert.equal(resolvePersonaSpritePlayback(arona, "success")!.loop, false);
  assert.equal(resolvePersonaSpritePlayback(arona, "error")!.loop, false);
  assert.equal(resolvePersonaSpritePlayback(arona, "cancelled")!.loop, false);
});

test("Arona rare angry trigger is ultra-strict: only explicit visible roleplay marker, never thinking/errors/corrections/Plana", () => {
  // Valid explicit visible roleplay triggers for Arona
  assert.equal(shouldTriggerAronaAngryFromVisibleReply("arona", "（气鼓鼓）老师怎么又把草莓牛奶喝光啦！"), true);
  assert.equal(shouldTriggerAronaAngryFromVisibleReply("arona", "哼，才没有偷懒呢！(鼓起腮帮子)"), true);
  assert.equal(shouldTriggerAronaAngryFromVisibleReply("arona", "Sensei, that's unfair! (pouting)"), true);
  assert.equal(resolveCompletionLifecyclePhase("arona", "（气鼓鼓）老师不要欺负阿罗娜嘛！"), "angry");

  // MUST NOT trigger for Plana or Default
  assert.equal(shouldTriggerAronaAngryFromVisibleReply("plana", "（气鼓鼓）测试"), false);
  assert.equal(shouldTriggerAronaAngryFromVisibleReply("default", "（气鼓鼓）测试"), false);
  assert.equal(resolveCompletionLifecyclePhase("plana", "（气鼓鼓）测试"), "success");

  // MUST NOT trigger from hidden thinking text!
  assert.equal(
    shouldTriggerAronaAngryFromVisibleReply("arona", "<think>（气鼓鼓）内部思考标记绝对不可触发</think>\n\n好的老师，阿罗娜明白了！"),
    false,
  );

  // MUST NOT trigger from literal code examples in Markdown
  assert.equal(
    shouldTriggerAronaAngryFromVisibleReply("arona", "文档里用 `（气鼓鼓）` 表示示例：\n~~~\n（气鼓鼓）\n~~~"),
    false,
  );

  // MUST NOT trigger on teacher corrections, apologies, ordinary emotions, errors, or cancellations
  assert.equal(
    shouldTriggerAronaAngryFromVisibleReply("arona", "对不起老师，这里确实是阿罗娜算错了，马上为您修正！"),
    false,
  );
  assert.equal(
    shouldTriggerAronaAngryFromVisibleReply("arona", "虽然有点小失落，但阿罗娜会继续努力的！"),
    false,
  );
  assert.equal(resolveCompletionLifecyclePhase("arona", "好的老师，已经帮您排查完 Bug 啦！"), "success");
});

test("request lifecycle transitions and session/persona isolation work across all states including one-shot angry", () => {
  let entry = createLifecycleEntry(null, "sess-a", "arona", "submitting", null, 1000);
  const submitSeq = entry.seq;
  assert.equal(advanceSubmittingToThinking(entry, submitSeq + 99, 1900), entry);

  entry = advanceSubmittingToThinking(entry, submitSeq, 1900)!;
  assert.equal(entry.phase, "thinking");

  entry = advanceToResponding(entry, "sess-a", "arona", 2400);
  assert.equal(entry.phase, "responding");

  const successEntry = createLifecycleEntry(entry, "sess-a", "arona", "success", null, 3200);
  assert.equal(settleTransientLifecycle(successEntry, successEntry.seq), null);

  const angryEntry = createLifecycleEntry(entry, "sess-a", "arona", "angry", null, 3300);
  assert.equal(settleTransientLifecycle(angryEntry, angryEntry.seq), null);
  assert.equal(isolateLifecycleOnSessionSwitch(angryEntry, "sess-b"), null);
  assert.equal(isolateLifecycleOnPersonaSwitch(angryEntry, "plana"), null);

  const cancelledEntry = createLifecycleEntry(entry, "sess-a", "plana", "cancelled", null, 3400);
  assert.equal(settleTransientLifecycle(cancelledEntry, cancelledEntry.seq), null);

  const errorEntry = createLifecycleEntry(entry, "sess-a", "arona", "error", "HTTP 500", 3500);
  assert.equal(settleTransientLifecycle(errorEntry, errorEntry.seq), errorEntry);

  // Session isolation while another session streams
  const aronaThinking = createLifecycleEntry(null, "sess-a", "arona", "thinking");
  const viewB = resolveVisibleSessionLifecycle({
    entry: aronaThinking,
    currentSessionId: "sess-b",
    selectedPersona: "plana",
    sendingMessage: true,
    streamingSessionId: "sess-a",
    streamingPersona: "arona",
    visibleStreamingText: "",
    hasActiveFailure: false,
    hasActiveRecovery: false,
  });
  assert.equal(viewB.phase, "idle");
  assert.equal(viewB.persona, "plana");

  const defCopy = getPersonaPhaseCopy("default", "thinking");
  assert.doesNotMatch(defCopy.title + defCopy.subtitle, /阿罗娜|普拉娜/);
});

test("all 5 new original fan-art idle strips match verified SHA-256, PNG dimensions, and manifest frames", () => {
  const personasDir = path.join(process.cwd(), "frontend", "public", "ba-next", "personas");

  const stripSpecs = [
    {
      relPng: ["arona", "arona-nap-strip.png"],
      relJson: ["arona", "arona-nap-manifest.json"],
      overlay: ARONA_NAP_OVERLAY,
      width: 192 * 6,
      height: 208,
      stateKey: "nap",
      loop: true,
    },
    {
      relPng: ["arona", "arona-startled-strip.png"],
      relJson: ["arona", "arona-startled-manifest.json"],
      overlay: ARONA_STARTLED_OVERLAY,
      width: 192 * 6,
      height: 208,
      stateKey: "startled",
      loop: false,
    },
    {
      relPng: ["arona", "arona-milk-strip.png"],
      relJson: ["arona", "arona-milk-manifest.json"],
      overlay: ARONA_MILK_OVERLAY,
      width: 192 * 6,
      height: 208,
      stateKey: "milk",
      loop: true,
    },
    {
      relPng: ["plana", "plana-sit-strip.png"],
      relJson: ["plana", "plana-sit-manifest.json"],
      overlay: PLANA_SIT_OVERLAY,
      width: 192 * 6,
      height: 208,
      stateKey: "sit",
      loop: true,
    },
    {
      relPng: ["duo", "duo-interaction-strip.png"],
      relJson: ["duo", "duo-interaction-manifest.json"],
      overlay: DUO_INTERACTION_OVERLAY,
      width: 320 * 6,
      height: 208,
      stateKey: "duo",
      loop: false,
    },
  ];

  for (const spec of stripSpecs) {
    const png = sha256File(path.join(personasDir, ...spec.relPng));
    assert.equal(png.sha256, spec.overlay.sourceSha256, `${spec.stateKey} SHA mismatch`);
    assert.equal(png.buf.readUInt32BE(16), spec.width, `${spec.stateKey} width mismatch`);
    assert.equal(png.buf.readUInt32BE(20), spec.height, `${spec.stateKey} height mismatch`);

    const manifest = JSON.parse(fs.readFileSync(path.join(personasDir, ...spec.relJson), "utf8"));
    assert.equal(manifest.sourceSha256, spec.overlay.sourceSha256);
    assert.equal(manifest.state, spec.stateKey);
    assert.equal(manifest.loop, spec.loop);
    assert.equal(manifest.frames.length, 6);
    assert.deepEqual(manifest.frames, spec.overlay.frames);
  }

  // Verify playback resolution for Arona & Plana extended modes
  const arona = PERSONA_VISUAL_ASSETS.arona;
  const plana = PERSONA_VISUAL_ASSETS.plana;
  assert.equal(resolvePersonaSpritePlayback(arona, "nap")!.sheetUrl, "/ba-next/personas/arona/arona-nap-strip.png");
  assert.equal(resolvePersonaSpritePlayback(arona, "startled")!.loop, false);
  assert.equal(resolvePersonaSpritePlayback(arona, "milk")!.sheetUrl, "/ba-next/personas/arona/arona-milk-strip.png");
  assert.equal(resolvePersonaSpritePlayback(arona, "strollRight")!.clipName, "runningRight");
  assert.equal(resolvePersonaSpritePlayback(arona, "strollLeft")!.clipName, "runningLeft");

  const duoPb = resolvePersonaSpritePlayback(arona, "duo")!;
  assert.equal(duoPb.cell.width, 320);
  assert.equal(duoPb.cell.height, 208);
  assert.equal(resolvePersonaSpritePlayback(plana, "duo")!.sheetUrl, "/ba-next/personas/duo/duo-interaction-strip.png");
  assert.equal(resolvePersonaSpritePlayback(plana, "sit")!.sheetUrl, "/ba-next/personas/plana/plana-sit-strip.png");
  assert.equal(resolvePersonaSpritePlayback(plana, "happy")!.frames[0].rowIndex, 8);
});

test("personaIdleScheduler enforces persona scope, cooldowns, mutex, click wakeup, interrupt, and NEVER triggers angry", () => {
  // Arona eligible actions across repeated rolls
  let aronaState = createInitialIdleState("arona", 1000);
  const seenArona = new Set<string>();
  let clock = 1000;
  for (let i = 0; i < 60; i += 1) {
    clock += 60_000;
    const picked = selectNextIdleAction(aronaState, clock, () => ((i * 37) % 100) / 100);
    assert.ok(picked);
    assert.notEqual(picked.definition.kind, "sit");
    assert.notEqual(picked.definition.kind as string, "angry");
    assert.notEqual(picked.definition.kind as string, "startled");
    // Must not repeat the exact previous action
    assert.notEqual(picked.definition.kind, aronaState.lastAction);
    seenArona.add(picked.definition.kind);
    aronaState = startIdleAction(aronaState, picked.definition.kind, clock, () => 0.5);
  }
  assert.ok(seenArona.has("patrol"));
  assert.ok(seenArona.has("nap"));
  assert.ok(seenArona.has("milk"));
  assert.ok(seenArona.has("duo"));
  assert.ok(seenArona.has("teleport"));

  // Plana eligible actions never include Arona-only patrol/nap/milk/stroll
  let planaState = createInitialIdleState("plana", 1000);
  const seenPlana = new Set<string>();
  clock = 1000;
  for (let i = 0; i < 60; i += 1) {
    clock += 60_000;
    const picked = selectNextIdleAction(planaState, clock, () => ((i * 29) % 100) / 100);
    assert.ok(picked);
    assert.ok(!["patrol", "nap", "milk", "stroll", "angry", "startled"].includes(picked.definition.kind));
    seenPlana.add(picked.definition.kind);
    planaState = startIdleAction(planaState, picked.definition.kind, clock, () => 0.5);
  }
  assert.ok(seenPlana.has("sit"));
  assert.ok(seenPlana.has("duo"));
  assert.ok(seenPlana.has("teleport"));

  // Patrol kinematics: starts at stationX, runs right to maxX, reverses left, and returns smoothly to stationX
  const kStart = computePatrolKinematics(0, 6000, 0.06, 0.72);
  const kOut = computePatrolKinematics(1500, 6000, 0.06, 0.72);
  const kPeak = computePatrolKinematics(3000, 6000, 0.06, 0.72);
  const kBack = computePatrolKinematics(4500, 6000, 0.06, 0.72);
  const kEnd = computePatrolKinematics(6000, 6000, 0.06, 0.72);
  assert.equal(kStart.x, 0.06);
  assert.equal(kStart.facing, "right");
  assert.equal(kOut.facing, "right");
  assert.ok(kOut.x > 0.3 && kOut.x < 0.5);
  assert.ok(Math.abs(kPeak.x - 0.72) < 0.01);
  assert.equal(kBack.facing, "left");
  assert.ok(kBack.x > 0.3 && kBack.x < 0.5);
  assert.equal(kEnd.x, 0.06);

  // Patrol immediately interrupts when user types/sends
  const patrolling = startIdleAction(createInitialIdleState("arona", 8000), "patrol", 8000);
  assert.equal(patrolling.action, "patrol");
  assert.ok(getIdleActionCopy("arona", "patrol")?.badge);
  assert.equal(interruptIdleAction(patrolling, "arona", 9000).action, "none");

  // Click/tap nap -> startled wakeup only works for sleeping Arona
  const napping = startIdleAction(createInitialIdleState("arona", 5000), "nap", 5000);
  assert.equal(napping.action, "nap");
  assert.ok(getIdleActionCopy("arona", "nap")?.hint);
  const woken = triggerWakeFromNap(napping, 7000);
  assert.equal(woken.action, "startled");
  assert.ok((woken.cooldownUntil.nap ?? 0) > 7000);

  // Triggering wake on awake Arona or sitting Plana is a safe no-op
  const milkArona = startIdleAction(createInitialIdleState("arona", 5000), "milk", 5000);
  assert.equal(triggerWakeFromNap(milkArona, 6000), milkArona);
  const sittingPlana = startIdleAction(createInitialIdleState("plana", 5000), "sit", 5000);
  assert.equal(triggerWakeFromNap(sittingPlana, 6000), sittingPlana);

  // Typing / request start immediately interrupts leisure action
  const interrupted = interruptIdleAction(napping, "arona", 6500);
  assert.equal(interrupted.action, "none");
  const swapped = interruptIdleAction(napping, "plana", 6600);
  assert.equal(swapped.persona, "plana");
  assert.equal(swapped.action, "none");
});
