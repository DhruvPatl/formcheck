import type { Analyzer, LiveMetric, RepReport } from '../analysis/types';
import type { Body, Joint } from '../pose/body';

const BONES: [Joint, Joint][] = [
  ['ear', 'shoulder'], ['shoulder', 'elbow'], ['elbow', 'wrist'], ['shoulder', 'hip'],
  ['hip', 'knee'], ['knee', 'ankle'], ['ankle', 'heel'], ['heel', 'toe'], ['ankle', 'toe'],
];

const ACCENT = '#c6ff3d';
const BAD = '#ff5c4d';
const OK = '#c6ff3d';
const PATH = '#ffd23f';

export interface Hud {
  exercise: string;
  reps: number;
  half: number;
  metrics: LiveMetric[];
  last: RepReport | null;
  warning: string | null;
  phase: string;
}

/** Draws the camera frame plus annotations into one canvas (so recordings include them). */
export function drawFrame(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  body: Body | null,
  analyzer: Analyzer,
  path: { x: number; y: number }[],
  hud: Hud,
) {
  const { width: w, height: h } = ctx.canvas;
  ctx.drawImage(source, 0, 0, w, h);
  const u = Math.min(w, h) / 100; // 1% of the short side: scale everything off this

  if (body) {
    // Bar path (current rep).
    if (path.length > 1) {
      ctx.strokeStyle = PATH;
      ctx.lineWidth = u * 0.7;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      path.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.stroke();
    }

    const used = new Set<Joint>(analyzer.joints);
    ctx.lineCap = 'round';
    for (const [a, b] of BONES) {
      const strong = used.has(a) && used.has(b);
      ctx.strokeStyle = strong ? ACCENT : 'rgba(255,255,255,0.45)';
      ctx.lineWidth = strong ? u * 1.1 : u * 0.5;
      ctx.beginPath();
      ctx.moveTo(body[a].x, body[a].y);
      ctx.lineTo(body[b].x, body[b].y);
      ctx.stroke();
    }
    for (const j of Object.keys(body) as (Joint | 't' | 'side' | 'footDir' | 'headDir')[]) {
      if (j === 't' || j === 'side' || j === 'footDir' || j === 'headDir') continue;
      const p = body[j];
      ctx.fillStyle = p.v < 0.5 ? BAD : '#fff';
      ctx.beginPath();
      ctx.arc(p.x, p.y, u * (used.has(j) ? 1.2 : 0.7), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  drawHud(ctx, hud, u);
}

function pill(ctx: CanvasRenderingContext2D, x: number, y: number, text: string, size: number, bg: string, fg = '#0b0b0b') {
  ctx.font = `700 ${size}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
  const tw = ctx.measureText(text).width;
  const pad = size * 0.45;
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect(x, y, tw + pad * 2, size * 1.5, size * 0.4);
  ctx.fill();
  ctx.fillStyle = fg;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + pad, y + size * 0.78);
  return tw + pad * 2;
}

function drawHud(ctx: CanvasRenderingContext2D, hud: Hud, u: number) {
  const m = u * 3;
  ctx.textBaseline = 'alphabetic';

  // Big rep counter.
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.beginPath();
  ctx.roundRect(m, m, u * 22, u * 22, u * 2.5);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.font = `800 ${u * 13}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText(String(hud.reps), m + u * 11, m + u * 14.5);
  ctx.font = `600 ${u * 2.6}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
  ctx.fillStyle = hud.half ? BAD : 'rgba(255,255,255,0.7)';
  ctx.fillText(hud.half ? `${hud.half} HALF` : hud.exercise.toUpperCase(), m + u * 11, m + u * 19.5);
  ctx.textAlign = 'left';

  // Live metrics.
  let y = m;
  const x = m + u * 25;
  for (const metric of hud.metrics) {
    pill(ctx, x, y, `${metric.label} ${metric.value}`, u * 2.8, 'rgba(0,0,0,0.6)', '#fff');
    y += u * 5;
  }

  // Last rep verdict along the bottom.
  const { height: h } = ctx.canvas;
  if (hud.last) {
    const r = hud.last;
    const color = !r.full ? BAD : r.cue ? PATH : OK;
    const text = !r.full ? `Rep ${r.index}: half rep, ${r.cue ?? ''}` : r.cue ? `Rep ${r.index}: ${r.cue}` : `Rep ${r.index}: clean`;
    pill(ctx, m, h - m - u * 6, `${text}  ·  ${r.score}`, u * 3.6, color);
  }

  if (hud.warning) pill(ctx, m, m + u * 25, hud.warning, u * 2.8, BAD, '#fff');
}
