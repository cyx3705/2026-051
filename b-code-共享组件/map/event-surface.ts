import {drawEventSymbol} from './event-symbols.js';
import type {EventKind} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/event-kinds.js';
/* WebGL2 spherical & flat surface-baked styled event text-box renderer:
 * four selectable cartographic text-box styles with crisp serif typography, leader stems,
 * world-space locked sizing with adaptive supersampling & mipmaps, and solar-lit globe projection. */
import { nomosFont } from '../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';
import { EARTH_R, NomosGlobeGLSL, NomosGlobeUniforms, type GlobeFrame } from '../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';
import type { Camera } from '../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';

export type EventBoxStyle = 1 | 2 | 3 | 4;

export {drawCopperMedallionFace,easeEventFade} from './event-ink.js';
import {drawCopperMedallionFace} from './event-ink.js';

export function normalizeEventBoxStyle(raw: unknown): EventBoxStyle {
  const n = typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : typeof raw === 'number' ? raw : NaN;
  if (Number.isInteger(n) && n >= 1 && n <= 4) return n as EventBoxStyle;
  return 1;
}

export function resolveEventBoxStyle(
  state?: { situationStyle?: unknown; situationBoxStyle?: unknown } | null,
  explicitStyle?: unknown
): EventBoxStyle {
  const preferences = globalThis as typeof globalThis & { __nomosSituationStyle?: unknown };
  return normalizeEventBoxStyle(explicitStyle ?? state?.situationStyle ?? state?.situationBoxStyle ??
    preferences.__nomosSituationStyle ??
    (typeof location !== 'undefined' ? new URLSearchParams(location.search).get('situationStyle') : null));
}

export interface SurfaceEventSpec {
  kind?:EventKind;
  id: string;
  text: string;
  subtext?: string;
  wx: number;
  wy: number;
  alpha: number;
  curvature: number;
  sideSign: 1 | -1;
  fallbackSide: -1 | 0 | 1;
  worldMeterPerDesignPx: number;
  boxOffsetX?: number;
  boxOffsetY?: number;
  boxStyle?: EventBoxStyle;
  accent?: string;
  gapPx?: number;
  sizeScale?: number;
  rotRad?: number;
  anchorBias?: number;
}

type LabelRect = { x:number; y:number; w:number; h:number };
type LabelLayout = {
  cities: readonly LabelRect[];
  project: (x:number,y:number)=>[number,number]|null;
};

// Candidate offsets are in stamp coordinates. Score the projected corners
// in CSS pixels so that a pitched globe and a flat map use the same spacing.
export function placeEventLabel(boxW:number,boxH:number,width:number,height:number,
  project:LabelLayout['project'], occupied:LabelRect[]) {
  const pin=project(0,0);
  if(!pin||pin[0]<0||pin[0]>width||pin[1]<0||pin[1]>height)return;
  const dx=Math.round(boxW/2+30),dy=Math.round(Math.max(56,boxH+12));
  let best:{boxOffsetX:number;boxOffsetY:number}|undefined;
  let bounds:LabelRect|undefined,minScore=Infinity;
  for(const [x,y] of [[0,-dy],[0,dy],[dx,0],[-dx,0],[dx,-dy],[-dx,-dy],[dx,dy],[-dx,dy],
    [0,-2*dy],[0,2*dy],[dx,-2*dy],[-dx,-2*dy],[dx,2*dy],[-dx,2*dy],
    [2*dx,-dy],[-2*dx,-dy],[2*dx,dy],[-2*dx,dy],[0,-3*dy],[0,3*dy]]){
    const corners=[project(x-boxW/2,y-boxH/2),project(x+boxW/2,y-boxH/2),
      project(x-boxW/2,y+boxH/2),project(x+boxW/2,y+boxH/2)];
    if(corners.some(p=>!p))continue;
    const xs=corners.map(p=>p![0]),ys=corners.map(p=>p![1]);
    const l=Math.min(...xs)-4,r=Math.max(...xs)+4,t=Math.min(...ys)-4,b=Math.max(...ys)+4;
    const overlap=(other:LabelRect)=>Math.max(0,Math.min(r,other.x+other.w)-Math.max(l,other.x))*
      Math.max(0,Math.min(b,other.y+other.h)-Math.max(t,other.y));
    let score=2*((r-l)*(b-t)-overlap({x:0,y:0,w:width,h:height}));
    for(const other of occupied)score+=overlap(other);
    if(score>=minScore)continue;
    best={boxOffsetX:x,boxOffsetY:y};
    bounds={x:l,y:t,w:r-l,h:b-t};
    minScore=score;
    if(score===0)break;
  }
  if(bounds)occupied.push(bounds);
  return best;
}

export interface ProjectedEventBox {
  kind?:EventKind;
  id: string;
  text: string;
  subtext?: string;
  wx: number;
  wy: number;
  x: number;
  y: number;
  alpha: number;
  designScale: number;
  side?: -1 | 0 | 1;
  accent?: string;
  sizeScale?: number;
  offsetX?: number;
  offsetY?: number;
}

/** Draws a surface-anchored label using the same boxes as the frontline. */
export class MapEventBoxLayer {
  private surface?: EventSurface;
  private unavailable = false;

  draw(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, boxes: ProjectedEventBox[],
    camera: Camera, frame: GlobeFrame | null, width: number, height: number, style: EventBoxStyle) {
    if (!boxes.length) return;
    if (!this.surface && !this.unavailable) {
      try {
        this.surface = new EventSurface();
      } catch {
        this.unavailable = true;
      }
    }
    if (this.surface) {
      const scale = frame?.scale ?? camera.scale;
      this.surface.render(boxes.map(box => ({
        id: box.id, kind:box.kind, text: box.text, ...(box.subtext ? { subtext: box.subtext } : {}), wx: box.wx, wy: box.wy, alpha: box.alpha,
        curvature: 0, sideSign: 1, fallbackSide: box.side ?? 0,
        worldMeterPerDesignPx: scale * box.designScale, boxOffsetX: box.offsetX, boxOffsetY: box.offsetY,
        sizeScale: box.sizeScale, boxStyle: style, accent: box.accent,
      })), camera, frame, width, height, Math.max(1, ctx.canvas.width / width));
      ctx.drawImage(this.surface.canvas, 0, 0, width, height);
      return;
    }
    for (const box of boxes) {
      const metrics = measureEventBoxSpan(box.text, box.sizeScale, box.offsetX, box.offsetY, style, box.subtext);
      ctx.save();
      ctx.globalAlpha *= box.alpha;
      ctx.translate(box.x, box.y);
      drawStyledEventBoxCanvas(ctx, metrics, box.side ?? 0, box.designScale, box.accent);
      if(box.kind)drawEventSymbol(ctx,box.kind,{radius:12*metrics.sizeScale*box.designScale,accent:box.accent});
      ctx.restore();
    }
  }

  dispose() {
    this.surface?.dispose();
    this.surface = undefined;
    this.unavailable = false;
  }
}

export interface CollisionDisc {
  x: number;
  y: number;
  r: number;
}

export interface GlyphPlacement {
  ch: string;
  x: number;
  y: number;
  rot: number;
}

export interface CurvedPhraseMetrics {
  curvature: number;
  sideSign: 1 | -1;
  signedK: number;
  fontSize: number;
  sizeScale: number;
  decorScale: number;
  anchorBias: number;
  sAnchor: number;
  totalLen: number;
  gap: number;
  dotR: number;
  textRelCx: number;
  baseRelY: number;
  cssW: number;
  cssH: number;
  pinX: number;
  pinY: number;
  textBox: { x0: number; y0: number; x1: number; y1: number };
  placements: GlyphPlacement[];
  localDiscs: CollisionDisc[];
}

export interface EventBoxMetrics {
  style: EventBoxStyle;
  lines: string[];
  subLines: string[];
  fontSize: number;
  lineHeight: number;
  subFontSize: number;
  subLineHeight: number;
  subGap: number;
  sizeScale: number;
  padLeft: number;
  padRight: number;
  padTop: number;
  padBottom: number;
  boxW: number;
  boxH: number;
  boxOffsetX: number;
  boxOffsetY: number;
  anchorX: number;
  anchorY: number;
  cssW: number;
  cssH: number;
  pinX: number;
  pinY: number;
}

interface BakedEventStamp {
  key: string;
  cssW: number;
  cssH: number;
  pinX: number;
  pinY: number;
  texture: WebGLTexture;
}

export const EVENT_FONT_SIZE_PX = 34;
export const EVENT_FONT_WEIGHT = 700;
export const EVENT_BASE_DOT_R_PX = 3.2;
export const EVENT_BOX_FONT_SIZE_PX = 21;
const MAX_EVENT_BOX_SCALE = 2;
export const EVENT_BOX_FONT_WEIGHT = 700;
const BAKE_TIERS = [1, 2, 3, 4, 6] as const;
const MAX_STAMP_DIM = 2048;
const MAX_STAMPS = 128;
const GRID_X = 24;
const GRID_Y = 12;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const smoothstep = (e0: number, e1: number, x: number) => {
  const t = clamp((x - e0) / Math.max(1e-6, e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

export function trackingForCount(count: number, sizeScale = 1): number {
  const base = count <= 7 ? 7.6 : Math.max(4.0, 7.6 - (count - 7) * 0.82);
  return base * Math.pow(clamp(sizeScale, 0.7, 1.5), 0.85);
}

/** Converts user/solver curvature in [-1.5, 1.5] (0 = straight, >0 = upward arch ∩, <0 = downward arch ∪) to signed 1/px. */
export function signedCurvatureFor(curvature: number, totalLen: number, fontSize: number): number {
  const c = clamp(Number.isFinite(curvature) ? curvature : 0, -1.5, 1.5);
  if (Math.abs(c) < 1e-4 || totalLen <= 1) return 0;
  const rawSweep = c * 0.68;
  const minRadius = Math.max(fontSize * 3.8, totalLen / 1.15);
  const maxSweep = Math.min(1.15, totalLen / minRadius);
  const sweep = clamp(rawSweep, -maxSweep, maxSweep);
  return sweep / totalLen;
}

/** Singularity-free circular/straight baseline parameterization in Y-down local design space. */
export function curvePoint(cx: number, baseY: number, k: number, s: number): { x: number; y: number; rot: number } {
  if (Math.abs(k) < 1e-6) {
    return { x: cx + s, y: baseY, rot: 0 };
  }
  const theta = s * k;
  return {
    x: cx + Math.sin(theta) / k,
    y: baseY + (1 - Math.cos(theta)) / k,
    rot: theta,
  };
}

const PATCH_VS = `#version 300 es
precision highp float;
precision highp int;
layout(location=0) in vec2 aGrid;
uniform vec2 uPinRel;
uniform vec2 uPinOffsetM;
uniform vec2 uStampSizeM;
uniform vec2 uRotCS;
uniform vec2 uResolution;
uniform float uPixel;
${NomosGlobeGLSL}
out vec2 vUv;
out float vFacing;
void main() {
  vUv = aGrid;
  vec2 local = vec2(aGrid.x * uStampSizeM.x - uPinOffsetM.x, uPinOffsetM.y - aGrid.y * uStampSizeM.y);
  vec2 offset = vec2(local.x * uRotCS.x - local.y * uRotCS.y, local.x * uRotCS.y + local.y * uRotCS.x);
  vec2 rel = uPinRel + offset;
  if (uGlobeMode == 0) {
    vFacing = 1.0;
    gl_Position = vec4(rel / (uResolution * 0.5 * uPixel), 0.0, 1.0);
    return;
  }
  float dlon = rel.x / GLOBE_R;
  float c0 = uGlobeOrigin.z, s0 = uGlobeOrigin.w;
  float t = tanh(rel.y / GLOBE_R);
  float s = (s0 + t) / (1.0 + s0 * t);
  float c = c0 / (cosh(rel.y / GLOBE_R) * (1.0 + s0 * t));
  float dc = -2.0 * sin(dlon * 0.5) * sin(dlon * 0.5);
  float ds = t * c0 * c0 / (1.0 + s0 * t);
  float dcLat = -ds * (s + s0) / max(1e-6, c + c0);
  vec3 pos = vec3(c * sin(dlon), ds * c0 - (dcLat + c * dc) * s0, dcLat * c0 + ds * s0 + c * c0 * dc);
  vec3 ray = pos - uGlobeCamPos;
  vFacing = dot(-ray, vec3(pos.xy, 1.0 + pos.z)) / max(length(ray), 1e-9);
  float z = dot(ray, uGlobeFwd);
  gl_Position = vec4((dot(ray, uGlobeRight) - z * uGlobeShiftX) / uGlobeFov.x, dot(ray, uGlobeUp) / uGlobeFov.y, 0.0, z);
}`;

const PATCH_FS = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uStampTex;
uniform vec2 uResolution;
uniform float uAlpha;
${NomosGlobeGLSL}
in vec2 vUv;
in float vFacing;
out vec4 fragColor;
void main() {
  if (vFacing <= 0.0) discard;
  vec4 tex = texture(uStampTex, vUv);
  if (tex.a < 0.003) discard;
  float lit = 1.0;
  if (uGlobeMode == 1) {
    GlobeHit g = globeIntersect(gl_FragCoord.xy, uResolution);
    if (!g.hit) discard;
    if (uGlobeSolar == 1) {
      lit = mix(0.64, 1.0, globeSolarDayMask(g)) * clamp(mix(1.0, uGlobeExposure, 0.42), 0.78, 1.24) * uGlobeIrisGain;
    }
  }
  float a = uAlpha * smoothstep(0.0, 0.16, vFacing);
  if (a < 0.003) discard;
  fragColor = vec4(tex.rgb * lit, tex.a) * a;
}`;

let measureCtx: { font: string; measureText(s: string): { width: number } } | null = null;
function getMeasureCtx() {
  if (!measureCtx) {
    if (typeof OffscreenCanvas !== 'undefined') {
      measureCtx = new OffscreenCanvas(16, 16).getContext('2d')!;
    } else {
      measureCtx = {
        font: '',
        measureText(s: string) {
          const m = /(\d+(?:\.\d+)?)px/.exec(this.font);
          const fs = m ? Number(m[1]) : EVENT_FONT_SIZE_PX;
          let units = 0;
          for (const ch of s) units += ch.charCodeAt(0) <= 0x7f ? 0.58 : 1.0;
          return { width: units * fs };
        },
      };
    }
  }
  return measureCtx;
}

const phraseMetrics = new Map<string, CurvedPhraseMetrics>();
const boxSizeMetrics = new Map<string, Omit<EventBoxMetrics, 'boxOffsetX' | 'boxOffsetY' | 'anchorX' | 'anchorY' | 'cssW' | 'cssH' | 'pinX' | 'pinY'>>();
if (typeof document !== 'undefined') {
  document.fonts?.addEventListener('loadingdone', () => {
    phraseMetrics.clear();
    boxSizeMetrics.clear();
  });
}

export function eventTextUnits(text: Iterable<string>): number {
  let units = 0;
  for (const char of text) units += char.charCodeAt(0) <= 0x7f ? 0.55 : 1;
  return units;
}

function eventLineBreak(chars: string[], widths: number[], fontSize: number, maxSingleUnits = 14): number {
  if (eventTextUnits(chars) <= maxSingleUnits) return chars.length;
  const half = widths.reduce((sum, width) => sum + width, 0) / 2;
  let advance = 0, cost = Infinity, best = 1;
  for (let i = 1; i < chars.length; i++) {
    const before = chars[i - 1], after = chars[i];
    advance += widths[i - 1];
    const splitsWord = /[A-Za-z0-9]/.test(before) && /[A-Za-z0-9]/.test(after);
    const natural = /[\s，。；、！？,.!?;：:]/u.test(before);
    const nextCost = Math.abs(advance - half) + (splitsWord ? 3 : natural ? -0.65 : 0) * fontSize;
    if (nextCost < cost) { cost = nextCost; best = i; }
  }
  return best;
}

function wrapBoxLines(
  text: string,
  fontSize: number,
  ctx: { font: string; measureText(s: string): { width: number } },
  singleLineUnits = 13.5
): string[] {
  const clean = text.trim().replace(/\s+/g, ' ');
  if (!clean) return [''];
  const chars = Array.from(clean);
  const totalUnits = eventTextUnits(chars);
  if (totalUnits <= singleLineUnits) return [clean];
  const widths = chars.map(ch => ctx.measureText(ch).width);
  if (totalUnits <= singleLineUnits * 2 + 0.5) {
    const split = eventLineBreak(chars, widths, fontSize, singleLineUnits);
    if (split > 0 && split < chars.length) {
      return [chars.slice(0, split).join('').trim(), chars.slice(split).join('').trim()].filter(Boolean);
    }
    return [clean];
  }
  // 3 balanced lines for very long dispatches
  const totalW = widths.reduce((s, w) => s + w, 0);
  const splitAt = (start: number, end: number, targetW: number): number => {
    let adv = 0, best = start + 1, bestCost = Infinity;
    for (let i = start + 1; i < end; i++) {
      adv += widths[i - 1];
      const before = chars[i - 1], after = chars[i];
      const splitsWord = /[A-Za-z0-9]/.test(before) && /[A-Za-z0-9]/.test(after);
      const natural = /[\s，。；、！？,.!?;：:]/u.test(before);
      const cost = Math.abs(adv - targetW) + (splitsWord ? 3 : natural ? -0.65 : 0) * fontSize;
      if (cost < bestCost) { bestCost = cost; best = i; }
    }
    return best;
  };
  const s1 = splitAt(0, chars.length - 1, totalW / 3);
  const s2 = splitAt(s1, chars.length, (totalW - widths.slice(0, s1).reduce((a, b) => a + b, 0)) / 2);
  return [
    chars.slice(0, s1).join('').trim(),
    chars.slice(s1, s2).join('').trim(),
    chars.slice(s2).join('').trim(),
  ].filter(Boolean);
}

/** Measures compact horizontal styled text-box dimensions (title + optional smaller subtext) relative to epicenter (0, 0). */
export function measureEventBoxSpan(
  text: string,
  sizeScale = 1,
  boxOffsetX = 0,
  boxOffsetY = -56,
  style: EventBoxStyle = 2,
  subtext?: string
): EventBoxMetrics {
  const sStyle = normalizeEventBoxStyle(style);
  const sScale = clamp(Number.isFinite(sizeScale) ? sizeScale : 1, 0.78, MAX_EVENT_BOX_SCALE);
  const cleanTitle = text.trim().replace(/\s+/g, ' ');
  const rawSub = typeof subtext === 'string' ? subtext.trim().replace(/\s+/g, ' ') : '';
  const cleanSub = rawSub && rawSub !== cleanTitle ? rawSub : '';
  const baseKey = `${sStyle}|${sScale.toFixed(3)}|${cleanTitle}|${cleanSub}`;
  let base = boxSizeMetrics.get(baseKey);
  if (!base) {
    const fontSize = Math.max(14, Math.round((sStyle === 1 ? 18 : EVENT_BOX_FONT_SIZE_PX) * sScale));
    const lineHeight = Math.round(fontSize * (sStyle === 1 ? 1.38 : 1.34));
    const subFontSize = Math.max(11, Math.round(fontSize * 0.72));
    const subLineHeight = Math.round(subFontSize * 1.32);
    const subGap = cleanSub ? Math.round(5 * sScale) : 0;
    const ctx = getMeasureCtx();
    ctx.font = nomosFont(fontSize, EVENT_BOX_FONT_WEIGHT);
    const lines = wrapBoxLines(cleanTitle, fontSize, ctx, 13.5);
    let maxLineW = 0;
    for (const line of lines) {
      maxLineW = Math.max(maxLineW, ctx.measureText(line).width);
    }
    let subLines: string[] = [];
    if (cleanSub) {
      ctx.font = nomosFont(subFontSize, 500);
      subLines = wrapBoxLines(cleanSub, subFontSize, ctx, 18.5);
      for (const sline of subLines) {
        maxLineW = Math.max(maxLineW, ctx.measureText(sline).width);
      }
    }
    const padLeft = sStyle === 1 ? Math.round(16.5 * sScale)
      : sStyle === 2 ? Math.round(15 * sScale)
      : sStyle === 3 ? Math.round(21 * sScale)
      : Math.round(18 * sScale);
    const padRight = Math.round((sStyle === 1 ? 12 : sStyle === 3 ? 16 : 14) * sScale);
    const padTop = Math.round((sStyle === 1 ? 6.5 : sStyle === 2 ? 12 : 9.5) * sScale);
    const padBottom = Math.round((sStyle === 1 ? 6.5 : 9.5) * sScale);
    const boxW = Math.max(Math.round((sStyle === 1 ? 72 : 96) * sScale), Math.ceil(maxLineW + padLeft + padRight));
    const subBlockH = subLines.length ? subGap + subLines.length * subLineHeight : 0;
    const boxH = Math.max(Math.round((sStyle === 1 ? 30 : 36) * sScale), Math.ceil(lines.length * lineHeight + subBlockH + padTop + padBottom));
    base = { style: sStyle, lines, subLines, fontSize, lineHeight, subFontSize, subLineHeight, subGap, sizeScale: sScale, padLeft, padRight, padTop, padBottom, boxW, boxH };
    if (boxSizeMetrics.size >= 512) boxSizeMetrics.delete(boxSizeMetrics.keys().next().value!);
    boxSizeMetrics.set(baseKey, base);
  }

  const hw = base.boxW * 0.5;
  const hh = base.boxH * 0.5;
  const ax = Math.abs(boxOffsetX);
  const ay = Math.abs(boxOffsetY);
  const tBorder = Math.min(hw / Math.max(1e-4, ax), hh / Math.max(1e-4, ay));
  const nearCenter = ax < 1e-4 && ay < 1e-4;
  const anchorX = nearCenter ? 0 : boxOffsetX * Math.max(0, 1 - tBorder);
  const anchorY = nearCenter ? 0 : boxOffsetY * Math.max(0, 1 - tBorder);

  const shadowPad = Math.ceil(13 * base.sizeScale);
  const pinPad = Math.ceil(15 * base.sizeScale);
  const x0 = Math.min(-pinPad, boxOffsetX - hw - shadowPad);
  const x1 = Math.max(pinPad, boxOffsetX + hw + shadowPad);
  const y0 = Math.min(-pinPad, boxOffsetY - hh - shadowPad);
  const y1 = Math.max(pinPad, boxOffsetY + hh + shadowPad);

  return {
    ...base,
    boxOffsetX,
    boxOffsetY,
    anchorX,
    anchorY,
    cssW: Math.ceil(x1 - x0),
    cssH: Math.ceil(y1 - y0),
    pinX: -x0,
    pinY: -y0,
  };
}

/** Legacy curved-phrase metric helper retained for compatibility with geometry unit tests. */
export function measureEventPhraseSpan(
  text: string,
  curvature = 0,
  sideSign: 1 | -1 = 1,
  gapPx = 0,
  sizeScale = 1,
  anchorBias = 0,
  textAtAnchor = false
): CurvedPhraseMetrics {
  const curv = clamp(Number.isFinite(curvature) ? curvature : 0, -1.5, 1.5);
  const sSign: 1 | -1 = sideSign >= 0 ? 1 : -1;
  const sScale = clamp(Number.isFinite(sizeScale) ? sizeScale : 1, 0.7, 1.5);
  const bias = textAtAnchor ? 0 : clamp(Number.isFinite(anchorBias) ? anchorBias : 0, -0.55, 0.55);
  const extraGap = textAtAnchor ? 0 : Math.max(0, gapPx);
  const key = [curv, sSign, extraGap, sScale, bias, textAtAnchor, text].join('|');
  const cached = phraseMetrics.get(key);
  if (cached) {
    phraseMetrics.delete(key);
    phraseMetrics.set(key, cached);
    return cached;
  }
  const fontSize = Math.max(22, Math.round(EVENT_FONT_SIZE_PX * sScale));
  const decorScale = Math.pow(sScale, 0.65);
  const dotR = textAtAnchor ? 0 : EVENT_BASE_DOT_R_PX * decorScale;

  const ctx = getMeasureCtx();
  ctx.font = nomosFont(fontSize, EVENT_FONT_WEIGHT);
  const chars = Array.from(text);
  const widths = chars.map(ch => ctx.measureText(ch).width);
  const split = eventLineBreak(chars, widths, fontSize);
  const twoLines = split < chars.length;
  const rowStep = fontSize * 1.38;
  const rows = (twoLines ? [[0, split], [split, chars.length]] : [[0, chars.length]]).map(([from, to], index) => {
    const tracking = trackingForCount(to - from, sScale);
    const length = widths.slice(from, to).reduce((sum, width) => sum + width, 0) + tracking * Math.max(0, to - from - 1);
    return { from, to, tracking, length, shift: twoLines ? (index - 0.5) * rowStep : 0 };
  });
  const totalLen = Math.max(...rows.map(row => row.length));

  const k = signedCurvatureFor(curv, totalLen, fontSize);
  const gap = textAtAnchor ? 0 : fontSize * 0.58 + dotR + 8 * decorScale + extraGap;

  const sAnchor = bias * (totalLen * 0.5);
  const pAnchor = curvePoint(0, 0, k, sAnchor);
  const textRelCx = textAtAnchor ? 0 : -pAnchor.x;
  let baseRelY = textAtAnchor ? 0 : -sSign * (gap + (twoLines ? rowStep / 2 : 0)) - pAnchor.y;

  if (!textAtAnchor) {
    const minDotClear = fontSize * 0.55 + dotR + 6 * decorScale;
    let reqShift = 0;
    for (const row of rows) {
      for (let i = 0; i <= 12; i++) {
        const s = row.length * (i / 12 - 0.5);
        const pt = curvePoint(textRelCx, baseRelY + row.shift, k, s);
        if (Math.abs(pt.x) < minDotClear) {
          const reqOffset = Math.sqrt(Math.max(0, minDotClear * minDotClear - pt.x * pt.x));
          reqShift = Math.max(reqShift, reqOffset + sSign * pt.y);
        }
      }
    }
    baseRelY -= sSign * reqShift;
  }

  const placements: GlyphPlacement[] = [];
  for (const row of rows) {
    let cursor = -row.length * 0.5;
    for (let i = row.from; i < row.to; i++) {
      const w = widths[i];
      const pt = curvePoint(textRelCx, baseRelY + row.shift, k, cursor + w * 0.5);
      placements.push({ ch: chars[i], x: pt.x, y: pt.y, rot: pt.rot });
      cursor += w + row.tracking;
    }
  }

  const glyphMargin = fontSize * 0.78 + 12;
  const dotPad = textAtAnchor ? 0 : Math.ceil(dotR + 6 * decorScale);
  let x0 = -dotPad, y0 = -dotPad, x1 = dotPad, y1 = dotPad;
  for (let i = 0; i < placements.length; i++) {
    const p = placements[i];
    const rPad = Math.max(glyphMargin, widths[i] * 0.65 + 12);
    if (p.x - rPad < x0) x0 = p.x - rPad;
    if (p.x + rPad > x1) x1 = p.x + rPad;
    if (p.y - glyphMargin < y0) y0 = p.y - glyphMargin;
    if (p.y + glyphMargin > y1) y1 = p.y + glyphMargin;
  }

  const cssW = Math.ceil(x1 - x0);
  const cssH = Math.ceil(y1 - y0);
  const pinX = -x0;
  const pinY = -y0;

  let tx0 = Infinity, ty0 = Infinity, tx1 = -Infinity, ty1 = -Infinity;
  for (let i = 0; i < placements.length; i++) {
    const p = placements[i];
    const hw = Math.max(fontSize * 0.56, widths[i] * 0.56);
    const hh = fontSize * 0.58;
    if (p.x - hw < tx0) tx0 = p.x - hw;
    if (p.x + hw > tx1) tx1 = p.x + hw;
    if (p.y - hh < ty0) ty0 = p.y - hh;
    if (p.y + hh > ty1) ty1 = p.y + hh;
  }
  const textBox = Number.isFinite(tx0)
    ? { x0: tx0, y0: ty0, x1: tx1, y1: ty1 }
    : { x0: -40, y0: -gap, x1: 40, y1: -gap + 32 };

  const localDiscs: CollisionDisc[] = [];
  const textR = fontSize * 0.54;
  for (const row of rows) {
    const length = Math.max(textR, row.length);
    const count = Math.max(7, Math.ceil(length / (textR * 0.85)) + 1);
    for (let i = 0; i < count; i++) {
      const s = length * (i / (count - 1) - 0.5);
      const pt = curvePoint(textRelCx, baseRelY + row.shift, k, s);
      localDiscs.push({ x: pt.x, y: pt.y, r: textR });
    }
  }

  const metrics = {
    curvature: curv,
    sideSign: sSign,
    signedK: k,
    fontSize,
    sizeScale: sScale,
    decorScale,
    anchorBias: bias,
    sAnchor,
    totalLen,
    gap,
    dotR,
    textRelCx,
    baseRelY,
    cssW,
    cssH,
    pinX,
    pinY,
    textBox,
    placements,
    localDiscs,
  };
  if (phraseMetrics.size >= 256) phraseMetrics.delete(phraseMetrics.keys().next().value!);
  phraseMetrics.set(key, metrics);
  return metrics;
}

export const measureCurvedPhraseSpan = measureEventPhraseSpan;

function roundRectPath(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  if (typeof ctx.moveTo !== 'function' || typeof ctx.arcTo !== 'function') {
    ctx.arc(x + w * 0.5, y + h * 0.5, Math.min(w, h) * 0.5, 0, Math.PI * 2);
    return;
  }
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function chamferRectPath(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  c: number
) {
  const ch = Math.min(c, w * 0.25, h * 0.4);
  ctx.beginPath();
  if (typeof ctx.moveTo !== 'function' || typeof ctx.lineTo !== 'function') {
    ctx.arc(x + w * 0.5, y + h * 0.5, Math.min(w, h) * 0.5, 0, Math.PI * 2);
    return;
  }
  ctx.moveTo(x + ch, y);
  ctx.lineTo(x + w - ch, y);
  ctx.lineTo(x + w, y + ch);
  ctx.lineTo(x + w, y + h - ch);
  ctx.lineTo(x + w - ch, y + h);
  ctx.lineTo(x + ch, y + h);
  ctx.lineTo(x, y + h - ch);
  ctx.lineTo(x, y + ch);
  ctx.closePath();
}

function makeVerticalGrad(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  y0: number,
  y1: number,
  top: string,
  bottom: string
): string | CanvasGradient {
  if (typeof ctx.createLinearGradient !== 'function') return top;
  const grad = ctx.createLinearGradient(0, y0, 0, y1);
  grad.addColorStop(0, top);
  grad.addColorStop(1, bottom);
  return grad;
}

/** Draws one styled event text box + leader stem + epicenter pin in local design space where (0, 0) is the pin. */
export function drawStyledEventBoxCanvas(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  metrics: EventBoxMetrics,
  side: -1 | 0 | 1,
  ds = 1,
  accent?: string,
  showPin = true,
) {
  const { style, lines, subLines, fontSize, lineHeight, subFontSize, subLineHeight, subGap, sizeScale, padLeft, padRight, padTop, padBottom, boxW, boxH, boxOffsetX, boxOffsetY, anchorX, anchorY } = metrics;
  const sc = ds * sizeScale;
  const bx = (boxOffsetX - boxW * 0.5) * ds;
  const by = (boxOffsetY - boxH * 0.5) * ds;
  const bw = boxW * ds;
  const bh = boxH * ds;
  const ax = anchorX * ds;
  const ay = anchorY * ds;

  const isRed = side < 0;
  const isBlue = side > 0;
  const factionHex = accent ?? (isRed ? '#a3242b' : isBlue ? '#1c4c8f' : '#8c6b32');
  const factionBright = isRed ? '#e05246' : isBlue ? '#4b92ea' : '#cfa858';

  const drawLeader = (haloColor: string, haloW: number, lineColor: string, lineW: number) => {
    if (Math.hypot(ax, ay) <= 2 * sc || typeof ctx.moveTo !== 'function' || typeof ctx.lineTo !== 'function') return;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(ax, ay);
    ctx.strokeStyle = haloColor;
    ctx.lineWidth = haloW;
    ctx.stroke?.();
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(ax, ay);
    ctx.strokeStyle = lineColor;
    ctx.lineWidth = lineW;
    ctx.stroke?.();
    ctx.restore();
  };

  const drawLines = (fillColor: string, shadowColor?: string, subColor = 'rgba(232, 224, 206, 0.88)', ruleColor = 'rgba(218, 186, 118, 0.34)') => {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const contentLeft = bx + padLeft * ds;
    const contentW = bw - (padLeft + padRight) * ds;
    const textCx = contentLeft + contentW * 0.5;
    const titleH = lines.length * lineHeight * ds;
    const subH = subLines.length ? subGap * ds + subLines.length * subLineHeight * ds : 0;
    const totalTextH = titleH + subH;
    const blockTop = by + padTop * ds + (bh - (padTop + padBottom) * ds - totalTextH) * 0.5;
    const startY = blockTop + lineHeight * ds * 0.5;
    if (shadowColor) {
      ctx.shadowColor = shadowColor;
      ctx.shadowBlur = 2.5 * sc;
      ctx.shadowOffsetY = 0.8 * sc;
    }
    ctx.font = nomosFont(fontSize * ds, EVENT_BOX_FONT_WEIGHT);
    ctx.fillStyle = fillColor;
    for (let i = 0; i < lines.length; i++) {
      ctx.fillText(lines[i], textCx, startY + i * lineHeight * ds);
    }
    if (subLines.length) {
      if (typeof ctx.moveTo === 'function' && typeof ctx.lineTo === 'function') {
        const ruleY = blockTop + titleH + subGap * ds * 0.45;
        const ruleHalf = Math.min(contentW * 0.44, Math.max(22 * sc, contentW * 0.34));
        ctx.save();
        ctx.shadowColor = 'transparent';
        ctx.beginPath();
        ctx.moveTo(textCx - ruleHalf, ruleY);
        ctx.lineTo(textCx + ruleHalf, ruleY);
        ctx.lineWidth = Math.max(0.65, 0.8 * sc);
        ctx.strokeStyle = ruleColor;
        ctx.stroke?.();
        ctx.restore();
      }
      ctx.font = nomosFont(subFontSize * ds, 500);
      ctx.fillStyle = subColor;
      const subStartY = blockTop + titleH + subGap * ds + subLineHeight * ds * 0.5;
      for (let i = 0; i < subLines.length; i++) {
        ctx.fillText(subLines[i], textCx, subStartY + i * subLineHeight * ds);
      }
    }
    ctx.restore();
  };

  if (style === 1) {
    // 1. 铜版羊皮札记 (Copperplate Parchment Cartouche)
    drawLeader('rgba(8, 10, 14, 0.72)', 3.2 * sc, 'rgba(218, 186, 118, 0.92)', 1.35 * sc);

    ctx.save();
    ctx.shadowColor = 'rgba(4, 6, 10, 0.42)';
    ctx.shadowBlur = 7 * sc;
    ctx.shadowOffsetY = 2.2 * sc;
    roundRectPath(ctx, bx, by, bw, bh, 3 * sc);
    ctx.fillStyle = 'rgba(10, 12, 16, 0.44)';
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.lineWidth = 1.65 * sc;
    ctx.strokeStyle = 'rgba(210, 178, 112, 0.86)';
    ctx.stroke?.();

    const barW = 4.2 * sc;
    roundRectPath(ctx, bx + 1.2 * sc, by + 1.2 * sc, barW, bh - 2.4 * sc, sc);
    ctx.fillStyle = factionBright;
    ctx.fill();

    const inset = 3.5 * sc;
    roundRectPath(ctx, bx + inset + 1.5 * sc, by + inset, bw - inset * 2 - 1.5 * sc, bh - inset * 2, 1.5 * sc);
    ctx.lineWidth = 0.9 * sc;
    ctx.strokeStyle = 'rgba(210, 178, 112, 0.36)';
    ctx.stroke?.();
    ctx.restore();

    drawLines('#ffffff', 'rgba(0, 0, 0, 0.92)');
    if (!showPin) return;

    ctx.save();
    drawCopperMedallionFace(ctx, 6 * sc, factionHex);
    ctx.fillStyle = factionHex;
    ctx.beginPath();
    ctx.arc(0, 0, 2.0 * sc, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  if (style === 2) {
    // 2. 玄墨烫金战报 (Translucent Obsidian & Burnished Gold Dispatch)
    drawLeader('rgba(10, 14, 13, 0.54)', 3.4 * sc, 'rgba(218, 182, 108, 0.94)', 1.4 * sc);

    ctx.save();
    ctx.shadowColor = 'rgba(4, 7, 6, 0.38)';
    ctx.shadowBlur = 8.5 * sc;
    ctx.shadowOffsetY = 2.6 * sc;
    roundRectPath(ctx, bx, by, bw, bh, 2.0 * sc);
    ctx.fillStyle = makeVerticalGrad(ctx, by, by + bh, 'rgba(10, 12, 16, 0.42)', 'rgba(6, 8, 12, 0.48)');
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.lineWidth = 1.25 * sc;
    ctx.strokeStyle = 'rgba(210, 174, 98, 0.90)';
    ctx.stroke?.();

    // Top faction bar
    if (typeof ctx.fillRect === 'function') {
      ctx.fillStyle = factionBright;
      ctx.fillRect(bx + 1.2 * sc, by + 1.2 * sc, bw - 2.4 * sc, 3.0 * sc);
    }

    // Gold corner L-brackets
    if (typeof ctx.moveTo === 'function' && typeof ctx.lineTo === 'function') {
      const leg = Math.min(7.5 * sc, bw * 0.12, bh * 0.28);
      const pad = 2.6 * sc;
      ctx.strokeStyle = 'rgba(236, 204, 130, 0.96)';
      ctx.lineWidth = 1.45 * sc;
      const corners: Array<[number, number, number, number]> = [
        [bx + pad, by + pad + 3.0 * sc, 1, 1],
        [bx + bw - pad, by + pad + 3.0 * sc, -1, 1],
        [bx + pad, by + bh - pad, 1, -1],
        [bx + bw - pad, by + bh - pad, -1, -1],
      ];
      ctx.beginPath();
      for (const [cx, cy, sx, sy] of corners) {
        ctx.moveTo(cx + sx * leg, cy);
        ctx.lineTo(cx, cy);
        ctx.lineTo(cx, cy + sy * leg);
      }
      ctx.stroke?.();
    }
    ctx.restore();

    drawLines('#ffffff', 'rgba(0, 0, 0, 0.92)');
    if (!showPin) return;

    ctx.save();
    const dr = 4.6 * sc;
    if (typeof ctx.moveTo === 'function' && typeof ctx.lineTo === 'function') {
      ctx.beginPath();
      ctx.moveTo(0, -dr);
      ctx.lineTo(dr, 0);
      ctx.lineTo(0, dr);
      ctx.lineTo(-dr, 0);
      ctx.closePath();
      ctx.fillStyle = 'rgba(20, 25, 24, 0.88)';
      ctx.fill();
      ctx.lineWidth = 1.4 * sc;
      ctx.strokeStyle = '#dcba70';
      ctx.stroke?.();
    }
    ctx.fillStyle = factionBright;
    ctx.beginPath();
    ctx.arc(0, 0, 2.1 * sc, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  if (style === 3) {
    // 3. 折角军邮铭牌 (Beveled Military Cartouche)
    drawLeader('rgba(246, 240, 226, 0.85)', 3.2 * sc, factionHex, 1.55 * sc);

    const cut = 6.5 * sc;
    const bgTop = 'rgba(12, 15, 20, 0.44)';
    const bgBot = 'rgba(8, 10, 14, 0.48)';

    ctx.save();
    ctx.shadowColor = 'rgba(4, 6, 10, 0.42)';
    ctx.shadowBlur = 7.0 * sc;
    ctx.shadowOffsetY = 2.0 * sc;
    chamferRectPath(ctx, bx, by, bw, bh, cut);
    ctx.fillStyle = makeVerticalGrad(ctx, by, by + bh, bgTop, bgBot);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.lineWidth = 1.55 * sc;
    ctx.strokeStyle = isRed ? 'rgba(224, 82, 70, 0.88)' : isBlue ? 'rgba(75, 146, 234, 0.88)' : 'rgba(207, 168, 88, 0.88)';
    ctx.stroke?.();

    const inset = 3.2 * sc;
    chamferRectPath(ctx, bx + inset, by + inset, bw - inset * 2, bh - inset * 2, Math.max(2, cut - inset * 0.7));
    ctx.lineWidth = 0.9 * sc;
    ctx.strokeStyle = isRed ? 'rgba(224, 82, 70, 0.40)' : isBlue ? 'rgba(75, 146, 234, 0.40)' : 'rgba(207, 168, 88, 0.42)';
    ctx.stroke?.();

    // Left faction diamond emblem inside plaque
    const dcx = bx + 11.5 * ds;
    const dcy = by + bh * 0.5;
    const ed = 3.4 * sc;
    if (typeof ctx.moveTo === 'function' && typeof ctx.lineTo === 'function') {
      ctx.beginPath();
      ctx.moveTo(dcx, dcy - ed);
      ctx.lineTo(dcx + ed, dcy);
      ctx.lineTo(dcx, dcy + ed);
      ctx.lineTo(dcx - ed, dcy);
      ctx.closePath();
      ctx.fillStyle = factionBright;
      ctx.fill();
    }
    ctx.restore();

    drawLines('#ffffff', 'rgba(0, 0, 0, 0.92)');
    if (!showPin) return;

    ctx.save();
    ctx.fillStyle = factionHex;
    ctx.strokeStyle = '#f6f0e2';
    ctx.lineWidth = 1.4 * sc;
    ctx.beginPath();
    ctx.arc(0, 0, 3.6 * sc, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke?.();
    ctx.restore();
    return;
  }

  // 4. 磨砂战术微标 (Translucent Tactical Glass)
  drawLeader('rgba(8, 12, 16, 0.64)', 2.9 * sc, factionBright, 1.35 * sc);

  ctx.save();
  ctx.shadowColor = 'rgba(6, 10, 14, 0.42)';
  ctx.shadowBlur = 9.0 * sc;
  ctx.shadowOffsetY = 2.4 * sc;
  roundRectPath(ctx, bx, by, bw, bh, 5.2 * sc);
  ctx.fillStyle = makeVerticalGrad(ctx, by, by + bh, 'rgba(10, 13, 18, 0.42)', 'rgba(6, 9, 14, 0.48)');
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.lineWidth = 1.25 * sc;
  ctx.strokeStyle = isRed ? 'rgba(232, 92, 82, 0.88)' : isBlue ? 'rgba(82, 160, 245, 0.88)' : 'rgba(216, 180, 98, 0.88)';
  ctx.stroke?.();

  // Top inner specular highlight
  if (typeof ctx.moveTo === 'function' && typeof ctx.lineTo === 'function') {
    ctx.beginPath();
    ctx.moveTo(bx + 6 * sc, by + 1.5 * sc);
    ctx.lineTo(bx + bw - 6 * sc, by + 1.5 * sc);
    ctx.lineWidth = 0.9 * sc;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.stroke?.();
  }

  // Left vertical glowing pill inside card
  const pillH = bh * 0.56;
  roundRectPath(ctx, bx + 7.5 * ds, by + (bh - pillH) * 0.5, 3.2 * ds, pillH, 1.6 * ds);
  ctx.fillStyle = factionBright;
  ctx.fill();
  ctx.restore();

  drawLines('#f4f7fb', 'rgba(0, 0, 0, 0.55)', 'rgba(214, 226, 240, 0.88)', 'rgba(140, 185, 235, 0.34)');
  if (!showPin) return;

  ctx.save();
  ctx.strokeStyle = factionBright;
  ctx.lineWidth = 1.45 * sc;
  ctx.beginPath();
  ctx.arc(0, 0, 4.6 * sc, 0, Math.PI * 2);
  ctx.stroke?.();
  ctx.fillStyle = '#f8fbff';
  ctx.beginPath();
  ctx.arc(0, 0, 2.0 * sc, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function linkProgram(gl: WebGL2RenderingContext, vertex: string, fragment: string) {
  const program = gl.createProgram()!;
  for (const [kind, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(kind)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader) || 'event-surface shader');
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program) || 'event-surface link');
  return program;
}

function chooseBakeTier(screenPxPerDesignPx: number, cssW: number, cssH: number): number {
  const maxDim = Math.max(1, cssW, cssH);
  const desired = screenPxPerDesignPx * 1.35;
  let picked = 1;
  for (const t of BAKE_TIERS) {
    picked = t;
    if (t >= desired) break;
  }
  while (picked > 1 && maxDim * picked > MAX_STAMP_DIM) {
    picked = Math.max(1, picked - 1);
  }
  return picked;
}

export class EventSurface {
  readonly canvas = document.createElement('canvas');
  private gl: WebGL2RenderingContext;
  private program: WebGLProgram;
  private vao: WebGLVertexArrayObject;
  private vbo: WebGLBuffer;
  private uniforms: Record<string, WebGLUniformLocation | null>;
  private stamps = new Map<string, BakedEventStamp>();

  constructor() {
    const gl = this.canvas.getContext('webgl2', { depth: false, alpha: true, antialias: false, premultipliedAlpha: true, preserveDrawingBuffer: true });
    if (!gl) throw Error('事件曲面渲染需要 WebGL2');
    this.gl = gl;
    const program = this.program = linkProgram(gl, PATCH_VS, PATCH_FS);
    this.uniforms = Object.fromEntries([
      'uPinRel', 'uPinOffsetM', 'uStampSizeM', 'uRotCS', 'uResolution', 'uPixel', 'uStampTex', 'uAlpha',
    ].map(name => [name, gl.getUniformLocation(program, name)]));

    const verts: number[] = [];
    for (let j = 0; j < GRID_Y; j++) {
      const v0 = j / GRID_Y, v1 = (j + 1) / GRID_Y;
      for (let i = 0; i < GRID_X; i++) {
        const u0 = i / GRID_X, u1 = (i + 1) / GRID_X;
        verts.push(u0, v0, u1, v0, u0, v1, u0, v1, u1, v0, u1, v1);
      }
    }
    this.vao = gl.createVertexArray()!;
    this.vbo = gl.createBuffer()!;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
  }

  private getOrBakeStamp(
    text: string,
    side: -1 | 0 | 1,
    sizeScale: number,
    boxOffsetX: number,
    boxOffsetY: number,
    style: EventBoxStyle,
    screenPxPerDesignPx: number,
    accent?: string,
    subtext?: string,
    kind?: EventKind,
  ): BakedEventStamp {
    const sQuant = Math.round(clamp(sizeScale, 0.78, MAX_EVENT_BOX_SCALE) * 20) / 20;
    const oxQuant = Math.round(boxOffsetX);
    const oyQuant = Math.round(boxOffsetY);
    const m = measureEventBoxSpan(text, sQuant, oxQuant, oyQuant, style, subtext);
    const subKey = m.subLines.join('\n');
    const bakeScale = chooseBakeTier(screenPxPerDesignPx, m.cssW, m.cssH);
    const key = `${kind??""}|${m.style}|${text}|${subKey}|${side}|${sQuant}|${oxQuant}|${oyQuant}|${bakeScale}|${accent ?? ''}`;

    const existing = this.stamps.get(key);
    if (existing) {
      this.stamps.delete(key);
      this.stamps.set(key, existing);
      return existing;
    }

    const W = Math.max(4, Math.ceil(m.cssW * bakeScale));
    const H = Math.max(4, Math.ceil(m.cssH * bakeScale));
    const sx = W / m.cssW;
    const sy = H / m.cssH;
    const c = new OffscreenCanvas(W, H);
    const g = c.getContext('2d')!;
    g.save();
    g.scale(sx, sy);
    g.translate(m.pinX, m.pinY);
    drawStyledEventBoxCanvas(g, m, side, 1, accent);
    if(kind)drawEventSymbol(g,kind,{radius:12*m.sizeScale,accent});
    g.restore();

    const gl = this.gl;
    if (this.stamps.size >= MAX_STAMPS) {
      const oldestKey = this.stamps.keys().next().value;
      if (oldestKey) {
        const old = this.stamps.get(oldestKey)!;
        gl.deleteTexture(old.texture);
        this.stamps.delete(oldestKey);
      }
    }
    const texture = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.generateMipmap(gl.TEXTURE_2D);

    const stamp: BakedEventStamp = { key, cssW: m.cssW, cssH: m.cssH, pinX: m.pinX, pinY: m.pinY, texture };
    this.stamps.set(key, stamp);
    return stamp;
  }

  render(
    events: SurfaceEventSpec[],
    camera: Camera,
    frame: GlobeFrame | null,
    width: number,
    height: number,
    dpr: number,
    layout?: LabelLayout
  ) {
    const gl = this.gl;
    const w = Math.max(1, Math.round(width * dpr));
    const h = Math.max(1, Math.round(height * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (!events.length) return;

    const viewPixelM = ((frame?.scale ?? camera.scale) * width) / w;
    const maxScreenFontPx = Math.max(24 * dpr, height * 0.032 * dpr);
    const maxScreenSpanW = w * 0.38;
    const maxScreenSpanH = h * 0.32;
    const occupied=layout?[...layout.cities]:[];
    const activeEvents: Array<{ ev: SurfaceEventSpec; effectiveAlpha: number; screenPxPerDesignPx: number; capRatio: number }> = [];

    for (const ev of events) {
      if (ev.alpha <= 0.005 || !ev.text) continue;
      const boxStyle = normalizeEventBoxStyle(ev.boxStyle);
      const rawScreenPxPerDesignPx = ev.worldMeterPerDesignPx / Math.max(1e-3, viewPixelM);
      const boxM = measureEventBoxSpan(ev.text, ev.sizeScale ?? 1, ev.boxOffsetX ?? 0, ev.boxOffsetY ?? -56, boxStyle, ev.subtext);
      const rawFontPx = boxM.fontSize * rawScreenPxPerDesignPx;
      let capRatio = rawFontPx > maxScreenFontPx ? maxScreenFontPx / rawFontPx : 1;
      const rawSpanW = boxM.boxW * rawScreenPxPerDesignPx;
      const rawSpanH = boxM.boxH * rawScreenPxPerDesignPx;
      if (rawSpanW > maxScreenSpanW) capRatio = Math.min(capRatio, maxScreenSpanW / rawSpanW);
      if (rawSpanH > maxScreenSpanH) capRatio = Math.min(capRatio, maxScreenSpanH / rawSpanH);
      const screenPxPerDesignPx = rawScreenPxPerDesignPx * capRatio;
      const screenFontPx = rawFontPx * capRatio;
      const microFade = screenFontPx >= 5.0 ? 1 : screenFontPx <= 1.8 ? 0 : smoothstep(1.8, 5.0, screenFontPx);
      const effectiveAlpha = ev.alpha * microFade;
      if (effectiveAlpha <= 0.005) continue;
      const metres=ev.worldMeterPerDesignPx*capRatio;
      const offset=layout && ev.boxOffsetX===undefined && ev.boxOffsetY===undefined
        ? placeEventLabel(boxM.boxW,boxM.boxH,width,height,
          (x,y)=>layout.project(ev.wx+x*metres,ev.wy-y*metres),occupied)
        : undefined;
      activeEvents.push({ ev: { ...ev, ...offset, boxStyle }, effectiveAlpha, screenPxPerDesignPx, capRatio });
    }
    if (!activeEvents.length) return;

    const prepared = activeEvents.map(({ ev, effectiveAlpha, screenPxPerDesignPx, capRatio }) => ({
      ev,
      effectiveAlpha,
      capRatio,
      stamp: this.getOrBakeStamp(
        ev.text,
        ev.fallbackSide,
        ev.sizeScale ?? 1,
        ev.boxOffsetX ?? 0,
        ev.boxOffsetY ?? -56,
        normalizeEventBoxStyle(ev.boxStyle),
        screenPxPerDesignPx,
        ev.accent,
        ev.subtext,ev.kind
      ),
    }));

    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);
    NomosGlobeUniforms.bind(gl, this.program, frame);

    const u = this.uniforms;
    gl.uniform2f(u.uResolution, w, h);
    gl.uniform1f(u.uPixel, viewPixelM);

    const cx = frame?.camMercX ?? camera.x;
    const cy = frame?.camMercY ?? camera.y;
    const period = 2 * Math.PI * EARTH_R;

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    for (const { ev, effectiveAlpha, capRatio, stamp } of prepared) {
      const dx = ev.wx - cx;
      const wrappedPinRelX = dx - Math.round(dx / period) * period;
      const wm = ev.worldMeterPerDesignPx * capRatio;

      gl.uniform2f(u.uPinRel, wrappedPinRelX, ev.wy - cy);
      gl.uniform2f(u.uPinOffsetM, stamp.pinX * wm, stamp.pinY * wm);
      gl.uniform2f(u.uStampSizeM, stamp.cssW * wm, stamp.cssH * wm);
      gl.uniform2f(u.uRotCS, 1, 0);
      gl.uniform1f(u.uAlpha, effectiveAlpha);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, stamp.texture);
      gl.uniform1i(u.uStampTex, 0);

      gl.drawArrays(gl.TRIANGLES, 0, GRID_X * GRID_Y * 6);
    }

    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
  }

  dispose() {
    const gl = this.gl;
    for (const s of this.stamps.values()) gl.deleteTexture(s.texture);
    this.stamps.clear();
    gl.deleteBuffer(this.vbo);
    gl.deleteVertexArray(this.vao);
    gl.deleteProgram(this.program);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
