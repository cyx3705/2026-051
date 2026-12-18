// World geometry and the screen-space fit are independent. Mode-specific
// constraints enter as geometry, so labels can also be placed in a replay.
import {drawStyledEventBoxCanvas,eventTextUnits,measureEventBoxSpan,normalizeEventBoxStyle,
 type CollisionDisc,type EventBoxStyle} from './event-surface.js';
import {cityLabelStyles,cityLabelTier} from './city-label-layout.js';
import {projectEventPoint} from './event-projection.js';
import type {Camera,MapState,Point} from '../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';

const clamp=(x:number,a:number,b:number)=>Math.max(a,Math.min(b,x));
const clamp01=(x:number)=>clamp(x,0,1);
const DEG_TO_RAD=Math.PI/180;

export interface WorldCaption {
 id:string;time:number;point?:Point;scale?:number;captionWorldScale?:number;
}
export interface WorldLayoutOptions<T extends WorldCaption> {
 allSituations?:readonly T[];
 viewport?:CaptionViewport;
 worldCities?:readonly WorldCityObstacle[];
 textScale?:number;
 boxStyle?:EventBoxStyle;
 display(s:T):{title:string;subtext?:string};
 end(s:T):number;
 geometry(s:T):{point?:Point|null;worldMPerPx:number};
 axis(s:T,x:number,y:number):number;
 segments(time:number):WorldSeg[];
 contour():Float64Array;
}

export interface WorldCityObstacle {
  x: number;
  y: number;
  name?: string;
  minor?: boolean;
  capital?: boolean;
  provincial?: boolean;
}

type Rect = { x: number; y: number; w: number; h: number };
export type CaptionOcclusion = Rect;
export type CaptionViewport = {camera: Camera; view: MapState; width: number; height: number; occlusions: readonly Rect[]};
export type WorldSeg = { x0: number; y0: number; x1: number; y1: number };
type WorldDisc = { x: number; y: number; r: number };

export interface LockedWorldPose {
  key: string;
  id: string;
  text: string;
  subtext?: string;
  wx: number;
  wy: number;
  boxStyle: EventBoxStyle;
  boxOffsetX: number;
  boxOffsetY: number;
  boxW: number;
  boxH: number;
  boxRect: Rect;
  leaderSeg: WorldSeg;
  curvature: number;
  sideSign: 1 | -1;
  gapPx: number;
  anchorBias: number;
  rotRad: number;
  sizeScale: number;
  worldMeterPerDesignPx: number;
  worldDiscs: Array<{ x: number; y: number; r: number }>;
}

const EVENT_BADGE_RADIUS = 12;
const EVENT_BADGE_SLOT = EVENT_BADGE_RADIUS * 2 + 12;
const STAMP_BAKE_SCALE = 3;
const MAX_STAMP_CACHE = 96;
const poseMemory = new Map<string, LockedWorldPose>();
const viewportPoseMemory = new Map<string, LockedWorldPose>();
const captionStampCache = new Map<string, { canvas: OffscreenCanvas; cssW: number; cssH: number; halfW: number; halfH: number }>();
if (typeof document !== 'undefined' && document.fonts) {
  document.fonts.addEventListener('loadingdone', () => {
    poseMemory.clear();
    viewportPoseMemory.clear();
    captionStampCache.clear();
  });
}

export function clearEventPoseCache() {
  poseMemory.clear();
  viewportPoseMemory.clear();
  captionStampCache.clear();
}

export function captureEventPoses(): [string, LockedWorldPose][] {
  return [...poseMemory,...Array.from(viewportPoseMemory,([k,v]):[string,LockedWorldPose]=>['view:'+k,v])];
}

export function restoreEventPoses(poses: readonly [string, LockedWorldPose][]) {
  poseMemory.clear();
  viewportPoseMemory.clear();
  for (const [key, pose] of poses) {
    if (key.startsWith('view:')) viewportPoseMemory.set(key.slice(5),pose);
    else poseMemory.set(key,pose);
  }
}

export function disposeEventSurface() {
  clearEventPoseCache();
}

function pointRectDistance(px: number, py: number, r: Rect): number {
  const qx = clamp(px, r.x, r.x + r.w);
  const qy = clamp(py, r.y, r.y + r.h);
  return Math.hypot(px - qx, py - qy);
}

function distToSegment(px: number, py: number, s: WorldSeg): number {
  const dx = s.x1 - s.x0, dy = s.y1 - s.y0;
  const len2 = dx * dx + dy * dy;
  if (len2 <= 1e-6) return Math.hypot(px - s.x0, py - s.y0);
  const t = clamp01(((px - s.x0) * dx + (py - s.y0) * dy) / len2);
  return Math.hypot(px - (s.x0 + dx * t), py - (s.y0 + dy * t));
}

function segmentIntersectsRect(s: WorldSeg, r: Rect): boolean {
  const rx0 = r.x, ry0 = r.y, rx1 = r.x + r.w, ry1 = r.y + r.h;
  const dx = s.x1 - s.x0, dy = s.y1 - s.y0;
  let t0 = 0, t1 = 1;
  const checks: Array<[number, number]> = [
    [-dx, s.x0 - rx0],
    [dx, rx1 - s.x0],
    [-dy, s.y0 - ry0],
    [dy, ry1 - s.y0],
  ];
  for (const [p, q] of checks) {
    if (Math.abs(p) < 1e-9) {
      if (q < 0) return false;
    } else {
      const t = q / p;
      if (p < 0) {
        if (t > t1) return false;
        if (t > t0) t0 = t;
      } else {
        if (t < t0) return false;
        if (t < t1) t1 = t;
      }
    }
  }
  return t0 <= t1;
}

function segmentRectDistance(s: WorldSeg, r: Rect): number {
  if (segmentIntersectsRect(s, r)) return 0;
  const rx0 = r.x, ry0 = r.y, rx1 = r.x + r.w, ry1 = r.y + r.h;
  return Math.min(
    pointRectDistance(s.x0, s.y0, r),
    pointRectDistance(s.x1, s.y1, r),
    distToSegment(rx0, ry0, s),
    distToSegment(rx1, ry0, s),
    distToSegment(rx0, ry1, s),
    distToSegment(rx1, ry1, s)
  );
}

function segmentsIntersect(a: WorldSeg, b: WorldSeg): boolean {
  const ccw = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number) =>
    (cy - ay) * (bx - ax) > (by - ay) * (cx - ax);
  if (Math.max(a.x0, a.x1) < Math.min(b.x0, b.x1) || Math.max(b.x0, b.x1) < Math.min(a.x0, a.x1)) return false;
  if (Math.max(a.y0, a.y1) < Math.min(b.y0, b.y1) || Math.max(b.y0, b.y1) < Math.min(a.y0, a.y1)) return false;
  return (
    ccw(a.x0, a.y0, b.x0, b.y0, b.x1, b.y1) !== ccw(a.x1, a.y1, b.x0, b.y0, b.x1, b.y1) &&
    ccw(a.x0, a.y0, a.x1, a.y1, b.x0, b.y0) !== ccw(a.x0, a.y0, a.x1, a.y1, b.x1, b.y1)
  );
}

function rectOverlapPenalty(a: Rect, b: Rect, marginM: number, worldMPerPx: number, basePenalty: number): number {
  const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) + marginM;
  if (ox <= 0) return 0;
  const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) + marginM;
  if (oy <= 0) return 0;
  const minPenPx = Math.min(ox, oy) / worldMPerPx;
  const areaPen = (ox / worldMPerPx) * (oy / worldMPerPx);
  return basePenalty + minPenPx * 95 + Math.sqrt(areaPen) * 36;
}

function cityWorldRect(city: WorldCityObstacle, worldMPerPx: number): Rect {
  const approxUnits = Math.max(2, eventTextUnits(city.name || ''));
  const style = cityLabelStyles[cityLabelTier(city)];
  const w = (2 * style.padding + style.textOffset + approxUnits * style.fontSize) * worldMPerPx;
  const h = style.height * worldMPerPx;
  return {
    x: city.x - style.padding * worldMPerPx,
    y: city.y - h * 0.5,
    w,
    h,
  };
}

function compareSituationPriority(a: WorldCaption, b: WorldCaption): number {
  if (a.time !== b.time) return a.time - b.time;
  return a.id.localeCompare(b.id);
}

const DIRECTION_ANGLES_DEG = [
  -90, 90, 0, 180,
  -60, -120, 60, 120,
  -30, -150, 30, 150,
  -45, -135, 45, 135,
  -75, -105, 75, 105,
  -15, -165, 15, 165,
];
const GAP_RINGS_PX = [14, 28, 48, 74, 106, 144, 190];

function boxCoverageDiscs(boxRect: Rect, worldMPerPx: number): WorldDisc[] {
  const r = Math.max(12 * worldMPerPx, boxRect.h * 0.5);
  const count = Math.max(3, Math.ceil(boxRect.w / Math.max(1, r * 1.15)));
  const cy = boxRect.y + boxRect.h * 0.5;
  const discs: WorldDisc[] = [];
  for (let i = 0; i < count; i++) {
    const u = count === 1 ? 0.5 : i / (count - 1);
    const x = boxRect.x + r * 0.4 + u * Math.max(0, boxRect.w - r * 0.8);
    discs.push({ x, y: cy, r });
  }
  return discs;
}

/**
 * Solves and caches a deterministic non-overlapping world-space pose for a styled event text box
 * based strictly on world obstacles (active sibling event boxes, sibling pins & leaders, arrows, and cities).
 * Never depends on viewport size, camera pan/zoom/orbit, or HUD cards.
 */
export function solveEventWorldPose<T extends WorldCaption>(
  sit: T,
  opts: WorldLayoutOptions<T>,
  visiting = new Set<string>()
): LockedWorldPose | null {
  const { title: text, subtext } = opts.display(sit);
  if (!text) return null;

  const { point: pt, worldMPerPx } = opts.geometry(sit);
  if (!pt) return null;
  const wx = pt[0], wy = pt[1];
  const boxStyle = normalizeEventBoxStyle(opts.boxStyle);
  const viewport = opts.viewport;
  const worldCities = opts.worldCities;
  const sizeScale = opts.textScale ?? 1;
  const sitEnd = opts.end(sit);
  const overlapping = (opts.allSituations ?? []).filter(event =>
    event.id !== sit.id && event.time < sitEnd && opts.end(event) > sit.time
  );

  const cacheKey = JSON.stringify([
    'box-v3',
    boxStyle,
    sizeScale,
    sit.id,
    text,
    subtext ?? '',
    Math.round(wx),
    Math.round(wy),
    sit.time,
    typeof sit.scale === 'number' && Number.isFinite(sit.scale) ? Number(sit.scale.toFixed(3)) : null,
    Math.round(worldMPerPx),
    worldCities?.length ? 1 : 0,
    overlapping.map(event => {
      const d = opts.display(event);
      return [event.id, event.time, event.point, d.title, d.subtext ?? '', event.scale,
        'captionWorldScale' in event ? event.captionWorldScale : undefined];
    }),
  ]);

  const hit = viewport ? undefined : poseMemory.get(cacheKey);
  if (hit) return hit;

  const preferredRotRad = opts.axis(sit,wx,wy);
  const baseMeasure = measureEventBoxSpan(text, sizeScale, 0, -56, boxStyle, subtext);
  const boxW = baseMeasure.boxW + EVENT_BADGE_SLOT;
  const boxH = baseMeasure.boxH;
  const hw = boxW * 0.5;
  const hh = boxH * 0.5;

  const activeSiblings = overlapping.filter(event =>
    opts.geometry(event).point && opts.display(event).title);
  activeSiblings.sort((a, b) => compareSituationPriority(a, b));

  const siblingBoxes: Array<{ rect: Rect; leader: WorldSeg }> = [];
  const siblingPins: Array<{ x: number; y: number; sizeScale: number }> = [];
  visiting.add(sit.id);
  for (const sib of activeSiblings) {
    const sibPt = opts.geometry(sib).point!;
    siblingPins.push({ x: sibPt[0], y: sibPt[1], sizeScale });
    if (!visiting.has(sib.id) && compareSituationPriority(sib, sit) < 0) {
      const sibPose = solveEventWorldPose(sib, opts, visiting);
      if (sibPose) {
        siblingBoxes.push({ rect: sibPose.boxRect, leader: sibPose.leaderSeg });
      }
    }
  }
  visiting.delete(sit.id);

  let meanWy = wy;
  if (activeSiblings.length) {
    let sumY = wy;
    for (const s of activeSiblings) sumY += opts.geometry(s).point![1];
    meanWy = sumY / (activeSiblings.length + 1);
  }
  const preferNorth = !activeSiblings.length || wy >= meanWy;

  const searchRadiusM = 580 * worldMPerPx;
  const majorCities: Rect[] = [];
  const minorCities: Rect[] = [];
  if (worldCities) {
    for (const c of worldCities) {
      if (Math.abs(c.x - wx) > searchRadiusM + 360 * worldMPerPx || Math.abs(c.y - wy) > searchRadiusM + 140 * worldMPerPx) continue;
      const r = cityWorldRect(c, worldMPerPx);
      if (c.minor) minorCities.push(r);
      else majorCities.push(r);
    }
  }

  const obstacles = opts.segments(sit.time);
  const contourPoints = opts.contour();
  const contourMarginM = 18 * worldMPerPx;
  const lineHalfWM = 12 * worldMPerPx;
  const siblingMarginM = 12 * worldMPerPx;
  const cityMarginM = 6 * worldMPerPx;
  const axisCos = Math.cos(preferredRotRad);
  const axisSin = Math.sin(preferredRotRad);

  const computeOffset = (angleDeg: number, gapPx: number) => {
    const rad = angleDeg * DEG_TO_RAD;
    const ux = Math.cos(rad);
    const uy = Math.sin(rad);
    const reach = 1 / Math.max(Math.abs(ux) / Math.max(1, hw), Math.abs(uy) / Math.max(1, hh));
    let ox = ux * (reach + gapPx);
    let oy = uy * (reach + gapPx);
    // Ensure Euclidean distance from pin (0, 0) to box AABB is at least gapPx * 0.94
    const nearX = clamp(0, ox - hw, ox + hw);
    const nearY = clamp(0, oy - hh, oy + hh);
    const edgeDist = Math.hypot(nearX, nearY);
    if (edgeDist < gapPx * 0.94) {
      const push = gapPx * 0.94 - edgeDist;
      ox += ux * push;
      oy += uy * push;
    }
    return { ox, oy, ux, uy };
  };

  let bestOx = 0;
  let bestOy = -(hh + 18);
  let bestGap = 18;
  let bestRect: Rect = {
    x: wx - hw * worldMPerPx,
    y: wy - (bestOy + hh) * worldMPerPx,
    w: boxW * worldMPerPx,
    h: boxH * worldMPerPx,
  };
  let bestLeader: WorldSeg = { x0: wx, y0: wy, x1: wx, y1: wy + 18 * worldMPerPx };
  let bestScore = Infinity;

  const evaluateCandidate = (angleDeg: number, gapPx: number) => {
    const { ox, oy, ux, uy } = computeOffset(angleDeg, gapPx);
    const m = measureEventBoxSpan(text, sizeScale, ox + EVENT_BADGE_SLOT * 0.5, oy, boxStyle, subtext);
    const boxRect: Rect = {
      x: wx + (ox - hw) * worldMPerPx,
      y: wy - (oy + hh) * worldMPerPx,
      w: boxW * worldMPerPx,
      h: boxH * worldMPerPx,
    };
    const leaderSeg: WorldSeg = {
      x0: wx,
      y0: wy,
      x1: wx + m.anchorX * worldMPerPx,
      y1: wy - m.anchorY * worldMPerPx,
    };

    // Soft preferences: keep leader short, gently favor North/South over extreme diagonals, avoid arrow axis
    const verticalBias = preferNorth ? (uy > 0.2 ? 6 : 0) : (uy < -0.2 ? 6 : 0);
    const axisAlignment = Math.abs(ux * axisCos - uy * axisSin) * 5;
    const diagonalBias = Math.abs(Math.abs(ux) - Math.abs(uy)) < 0.25 ? 2.5 : 0;
    const soft = gapPx * 0.62 + verticalBias + axisAlignment + diagonalBias;
    if (soft >= bestScore) return false;

    let hard = 0;
    if (viewport) {
      hard += captionViewportPenalty(viewport, wx, wy, ox, oy, boxW, boxH, worldMPerPx, baseMeasure.fontSize, sizeScale);
      if (hard + soft >= bestScore) return false;
    }

    // 1. Earlier-priority concurrent sibling boxes + leaders
    for (let i = 0; i < siblingBoxes.length; i++) {
      const sb = siblingBoxes[i];
      hard += rectOverlapPenalty(boxRect, sb.rect, siblingMarginM, worldMPerPx, 2800);
      const dSibLeader = segmentRectDistance(sb.leader, boxRect);
      if (dSibLeader < 8 * worldMPerPx) {
        hard += 680 + (8 - dSibLeader / worldMPerPx) * 65;
      }
      const dCandLeader = segmentRectDistance(leaderSeg, sb.rect);
      if (dCandLeader < 6 * worldMPerPx) {
        hard += 680 + (6 - dCandLeader / worldMPerPx) * 65;
      }
      if (segmentsIntersect(leaderSeg, sb.leader)) {
        hard += 920;
      }
      if (hard + soft >= bestScore) return false;
    }

    // 2. Active sibling epicenter pins
    for (let i = 0; i < siblingPins.length; i++) {
      const pin = siblingPins[i];
      const minD = 15 * pin.sizeScale * worldMPerPx;
      const d = pointRectDistance(pin.x, pin.y, boxRect);
      if (d < minD) {
        hard += 1400 + (minD - d) / worldMPerPx * 90;
        if (hard + soft >= bestScore) return false;
      }
    }

    // 3. World cities
    for (let i = 0; i < majorCities.length; i++) {
      const pen = rectOverlapPenalty(boxRect, majorCities[i], cityMarginM, worldMPerPx, 520);
      if (pen > 0) {
        hard += pen;
        if (hard + soft >= bestScore) return false;
      }
    }
    for (let i = 0; i < minorCities.length; i++) {
      const pen = rectOverlapPenalty(boxRect, minorCities[i], cityMarginM * 0.7, worldMPerPx, 280);
      if (pen > 0) {
        hard += pen;
        if (hard + soft >= bestScore) return false;
      }
    }

    // 4. Linear obstacles
    for (let i = 0; i < obstacles.length; i++) {
      const dM = segmentRectDistance(obstacles[i], boxRect);
      if (dM < lineHalfWM) {
        hard += 380 + ((lineHalfWM - dM) / worldMPerPx) * 58;
        if (hard + soft >= bestScore) return false;
      }
    }

    // 5. Sampled contour lines
    if (contourPoints.length >= 2) {
      const rx0 = boxRect.x - contourMarginM;
      const ry0 = boxRect.y - contourMarginM;
      const rx1 = boxRect.x + boxRect.w + contourMarginM;
      const ry1 = boxRect.y + boxRect.h + contourMarginM;
      let minFrontDist = contourMarginM;
      let hitCount = 0;
      for (let i = 0; i < contourPoints.length; i += 2) {
        const fx = contourPoints[i];
        const fy = contourPoints[i + 1];
        if (fx < rx0 || fx > rx1 || fy < ry0 || fy > ry1) continue;
        const d = pointRectDistance(fx, fy, boxRect);
        if (d < contourMarginM) {
          hitCount++;
          if (d < minFrontDist) minFrontDist = d;
        }
      }
      if (hitCount > 0) {
        hard += 1100 + ((contourMarginM - minFrontDist) / worldMPerPx) * 85 + Math.min(8, hitCount) * 45;
        if (hard + soft >= bestScore) return false;
      }
    }

    const total = hard + soft;
    if (total < bestScore) {
      bestScore = total;
      bestOx = ox;
      bestOy = oy;
      bestGap = gapPx;
      bestRect = boxRect;
      bestLeader = leaderSeg;
    }
    return hard === 0 && gapPx <= 20 && soft <= 16;
  };

  outer: for (const gap of GAP_RINGS_PX) {
    for (const angleDeg of DIRECTION_ANGLES_DEG) {
      if (evaluateCandidate(angleDeg, gap)) break outer;
    }
  }

  const pose: LockedWorldPose = {
    key: cacheKey,
    id: sit.id,
    text,
    ...(subtext ? { subtext } : {}),
    wx,
    wy,
    boxStyle,
    boxOffsetX: bestOx,
    boxOffsetY: bestOy,
    boxW,
    boxH,
    boxRect: bestRect,
    leaderSeg: bestLeader,
    curvature: 0,
    sideSign: bestOy <= 0 ? 1 : -1,
    gapPx: bestGap,
    anchorBias: clamp(bestOx / Math.max(1, boxW), -0.55, 0.55),
    rotRad: 0,
    sizeScale,
    worldMeterPerDesignPx: worldMPerPx,
    worldDiscs: boxCoverageDiscs(bestRect, worldMPerPx),
  };

  if (!viewport) {
    if (poseMemory.size >= 512) poseMemory.delete(poseMemory.keys().next().value!);
    poseMemory.set(cacheKey, pose);
  }
  return pose;
}

function captionScreenPlacement(
  {camera, view, width, height}: CaptionViewport,
  wx: number, wy: number, ox: number, oy: number,
  boxW: number, boxH: number, worldM: number, fontSize: number, textScale: number
) {
  const rawScale = worldM / Math.max(1e-3, view.globeFrame?.scale ?? camera.scale);
  const maxFontPx = Math.max(24, height * 0.032) * textScale;
  const ds = Math.min(rawScale, maxFontPx / fontSize, width * 0.38 / boxW, height * 0.32 / boxH);
  const worldScale = worldM * ds / rawScale;
  const center = projectEventPoint(wx + ox * worldScale, wy - oy * worldScale, camera, width, height, view.globe, view.globeFrame);
  return {...center, ds, w: boxW * ds, h: boxH * ds};
}

function captionViewportPenalty(
  viewport: CaptionViewport,
  wx: number, wy: number, ox: number, oy: number,
  boxW: number, boxH: number, worldM: number, fontSize: number, textScale: number
) {
  const box = captionScreenPlacement(viewport, wx, wy, ox, oy, boxW, boxH, worldM, fontSize, textScale);
  if (!box.visible) return 100000;
  const pad = 10;
  const x = box.x - box.w/2, y = box.y - box.h/2;
  let overflow = Math.max(0,pad-x) + Math.max(0,pad-y) +
    Math.max(0,x+box.w+pad-viewport.width) + Math.max(0,y+box.h+pad-viewport.height);
  for (const occlusion of viewport.occlusions) {
    const w = Math.min(x+box.w,occlusion.x+occlusion.w+pad)-Math.max(x,occlusion.x-pad);
    const h = Math.min(y+box.h,occlusion.y+occlusion.h+pad)-Math.max(y,occlusion.y-pad);
    if (w>0 && h>0) overflow += Math.min(w,h);
  }
  return overflow>0 ? 20000+overflow*140 : 0;
}

export function keepEventCaptionInView<T extends WorldCaption>(
  caption: T,
  pose: LockedWorldPose,
  layout: WorldLayoutOptions<T>,
  viewport: CaptionViewport
) {
  const {wx,wy,boxOffsetX,boxOffsetY,boxW,boxH,worldMeterPerDesignPx} = pose;
  const {fontSize} = measureEventBoxSpan(pose.text,pose.sizeScale,0,0,pose.boxStyle,pose.subtext);
  const basePen = captionViewportPenalty(viewport,wx,wy,boxOffsetX,boxOffsetY,boxW,boxH,worldMeterPerDesignPx,fontSize,pose.sizeScale);
  if (!basePen) {
    viewportPoseMemory.delete(caption.id);
    return pose;
  }
  const prev = viewportPoseMemory.get(caption.id);
  if (prev&&prev.text===pose.text&&prev.subtext===pose.subtext&&prev.wx===wx&&prev.wy===wy&&prev.boxStyle===pose.boxStyle) {
    const prevPen = captionViewportPenalty(viewport,prev.wx,prev.wy,prev.boxOffsetX,prev.boxOffsetY,prev.boxW,prev.boxH,prev.worldMeterPerDesignPx,fontSize,prev.sizeScale);
    if (prevPen <= 800 || prevPen <= basePen - 800) return prev;
  }
  const next = solveEventWorldPose(caption,{...layout,viewport}) ?? pose;
  if (viewportPoseMemory.size >= 128) viewportPoseMemory.delete(viewportPoseMemory.keys().next().value!);
  viewportPoseMemory.set(caption.id, next);
  return next;
}

function getOrBakeCaptionBoxStamp(
  text: string,
  sizeScale: number,
  boxStyle: ReturnType<typeof normalizeEventBoxStyle>,
  side: -1 | 0 | 1,
  accent: string,
  subtext?: string
) {
  const sQuant = Math.round(clamp(sizeScale, 0.78, 2) * 20) / 20;
  const key = `${boxStyle}|${text}|${subtext ?? ''}|${side}|${sQuant}|${accent}`;
  const cached = captionStampCache.get(key);
  if (cached) {
    captionStampCache.delete(key);
    captionStampCache.set(key, cached);
    return cached;
  }
  const metrics = measureEventBoxSpan(text, sQuant, 0, 0, boxStyle, subtext);
  const pad = Math.ceil(16 * metrics.sizeScale);
  const halfW = Math.ceil(metrics.boxW * 0.5 + pad);
  const halfH = Math.ceil(metrics.boxH * 0.5 + pad);
  const cssW = halfW * 2;
  const cssH = halfH * 2;
  const canvas = new OffscreenCanvas(Math.max(4, cssW * STAMP_BAKE_SCALE), Math.max(4, cssH * STAMP_BAKE_SCALE));
  const g = canvas.getContext('2d');
  if (!g) return null;
  g.save();
  g.scale(STAMP_BAKE_SCALE, STAMP_BAKE_SCALE);
  g.translate(halfW, halfH);
  drawStyledEventBoxCanvas(g, metrics, side, 1, accent, false);
  g.restore();
  const entry = { canvas, cssW, cssH, halfW, halfH };
  if (captionStampCache.size >= MAX_STAMP_CACHE) {
    captionStampCache.delete(captionStampCache.keys().next().value!);
  }
  captionStampCache.set(key, entry);
  return entry;
}

function drawCaptionLeader(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  ax: number,
  ay: number,
  style: ReturnType<typeof normalizeEventBoxStyle>,
  side: -1 | 0 | 1,
  sc: number,
  accent: string
) {
  if (Math.hypot(ax, ay) <= 2 * sc || typeof ctx.moveTo !== 'function' || typeof ctx.lineTo !== 'function') return;
  const isRed = side < 0;
  const isBlue = side > 0;
  const factionHex = accent ?? (isRed ? '#a3242b' : isBlue ? '#1c4c8f' : '#8c6b32');
  const factionBright = isRed ? '#e05246' : isBlue ? '#4b92ea' : '#cfa858';
  const [haloColor, haloW, lineColor, lineW] = style === 1
    ? ['rgba(8, 10, 14, 0.72)', 3.2 * sc, 'rgba(218, 186, 118, 0.92)', 1.35 * sc]
    : style === 2
      ? ['rgba(10, 14, 13, 0.54)', 3.4 * sc, 'rgba(218, 182, 108, 0.94)', 1.4 * sc]
      : style === 3
        ? ['rgba(246, 240, 226, 0.85)', 3.2 * sc, factionHex, 1.55 * sc]
        : ['rgba(8, 12, 16, 0.64)', 2.9 * sc, factionBright, 1.35 * sc];
  ctx.save();
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(ax, ay);
  ctx.strokeStyle = haloColor;
  ctx.lineWidth = haloW;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(ax, ay);
  ctx.strokeStyle = lineColor;
  ctx.lineWidth = lineW;
  ctx.stroke();
  ctx.restore();
}

export function drawEventCaption(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  pose: LockedWorldPose,
  anchor: { x: number; y: number },
  camera: Camera,
  view: MapState,
  rw: number,
  rh: number,
  alpha: number,
  side: -1 | 0 | 1,
  accent: string,
  drawBadge: (x: number, y: number, radius: number) => void
) {
  const { text, subtext, sizeScale, boxStyle, boxW, boxH, worldMeterPerDesignPx } = pose;
  const metrics = measureEventBoxSpan(text, sizeScale, 0, 0, boxStyle, subtext);
  const center = captionScreenPlacement(
    {camera,view,width:rw,height:rh,occlusions:[]},
    pose.wx, pose.wy, pose.boxOffsetX, pose.boxOffsetY, boxW, boxH, worldMeterPerDesignPx, metrics.fontSize, sizeScale
  );
  const {ds} = center;
  const fontPx = metrics.fontSize * ds;
  if (fontPx <= 1.8) return;
  if (!center.visible) return;
  const ox = (center.x - anchor.x) / ds, oy = (center.y - anchor.y) / ds;
  const boxCenterX = ox + EVENT_BADGE_SLOT * 0.5;
  const positioned = measureEventBoxSpan(text, sizeScale, boxCenterX, oy, boxStyle, subtext);
  ctx.save();
  ctx.globalAlpha *= alpha * clamp01((fontPx - 1.8) / 3.2);
  ctx.translate(anchor.x, anchor.y);
  const stamp = typeof OffscreenCanvas !== 'undefined' && typeof ctx.drawImage === 'function'
    ? getOrBakeCaptionBoxStamp(text, sizeScale, boxStyle, side, accent, subtext)
    : null;
  if (stamp) {
    const sc = ds * positioned.sizeScale;
    drawCaptionLeader(ctx, positioned.anchorX * ds, positioned.anchorY * ds, boxStyle, side, sc, accent);
    const prevSmooth = ctx.imageSmoothingEnabled;
    const prevQual = ctx.imageSmoothingQuality;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(
      stamp.canvas,
      (boxCenterX - stamp.halfW) * ds,
      (oy - stamp.halfH) * ds,
      stamp.cssW * ds,
      stamp.cssH * ds
    );
    ctx.imageSmoothingEnabled = prevSmooth;
    ctx.imageSmoothingQuality = prevQual;
  } else {
    drawStyledEventBoxCanvas(ctx, positioned, side, ds, accent, false);
  }
  const badgeX = (ox - boxW * 0.5 + EVENT_BADGE_RADIUS) * ds, badgeY = oy * ds;
  ctx.beginPath();
  ctx.arc(badgeX, badgeY, (EVENT_BADGE_RADIUS + 3) * ds, 0, Math.PI * 2);
  ctx.clip();
  ctx.translate(badgeX, badgeY);
  ctx.scale(ds, ds);
  drawBadge(0, 0, EVENT_BADGE_RADIUS);
  ctx.restore();
}
