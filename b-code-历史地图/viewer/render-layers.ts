import type {MapLayerFlags,MapViewSettings} from '../../../2026-052-NomosCore/b-code-图引擎/src/index.js';
import {DEG,GlobeCamera,lonLatToMercator,NomosGlobeGLSL,NomosGlobeUniforms,prepareWebGLPrograms,type GlobeFrame} from '../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';
import type {Camera,FrameConfig,Point} from '../../b-code-共享组件/media/src/engine-types.js';
import {defaultSunsetAt,sunsetLongitudeForView} from '../../b-code-共享组件/media/src/globe-math.js';
import {filmSunLongitude} from '../../b-code-拍照模式/contracts/film-lighting.js';
import type {HistoryFootprint} from '../contracts/journey.js';
import type {HistoricalTimeline} from '../contracts/project.js';

export interface HistoricalShot {
 camera:Camera;
 globe:GlobeCamera;
}

// Use the complete project even for a slice. Panning to an event must not
// move the sun, and daylight must cover both early and later mainland borders.
export function historicalFilmLighting(t:HistoricalTimeline,camera:Camera,periods:HistoryFootprint[]=[]){
 const overlaps=(start:string,until:string)=>start<=t.endDate&&t.startDate<until;
 const border:Point[]=[];
 for(const period of periods){
  if(!overlaps(period.start,period.until))continue;
  for(const [lon,lat] of period.outline){
   const {x,y}=lonLatToMercator(lon*DEG,lat*DEG);
   border.push([x,y]);
  }
 }
 if(!border.length&&!t.regionCountry){
  for(const period of t.boundaries??[]){
   if(!overlaps(period.from,period.until))continue;
   for(const area of period.territories)for(const ring of area.rings)for(const point of ring)border.push(point);
  }
 }
 const sunLon=border.length?filmSunLongitude(border):sunsetLongitudeForView(camera,...t.resolution,defaultSunsetAt*2-1);
 return {globeLighting:'solar' as const,sunLon,sunLonFromScene:false};
}

// Preserve the host view, including new field flags. Only translate old Studio
// spelling when a caller did not already provide the corresponding host key.
export function historicalFrameView(config:FrameConfig):MapViewSettings{
 const {layers={},historyDate:_,camera,...view}=config as FrameConfig&{historyDate?:string|null};
 const flags:MapLayerFlags={...layers};
 for(const key of ['height','landscape','economy','population','ethnicity','water','traffic','divides','events'] as const){
  const legacy=layers[key+'Overlay']??(key==='events'?layers.eventOverlay:undefined);
  if(flags[key]===undefined&&typeof legacy==='boolean')flags[key]=legacy;
 }
 if(flags.regionFill===undefined&&typeof config.regionFill==='boolean')flags.regionFill=config.regionFill;
 // seekHistoryDate owns the snapshot. Reapplying a saved calendar date here
 // would discard the host's effective snapshot date on every video frame.
 return {...view,layers:flags,projection:'globe',globePitch:0};
}

// Some GPU paths return black outside the Mercator texture. Only extend
// sea colour into missing Arctic pixels, without replacing painted pixels.
export function arcticRegion(terrain:{width:number;height:number},globe:GlobeCamera,frame:GlobeFrame){
 const pole=globe.projectLonLat(0,Math.PI/2,frame);
 if(!pole.visible)return;
 // Leave space for the texture's last filtered texels just below 85°.
 const rimLatitude=84.4*DEG;
 const rim=Array.from({length:48},(_,i)=>globe.projectLonLat(i*Math.PI/24,rimLatitude,frame));
 const sx=terrain.width/frame.width,sy=terrain.height/frame.height;
 const samples=rim.filter(p=>p.visible&&p.x>=0&&p.x<frame.width&&p.y>=0&&p.y<frame.height);
 if(samples.length<3)return;
 const x=Math.max(0,Math.floor(Math.min(...samples.map(p=>p.x))*sx)-2);
 const y=Math.max(0,Math.floor(Math.min(...samples.map(p=>p.y))*sy)-2);
 const right=Math.min(terrain.width,Math.ceil(Math.max(...samples.map(p=>p.x))*sx)+2);
 const bottom=Math.min(terrain.height,Math.ceil(Math.max(...samples.map(p=>p.y))*sy)+2);
 if(right<=x||bottom<=y)return;
 return {x,y,width:right-x,height:bottom-y,
   rim:new Int32Array(samples.flatMap(p=>[Math.floor(p.x*sx)-x,Math.floor(p.y*sy)-y]))};
}

// MODE-HISTORY-013. Sample the current composite, never a previous frame.
// WebGL rows are bottom-up, uploaded canvas texels and rim coordinates top-down.
async function createWaterPass(){
 const canvas=new OffscreenCanvas(1,1);
 const gl=canvas.getContext('webgl2',{failIfMajorPerformanceCaveat:true,alpha:true,premultipliedAlpha:true,antialias:false,depth:false});
 if(!gl)throw Error('北极补色需要 WebGL2');
 const programs=prepareWebGLPrograms(gl);
 const program=programs.link(`#version 300 es
 void main(){
  vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
  gl_Position=vec4(p*2.-1.,0.,1.);
 }`,`#version 300 es
 precision highp float;
 precision highp int;
 ${NomosGlobeGLSL}
 uniform highp sampler2D source;
 uniform ivec2 rim[48];
 uniform int count;
 uniform vec2 origin,screen;
 out vec4 color;
 void main(){
  ivec2 size=textureSize(source,0);
  ivec2 cell=ivec2(int(gl_FragCoord.x),size.y-1-int(gl_FragCoord.y));
  vec4 pixel=texelFetch(source,cell,0);
  if(pixel.a==0.||any(greaterThan(pixel.rgb,vec3(0.))))discard;
  vec2 p=origin+vec2(cell)+.5;
  GlobeHit hit=globeIntersect(vec2(p.x,screen.y-p.y),screen);
  if(!hit.hit||hit.normalEcef.z<sin(radians(84.4)))discard;
  vec3 weighted=vec3(0.);
  float total=0.;
  for(int i=0;i<count;i++){
    vec3 sea=texelFetch(source,rim[i],0).rgb;
    if(all(equal(sea,vec3(0.))))continue;
    vec2 d=vec2(rim[i]-cell);
    float w=1./(1.+dot(d,d));
    weighted+=w*sea;
    total+=w;
  }
  if(total<=0.)discard;
  color=vec4(weighted/total,1.);
 }`);
 await programs.ready();
 const texture=gl.createTexture();
 gl.bindTexture(gl.TEXTURE_2D,texture);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
 gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL,gl.NONE);
 const loc=(name:string)=>gl.getUniformLocation(program,name);
 const origin=loc('origin'),screen=loc('screen'),rimLoc=loc('rim[0]'),count=loc('count');
 return {
  dispose(){gl.deleteTexture(texture);gl.deleteProgram(program);gl.getExtension('WEBGL_lose_context')?.loseContext();},
  draw(terrain:HTMLCanvasElement|OffscreenCanvas,frame:GlobeFrame,rect:NonNullable<ReturnType<typeof arcticRegion>>){
   if(gl.isContextLost())throw Error('北极补色 GPU 上下文丢失');
   const {width,height,x,y,rim}=rect;
   if(canvas.width!==width||canvas.height!==height){
    canvas.width=width;canvas.height=height;
   }
   gl.viewport(0,0,width,height);
   gl.pixelStorei(gl.UNPACK_SKIP_PIXELS,x);
   gl.pixelStorei(gl.UNPACK_SKIP_ROWS,y);
   gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,width,height,0,gl.RGBA,gl.UNSIGNED_BYTE,terrain);
   gl.useProgram(program);
   NomosGlobeUniforms.bind(gl,program,frame);
   gl.uniform2f(origin,x,y);
   gl.uniform2f(screen,terrain.width,terrain.height);
   gl.uniform2iv(rimLoc,rim);
   gl.uniform1i(count,rim.length/2);
   gl.clear(gl.COLOR_BUFFER_BIT);
   gl.drawArrays(gl.TRIANGLES,0,3);
   const ctx=terrain.getContext('2d') as CanvasRenderingContext2D|OffscreenCanvasRenderingContext2D;
   ctx.save();
   ctx.resetTransform();
   ctx.globalAlpha=1;ctx.globalCompositeOperation='source-atop';ctx.filter='none';
   ctx.drawImage(canvas,x,y);
   ctx.restore();
  }
 };
}

export function createArcticWater(){
 let pass:ReturnType<typeof createWaterPass>|undefined;
 return {
  async draw(terrain:OffscreenCanvas|HTMLCanvasElement,globe:GlobeCamera,frame:GlobeFrame){
   const region=arcticRegion(terrain,globe,frame);
   if(!region)return;
   const active=pass??=createWaterPass();
   const renderer=await active;
   if(active===pass)renderer.draw(terrain,frame,region);
  },
  dispose(){void pass?.then(p=>p.dispose(),()=>{});pass=undefined;}
 };
}
