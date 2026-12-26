import { useEffect, useMemo, useRef, useState } from "react";
import type { ChatPersona } from "@arona-chat/shared";
import {
  getPersonaVisualAsset,
  resolvePersonaSpritePlayback,
  resolvePlaybackFrameRect,
  type PersonaVisualMode,
} from "../utils/personaAssets";
import { personaName } from "../utils/persona";
import { PersonaAvatar } from "./PersonaAvatar";

type SpriteLoadState = {
  status: "loading" | "ready" | "error";
  image: HTMLImageElement | null;
};

// Module-level image cache to avoid flicker/re-download across state transitions and strip overlays
const spriteImageCache = new Map<string, Promise<HTMLImageElement>>();
const spriteLoadedImages = new Map<string, HTMLImageElement>();

function loadSpriteImage(url: string): Promise<HTMLImageElement> {
  const cachedImg = spriteLoadedImages.get(url);
  if (cachedImg) return Promise.resolve(cachedImg);
  const existing = spriteImageCache.get(url);
  if (existing) return existing;

  const promise = new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      spriteLoadedImages.set(url, img);
      resolve(img);
    };
    img.onerror = () => {
      spriteImageCache.delete(url);
      reject(new Error(`Failed to load sprite sheet: ${url}`));
    };
    img.src = url;
  });

  spriteImageCache.set(url, promise);
  return promise;
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
      : false,
  );

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  return reduced;
}

export type PersonaSpriteSize = "compact" | "stage" | "hero" | "interactive" | "interactive-companion";

export interface PersonaSpritePlayerProps {
  persona: ChatPersona;
  mode: PersonaVisualMode;
  size?: PersonaSpriteSize;
  /** Incrementing key to explicitly restart a one-shot clip when needed */
  playKey?: number;
  paused?: boolean;
  onClipComplete?: () => void;
  className?: string;
  label?: string;
}

/**
 * Reusable dual-persona manifest-driven sprite sheet player.
 * - Supports both uniform-FPS atlases (Arona) and variable per-frame durationMs atlases (Plana)
 *   plus independent strip overlays (Arona rare angry strip).
 * - Draws exact `cell.width × cell.height` frames onto an integer-sized `<canvas>` so halos,
 *   aspect ratio, and alpha transparency stay razor-sharp with zero neighbor-cell bleed.
 * - Strictly respects `prefers-reduced-motion: reduce` (renders calm representative pose; one-shot
 *   clips still invoke `onClipComplete` after their duration so states return cleanly to normal).
 * - Automatically degrades to static `PersonaAvatar` if an image fails to load.
 */
export function PersonaSpritePlayer({
  persona,
  mode,
  size = "stage",
  playKey = 0,
  paused = false,
  onClipComplete,
  className = "",
  label,
}: PersonaSpritePlayerProps) {
  const asset = getPersonaVisualAsset(persona);
  const playback = useMemo(
    () => (asset ? resolvePersonaSpritePlayback(asset, mode) : null),
    [asset, mode],
  );
  const sheetUrl = playback?.sheetUrl ?? null;
  const reducedMotion = usePrefersReducedMotion();
  const [pageHidden, setPageHidden] = useState(() => (typeof document !== "undefined" ? document.hidden : false));

  useEffect(() => {
    if (typeof document === "undefined") return;
    const syncVisibility = () => setPageHidden(document.hidden);
    document.addEventListener("visibilitychange", syncVisibility);
    return () => document.removeEventListener("visibilitychange", syncVisibility);
  }, []);

  const [loadState, setLoadState] = useState<SpriteLoadState>(() => {
    if (!sheetUrl) return { status: "error", image: null };
    const cached = spriteLoadedImages.get(sheetUrl);
    return cached ? { status: "ready", image: cached } : { status: "loading", image: null };
  });

  useEffect(() => {
    if (!sheetUrl) {
      setLoadState({ status: "error", image: null });
      return;
    }
    const cached = spriteLoadedImages.get(sheetUrl);
    if (cached) {
      setLoadState({ status: "ready", image: cached });
      return;
    }
    let active = true;
    setLoadState({ status: "loading", image: null });
    void loadSpriteImage(sheetUrl)
      .then((image) => {
        if (active) setLoadState({ status: "ready", image });
      })
      .catch(() => {
        if (active) setLoadState({ status: "error", image: null });
      });
    return () => {
      active = false;
    };
  }, [sheetUrl]);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const onCompleteRef = useRef(onClipComplete);
  onCompleteRef.current = onClipComplete;

  const [currentFrame, setCurrentFrame] = useState(0);

  // Step through per-frame durationMs smoothly via requestAnimationFrame
  useEffect(() => {
    if (!playback || loadState.status !== "ready" || !loadState.image) {
      return;
    }

    const { frames, loop, reducedMotionFrame, totalDurationMs } = playback;
    if (paused || pageHidden) {
      return;
    }
    if (reducedMotion || frames.length <= 1 || frames.every((f) => f.durationMs <= 0)) {
      setCurrentFrame(reducedMotionFrame);
      if (!loop && totalDurationMs > 0 && onCompleteRef.current) {
        const settleId = window.setTimeout(() => {
          onCompleteRef.current?.();
        }, Math.max(900, totalDurationMs));
        return () => window.clearTimeout(settleId);
      }
      return;
    }

    let frame = 0;
    let lastTs = performance.now();
    let elapsedMs = 0;
    let rafId = 0;
    let completed = false;

    setCurrentFrame(0);

    const tick = (now: number) => {
      // Clamp dt to prevent huge jumps after tab backgrounding
      const dt = Math.min(250, Math.max(0, now - lastTs));
      lastTs = now;
      elapsedMs += dt;

      let currentDuration = Math.max(40, frames[frame]?.durationMs || 180);
      while (elapsedMs >= currentDuration) {
        elapsedMs -= currentDuration;
        if (frame < frames.length - 1) {
          frame += 1;
          currentDuration = Math.max(40, frames[frame]?.durationMs || 180);
        } else if (loop) {
          frame = 0;
          currentDuration = Math.max(40, frames[frame]?.durationMs || 180);
        } else {
          setCurrentFrame(frame);
          if (!completed) {
            completed = true;
            onCompleteRef.current?.();
          }
          return;
        }
      }

      setCurrentFrame(frame);
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [playback, loadState.status, loadState.image, reducedMotion, playKey, paused, pageHidden]);

  // Draw the exact source cell onto the canvas whenever frame or image changes
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !playback || loadState.status !== "ready" || !loadState.image) {
      return;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const rect = resolvePlaybackFrameRect(playback, currentFrame);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(
      loadState.image,
      rect.sx,
      rect.sy,
      rect.sw,
      rect.sh,
      0,
      0,
      canvas.width,
      canvas.height,
    );
  }, [playback, loadState.status, loadState.image, currentFrame]);

  const ariaLabel = label || `${personaName(persona)} ${mode}`;

  // Static degradation fallback when sprite sheet is unavailable or fails to load
  if (!playback || !sheetUrl || loadState.status !== "ready") {
    const avatarSize = size === "hero" ? "lg" : size === "compact" ? "sm" : "md";
    return (
      <span
        className={`arona-sprite-shell is-${size} is-fallback is-phase-${mode} ${className}`.trim()}
        data-persona-sprite={persona}
        data-sprite-mode="static-fallback"
        data-sprite-phase={mode}
        data-sprite-clip="static"
        data-reduced-motion={reducedMotion ? "true" : "false"}
        role="img"
        aria-label={ariaLabel}
      >
        <PersonaAvatar persona={persona} size={avatarSize} />
      </span>
    );
  }

  const isWideCell = playback.cell.width > playback.cell.height;

  return (
    <span
      className={`arona-sprite-shell is-${size} is-canvas is-phase-${mode}${isWideCell ? " is-wide" : ""} ${className}`.trim()}
      style={{ aspectRatio: `${playback.cell.width} / ${playback.cell.height}` }}
      data-persona-sprite={persona}
      data-sprite-mode={reducedMotion ? "reduced-motion" : "animated"}
      data-sprite-phase={mode}
      data-sprite-clip={playback.clipName}
      data-sprite-frame={currentFrame}
      data-reduced-motion={reducedMotion ? "true" : "false"}
      role="img"
      aria-label={ariaLabel}
    >
      <canvas
        ref={canvasRef}
        width={playback.cell.width}
        height={playback.cell.height}
        className="arona-sprite-canvas"
      />
    </span>
  );
}
