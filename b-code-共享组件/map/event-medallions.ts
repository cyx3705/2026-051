import {nomosFont} from '../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';
import {drawCopperMedallionFace,easeEventFade as ease} from './event-ink.js';
import type {MedallionKind} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/event-kinds.js';

export const medallionStyles = {
  war_decl: { badge: '宣战', accent: '#8b2424' },
  surrender: { badge: '投降', accent: '#4d5b66' },
  peace: { badge: '和平', accent: '#1f497a' },
  coup: { badge: '政变', accent: '#9a361a' },
  exile: { badge: '流亡', accent: '#284d82' },
  mobilize: { badge: '动员', accent: '#6b5322' },
  twist: { badge: '反转', accent: '#6b2140' },
  front: { badge: '战线', accent: '#8f4722' },
  attack: { badge: '进攻', accent: '#a3242b' },
  encircle: { badge: '合围', accent: '#9e431a' },
  defend: { badge: '防线', accent: '#1f497a' },
  siege: { badge: '围困', accent: '#6b2140' },
} as const satisfies Record<MedallionKind,{badge:string;accent:string}>;

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const clamp01 = (x: number) => clamp(x, 0, 1);
const easeOutBack = (x: number) => {
  const t = clamp01(x);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};
const smoothstep = (e0: number, e1: number, x: number) => {
  const t = clamp01((x - e0) / Math.max(1e-6, e1 - e0));
  return t * t * (3 - 2 * t);
};

function roundRectPath(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function drawMedallionBase(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  cx: number,
  cy: number,
  R: number,
  accent: string,
  opts?: { ghost?: boolean; scale?: number; fill?: string }
) {
  const sc = opts?.scale ?? 1;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale?.(sc, sc);
  if (opts?.ghost) {
    ctx.beginPath();
    ctx.arc(0, 0, R * 0.78, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(244, 239, 228, 0.62)';
    ctx.fill();
    ctx.setLineDash?.([4, 3]);
    ctx.lineWidth = Math.max(1.2, R * 0.06);
    ctx.strokeStyle = 'rgba(46, 56, 54, 0.65)';
    ctx.stroke?.();
    ctx.setLineDash?.([]);
    ctx.restore();
    return;
  }
  drawCopperMedallionFace(ctx, R, accent, opts?.fill);
  ctx.restore();
}

function drawPulseRing(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  color: string,
  lineWidth: number,
  alpha: number
) {
  if (alpha <= 0.01 || r <= 1 || typeof ctx.stroke !== 'function') return;
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.lineWidth = lineWidth;
  ctx.strokeStyle = color;
  ctx.stroke();
  ctx.restore();
}

function drawStarSpark(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  cx: number,
  cy: number,
  rOuter: number,
  rInner: number,
  points: number,
  fill: string,
  rot = 0
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rot);
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const rad = i % 2 === 0 ? rOuter : rInner;
    const a = (i * Math.PI) / points;
    if (i === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
    else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.restore();
}

function drawSaber(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  len: number,
  bladeColor: string,
  hiltColor: string
) {
  const tipY = -len * 0.62;
  const guardY = len * 0.24;
  const pommelY = len * 0.44;
  const w = len * 0.085;
  ctx.beginPath();
  ctx.moveTo(0, tipY);
  ctx.quadraticCurveTo(w * 1.45, -len * 0.18, w * 0.9, guardY);
  ctx.lineTo(-w * 0.9, guardY);
  ctx.quadraticCurveTo(-w * 0.2, -len * 0.18, 0, tipY);
  ctx.closePath();
  ctx.fillStyle = bladeColor;
  ctx.fill();
  ctx.lineWidth = Math.max(1, len * 0.032);
  ctx.strokeStyle = '#1e2421';
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(-len * 0.18, guardY);
  ctx.lineTo(len * 0.18, guardY);
  ctx.lineWidth = Math.max(1.8, len * 0.07);
  ctx.lineCap = 'round';
  ctx.strokeStyle = hiltColor;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(0, guardY);
  ctx.lineTo(0, pommelY);
  ctx.lineWidth = Math.max(1.5, len * 0.06);
  ctx.strokeStyle = '#1e2421';
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, pommelY + len * 0.03, len * 0.055, 0, Math.PI * 2);
  ctx.fillStyle = hiltColor;
  ctx.fill();
}

function drawCrownShape(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  w: number,
  h: number,
  fill: string,
  stroke: string,
  half?: 'left' | 'right'
) {
  ctx.beginPath();
  if (half === 'left') {
    ctx.moveTo(-w * 0.5, h * 0.35);
    ctx.lineTo(-w * 0.56, -h * 0.30);
    ctx.lineTo(-w * 0.25, h * 0.02);
    ctx.lineTo(0, -h * 0.46);
    ctx.lineTo(-w * 0.04, -h * 0.05);
    ctx.lineTo(w * 0.03, h * 0.35);
    ctx.closePath();
  } else if (half === 'right') {
    ctx.moveTo(w * 0.03, h * 0.35);
    ctx.lineTo(-w * 0.04, -h * 0.05);
    ctx.lineTo(0, -h * 0.46);
    ctx.lineTo(w * 0.25, h * 0.02);
    ctx.lineTo(w * 0.56, -h * 0.30);
    ctx.lineTo(w * 0.5, h * 0.35);
    ctx.closePath();
  } else {
    ctx.moveTo(-w * 0.5, h * 0.35);
    ctx.lineTo(-w * 0.56, -h * 0.30);
    ctx.lineTo(-w * 0.25, h * 0.02);
    ctx.lineTo(0, -h * 0.46);
    ctx.lineTo(w * 0.25, h * 0.02);
    ctx.lineTo(w * 0.56, -h * 0.30);
    ctx.lineTo(w * 0.5, h * 0.35);
    ctx.closePath();
  }
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = Math.max(1.1, w * 0.055);
  ctx.lineJoin = 'round';
  ctx.strokeStyle = stroke;
  ctx.stroke();
}

function drawGearShape(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  cx: number,
  cy: number,
  pitchR: number,
  teeth: number,
  angle: number,
  fill: string,
  stroke: string
) {
  const outerR = pitchR * 1.18;
  const innerR = pitchR * 0.84;
  const holeR = pitchR * 0.34;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);
  ctx.beginPath();
  const step = (Math.PI * 2) / teeth;
  for (let i = 0; i < teeth; i++) {
    const a0 = i * step;
    const a1 = a0 + step * 0.16;
    const a2 = a0 + step * 0.36;
    const a3 = a0 + step * 0.56;
    const a4 = a0 + step * 0.76;
    if (i === 0) ctx.moveTo(Math.cos(a0) * innerR, Math.sin(a0) * innerR);
    else ctx.lineTo(Math.cos(a0) * innerR, Math.sin(a0) * innerR);
    ctx.lineTo(Math.cos(a1) * innerR, Math.sin(a1) * innerR);
    ctx.lineTo(Math.cos(a2) * outerR, Math.sin(a2) * outerR);
    ctx.lineTo(Math.cos(a3) * outerR, Math.sin(a3) * outerR);
    ctx.lineTo(Math.cos(a4) * innerR, Math.sin(a4) * innerR);
  }
  ctx.closePath();
  ctx.moveTo(holeR, 0);
  ctx.arc(0, 0, holeR, 0, Math.PI * 2, true);
  ctx.fillStyle = fill;
  ctx.fill('evenodd');
  ctx.lineWidth = Math.max(1.0, pitchR * 0.10);
  ctx.lineJoin = 'round';
  ctx.strokeStyle = stroke;
  ctx.stroke();
  ctx.restore();
}

export function drawEventRoutes(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  R: number,
  elapsed: number,
  accent: string,
  arcs: Array<{ pts: Array<{ x: number; y: number; alpha: number }> }>
) {
  const drawFrac = ease((elapsed - 0.10) / 0.92);

  // One-shot synchronized ultimatum arcs from all declaring countries to all targets
  if (arcs.length) {
    for (const arc of arcs) {
      const arcPts = arc.pts;
      if (arcPts.length < 2) continue;
      const maxIdx = Math.max(1, Math.floor((arcPts.length - 1) * drawFrac));
      ctx.save();
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(arcPts[0].x, arcPts[0].y);
      for (let i = 1; i <= maxIdx; i++) ctx.lineTo(arcPts[i].x, arcPts[i].y);
      ctx.strokeStyle = 'rgba(20, 24, 22, 0.34)';
      ctx.lineWidth = Math.max(2.6, R * 0.14);
      ctx.stroke();

      ctx.setLineDash([7, 5]);
      ctx.lineWidth = Math.max(1.9, R * 0.095);
      ctx.strokeStyle = accent || 'rgba(158, 34, 38, 0.90)';
      ctx.stroke();
      ctx.setLineDash([]);

      if (drawFrac > 0.04 && drawFrac < 0.985) {
        const head = arcPts[maxIdx];
        drawStarSpark(ctx, head.x, head.y, R * 0.24, R * 0.07, 4, 'rgba(246, 206, 94, 0.95)', elapsed * 3.0);
        ctx.beginPath();
        ctx.arc(head.x, head.y, Math.max(2.4, R * 0.09), 0, Math.PI * 2);
        ctx.fillStyle = accent || '#9e2226';
        ctx.fill();
      }
      ctx.restore();
    }
  }

}

function drawWarDeclMarker(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  cx: number,
  cy: number,
  R: number,
  state: {elapsed:number},
  accent: string,
) {
  const { elapsed } = state;
  // Single clash shockwave once blades meet at focal medallion
  const clashT = clamp01((elapsed - 0.38) / 0.95);
  if (elapsed >= 0.38 && clashT < 1) {
    drawPulseRing(ctx, cx, cy, R * (0.9 + clashT * 1.45), 'rgba(206, 56, 46, 0.9)', Math.max(1.5, R * 0.09), 1 - clashT);
    drawPulseRing(ctx, cx, cy, R * (0.8 + clashT * 0.95), 'rgba(218, 174, 72, 0.85)', Math.max(1.1, R * 0.055), 1 - clashT);
  }

  const pop = easeOutBack(elapsed / 0.32);
  drawMedallionBase(ctx, cx, cy, R, accent, { scale: clamp(pop, 0.4, 1.08) });

  // Sabers sweep in once and lock crossed
  const swing = ease((elapsed - 0.08) / 0.40);
  const spread = (1 - swing) * 0.68;
  const shift = (1 - swing) * R * 0.34;
  const saberLen = R * 1.18;

  ctx.save();
  ctx.translate(cx - shift, cy + shift * 0.2);
  ctx.rotate(0.68 + spread);
  drawSaber(ctx, saberLen, '#d8dde0', '#b5842c');
  ctx.restore();

  ctx.save();
  ctx.translate(cx + shift, cy + shift * 0.2);
  ctx.scale(-1, 1);
  ctx.rotate(0.68 + spread);
  drawSaber(ctx, saberLen, '#eef1f2', '#c79434');
  ctx.restore();

  // Single golden clash spark right when blades collide
  if (elapsed >= 0.38 && elapsed <= 0.98) {
    const sp = 1 - Math.abs((elapsed - 0.52) / 0.36);
    if (sp > 0) {
      drawStarSpark(ctx, cx, cy - R * 0.08, R * 0.44 * sp, R * 0.12 * sp, 8, 'rgba(244, 206, 98, 0.94)', elapsed * 2.2);
    }
  }
}

function drawSurrenderMarker(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  cx: number,
  cy: number,
  R: number,
  state: {elapsed:number},
  accent: string
) {
  const { elapsed } = state;
  // Single pale truce ring during unfurl
  const halo = clamp01((elapsed - 0.36) / 0.95);
  if (elapsed >= 0.36 && halo < 1) {
    drawPulseRing(ctx, cx, cy, R * (0.98 + halo * 0.85), 'rgba(122, 138, 150, 0.65)', Math.max(1.1, R * 0.055), (1 - halo) * 0.72);
  }

  const pop = easeOutBack(elapsed / 0.30);
  drawMedallionBase(ctx, cx, cy, R, accent, { scale: clamp(pop, 0.4, 1.06) });

  const poleGrow = ease((elapsed - 0.06) / 0.34);
  const unfurl = ease((elapsed - 0.30) / 0.42);
  const waveT = clamp01((elapsed - 0.38) / 1.75);
  const waveDamp = 1 - ease(waveT);
  const wavePhase = waveT * Math.PI * 4.0;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-0.22);

  const baseY = R * 0.54;
  const topY = baseY - R * 1.10 * poleGrow;
  const poleX = -R * 0.32;

  if (unfurl > 0.02) {
    const fw = R * 0.88 * unfurl;
    const fh = R * 0.56;
    const wy1 = Math.sin(wavePhase) * R * 0.075 * unfurl * waveDamp;
    const wy2 = Math.cos(wavePhase * 0.95) * R * 0.09 * unfurl * waveDamp;
    ctx.beginPath();
    ctx.moveTo(poleX, topY + R * 0.05);
    ctx.bezierCurveTo(
      poleX + fw * 0.38, topY + R * 0.02 + wy1,
      poleX + fw * 0.70, topY + R * 0.09 - wy2,
      poleX + fw, topY + R * 0.06 + wy2
    );
    ctx.lineTo(poleX + fw, topY + fh + wy2 * 0.9);
    ctx.bezierCurveTo(
      poleX + fw * 0.70, topY + fh - wy2,
      poleX + fw * 0.38, topY + fh + wy1,
      poleX, topY + fh
    );
    ctx.closePath();
    ctx.fillStyle = '#fcfaf4';
    ctx.fill();
    ctx.lineWidth = Math.max(1.1, R * 0.052);
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#252d2b';
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(poleX + fw * 0.44, topY + R * 0.10 + wy1 * 0.6);
    ctx.quadraticCurveTo(poleX + fw * 0.52, topY + fh * 0.55, poleX + fw * 0.42, topY + fh * 0.92 + wy1 * 0.5);
    ctx.lineWidth = Math.max(0.8, R * 0.032);
    ctx.strokeStyle = 'rgba(110, 122, 128, 0.55)';
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.moveTo(poleX, baseY);
  ctx.lineTo(poleX, topY);
  ctx.lineWidth = Math.max(1.8, R * 0.078);
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#332b1c';
  ctx.stroke();

  if (poleGrow > 0.5) {
    ctx.beginPath();
    ctx.arc(poleX, topY, R * 0.072, 0, Math.PI * 2);
    ctx.fillStyle = '#b5842c';
    ctx.fill();
    ctx.lineWidth = Math.max(0.8, R * 0.03);
    ctx.strokeStyle = '#1e2421';
    ctx.stroke();
  }

  ctx.restore();
}

function drawPeaceMarker(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  cx: number,
  cy: number,
  R: number,
  state: {elapsed:number},
  accent: string
) {
  const { elapsed } = state;
  const stampT = clamp01((elapsed - 0.06) / 0.40);
  const stampScale = stampT < 0.65
    ? 1.42 - 0.48 * ease(stampT / 0.65)
    : 0.94 + 0.06 * ease((stampT - 0.65) / 0.35);

  if (elapsed >= 0.30 && elapsed <= 1.25) {
    const rip = clamp01((elapsed - 0.30) / 0.95);
    drawPulseRing(ctx, cx, cy, R * (0.92 + rip * 1.15), 'rgba(184, 136, 46, 0.85)', Math.max(1.2, R * 0.065), 1 - rip);
  }

  drawMedallionBase(ctx, cx, cy, R, accent, { scale: stampScale });

  const branchT = ease((elapsed - 0.26) / 0.68);
  const sway = Math.sin(clamp01((elapsed - 0.26) / 1.4) * Math.PI * 2) * 0.03 * (1 - clamp01((elapsed - 0.8) / 1.0));

  if (branchT > 0.02) {
    for (const dir of [-1, 1] as const) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(dir, 1);
      ctx.rotate(sway);
      ctx.beginPath();
      const maxAngle = Math.PI * 0.44 * branchT;
      ctx.arc(0, R * 0.04, R * 0.62, Math.PI * 0.56, Math.PI * 0.56 + maxAngle, false);
      ctx.lineWidth = Math.max(1.2, R * 0.048);
      ctx.lineCap = 'round';
      ctx.strokeStyle = '#385c34';
      ctx.stroke();

      const leafCount = 4;
      for (let i = 0; i < leafCount; i++) {
        const thresh = (i + 0.4) / leafCount;
        if (branchT < thresh) continue;
        const lf = clamp01((branchT - thresh) / 0.25);
        const a = Math.PI * 0.60 + (i / (leafCount - 1)) * Math.PI * 0.36;
        const lx = Math.cos(a) * R * 0.62;
        const ly = R * 0.04 + Math.sin(a) * R * 0.62;
        ctx.save();
        ctx.translate(lx, ly);
        ctx.rotate(a - Math.PI * 0.45);
        ctx.scale(lf, lf);
        ctx.beginPath();
        ctx.ellipse(0, -R * 0.11, R * 0.055, R * 0.12, 0.3, 0, Math.PI * 2);
        ctx.fillStyle = i % 2 === 0 ? '#507a44' : '#659052';
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();
    }
  }

  ctx.save();
  ctx.translate(cx, cy - R * 0.03);
  ctx.scale(stampScale, stampScale);
  const sealR = R * 0.36;
  const lobes = 12;
  ctx.beginPath();
  for (let i = 0; i < lobes * 2; i++) {
    const rad = i % 2 === 0 ? sealR * 1.06 : sealR * 0.90;
    const a = (i * Math.PI) / lobes;
    if (i === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
    else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
  }
  ctx.closePath();
  ctx.fillStyle = '#992828';
  ctx.fill();
  ctx.lineWidth = Math.max(1.0, R * 0.04);
  ctx.strokeStyle = '#5e1414';
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, sealR * 0.62, 0, Math.PI * 2);
  ctx.lineWidth = Math.max(0.9, R * 0.035);
  ctx.strokeStyle = '#e6c26b';
  ctx.stroke();

  // Single gold sheen sweep across the seal
  if (elapsed >= 0.90 && elapsed <= 1.85) {
    const p = (elapsed - 0.90) / 0.95;
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, sealR * 0.9, 0, Math.PI * 2);
    ctx.clip();
    const sx = (-1.2 + p * 2.4) * sealR;
    ctx.strokeStyle = 'rgba(255, 236, 176, 0.72)';
    ctx.lineWidth = sealR * 0.38;
    ctx.beginPath();
    ctx.moveTo(sx - sealR * 0.4, -sealR);
    ctx.lineTo(sx + sealR * 0.4, sealR);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

function drawCoupMarker(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  cx: number,
  cy: number,
  R: number,
  state: {elapsed:number},
  accent: string
) {
  const { elapsed } = state;
  const splitT = ease((elapsed - 0.30) / 0.28);
  const pop = easeOutBack(elapsed / 0.28);

  if (elapsed >= 0.34 && elapsed <= 1.40) {
    const rip = clamp01((elapsed - 0.34) / 1.06);
    drawPulseRing(ctx, cx, cy, R * (0.95 + rip * 1.25), 'rgba(214, 92, 34, 0.88)', Math.max(1.4, R * 0.08), 1 - rip);
  }

  drawMedallionBase(ctx, cx, cy, R, accent, { scale: clamp(pop, 0.4, 1.08) });

  const cw = R * 0.96;
  const ch = R * 0.68;
  const jitter = elapsed >= 0.32 && elapsed <= 1.15
    ? Math.sin((elapsed - 0.32) * 26) * 0.025 * (1 - clamp01((elapsed - 0.32) / 0.83))
    : 0;

  if (splitT < 0.05) {
    ctx.save();
    ctx.translate(cx, cy + R * 0.04);
    drawCrownShape(ctx, cw, ch, '#d4a23a', '#1e2421');
    ctx.restore();
  } else {
    const sep = splitT * R * 0.14;
    const tilt = splitT * 0.20 + jitter;
    ctx.save();
    ctx.translate(cx - sep, cy + R * 0.06);
    ctx.rotate(-tilt);
    drawCrownShape(ctx, cw, ch, '#d4a23a', '#1e2421', 'left');
    ctx.restore();

    ctx.save();
    ctx.translate(cx + sep, cy + R * 0.06);
    ctx.rotate(tilt);
    drawCrownShape(ctx, cw, ch, '#c78c28', '#1e2421', 'right');
    ctx.restore();

    const boltFade = clamp01(1 - (elapsed - 0.32) / 0.85);
    const boltDraw = clamp01((elapsed - 0.28) / 0.16);
    if (boltFade > 0.02) {
      ctx.save();
      ctx.globalAlpha *= 0.28 + 0.72 * boltFade;
      ctx.beginPath();
      ctx.moveTo(cx + R * 0.08, cy - R * 0.62);
      ctx.lineTo(cx - R * 0.10, cy - R * 0.14);
      ctx.lineTo(cx + R * 0.12, cy + R * 0.02);
      if (boltDraw > 0.5) ctx.lineTo(cx - R * 0.08, cy + R * 0.56);
      ctx.lineWidth = Math.max(1.6, R * 0.085);
      ctx.lineJoin = 'miter';
      ctx.strokeStyle = '#d94826';
      ctx.stroke();
      ctx.lineWidth = Math.max(0.8, R * 0.036);
      ctx.strokeStyle = '#ffe58a';
      ctx.stroke();
      ctx.restore();
    }

    const shardT = clamp01((elapsed - 0.34) / 0.65);
    if (shardT > 0 && shardT < 1) {
      const shards = [
        [-0.7, -0.8], [0.75, -0.7], [-0.85, 0.25], [0.85, 0.3],
      ];
      ctx.save();
      ctx.globalAlpha *= 1 - shardT;
      for (const [dx, dy] of shards) {
        const sx = cx + dx * R * (0.28 + shardT * 0.7);
        const sy = cy + dy * R * (0.28 + shardT * 0.7);
        ctx.fillStyle = '#c94324';
        ctx.beginPath();
        ctx.moveTo(sx, sy - R * 0.06);
        ctx.lineTo(sx + R * 0.05, sy + R * 0.05);
        ctx.lineTo(sx - R * 0.05, sy + R * 0.03);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
  }
}

function drawExileMarker(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  cx: number,
  cy: number,
  R: number,
  state: {elapsed:number},
  accent: string
) {
  const pop = clamp(easeOutBack(state.elapsed / 0.32), 0.4, 1.08);
  drawMedallionBase(ctx, cx, cy, R, accent, { scale: pop });
  ctx.save();
  ctx.translate(cx, cy + R * 0.04);
  drawCrownShape(ctx, R * 0.88, R * 0.62, '#e3b448', '#1e2421');
  ctx.restore();
}

function drawMobilizeMarker(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  cx: number,
  cy: number,
  R: number,
  state: {elapsed:number},
  accent: string
) {
  const { elapsed } = state;
  const sweep = ease((elapsed - 0.06) / 0.80);
  const pop = easeOutBack(elapsed / 0.30);

  // Outer brass compass ring sweeps 360° once and settles
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(sweep * 0.65);
  ctx.beginPath();
  ctx.arc(0, 0, R * 1.18, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * sweep);
  ctx.setLineDash([R * 0.24, R * 0.14]);
  ctx.lineWidth = Math.max(1.6, R * 0.075);
  ctx.strokeStyle = 'rgba(140, 107, 50, 0.85)';
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  drawMedallionBase(ctx, cx, cy, R, accent, { scale: clamp(pop, 0.4, 1.06) });

  // Two meshed brass gears complete a crisp one-shot engagement turn and lock
  const r1 = R * 0.32;
  const r2 = R * 0.24;
  const dist = r1 + r2 + R * 0.035;
  const axisAngle = -0.62;
  const g1x = cx - Math.cos(axisAngle) * dist * 0.38;
  const g1y = cy - Math.sin(axisAngle) * dist * 0.38;
  const g2x = g1x + Math.cos(axisAngle) * dist;
  const g2y = g1y + Math.sin(axisAngle) * dist;

  const turn = ease((elapsed - 0.14) / 1.95);
  const omega1 = turn * Math.PI * 1.15;
  const omega2 = -omega1 * (8 / 6) + Math.PI / 6;
  drawGearShape(ctx, g1x, g1y, r1, 8, omega1, '#b68934', '#1e2421');
  drawGearShape(ctx, g2x, g2y, r2, 6, omega2, '#d4a94c', '#1e2421');
}

function drawTwistMarker(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  cx: number,
  cy: number,
  R: number,
  state: {elapsed:number},
  accent: string
) {
  const { elapsed } = state;
  const pop = easeOutBack((elapsed - 0.04) / 0.38);

  // 4-point corner copperplate stars twinkle once in sequence
  const starOffsets = [
    [-1.12, -0.78, 0.32],
    [1.15, -0.68, 0.48],
    [-1.08, 0.72, 0.64],
    [1.10, 0.76, 0.80],
  ];
  for (const [ox, oy, start] of starOffsets) {
    const twT = clamp01((elapsed - start) / 0.90);
    if (twT <= 0 || twT >= 1) continue;
    const tw = Math.sin(twT * Math.PI);
    drawStarSpark(
      ctx,
      cx + ox * R,
      cy + oy * R,
      R * 0.21 * tw,
      R * 0.055 * tw,
      4,
      'rgba(218, 168, 56, 0.94)',
      twT * 1.2
    );
  }

  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(clamp(pop, 0.35, 1.24), clamp(pop, 0.35, 1.24));

  ctx.shadowColor = 'rgba(12, 16, 15, 0.32)';
  ctx.shadowBlur = R * 0.4;
  ctx.shadowOffsetY = R * 0.12;
  const spikes = 12;
  ctx.beginPath();
  for (let i = 0; i < spikes * 2; i++) {
    const rad = i % 2 === 0 ? R * 1.07 : R * 0.88;
    const a = (i * Math.PI) / spikes;
    if (i === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
    else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
  }
  ctx.closePath();
  ctx.fillStyle = 'rgba(244, 239, 228, 0.95)';
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.lineWidth = Math.max(1.3, R * 0.065);
  ctx.strokeStyle = '#1e2421';
  ctx.stroke();

  // Opposing reversal arrows snap a single 180° flip and lock
  const flip = ease((elapsed - 0.16) / 0.85);
  const arrowRot = (1 - flip) * -Math.PI;
  ctx.save();
  ctx.rotate(arrowRot);
  for (const baseA of [0, Math.PI]) {
    ctx.save();
    ctx.rotate(baseA);
    ctx.beginPath();
    ctx.arc(0, 0, R * 0.72, -Math.PI * 0.34, Math.PI * 0.24);
    ctx.lineWidth = Math.max(1.5, R * 0.065);
    ctx.lineCap = 'round';
    ctx.strokeStyle = accent;
    ctx.stroke();
    const tipA = Math.PI * 0.24;
    const tx = Math.cos(tipA) * R * 0.72;
    const ty = Math.sin(tipA) * R * 0.72;
    ctx.translate(tx, ty);
    ctx.rotate(tipA + Math.PI * 0.5);
    ctx.beginPath();
    ctx.moveTo(R * 0.13, 0);
    ctx.lineTo(-R * 0.06, -R * 0.09);
    ctx.lineTo(-R * 0.03, R * 0.09);
    ctx.closePath();
    ctx.fillStyle = accent;
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();

  ctx.font = nomosFont(Math.round(R * 0.95), 700);
  ctx.fillStyle = '#5e1a36';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('?!', 0, R * 0.04);

  ctx.restore();
}

function drawFrontMarker(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  cx: number,
  cy: number,
  R: number,
  state: {elapsed:number},
  accent: string
) {
  const { elapsed } = state;
  const pop = clamp(easeOutBack(elapsed / 0.30), 0.4, 1.06);
  const pulse = clamp01((elapsed - 0.16) / 0.90);
  if (elapsed >= 0.16 && pulse < 1) {
    drawPulseRing(ctx, cx, cy, R * (0.92 + pulse * 0.95), 'rgba(218, 174, 72, 0.78)', Math.max(1.1, R * 0.06), (1 - pulse) * 0.78);
  }
  drawMedallionBase(ctx, cx, cy, R, accent, { scale: pop });
  if (typeof ctx.moveTo !== 'function' || typeof ctx.lineTo !== 'function' || typeof ctx.stroke !== 'function') return;

  const clash = ease((elapsed - 0.06) / 0.45);
  const shift = (1 - clash) * R * 0.24;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Opposing serrated battle-line chevrons meeting across a central brass spark
  for (const dir of [-1, 1] as const) {
    ctx.save();
    ctx.translate(dir * shift, 0);
    ctx.beginPath();
    ctx.moveTo(dir * R * 0.48, -R * 0.42);
    ctx.lineTo(dir * R * 0.12, -R * 0.14);
    ctx.lineTo(dir * R * 0.30, 0);
    ctx.lineTo(dir * R * 0.12, R * 0.14);
    ctx.lineTo(dir * R * 0.48, R * 0.42);
    ctx.lineWidth = Math.max(2.0, R * 0.10);
    ctx.strokeStyle = dir < 0 ? accent : '#344752';
    ctx.stroke();
    ctx.restore();
  }

  ctx.beginPath();
  ctx.moveTo(0, -R * 0.46);
  ctx.lineTo(0, R * 0.46);
  ctx.lineWidth = Math.max(1.3, R * 0.055);
  ctx.strokeStyle = '#c89b3c';
  ctx.stroke();

  if (clash > 0.5) {
    drawStarSpark(ctx, 0, 0, R * 0.24 * clash, R * 0.08 * clash, 4, '#e6bd5c', elapsed * 0.4);
  }
  ctx.restore();
}

function drawAttackMarker(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  cx: number,
  cy: number,
  R: number,
  state: {elapsed:number},
  accent: string
) {
  const { elapsed } = state;
  const pop = clamp(easeOutBack(elapsed / 0.28), 0.4, 1.08);
  const thrust = ease((elapsed - 0.08) / 0.42);
  const wave = clamp01((elapsed - 0.30) / 0.85);
  if (elapsed >= 0.30 && wave < 1) {
    drawPulseRing(ctx, cx, cy, R * (0.95 + wave * 1.15), accent, Math.max(1.3, R * 0.075), (1 - wave) * 0.85);
  }
  drawMedallionBase(ctx, cx, cy, R, accent, { scale: pop });
  if (typeof ctx.moveTo !== 'function' || typeof ctx.lineTo !== 'function' || typeof ctx.stroke !== 'function') return;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-Math.PI * 0.25);
  const slide = (1 - thrust) * -R * 0.36;
  ctx.translate(slide, 0);

  // Kinetic wake chevron
  ctx.beginPath();
  ctx.moveTo(-R * 0.54, -R * 0.22);
  ctx.lineTo(-R * 0.28, 0);
  ctx.lineTo(-R * 0.54, R * 0.22);
  ctx.lineWidth = Math.max(1.5, R * 0.075);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#c89b3c';
  ctx.stroke();

  // Sharp copper-edged spearhead arrow
  ctx.beginPath();
  ctx.moveTo(R * 0.56, 0);
  ctx.lineTo(-R * 0.08, -R * 0.34);
  ctx.lineTo(R * 0.06, -R * 0.11);
  ctx.lineTo(-R * 0.42, -R * 0.11);
  ctx.lineTo(-R * 0.42, R * 0.11);
  ctx.lineTo(R * 0.06, R * 0.11);
  ctx.lineTo(-R * 0.08, R * 0.34);
  ctx.closePath?.();
  ctx.fillStyle = accent;
  ctx.fill();
  ctx.lineWidth = Math.max(1.1, R * 0.048);
  ctx.strokeStyle = '#1e2421';
  ctx.stroke();
  ctx.restore();
}

function drawEncircleMarker(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  cx: number,
  cy: number,
  R: number,
  state: {elapsed:number},
  accent: string
) {
  const { elapsed } = state;
  const pop = clamp(easeOutBack(elapsed / 0.30), 0.4, 1.06);
  const snap = ease((elapsed - 0.10) / 0.52);
  const ring = clamp01((elapsed - 0.42) / 0.88);
  if (elapsed >= 0.42 && ring < 1) {
    drawPulseRing(ctx, cx, cy, R * (1.28 - ring * 0.72), 'rgba(218, 174, 72, 0.88)', Math.max(1.2, R * 0.065), (1 - ring) * 0.85);
  }
  drawMedallionBase(ctx, cx, cy, R, accent, { scale: pop });

  // Central trapped core dot
  ctx.save();
  ctx.translate(cx, cy);
  ctx.beginPath();
  ctx.arc(0, 0, R * 0.18, 0, Math.PI * 2);
  ctx.fillStyle = accent;
  ctx.fill();
  ctx.lineWidth = Math.max(1.0, R * 0.045);
  ctx.strokeStyle = '#e5be62';
  ctx.stroke?.();

  if (typeof ctx.moveTo === 'function' && typeof ctx.lineTo === 'function' && typeof ctx.stroke === 'function') {
    const spread = (1 - snap) * 0.55;
    const sweep = 0.25 + snap * 0.65;
    for (const dir of [-1, 1] as const) {
      ctx.save();
      ctx.scale?.(dir, 1);
      ctx.rotate(-spread);
      const rArc = R * 0.56;
      const a0 = -Math.PI * 0.42;
      const a1 = a0 + Math.PI * 0.78 * sweep;
      ctx.beginPath();
      ctx.arc(0, 0, rArc, a0, a1);
      ctx.lineWidth = Math.max(2.0, R * 0.11);
      ctx.lineCap = 'round';
      ctx.strokeStyle = '#1e2421';
      ctx.stroke();
      ctx.lineWidth = Math.max(1.3, R * 0.072);
      ctx.strokeStyle = '#d4a33b';
      ctx.stroke();

      const tx = Math.cos(a1) * rArc;
      const ty = Math.sin(a1) * rArc;
      ctx.translate(tx, ty);
      ctx.rotate(a1 + Math.PI * 0.52);
      ctx.beginPath();
      ctx.moveTo(R * 0.16, 0);
      ctx.lineTo(-R * 0.08, -R * 0.11);
      ctx.lineTo(-R * 0.05, R * 0.11);
      ctx.closePath?.();
      ctx.fillStyle = accent;
      ctx.fill();
      ctx.restore();
    }
  }
  ctx.restore();
}

function drawDefendMarker(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  cx: number,
  cy: number,
  R: number,
  state: {elapsed:number},
  accent: string
) {
  const { elapsed } = state;
  const pop = clamp(easeOutBack(elapsed / 0.28), 0.4, 1.06);
  const brace = ease((elapsed - 0.10) / 0.48);
  const pulse = clamp01((elapsed - 0.28) / 0.85);
  if (elapsed >= 0.28 && pulse < 1) {
    drawPulseRing(ctx, cx, cy, R * (0.94 + pulse * 0.85), accent, Math.max(1.2, R * 0.065), (1 - pulse) * 0.75);
  }
  drawMedallionBase(ctx, cx, cy, R, accent, { scale: pop });
  if (typeof ctx.moveTo !== 'function' || typeof ctx.lineTo !== 'function' || typeof ctx.stroke !== 'function') return;

  ctx.save();
  ctx.translate(cx, cy + R * 0.03);
  const sc = 0.82 + 0.18 * brace;
  ctx.scale?.(sc, sc);
  const sw = R * 0.48;
  const sh = R * 0.54;
  ctx.beginPath();
  ctx.moveTo(-sw, -sh * 0.78);
  ctx.lineTo(sw, -sh * 0.78);
  ctx.lineTo(sw, sh * 0.06);
  ctx.quadraticCurveTo?.(sw * 0.65, sh * 0.66, 0, sh);
  ctx.quadraticCurveTo?.(-sw * 0.65, sh * 0.66, -sw, sh * 0.06);
  ctx.closePath?.();
  ctx.fillStyle = '#ede5d0';
  ctx.fill();
  ctx.lineWidth = Math.max(1.4, R * 0.072);
  ctx.strokeStyle = '#1e2421';
  ctx.stroke();

  // Inner shield chevron & brass rim
  ctx.beginPath();
  ctx.moveTo(-sw * 0.56, -sh * 0.12);
  ctx.lineTo(0, sh * 0.34);
  ctx.lineTo(sw * 0.56, -sh * 0.12);
  ctx.lineWidth = Math.max(1.8, R * 0.095);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = accent;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(-sw * 0.62, -sh * 0.46);
  ctx.lineTo(sw * 0.62, -sh * 0.46);
  ctx.lineWidth = Math.max(1.3, R * 0.06);
  ctx.strokeStyle = '#b5842c';
  ctx.stroke();
  ctx.restore();
}

function drawSiegeMarker(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  cx: number,
  cy: number,
  R: number,
  state: {elapsed:number},
  accent: string
) {
  const { elapsed } = state;
  const pop = clamp(easeOutBack(elapsed / 0.30), 0.4, 1.06);
  const tighten = ease((elapsed - 0.12) / 0.55);
  const ring = clamp01((elapsed - 0.34) / 0.95);
  if (elapsed >= 0.34 && ring < 1) {
    drawPulseRing(ctx, cx, cy, R * (1.30 - ring * 0.65), 'rgba(139, 36, 36, 0.86)', Math.max(1.2, R * 0.065), (1 - ring) * 0.85);
  }
  drawMedallionBase(ctx, cx, cy, R, accent, { scale: pop });
  if (typeof ctx.moveTo !== 'function' || typeof ctx.lineTo !== 'function' || typeof ctx.stroke !== 'function') return;

  ctx.save();
  ctx.translate(cx, cy);
  // Central crenellated bastion tower
  const tw = R * 0.34;
  const th = R * 0.38;
  ctx.beginPath();
  ctx.moveTo(-tw, th);
  ctx.lineTo(-tw, -th * 0.42);
  ctx.lineTo(-tw * 0.56, -th * 0.42);
  ctx.lineTo(-tw * 0.56, -th * 0.85);
  ctx.lineTo(-tw * 0.18, -th * 0.85);
  ctx.lineTo(-tw * 0.18, -th * 0.42);
  ctx.lineTo(tw * 0.18, -th * 0.42);
  ctx.lineTo(tw * 0.18, -th * 0.85);
  ctx.lineTo(tw * 0.56, -th * 0.85);
  ctx.lineTo(tw * 0.56, -th * 0.42);
  ctx.lineTo(tw, -th * 0.42);
  ctx.lineTo(tw, th);
  ctx.closePath?.();
  ctx.fillStyle = '#313a38';
  ctx.fill();
  ctx.lineWidth = Math.max(1.0, R * 0.045);
  ctx.strokeStyle = '#e0bc6a';
  ctx.stroke();

  // Four inward siege arrows tightening around the bastion
  const dist = R * (0.72 - 0.18 * tighten);
  for (let i = 0; i < 4; i++) {
    ctx.save();
    ctx.rotate(Math.PI * 0.25 + (i * Math.PI) / 2);
    ctx.beginPath();
    ctx.moveTo(dist + R * 0.14, 0);
    ctx.lineTo(dist - R * 0.06, 0);
    ctx.lineWidth = Math.max(1.4, R * 0.065);
    ctx.lineCap = 'round';
    ctx.strokeStyle = accent;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(dist - R * 0.14, 0);
    ctx.lineTo(dist - R * 0.02, -R * 0.08);
    ctx.lineTo(dist - R * 0.02, R * 0.08);
    ctx.closePath?.();
    ctx.fillStyle = accent;
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}


export const medallions={
 war_decl:drawWarDeclMarker,surrender:drawSurrenderMarker,peace:drawPeaceMarker,
 coup:drawCoupMarker,exile:drawExileMarker,mobilize:drawMobilizeMarker,twist:drawTwistMarker,
 attack:drawAttackMarker,encircle:drawEncircleMarker,defend:drawDefendMarker,siege:drawSiegeMarker,
 front:drawFrontMarker,
} satisfies Record<MedallionKind,typeof drawFrontMarker>;
