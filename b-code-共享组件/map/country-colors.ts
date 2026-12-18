import type {MapState} from '../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';
import {admitted,controlled} from './polity-style.js';

// Resolve after frame modifiers. A mode can supply its selection or overrides
// after the atlas has already prepared the dated mesh.
export function visiblePolitySubdivision(state:Partial<MapState>){
 const field=state.politySubdivision;
 if(!field||field.literalInk)return field;
 const id=field.owner;
 if(state.externalTerritories||state.highlightCountry===id||state.countryOverrides?.[id]||
    (!state.maskSelected&&(state.preselectRed?.includes(id)||state.preselectBlue?.includes(id))))return;
 return field;
}

// Ownership edits and a highlighted country change the atlas pigment, not the
// light on the ground. Only independent thematic and selection passes own RGB.
export function polityFillComposite(state:Partial<MapState>,selection:boolean,overrides:boolean){
 const polity=state.regionFill||state.highlightCountry||state.countryPaintMap;
 const separate=state.politySubdivision?.literalInk||state.coloredBorders||state.externalTerritories||state.resistanceOverlay||
  state.territoryMap||state.referenceMap||selection||overrides;
 return polity&&!separate?'color':'source-over';
}

const usa='United States of America';

// The US subdivision palette supplies its own coverage. Preserve the
// original fallback for unpartitioned US geometry as well.
export function countryFillAlpha(id:string){
 return id===usa ? .55 : .86;
}

// Keep the stable hue. Mix in neutral grey at fixed midtone so broad
// country washes stay muted without changing their coverage.
export function countryRGB(id:string):number[]{
 // Undivided geometry, including reassigned land, uses the atlas base hue.
 if(id===usa)return [...controlled.rgb];
 const hue=Array.from(id).reduce((n,c)=>(n*31+c.charCodeAt(0))>>>0,0)%360/60;
 const chroma=132,x=chroma*(1-Math.abs(hue%2-1));
 const rgb=hue<1?[chroma,x,0]:hue<2?[x,chroma,0]:hue<3?[0,chroma,x]:hue<4?[0,x,chroma]:hue<5?[x,0,chroma]:[chroma,0,x];
 return rgb.map(v=>Math.round(57+v));
}

// Scale all three channels together after lighting. Coverage and line widths stay independent.
export const nationalBorderBrightness = 0.85;

export const adminBorderGLSL = `
 float adminBorderWeight(float sizeRatio){
  return mix(.84,.94,sizeRatio);
 }
 vec3 adminBorderPigment(vec3 ink,float sizeRatio,float outerEdge){
  bool blue=ink.b>max(ink.r,ink.g)*1.22;
  vec3 pigment=ink*mix(blue?.46:.68,.56,sizeRatio);
  return blue&&sizeRatio<.55?mix(pigment,vec3(.73,.86,1.),outerEdge*.62):pigment;
 }
 // Match stroke lightness by shading the owner's hue toward black or white.
 vec3 matchBorderLightness(vec3 fill,vec3 reference,float sizeRatio,float outerEdge){
  const vec3 luma=vec3(.2126,.7152,.0722);
  if(all(lessThan(abs(fill-reference),vec3(.5/255.))))return adminBorderPigment(fill,sizeRatio,outerEdge);
  float target=dot(adminBorderPigment(reference,sizeRatio,outerEdge),luma);
  float source=dot(fill,luma);
  float scale=min(target/max(source,1e-6),(1.-target)/max(1.-source,1e-6));
  return target+(fill-source)*scale;
 }
 vec3 atlasBorderPigment(vec3 fill,float sizeRatio,float outerEdge,float nationalShare){
  // The US frontier uses the base polity ink, not the state subdivision.
  const vec3 stateInk=vec3(${admitted.rgb.join(',')})/255.;
  const vec3 nationalInk=vec3(${controlled.rgb.join(',')})/255.;
  if(nationalShare<=0.)return matchBorderLightness(fill,stateInk,sizeRatio,outerEdge);
  vec3 frontier=matchBorderLightness(fill,nationalInk,sizeRatio,outerEdge);
  if(nationalShare>=1.)return frontier;
  return mix(matchBorderLightness(fill,stateInk,sizeRatio,outerEdge),frontier,nationalShare);
 }`;

// Shared by precise strokes and the interactive distance field. Keep the
// opacity adjustment on premultiplied coverage so it cannot change the hue.
export const borderWidthScale = 1.16;
const borderOpacityScale = .80;
export const neutralNationalWidth = 2.5 * borderWidthScale;

export const neutralNationalStrokeGLSL = `
 vec3 neutralNationalCoverage(float distance,float halfWidth,float aa){
  vec3 radii=halfWidth*vec3(1.,.8,.36);
  vec3 feather=aa*vec3(3.6,1.,1.);
  return clamp(.5+(radii-distance)/feather,0.,1.)
        -clamp(.5-(radii+distance)/feather,0.,1.);
 }`;

export const neutralBorderGLSL = `
 const vec3 neutralAdminInk=vec3(.08,.15,.14);
 // Preserve thin strokes and premultiplied hue while bounding dense edges.
 vec4 translucentBorder(vec4 stroke){
  return ${borderOpacityScale}*stroke/(1.+.22*stroke.a);
 }
 vec4 paintNeutralBorders(vec3 coverage,float admin,GlobeHit g){
  vec3 a=coverage*vec3(.24,.85,.95);
  a.xy*=1.-a.z;
  a.x*=1.-coverage.y*.85;
  vec3 c0=vec3(.06,.13,.12),c1=neutralAdminInk,c2=vec3(.99,.93,.76);
  if(uGlobeMode==1){
   c0=globeShadeOverlay(c0,g,.24);
   c1=globeShadeOverlay(c1,g,.24);
   c2=globeShadeOverlay(c2,g,.24);
  }
  // Thin national lines share the admin coverage channel. Their blue-only
  // marker is distinct from a full stroke, whose red halo surrounds the core.
  if(coverage.r==0. && coverage.g==0.){
   float marked=min(coverage.b,admin);
   return vec4(c1*(admin-(1.-${nationalBorderBrightness})*marked),admin);
  }
  float nationalAlpha=a.x+a.y+a.z;
  float adminAlpha=admin*(1.-nationalAlpha);
  vec3 national=(c0*a.x+c1*a.y+c2*a.z)*${nationalBorderBrightness};
  return vec4(national+c1*adminAlpha,nationalAlpha+adminAlpha);
 }`;
