import { useEffect, useRef } from "react";
import type { ExplicitPersona } from "../utils/personaAssets";

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  shape: "triangle" | "circle" | "cross" | "diamond";
  color: string;
  alpha: number;
  rotation: number;
  vRot: number;
  life: number;
  maxLife: number;
}

export interface TeleportBurstSpec {
  id: number;
  persona: ExplicitPersona;
  /** Normalized horizontal origin (0..1) inside the stage */
  fromX: number;
  /** Normalized horizontal destination (0..1) inside the stage */
  toX: number;
  kind: "swap" | "reposition" | "guest-enter" | "guest-exit";
}

const ARONA_PARTICLE_COLORS = ["#72DAFF", "#A7ECFF", "#42B6E8", "#FFFFFF", "#DCEFFF"];
const PLANA_PARTICLE_COLORS = ["#F29FC4", "#FFD5E8", "#B8D4F6", "#FFFFFF", "#8ABAE6"];

/**
 * Blue Archive style geometric fragment teleport burst canvas (tiny triangles, circles,
 * crosses, and pixel diamonds scattering and re-assembling cleanly without purple UI tint).
 * Respects prefers-reduced-motion and visibility state (zero idle RAF when inactive).
 */
export function TeleportParticleCanvas({
  burst,
  reducedMotion,
}: {
  burst: TeleportBurstSpec | null;
  reducedMotion: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!burst || reducedMotion) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const parent = canvas.parentElement;
    const width = Math.max(240, parent?.clientWidth ?? 640);
    const height = Math.max(84, parent?.clientHeight ?? 96);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const palette = burst.persona === "plana" ? PLANA_PARTICLE_COLORS : ARONA_PARTICLE_COLORS;
    const shapes: Particle["shape"][] = ["triangle", "circle", "cross", "diamond"];
    const particles: Particle[] = [];

    const spawnCluster = (normX: number, count: number, outward: boolean) => {
      const cx = width * Math.max(0.08, Math.min(0.92, normX));
      const cy = height * 0.54;
      for (let i = 0; i < count; i += 1) {
        const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.65;
        const speed = (outward ? 1 : -0.75) * (28 + Math.random() * 68);
        const startOffsetR = outward ? 4 + Math.random() * 18 : 26 + Math.random() * 34;
        particles.push({
          x: cx + Math.cos(angle) * startOffsetR,
          y: cy + Math.sin(angle) * (startOffsetR * 0.72) + (Math.random() - 0.5) * 20,
          vx: Math.cos(angle) * speed + (burst.toX - burst.fromX) * 58,
          vy: Math.sin(angle) * speed * 0.62 - 22 - Math.random() * 24,
          size: 3.2 + Math.random() * 4.4,
          shape: shapes[i % shapes.length],
          color: palette[i % palette.length],
          alpha: 0.92,
          rotation: Math.random() * Math.PI * 2,
          vRot: (Math.random() - 0.5) * 5.2,
          life: 0,
          maxLife: 480 + Math.random() * 380,
        });
      }
    };

    // Outward dematerialize scatter at origin + inward/upward shimmer at destination
    spawnCluster(burst.fromX, 24, true);
    if (burst.kind === "reposition" || burst.kind === "swap") {
      spawnCluster(burst.toX, 22, false);
    }

    let rafId = 0;
    let lastTs = performance.now();
    let active = true;

    const drawShape = (p: Particle) => {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rotation);
      ctx.globalAlpha = Math.max(0, Math.min(1, p.alpha));
      ctx.fillStyle = p.color;
      ctx.strokeStyle = p.color;

      const s = p.size;
      if (p.shape === "triangle") {
        ctx.beginPath();
        ctx.moveTo(0, -s);
        ctx.lineTo(s * 0.88, s * 0.74);
        ctx.lineTo(-s * 0.88, s * 0.74);
        ctx.closePath();
        ctx.fill();
      } else if (p.shape === "circle") {
        ctx.beginPath();
        ctx.arc(0, 0, s * 0.55, 0, Math.PI * 2);
        ctx.lineWidth = 1.6;
        ctx.stroke();
      } else if (p.shape === "cross") {
        ctx.lineWidth = 1.8;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(-s * 0.65, 0);
        ctx.lineTo(s * 0.65, 0);
        ctx.moveTo(0, -s * 0.65);
        ctx.lineTo(0, s * 0.65);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.moveTo(0, -s * 0.75);
        ctx.lineTo(s * 0.75, 0);
        ctx.lineTo(0, s * 0.75);
        ctx.lineTo(-s * 0.75, 0);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    };

    const tick = (now: number) => {
      if (!active) return;
      if (document.hidden) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        return;
      }
      const dtMs = Math.min(48, Math.max(0, now - lastTs));
      lastTs = now;
      const dtSec = dtMs / 1000;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      let aliveCount = 0;
      for (const p of particles) {
        p.life += dtMs;
        if (p.life >= p.maxLife) continue;
        aliveCount += 1;
        const progress = p.life / p.maxLife;
        p.x += p.vx * dtSec;
        p.y += p.vy * dtSec;
        p.vx *= 0.96;
        p.vy *= 0.96;
        p.rotation += p.vRot * dtSec;
        // Fade in quickly then dissolve smoothly
        p.alpha = progress < 0.18 ? progress / 0.18 : 1 - (progress - 0.18) / 0.82;
        drawShape(p);
      }

      if (aliveCount > 0) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      active = false;
      window.cancelAnimationFrame(rafId);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    };
  }, [burst, reducedMotion]);

  return (
    <canvas
      ref={canvasRef}
      className="arona-stage-particles"
      data-teleport-active={burst ? burst.kind : "none"}
      aria-hidden="true"
    />
  );
}
