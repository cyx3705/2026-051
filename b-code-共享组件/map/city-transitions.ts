import type { CityTier } from './city-label-layout.js';
import type { CityStamp } from './city-surface.js';
import type { StillFrameConfig } from '../../../2026-052-NomosCore/b-code-图引擎/contracts/index.js';

export type VideoFrameTime = StillFrameConfig['videoFrame'];
export type PlacedCity = CityStamp & { place: string; label: string; tier: CityTier; historicalName?: string; predecessor?: string };

export const labelFadeMs = 320;
function smooth(t: number) {
  return t * t * (3 - 2 * t);
}

export type LabelOpacity = {
  alpha: number;
  target: number;
  from: number;
  since: number;
  duration: number;
};

type Track = LabelOpacity & { stamp: PlacedCity; next?: PlacedCity };

export function advanceLabel(row:LabelOpacity,now:number){
  const elapsed=Math.max(0,now-row.since);
  row.alpha=elapsed>=row.duration?row.target:
    row.from+(row.target-row.from)*smooth(elapsed/row.duration);
}

export function fadeLabel(row:LabelOpacity,target:number,now:number,duration=labelFadeMs){
  if(target===row.target)return;
  const sameDirection=(target-row.alpha)*(row.target-row.alpha)>0;
  // A continuously changing scale updates the destination without restarting
  // a full transition. Reversing starts from the current visible opacity.
  row.duration=sameDirection
    ? Math.max(duration*Math.abs(target-row.alpha),Math.min(duration,row.duration-Math.max(0,now-row.since)))
    : duration;
  row.since=now;
  row.from=row.alpha;
  row.target=target;
}

export function resetsLabelClock(last:VideoFrameTime,frame:NonNullable<VideoFrameTime>){
  return !last||frame.fps!==last.fps||(frame.index!==last.index&&frame.index!==last.index+1);
}

/** Only glyphs and geographical anchors persist. Project the outgoing labels
 * with this frame's camera, even while the city catalogue is being replaced. */
export class CityTransitions {
  private tracks = new Map<string, Track>();
  private byName = new Map<string, PlacedCity | null>();
  private previous?: VideoFrameTime;
  moving = false;
  get visible() { return this.tracks.size > 0; }

  // An outgoing label has already lost its slot, even if it is still fading.
  retained(place: string) { return this.tracks.get(place)?.next?.tier; }

  // Some annual sources put the same place a few hundred metres apart.
  // Reuse only a unique name within one pixel, and never move the new anchor.
  predecessor(place: string, name: string, x: number, y: number, scale: number) {
    if (this.tracks.has(place)) return;
    const prior = this.byName.get(name);
    if (prior && Math.hypot(x - prior.x, y - prior.y) <= Math.min(500, scale)) return prior.place;
  }

  shows(stamp: PlacedCity) {
    const row = this.tracks.get(stamp.place);
    return row && row.stamp.label === stamp.label && row.alpha > .005;
  }

  // A still image never advances this clock. A new video slice, a backwards
  // seek or a skipped frame starts from the requested layout, fully settled.
  begin(frame: NonNullable<VideoFrameTime>) {
    const last = this.previous;
    this.previous = { ...frame };
    const reset=resetsLabelClock(last,frame);
    if (reset) this.clear();
    return reset;
  }

  clear() {
    this.tracks.clear();
    this.byName.clear();
    this.moving = false;
  }

  sample(wanted: Iterable<PlacedCity>, now: number, settled = false) {
    this.byName.clear();
    for (const row of this.tracks.values()) row.next = undefined;
    for (const stamp of wanted) {
      const name = stamp.historicalName;
      if (name) this.byName.set(name, this.byName.has(name) ? null : stamp);
      let row = this.tracks.get(stamp.place);
      if (!row && stamp.predecessor) {
        const prior = this.tracks.get(stamp.predecessor);
        if (prior && !prior.next) {
          this.tracks.delete(stamp.predecessor);
          this.tracks.set(stamp.place, row = prior);
        }
      }
      if (!row) {
        const alpha = settled ? stamp.alpha : 0;
        row = { stamp, alpha, from: alpha, target: alpha, since: now, duration: 0 };
        this.tracks.set(stamp.place, row);
      }
      row.next = stamp;
    }
    const result: CityStamp[] = [];
    this.moving = false;
    for (const [place, row] of this.tracks) {
      const { next } = row;
      advanceLabel(row,now);

      // Two different names or marker tiers at one point must never be
      // printed on top of each other. Hand off at zero ink.
      const replacing = next && row.stamp.label !== next.label;
      if (next && (!replacing || row.alpha === 0)) row.stamp = next;
      const target = next && row.stamp === next ? next.alpha : 0;
      fadeLabel(row,target,now,replacing?labelFadeMs/2:labelFadeMs);
      if (!next && !row.alpha) {
        this.tracks.delete(place);
        continue;
      }
      this.moving ||= row.alpha !== target || row.stamp !== next;
      if (row.alpha > 0) {
        const { x, y, sprite } = row.stamp;
        result.push({ x, y, sprite, alpha: row.alpha });
      }
    }
    return result;
  }
}
