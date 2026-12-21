import {fieldRender} from '../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';
import {mapStyles,normalizeTone,type MapStyle} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/map-style.js';

import type {FieldBlend} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/field-blend.js';

export const mapBackground='#1b3340';
export function printBlend(state:Parameters<typeof printStyleId>[0],blend:FieldBlend){
  if(!printStyleId(state))return blend;
  const tint=state.mapStyle==='atlas'?.78:state.mapStyle==='etching'?.56:.38;
  return fieldRender.composition.printBlend(blend,tint,.82);
}
export function solidBorderInk(state:{mapStyle?:string;layer?:string;resistanceOverlay?:boolean}){
  return state.mapStyle==='etching'&&state.layer==='background'&&!state.resistanceOverlay;
}

export function printStyleId(state:{mapStyle?:MapStyle;layer?:string;resistanceOverlay?:boolean}){
  if(!state?.mapStyle||state.resistanceOverlay||state.layer!=='background')return 0;
  return Math.max(0,mapStyles.indexOf(state.mapStyle));
}

// The two controls multiply the palette after all map layers have been composited.
// The same sRGB filter applies to the isolated viewport and to flattened frames.
export function mapFilter(state:Parameters<typeof printStyleId>[0]&{saturation?:number;contrast?:number}){
  const copper=printStyleId(state)===2;
  return fieldRender.composition.filter(normalizeTone(state.saturation),normalizeTone(state.contrast),
    copper?1.28:1,copper?1.15:1);
}


// Fixed log scale shared by the GDP legend and both rendering passes.
export const economyStops = [
  {density:1_000_000,   color:'#00688E'},
  {density:15_000_000,  color:'#FFCA26'},
  {density:225_000_000, color:'#B80031'},
] as const;
