import {cityLabelStyles,cityLabelTier} from './city-label-layout.js';
import {fieldPrecision} from '../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';
import {EARTH_R,type GlobeCamera,globeFrustumPlanes,globePoseKey,lonLatToUnit,mercatorToLonLat,projectUnit,type GlobeFrame,type Vec3} from '../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';
import {wrapShift} from '../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';
import {riverNamesEnabled,riverThreshold,type RiverChain,type RiverHandoff} from '../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';
import type {Camera,MapState} from '../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';

type Rect={x:number;y:number;w:number;h:number};
export interface LabelBox extends Rect {
  city?:Point&{capital?:boolean;provincial?:boolean};
  draped?:boolean;
  major?:boolean;
  parts?:Rect[];
  intersects?:(x:number,y:number,halfWidth:number,halfHeight:number)=>boolean;
}
type Point={x:number;y:number};
type Sample=Point&{s:number;metres:number};
export type Curve={name:string;line:Sample[];length:number;span:number;rank:number;total:number;anchorMetres:number;extent:number;bank:number;prominence:number};
const clamp=(n:number)=>Math.min(1,Math.max(0,n));
const fade=(t:number)=>{const x=clamp(t);return x*x*(3-2*x);};

// Clip even when both vertices are outside, so zooming into a single long
// segment still yields its actual visible length.
function clip(a:Point,b:Point,w:number,h:number,pad=0){
  if((a.x< -pad&&b.x< -pad)||(a.x>w+pad&&b.x>w+pad)||
     (a.y< -pad&&b.y< -pad)||(a.y>h+pad&&b.y>h+pad))return;
  const dx=b.x-a.x,dy=b.y-a.y;
  if(a.x>=-pad&&b.x>=-pad&&a.x<=w+pad&&b.x<=w+pad&&
     a.y>=-pad&&b.y>=-pad&&a.y<=h+pad&&b.y<=h+pad)
    return {ax:a.x,ay:a.y,bx:a.x+dx,by:a.y+dy,from:0,to:1};
  let from=0,to=1;
  function bound(p:number,d:number,limit:number){
    if(!d)return p>=-pad&&p<=limit+pad;
    const lo=(-pad-p)/d,hi=(limit+pad-p)/d;
    from=Math.max(from,Math.min(lo,hi));
    to=Math.min(to,Math.max(lo,hi));
    return from<to;
  }
  if(!bound(a.x,dx,w)||!bound(a.y,dy,h))return;
  return {ax:a.x+dx*from,ay:a.y+dy*from,bx:a.x+dx*to,by:a.y+dy*to,from,to};
}

// Measure before camera clipping and pixel thinning. The same anchor can
// then be recovered by any renderer, including out-of-order frame requests.
const distances=new WeakMap<number[],Float64Array>();
function sourceDistances(p:number[]){
  let arc=distances.get(p);
  if(!arc){
    arc=new Float64Array(p.length/3);
    for(let i=3;i<p.length;i+=3)
      arc[i/3]=arc[i/3-1]+Math.hypot(p[i]-p[i-3],p[i+1]-p[i-2]);
    distances.set(p,arc);
  }
  return arc;
}

// Choose a gently curved section near the original midpoint. Measure
// straightness along the source geometry, before camera and visibility cuts.
const anchorCache=new WeakMap<RiverChain,number>();
function sourceAnchor(chain:RiverChain,arc:Float64Array){
  const cached=anchorCache.get(chain);
  if(cached!==undefined)return cached;
  const {points,labelRange}=chain;
  const [first,last]=labelRange??[0,arc.length-1];
  const start=arc[first],span=arc[last]-start;
  if(!span)return start;
  function pointAt(m:number){
    let lo=0,hi=arc.length-1;
    while(hi-lo>1){
      const mid=(lo+hi)>>1;
      if(arc[mid]<m)lo=mid;else hi=mid;
    }
    const f=(m-arc[lo])/(arc[hi]-arc[lo]||1);
    const i=lo*3;
    return {x:points[i]+f*(points[i+3]-points[i]),y:points[i+1]+f*(points[i+4]-points[i+1])};
  }
  let chosen=start+span/2,best=-Infinity;
  for(let i=-10;i<=10;i++){
    const m=start+span*(.5+i/40);
    let score=-.01*Math.abs(i);
    for(const radius of [Math.abs(span)/24,Math.abs(span)/8]){
      const a=pointAt(m-radius),b=pointAt(m+radius);
      score+=Math.hypot(a.x-b.x,a.y-b.y)/(2*radius);
    }
    if(score>best){chosen=m;best=score;}
  }
  anchorCache.set(chain,chosen);
  return chosen;
}

// A chain owns immutable Mercator triples. Tile eviction or joining creates
// a different array, so cached geometry cannot leak into a changed reach.
type Shape={center:Vec3;radius:number;units?:Vec3[];factors?:Float64Array};
const shapes=new WeakMap<number[],Shape>();
function unitPoint(x:number,y:number){
  const {lon,lat}=mercatorToLonLat(x,y);
  return lonLatToUnit(lon,lat);
}
function riverView(frame:GlobeFrame,unit:number){
  const {E,N,U,cF,camEcefU,width,height,fovX,fovY,shiftX=0}=frame;
  const forward=(i:number)=>cF[0]*E[i]+cF[1]*N[i]+cF[2]*U[i];
  const x=forward(0),y=forward(1),z=forward(2);
  const origin=x*camEcefU[0]+y*camEcefU[1]+z*camEcefU[2];
  // For two visible points inside a sphere, screen separation on each
  // axis is bounded by diameter * focal length * hypot(1,slope) / near depth.
  const reach=Math.hypot(width/fovX*Math.hypot(1,fovX+Math.abs(shiftX)),
    height/fovY*Math.hypot(1,fovY))/(72*unit);
  return {planes:globeFrustumPlanes(frame,52*unit),x,y,z,origin,reach};
}
function visibleShape({points,west,east,south,north}:RiverChain,view:ReturnType<typeof riverView>){
  let shape=shapes.get(points);
  if(!shape){
    // Bound the whole Mercator box using the largest local scale along
    // any segment (the latitude nearest the equator).
    const nearY=Math.max(0,south,-north);
    shape={center:unitPoint((west+east)/2,(south+north)/2),
      radius:Math.hypot(east-west,north-south)/(2*EARTH_R*Math.cosh(nearY/EARTH_R))+1e-8};
    shapes.set(points,shape);
  }
  const [x,y,z]=shape.center;
  const depth=x*view.x+y*view.y+z*view.z-view.origin;
  if(depth-shape.radius>shape.radius*view.reach)return;
  for(const plane of view.planes){
    if(x*plane[0]+y*plane[1]+z*plane[2]+plane[3]<-shape.radius)return;
  }
  shape.units??=new Array<Vec3>(points.length/3);
  shape.factors??=new Float64Array(points.length/3);
  return shape;
}

// Repaints for terrain tiles, city fades and print palettes share a projection.
const projected=new WeakMap<RiverChain[],{key:string;curves:Curve[]}>();
type ProjectionState=Pick<MapState,'width'|'height'|'displayQuality'>&{globe?:GlobeCamera};
// Core and the hot-loaded presentation may have different constructors.
// A full globe frame carries its own basis. Keep the point-by-point path
// for custom projectors that supply only projectMercator.
export function hasGlobeBasis(globe:GlobeCamera|undefined,frame:GlobeFrame){
  return !!frame.camEcefU && !!frame.cF && typeof globe?.frame==='function';
}
export function projectionKey(camera:Camera,state:ProjectionState,frame:GlobeFrame|null,unit:number){
  return [frame?.width??state.width,state.height,frame?.scale??camera.scale,
    fieldPrecision(camera,state,frame).projectedMetres,unit,frame?globePoseKey(frame):[camera.x,camera.y]].join('/');
}
export function cachedProjection(chains:RiverChain[],key:string){
  const entry=projected.get(chains);
  return entry?.key===key?entry.curves:undefined;
}
export function cacheProjection(chains:RiverChain[],key:string,curves:Curve[]){
  projected.set(chains,{key,curves});
}
export function compareCurves(a:Curve,b:Curve){
  return b.rank-a.rank||b.total-a.total||(a.name<b.name?-1:a.name>b.name?1:0)||a.line[0].metres-b.line[0].metres;
}
export function minimumRiverSpan(scale:number,unit:number,frame:GlobeFrame|null){
  return 72*unit*scale*(frame?.pitch?0.2:0.75);
}
export function visibleCurves(chains:RiverChain[],camera:Camera,state:ProjectionState,frame:GlobeFrame|null,unit:number){
  const width=frame?.width??state.width,height=state.height;
  const scale=frame?.scale??camera.scale;
  const precision=fieldPrecision(camera,state,frame).projectedMetres;
  const key=projectionKey(camera,state,frame,unit);
  const cached=cachedProjection(chains,key);
  if(cached)return cached;
  const minimum=72*unit;
  const minSpan=minimumRiverSpan(scale,unit,frame);
  const result:Curve[]=[];
  const view=frame&&hasGlobeBasis(state.globe,frame)&&frame.height===height?riverView(frame,unit):null;
  const step=2**Math.floor(Math.log2(scale));
  for(const chain of chains){
    const {points:p,name,west,east,south,north}=chain;
    const shift=frame?0:wrapShift((west+east)/2,camera.x);
    if(!frame&&(east+shift<camera.x-width*scale/2||west+shift>camera.x+width*scale/2||
      north<camera.y-height*scale/2||south>camera.y+height*scale/2))continue;
    if(Math.hypot(east-west,north-south)<minSpan)continue;
    const shape=view?visibleShape(chain,view):null;
    if(view&&!shape)continue;
    const arc=sourceDistances(p),total=arc.at(-1);
    let line:Sample[]=[],length=0,rank=0;
    let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity;
    const finish=()=>{
      const span=Math.hypot(x1-x0,y1-y0);
      if(x1>=x0&&span>=minimum&&length>=minimum){
        // Rank is a ground distance with a boost for wide channels. Let
        // minor tributaries earn space as the camera moves closer.
        const groundPixel=precision*unit/Math.cosh((south+north)/(2*EARTH_R));
        const prominence=fade((rank/groundPixel-80)/260);
        // The later label fit can only increase this minimum.
        if(span>(72+52*(1-prominence))*unit){
          const anchorMetres=sourceAnchor(chain,arc);
          if(line[0].metres<=anchorMetres&&anchorMetres<=line.at(-1).metres){
            const [first,last]=chain.labelRange??[0,arc.length-1];
            const bank=first>last?-1:1;
            const extent=Math.abs(arc[last]-arc[first]);
            result.push({name,line,length,span,rank,total,anchorMetres,extent,bank,prominence});
          }
        }
      }
      line=[];length=rank=0;x0=y0=Infinity;x1=y1=-Infinity;
    };
    let last:Point|undefined;
    // The original centreline can have hundreds of subpixel vertices per
    // label. Thin them before the spherical projection, preserving rank gaps.
    const eligibleAt=(i:number)=>p[i+2]>=382500||p[i+2]>=.85*riverThreshold(precision/
      (shape?(shape.factors[i/3]||=Math.cosh(p[i+1]/EARTH_R)):Math.cosh(p[i+1]/EARTH_R)));
    let prevX=Infinity,prevY=Infinity,prevMetres=0;
    for(let i=0;i<p.length;i+=3){
      const x=p[i]+shift,y=p[i+1];
      const eligible=i===0||eligibleAt(i);
      if(!eligible){
        if(line.length)finish();
        last=undefined;
        if(i+3===p.length||!eligibleAt(i+3))continue;
      }else if(i+3<p.length&&Math.abs(x-prevX)<step&&Math.abs(y-prevY)<step)continue;
      const startMetres=prevMetres;
      prevMetres=arc[i/3];
      prevX=x;prevY=y;
      const next=shape?projectUnit(shape.units[i/3]??=unitPoint(x,y),frame):
        frame?state.globe.projectMercator(x,y,frame):
        {x:width/2+(x-camera.x)/scale,y:height/2+(camera.y-y)/scale,visible:true,limb:1};
      const point=next.visible&&next.limb>.18?next:undefined;
      // Preserve nearby bends across the edge, but only count the on-screen
      // part towards prominence and the minimum label span.
      const actual=last&&point?clip(last,point,width,height):undefined;
      const edge=actual?.from===0&&actual.to===1?actual:
        last&&point?clip(last,point,width,height,52*unit):undefined;
      last=point;
      if(!edge){if(line.length)finish();continue;}
      const {ax,ay,bx,by}=edge,tail=line.at(-1);
      if(tail&&Math.hypot(ax-tail.x,ay-tail.y)>.01)finish();
      const metres=prevMetres-startMetres;
      if(!line.length)line.push({x:ax,y:ay,s:0,metres:startMetres+metres*edge.from});
      length+=Math.hypot(bx-ax,by-ay);
      line.push({x:bx,y:by,s:length,metres:startMetres+metres*edge.to});
      if(actual){
        x0=Math.min(x0,actual.ax,actual.bx);x1=Math.max(x1,actual.ax,actual.bx);
        y0=Math.min(y0,actual.ay,actual.by);y1=Math.max(y1,actual.ay,actual.by);
        rank=Math.max(rank,p[i+2]);
      }
    }
    if(line.length)finish();
  }
  // Hydrological importance wins over accidental changes in clipped length.
  // Stable tie-breakers prevent equal-ranked tributaries swapping every frame.
  result.sort(compareCurves);
  cacheProjection(chains,key,result);
  return result;
}

function sample(line:Sample[],s:number){
  let lo=0,hi=line.length-1;
  while(hi-lo>1){
    const mid=(lo+hi)>>1;
    if(line[mid].s<s)lo=mid;else hi=mid;
  }
  const a=line[lo],b=line[hi],t=clamp((s-a.s)/(b.s-a.s||1));
  return {x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t};
}

// Smooth small meanders before measuring the typesetting baseline. Keep the
// source distances so a change in glyph size cannot move the anchor downstream.
const baselines=new WeakMap<Curve,{size:number;path:Curve}>();
function baseline(curve:Curve,size:number):Curve{
  const cached=baselines.get(curve);
  if(cached?.size===size)return cached.path;
  const line:Sample[]=[];
  // The four positions move monotonically along the same reach. Retain
  // the lower-bound cursors instead of binary-searching at every vertex.
  const cursors=[1,1,1,1],points=curve.line;
  function at(k:number,s:number){
    let hi=cursors[k];
    while(hi<points.length-1&&points[hi].s<s)hi++;
    while(hi>1&&points[hi-1].s>=s)hi--;
    cursors[k]=hi;
    const a=points[hi-1],b=points[hi],t=clamp((s-a.s)/(b.s-a.s||1));
    return {x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t};
  }
  let length=0;
  for(const p of curve.line){
    const radius=Math.min(size*.85,p.s,curve.length-p.s);
    const a=at(0,p.s-radius),b=at(1,p.s+radius);
    const c=at(2,p.s-radius*.5),d=at(3,p.s+radius*.5);
    const x=(a.x+b.x+2*(c.x+d.x)+3*p.x)/9;
    const y=(a.y+b.y+2*(c.y+d.y)+3*p.y)/9;
    const last=line.at(-1);
    if(last)length+=Math.hypot(x-last.x,y-last.y);
    line.push({x,y,s:length,metres:p.metres});
  }
  const path={...curve,line,length};
  baselines.set(curve,{size,path});
  return path;
}

const graphemes=new Intl.Segmenter(undefined,{granularity:'grapheme'});
const words=new Map<string,string[]>();
// Canvas text hinting can snap each rotated glyph to a different whole
// pixel. Measure once at 4x and filter to a fixed transparent 16px glyph.
// Export can then translate, scale and rotate it with subpixel precision.
const glyphSize=16,oversample=4,referenceSize=glyphSize*oversample;
const glyphImages=new Map<string,{image:OffscreenCanvas;x:number;y:number}>();
function glyphImage(font:string,ink:string,text:string){
  const key=font+'|'+ink+'|'+text;
  const cached=glyphImages.get(key);
  if(cached)return cached;
  const source=new OffscreenCanvas(1,1);
  const ctx=source.getContext('2d');
  ctx.font=font;
  ctx.textAlign='center';ctx.textBaseline='middle';
  const m=ctx.measureText(text),pad=2*oversample;
  const x=Math.ceil(m.actualBoundingBoxLeft)+pad,y=Math.ceil(m.actualBoundingBoxAscent)+pad;
  const w=Math.ceil((x+m.actualBoundingBoxRight+pad)/oversample);
  const h=Math.ceil((y+m.actualBoundingBoxDescent+pad)/oversample);
  source.width=w*oversample;source.height=h*oversample;
  ctx.font=font;
  ctx.textAlign='center';ctx.textBaseline='middle';
  ctx.fillStyle=ink;
  ctx.fillText(text,x,y);
  const image=new OffscreenCanvas(w,h);
  const dest=image.getContext('2d');
  dest.imageSmoothingQuality='high';
  dest.drawImage(source,0,0,w,h);
  const item={image,x:x/oversample,y:y/oversample};
  if(glyphImages.size>=512)glyphImages.delete(glyphImages.keys().next().value);
  glyphImages.set(key,item);
  return item;
}
let measures=new WeakMap<CanvasRenderingContext2D,Map<string,Map<string,number>>>();
// A fallback font must not leave stale metrics after a web font arrives.
if(typeof document!=='undefined')document.fonts?.addEventListener('loading',()=>{
  measures=new WeakMap();
  glyphImages.clear();
});
function glyphWidths(ctx:CanvasRenderingContext2D){
  if(typeof document!=='undefined'&&document.fonts?.status==='loading')return new Map<string,number>();
  let fonts=measures.get(ctx);
  if(!fonts)measures.set(ctx,fonts=new Map());
  const key=[ctx.font,ctx.fontKerning,ctx.fontStretch,ctx.fontVariantCaps,ctx.direction,
    ctx.letterSpacing,ctx.wordSpacing,ctx.textRendering].join('|');
  let widths=fonts.get(key);
  if(!widths){
    if(fonts.size>=192)fonts.clear();
    fonts.set(key,widths=new Map());
  }
  if(widths.size>=2048)widths.clear();
  return widths;
}
function lettering(ctx:CanvasRenderingContext2D,name:string,size:number,ratio=1){
  // Keep connected scripts shaped by the browser as a single run.
  let glyphs=words.get(name);
  if(!glyphs){
    const connected=/[\u0590-\u109f\u1780-\u17ff]/u.test(name);
    glyphs=connected?[name]:Array.from(graphemes.segment(name),s=>s.segment);
    if(words.size>=4096)words.clear();
    words.set(name,glyphs);
  }
  const widths=glyphWidths(ctx);
  const gap=size*.08;
  let width=-gap;
  const letters=glyphs.map(text=>{
    let w=widths.get(text);
    if(w===undefined)widths.set(text,w=ctx.measureText(text).width);
    w*=ratio;
    width+=gap+w;
    return {text,width:w,center:width-w/2};
  });
  return {letters,width};
}

// The anchor belongs to the original reach, not its clipped screen bounds.
// If that position is off-screen or blocked we wait for it to return.
function anchor({line,anchorMetres:m}:Curve){
  let lo=0,hi=line.length-1;
  while(hi-lo>1){
    const mid=(lo+hi)>>1;
    if(line[mid].metres<m)lo=mid;else hi=mid;
  }
  const a=line[lo],b=line[hi];
  return a.s+(b.s-a.s)*(m-a.metres)/(b.metres-a.metres||1);
}

// City picking uses the whole texture, including transparent padding above
// and below the line. Only reserve the marker, lettering and halo here.
function obstacle(box:LabelBox,globe:GlobeCamera,frame:GlobeFrame|null):LabelBox{
  if(!box.city)return box;
  const style=cityLabelStyles[box.major===false?'minor':cityLabelTier(box.city)];
  const h=Math.min(box.h,style.fontSize+6);
  const left=Math.max(0,style.padding-7),right=style.padding-3;
  const w=Math.max(0,box.w-left-right);
  if(!box.draped||!frame)return {x:box.x+left,y:box.y+(box.h-h)/2,w,h};

  // The surface shader drapes city sprites in Mercator metres. Follow
  // their slope and foreshortening, including frames reusing a drag layout.
  const {x,y}=box.city,scale=frame.scale;
  const edge=(u:number)=>{
    const mx=x+(left-style.padding+u*w)*scale;
    return [globe.projectMercator(mx,y+h*scale/2,frame),globe.projectMercator(mx,y-h*scale/2,frame)];
  };
  const parts:Rect[]=[];
  let [a,b]=edge(0);
  const n=Math.max(1,Math.ceil(w/h));
  for(let i=1;i<=n;i++){
    const [c,d]=edge(i/n);
    const x=Math.min(a.x,b.x,c.x,d.x),y=Math.min(a.y,b.y,c.y,d.y);
    parts.push({x,y,w:Math.max(a.x,b.x,c.x,d.x)-x,h:Math.max(a.y,b.y,c.y,d.y)-y});
    a=c;b=d;
  }
  return bounds(parts);
}

type Glyph=Point&{text:string;angle:number;width:number};
// The union is just a quick rejection test. Empty corners of an angled
// name do not cover the other bank. Split long shaped runs for collision
// only, leaving the browser's shaping and the original drawing intact.
function footprint(glyphs:Glyph[],size:number){
  const parts:Rect[]=[];
  for(const {text,x,y,angle,width} of glyphs){
    if(!text.trim())continue;
    const cos=Math.cos(angle),sin=Math.sin(angle);
    const n=Math.max(1,Math.ceil(width/size)),step=width/n;
    const halfWidth=step/2+size*.05,halfHeight=size*.48;
    const rx=Math.abs(cos)*halfWidth+Math.abs(sin)*halfHeight;
    const ry=Math.abs(sin)*halfWidth+Math.abs(cos)*halfHeight;
    for(let i=0;i<n;i++){
      const along=(i+.5)*step-width/2;
      const cx=x+along*cos,cy=y+along*sin;
      parts.push({x:cx-rx,y:cy-ry,w:2*rx,h:2*ry});
    }
  }
  return bounds(parts);
}

function bounds(parts:Rect[]){
  let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity;
  for(const {x,y,w,h} of parts){
    x0=Math.min(x0,x);x1=Math.max(x1,x+w);
    y0=Math.min(y0,y);y1=Math.max(y1,y+h);
  }
  return {x:x0,y:y0,w:x1-x0,h:y1-y0,parts};
}

function gap(a:Rect,b:Rect){
  return Math.max(a.x-b.x-b.w,b.x-a.x-a.w,a.y-b.y-b.h,b.y-a.y-a.h);
}

function clearance(name:ReturnType<typeof footprint>,boxes:LabelBox[],limit:number){
  let nearest=limit;
  for(const box of boxes){
    if(gap(name,box)>=nearest)continue;
    for(const part of name.parts){
      const d=gap(part,box);
      if(d>=nearest)continue;
      if(box.parts){
        for(const other of box.parts)nearest=Math.min(nearest,gap(part,other));
      }else if(box.intersects){
        // Polity labels have oriented bounds. Measure the fade against
        // those edges too, instead of popping at the first intersection.
        const hits=(pad:number)=>box.intersects(part.x+part.w/2,part.y+part.h/2,part.w/2+pad,part.h/2+pad);
        if(!hits(nearest))continue;
        if(hits(0))return 0;
        let low=Math.max(0,d);
        for(let i=0;i<6;i++){
          const mid=(low+nearest)/2;
          if(hits(mid))nearest=mid;else low=mid;
        }
      }else nearest=d;
      if(nearest<=0)return 0;
    }
  }
  return nearest;
}

function place(line:Sample[],center:number,run:ReturnType<typeof lettering>,size:number,w:number,h:number,bank:number){
  const {letters,width}=run,length=line.at(-1).s;
  const start=center-width/2;
  if(start<0||start+width>length)return;
  const a=sample(line,start),b=sample(line,start+width);
  const distance=Math.hypot(a.x-b.x,a.y-b.y);
  if(distance<.8*width)return;
  const dir=b.x>=a.x?1:-1;
  const mid=sample(line,center);
  const dx=(b.x-a.x)*dir/distance,dy=(b.y-a.y)*dir/distance;
  const chordX=(a.x+b.x)/2,chordY=(a.y+b.y)/2;
  // Fit one gentle quadratic to the whole word. Reject it if any letter
  // strays too far from the actual channel.
  const bend=Math.max(-.12*distance,Math.min(.12*distance,dx*(mid.y-chordY)-dy*(mid.x-chordX)));
  // Keep the centre of the fitted baseline on its anchor as the view turns.
  const tx=mid.x+bend*dy,ty=mid.y-bend*dx;
  const slope=Math.atan2(dy,dx);
  // Reversing the reading direction must not switch the river bank.
  const side=dir*bank;
  const bankOffset=size*.74*side;
  let encroachment=0;
  const glyphs:Glyph[]=[];
  for(const {text,center:offset,width:advance} of letters){
    const u=offset/width-.5;
    const shift=bend*(1-4*u*u);
    const along=distance*u;
    const px=tx+along*dx-shift*dy;
    const py=ty+along*dy+shift*dx;
    const p=sample(line,start+(dir>0?offset:width-offset));
    if(Math.hypot(p.x-px,p.y-py)>size)return;
    encroachment=Math.max(encroachment,side*((p.x-px)*dy-(p.y-py)*dx));
    const angle=slope-Math.atan(8*bend*u/distance);
    const x=px+Math.sin(angle)*bankOffset;
    const y=py-Math.cos(angle)*bankOffset;
    glyphs.push({text,x,y,angle,width:advance});
  }
  // A meander may bulge into the chosen bank. Clear it perpendicular
  // to the chord as one line, without changing the anchor or tracking.
  const extra=side*Math.max(0,encroachment-size*.08);
  if(extra)for(const glyph of glyphs){
    glyph.x+=dy*extra;
    glyph.y-=dx*extra;
  }
  const box=footprint(glyphs,size);
  const inset=Math.min(box.x,box.y,w-box.x-box.w,h-box.y-box.h);
  if(!box.parts.length||inset<=0)return;
  return {glyphs,edge:fade(inset/(2*size)),center,box};
}

function avoid(layout:NonNullable<ReturnType<typeof place>>,boxes:LabelBox[],size:number){
  const padding=size*.5;
  layout.edge=Math.min(layout.edge,fade(clearance(layout.box,boxes,padding)/padding));
}

type Candidate={curve:Curve;size:number;run:ReturnType<typeof lettering>;alpha:number;font:string};
type MovingLabel=Omit<Candidate,'curve'>&{points:Point[];bank:number};
const motionLabels=new WeakMap<RiverChain[],MovingLabel[]>();
// A tile handoff can replace the chain array during the same zoom.
const surfaceLabels=new WeakMap<CanvasRenderingContext2D,MovingLabel[]>();

// Keep a short stretch of the accepted baseline in world coordinates. Its
// middle sample is the chosen anchor, independent of subsequent camera poses.
function captureReach(curve:Curve,center:number,radius:number,size:number,camera:Camera,state:MapState,frame:GlobeFrame|null){
  const n=Math.ceil(radius/(size*.5)),points:Point[]=[];
  for(let i=-n;i<=n;i++){
    const p=sample(curve.line,center+radius*i/n);
    if(frame){
      const hit=state.globe.unproject?.(p.x,p.y,frame);
      if(!hit?.hit)return;
      points.push({x:hit.x,y:hit.y});
    }else points.push({x:camera.x+(p.x-state.width/2)*camera.scale,y:camera.y+(state.height/2-p.y)*camera.scale});
  }
  return points;
}

function projectReach(points:Point[],camera:Camera,state:MapState,frame:GlobeFrame|null){
  const line:Sample[]=[];
  const middle=points.length>>1;
  const shift=frame?0:wrapShift(points[middle].x,camera.x);
  let length=0;
  for(const p of points){
    const q=frame?state.globe.projectMercator(p.x,p.y,frame):
      {x:state.width/2+(p.x+shift-camera.x)/camera.scale,y:state.height/2+(camera.y-p.y)/camera.scale};
    if(frame&&(!q.visible||q.limb<=.18))return;
    const last=line.at(-1);
    if(last)length+=Math.hypot(q.x-last.x,q.y-last.y);
    line.push({x:q.x,y:q.y,s:length,metres:0});
  }
  return {line,center:line[middle].s};
}

type PlacedName={layout:NonNullable<ReturnType<typeof place>>;font:string;alpha:number;size:number;rank:number};

// Nearby placements converge on the same baseline. If a fork or collision
// forces a different site, hand off the name once, with major rivers first.
function handoffName(a:PlacedName|undefined,b:PlacedName|undefined,t:number):PlacedName {
  if(!a)return {...b,alpha:b.alpha*fade(t)};
  if(!b)return {...a,alpha:a.alpha*fade(1-t)};
  const from=a.layout.glyphs,to=b.layout.glyphs;
  const near=from.every((g,i)=>Math.hypot(g.x-to[i].x,g.y-to[i].y)<=Math.min(a.size,b.size)
    &&Math.abs(g.angle-to[i].angle)<.6);
  if(!near){
    const rank=Math.max(a.rank,b.rank);
    const at=.2+.6/(1+rank/300000);
    const chosen=t<at?a:b;
    return {...chosen,alpha:chosen.alpha*fade(Math.abs(t-at)/.06)};
  }
  const chosen=t<.5?a:b;
  const weight=fade(t);
  const mix=(x:number,y:number)=>x+(y-x)*weight;
  const glyphs=from.map(({text,x,y,angle,width},i)=>({
    text,width:mix(width,to[i].width),x:mix(x,to[i].x),y:mix(y,to[i].y),angle:mix(angle,to[i].angle)
  }));
  const alpha=mix(a.alpha*a.layout.edge,b.alpha*b.layout.edge);
  const size=mix(a.size,b.size);
  const box=footprint(glyphs,size);
  return {...chosen,size,layout:{...chosen.layout,glyphs,box,edge:1},alpha};
}

export function drawRiverNames(ctx:CanvasRenderingContext2D,chains:RiverChain[],camera:Camera,
    state:MapState,frame:GlobeFrame|null,ink:number[],occupied:LabelBox[],handoff?:RiverHandoff){
  if(!riverNamesEnabled(state)||(!chains.length&&!handoff))return;
  const strip=state.stillFieldView;
  frame=strip?.frame??frame;
  const obstacles=occupied.map(box=>obstacle(box,state.globe,frame));
  const unit=state.administrativeLabelScale>0?state.administrativeLabelScale/(frame?.scale??camera.scale):1;
  const live=!state.exportMode&&!state.deterministicFields&&!strip;
  const w=frame?.width??state.width,h=state.height;
  ctx.save();
  ctx.translate(-(strip?.x??0),0);
  ctx.textAlign='center';ctx.textBaseline='middle';
  ctx.fillStyle='rgb('+ink.slice(0,3).map(c=>Math.round(255*c)).join(',')+')';
  const sprites=!strip&&typeof OffscreenCanvas!=='undefined'&&
    typeof ctx.drawImage==='function'&&(typeof document==='undefined'||document.fonts?.status!=='loading');
  if(sprites){
    ctx.imageSmoothingEnabled=true;
    ctx.imageSmoothingQuality='low'; // Bilinear sampling of an already filtered glyph.
  }
  function paint(layout:ReturnType<typeof place>,font:string,alpha:number,size:number){
    occupied.push(layout.box);
    ctx.font=font;
    ctx.globalAlpha=alpha*layout.edge*clamp(state.blend?.water??1);
    for(const glyph of layout.glyphs){
      ctx.save();
      ctx.translate(glyph.x,glyph.y);ctx.rotate(glyph.angle);
      if(sprites){
        const {image,x,y}=glyphImage(font,ctx.fillStyle as string,glyph.text);
        const scale=size/glyphSize;
        ctx.drawImage(image,-x*scale,-y*scale,image.width*scale,image.height*scale);
      }else ctx.fillText(glyph.text,0,0);
      ctx.restore();
    }
  }
  if(live&&state.regionInteracting){
    const moving=surfaceLabels.get(ctx)??motionLabels.get(chains);
    for(const {points,run,size,font,alpha,bank} of moving??[]){
      const reach=projectReach(points,camera,state,frame);
      if(!reach)continue;
      const layout=place(reach.line,reach.center,run,size,w,h,bank);
      if(!layout)continue;
      avoid(layout,obstacles,size);
      if(alpha*layout.edge>=.01){
        obstacles.push(layout.box);
        paint(layout,font,alpha,size);
      }
    }
    ctx.restore();
    return;
  }
  const labels:MovingLabel[]=[];
  const arrange=(sources:RiverChain[],boxes:LabelBox[])=>{
    const placed=new Map<string,PlacedName>();
    const claimed=new Set<string>();
    const candidates:Candidate[]=[];
    for(const curve of visibleCurves(sources,camera,state,frame,unit)){
      const {name,span,prominence}=curve;
      const cjk=/[\p{Script=Han}\p{Script=Hangul}\p{Script=Katakana}\p{Script=Hiragana}]/u.test(name);
      const size=unit*Math.min(17,(cjk?13:12)+curve.extent/(90*unit*(frame?.scale??camera.scale)));
      ctx.font=(cjk?'500 ':'italic 600 ')+(sprites?referenceSize:size.toFixed(1))+'px Georgia, "Noto Serif", "Microsoft YaHei", serif';
      const run=lettering(ctx,name,size,sprites?size/referenceSize:1);
      // Long names need room at the ends, not a second empty reach
      // proportional to their spelling. Check actual arc length below.
      const fit=Math.max((72+52*(1-prominence))*unit,run.width+size*.75);
      const alpha=fade((span-fit)/(24*unit));
      if(alpha>.01)candidates.push({curve,size,run,alpha,font:ctx.font});
    }
    // Keep nearly invisible fragments from reserving the sole label for
    // their name or displacing a fully readable river at a confluence.
    candidates.sort((a,b)=>Number(b.alpha>=.5)-Number(a.alpha>=.5));
    for(const {curve,size,run,alpha,font} of candidates){
      if(claimed.has(curve.name))continue;
      const path=baseline(curve,size);
      const margin=run.width/2+1.5*size;
      if(run.width<=0||path.length<=2*margin)continue;
      const center=anchor(path);
      if(center<run.width/2||center>path.length-run.width/2)continue;
      // An off-screen or unreadable fragment cannot reserve the name.
      // Claim it before collision tests so a moving obstacle never makes
      // the lettering jump to another reach.
      const layout=place(path.line,center,run,size,w,h,curve.bank);
      if(!layout)continue;
      claimed.add(curve.name);
      avoid(layout,boxes,size);
      if(alpha*layout.edge<.01)continue;
      placed.set(curve.name,{layout,font,alpha,size,rank:curve.rank});
      boxes.push(layout.box);
      if(live&&sources===chains){
        const radius=Math.min(margin,center,path.length-center);
        const points=captureReach(path,center,radius,size,camera,state,frame);
        if(points)labels.push({points,run,size,font,alpha,bank:curve.bank});
      }
    }
    return placed;
  };
  if(handoff){
    const coarse=arrange(handoff.overview,obstacles.slice());
    const fine=arrange(handoff.detail,obstacles.slice());
    const names=new Set([...coarse.keys(),...fine.keys()]);
    const items=Array.from(names,name=>handoffName(coarse.get(name),fine.get(name),handoff.detailFraction));
    items.sort((a,b)=>Number(b.alpha>=.5)-Number(a.alpha>=.5)||b.rank-a.rank);
    for(const {layout,font,alpha,size} of items){
      if(alpha*layout.edge<.01)continue;
      // Recheck the actual interpolated glyphs against both tiers.
      avoid(layout,obstacles,size);
      if(alpha*layout.edge<.01)continue;
      obstacles.push(layout.box);
      paint(layout,font,alpha,size);
    }
  }else{
    for(const {layout,font,alpha,size} of arrange(chains,obstacles).values())paint(layout,font,alpha,size);
  }
  if(live){motionLabels.set(chains,labels);surfaceLabels.set(ctx,labels);}
  ctx.restore();
}
