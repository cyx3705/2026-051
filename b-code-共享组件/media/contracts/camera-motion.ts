import type {Camera} from '../src/engine-types.js';

// Ramp velocity at either end of a pan and cruise through the middle.
// Integrating the cosine ramp gives zero acceleration at both joins.
function panProgress(t:number){
 const ramp=.25;
 if(t>1-ramp)return 1-panProgress(1-t);
 if(t>=ramp)return (t-ramp/2)/(1-ramp);
 return (t-ramp*Math.sin(Math.PI*t/ramp)/Math.PI)/(2*(1-ramp));
}
export function fly(from:Camera,to:Camera,t:number,pullback=0){
 if(t<=0)return from;
 if(t>=1)return to;
 const u=panProgress(t);
 // Keep the pan path independent of the small, symmetric change in zoom.
 // Scale is metres per pixel, so a 6% drop in magnification divides by .94.
 const scale=from.scale+(to.scale-from.scale)*u;
 const k=from.scale===to.scale?u:u*(from.scale+scale)/(from.scale+to.scale);
 const zoom=1-pullback*Math.sin(Math.PI*t)**2;
 return {x:from.x+(to.x-from.x)*k,y:from.y+(to.y-from.y)*k,scale:scale/zoom};
}
