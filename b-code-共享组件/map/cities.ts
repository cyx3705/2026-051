import {apiFetch, loadHistoricalCities} from '../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';
import {placeMapCanvas} from '../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';
import {nomosFont, params} from '../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';
import type {Camera, MapState} from '../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';
import {DEG, MERCATOR_WORLD_WIDTH, globeVectorView, lonLatToUnit, mercatorToLonLat, surfaceExposure, type GlobeCamera, type GlobeFrame} from '../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';
import {CitySurface, type CityStamp} from './city-surface.js';
import {CityTransitions,type PlacedCity,type VideoFrameTime} from './city-transitions.js';
import {cityLabelStyles, cityLabelTier, cityPlaceKey, cityPriority, compareCityPriority, rankCityCatalogue, getCityRevealScales} from './city-label-layout.js';
import {fieldPrecision, fieldSourceSpacing, fieldWindowSpacing} from '../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';

function minorCityOpacity(spacing: number): number {
 const {minorCitiesFade,minorCitiesLimit}=fieldSourceSpacing;
 const t=Math.max(0,Math.min(1,(minorCitiesLimit-spacing)/(minorCitiesLimit-minorCitiesFade)));
 return t*t*(3-2*t);
}

function cityReveal(scale:number, threshold:number){
 if(!Number.isFinite(threshold))return 1;
 const t=Math.max(0,Math.min(1,(1.25-scale/Math.max(.001,threshold))/.52));
 return t*t*(3-2*t);
}
function globalCityReveal(city:any,scale:number){
 return cityReveal(scale,city.capital||city.pop>=3500000?Infinity:city.pop>=1400000?14000:7000);
}
interface CitySprite{canvas:OffscreenCanvas;anchorX:number;anchorY:number;w:number;h:number}
const citySpriteCache=new Map<string,CitySprite>();
const citySpriteBudget=96*1024*1024;
let citySpriteBytes=0;
const cityUnitVecCache=new WeakMap<object[],Float64Array>();
let cityMeasureCtx:OffscreenCanvasRenderingContext2D|null=null;
function getCityMeasureCtx(){
 return cityMeasureCtx??=new OffscreenCanvas(16,16).getContext('2d')!;
}
function getCityUnitVecs(rows:any[]):Float64Array{
 let cached=cityUnitVecCache.get(rows);
 if(cached&&cached.length===rows.length*3)return cached;
 cached=new Float64Array(rows.length*3);
 for(let i=0;i<rows.length;i++){
  const c=rows[i];
  let lon=c.lonRad,lat=c.latRad;
  if(lon===undefined||lat===undefined){
   const ll=mercatorToLonLat(c.x,c.y);
   lon=ll.lon;lat=ll.lat;
  }
  const u=lonLatToUnit(lon,lat);
  cached[i*3]=u[0];cached[i*3+1]=u[1];cached[i*3+2]=u[2];
 }
 cityUnitVecCache.set(rows,cached);
 return cached;
}
function citySpriteKey(city:any,ss:number,style:string){
 return style+':'+ss+':'+cityLabelTier(city)+':'+String(city.name||'');
}
function citySpriteMetrics(name:string,tier:ReturnType<typeof cityLabelTier>,ss:number){
 const style=cityLabelStyles[tier];
 const font=nomosFont(style.fontSize*ss,style.weight);
 const mc=getCityMeasureCtx();
 mc.font=font;
 const tw=name?mc.measureText(name).width:0;
 const w=Math.ceil((2*style.padding+style.textOffset)*ss+tw)/ss;
 return {font,w,h:style.height,anchorX:style.padding,anchorY:style.height/2};
}
function getCitySprite(city:any,ss:number,styleId:string):CitySprite{
 const name=String(city.name||'');
 const tier=cityLabelTier(city);
 const key=citySpriteKey(city,ss,styleId);
 const hit=citySpriteCache.get(key);
 if(hit){
  citySpriteCache.delete(key);
  citySpriteCache.set(key,hit);
  return hit;
 }
 const style=cityLabelStyles[tier];
 const isCapital=tier==='capital';
 const isProvincial=tier==='provincial';
 const isMinor=tier==='minor';
 const metrics=citySpriteMetrics(name,tier,ss);
 const {font}=metrics;
 const anchorX=metrics.anchorX*ss,anchorY=metrics.anchorY*ss;
 const cw=Math.round(metrics.w*ss),ch=metrics.h*ss,textOffset=style.textOffset*ss;
 if (ss>1&&cw>2046) return getCitySprite(city,ss>2?2:1,styleId);
 const canvas=new OffscreenCanvas(cw,ch);
 const g=canvas.getContext('2d')!;
 g.lineJoin='round';g.lineCap='round';
 g.shadowColor=isMinor?'rgba(18,44,34,0.28)':'rgba(18,44,34,0.42)';
 g.shadowBlur=(isMinor?1.5:2.2)*ss;g.shadowOffsetX=0;g.shadowOffsetY=(isMinor?0.4:0.6)*ss;
 if(isCapital){
  g.fillStyle='#f6e4a8';g.strokeStyle='#163428';g.lineWidth=1.8*ss;
  g.beginPath();g.arc(anchorX,anchorY,5.0*ss,0,Math.PI*2);g.fill();g.stroke();
  g.shadowColor='transparent';g.shadowBlur=0;
  g.fillStyle='#163428';
  g.beginPath();g.arc(anchorX,anchorY,1.8*ss,0,Math.PI*2);g.fill();
 }else if(isProvincial){
  // Provincial capital mark: hollow inner ring distinct from both national capital bullseye and regular city dot.
  g.fillStyle='#f6e4a8';g.strokeStyle='#163428';g.lineWidth=1.5*ss;
  g.beginPath();g.arc(anchorX,anchorY,4.4*ss,0,Math.PI*2);g.fill();g.stroke();
  g.shadowColor='transparent';g.shadowBlur=0;
  g.strokeStyle='#163428';g.lineWidth=1.15*ss;
  g.beginPath();g.arc(anchorX,anchorY,2.1*ss,0,Math.PI*2);g.stroke();
 }else if(isMinor){
  // Weaker 4th tier: smaller muted dot & lighter caption distinct from major cities.
  g.fillStyle='#d6cba6';g.strokeStyle='rgba(22,52,40,0.72)';g.lineWidth=1.0*ss;
  g.beginPath();g.arc(anchorX,anchorY,2.0*ss,0,Math.PI*2);g.fill();g.stroke();
 }else{
  g.fillStyle='#f3e2ac';g.strokeStyle='#163428';g.lineWidth=1.5*ss;
  g.beginPath();g.arc(anchorX,anchorY,3.2*ss,0,Math.PI*2);g.fill();g.stroke();
 }
 if(name){
  g.font=font;g.textBaseline='middle';g.textAlign='left';
  const tx=anchorX+textOffset,ty=anchorY+0.5*ss;
  const print=styleId&&styleId!=='natural';
  if(print){
   // Keep the ink sharp. Soften only the outside of the gold keyline.
   g.shadowOffsetY=0;
   g.shadowColor='rgba(225,204,149,.42)';
   g.shadowBlur=(isMinor?1.1:1.4)*ss;
   g.lineWidth=(isMinor?2.0:2.8)*ss;
   g.strokeStyle='rgba(235,222,184,.84)';
   g.strokeText(name,tx,ty);
   g.shadowColor='transparent';g.shadowBlur=0;
   g.fillStyle=styleId==='etching'?'#54351d':styleId==='jade'?'#103f3c':'#1d354c';
  }else{
  g.shadowColor=isMinor?'rgba(16,40,30,0.42)':'rgba(16,40,30,0.58)';
  g.shadowBlur=(isMinor?2.0:3.0)*ss;g.shadowOffsetX=0;g.shadowOffsetY=(isMinor?0.5:0.8)*ss;
  g.lineWidth=(isMinor?2.4:3.5)*ss;g.strokeStyle=isMinor?'rgba(20,44,34,0.70)':'rgba(22,52,40,0.85)';
  g.strokeText(name,tx,ty);
  g.shadowColor=isCapital?'rgba(250,236,192,0.24)':isProvincial?'rgba(246,228,168,0.22)':isMinor?'rgba(232,224,194,0.12)':'rgba(243,226,172,0.20)';
  g.shadowBlur=(isMinor?0.5:0.9)*ss;g.shadowOffsetY=0;
  g.fillStyle=isCapital?'#faecc0':isProvincial?'#f6e4a8':isMinor?'rgba(232,224,194,0.88)':'#f3e2ac';
  }
  g.fillText(name,tx,ty);
 }
 const sprite:CitySprite={canvas,anchorX:anchorX/ss,anchorY:anchorY/ss,w:cw/ss,h:ch/ss};
 citySpriteCache.set(key,sprite);
 citySpriteBytes+=cw*ch*4;
 for(const [oldKey,oldSprite] of citySpriteCache){
  if(citySpriteBytes<=citySpriteBudget||oldKey===key)break;
  citySpriteCache.delete(oldKey);
  citySpriteBytes-=oldSprite.canvas.width*oldSprite.canvas.height*4;
 }
 return sprite;
}

function pointInRing2D(x:number,y:number,ring:readonly [number,number][]){
 let inside=false;
 for(let i=0,j=ring.length-1;i<ring.length;j=i++){
  const xi=ring[i][0],yi=ring[i][1],xj=ring[j][0],yj=ring[j][1];
  if(((yi>y)!==(yj>y))&&(x<(xj-xi)*(y-yi)/((yj-yi)||1e-12)+xi))inside=!inside;
 }
 return inside;
}
function pointInPolys2D(x:number,y:number,polys:readonly [number,number][][][]){
 for(const rings of polys){
  let inside=false;
  for(const ring of rings)if(ring.length>=3&&pointInRing2D(x,y,ring))inside=!inside;
  if(inside)return true;
 }
 return false;
}
export interface CapitalOverrideRegion{polys?:[number,number][][][];capitalName?:string;capitalPoint?:[number,number];}
export interface CityNameOverride{point:[number,number];originalName:string;name:string;}

export function applyCityNameOverride<T extends {name?:string;id?:string;x?:number;y?:number;originalName?:string}>(city:T,overrides:readonly CityNameOverride[]):T{
 if(!overrides.length||typeof city.x!=='number'||typeof city.y!=='number')return city;
 const originalName=city.originalName||city.name||city.id;
 const match=overrides.find(o=>originalName===o.originalName&&Math.hypot(city.x!-o.point[0],city.y!-o.point[1])<1500);
 return match?{...city,originalName,name:match.name,zhName:match.name}:city;
}

/* Display-only cities: independent of mode state. */
interface CityFadeGroups {
 domain: unknown;
 group: (city:any)=>0|1;
 opacity: [number,number];
}
type CityScreenBox={x:number;y:number;w:number;h:number;major:boolean;draped?:boolean;city:{name:string;x:number;y:number;id?:string;zhName?:string}};
export const NomosCities=class {
 private canvas?:OffscreenCanvas;
 declare data: any;
 minorData:any[]=[];
 historicalYear:number|null=null;
 minorCount=0;
 private histSeq=0;
 private histAbort?:AbortController;
 private histPromise:Promise<any>|null=null;
 private histCache=new Map<string,any>();
 private minorKey='';
 private minorInflightKey='';
 private minorAbort?:AbortController;
 private minorTask?:Promise<void>;
 private minorWindows=new Map<string,any[]>();
 surface?:CitySurface;
 private surfaceWarmup?:Promise<void>;
 private surfaceKey='';
 // A reused label layout can be drawn at a different pose from its layout key.
 private renderedKey='';
 private capitalOverrides:CapitalOverrideRegion[]|null=null;
 private capitalOverrideKey='';
 private capitalRevision=0;
 // A mode can rank a complete set of labels without modifying the cached year.
 // A promoted town must not also appear in the zoom-dependent minor window.
 private roster?:{year:number;rows:any[];promoted:Set<string>;window?:any[];remaining?:any[]};
 private ranking?:{source:any[];revision:number;clock?:CityTransitions;rows:any[];cutoff:number};
 private rankedCities(source:any[],clock:CityTransitions|undefined,reset:boolean){
  const cached=this.ranking;
  if(!reset&&cached?.source===source&&cached.revision===this.capitalRevision&&cached.clock===clock)return cached;
  const manual=this.roster?.rows===source;
  const ranked=rankCityCatalogue(source,manual,clock?place=>clock.retained(place):undefined);
  return this.ranking={source,revision:this.capitalRevision,clock,...ranked};
 }
 setCityRoster(year:number,rows:any[]|null,promoted:{x:number;y:number}[]=[]){
  if(!rows&&!this.roster)return;
  this.roster=rows?{year,rows,promoted:new Set(promoted.map(c=>cityPlaceKey(c)))}:undefined;
  this.capitalRevision++;
  this.surfaceKey=this.renderedKey='';
  this.placements.clear();
  this.lastScreenBoxes=[];
  this.redraw();
 }
 private visibleRows(){
  const active=this.roster;
  if(!active||active.year!==this.historicalYear)return {major:this.data?.cities??[],minor:this.minorData};
  if(active.window!==this.minorData){
   active.window=this.minorData;
   active.remaining=this.minorData.filter(c=>!active.promoted.has(cityPlaceKey(c)));
  }
  return {major:active.rows,minor:active.remaining!};
 }
 private nameOverrides:readonly CityNameOverride[]=[];
 private nameOverrideKey='';
 setNameOverrides(overrides:readonly CityNameOverride[],key:string){
  if(key===this.nameOverrideKey)return;
  this.nameOverrides=overrides;
  this.nameOverrideKey=key;
  this.capitalOverrideKey='';
  this.surfaceKey='';
 }
 namedCity<T extends {name?:string;id?:string;x?:number;y?:number;originalName?:string}>(city:T){
  return applyCityNameOverride(city,this.nameOverrides);
 }
 private syncCapitalRows(rows:any[]|undefined){
  if(!rows?.length)return false;
  let changed=false;
  for(const c of rows){
   if(!c||!Number.isFinite(c.x)||!Number.isFinite(c.y))continue;
   if(c._baseCapital===undefined)c._baseCapital=Boolean(c.capital);
   let next=Boolean(c._baseCapital);
   if(this.capitalOverrides?.length){
    for(const ov of this.capitalOverrides){
     const capName=(ov.capitalName||'').trim().toLowerCase();
     const capPt=ov.capitalPoint;
     const named=this.namedCity(c);
     const nameMatches=Boolean(capName&&[c.id,c.name,c.zhName,named.name].some(v=>typeof v==='string'&&v.trim().toLowerCase()===capName));
     const gap=capPt?Math.hypot(c.x-capPt[0],c.y-capPt[1]):Infinity;
     const isTarget=nameMatches||gap<15000;
     if(ov.polys?.length){
      const snappedCapital=nameMatches&&capPt&&gap<3000*Math.cosh(c.y/6378137)&&pointInPolys2D(...capPt,ov.polys);
      if(!snappedCapital&&!pointInPolys2D(c.x,c.y,ov.polys))continue;
      next=isTarget;
      break;
     }else if(isTarget){
      next=true;
      break;
     }
    }
   }
   if(Boolean(c.capital)!==next){
    c.capital=next;
    changed=true;
   }
  }
  return changed;
 }
 setCapitalOverrides(overrides:CapitalOverrideRegion[]|null,key=''){
  if(key&&key===this.capitalOverrideKey)return false;
  this.capitalOverrideKey=key;
  this.capitalOverrides=overrides?.length?overrides:null;
  let changed=false;
  if(this.syncCapitalRows(this.data?.cities))changed=true;
  if(this.syncCapitalRows(this.minorData))changed=true;
  if(changed){
   this.capitalRevision++;
   this.surfaceKey='';
  }
  return changed;
 }
 private placements=new Map<object,PlacedCity & {group?:0|1;baseAlpha?:number}>();
 private lastStamps:CityStamp[]=[];
 // Capture world-space anchors and opacity, sharing immutable glyph textures.
 // Later fade/layout passes update placement objects in place.
 snapshotStamps():CityStamp[]{
  return this.lastStamps.map(({x,y,sprite,alpha})=>({x,y,sprite,alpha}));
 }
 drawStamps(ctx:CanvasRenderingContext2D,stamps:CityStamp[],camera:Camera,frame:GlobeFrame){
  if(!this.surface)throw Error('城市纹理尚未就绪');
  const {width,height}=ctx.canvas;
  this.surface.render(stamps,camera,frame,width,height,1,frame.scale);
  // The shared texture no longer contains the last automatic layout.
  this.renderedKey='';
  ctx.drawImage(this.surface.canvas,0,0);
 }
 private lastLayoutScale=0;
 private lastLayoutAt=0;
 private lastLayoutMeta='';
 private opacityDomain:unknown;
 private opacityRange=[{low:-Infinity,high:Infinity},{low:-Infinity,high:Infinity}];
 private lastOpacity?:[number,number];
 private liveCities=new CityTransitions();
 private videoCities=new CityTransitions();
 private pickTransitions?:CityTransitions;
 get hasVideoCities(){return this.videoCities.visible;}
 get hasLiveCities(){return this.liveCities.visible;}
 lastScreenBoxes:CityScreenBox[]=[];
 private pickGlobe?:{globe:GlobeCamera;frame:GlobeFrame;scale:number};
 private minorPickDots:{x:number;y:number;city:CityScreenBox['city']}[]=[];
 drawMinorPicks(ctx:CanvasRenderingContext2D,camera:Camera,state:MapState,enabled:boolean){
  this.minorPickDots=[];
  if(!enabled||!state.cities||state.regionInteracting)return;
  const globe=state.projection==='globe'?state.globe:undefined;
  const frame=globe?state.globeFrame:undefined;
  if((frame?.scale??camera.scale)>=10000)return;
  const labelled=new Set(this.lastScreenBoxes.map(box=>box.city));
  ctx.save();ctx.beginPath();
  for(const city of this.visibleRows().minor){
   if(labelled.has(city))continue;
   const p=globe&&frame?globe.projectMercator(city.x,city.y,frame):{
    x:(city.x-camera.x)/camera.scale+state.width/2,y:(camera.y-city.y)/camera.scale+state.height/2,visible:true};
   if(!p.visible||p.x<0||p.y<0||p.x>state.width||p.y>state.height)continue;
   this.minorPickDots.push({x:p.x,y:p.y,city});
   ctx.moveTo(p.x+2.4,p.y);ctx.arc(p.x,p.y,2.4,0,Math.PI*2);
  }
  ctx.fillStyle='#f6ebd0';ctx.fill();ctx.strokeStyle='#493c2f';ctx.lineWidth=1;ctx.stroke();ctx.restore();
 }
 cityAt(x:number,y:number){
  let nearest:CityScreenBox['city']|undefined,best=25;
  for(const dot of this.minorPickDots){
   const distance=(dot.x-x)**2+(dot.y-y)**2;
   if(distance<=best){nearest=dot.city;best=distance;}
  }
  if(nearest)return this.namedCity(nearest);
  const view=this.pickGlobe;
  const hit=view?.globe.unproject(x,y,view.frame);
  if(hit&&!hit.hit)return;
  for(let i=this.lastScreenBoxes.length-1;i>=0;i--){
   const b=this.lastScreenBoxes[i];
   const stamp=this.placements.get(b.city);
   if(this.pickTransitions&&(!stamp||!this.pickTransitions.shows(stamp)))continue;
   if(view&&hit){
    if(!stamp)continue;
    const dx=hit.x-stamp.x;
    const sx=(dx-Math.round(dx/MERCATOR_WORLD_WIDTH)*MERCATOR_WORLD_WIDTH)/view.scale+stamp.sprite.anchorX;
    const sy=(stamp.y-hit.y)/view.scale+stamp.sprite.anchorY;
    if(sx>=0&&sx<=stamp.sprite.w&&sy>=0&&sy<=stamp.sprite.h)return this.namedCity(b.city);
   }else if(x>=b.x&&x<=b.x+b.w&&y>=b.y&&y<=b.y+b.h)return this.namedCity(b.city);
  }
 }
 declare redraw: any;
 declare status: any;

 constructor(redraw,status){this.redraw=redraw;this.status=status;}
 private minorQuerySpec(camera:any,state:any,gFrame:GlobeFrame|null){
  const effScale=gFrame?.scale??camera.scale;
  const {groundMetres}=fieldPrecision(camera,state,gFrame);
  if(groundMetres>=fieldSourceSpacing.minorCitiesLimit||!state.cities)return null;
  if(this.minorCount<=0||this.historicalYear===null)return null;
  const pad=effScale*12;
  const flat=mercatorToLonLat(camera.x,camera.y);
  const view=gFrame?globeVectorView(gFrame,24+pad/effScale):{
   ...flat,radius:Math.hypot(state.width,state.height)*effScale/(2*6378137)+pad/6378137
  };
  const step=Math.max(1e-7,2**Math.floor(Math.log2(Math.max(1e-7,view.radius/10))));
  const lon=Math.max(-Math.PI,Math.min(Math.PI,Math.round(view.lon/step)*step));
  const lat=Math.max(-Math.PI/2,Math.min(Math.PI/2,Math.round(view.lat/step)*step));
  const radius=Math.min(Math.PI,(Math.ceil(view.radius/step)+2)*step);
  const scale=fieldWindowSpacing(groundMetres);
  const key=`${this.data?.validFrom??this.historicalYear}:${lon.toFixed(6)}:${lat.toFixed(6)}:${radius.toFixed(6)}:${scale}`;
  return {key,lon,lat,radius,scale,quality:'1',eraYear:this.historicalYear,date:this.data?.validFrom};
 }
 async prepareMinorFrame(camera:any,state:any,gFrame:GlobeFrame|null,waitResult=false){
  if(!waitResult&&state.regionInteracting)return;
  const spec=this.minorQuerySpec(camera,state,gFrame);
  if(!spec)return;
  if(this.minorKey===spec.key){
   if(this.minorTask&&this.minorInflightKey!==spec.key)this.minorAbort?.abort();
   return;
  }
  if(this.minorTask&&!this.minorAbort?.signal.aborted&&this.minorInflightKey===spec.key){
   if(waitResult)await this.minorTask;
   return;
  }
  this.minorAbort?.abort();
  const displayWindow=(rows:any[])=>{
   if(this.historicalYear!==spec.eraYear)return;
   this.minorWindows.delete(spec.key);
   this.minorWindows.set(spec.key,rows);
   if(this.minorWindows.size>4)this.minorWindows.delete(this.minorWindows.keys().next().value!);
   this.minorData=rows;
   this.syncCapitalRows(this.minorData);
   this.minorKey=spec.key;
   this.surfaceKey='';
   if(!waitResult)this.redraw();
  };
  const cached=this.minorWindows.get(spec.key);
  if(cached){displayWindow(cached);return;}
  const abort=new AbortController();
  this.minorAbort=abort;
  this.minorInflightKey=spec.key;
  const task=(async()=>{
   const query=params({kind:'cities',minor:1,year:spec.eraYear,...(spec.date?{date:spec.date}:{}),lon:spec.lon,lat:spec.lat,radius:spec.radius,scale:spec.scale,quality:spec.quality,limit:900});
   const r=await apiFetch('/_engine/vectors/window?'+query,{signal:abort.signal});
   if(!r.ok)throw Error('次级城市窗口加载失败');
   const payload=await r.json();
   if(abort.signal.aborted||this.minorInflightKey!==spec.key||this.historicalYear!==spec.eraYear)return;
   const rows=Array.isArray(payload.cities)?payload.cities:[];
   const identity=(c:any)=>JSON.stringify([c.x,c.y,c.name]);
   const previous=new Map(this.minorData.map(c=>[identity(c),c]));
   displayWindow(rows.map((c:any)=>previous.get(identity(c))??({
    ...c,
    lonRad:c.lon*DEG,
    latRad:c.lat*DEG,
    minor:true
   })));
  })().finally(()=>{
   if(this.minorTask===task)this.minorTask=undefined;
  });
  this.minorTask=task;
  if(waitResult)await task;
  else void task.catch(error=>{
   if((error as Error)?.name!=='AbortError')this.status(String(error));
  });
 }
 private clearMinor(){
  this.minorAbort?.abort();
  this.minorAbort=undefined;
  this.minorTask=undefined;
  this.minorData=[];
  this.minorKey='';
  this.minorInflightKey='';
  this.minorWindows.clear();
 }
 private covers(data:any,year:number,date?:string){
  if(data?.year!==year)return false;
  if(!data.validFrom)return true; // modern and legacy annual responses
  const day=date??String(year).padStart(4,'0')+'-01-01';
  return data.validFrom<=day&&day<data.validUntil;
 }
 private cachedCities(year:number,date?:string){
  for(const row of this.histCache.values())if(this.covers(row,year,date))return row;
 }
 private cacheHistoricalYear(year:number,data:any){
  const key=data.validFrom??String(year);
  this.histCache.delete(key);
  this.histCache.set(key,data);
  while(this.histCache.size>32){
   const oldest=this.histCache.keys().next().value;
   if(oldest!==undefined)this.histCache.delete(oldest);
  }
 }
 inherit(previous:InstanceType<typeof NomosCities>){
  this.roster=previous.roster;
  this.capitalOverrides=previous.capitalOverrides;
  this.capitalOverrideKey=previous.capitalOverrideKey;
  this.nameOverrides=previous.nameOverrides;
  this.nameOverrideKey=previous.nameOverrideKey;
 }
 private disposed=false;
 dispose(){
  this.disposed=true;
  ++this.histSeq;
  this.histAbort?.abort();
  this.minorAbort?.abort();
  this.liveCities.clear();this.videoCities.clear();
  this.surface?.dispose();
 }
 async preloadHistoricalYear(year:number|null,signal?:AbortSignal,date?:string){
  const catalogYear=Math.round(year??2000);
  if(!this.cachedCities(catalogYear,date)){
   this.cacheHistoricalYear(catalogYear,await loadHistoricalCities(catalogYear,apiFetch,signal,date));
  }
 }
 private installCities(year:number,data:any){
  this.cacheHistoricalYear(year,data);
  this.clearMinor();
  this.historicalYear=year;
  this.data=data;
  this.syncCapitalRows(data.cities);
  this.minorCount=data.minorCount??0;
  this.capitalRevision++;
  this.surfaceKey=this.renderedKey='';
  this.lastScreenBoxes=[];
  this.status(`历史城市场 · 公元 ${year} 年`);
  this.redraw();
  return data;
 }
 async setHistoricalYear(year:number|null,date?:string){
  const normYear=Math.round(year??2000);
  if(this.covers(this.data,normYear,date)&&this.histPromise===null)return this.data;
  const seq=++this.histSeq;
  this.histAbort?.abort();
  const cached=this.cachedCities(normYear,date);
  if(cached){
   this.histAbort=undefined;
   this.histPromise=null;
   return this.installCities(normYear,cached);
  }
  const ctrl=new AbortController();
  this.histAbort=ctrl;
  const task=(async()=>{
   const data=await loadHistoricalCities(normYear,apiFetch,ctrl.signal,date);
   if(seq!==this.histSeq||ctrl.signal.aborted)return this.data;
   return this.installCities(normYear,data);
  })().catch(error=>{
   if((error as Error)?.name==='AbortError'||seq!==this.histSeq)return this.data;
   this.status('历史城市图层加载失败：'+(error as Error).message);
   throw error;
  }).finally(()=>{
   if(seq===this.histSeq){
    this.histPromise=null;
    if(this.histAbort===ctrl)this.histAbort=null;
   }
  });
  this.histPromise=task;
  return task;
 }
 async load(){
  return this.setHistoricalYear(this.historicalYear??2000,this.data?.validFrom);
 }
 prewarmSurface(){
  return this.surfaceWarmup??=CitySurface.create().then(surface=>{
   if(this.disposed){surface.dispose();return;}
   this.surface=surface;
   this.renderedKey='';
   this.redraw();
  },error=>this.status(String(error)));
 }
 draw(ctx,camera,state,fade?:CityFadeGroups,videoFrame?:VideoFrameTime,labelGain=1){
  this.pickGlobe=undefined;
  const live=!state.exportMode&&!state.deterministicFields&&!fade;
  const transitions=live?this.liveCities:videoFrame&&!fade?this.videoCities:undefined;
  this.pickTransitions=transitions;
  if(!this.data||(!state.cities&&!transitions?.visible)){this.lastScreenBoxes=[];return;}
  const {major:source,minor}=this.visibleRows();
  const {width:w,height:h}=state,dpr=ctx.canvas.width/w;
  const isGlobe=state.projection==='globe'&&!!state.globe;
  const gFrame:GlobeFrame|null=isGlobe?(state.globeFrame??state.globe.frame(w,h,state.globeLighting,state.sunLon)):null;
  if(state.cities&&!state.exportMode&&!state.regionInteracting)void this.prepareMinorFrame(camera,state,gFrame,false);
  if(!this.surfaceWarmup)void this.prewarmSurface();
  {
   const settled=!!videoFrame&&!!transitions?.begin(videoFrame);
   const scale=gFrame?.scale??camera.scale;
   const rasterScale=state.stillFieldView?Math.max(2,Math.ceil(dpr)):2;
   if(gFrame)this.pickGlobe={globe:state.globe,frame:gFrame,scale};
   const fractalCamera={x:gFrame?.camMercX??camera.x,y:gFrame?.camMercY??camera.y,scale};
   const precision=fieldPrecision(camera,state,gFrame);
   const minorFade=state.thinMotionDetails&&!state.zoomMotion?0:minorCityOpacity(precision.groundMetres);
   const metaKey=JSON.stringify([labelGain,state.mapStyle,!!state.completeCityLabels,w,h,dpr,rasterScale,state.cities,live,!!videoFrame,this.historicalYear??2000,this.data?.year??'',this.data?.cities?.length,this.minorKey,this.minorData.length,this.capitalRevision,!!gFrame,state.globeLighting||'studio']);
   const key=JSON.stringify([camera.x,camera.y,scale,gFrame?.lon,gFrame?.lat,gFrame?.pitch,gFrame?.bearing,gFrame?.shiftX,
    state.globeLighting==='solar'?`${state.sunLon},${surfaceExposure(gFrame).toFixed(3)}`:'',
    precision.projectedMetres,minorFade,metaKey]);
   // Opacity only changes the collision layout when a city's visibility
   // crosses the draw cutoff. Record that interval independently for each group.
   const fadeChanged=fade?.opacity[0]!==this.lastOpacity?.[0]||fade?.opacity[1]!==this.lastOpacity?.[1];
   const rawLayoutChanged=settled||this.surfaceKey!==key||fade?.domain!==this.opacityDomain||
    !!fade!==!!this.lastOpacity||!!fade?.opacity.some((value,i)=>value<=this.opacityRange[i].low||value>this.opacityRange[i].high);
   const now=performance.now();
   const canReuseMotionLayout=Boolean(state.regionInteracting&&!state.exportMode&&!state.deterministicFields&&
    (this.surfaceKey||state.zoomMotion)&&this.lastLayoutMeta===metaKey&&this.placements.size>0&&this.lastStamps.length&&
    !fade&&Math.abs(Math.log(Math.max(1e-6,scale)/Math.max(1e-6,this.lastLayoutScale)))<=(state.zoomMotion ? .32:.14)&&
    now-this.lastLayoutAt<=(state.zoomMotion?115:180));
   const layoutChanged=rawLayoutChanged&&!canReuseMotionLayout;
   let pendingBakes=false;
   if(layoutChanged){
    this.placements.clear();
    this.opacityRange=[{low:-Infinity,high:Infinity},{low:-Infinity,high:Infinity}];
    const boxCoords:number[]=[];
    const grid=new Map<number,number[]>();
    const boxes:CityScreenBox[]=[];
    const {rows:major,cutoff}=this.rankedCities(source,transitions,settled);
    const manual=this.roster?.rows===source;
    const reveals=state.cities?getCityRevealScales(major):[];
    const cellW=Math.max(1e-3,140*scale),cellH=Math.max(1e-3,40*scale);
    const period=2*Math.PI*6378137;
    const cxU=gFrame?gFrame.camEcefU[0]:0,cyU=gFrame?gFrame.camEcefU[1]:0,czU=gFrame?gFrame.camEcefU[2]:0;
    let spriteBudget=state.exportMode||state.deterministicFields?Infinity:state.regionInteracting?(state.zoomMotion?1:0):3;
    const groups=state.cities?[major]:[];
    if(state.cities&&minorFade>0.01&&minor.length)groups.push(minor);
    const continuous=transitions?.visible&&!settled;
    const overlaps=(x0:number,y0:number,x1:number,y1:number,entering:boolean)=>{
     // Require clearance to enter. Once placed, a label keeps its normal
     // footprint until actual contact, avoiding repeated swaps on a slow zoom.
     const mx=entering?8*scale:0,my=entering?4*scale:0;
     const gx0=Math.floor((x0-mx)/cellW),gx1=Math.min(gx0+8,Math.floor((x1+mx)/cellW));
     const gy0=Math.floor((y0-my)/cellH),gy1=Math.min(gy0+8,Math.floor((y1+my)/cellH));
     for(let gy=gy0;gy<=gy1;gy++){
      for(let gx=gx0;gx<=gx1;gx++){
       const cell=grid.get((gx&0xffff)|((gy&0xffff)<<16));
       if(!cell)continue;
       for(let k=0;k<cell.length;k++){
        const bo=cell[k]*4;
        if(x0-mx<boxCoords[bo+2]&&x1+mx>boxCoords[bo]&&y0-my<boxCoords[bo+3]&&y1+my>boxCoords[bo+1])return true;
       }
      }
     }
     const id=boxCoords.length>>2;
     boxCoords.push(x0,y0,x1,y1);
     for(let gy=gy0;gy<=gy1;gy++){
      for(let gx=gx0;gx<=gx1;gx++){
       const k=(gx&0xffff)|((gy&0xffff)<<16);
       let cell=grid.get(k);
       if(!cell){cell=[];grid.set(k,cell);}
       cell.push(id);
      }
     }
     return false;
    };
    const candidates:Array<ReturnType<typeof cityPriority>&{
     city:CityScreenBox['city'];place:string;x:number;screen:{x:number;y:number};group?:0|1;alpha:number;baseAlpha:number;
     historicalName?:string;predecessor?:string;
    }>=[];
    for(const rows of groups){
     const vecs=gFrame?getCityUnitVecs(rows):null;
     for(let i=0;i<rows.length;i++){
      if(vecs&&vecs[i*3]*cxU+vecs[i*3+1]*cyU+vecs[i*3+2]*czU<=0.9999)continue;
      const city=rows[i];
      const group=fade?.group(city);
      let alpha=labelGain;
      if(cityLabelTier(city)==='minor')alpha*=minorFade;
      if(rows===major&&!city.global)alpha*=cityReveal(precision.projectedMetres,reveals[i]);
      if(city.global)alpha*=globalCityReveal(city,precision.projectedMetres);
      const baseAlpha=alpha;
      if(fade&&group!==undefined&&baseAlpha>0){
       alpha*=fade.opacity[group];
       const cutoff=.005/baseAlpha,range=this.opacityRange[group];
       if(alpha>.005)range.low=Math.max(range.low,cutoff);
       else range.high=Math.min(range.high,cutoff);
      }
      if(alpha<=.005)continue;
      const dx=city.x-fractalCamera.x;
      const x=fractalCamera.x+dx-Math.round(dx/period)*period;
      const screen=gFrame?state.globe.projectMercator(x,city.y,gFrame):{
       x:(x-camera.x)/scale+w/2,y:(camera.y-city.y)/scale+h/2,visible:true
      };
      if(!screen.visible||screen.x < -200||screen.x > w+70||screen.y < -80||screen.y > h+80)continue;
      const place=cityPlaceKey(city);
      const historicalName=city.historical?city.name:undefined;
      const predecessor=historicalName?transitions?.predecessor(place,historicalName,x,city.y,scale):undefined;
      const rank=cityPriority(city,transitions?.retained(predecessor??place),cutoff,i,manual&&rows===major);
      candidates.push({...rank,place,x,screen,alpha,baseAlpha,group,historicalName,predecessor});
     }
    }
    candidates.sort(compareCityPriority);
    for(const candidate of candidates){
      const {city,place,tier,retained,x,screen,alpha,baseAlpha,group,historicalName,predecessor}=candidate;
      const small=tier==='minor';
      const named=this.namedCity(small===!!city.minor?city:{...city,minor:small});
      const label=citySpriteKey(named,rasterScale,state.mapStyle);
      const needsSprite=Number.isFinite(spriteBudget)&&!citySpriteCache.has(label);
      const started=needsSprite?performance.now():0;
      // Reserve seats before their textures are ready. A cached town must
      // not flash into a space that a higher-ranked label will occupy.
      const sprite=needsSprite&&spriteBudget<=0
       ?citySpriteMetrics(String(named.name||''),tier,rasterScale)
       :getCitySprite(named,rasterScale,state.mapStyle);
      if(state.completeCityLabels){
       const left=screen.x-sprite.anchorX,top=screen.y-sprite.anchorY;
       if(left<0||top<0||left+sprite.w>w||top+sprite.h>h)continue;
      }
      if(needsSprite)spriteBudget-=Math.max(.1,performance.now()-started);
      const padBox=small?2.5*scale:0;
      const bx0=x-sprite.anchorX*scale-padBox,by0=city.y-(sprite.h-sprite.anchorY)*scale-padBox;
      const bx1=x+(sprite.w-sprite.anchorX)*scale+padBox,by1=city.y+sprite.anchorY*scale+padBox;
      if(overlaps(bx0,by0,bx1,by1,!!continuous&&!retained))continue;
      if(!('canvas' in sprite)){pendingBakes=true;continue;}
      this.placements.set(city,{x,y:city.y,sprite,alpha,group,baseAlpha,place,label,tier,historicalName,predecessor});
      boxes.push({x:screen.x-sprite.anchorX,y:screen.y-sprite.anchorY,w:sprite.w,h:sprite.h,major:!small,draped:!!gFrame&&!!this.surface,city});
    }
    this.lastScreenBoxes=boxes;
    this.surfaceKey=pendingBakes?'':key;
    if(this.surfaceKey||state.zoomMotion){
     this.lastLayoutScale=scale;
     this.lastLayoutAt=now;
     this.lastLayoutMeta=metaKey;
    }
    if(pendingBakes&&(!state.regionInteracting||state.zoomMotion))this.redraw();
    this.opacityDomain=fade?.domain;
   }
   if(canReuseMotionLayout&&this.renderedKey!==key){
    // The surface reprojects geographic stamps itself. Keep collision
    // boxes and picking in the same pose, including wrapped flat views.
    for(const box of this.lastScreenBoxes){
     const stamp=this.placements.get(box.city);
     if(!stamp)continue;
     const dx=stamp.x-camera.x;
     const p=gFrame?state.globe.projectMercator(stamp.x,stamp.y,gFrame):{
      x:(dx-Math.round(dx/MERCATOR_WORLD_WIDTH)*MERCATOR_WORLD_WIDTH)/scale+w/2,
      y:(camera.y-stamp.y)/scale+h/2,visible:true};
     box.x=p.visible?p.x-stamp.sprite.anchorX:-2*box.w;
     box.y=p.visible?p.y-stamp.sprite.anchorY:-2*box.h;
    }
   }
   if(fadeChanged&&!layoutChanged&&fade){
    for(const stamp of this.placements.values()){
     stamp.alpha=stamp.baseAlpha!*fade.opacity[stamp.group!];
    }
   }
   this.lastOpacity=fade?.opacity;
   if(layoutChanged||fadeChanged||settled||transitions?.moving||this.renderedKey!==key){
    if(layoutChanged||fadeChanged||settled||transitions?.moving){
     const time=videoFrame?1000*videoFrame.index/videoFrame.fps:now;
     this.lastStamps=transitions?transitions.sample(this.placements.values(),time,settled)
       :Array.from(this.placements.values());
     if(live&&transitions?.moving)this.redraw();
    }
    if(this.surface)this.surface.render(this.lastStamps,camera,gFrame,w,h,dpr,scale);
    else{
     // During WebGL warm-up or on a 2D-only device, use the same layout and
     // transition clock. An outgoing glyph still follows the current camera.
     const canvas=this.canvas??=new OffscreenCanvas(ctx.canvas.width,ctx.canvas.height);
     if(canvas.width!==ctx.canvas.width)canvas.width=ctx.canvas.width;
     if(canvas.height!==ctx.canvas.height)canvas.height=ctx.canvas.height;
     const c=canvas.getContext('2d')!;
     c.setTransform(dpr,0,0,canvas.height/h,0,0);
     c.clearRect(0,0,w,h);
     for(const {x,y,sprite,alpha} of this.lastStamps){
      const dx=x-camera.x;
      const p=gFrame?state.globe.projectMercator(x,y,gFrame):{
       x:(dx-Math.round(dx/MERCATOR_WORLD_WIDTH)*MERCATOR_WORLD_WIDTH)/scale+w/2,
       y:(camera.y-y)/scale+h/2,visible:true,limb:1};
      if(!p.visible)continue;
      c.globalAlpha=alpha*Math.min(1,Math.max(0,(p.limb-.07)/.22));
      c.drawImage(sprite.canvas,p.x-sprite.anchorX,p.y-sprite.anchorY,sprite.w,sprite.h);
     }
    }
    this.renderedKey=key;
   }
   if(state.liveComposite&&!fade&&this.surface){
    const c=this.surface.canvas;
    // A hot-loaded component has its own bundle and no shared active viewport.
    placeMapCanvas(c,'cities',ctx.canvas.parentElement??undefined);
    c.style.display=state.cities||this.lastStamps.length?'block':'none';
    return;
   }
   ctx.drawImage(this.surface?.canvas??this.canvas!,0,0,w,h);
  }
 }
 static drawGlobeRows(ctx,camera,state,gFrame:GlobeFrame,euRows:any[],globalRows:any[],minorRows:any[]=[],outBoxes?:CityScreenBox[]){
  const {width:w,height:h}=state;
  const precision=fieldPrecision(camera,state,gFrame);
  const baseAlpha=ctx.globalAlpha;
  const placed:Array<[number,number,number,number]>=[];
  const canPlace=(x:number,y:number,rw:number,rh:number)=>{
   for(let k=0;k<placed.length;k++){
    const b=placed[k];
    if(x<b[2]&&x+rw>b[0]&&y<b[3]&&y+rh>b[1])return false;
   }
   placed.push([x,y,x+rw,y+rh]);
   return true;
  };
  ctx.save();
  ctx.imageSmoothingEnabled=true;
  ctx.imageSmoothingQuality='high';
  // Prioritize capitals & European cities first, then global metropolises, then minor cities
  const drawItem=(city:any,isGlobal:boolean,fade=1)=>{
   const proj=isGlobal
    ? state.globe.projectLonLat(city.lonRad,city.latRad,gFrame)
    : state.globe.projectMercator(city.x,city.y,gFrame);
   if(!proj.visible||proj.limb<0.07)return;
   if(proj.x<-160||proj.x>w+40||proj.y<-30||proj.y>h+30)return;
   // Zoom-adaptive density filter for clean orbital cartography
   if(isGlobal)fade*=globalCityReveal(city,precision.projectedMetres);
   if(fade<=.005)return;
   const sp=getCitySprite(city,2,state.mapStyle);
   const pad=city.minor?2:0;
   const bx=proj.x-sp.anchorX+4-pad,by=proj.y-sp.anchorY+3-pad,bw=sp.w-6+pad*2,bh=sp.h-6+pad*2;
   if(!canPlace(bx,by,bw,bh))return;
   const limbAlpha=Math.min(1,Math.max(0,(proj.limb-0.07)/0.22));
   ctx.globalAlpha=baseAlpha*limbAlpha*fade;
   ctx.drawImage(sp.canvas,proj.x-sp.anchorX,proj.y-sp.anchorY,sp.w,sp.h);
   outBoxes?.push({x:proj.x-sp.anchorX,y:proj.y-sp.anchorY,w:sp.w,h:sp.h,major:!city.minor,city});
  };
  const euReveals=getCityRevealScales(euRows),effScale=precision.projectedMetres;
  for(let i=0;i<euRows.length;i++){
   const rev=euReveals[i];
   const city=euRows[i];
   drawItem(city,!!city.global,city.global?1:cityReveal(effScale,rev));
  }
  for(let i=0;i<globalRows.length;i++)drawItem(globalRows[i],true);
  const minorFade=minorCityOpacity(precision.groundMetres);
  if(minorFade>0.01){
   for(let i=0;i<minorRows.length;i++)drawItem(minorRows[i],false,minorFade);
  }
  ctx.restore();
 }
 static drawRows(ctx,camera,state,rows,gFrame:GlobeFrame|null=null,outBoxes?:CityScreenBox[]){
  const {width:w,height:h}=state;
  const majorRows=rows.filter((r:any)=>!r.minor);
  const precision=fieldPrecision(camera,state,gFrame);
  const revealScales=getCityRevealScales(majorRows),effScale=precision.projectedMetres;
  const minorFade=minorCityOpacity(precision.groundMetres);
  const baseAlpha=ctx.globalAlpha;
  ctx.save();
  ctx.imageSmoothingEnabled=true;
  ctx.imageSmoothingQuality='high';
  let majorIdx=0;
  for(let i=0;i<rows.length;i++){
   const city=rows[i];
   const reveal=city.minor?Infinity:revealScales[majorIdx++];
   let alpha=city.minor?minorFade:1;
   if(Number.isFinite(reveal)){
    const hi=reveal*1.18,lo=reveal*0.76;
    if(effScale>=hi)continue;
    if(effScale>lo){
     const t=(hi-effScale)/(hi-lo);
     alpha=t*t*(3-2*t);
    }
   }
   if(alpha<=0.01)continue;
   const point=city;
   let x:number,y:number,limbAlpha=1;
   if(gFrame&&state.globe){
    const proj=state.globe.projectMercator(point.x,point.y,gFrame);
    if(!proj.visible||proj.limb<0.07)continue;
    x=proj.x;y=proj.y;
    limbAlpha=Math.min(1,Math.max(0,(proj.limb-0.07)/0.22));
   }else{
    x=(point.x-camera.x)/camera.scale+w/2;y=(camera.y-point.y)/camera.scale+h/2;
   }
   if(x<-180||x>w+40||y<-30||y>h+30)continue;
   const sp=getCitySprite(city,2,state.mapStyle);
   ctx.globalAlpha=baseAlpha*alpha*limbAlpha;
   ctx.drawImage(sp.canvas,x-sp.anchorX,y-sp.anchorY,sp.w,sp.h);
   outBoxes?.push({x:x-sp.anchorX,y:y-sp.anchorY,w:sp.w,h:sp.h,major:!city.minor,city});
  }
  ctx.restore();
 }
};
