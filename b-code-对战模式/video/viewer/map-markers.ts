import {EventFrame} from '../../../b-code-共享组件/map/index.js';
/* Royal Geographical Society / Copperplate Atlas on-map political & diplomatic event markers:
 * one-shot deterministic animations (fade in -> animate once -> fade out) with
 * larger copperplate bordered event labels across live preview, 3D globe, and 2K MP4 export. */
import type {
  BattleChronicleEvent,
  BattleEventSide,
  BattleMapMarkerKind,
  BattleOrderEntry,
  UnifiedBattleEvent,
} from '../contracts/battle-script.js';
import {
  SITUATION_DISPLAY_SECONDS,
  eventDuration,
  resolveEventDisplayText,
  resolveEventMarkerKind,
  scheduleBattleEventDisplays,
} from '../contracts/battle-script.js';
import {eventMoment,type EventMoment} from '../../../b-code-共享组件/map/index.js';
export {MAP_MARKER_FADE_IN_SEC,MAP_MARKER_FADE_OUT_SEC} from '../../../b-code-共享组件/map/index.js';
import {medallionStyles as MAP_MARKER_STYLES} from '../../../b-code-共享组件/map/index.js';
export {MAP_MARKER_STYLES};
import {presentEvent} from '../../../b-code-共享组件/map/index.js';
import {declarationRoutePoints,declarationRoutes} from './declaration-camera.js';
export {buildWarArcPairs} from './declaration-camera.js';
import {
  easeEventFade as ease,
  resolveEventBoxStyle,
} from '../../../b-code-共享组件/map/index.js';
import {
  computeTheaterMeterPerDesignPx,
  adaptLayout,
  type MapCaption,
  type CaptionOcclusion,
  type SolveWorldPoseOptions,
} from './situation-hud.js';
import type { Camera, MapState, Point, ScenarioSituation } from '../contracts/battle-types.js';
import type {NomosFrontline} from './frontline.js';

export interface ActiveMapMarkerState extends EventMoment {
  event: UnifiedBattleEvent & { point: Point };
}

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
function sideAccent(side?: BattleEventSide): string | null {
  if (side === 'red') return '#a3242b';
  if (side === 'blue') return '#1c4c8f';
  return null;
}

function toUnifiedRenderEvent(
  raw: UnifiedBattleEvent | BattleChronicleEvent | ScenarioSituation,
  opts?: { orders?: readonly BattleOrderEntry[]; fallbackPoint?: Point; resolveCountryPoint?: (countries?: readonly string[]) => Point | undefined }
): UnifiedBattleEvent | null {
  if ('source' in raw && 'marker' in raw && raw.marker) {
    const point = raw.point ?? opts?.resolveCountryPoint?.(raw.countries) ?? opts?.fallbackPoint;
    return point ? { ...raw, point } : raw;
  }
  const isChronicle = 'kind' in raw;
  const display = resolveEventDisplayText(raw);
  if (!display.title) return null;
  const orderKind = 'orderId' in raw && raw.orderId ? opts?.orders?.find(o => o.id === raw.orderId)?.kind : undefined;
  const marker = resolveEventMarkerKind(raw, { orderKind });
  const countries = 'countries' in raw ? raw.countries : undefined;
  const point = raw.point ?? opts?.resolveCountryPoint?.(countries) ?? opts?.fallbackPoint;
  const duration = isChronicle
    ? eventDuration(raw as BattleChronicleEvent)
    : SITUATION_DISPLAY_SECONDS;
  return {
    id: raw.id,
    time: raw.time,
    duration,
    source: isChronicle ? 'diplomatic' : 'front',
    ...(isChronicle ? { kind: (raw as BattleChronicleEvent).kind } : {}),
    title: display.title,
    ...(display.subtext ? { subtext: display.subtext } : {}),
    marker,
    ...('badge' in raw && raw.badge ? { badge: raw.badge } : {}),
    side: raw.side ?? 'neutral',
    ...(point ? { point } : {}),
    ...('to' in raw && raw.to ? { to: raw.to } : {}),
    ...('origins' in raw && raw.origins?.length ? { origins: raw.origins } : {}),
    ...('targets' in raw && raw.targets?.length ? { targets: raw.targets } : {}),
    ...(countries?.length ? { countries } : {}),
    ...(raw.scale !== undefined ? { scale: raw.scale } : {}),
    ...('angle' in raw && raw.angle !== undefined ? { angle: raw.angle } : {}),
    ...('curvature' in raw && raw.curvature !== undefined ? { curvature: raw.curvature } : {}),
    ...('orderId' in raw && raw.orderId ? { orderId: raw.orderId } : {}),
    ...('fillColor' in raw && raw.fillColor ? { fillColor: raw.fillColor } : {}),
    ...('freeze' in raw && raw.freeze ? { freeze: true } : {}),
  };
}

/** Computes active one-shot on-map marker states at `videoTime` deterministically across all unified events. */
export function computeActiveMapMarkers(
  videoTime: number,
  events: readonly (UnifiedBattleEvent | BattleChronicleEvent | ScenarioSituation)[],
  fallbackPoint?: Point
): ActiveMapMarkerState[] {
  return activeMapMarkersAt(videoTime, mapMarkerSchedule(events, {fallbackPoint}));
}

function mapMarkerSchedule(
  events: readonly (UnifiedBattleEvent | BattleChronicleEvent | ScenarioSituation)[],
  options?: Parameters<typeof toUnifiedRenderEvent>[1]
) {
  const seen=new Set<string>();
  const anchored = events.flatMap(raw => {
    const event = toUnifiedRenderEvent(raw, options);
    if(!event?.point)return [];
    const key=JSON.stringify([event.source,event.id,event.time]);
    if(seen.has(key))return [];
    seen.add(key);
    return [{...event, point:event.point}];
  });
  return scheduleBattleEventDisplays(anchored);
}

function activeMapMarkersAt(
  videoTime: number,
  schedule: ReturnType<typeof mapMarkerSchedule>
): ActiveMapMarkerState[] {
  if (!Number.isFinite(videoTime)) return [];
  const active: ActiveMapMarkerState[] = [];
  for (const [ev, start] of schedule) {
    const motion=eventMoment(videoTime,start,ev.duration);
    if(motion)active.push({event:ev,...motion});
  }
  return active;
}

/** Computes native GPU countryOverrides for active treaty/chronicle events (no extra overlay). */
export function computeChronicleCountryOverrides(
  videoTime: number,
  events: BattleChronicleEvent[]
): Record<string, { rgb: [number, number, number]; mix: number; alpha?: number; paletteRgb?: [number, number, number] }> {
  const out: Record<string, { rgb: [number, number, number]; mix: number; alpha?: number; paletteRgb?: [number, number, number] }> = {};
  if (!events.length) return out;
  const flashDur = 1.8;
  const ordered = [...events].sort((a, b) => a.time - b.time || a.id.localeCompare(b.id));
  const lerpRgb = (a: [number, number, number], b: [number, number, number], t: number): [number, number, number] => [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
  for (const ev of ordered) {
    if (!ev.countries?.length) continue;
    const persistentRgb = (ev as any).fillColor as [number, number, number] | undefined
      ?? (ev.id === 'chr-austrian-empire-proclaimed' ? [246, 245, 238] as [number, number, number] : undefined);
    if (ev.id.startsWith('auto-tr-') || ev.id === 'auto-settlement') {
      if (persistentRgb) {
        const elapsed = videoTime - ev.time;
        if (elapsed >= 0.9) {
          const mix = clamp((elapsed - 0.9) / 0.7, 0, 1);
          for (const cid of ev.countries) {
            out[cid] = { rgb: persistentRgb, mix, paletteRgb: persistentRgb };
          }
        }
      }
      continue;
    }
    const elapsed = videoTime - ev.time;
    if (persistentRgb) {
      if (elapsed < -1e-4) continue;
      if (elapsed < 0.45) {
        const u = clamp(elapsed / 0.45, 0, 1);
        const ease = u * u * (3 - 2 * u);
        const white: [number, number, number] = [255, 255, 255];
        for (const cid of ev.countries) {
          const prev = out[cid];
          const rgb = prev?.rgb ? lerpRgb(prev.rgb, white, ease) : white;
          const mix = prev?.rgb ? 1 : 0.25 + 0.75 * ease;
          out[cid] = { rgb, mix, alpha: 0.58 + 0.34 * ease, ...(prev?.paletteRgb ? { paletteRgb: prev.paletteRgb } : {}) };
        }
      } else if (elapsed < 1.6) {
        const u = clamp((elapsed - 0.45) / 1.15, 0, 1);
        const ease = u * u * (3 - 2 * u);
        const rgb = lerpRgb([255, 255, 255], persistentRgb, ease);
        for (const cid of ev.countries) {
          out[cid] = { rgb, mix: 1, alpha: 0.92 - 0.37 * ease, paletteRgb: persistentRgb };
        }
      } else {
        for (const cid of ev.countries) {
          out[cid] = { rgb: persistentRgb, mix: 1, paletteRgb: persistentRgb };
        }
      }
      continue;
    }
    if (elapsed < -1e-4 || elapsed > flashDur + 1e-4) continue;
    const u = clamp(elapsed / flashDur, 0, 1);
    const pulse = Math.sin(Math.PI * u);
    if (pulse <= 0.01) continue;
    const rgb: [number, number, number] = ev.side === 'red' ? [238, 86, 86] : ev.side === 'blue' ? [82, 152, 248] : [245, 224, 145];
    const mix = Math.min(1, pulse * 1.15);
    const alpha = 0.55 + 0.32 * pulse;
    for (const cid of ev.countries) {
      const prev = out[cid];
      if (!prev || mix > prev.mix) out[cid] = { rgb, mix, alpha };
    }
  }
  return out;
}

let previousCountryColors: Record<string, [number, number, number]> | undefined;
export function computeCountryColorPalette(
  countryOverrides: Record<string, { rgb?: [number, number, number]; mix?: number; paletteRgb?: [number, number, number] }>
): Record<string, [number, number, number]> | undefined {
  let out: Record<string, [number, number, number]> | undefined;
  for (const [cid, ov] of Object.entries(countryOverrides)) {
    const chosen = ov?.paletteRgb ?? (ov?.rgb && (ov.mix ?? 0) >= 0.5 ? ov.rgb : undefined);
    if (chosen) {
      (out ??= {})[cid] = [...chosen];
    }
  }
  if (!out) return undefined;
  // Border buffers are keyed by palette identity. A persistent proclamation
  // or a flash with the same effective RGB must keep using the same buffer.
  const previous = previousCountryColors;
  const entries = Object.entries(out);
  if (previous && entries.length === Object.keys(previous).length && entries.every(([id, color]) => {
    const rgb = previous[id];
    return rgb && rgb[0] === color[0] && rgb[1] === color[1] && rgb[2] === color[2];
  })) return previous;
  previousCountryColors = out;
  return out;
}

/** Resolve the on-map events independently of the corner card and other UI. */
export function drawBattleMapEvents(
 ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null,
 camera: Camera, state: MapState, time: number, source: Pick<InstanceType<typeof NomosFrontline>,'getUnifiedEvents'>,
 options: {
  aliases?: Record<string,string>;
  anchorForCountry: (id: string) => Point | undefined;
  includeFront: boolean;
  includeDiplomatic: boolean;
  layout: (events:UnifiedBattleEvent[]) => SolveWorldPoseOptions;
  occlusions?: readonly CaptionOcclusion[];
  introTime?: number;
  introDuration?: number;
 },
) {
 const includeFront = options.includeFront && !state.hideSituationHud;
 const includeDiplomatic = options.includeDiplomatic && !state.hideEventBar;
 if ((!includeFront && !includeDiplomatic)||state.eventsOverlay===false||state.eventFrame?.opacity===0)return;
 const {aliases, anchorForCountry, introTime, introDuration} = options;
 const events = source.getUnifiedEvents({aliases, anchorForCountry});
 if (!events.length) return;
 const layout = options.layout(events);
 drawUnifiedEvents(ctx,camera,state,time,events,{
  includeFront, includeDiplomatic, introTime, introDuration, occlusions: options.occlusions,
  layout:{...layout,allSituations:layout.allSituations??events},
  resolveCountryPoint:ids=>ids?.map(anchorForCountry).find(Boolean),
 });
}

/** Draws all active unified events (diplomatic + frontline) with copperplate markers and title+subtext boxes. */
export function drawUnifiedEvents(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null,
  camera: Camera,
  state: MapState,
  videoTime: number,
  events: readonly (UnifiedBattleEvent | BattleChronicleEvent | ScenarioSituation)[],
  opts?: {
    includeFront?: boolean;
    includeDiplomatic?: boolean;
    layout?: SolveWorldPoseOptions;
    occlusions?: readonly CaptionOcclusion[];
    introTime?: number;
    introDuration?: number;
    rw?: number;
    rh?: number;
    resolveCountryPoint?: (countries?: readonly string[]) => Point | undefined;
  }
) {
  if (!events?.length) return;
  const pass=state.eventFrame??new EventFrame('runtime',state);
  if(!pass.opacity||pass.source!=='runtime')return;
  const rw = opts?.rw ?? state.width ?? 1280;
  const rh = opts?.rh ?? state.height ?? 720;
  if (!rw || !rh) return;

  const introDuration = opts?.introDuration ?? 6.8;
  const introTime = opts?.introTime ?? introDuration;
  const introFade = introTime >= introDuration
    ? 1
    : introTime <= introDuration - 1.2
      ? 0
      : ease((introTime - (introDuration - 1.2)) / 1.2);
  if (introFade <= 0.01) return;

  const fallbackCenter = (() => {
    const b = opts?.layout?.fallbackBounds ?? opts?.layout?.sceneBounds;
    return b && b.length >= 4 ? [(b[0] + b[2]) * 0.5, (b[1] + b[3]) * 0.5] as Point : undefined;
  })();

  const schedule = mapMarkerSchedule(events, {
    orders: opts?.layout?.orders,
    fallbackPoint: fallbackCenter,
    resolveCountryPoint: opts?.resolveCountryPoint,
  });
  const isVisibleSource = (event: UnifiedBattleEvent) =>
    event.source === 'front' ? opts?.includeFront !== false : opts?.includeDiplomatic !== false;
  const active = activeMapMarkersAt(videoTime, schedule).filter(({event}) => isVisibleSource(event));
  if (!active.length) return;

  const boxStyle = resolveEventBoxStyle(state, opts?.layout?.boxStyle);
  const sceneBounds = opts?.layout?.sceneBounds ?? opts?.layout?.fallbackBounds;
  const defaultWorldM = opts?.layout?.worldMeterPerDesignPx ?? computeTheaterMeterPerDesignPx(sceneBounds, opts?.layout?.fallbackBounds);

  const captions: MapCaption[] = [];
  const captionByEvent = new Map<UnifiedBattleEvent, MapCaption>();
  for (const [event, start] of schedule) {
    if (!event.title.trim() || !isVisibleSource(event)) continue;
    const duration = event.duration;
    const cap: MapCaption = {
      id: event.id,
      time: start,
      duration,
      title: event.title,
      text: event.subtext ?? event.title,
      ...(event.subtext ? { subtext: event.subtext } : {}),
      point: event.point,
      side: event.side,
      ...(event.orderId ? { orderId: event.orderId } : {}),
      ...(event.scale !== undefined ? { scale: event.scale } : {}),
      ...(event.angle !== undefined ? { angle: event.angle } : {}),
      ...(event.curvature !== undefined ? { curvature: event.curvature } : {}),
      captionEnd: start + duration,
    };
    captions.push(cap);
    captionByEvent.set(event, cap);
  }

  const eventIds = new Set(events.map(event => event.id));
  const extraSituations = (opts?.layout?.allSituations ?? []).filter(s => !eventIds.has(s.id));
  const layout: SolveWorldPoseOptions = {
    ...opts?.layout,
    boxStyle,
    worldMeterPerDesignPx: defaultWorldM,
    allSituations: [...captions, ...extraSituations],
  };
  const viewport = {camera, view: state, width: rw, height: rh, occlusions: opts?.occlusions ?? []};

  const constraints=adaptLayout(layout);
  for(const moment of active){
    const ev=moment.event,caption=captionByEvent.get(ev);
    if(!caption)continue;
    const style=MAP_MARKER_STYLES[ev.marker]??MAP_MARKER_STYLES.front;
    presentEvent(ctx,pass,'runtime',viewport,{
      id:ev.source+':'+ev.id,occurrence:ev.time,kind:ev.marker,style:'caption',anchor:ev.point,
      side:ev.side==='red'?-1:ev.side==='blue'?1:0,accent:sideAccent(ev.side)??style.accent,
      routes:ctx&&ev.marker==='war_decl'
        ?declarationRoutes(ev as BattleChronicleEvent,!!state.globeFrame).map(declarationRoutePoints):undefined,
      caption,layout:constraints,moment,gain:introFade,
    });
  }
}

export {drawUnifiedEvents as drawMapMarkers};
