import {mapStyles,normalizeTone,type MapStyle} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/map-style.js';

import type {FieldBlend} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/field-blend.js';

export const mapBackground='#1b3340';
export function printBlend(state:Parameters<typeof printStyleId>[0],blend:FieldBlend){
  if(!printStyleId(state))return blend;
  const tint=state.mapStyle==='atlas'?.78:state.mapStyle==='etching'?.56:.38;
  return {...blend,regionFill:blend.regionFill*tint,water:blend.water*.82};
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
  const saturation=normalizeTone(state.saturation)*(copper?1.28:1);
  const contrast=normalizeTone(state.contrast)*(copper?1.15:1);
  return saturation===1&&contrast===1?'none':`saturate(${saturation}) contrast(${contrast})`;
}


// Fixed log scale shared by the GDP legend and both rendering passes.
export const economyStops = [
  {density:1_000_000,   color:'#00688E'},
  {density:15_000_000,  color:'#FFCA26'},
  {density:225_000_000, color:'#B80031'},
] as const;

const [low, middle, high] = economyStops;
const gdpLog = (density:number) => Math.log2(1+density/low.density).toFixed(8);

const glslColor = (hex:string) =>
  'vec3('+[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16).toFixed(1)).join(',')+')/255.0';

// Reuse the coast distance, relief and joint field colour before photographic
// lighting. Distance bands are in km and contours use the displayed elevation.
export const printPaletteGLSL=`
// Average log intensity in the display window, so an isolated peak cannot
// colour its entire neighbourhood. Fade out before the texture boundary.
float economyContext(highp sampler2D source, vec4 grid, ivec4 rect, vec2 uv, float center) {
  if (grid.w <= 0.) return center;
  vec2 p = uv*vec2(grid.z,grid.z*.5)-grid.xy-.5;
  p.x += grid.z*round((.5*float(rect.z)-p.x)/grid.z);
  vec2 edge = min(p,vec2(rect.zw)-1.-p);
  float amount = grid.w*smoothstep(2.,5.,min(edge.x,edge.y));
  if (amount <= 0.) return center;
  ivec2 origin = ivec2(floor(p))+rect.xy;
  vec2 f = fract(p);
  float total=0., weights=0.;
  for (int j=-2;j<=3;j++) for (int i=-2;i<=3;i++) {
    vec2 delta = vec2(i,j)-f;
    float w = max(0.,1.-dot(delta,delta)/9.);
    w *= w;
    float d = texelFetch(source,origin+ivec2(i,j),0).a;
    total += w*log2(1.+max(0.,d)/${low.density.toFixed(1)});
    weights += w;
  }
  return mix(center,total/weights,amount);
}

// Density is USD2015/km². A continuous wash leaves low values close to paper.
vec4 economyPigment(float density,vec2 uv) {
  if (!(density > 0.0)) return vec4(0.);
  float q = log2(1.+density/${low.density.toFixed(1)});
  float context = economyContext(fieldWindow0,fieldGrid0,fieldRect0,uv,q);
  if (fieldGrid0.w < 1.) {
    float outer = economyContext(fieldWindow1,fieldGrid1,fieldRect1,uv,q);
    context += (1.-fieldGrid0.w)*(outer-q);
  }
  q = mix(q,context,.82);
  vec3 hue = mix(${glslColor(low.color)},${glslColor(middle.color)},
                 smoothstep(${gdpLog(low.density)},${gdpLog(middle.density)},q));
  hue = mix(hue,${glslColor(high.color)},
            smoothstep(${gdpLog(middle.density)},${gdpLog(high.density)},q));
  float weight = q*(.29+.00625*q*q+.75/(1.+q*q));
  return vec4(hue,weight);
}
// Preserve the continuous signal for night lighting and resistance.
float economyTone(float density) {
  if (!(density > 0.0)) return 0.0;
  return clamp(log(1.0+density/30000.0)/log(10001.0),0.0,1.0);
}
const vec3 etchingPaper=vec3(.985,.973,.943);
const vec3 printLuma=vec3(.2126,.7152,.0722);

// Resolve the substrate before composeSurface mixes in thematic pigments.
// At each elevation the middle landscape sample defines neutral ground.
vec3 landPalette(vec2 uv){
  vec3 source=texture(phase,vec3(uv,0.)).rgb;
  if(printStyle!=2)return source;
  float light=dot(source,printLuma);
  if(!useLandscapeField||terrainGain.y==0.)return vec3(light);
  vec3 landscape=source-texture(phase,vec3(.5,uv.y,0.)).rgb;
  return light+.45*(landscape-dot(landscape,printLuma));
}

vec3 paperMargin(){
  vec3 paper=printStyle==2?etchingPaper:
    printStyle==3?vec3(.955,.970,.938):vec3(.970,.975,.978);
  return paper*mix(.76,1.,paperLightness);
}

float engravedLine(float phase,float footprint){
  float d=abs(fract(phase+.5)-.5);
  return (1.-smoothstep(.08,.08+footprint,d))*(1.-smoothstep(.16,.48,footprint));
}

vec3 printSurface(vec3 base,float land,float h,vec2 slope,float coastKm,float shore){
  float y=dot(base,printLuma);
  vec3 chroma=base-y;
  float elevation=smoothstep(60.,2800.,h);
  float depth=smoothstep(0.,3600.,-h);
  float grade=length(slope);
  float relief=dot(slope,vec2(.73,-.68))/sqrt(.0064+grade*grade);
#ifdef NOMOS_SOLAR
  relief=0.;
#endif
  float ridge=smoothstep(.015,.23,grade);
  float shelf=max(0.,-coastKm);
  vec3 ground,water,ink;
  if(printStyle==1){
    // Pale cyan depth steps, warm highlands and a narrow slate coastline.
    ground=vec3(.945,.948,.892)+.49*chroma+.27*(y-.55);
    ground+=vec3(.04,-.025,-.057)*elevation+.15*relief-.035*ridge;
    water=mix(vec3(.82,.928,.956),vec3(.49,.742,.865),
      .12+.36*smoothstep(0.,70.,shelf)+.26*smoothstep(.01,.05,depth)+.26*smoothstep(.16,.38,depth));
    ink=vec3(.13,.35,.47);
  }else if(printStyle==2){
    float ring=(1.-smoothstep(.014,.026+fwidth(coastKm)/32.,abs(fract(shelf/32.+.5)-.5)))
      *(1.-smoothstep(25.,155.,shelf))*(1.-smoothstep(5.,14.,fwidth(coastKm)));
    float contour=engravedLine(h/500.,fwidth(h)/500.)*smoothstep(240.,620.,h);
    vec3 brown=vec3(.53,.58,.62);
    // Leave headroom for ink highlights on the same paper at every height.
    float peak=max(chroma.r,max(chroma.g,chroma.b));
    ground=etchingPaper+.65*chroma-.55*peak+.21*(y-.55);
    ground-=brown*(.24*elevation+.075*ridge+.23*contour-.19*relief);
    water=mix(vec3(.84,.868,.790),vec3(.645,.755,.710),
      .56*smoothstep(0.,220.,shelf)+.44*depth)-ring*vec3(.125,.115,.095);
    ink=vec3(.285,.226,.145);
  }else{
    // Mineral washes deepen along ridges. Leave paper visible on the summits.
    float wash=clamp(.06+.62*smoothstep(80.,1740.,h)+.43*ridge-.28*relief,0.,1.);
    ground=mix(vec3(.976,.968,.907),vec3(.145,.448,.406),wash);
    ground=mix(ground,vec3(.985,.988,.952),.78*smoothstep(2400.,4200.,h));
    ground+=.28*chroma+.17*(y-.53);
    water=mix(vec3(.835,.933,.896),vec3(.55,.79,.771),
      .38*smoothstep(0.,165.,shelf)+.62*depth);
    ink=vec3(.085,.299,.278);
  }
  // Restore more of the source landscape in darker print. Keep the coast
  // ink independent of the paper so that its hue stays stable.
  float density=1.-paperLightness;
  ground*=1.-density*(.63-.38*clamp(y,0.,1.));
  ground+=density*((printStyle==2?.20:.40)*chroma+.085*relief);
  water*=1.-density*vec3(.64,.43,.31);
  vec3 rgb=mix(water,ground,land);
  rgb=mix(rgb,ink,clamp(shore,0.,1.)*(printStyle==2?.63:.46));
  return clamp(rgb,0.,1.);
}`;
