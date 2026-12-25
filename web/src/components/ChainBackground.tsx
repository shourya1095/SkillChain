"use client";
import { useEffect, useRef, useState } from "react";

/*
 * The home page backdrop: chains of blocks, where every block is a freelance job.
 * The top face shows the skill, the side face carries the job's escrow rail. Jobs enter at the
 * lower left with their milestones locked (blue); a coin crosses the link each time one is paid
 * (green), so a job is fully paid by the time it leaves at the upper right.
 *
 * The whole scene is a pure function of time, so a paused or reduced-motion page is just one frame.
 */

const COS = Math.cos(Math.PI / 6);
const START = 40; // seconds into the scene at load
const COIN_SECONDS = 4;
const PAUSED_KEY = "skillchain:background-paused";

// Skill glyphs on a 24x24 grid, drawn as strokes: code, design, writing, photo, data, audio.
const GLYPHS = [
  "M8 8.5l-6 3.5 6 3.5M16 8.5l6 3.5-6 3.5M13.5 6l-3 12",
  "M12 3l5 8-5 10-5-10zM12 3v9M10.5 12.5h3",
  "M5 3h10l4 4v14H5zM8.5 9h5M8.5 13h7M8.5 17h7",
  "M3 8h4l2-3h6l2 3h4v11H3zM12 9.5a3.5 3.5 0 1 0 .01 0",
  "M4 4v16h16M8 16v-4M12.5 16V8M17 16v-6",
  "M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21",
];

type Palette = Record<"ink" | "surface" | "line" | "locked" | "lockedSoft" | "paid" | "paidSoft", string>;

function readPalette(): Palette {
  const css = getComputedStyle(document.documentElement);
  const v = (name: string) => css.getPropertyValue(name).trim();
  return {
    ink: v("--ink-3"),
    surface: v("--surface"),
    line: v("--line-2"),
    locked: v("--locked"),
    lockedSoft: v("--locked-soft"),
    paid: v("--paid"),
    paidSoft: v("--paid-soft"),
  };
}

/** Stable pseudo-random number in [0, 1) for a block. */
function rand(lane: number, index: number, salt: number) {
  const n = Math.sin(lane * 127.1 + index * 311.7 + salt * 74.7) * 43758.5453;
  return n - Math.floor(n);
}

function drawScene(ctx: CanvasRenderingContext2D, w: number, h: number, dpr: number, t: number, c: Palette, glyphs: Path2D[]) {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const size = w < 760 ? 52 : 80;
  const pitch = size * 2.3; // distance between neighbouring blocks in a chain
  const laneGap = size * 4.2; // vertical distance between chains
  const margin = size * 2;
  const laneLength = (w + margin * 2) / COS;
  const slope = 0.5 / COS;
  const laneCount = Math.ceil((h + w * slope) / laneGap) + 1;

  // Set the transform so that (a, b) is measured along two isometric axes from a screen point.
  const plane = (x: number, y: number, ax: number, ay: number, bx: number, by: number) =>
    ctx.setTransform(dpr * ax, dpr * ay, dpr * bx, dpr * by, dpr * x, dpr * y);

  for (let lane = 0; lane < laneCount; lane++) {
    const speed = 9 + rand(lane, 0, 1) * 5; // px per second
    const travelled = t * speed + rand(lane, 0, 2) * pitch;
    const base = (lane + 0.35) * laneGap;
    const newest = Math.floor(travelled / pitch);
    const oldest = Math.ceil((travelled - laneLength) / pitch);

    // Oldest blocks sit furthest up the chain, so drawing them first keeps the overlap right.
    for (let i = oldest; i <= newest; i++) {
      const dist = travelled - i * pitch;
      const x = dist * COS - margin; // centre of the block's top face
      const y = base - x * slope;
      if (y < -size * 2 || y > h + size * 2) continue;

      const segments = 2 + Math.floor(rand(lane, i, 3) * 3);
      let paid = 0;
      let coin = -1;
      for (let s = 0; s < segments; s++) {
        const at = laneLength * (0.16 + ((s + 0.2 + rand(lane, i, 5 + s) * 0.6) / segments) * 0.66);
        const secondsAway = (at - dist) / speed;
        if (secondsAway <= 0) paid++;
        else if (secondsAway < COIN_SECONDS) coin = 1 - secondsAway / COIN_SECONDS;
      }
      const settled = paid === segments;
      const half = size / 2;

      // The link back to the next job, drawn first so this block covers its end.
      const midY = y + half; // centre of the cube
      const at = (d: number) => [x - d * COS, midY + d * 0.5] as const;
      const [x1, y1] = at(half);
      const [x2, y2] = at(pitch - half);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.lineCap = "round";
      ctx.strokeStyle = c.line;
      ctx.lineWidth = size * 0.13;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.strokeStyle = c.surface;
      ctx.lineWidth = size * 0.13 - 2.5;
      ctx.stroke();

      // Top face: spans up-right (along the chain) and down-right (across it).
      plane(x, y, COS, -0.5, COS, 0.5);
      ctx.fillStyle = settled ? c.paidSoft : c.surface;
      ctx.strokeStyle = c.line;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.rect(-half, -half, size, size);
      ctx.fill();
      ctx.stroke();
      const g = (size * 0.56) / 24;
      ctx.scale(g, g);
      ctx.translate(-12, -12);
      ctx.strokeStyle = settled ? c.paid : c.ink;
      ctx.lineWidth = 1.7;
      ctx.lineJoin = "round";
      ctx.stroke(glyphs[Math.floor(rand(lane, i, 4) * glyphs.length)]);

      // End face, looking back down the chain.
      plane(x - size * COS, y, COS, 0.5, 0, 1);
      ctx.fillStyle = "#e4eaf4";
      ctx.strokeStyle = c.line;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.rect(0, 0, size, size);
      ctx.fill();
      ctx.stroke();

      // Side face, along the chain, with the escrow rail.
      plane(x, y + half, COS, -0.5, 0, 1);
      ctx.fillStyle = "#eff3fa";
      ctx.beginPath();
      ctx.rect(0, 0, size, size);
      ctx.fill();
      ctx.stroke();
      const inset = size * 0.13;
      const gap = size * 0.045;
      const segWidth = (size - inset * 2 - gap * (segments - 1)) / segments;
      for (let s = 0; s < segments; s++) {
        ctx.fillStyle = s < paid ? c.paid : c.locked;
        ctx.beginPath();
        ctx.roundRect(inset + s * (segWidth + gap), size * 0.4, segWidth, size * 0.2, size * 0.035);
        ctx.fill();
      }

      // The payment itself, crossing the link into this block.
      if (coin >= 0) {
        const eased = coin * coin * (3 - 2 * coin);
        const [cx, cy] = at(size * 0.55 + (pitch - size * 1.1) * (1 - eased));
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.globalAlpha = Math.min(1, coin * 6, (1 - coin) * 6);
        ctx.fillStyle = c.paid;
        ctx.strokeStyle = c.surface;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(cx, cy, size * 0.15, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = c.surface;
        ctx.font = `700 ${size * 0.2}px "Instrument Sans Variable", sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("$", cx, cy + size * 0.01);
        ctx.globalAlpha = 1;
      }
    }
  }
}

export function ChainBackground() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const clock = useRef(START);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    try {
      setPaused(localStorage.getItem(PAUSED_KEY) === "1");
    } catch {
      // Storage can be blocked; the animation just starts running.
    }
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const palette = readPalette();
    const glyphs = GLYPHS.map((d) => new Path2D(d));
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let last = 0;
    let w = 0;
    let h = 0;
    let dpr = 1;

    const draw = () => drawScene(ctx, w, h, dpr, clock.current, palette, glyphs);
    const tick = (now: number) => {
      // Cap the step so returning to a hidden tab carries on instead of jumping.
      if (last) clock.current += Math.min(now - last, 100) / 1000;
      last = now;
      draw();
      frame = requestAnimationFrame(tick);
    };
    const start = () => {
      cancelAnimationFrame(frame);
      last = 0;
      if (paused || reduced.matches) draw();
      else frame = requestAnimationFrame(tick);
    };
    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      draw();
    };

    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    resize();
    start();
    reduced.addEventListener("change", start);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      reduced.removeEventListener("change", start);
    };
  }, [paused]);

  const toggle = () => {
    setPaused(!paused);
    try {
      localStorage.setItem(PAUSED_KEY, paused ? "0" : "1");
    } catch {
      // Not remembered, but the toggle still works for this visit.
    }
  };
  const label = paused ? "Play background animation" : "Pause background animation";

  return (
    <>
      <canvas ref={canvasRef} className="chain-bg" aria-hidden="true" />
      <button type="button" className="secondary chain-bg-toggle" onClick={toggle} aria-label={label} title={label}>
        <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor" aria-hidden="true">
          {paused ? <path d="M3 1.5v11l9-5.5z" /> : <path d="M2.5 1.5h3v11h-3zM8.5 1.5h3v11h-3z" />}
        </svg>
      </button>
    </>
  );
}
