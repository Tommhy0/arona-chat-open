import type { ExplicitPersona } from "./personaAssets";

export type IdleActionKind =
  | "none"
  | "patrol"
  | "nap"
  | "startled"
  | "milk"
  | "sit"
  | "greeting"
  | "happy"
  | "stroll"
  | "teleport"
  | "duo";

export type StageSlot = "left" | "center" | "right";

export interface IdleActionDefinition {
  kind: Exclude<IdleActionKind, "none" | "startled">;
  personas: ExplicitPersona[];
  weight: number;
  minDurationMs: number;
  maxDurationMs: number;
  cooldownMs: number;
  /** Actions sharing a mutex group will not trigger immediately back-to-back */
  mutexGroup: "rest" | "snack" | "social" | "move";
}

export const IDLE_ACTION_DEFINITIONS: readonly IdleActionDefinition[] = [
  {
    kind: "patrol",
    personas: ["arona"],
    weight: 26,
    minDurationMs: 6000,
    maxDurationMs: 8800,
    cooldownMs: 18000,
    mutexGroup: "move",
  },
  {
    kind: "nap",
    personas: ["arona"],
    weight: 26,
    minDurationMs: 9500,
    maxDurationMs: 14500,
    cooldownMs: 26000,
    mutexGroup: "rest",
  },
  {
    kind: "milk",
    personas: ["arona"],
    weight: 22,
    minDurationMs: 5600,
    maxDurationMs: 7800,
    cooldownMs: 22000,
    mutexGroup: "snack",
  },
  {
    kind: "greeting",
    personas: ["arona", "plana"],
    weight: 14,
    minDurationMs: 2200,
    maxDurationMs: 3200,
    cooldownMs: 18000,
    mutexGroup: "social",
  },
  {
    kind: "stroll",
    personas: ["arona"],
    weight: 6,
    minDurationMs: 3200,
    maxDurationMs: 4600,
    cooldownMs: 22000,
    mutexGroup: "move",
  },
  {
    kind: "sit",
    personas: ["plana"],
    weight: 34,
    minDurationMs: 9000,
    maxDurationMs: 14000,
    cooldownMs: 22000,
    mutexGroup: "rest",
  },
  {
    kind: "happy",
    personas: ["plana"],
    weight: 18,
    minDurationMs: 3600,
    maxDurationMs: 5200,
    cooldownMs: 20000,
    mutexGroup: "social",
  },
  {
    kind: "teleport",
    personas: ["arona", "plana"],
    weight: 14,
    minDurationMs: 1150,
    maxDurationMs: 1350,
    cooldownMs: 24000,
    mutexGroup: "move",
  },
  {
    kind: "duo",
    personas: ["arona", "plana"],
    weight: 12,
    minDurationMs: 5200,
    maxDurationMs: 6800,
    cooldownMs: 42000,
    mutexGroup: "social",
  },
];

/** Natural quiet pause between autonomous idle actions (ms). */
export const IDLE_QUIET_MIN_MS = 6500;
export const IDLE_QUIET_MAX_MS = 13500;

/** Duration of Arona's startled wakeup clip after Sensei pokes her nap (ms). */
export const STARTLED_DURATION_MS = 2150;

export interface IdleSchedulerState {
  persona: ExplicitPersona;
  action: IdleActionKind;
  slot: StageSlot;
  previousSlot: StageSlot;
  startedAt: number;
  endsAt: number;
  lastAction: IdleActionKind;
  lastMutexGroup: IdleActionDefinition["mutexGroup"] | null;
  cooldownUntil: Partial<Record<IdleActionKind, number>>;
  playSeq: number;
}

export function createInitialIdleState(persona: ExplicitPersona, now = Date.now()): IdleSchedulerState {
  return {
    persona,
    action: "none",
    slot: "center",
    previousSlot: "center",
    startedAt: now,
    endsAt: now,
    lastAction: "none",
    lastMutexGroup: null,
    cooldownUntil: {},
    playSeq: 0,
  };
}

export function pickNextQuietDelayMs(rng: () => number = Math.random): number {
  const t = Math.max(0, Math.min(0.9999, rng()));
  return Math.round(IDLE_QUIET_MIN_MS + t * (IDLE_QUIET_MAX_MS - IDLE_QUIET_MIN_MS));
}

export function pickDifferentSlot(current: StageSlot, rng: () => number = Math.random): StageSlot {
  const candidates: StageSlot[] = (["left", "center", "right"] as StageSlot[]).filter((s) => s !== current);
  const idx = Math.floor(Math.max(0, Math.min(0.9999, rng())) * candidates.length);
  return candidates[idx] ?? "center";
}

/**
 * Picks the next weighted autonomous idle action respecting persona eligibility,
 * per-action cooldowns, and mutex-group non-repetition.
 * NEVER selects `angry` or `startled`.
 */
export function selectNextIdleAction(
  state: IdleSchedulerState,
  now = Date.now(),
  rng: () => number = Math.random,
): { definition: IdleActionDefinition; durationMs: number; nextSlot: StageSlot } | null {
  const eligible = IDLE_ACTION_DEFINITIONS.filter((def) => {
    if (!def.personas.includes(state.persona)) return false;
    const until = state.cooldownUntil[def.kind] ?? 0;
    if (now < until) return false;
    if (def.kind === state.lastAction) return false;
    return true;
  });

  // Prefer actions outside the immediately preceding mutex group when alternatives exist
  const preferred = eligible.filter((def) => def.mutexGroup !== state.lastMutexGroup);
  const pool = preferred.length > 0 ? preferred : eligible;
  if (pool.length === 0) return null;

  const totalWeight = pool.reduce((sum, def) => sum + def.weight, 0);
  if (totalWeight <= 0) return null;

  let roll = Math.max(0, Math.min(0.9999, rng())) * totalWeight;
  let chosen = pool[pool.length - 1];
  for (const def of pool) {
    roll -= def.weight;
    if (roll <= 0) {
      chosen = def;
      break;
    }
  }

  const durT = Math.max(0, Math.min(0.9999, rng()));
  const durationMs = Math.round(chosen.minDurationMs + durT * (chosen.maxDurationMs - chosen.minDurationMs));
  const nextSlot =
    chosen.kind === "teleport" || chosen.kind === "stroll" || chosen.kind === "patrol"
      ? pickDifferentSlot(state.slot, rng)
      : chosen.kind === "duo"
        ? "center"
        : state.slot;

  return { definition: chosen, durationMs, nextSlot };
}

export function startIdleAction(
  state: IdleSchedulerState,
  kind: Exclude<IdleActionKind, "none" | "startled">,
  now = Date.now(),
  rng: () => number = Math.random,
): IdleSchedulerState {
  const def = IDLE_ACTION_DEFINITIONS.find((item) => item.kind === kind && item.personas.includes(state.persona));
  if (!def) return state;

  const durT = Math.max(0, Math.min(0.9999, rng()));
  const durationMs = Math.round(def.minDurationMs + durT * (def.maxDurationMs - def.minDurationMs));
  const nextSlot =
    kind === "teleport" || kind === "stroll" || kind === "patrol"
      ? pickDifferentSlot(state.slot, rng)
      : kind === "duo"
        ? "center"
        : state.slot;

  return {
    ...state,
    action: kind,
    previousSlot: state.slot,
    slot: nextSlot,
    startedAt: now,
    endsAt: now + durationMs,
    lastAction: kind,
    lastMutexGroup: def.mutexGroup,
    cooldownUntil: {
      ...state.cooldownUntil,
      [kind]: now + durationMs + def.cooldownMs,
    },
    playSeq: state.playSeq + 1,
  };
}

/**
 * Transitions sleeping Arona (`nap`) into her startled wakeup reaction when clicked/tapped/activated.
 * Strictly local UI animation — never triggers any network or model request.
 */
export function triggerWakeFromNap(state: IdleSchedulerState, now = Date.now()): IdleSchedulerState {
  if (state.persona !== "arona" || state.action !== "nap") {
    return state;
  }
  return {
    ...state,
    action: "startled",
    startedAt: now,
    endsAt: now + STARTLED_DURATION_MS,
    lastAction: "startled",
    cooldownUntil: {
      ...state.cooldownUntil,
      nap: now + STARTLED_DURATION_MS + 32000,
    },
    playSeq: state.playSeq + 1,
  };
}

/**
 * Immediately cancels any autonomous idle action (e.g., when user starts typing, sends a message,
 * streaming starts, or switches persona).
 */
export function interruptIdleAction(
  state: IdleSchedulerState,
  nextPersona: ExplicitPersona = state.persona,
  now = Date.now(),
): IdleSchedulerState {
  if (state.persona !== nextPersona) {
    return createInitialIdleState(nextPersona, now);
  }
  if (state.action === "none") {
    return state;
  }
  return {
    ...state,
    action: "none",
    startedAt: now,
    endsAt: now,
    playSeq: state.playSeq + 1,
  };
}

export interface PatrolKinematics {
  /** Normalized runway X coordinate in [0..1] */
  x: number;
  /** Current horizontal running facing direction matching runningRight / runningLeft frames */
  facing: "right" | "left";
}

function easeLegProgress(u: number): number {
  const t = Math.max(0, Math.min(1, u));
  // Smooth 10% ease-in/out at turnaround ends, steady stride velocity across the middle 80%
  const edge = 0.1;
  const linearSpan = 1 - 2 * edge;
  const norm = edge + linearSpan; // area normalization so slope is C1-continuous
  if (t < edge) {
    return (t * t) / (2 * edge * norm);
  }
  if (t > 1 - edge) {
    const r = 1 - t;
    return 1 - (r * r) / (2 * edge * norm);
  }
  return (edge / 2 + (t - edge)) / norm;
}

/**
 * Pure kinematics for Arona's back-and-forth running patrol across the safe runway above the composer.
 * Starts at `stationX`, runs right (`runningRight`) to `maxX`, reverses cleanly (`runningLeft`) back
 * to `stationX` across 1-2 full round trips so she always arrives naturally back at her station.
 */
export function computePatrolKinematics(
  elapsedMs: number,
  durationMs: number,
  stationX: number,
  maxX: number,
): PatrolKinematics {
  const safeDuration = Math.max(1000, durationMs);
  const safeStart = Math.max(0, Math.min(1, stationX));
  const safeEnd = Math.max(safeStart + 0.08, Math.min(1, maxX));
  const clampedElapsed = Math.max(0, Math.min(safeDuration, elapsedMs));

  const laps = safeDuration >= 7600 ? 2 : 1;
  const overallProgress = clampedElapsed / safeDuration;
  const lapPhase = (overallProgress * laps) % 1;

  // At exact completion (overallProgress >= 1), settle neatly back at stationX
  if (overallProgress >= 0.999) {
    return { x: safeStart, facing: "left" };
  }

  if (lapPhase < 0.5) {
    const legT = easeLegProgress(lapPhase * 2);
    return {
      x: safeStart + (safeEnd - safeStart) * legT,
      facing: "right",
    };
  }

  const legT = easeLegProgress((lapPhase - 0.5) * 2);
  return {
    x: safeEnd - (safeEnd - safeStart) * legT,
    facing: "left",
  };
}

export interface IdleActionCopy {
  badge: string;
  caption: string;
  hint?: string;
}

export function getIdleActionCopy(persona: ExplicitPersona, action: IdleActionKind): IdleActionCopy | null {
  if (action === "none") return null;
  if (persona === "arona") {
    switch (action) {
      case "patrol":
        return {
          badge: "安全区巡逻",
          caption: "阿罗娜正在对话框上方开心跑来跑去",
        };
      case "nap":
        return {
          badge: "偷偷打盹中…",
          caption: "阿罗娜趴在课桌上睡着啦",
          hint: "点一下可以叫醒她哦",
        };
      case "startled":
        return {
          badge: "惊醒！",
          caption: "哇啊！老、老师！阿罗娜才没有在摸鱼呢！",
        };
      case "milk":
        return {
          badge: "补给时间",
          caption: "阿罗娜正在享用草莓牛奶 ♪",
        };
      case "stroll":
        return {
          badge: "巡逻中",
          caption: "阿罗娜在什亭之匣轻轻踱步",
        };
      case "greeting":
        return {
          badge: "打招呼",
          caption: "老师，今天也一起加油吧！",
        };
      case "teleport":
        return {
          badge: "瞬移换位",
          caption: "什亭之匣数据跃迁完成",
        };
      case "duo":
        return {
          badge: "双人互动",
          caption: "阿罗娜把草莓牛奶分给了普拉娜",
        };
      default:
        return null;
    }
  }

  switch (action) {
    case "sit":
      return {
        badge: "静坐发呆",
        caption: "普拉娜安静地坐在一旁待机中",
      };
    case "happy":
      return {
        badge: "心情不错",
        caption: "普拉娜露出了浅浅的微笑",
      };
    case "greeting":
      return {
        badge: "致意",
        caption: "老师，普拉娜随时听候指示",
      };
    case "teleport":
      return {
        badge: "数据跃迁",
        caption: "普拉娜已完成位置同步",
      };
    case "duo":
      return {
        badge: "双人互动",
        caption: "阿罗娜前辈过来递了草莓牛奶",
      };
    default:
      return null;
  }
}
