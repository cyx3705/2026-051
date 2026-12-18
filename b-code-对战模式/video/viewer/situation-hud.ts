import {resolveEventBoxStyle as resolveSituationBoxStyle,type EventBoxStyle} from '../../../b-code-共享组件/map/index.js';
import {solveEventWorldPose as solveCaption,
 type CaptionViewport,type WorldCityObstacle,type WorldSeg,
 type WorldLayoutOptions} from '../../../b-code-共享组件/map/index.js';
export {clearEventPoseCache,captureEventPoses,restoreEventPoses,disposeEventSurface,
 type WorldCityObstacle,type LockedWorldPose,type CaptionOcclusion} from '../../../b-code-共享组件/map/index.js';
export {projectEventPoint} from '../../../b-code-共享组件/map/index.js';
import type { Bounds, GridModel, Point, ScenarioSituation } from '../contracts/battle-types.js';
import {
  SITUATION_DISPLAY_SECONDS,
  resolveEventDisplayText,
  situationEndTime,
  type BattleOrderEntry,
} from '../contracts/battle-script.js';

export interface FrontlineSurfaceContext {
  field?: Float32Array;
  model?: GridModel;
  versionKey?: string;
  sideColors?: [[number, number, number], [number, number, number]];
}

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

const MAX_ROT_RAD = (78 * Math.PI) / 180;
const DEG_TO_RAD = Math.PI / 180;

let lastFrontlinePtsKey = '';
let lastFrontlinePts = new Float64Array(0);
let lastFrontlineModel: FrontlineSurfaceContext['model'] | undefined;
let lastFrontlineBounds: Bounds | null = null;

function collectFrontlineZeroPoints(ctx?: FrontlineSurfaceContext | null): Float64Array {
  const m = ctx?.model;
  if (!m?.domain || !m.width || !m.height) return new Float64Array(0);
  const key = ctx?.versionKey || `model:${m.width}x${m.height}`;
  if (m === lastFrontlineModel && key === lastFrontlinePtsKey) return lastFrontlinePts;

  const w = m.width;
  const h = m.height;
  const b = m.bounds;
  const dx = (b[2] - b[0]) / Math.max(1, w - 1);
  const dy = (b[3] - b[1]) / Math.max(1, h - 1);
  const field = ctx?.field;
  const hasField = Boolean(field && field.length >= w * h * 5);
  const phiAt = (idx: number) => (hasField ? field![idx * 5] : (m.phi?.[idx] ?? 0));

  const pts: number[] = [];
  for (let gy = 0; gy < h; gy++) {
    const rowOff = gy * w;
    const wy = b[3] - gy * dy;
    for (let gx = 0; gx < w; gx++) {
      const idx = rowOff + gx;
      if (!m.domain[idx]) continue;
      const p0 = phiAt(idx);
      if (gx + 1 < w && m.domain[idx + 1]) {
        const p1 = phiAt(idx + 1);
        if ((p0 < 0 && p1 >= 0) || (p0 >= 0 && p1 < 0)) {
          const t = Math.abs(p1 - p0) > 1e-6 ? Math.abs(p0) / Math.abs(p1 - p0) : 0.5;
          pts.push(b[0] + (gx + t) * dx, wy);
        }
      }
      if (gy + 1 < h && m.domain[idx + w]) {
        const p2 = phiAt(idx + w);
        if ((p0 < 0 && p2 >= 0) || (p0 >= 0 && p2 < 0)) {
          const t = Math.abs(p2 - p0) > 1e-6 ? Math.abs(p0) / Math.abs(p2 - p0) : 0.5;
          pts.push(b[0] + gx * dx, wy - t * dy);
        }
      }
    }
  }
  lastFrontlinePtsKey = key;
  lastFrontlineModel = m;
  lastFrontlinePts = Float64Array.from(pts);
  lastFrontlineBounds = null;
  if (pts.length) {
    const bounds: Bounds = [pts[0], pts[1], pts[0], pts[1]];
    for (let i = 2; i < pts.length; i += 2) {
      bounds[0] = Math.min(bounds[0], pts[i]); bounds[2] = Math.max(bounds[2], pts[i]);
      bounds[1] = Math.min(bounds[1], pts[i + 1]); bounds[3] = Math.max(bounds[3], pts[i + 1]);
    }
    lastFrontlineBounds = bounds;
  }
  return lastFrontlinePts;
}

export {resolveSituationBoxStyle};

/** Computes a fixed world-metre size basis for events from theater bounds (independent of camera zoom/pan). */
export function computeTheaterMeterPerDesignPx(sceneBounds?: Bounds | null, fallbackBounds?: Bounds | null): number {
  const b = (sceneBounds && sceneBounds[2] > sceneBounds[0] && sceneBounds[3] > sceneBounds[1])
    ? sceneBounds
    : (fallbackBounds && fallbackBounds[2] > fallbackBounds[0] && fallbackBounds[3] > fallbackBounds[1])
      ? fallbackBounds
      : null;
  const bw = b ? b[2] - b[0] : 850_000;
  const bh = b ? b[3] - b[1] : 520_000;
  return clamp(Math.max((bw * 1.18) / 1920, (bh * 1.18) / 1080), 60, 12_000);
}

let lastCitySources: [unknown, unknown] | null = null;
let lastCollectedCities: WorldCityObstacle[] = [];

/** Collects static/theater-wide world cities deterministically (excluding zoom-transient minor tiles). */
export function collectWorldCities(citiesObj: any, scene?: any): WorldCityObstacle[] {
  const eu = citiesObj?.data?.cities;
  const sc = scene?.cities;
  if (lastCitySources && lastCitySources[0] === eu && lastCitySources[1] === sc) {
    return lastCollectedCities;
  }
  const rawLists = [eu, sc];
  const out: WorldCityObstacle[] = [];
  const seen = new Set<string>();
  for (const list of rawLists) {
    if (!Array.isArray(list)) continue;
    for (const c of list) {
      if (!c || !Number.isFinite(c.x) || !Number.isFinite(c.y)) continue;
      const key = `${Math.round(c.x / 500)}:${Math.round(c.y / 500)}:${String(c.name || '')}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        x: c.x,
        y: c.y,
        ...(c.name ? { name: String(c.name) } : {}),
        ...(c.minor ? { minor: true } : {}),
        ...(c.capital ? { capital: true } : {}),
        ...(c.provincial ? { provincial: true } : {}),
      });
    }
  }
  lastCitySources = [eu, sc];
  lastCollectedCities = out;
  return out;
}

export function buildFrontlineSurfaceContext(frontline: any, combatActive: boolean): FrontlineSurfaceContext | undefined {
  if (!combatActive || !frontline?.modelData) return undefined;
  const cols = frontline.scene?.controlStyle?.colors;
  const sideColors: [[number, number, number], [number, number, number]] | undefined =
    Array.isArray(cols) && cols.length >= 7
      ? [[cols[2][0], cols[2][1], cols[2][2]], [cols[5][0], cols[5][1], cols[5][2]]]
      : undefined;
  const c = frontline.colors;
  const versionKey = c
    ? `${frontline.colorRevision ?? 0}:${c.revision ?? 0}:${c.versions?.owner ?? ''}:${c.time ?? 0}`
    : `init:${frontline.colorRevision ?? 0}`;
  return {
    field: c?.field,
    model: frontline.modelData,
    versionKey,
    sideColors,
  };
}

/** Resolves a unified (title + optional subtext) pair, or legacy single phrase. */
export function formatSurfaceEventPhrase(sit: Pick<ScenarioSituation, 'title' | 'text'>): string {
  return resolveEventDisplayText(sit).title;
}

function boundsCenter(b: Bounds | null | undefined): [number, number] | null {
  if (!b || b.length < 4) return null;
  return [(b[0] + b[2]) * 0.5, (b[1] + b[3]) * 0.5];
}

function foldReadableAngle(rad: number, maxAbs = MAX_ROT_RAD): number {
  let a = ((rad + Math.PI) % (2 * Math.PI));
  if (a <= 0) a += 2 * Math.PI;
  a -= Math.PI;
  if (a > Math.PI * 0.5) a -= Math.PI;
  else if (a < -Math.PI * 0.5) a += Math.PI;
  return clamp(a, -maxAbs, maxAbs);
}

function hashIdAngle(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const u = ((h >>> 0) % 1000) / 1000;
  return (u * 2 - 1) * 0.42;
}

function sampleFrontlineTangentRad(wx: number, wy: number, ctx?: FrontlineSurfaceContext | null): number | null {
  const m = ctx?.model;
  if (!m?.domain || m.width < 3 || m.height < 3) return null;
  const b = m.bounds;
  if (wx < b[0] || wx > b[2] || wy < b[1] || wy > b[3]) return null;
  const w = m.width, h = m.height;
  const gx = clamp(Math.round(((wx - b[0]) / Math.max(1, b[2] - b[0])) * (w - 1)), 1, w - 2);
  const gy = clamp(Math.round(((b[3] - wy) / Math.max(1, b[3] - b[1])) * (h - 1)), 1, h - 2);
  if (!m.domain[gy * w + gx]) return null;
  const phiAt = (ix: number, iy: number) => {
    const idx = iy * w + ix;
    return ctx.field && ctx.field.length >= idx * 5 + 1 ? ctx.field[idx * 5] : (m.phi?.[idx] ?? 0);
  };
  const dpx = (phiAt(gx + 1, gy) - phiAt(gx - 1, gy)) * 0.5;
  const dpy = (phiAt(gx, gy - 1) - phiAt(gx, gy + 1)) * 0.5;
  if (Math.hypot(dpx, dpy) < 1e-2) return null;
  return foldReadableAngle(Math.atan2(dpx, -dpy), 1.05);
}

export type SituationCommandLike = {
  id?: string;
  orderId?: string;
  orderKind?: string;
  start: number;
  duration: number;
  kind?: string;
  point?: number[];
  pressure?: number;
  side?: 'red' | 'blue';
  from?: number[];
  to?: number[];
  sectorMetres?: number;
  pressureGroundMetresPerSecond?: number;
  lengthMetres?: number;
};

function orderAnchorPoints(o: BattleOrderEntry): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  if (o.point) pts.push([o.point[0], o.point[1]]);
  if (o.from) pts.push([o.from[0], o.from[1]]);
  if (o.to) pts.push([o.to[0], o.to[1]]);
  if (o.target) pts.push([o.target[0], o.target[1]]);
  if (o.origins) for (const p of o.origins) pts.push([p[0], p[1]]);
  if (o.vectors) for (const v of o.vectors) pts.push([v.from[0], v.from[1]], [v.to[0], v.to[1]]);
  if (o.targetPolyline) for (const p of o.targetPolyline) pts.push([p[0], p[1]]);
  if (o.launchPolyline) for (const p of o.launchPolyline) pts.push([p[0], p[1]]);
  return pts;
}

function orderAxis(order: BattleOrderEntry): Point {
  const delta = (from?: Point, to?: Point): Point => from && to ? [to[0] - from[0], to[1] - from[1]] : [0, 0];
  if (order.kind === 'pressure' || order.kind === 'encircle') return delta(order.point, order.target);
  if (order.kind === 'attack' || order.kind === 'defend') return delta(order.from, order.to);
  if (order.kind === 'multi_attack') {
    const vectors = order.vectors?.length ? order.vectors : (order.origins ?? []).map(from => ({from, to: order.target}));
    return vectors.reduce<Point>(([x, y], vector) => {
      const [dx, dy] = delta(vector.from, vector.to);
      return [x + dx, y + dy];
    }, [0, 0]);
  }
  return delta(order.targetPolyline?.[0], order.targetPolyline?.at(-1));
}

function resolveEventAxis(
  sit: MapCaption,
  wx: number,
  wy: number,
  orders: BattleOrderEntry[] | undefined,
  commands: SituationCommandLike[] | undefined,
  frontline: FrontlineSurfaceContext | null | undefined
): number {
  if (typeof sit.angle === 'number' && Number.isFinite(sit.angle)) {
    return foldReadableAngle(sit.angle * DEG_TO_RAD, MAX_ROT_RAD);
  }
  const sEnd = captionEnd(sit);
  let linkedOrder: BattleOrderEntry | undefined;
  if (sit.orderId && orders?.length) {
    linkedOrder = orders.find(o => o.id === sit.orderId);
  }
  let matchingCmds: SituationCommandLike[] = [];
  if (sit.orderId && commands?.length) {
    matchingCmds = commands.filter(c => c.orderId === sit.orderId || c.id === sit.orderId);
  }

  if (!linkedOrder && !matchingCmds.length && orders?.length) {
    let bestD = 220000;
    for (const o of orders) {
      const oEnd = o.time + (o.duration ?? 24);
      if (o.time > sEnd + 1 || oEnd < sit.time - 3) continue;
      for (const p of orderAnchorPoints(o)) {
        const d = Math.hypot(p[0] - wx, p[1] - wy);
        if (d < bestD) { bestD = d; linkedOrder = o; }
      }
    }
  }
  if (!linkedOrder && !matchingCmds.length && commands?.length) {
    let bestD = 220000;
    let bestCmd: SituationCommandLike | undefined;
    for (const c of commands) {
      if (c.start > sEnd + 1 || c.start + c.duration < sit.time - 3) continue;
      for (const p of [c.from, c.to]) {
        if (!p) continue;
        const d = Math.hypot(p[0] - wx, p[1] - wy);
        if (d < bestD) { bestD = d; bestCmd = c; }
      }
    }
    if (bestCmd) {
      matchingCmds = bestCmd.orderId && commands ? commands.filter(c => c.orderId === bestCmd!.orderId) : [bestCmd];
    }
  }

  if (linkedOrder) {
    const [vx, vy] = orderAxis(linkedOrder);
    if (Math.hypot(vx, vy) > 5000) {
      const maxTilt = linkedOrder.kind === 'defend' || linkedOrder.kind === 'front_advance' ? 1.26 : 1.12;
      return foldReadableAngle(Math.atan2(vy, vx), maxTilt);
    }
  } else if (matchingCmds.length) {
    let vx = 0, vy = 0;
    for (const {from, to} of matchingCmds) {
      if (!from || !to) continue;
      vx += to[0] - from[0];
      vy += to[1] - from[1];
    }
    if (Math.hypot(vx, vy) > 5000) {
      return foldReadableAngle(Math.atan2(vy, vx), matchingCmds[0].orderKind === 'defend' ? 1.26 : 1.12);
    }
  }
  return sampleFrontlineTangentRad(wx, wy, frontline) ?? hashIdAngle(sit.id);
}

function collectWorldArrowSegmentsAt(
  evalTime: number,
  dur: number,
  orders: BattleOrderEntry[] | undefined,
  commands: SituationCommandLike[] | undefined,
  fallbackArrows: Array<{ from: { x: number; y: number }; to: { x: number; y: number }; start: number; duration: number }> | undefined
): WorldSeg[] {
  const segs: WorldSeg[] = [];
  const t0 = evalTime - 1.5;
  const t1 = evalTime + dur + 1.5;

  if (orders?.length) {
    for (const o of orders) {
      const oEnd = o.time + (o.duration ?? 24);
      if (o.time > t1 || oEnd < t0) continue;
      if ((o.kind === 'attack' || o.kind === 'defend') && o.from && o.to) {
        segs.push({ x0: o.from[0], y0: o.from[1], x1: o.to[0], y1: o.to[1] });
      } else if (o.kind === 'multi_attack') {
        if (o.vectors?.length) {
          for (const v of o.vectors) segs.push({ x0: v.from[0], y0: v.from[1], x1: v.to[0], y1: v.to[1] });
        } else if (o.origins?.length && o.target) {
          for (const p of o.origins) segs.push({ x0: p[0], y0: p[1], x1: o.target[0], y1: o.target[1] });
        }
      } else if (o.kind === 'front_advance' && o.targetPolyline && o.targetPolyline.length >= 2) {
        for (let i = 1; i < o.targetPolyline.length; i++) {
          segs.push({
            x0: o.targetPolyline[i - 1][0],
            y0: o.targetPolyline[i - 1][1],
            x1: o.targetPolyline[i][0],
            y1: o.targetPolyline[i][1],
          });
        }
      }
    }
  }

  if (commands?.length) {
    for (const c of commands) {
      if (orders?.length && c.orderId) continue;
      if (c.start > t1 || c.start + c.duration < t0) continue;
      if (c.from && c.to) segs.push({ x0: c.from[0], y0: c.from[1], x1: c.to[0], y1: c.to[1] });
    }
  }

  if (!orders?.length && !commands?.length && fallbackArrows?.length) {
    for (const a of fallbackArrows) {
      if (a.start > t1 || a.start + a.duration < t0) continue;
      segs.push({ x0: a.from.x, y0: a.from.y, x1: a.to.x, y1: a.to.y });
    }
  }
  return segs;
}

export interface DiplomaticCaption extends ScenarioSituation {
  captionEnd: number;
  captionWorldScale?: number;
  subtext?: string;
  duration?: number;
}

export type MapCaption = ScenarioSituation | DiplomaticCaption | {
  id: string;
  time: number;
  duration?: number;
  title: string;
  text?: string;
  subtext?: string;
  point?: Point;
  side?: 'red' | 'blue' | 'neutral';
  orderId?: string;
  scale?: number;
  angle?: number;
  curvature?: number;
  captionEnd?: number;
  captionWorldScale?: number;
};

export interface SolveWorldPoseOptions {
  allSituations?: MapCaption[];
  fallbackBounds?: Bounds | null;
  sceneBounds?: Bounds | null;
  sceneBoundsAt?: (time: number) => Bounds | null | undefined;
  frontline?: FrontlineSurfaceContext | null;
  orders?: BattleOrderEntry[];
  commands?: SituationCommandLike[];
  worldCities?: WorldCityObstacle[];
  boxStyle?: EventBoxStyle;
  textScale?: number;
  textAtAnchor?: boolean;
  arrows?: Array<{ from: { x: number; y: number }; to: { x: number; y: number }; start: number; duration: number }>;
  worldMeterPerDesignPx?: number;
  viewport?: CaptionViewport;
}

function coverageCorners([west, south, east, north]: Bounds, pad: number): Point[] {
  return [[west - pad, south - pad], [west - pad, north + pad], [east + pad, south - pad], [east + pad, north + pad]];
}

export function battleFrontCoveragePoints(frontline: FrontlineSurfaceContext | undefined): Point[] {
  const model = frontline?.model;
  if (model && collectFrontlineZeroPoints(frontline).length && lastFrontlineBounds) {
    const b = model.bounds;
    const pad = 2 * Math.max((b[2] - b[0]) / Math.max(1, model.width - 1), (b[3] - b[1]) / Math.max(1, model.height - 1));
    return coverageCorners(lastFrontlineBounds, pad);
  }
  return [];
}

export function battleSituationCoveragePoints(situation: MapCaption, opts: SolveWorldPoseOptions): Point[] {
  const pose = solveEventWorldPose(situation, opts);
  if (!pose) return [];
  const { x, y, w, h } = pose.boxRect;
  const pad = pose.worldMeterPerDesignPx * 12;
  return [
    ...coverageCorners([x, y, x + w, y + h], pad),
    ...coverageCorners([pose.wx, pose.wy, pose.wx, pose.wy], pad),
    [pose.leaderSeg.x1, pose.leaderSeg.y1],
  ];
}

function captionDisplay(sit: MapCaption): { title: string; subtext?: string } {
  if ('subtext' in sit && sit.subtext !== undefined) {
    const title = sit.title.trim().replace(/\s+/g, ' ');
    const subtext = sit.subtext.trim().replace(/\s+/g, ' ');
    return { title, ...(subtext && subtext !== title ? { subtext } : {}) };
  }
  return resolveEventDisplayText({ title: sit.title, text: sit.text });
}

function captionEnd(sit: MapCaption): number {
  if ('captionEnd' in sit && typeof sit.captionEnd === 'number' && Number.isFinite(sit.captionEnd)) {
    return sit.captionEnd;
  }
  if ('duration' in sit && typeof sit.duration === 'number' && Number.isFinite(sit.duration) && sit.duration > 0) {
    return sit.time + sit.duration;
  }
  return situationEndTime(sit);
}

function situationGeometry(situation: MapCaption, opts: SolveWorldPoseOptions) {
  const eventBounds = opts.sceneBoundsAt?.(situation.time);
  const sceneBounds = eventBounds ?? opts.sceneBounds;
  const fallbackBounds = eventBounds ?? opts.fallbackBounds;
  return {
    point: situation.point ?? boundsCenter(fallbackBounds) ?? boundsCenter(sceneBounds),
    sceneBounds,
    worldMPerPx: 'captionWorldScale' in situation && typeof situation.captionWorldScale === 'number'
      ? situation.captionWorldScale
      : opts.worldMeterPerDesignPx ?? computeTheaterMeterPerDesignPx(sceneBounds, fallbackBounds),
  };
}

export function adaptLayout(opts:SolveWorldPoseOptions):WorldLayoutOptions<MapCaption>{
 return {
  allSituations:opts.allSituations,worldCities:opts.worldCities,viewport:opts.viewport,
  boxStyle:opts.boxStyle,textScale:opts.textScale,display:captionDisplay,end:captionEnd,
  geometry:s=>situationGeometry(s,opts),
  axis:(s,x,y)=>resolveEventAxis(s,x,y,opts.orders,opts.commands,opts.frontline),
  segments:time=>collectWorldArrowSegmentsAt(time,SITUATION_DISPLAY_SECONDS,opts.orders,opts.commands,opts.arrows),
  contour:()=>collectFrontlineZeroPoints(opts.frontline),
 };
}
export function solveEventWorldPose(s:MapCaption,opts:SolveWorldPoseOptions){
 return solveCaption(s,adaptLayout(opts));
}
