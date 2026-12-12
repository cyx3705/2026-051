import type {NomosMap} from '../../../2026-052-NomosCore/b-code-图引擎/src/nomos-map.js';
import {DEG,GlobeCamera,GlobeEyeAdaptation,mercatorToLonLat,type GlobeFrame} from '../../../2026-052-NomosCore/b-code-图引擎/src/globe.js';
import {drawMapHud,hudGroundScale} from '../../../2026-052-NomosCore/b-code-图引擎/src/map-hud.js';
import {nomosFont} from '../../../2026-052-NomosCore/b-code-图引擎/src/dom.js';
import {photoMap} from './photo-map.js';
import {photoOwnership} from '../contracts/country-photo.js';
import {photoFilm,stages,filmLayers,layerNames,filmCamera,filmFrame,filmShot,filmSunLongitude,type PhotoFilmScene,type FilmCity,type CountryProfile,type Stage} from '../contracts/photo-video.js';

const {width:w,height:h}=photoFilm;
// Match the viewer's settled exposure at each pose, independent of render order and speed.
function meterShot(pose:GlobeFrame){
 new GlobeEyeAdaptation().update(pose,0);
}
function surface(){
 const canvas=document.createElement('canvas');
 canvas.width=w;canvas.height=h;
 return canvas.getContext('2d')!;
}

const margin=Math.round(28*w/1920);
function panel(ctx:CanvasRenderingContext2D,width:number,height:number){
 ctx.save();
 ctx.shadowColor='rgba(19,25,22,.36)';ctx.shadowBlur=24;ctx.shadowOffsetY=8;
 ctx.fillStyle='rgba(249,245,233,.98)';ctx.fillRect(0,0,width,height);
 ctx.restore();
 ctx.strokeStyle='#282d27';ctx.lineWidth=2;ctx.strokeRect(0,0,width,height);
 ctx.strokeStyle='#a9874c';ctx.lineWidth=1;ctx.strokeRect(6,6,width-12,height-12);
 ctx.fillStyle='#977137';
 for(const x of [14,width-14])for(const y of [14,height-14]){
  ctx.fillRect(x-2,y-2,4,4);
 }
 ctx.textBaseline='middle';
 ctx.textAlign='left';
}

// Fade each panel as a single image, keeping the flag, paper and text together.
function noteRenderer(p:CountryProfile,flag?:HTMLImageElement){
 const width=708,pad=44,lineHeight=55;
 const chapterHeight=(lines:string[])=>lines.length*lineHeight+68;
 const paper=document.createElement('canvas');
 paper.width=width+2*pad;
 paper.height=Math.max(278,...Object.values(p.chapters).map(chapterHeight))+2*pad;
 const ctx=paper.getContext('2d')!;
 function begin(){
  ctx.clearRect(0,0,paper.width,paper.height);
  ctx.save();ctx.translate(pad,pad);
 }
 function place(out:CanvasRenderingContext2D,y:number,alpha:number){
  ctx.restore();
  out.save();out.globalAlpha=alpha;
  out.drawImage(paper,margin-pad,y-pad);
  out.restore();
 }
 function country(){
  panel(ctx,width,278);
  if(flag)ctx.drawImage(flag,56,32,128,96);
  else{
   const stripe=(p.vertical?160:96)/p.stripes.length;
   p.stripes.forEach((ink,i)=>{
    ctx.fillStyle=ink;
    if(p.vertical)ctx.fillRect(40+i*stripe,32,stripe,96);
    else ctx.fillRect(40,32+i*stripe,160,stripe);
   });
  }
  ctx.strokeStyle='#48372655';ctx.strokeRect(flag?56:40,32,flag?128:160,96);
  ctx.fillStyle='#222a25';ctx.font=nomosFont(50,600);ctx.fillText(p.name,232,57,436);
  ctx.fillStyle='#765934';ctx.font=nomosFont(31);ctx.fillText(p.nativeName,234,111,436);
  ctx.fillStyle='#b49762';ctx.fillRect(40,151,width-80,1);
  ctx.fillStyle='#32372e';ctx.font=nomosFont(34);
  p.introduction.forEach((line,i)=>ctx.fillText(line,40,189+i*46,width-80));
 }
 function title(stage:Exclude<Stage,'complete'>,y:number,alpha:number){
  ctx.save();ctx.globalAlpha=alpha;
  ctx.fillStyle='#302d23';ctx.font=nomosFont(52,600);
  ctx.textAlign='center';ctx.fillText(layerNames[stage],111,y);
  ctx.restore();
 }
 function paragraph(lines:string[],alpha:number,offset:number){
  if(!alpha)return;
  ctx.save();ctx.globalAlpha=alpha;
  lines.forEach((line,i)=>{
   ctx.font=nomosFont(35,i===0?600:400);
   ctx.fillStyle=i===0?'#60441e':'#272e29';
   ctx.fillText(line,64,64+i*lineHeight+offset,width-98);
  });
  ctx.restore();
 }
 return (out:CanvasRenderingContext2D,f:ReturnType<typeof filmFrame>)=>{
  if(f.card){
   begin();country();
   place(out,145-20*(1-f.card),f.card);
  }
  if(!f.noteOpacity)return;
  begin();
  let height=110;
  if(f.mode==='peel'&&f.stage!=='complete'){
   panel(ctx,222,height);
   ctx.beginPath();ctx.rect(12,10,198,height-20);ctx.clip();
   if(f.previous!=='complete')title(f.previous,57-64*f.textOpacity,f.previousOpacity);
   title(f.stage,57+64*(1-f.textOpacity),f.textOpacity);
  }else{
   const before=f.previous==='blank'||f.previous==='complete'?null:p.chapters[f.previous];
   const after=f.stage==='complete'||f.stage==='blank'?null:p.chapters[f.stage];
   const oldHeight=before?chapterHeight(before):height;
   const newHeight=after?chapterHeight(after):oldHeight;
   height=oldHeight+(newHeight-oldHeight)*f.resize;
   const span=before?width:222+(width-222)*f.resize;
   panel(ctx,span,height);
   ctx.beginPath();ctx.rect(12,10,span-24,height-20);ctx.clip();
   ctx.save();ctx.globalAlpha=before?1:f.resize;
   ctx.fillStyle='#a17d40';ctx.fillRect(34,38,4,height-76);
   ctx.restore();
   if(before)paragraph(before,f.previousOpacity,-14*(1-f.previousOpacity));
   else title('blank',57-14*(1-f.previousOpacity),f.previousOpacity);
   if(after)paragraph(after,f.textOpacity,14*(1-f.textOpacity));
  }
  place(out,h-margin-height+16*(1-f.noteOpacity),f.noteOpacity);
 };
}

// Move a slanted edge through the projected country. At the political/economic switch,
// leave a narrow strip of bare administrative lines between the two fields.
const sweepSlope=.52;
function sweep(ctx:CanvasRenderingContext2D,outline:Path2D,from:number,to:number,
               next:HTMLCanvasElement,progress:number,reverse:boolean){
 if(progress<=0)return;
 if(progress>=1){ctx.drawImage(next,0,0);return;}
 const slope=sweepSlope;
 const edge=from+(to-from)*(reverse?1-progress:progress);
 const side=reverse?w:0;
 ctx.save();
 ctx.beginPath();ctx.moveTo(side,0);ctx.lineTo(edge,0);
 ctx.lineTo(edge-h*slope,h);ctx.lineTo(side,h);ctx.closePath();ctx.clip();
 ctx.drawImage(next,0,0);
 ctx.clip(outline,'evenodd');
 ctx.translate(edge,0);ctx.rotate(Math.atan(slope));
 const glow=ctx.createLinearGradient(0,0,reverse?42:-42,0);
 glow.addColorStop(0,'rgba(255,238,177,.92)');
 glow.addColorStop(.065,'rgba(255,230,163,.75)');
 glow.addColorStop(.09,'rgba(44,32,15,.26)');
 glow.addColorStop(1,'rgba(44,32,15,0)');
 ctx.fillStyle=glow;ctx.fillRect(-42,-100,84,h*1.4);
 ctx.restore();
}

async function prepare(map:NomosMap,scene:PhotoFilmScene,signal:AbortSignal){
 const {rings,displayQuality,profile}=scene;
 const {gpu,cities,state,globe}=map.renderer;
 state.countryPaintMap=photoMap(scene.photoEdits);
 if(!gpu)throw Error('视频需要 WebGL2 地图渲染');
 const logo=new Image();logo.src='/logo.svg';
 const flag=profile?.flagImage?new Image():undefined;
 if(flag)flag.src=profile!.flagImage!;
 await Promise.all([logo.decode(),document.fonts.ready,flag?.decode()]);
 const camera=filmCamera(rings);
 // Build the settled outline before choosing sunlight. Projection does not
 // depend on lighting, and the film camera stays north-up for these layers.
 const projection=new GlobeCamera();
 projection.pitch=0;
 projection.syncFromMercator(camera);
 const layout=projection.frame(w,h);
 const editedBorder:PhotoFilmScene['rings'][number]=[];
 let outline=new Path2D();
 let from=Infinity,to=-Infinity;
 function project(ring:PhotoFilmScene['rings'][number],path:Path2D,required:boolean){
  ring.forEach(([x,y],i)=>{
   const p=projection.projectMercator(x,y,layout);
   if(!p.visible&&required)throw Error('国土超出球面镜头');
   const offset=p.x+p.y*sweepSlope;
   if(required){from=Math.min(from,offset);to=Math.max(to,offset);}
   if(i)path.lineTo(p.x,p.y);else path.moveTo(p.x,p.y);
  });
  path.closePath();
 }
 for(const ring of rings.slice(0,scene.baseRings??rings.length))project(ring,outline,true);
 // Resolve overlapping edits in order, including regions given away by the subject.
 const regions=photoOwnership(scene.photoEdits??[]).regions;
 if(regions.length){
  const mask=surface();mask.fill(outline,'evenodd');
  for(const edit of regions){
   const include=edit.destination===scene.subjectId;
   mask.globalCompositeOperation=include?'source-over':'destination-out';
   for(const polygon of edit.geometry){
    const path=new Path2D();
    for(const ring of polygon)project(ring,path,include);
    mask.fill(path,'evenodd');
   }
  }
  const pixels=mask.getImageData(0,0,w,h).data;
  outline=new Path2D();
  let area=0;
  for(let y=0;y<h;y++){
   let start=-1;
   for(let x=0;x<=w;x++){
    if(x<w&&pixels[4*(y*w+x)+3]>=128){if(start<0)start=x;}
    else if(start>=0){
     outline.rect(start,y,x-start,1);
     // Use the final mask, so ceded territory cannot shift the light.
     for(const edge of [start,x]){
      const point=projection.unproject(edge,y+.5,layout);
      if(point.hit)editedBorder.push([point.x,point.y]);
     }
     area+=x-start;
     start=-1;
    }
   }
  }
  if(!area)throw Error('当前国家没有可见领土');
 }

 const view={width:w,height:h,projection:'globe' as const,displayQuality,
  globeLighting:'solar' as const,sunLon:filmSunLongitude(regions.length?editedBorder:rings.flat()),
  historyDate:null,contourDetail:true,highlightCountry:null,soloHighlight:false};
 const settled={camera,pitch:0,bearing:0};
 async function render(layers:ReturnType<typeof filmLayers>,shot=settled){
  signal.throwIfAborted();
  const removeMeter=map.prepareFrame(({globeFrame})=>{if(globeFrame)meterShot(globeFrame);});
  // Bearing lives on the globe itself, outside renderFrame's view settings.
  const previousBearing=globe.bearing;
  try{
   globe.bearing=shot.bearing*DEG;
   const frame=await map.renderFrame({...view,camera:shot.camera,globePitch:shot.pitch,layers});
   if(!gpu.globalReady||gpu.error||gpu.paletteError||gpu.gl.isContextLost())throw Error(gpu.error||gpu.paletteError||'地图渲染未就绪');
   return frame;
  }finally{globe.bearing=previousBearing;removeMeter();}
 }

 // Capture the standard political map, without a country highlight or custom ink.
 const standard=filmLayers('complete');
 const output=await render(standard);
 const complete=surface();complete.drawImage(output,0,0);
 const pose=projection.frame(w,h,view.globeLighting,view.sunLon);
 meterShot(pose);
 // Draw labels last so text crossing the mask edge stays intact. Both sets share one globe pose.
 const allLabels=surface(),foreignLabels=surface();
 const cityState={...state,cities:true,globeFrame:pose};
 cities.draw(allLabels,camera,cityState);
 const inside=(city:{x:number;y:number})=>{
  const p=globe.projectMercator(city.x,city.y,pose);
  return p.visible&&foreignLabels.isPointInPath(outline,p.x,p.y,'evenodd');
 };
 // Read the settled label layout before the foreign-only pass replaces it.
 const cityLabels:FilmCity[]=[];
 if(!profile){
  for(const {city} of cities.lastScreenBoxes){
   const name=city.zhName||city.name;
   if(!name||!inside(city))continue;
   const {lon,lat}=mercatorToLonLat(city.x,city.y);
   cityLabels.push({name,lon:+(lon/DEG).toFixed(4),lat:+(lat/DEG).toFixed(4)});
   if(cityLabels.length===24)break;
  }
 }
 cities.draw(foreignLabels,camera,cityState,{domain:outline,opacity:[0,1],group:city=>inside(city)?0:1});
 const base=surface();
 base.drawImage(await render({...standard,cities:false}),0,0);
 function snapshot(source:CanvasImageSource,showCities:boolean){
  const ctx=surface();
  ctx.drawImage(base.canvas,0,0);
  ctx.save();ctx.clip(outline,'evenodd');ctx.drawImage(source,0,0);ctx.restore();
  ctx.drawImage(showCities?allLabels.canvas:foreignLabels.canvas,0,0);
  return ctx.canvas;
 }

 const layers={} as Record<Stage,HTMLCanvasElement>;
 layers.complete=complete.canvas;
 for(const stage of stages){
  if(stage==='complete'||stage==='cities')continue;
  const flags=filmLayers(stage);
  const source=await render({...flags,cities:false});
  layers[stage]=snapshot(source,flags.cities);
  if(stage==='economy')layers.cities=snapshot(source,true);
 }
 const plain=snapshot(await render({...standard,regionFill:false,cities:false}),true);
 const ctx=output.getContext('2d')!;
 const drawNotes=profile?noteRenderer(profile,flag):undefined;
 async function renderAt(time:number){
  if(!drawNotes||!profile)throw Error('缺少视频介绍');
  const frame=filmFrame(time);
  const shot=filmShot(camera,time);
  if(shot.camera!==camera){
   await render(standard,shot);
  }else if(frame.blend===1){
   ctx.drawImage(layers[frame.stage],0,0);
  }else{
   ctx.drawImage(layers[frame.previous],0,0);
   const reverse=frame.mode!=='peel';
   const swapping=frame.previous==='complete'||frame.stage==='complete';
   const lead=swapping ? .12 : 0;
   const progress=frame.blend*(1+lead);
   if(swapping)sweep(ctx,outline,from,to,plain,progress,reverse);
   sweep(ctx,outline,from,to,layers[frame.stage],progress-lead,reverse);
  }
  drawNotes(ctx,frame);
  const {x,y,scale}=shot.camera;
  const ground=hudGroundScale(scale,mercatorToLonLat(x,y).lat);
  drawMapHud(ctx,shot.camera,w,frame.hudTime,0,ground,profile.name,logo);
 }
 return {renderAt,cityLabels,reference(stage:Stage){
  if(!stages.includes(stage)||stage==='blank')throw Error('无效的参考图层');
  return layers[stage].toDataURL('image/jpeg',.95).split(',')[1];
 }};
}

export function photoFilmRenderer(map:NomosMap,signal:AbortSignal){
 let draw:Awaited<ReturnType<typeof prepare>>|undefined;
 return {
  async load(scene:PhotoFilmScene){draw=await prepare(map,scene,signal);return draw.cityLabels;},
  renderAt(time:number){
   if(!draw)throw Error('请先加载国家视频');
   return draw.renderAt(time);
  },
  reference(stage:Stage){
   if(!draw)throw Error('请先加载国家地图');
   return draw.reference(stage);
  },
 };
}
