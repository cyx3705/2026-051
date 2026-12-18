import {easeEventFade as ease} from './event-ink.js';

export interface EventMoment {
 elapsed:number;remaining:number;duration:number;
 alpha:number;enterT:number;animT:number;exitT:number;
 phase:'in'|'hold'|'out';
}
const clamp01=(x:number)=>Math.max(0,Math.min(1,x));
const cubic=(x:number)=>{const t=clamp01(x);return t*t*(3-2*t);};
export const MAP_MARKER_FADE_IN_SEC = 0.55;
export const MAP_MARKER_FADE_OUT_SEC = 0.68;


// Sources retain their clocks. Never infer an animation's age from wall
// time or from the last draw. A restored frame has the same phase.
export function eventMoment(videoTime:number,start:number,dur:number,profile:'badge'|'pin'='badge'):EventMoment|undefined{
 if(!Number.isFinite(videoTime)||!Number.isFinite(start)||!Number.isFinite(dur)||dur<=0)return;
 if(profile==='pin'){
  const elapsed=videoTime-start,remaining=dur-elapsed;
  if(elapsed<0||remaining<=0)return;
  const animT=clamp01(elapsed/Math.min(1.34,dur*.76));
  const enterT=cubic(animT/.32),exitT=cubic(remaining/Math.min(.32,dur*.22));
  return {elapsed,remaining,duration:dur,animT,enterT,exitT,alpha:enterT*exitT,
   phase:enterT<1?'in':exitT<1?'out':'hold'};
 }
 const elapsed = videoTime - start;
 const remaining = dur - elapsed;
 if (elapsed < -1e-6 || remaining <= 1e-6) return;
 const inSec = Math.min(MAP_MARKER_FADE_IN_SEC, dur * 0.24);
 const outSec = Math.min(MAP_MARKER_FADE_OUT_SEC, dur * 0.30);
 const fadeIn = start <= 1e-4 ? 1 : ease(inSec > 1e-4 ? elapsed / inSec : 1);
 const fadeOut = ease(outSec > 1e-4 ? remaining / outSec : 1);
 const alpha = clamp01(Math.min(fadeIn, fadeOut));
 if (alpha <= 0.004) return;
 const enterT = clamp01(elapsed / 0.65);
 const animSec = dur - outSec;
 const animT = clamp01(elapsed / Math.max(0.4, animSec));
 const exitT = clamp01(remaining / Math.max(0.05, outSec));
 return {elapsed:Math.max(0,elapsed),remaining,duration:dur,alpha,enterT,animT,exitT,
  phase:elapsed<inSec&&start>1e-4?'in':remaining<outSec?'out':'hold'};
}

export function scheduleEventWindows<T extends {time:number;duration:number}>(events:readonly T[],gap:number){
 const starts=new Map<T,number>();
 let end=-Infinity;
 for(const event of [...events].sort((a,b)=>a.time-b.time)){
  const start=Math.max(event.time,end+gap);
  starts.set(event,start);end=start+event.duration;
 }
 return starts;
}
