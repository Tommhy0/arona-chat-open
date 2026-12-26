import type { ChatPersona } from "@arona-chat/shared";
import type { PersonaLifecyclePhase } from "./personaLifecycle";

export type ExplicitPersona = "arona" | "plana";

export interface SpriteFrameSpec {
  rowIndex: number;
  columnIndex: number;
  durationMs: number;
}

export interface SpriteStateClip {
  frames: SpriteFrameSpec[];
  loop: boolean;
}

export interface SpriteCellSize {
  width: number;
  height: number;
}

export interface SpriteGridSpec {
  columns: number;
  rows: number;
}

export interface SpriteOverlayClip {
  sheetUrl: string;
  cell: SpriteCellSize;
  grid: SpriteGridSpec;
  frames: SpriteFrameSpec[];
  loop: boolean;
  reducedMotionFrame: number;
  sourceSha256?: string;
}

export interface UnifiedPersonaManifest {
  schemaVersion: number;
  character: ExplicitPersona;
  sheet: string;
  cell: SpriteCellSize;
  grid: SpriteGridSpec;
  /** Maximum valid row index that contains drawn frames (rows beyond this must NEVER be sampled) */
  maxSampledRow: number;
  neutral: {
    rowIndex: number;
    columnIndex: number;
  };
  sourceSha256: string;
  states: Record<string, SpriteStateClip>;
  aliases?: Record<string, string>;
  notes?: string;
}

export interface PersonaVisualAsset {
  id: ExplicitPersona;
  /** Independent portrait image for explicit persona avatar */
  portraitUrl: string | null;
  portraitSha256?: string;
  /** Independent primary sprite atlas PNG URL */
  spriteSheetUrl: string | null;
  manifest: UnifiedPersonaManifest | null;
  /** Optional independent strip overlays (e.g. Arona's separate 6-frame angry strip; base atlas untouched) */
  extraClips?: Partial<Record<PersonaVisualMode, SpriteOverlayClip>>;
}

function buildUniformFrames(
  row: number,
  frameCount: number,
  fps: number,
  columns: number,
  startColumn = 0,
): SpriteFrameSpec[] {
  const safeFps = fps > 0 ? Math.min(fps, 6) : 0;
  const durationMs = safeFps > 0 ? Math.round(1000 / safeFps) : 0;
  const frames: SpriteFrameSpec[] = [];
  for (let i = 0; i < frameCount; i += 1) {
    const absCol = startColumn + i;
    frames.push({
      rowIndex: row + Math.floor(absCol / columns),
      columnIndex: absCol % columns,
      durationMs,
    });
  }
  return frames;
}

/**
 * Approved Arona original atlas manifest (192x208, 8x11, untouched base sheet).
 * Matches /ba-next/personas/arona/arona-manifest.json & arona-spritesheet.png.
 */
export const ARONA_SPRITE_MANIFEST: UnifiedPersonaManifest = {
  schemaVersion: 1,
  character: "arona",
  sheet: "arona-spritesheet.png",
  cell: { width: 192, height: 208 },
  grid: { columns: 8, rows: 11 },
  maxSampledRow: 10,
  neutral: { rowIndex: 0, columnIndex: 6 },
  sourceSha256: "42e578021ae1cc50d44821a86fb47f074003057c849cf68b1fc50dc1779d7659",
  states: {
    idle: { frames: buildUniformFrames(0, 6, 3.5, 8), loop: true },
    runningRight: { frames: buildUniformFrames(1, 8, 6, 8), loop: true },
    runningLeft: { frames: buildUniformFrames(2, 8, 6, 8), loop: true },
    greeting: { frames: buildUniformFrames(3, 4, 3, 8), loop: false },
    success: { frames: buildUniformFrames(4, 5, 5, 8), loop: false },
    error: { frames: buildUniformFrames(5, 8, 4, 8), loop: false },
    waiting: { frames: buildUniformFrames(6, 6, 3.5, 8), loop: true },
    thinking: { frames: buildUniformFrames(7, 6, 3.5, 8), loop: true },
    working: { frames: buildUniformFrames(8, 6, 3.5, 8), loop: true },
    look: { frames: buildUniformFrames(9, 16, 0, 8), loop: false },
  },
  aliases: {
    responding: "working",
    concern: "error",
  },
  notes: "Original fan animation atlas; row/column zero-based. Preserve aspect ratio, halo, and transparency.",
};

/**
 * Independent 6-frame Arona rare angry strip (1152x208, 6x1, 192x208 per cell, ~1.86s one-shot).
 * Matches /ba-next/personas/arona/arona-angry-manifest.json & arona-angry-strip.png.
 * Base arona-spritesheet.png remains completely untouched.
 */
export const ARONA_ANGRY_OVERLAY: SpriteOverlayClip = {
  sheetUrl: "/ba-next/personas/arona/arona-angry-strip.png",
  cell: { width: 192, height: 208 },
  grid: { columns: 6, rows: 1 },
  frames: [
    { rowIndex: 0, columnIndex: 0, durationMs: 240 },
    { rowIndex: 0, columnIndex: 1, durationMs: 240 },
    { rowIndex: 0, columnIndex: 2, durationMs: 360 },
    { rowIndex: 0, columnIndex: 3, durationMs: 400 },
    { rowIndex: 0, columnIndex: 4, durationMs: 300 },
    { rowIndex: 0, columnIndex: 5, durationMs: 320 },
  ],
  loop: false,
  reducedMotionFrame: 2,
  sourceSha256: "d519c557e48ba8b190008839a510274772811f193f63628c0abd51a7107ab47f",
};

/**
 * Independent 6-frame original fan-art idle strips (base atlases remain completely untouched).
 */
export const ARONA_NAP_OVERLAY: SpriteOverlayClip = {
  sheetUrl: "/ba-next/personas/arona/arona-nap-strip.png",
  cell: { width: 192, height: 208 },
  grid: { columns: 6, rows: 1 },
  frames: [
    { rowIndex: 0, columnIndex: 0, durationMs: 460 },
    { rowIndex: 0, columnIndex: 1, durationMs: 420 },
    { rowIndex: 0, columnIndex: 2, durationMs: 460 },
    { rowIndex: 0, columnIndex: 3, durationMs: 480 },
    { rowIndex: 0, columnIndex: 4, durationMs: 420 },
    { rowIndex: 0, columnIndex: 5, durationMs: 440 },
  ],
  loop: true,
  reducedMotionFrame: 2,
  sourceSha256: "18c9284be703ba1b8d6f4eccf94865d0f597ea907bb173e858192679da665ec1",
};

export const ARONA_STARTLED_OVERLAY: SpriteOverlayClip = {
  sheetUrl: "/ba-next/personas/arona/arona-startled-strip.png",
  cell: { width: 192, height: 208 },
  grid: { columns: 6, rows: 1 },
  frames: [
    { rowIndex: 0, columnIndex: 0, durationMs: 180 },
    { rowIndex: 0, columnIndex: 1, durationMs: 340 },
    { rowIndex: 0, columnIndex: 2, durationMs: 380 },
    { rowIndex: 0, columnIndex: 3, durationMs: 380 },
    { rowIndex: 0, columnIndex: 4, durationMs: 420 },
    { rowIndex: 0, columnIndex: 5, durationMs: 420 },
  ],
  loop: false,
  reducedMotionFrame: 1,
  sourceSha256: "d35236a7b928d09901c78d0427c8cdae299495c0a6a4fe430f9f8d87c8a795cb",
};

export const ARONA_MILK_OVERLAY: SpriteOverlayClip = {
  sheetUrl: "/ba-next/personas/arona/arona-milk-strip.png",
  cell: { width: 192, height: 208 },
  grid: { columns: 6, rows: 1 },
  frames: [
    { rowIndex: 0, columnIndex: 0, durationMs: 340 },
    { rowIndex: 0, columnIndex: 1, durationMs: 320 },
    { rowIndex: 0, columnIndex: 2, durationMs: 420 },
    { rowIndex: 0, columnIndex: 3, durationMs: 520 },
    { rowIndex: 0, columnIndex: 4, durationMs: 440 },
    { rowIndex: 0, columnIndex: 5, durationMs: 380 },
  ],
  loop: true,
  reducedMotionFrame: 3,
  sourceSha256: "8b917f0b02ed82594ee3bd01d3758ed1baee69f389feadb9a259f2f56cc135d7",
};

export const PLANA_SIT_OVERLAY: SpriteOverlayClip = {
  sheetUrl: "/ba-next/personas/plana/plana-sit-strip.png",
  cell: { width: 192, height: 208 },
  grid: { columns: 6, rows: 1 },
  frames: [
    { rowIndex: 0, columnIndex: 0, durationMs: 560 },
    { rowIndex: 0, columnIndex: 1, durationMs: 480 },
    { rowIndex: 0, columnIndex: 2, durationMs: 440 },
    { rowIndex: 0, columnIndex: 3, durationMs: 540 },
    { rowIndex: 0, columnIndex: 4, durationMs: 460 },
    { rowIndex: 0, columnIndex: 5, durationMs: 520 },
  ],
  loop: true,
  reducedMotionFrame: 1,
  sourceSha256: "5f19e064f699bd2d9096325c7dc0ad7c4c0efe8b2fd08c6bf777a45a8a24fb4b",
};

export const DUO_INTERACTION_OVERLAY: SpriteOverlayClip = {
  sheetUrl: "/ba-next/personas/duo/duo-interaction-strip.png",
  cell: { width: 320, height: 208 },
  grid: { columns: 6, rows: 1 },
  frames: [
    { rowIndex: 0, columnIndex: 0, durationMs: 460 },
    { rowIndex: 0, columnIndex: 1, durationMs: 440 },
    { rowIndex: 0, columnIndex: 2, durationMs: 520 },
    { rowIndex: 0, columnIndex: 3, durationMs: 560 },
    { rowIndex: 0, columnIndex: 4, durationMs: 560 },
    { rowIndex: 0, columnIndex: 5, durationMs: 480 },
  ],
  loop: false,
  reducedMotionFrame: 4,
  sourceSha256: "d7e375b447c57e5168bd06ba3a28f1708a3e768096cc2c2d3716974db3e0aef7",
};

/**
 * Independent Plana original fan-art atlas manifest (1536x2288, 8x11, 192x208 per cell).
 * Exact per-frame rowIndex/columnIndex/durationMs matching /ba-next/personas/plana/plana-manifest.json.
 * Rows 9-10 are intentionally blank and NEVER sampled (maxSampledRow = 8).
 */
export const PLANA_SPRITE_MANIFEST: UnifiedPersonaManifest = {
  schemaVersion: 1,
  character: "plana",
  sheet: "plana-atlas.png",
  cell: { width: 192, height: 208 },
  grid: { columns: 8, rows: 11 },
  maxSampledRow: 8,
  neutral: { rowIndex: 0, columnIndex: 6 },
  sourceSha256: "873d097b73c1f3f53d961ffa9e1facf95f9036aeb53affad120c80c1c39c8cbb",
  states: {
    idle: {
      loop: true,
      frames: [
        { rowIndex: 0, columnIndex: 0, durationMs: 600 },
        { rowIndex: 0, columnIndex: 1, durationMs: 320 },
        { rowIndex: 0, columnIndex: 2, durationMs: 110 },
        { rowIndex: 0, columnIndex: 3, durationMs: 300 },
        { rowIndex: 0, columnIndex: 4, durationMs: 460 },
        { rowIndex: 0, columnIndex: 5, durationMs: 330 },
      ],
    },
    working: {
      loop: true,
      frames: Array.from({ length: 8 }, (_, columnIndex) => ({ rowIndex: 1, columnIndex, durationMs: 140 })),
    },
    responding: {
      loop: true,
      frames: Array.from({ length: 8 }, (_, columnIndex) => ({ rowIndex: 2, columnIndex, durationMs: 130 })),
    },
    wave: {
      loop: false,
      frames: [
        { rowIndex: 3, columnIndex: 0, durationMs: 200 },
        { rowIndex: 3, columnIndex: 1, durationMs: 200 },
        { rowIndex: 3, columnIndex: 2, durationMs: 260 },
        { rowIndex: 3, columnIndex: 3, durationMs: 210 },
      ],
    },
    success: {
      loop: false,
      frames: [
        { rowIndex: 4, columnIndex: 0, durationMs: 140 },
        { rowIndex: 4, columnIndex: 1, durationMs: 140 },
        { rowIndex: 4, columnIndex: 2, durationMs: 300 },
        { rowIndex: 4, columnIndex: 3, durationMs: 300 },
        { rowIndex: 4, columnIndex: 4, durationMs: 320 },
      ],
    },
    concern: {
      loop: true,
      frames: Array.from({ length: 8 }, (_, columnIndex) => ({ rowIndex: 5, columnIndex, durationMs: 230 })),
    },
    waiting: {
      loop: true,
      frames: [
        { rowIndex: 6, columnIndex: 0, durationMs: 380 },
        { rowIndex: 6, columnIndex: 1, durationMs: 340 },
        { rowIndex: 6, columnIndex: 2, durationMs: 320 },
        { rowIndex: 6, columnIndex: 3, durationMs: 330 },
        { rowIndex: 6, columnIndex: 4, durationMs: 330 },
        { rowIndex: 6, columnIndex: 5, durationMs: 360 },
      ],
    },
    thinking: {
      loop: true,
      frames: Array.from({ length: 6 }, (_, columnIndex) => ({ rowIndex: 7, columnIndex, durationMs: 245 })),
    },
    happy: {
      loop: true,
      frames: Array.from({ length: 6 }, (_, columnIndex) => ({ rowIndex: 8, columnIndex, durationMs: 250 })),
    },
  },
  aliases: {
    ready: "success",
    error: "concern",
    failed: "concern",
    review: "happy",
    running: "working",
    jumping: "success",
    waving: "wave",
    greeting: "wave",
    streaming: "responding",
    idle: "idle",
    generating: "thinking",
  },
  notes: "Original independent fan illustration atlas; rows 9-10 intentionally blank and never sampled.",
};

/**
 * Dual-persona independent visual registry.
 * Arona and Plana use completely independent portraits, atlases, and manifests.
 */
export const PERSONA_VISUAL_ASSETS: Record<ExplicitPersona, PersonaVisualAsset> = {
  arona: {
    id: "arona",
    portraitUrl: "/ba/arona-logo.jpg",
    spriteSheetUrl: "/ba-next/personas/arona/arona-spritesheet.png",
    manifest: ARONA_SPRITE_MANIFEST,
    extraClips: {
      angry: ARONA_ANGRY_OVERLAY,
      nap: ARONA_NAP_OVERLAY,
      startled: ARONA_STARTLED_OVERLAY,
      milk: ARONA_MILK_OVERLAY,
      duo: DUO_INTERACTION_OVERLAY,
    },
  },
  plana: {
    id: "plana",
    portraitUrl: "/ba-next/personas/plana/plana-avatar.png",
    portraitSha256: "72c2c0279d2278b8d284841ba3295c78064d994b4c815ed0d3f1b918e0f4d101",
    spriteSheetUrl: "/ba-next/personas/plana/plana-atlas.png",
    manifest: PLANA_SPRITE_MANIFEST,
    extraClips: {
      sit: PLANA_SIT_OVERLAY,
      duo: DUO_INTERACTION_OVERLAY,
    },
  },
};

export function isExplicitPersona(persona?: ChatPersona | null): persona is ExplicitPersona {
  return persona === "arona" || persona === "plana";
}

export function getPersonaVisualAsset(persona?: ChatPersona | null): PersonaVisualAsset | null {
  if (!isExplicitPersona(persona)) return null;
  return PERSONA_VISUAL_ASSETS[persona];
}

export type PersonaVisualMode =
  | PersonaLifecyclePhase
  | "greeting"
  | "happy"
  | "nap"
  | "startled"
  | "milk"
  | "sit"
  | "duo"
  | "strollRight"
  | "strollLeft";

export interface ResolvedSpritePlayback {
  clipName: string;
  sheetUrl: string;
  cell: SpriteCellSize;
  grid: SpriteGridSpec;
  frames: SpriteFrameSpec[];
  loop: boolean;
  totalDurationMs: number;
  /** Calm representative pose frame used when prefers-reduced-motion is active */
  reducedMotionFrame: number;
}

const FALLBACK_CLIP_ORDER: Record<PersonaVisualMode, string[]> = {
  idle: ["idle"],
  greeting: ["greeting", "wave", "idle"],
  happy: ["happy", "success", "greeting", "idle"],
  nap: ["nap", "idle"],
  startled: ["startled", "greeting", "idle"],
  milk: ["milk", "happy", "idle"],
  sit: ["sit", "idle"],
  duo: ["duo", "greeting", "idle"],
  strollRight: ["runningRight", "working", "idle"],
  strollLeft: ["runningLeft", "working", "idle"],
  submitting: ["waiting", "thinking", "idle"],
  thinking: ["thinking", "waiting", "idle"],
  responding: ["responding", "working", "idle"],
  success: ["success", "happy", "greeting", "wave", "idle"],
  cancelled: ["waiting", "idle"],
  error: ["error", "concern", "waiting", "idle"],
  angry: ["angry", "idle"],
};

function lookupManifestState(
  manifest: UnifiedPersonaManifest,
  name: string,
): { resolvedName: string; state: SpriteStateClip } | null {
  const direct = manifest.states[name];
  if (direct && direct.frames.length > 0) {
    return { resolvedName: name, state: direct };
  }
  const aliasTarget = manifest.aliases?.[name];
  if (aliasTarget) {
    const aliased = manifest.states[aliasTarget];
    if (aliased && aliased.frames.length > 0) {
      return { resolvedName: aliasTarget, state: aliased };
    }
  }
  return null;
}

function pickReducedMotionFrame(mode: PersonaVisualMode, totalFrames: number): number {
  const max = Math.max(0, totalFrames - 1);
  switch (mode) {
    case "angry":
      // Peak orange-red spiky crown + puffed cheeks frame
      return Math.min(max, 2);
    case "thinking":
      return Math.min(max, Math.floor(totalFrames / 2));
    case "responding":
      return Math.min(max, Math.max(0, totalFrames - 2));
    case "success":
      return Math.min(max, Math.floor(totalFrames / 2));
    case "error":
      return Math.min(max, Math.max(0, Math.floor(totalFrames * 0.65)));
    case "greeting":
      return Math.min(max, Math.floor(totalFrames / 2));
    case "cancelled":
    case "submitting":
    case "idle":
    default:
      return 0;
  }
}

/**
 * Resolves the exact sheet URL, cell geometry, per-frame duration timeline, and reduced-motion pose
 * for a persona and visual mode. Strictly avoids out-of-range rows (e.g. Plana blank rows 9-10).
 */
export function resolvePersonaSpritePlayback(
  asset: PersonaVisualAsset,
  mode: PersonaVisualMode,
): ResolvedSpritePlayback | null {
  // 1. Check independent auxiliary strip overlay first (e.g. Arona's separate angry strip)
  const overlay = asset.extraClips?.[mode];
  if (overlay && overlay.frames.length > 0) {
    const totalDurationMs = overlay.frames.reduce((sum, f) => sum + Math.max(0, f.durationMs), 0);
    return {
      clipName: mode,
      sheetUrl: overlay.sheetUrl,
      cell: overlay.cell,
      grid: overlay.grid,
      frames: overlay.frames,
      loop: overlay.loop,
      totalDurationMs,
      reducedMotionFrame: Math.min(overlay.reducedMotionFrame, overlay.frames.length - 1),
    };
  }

  // 2. Primary persona manifest
  const manifest = asset.manifest;
  const sheetUrl = asset.spriteSheetUrl;
  if (!manifest || !sheetUrl) return null;

  const candidates = FALLBACK_CLIP_ORDER[mode] ?? ["idle"];
  for (const name of candidates) {
    const found = lookupManifestState(manifest, name);
    if (found) {
      // Guard against sampling intentionally blank rows (such as Plana rows 9-10)
      const safeFrames = found.state.frames.filter(
        (frame) =>
          frame.rowIndex >= 0 &&
          frame.rowIndex <= manifest.maxSampledRow &&
          frame.columnIndex >= 0 &&
          frame.columnIndex < manifest.grid.columns,
      );
      if (safeFrames.length === 0) continue;

      const effectiveLoop = mode === "cancelled" ? false : found.state.loop;
      const totalDurationMs = safeFrames.reduce((sum, f) => sum + Math.max(0, f.durationMs), 0);
      return {
        clipName: found.resolvedName,
        sheetUrl,
        cell: manifest.cell,
        grid: manifest.grid,
        frames: safeFrames,
        loop: effectiveLoop,
        totalDurationMs,
        reducedMotionFrame: pickReducedMotionFrame(mode, safeFrames.length),
      };
    }
  }

  // 3. Neutral fallback cell
  return {
    clipName: "neutral",
    sheetUrl,
    cell: manifest.cell,
    grid: manifest.grid,
    frames: [
      {
        rowIndex: manifest.neutral.rowIndex,
        columnIndex: manifest.neutral.columnIndex,
        durationMs: 0,
      },
    ],
    loop: false,
    totalDurationMs: 0,
    reducedMotionFrame: 0,
  };
}

export interface SpriteCellRect {
  row: number;
  column: number;
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

/**
 * Computes exact pixel source rectangle for a given frame index inside a resolved playback timeline.
 */
export function resolvePlaybackFrameRect(
  playback: Pick<ResolvedSpritePlayback, "cell" | "grid" | "frames">,
  frameIndex: number,
): SpriteCellRect {
  const clamped = Math.max(0, Math.min(Math.floor(frameIndex), Math.max(0, playback.frames.length - 1)));
  const frame = playback.frames[clamped] ?? { rowIndex: 0, columnIndex: 0, durationMs: 0 };
  const row = Math.max(0, Math.min(frame.rowIndex, playback.grid.rows - 1));
  const column = Math.max(0, Math.min(frame.columnIndex, playback.grid.columns - 1));
  return {
    row,
    column,
    sx: column * playback.cell.width,
    sy: row * playback.cell.height,
    sw: playback.cell.width,
    sh: playback.cell.height,
  };
}
