import {apiFetch} from '../src/viewer-runtime.js';
import {mercatorToLonLat,type GlobeCamera,type GlobeFrame} from '../../b-code-共享组件/media/src/globe-math.js';
import {nearestTerrainChart,projectTerrain,terrainNativeLatitude,westwardMaxPixelMetres,
 westwardMaxViewMetres,westwardTerrainEndpoint,westwardTileAvailable,westwardTileBatchSize,
 westwardTileBytes,westwardTileMetres,westwardTileSide,type TerrainChart} from '../contracts/westward-terrain.js';

type Camera = {x:number;y:number;scale:number};
type View = {width:number;height:number;fullWidth?:number;globe?:GlobeCamera;frame?:GlobeFrame|null;resolution:number};
type Tile = {x:number;y:number;key:string};
type Plan = {key:string;chart:TerrainChart;tiles:Tile[];west:number;east:number;south:number;north:number;
 extent:[number,number,number,number];focus:{x:number;y:number}};
type Atlas = {key:string;chart:TerrainChart;texture:WebGLTexture;bounds:[number,number,number,number]};
type Motion = {x:number;y:number;at:number;chart?:TerrainChart};
type Priority = 'visible'|'ahead';
type Request = {controller:AbortController;priority:Priority;tiles:Tile[];task:Promise<void>};

export function terrainSuperResolutionEnabled(state:{
 dataset:string;layer:string;terrainSuperResolution?:boolean;heightOverlay?:boolean;frontfieldOverlay?:boolean;
}){
 return state.dataset==='europe'&&state.terrainSuperResolution!==false&&!state.frontfieldOverlay&&
  (state.layer==='height'||(state.layer==='background'&&state.heightOverlay===true));
}

export function warmWestwardTerrain(){
 void apiFetch(westwardTerrainEndpoint,{
  method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'warmup'}),
 }).catch(()=>{});
}

export function westwardGroundScale(camera:Camera,center?:{lat:number}|null){
 const {lat}=center??mercatorToLonLat(camera.x,camera.y);
 return camera.scale*Math.max(Math.cos(terrainNativeLatitude),Math.cos(lat));
}

export function planWestwardTerrain(camera:Camera,view:View):Plan|null {
 const center=view.frame??mercatorToLonLat(camera.x,camera.y);
 const groundScale=westwardGroundScale(camera,center);
 if(groundScale*view.width/Math.max(1,view.resolution)>=westwardMaxPixelMetres||
    groundScale*Math.max(view.fullWidth??view.width,view.height)>=westwardMaxViewMetres)return null;
 const tileMetres=westwardTileMetres;
 const geographic=(x:number,y:number)=>{
  const point=view.frame&&view.globe?view.globe.unproject(x,y,view.frame):
   mercatorToLonLat(camera.x+(x-view.width/2)*camera.scale,camera.y+(view.height/2-y)*camera.scale);
  if('hit' in point&&!point.hit)return null;
  return point;
 };
 const corners=[];
 for(let y=0;y<=2;y++)for(let x=0;x<=2;x++){
  const point=geographic(x*view.width/2,y*view.height/2);
  if(point)corners.push(point);
 }
 if(!corners.length)return null;
 const latitudes=corners.map(({lat})=>lat);
 if(Math.min(...latitudes)>terrainNativeLatitude||Math.max(...latitudes)<-terrainNativeLatitude)return null;
 const chart=nearestTerrainChart(center.lon,center.lat);
 const projected=corners.map(({lon,lat})=>projectTerrain(lon,lat,chart));
 const cols=projected.map(point=>point.x),rows=projected.map(point=>point.y);
 const extent:[number,number,number,number]=[Math.min(...cols),Math.min(...rows),Math.max(...cols),Math.max(...rows)];
 const [loX,loY,hiX,hiY]=extent.map(value=>Math.floor(value/tileMetres));
 if(hiX-loX>32||hiY-loY>32)return null;
 const tiles:Tile[]=[];
 for(let y=loY;y<=hiY;y++)for(let x=loX;x<=hiX;x++){
  if(westwardTileAvailable(x+chart.tileX,y+chart.tileY))tiles.push({x,y,key:tileKey(chart,x,y)});
 }
 if(!tiles.length)return null;
 const focus=projectTerrain(center.lon,center.lat,chart);
 const distance=({x,y}:Tile)=>Math.hypot(x+.5-focus.x/tileMetres,y+.5-focus.y/tileMetres);
 tiles.sort((a,b)=>distance(a)-distance(b));
 return {key:[chart.id,loX,loY,hiX,hiY].join(':'),chart,tiles,west:loX,south:loY,east:hiX+1,north:hiY+1,extent,focus};
}

const tileKey=(chart:TerrainChart,x:number,y:number)=>`${x+chart.tileX}_${y+chart.tileY}`;

/** Take the first few authorized tiles the moving viewport will enter. */
export function lookAheadWestward(plan:Plan,previous:Motion|undefined,now:number):Tile[]{
 if(!previous||(previous.chart&&previous.chart!==plan.chart))return [];
 const tileMetres=westwardTileMetres;
 const seconds=(now-previous.at)/1000;
 if(seconds<.05||seconds>.6)return [];
 const x=plan.focus.x-previous.x,y=plan.focus.y-previous.y;
 const distance=Math.hypot(x,y);
 if(distance<25)return [];
 const factor=Math.min(4/seconds,2*tileMetres/distance);
 const found:Tile[]=[];
 const seen=new Set(plan.tiles.map(tile=>tile.key));
 const [west,south,east,north]=plan.extent;
 for(const fraction of [.2,.4,.7,1]){
  const dx=x*factor*fraction,dy=y*factor*fraction;
  const extra:Tile[]=[];
  for(let row=Math.floor((south+dy)/tileMetres);row<=Math.floor((north+dy)/tileMetres);row++){
   for(let col=Math.floor((west+dx)/tileMetres);col<=Math.floor((east+dx)/tileMetres);col++){
    const key=tileKey(plan.chart,col,row);
    if(seen.has(key)||!westwardTileAvailable(col+plan.chart.tileX,row+plan.chart.tileY))continue;
    seen.add(key);
    extra.push({x:col,y:row,key});
   }
  }
  const gap=(tile:Tile)=>Math.hypot((tile.x+.5)*tileMetres-plan.focus.x-dx,
                                   (tile.y+.5)*tileMetres-plan.focus.y-dy);
  extra.sort((a,b)=>gap(a)-gap(b));
  found.push(...extra);
  if(found.length>=3)break;
 }
 return found.slice(0,3);
}

// Separable binomial low-pass at the 120 m spacing. Neighbour samples
// carry the filter across tile seams; missing tiles contribute zero residual.
const ridgeKernel=[1,4,6,4,1];
const filterRadius=ridgeKernel.length>>1;
const ridgeKernelSum=16;
const westwardReliefGain=1.55;

export function filterWestwardResidual(tileX:number,tileY:number,read:(x:number,y:number)=>Float32Array|undefined){
 const side=westwardTileSide;
 const filtered=new Float32Array(side**2);
 const center=read(tileX,tileY);
 if(!center)return filtered;
 const neighbours=Array.from({length:3},(_,row)=>Array.from({length:3},(_,col)=>read(tileX+col-1,tileY+1-row)));
 const row=new Float32Array(side+2*filterRadius);
 const horizontal=new Float32Array(side*row.length);
 for(let y=-filterRadius;y<side+filterRadius;y++){
  const rows=neighbours[y<0?0:y>=side?2:1];
  const offset=2*((y+side)%side)*side;
  for(let x=-filterRadius;x<side+filterRadius;x++){
   const tile=rows[x<0?0:x>=side?2:1];
   row[x+filterRadius]=tile?.[offset+2*((x+side)%side)+1]??0;
  }
  for(let x=0;x<side;x++){
   let sum=0;
   for(let k=0;k<ridgeKernel.length;k++)sum+=ridgeKernel[k]*row[x+k];
   horizontal[(y+filterRadius)*side+x]=sum/ridgeKernelSum;
  }
 }
 for(let i=0;i<filtered.length;i++){
  let sum=0;
  for(let k=0;k<ridgeKernel.length;k++)sum+=ridgeKernel[k]*horizontal[i+k*side];
  const elevation=center[2*i]-center[2*i+1];
  const land=Math.min(1,Math.max(0,(elevation-10)/70));
  const height=Math.max(-70,Math.min(70,sum*westwardReliefGain/ridgeKernelSum));
  const x=i%side,y=Math.floor(i/side);
  const edge=Math.min(8,neighbours[1][0]?8:x,neighbours[1][2]?8:side-1-x,neighbours[0][1]?8:y,neighbours[2][1]?8:side-1-y)/8;
  filtered[i]=height*land*land*(3-2*land)*edge*edge*(3-2*edge);
 }
 return filtered;
}

export class WestwardTerrainWindow {
 private cache=new Map<string,Float32Array>();
 private filtered=new WeakMap<Float32Array,{neighbours:number;data:Float32Array}>();
 private pending=new Map<string,Request>();
 private plan?:Plan;
 private ahead:Tile[]=[];
 private lastMotion?:Motion;
 private lastPlanAt=-Infinity;
 private exact=false;
 private pendingAtlas?:ReturnType<typeof setTimeout>;
 private dirty=new Set<string>();
 private failures=new Map<string,number>();
 private atlas?:Atlas;
 error?:string;
 get current(){return this.atlas;}
 get complete(){
  const plan=this.plan, atlas=this.atlas;
  return atlas&&plan?.key===atlas.key&&plan.tiles.every(tile=>this.cache.has(tile.key))?atlas:undefined;
 }
 get progress(){
  const tiles=this.plan?.tiles;
  return tiles?{ready:tiles.filter(tile=>this.cache.has(tile.key)).length,total:tiles.length}:undefined;
 }
 constructor(private gl:WebGL2RenderingContext,private changed:()=>void){}

 clear(){
  if(!this.plan&&!this.atlas)return;
  this.plan=undefined;
  this.lastPlanAt=-Infinity;
  for(const request of new Set(this.pending.values()))request.controller.abort();
  this.pending.clear();
  clearTimeout(this.pendingAtlas);
  this.pendingAtlas=undefined;
  this.dirty.clear();
  this.ahead=[];
  this.lastMotion=undefined;
  this.error=undefined;
  if(this.atlas)this.gl.deleteTexture(this.atlas.texture);
  this.atlas=undefined;
  this.changed();
 }

 async update(camera:Camera,view:View,exact=false,moving=false){
  const now=performance.now();
  if(!exact&&now-this.lastPlanAt<40)return;
  this.lastPlanAt=now;
  const plan=planWestwardTerrain(camera,view);
  if(!plan){this.clear();return;}
  const previous=this.plan;
  this.plan=plan;
  this.exact=exact;
  this.ahead=moving&&!exact?lookAheadWestward(plan,this.lastMotion,now):[];
  this.lastMotion={...plan.focus,at:now,chart:plan.chart};
  const visibleKeys=new Set(plan.tiles.map(tile=>tile.key));
  const wanted=new Set([...plan.tiles,...this.ahead].map(tile=>tile.key));
  for(const request of new Set(this.pending.values())){
   const promote=request.priority==='ahead'&&request.tiles.some(tile=>visibleKeys.has(tile.key)&&!this.cache.has(tile.key));
   if(!promote&&request.tiles.some(tile=>wanted.has(tile.key)&&!this.cache.has(tile.key)))continue;
   request.controller.abort();
   for(const tile of request.tiles)this.pending.delete(tile.key);
  }
  if(previous?.key!==plan.key){
   this.error=undefined;
   if(plan.tiles.some(tile=>this.cache.has(tile.key))){
    if(exact)this.rebuild(plan);
    else this.scheduleAtlas();
   }
   if(!exact)this.changed();
  }
  if(exact){
   // Export capture is deterministic. Preview scheduling never awaits this branch.
   const batch=westwardTileBatchSize;
   for(let i=0;i<plan.tiles.length;i+=batch){
    const tiles=plan.tiles.slice(i,i+batch);
    const pending=new Set(tiles.map(tile=>this.pending.get(tile.key)?.task));
    await Promise.all([...pending,this.requestTiles(tiles.filter(tile=>!this.cache.has(tile.key)&&!this.pending.has(tile.key)),'visible',plan.chart)]);
   }
   this.flushAtlas();
  }else this.pump();
 }

 private pump(){
  if(!this.plan||this.exact)return;
  const missing=({key}:Tile)=>!this.cache.has(key)&&!this.pending.has(key)&&(this.failures.get(key)??0)<=performance.now();
  const batches=new Set(this.pending.values());
  const visible=this.plan.tiles.filter(missing);
  // One batch can queue behind the running batch while the camera moves or the GPU is busy.
  const pendingVisible=[...batches].filter(request=>request.priority==='visible').length;
  for(let slot=pendingVisible;slot<2&&visible.length;slot++){
   void this.requestTiles(visible.splice(0,westwardTileBatchSize),'visible',this.plan.chart).catch(()=>{});
  }
  if(![...batches].some(request=>request.priority==='ahead')){
   void this.requestTiles(this.ahead.filter(missing),'ahead',this.plan.chart).catch(()=>{});
  }
 }

 private requestTiles(tiles:Tile[],priority:Priority,chart:TerrainChart){
  if(!tiles.length)return Promise.resolve();
  const controller=new AbortController();
  const signal=controller.signal;
  const request:Request={controller,priority,tiles,task:(async()=>{
   const response=await apiFetch(westwardTerrainEndpoint,{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({tiles:tiles.map(({x,y})=>[x+chart.tileX,y+chart.tileY]),priority}),signal,
   });
   if(!response.ok||!response.body)throw Error('120 米高程载入失败');
   const records=new Set<number>();
   const reader=response.body.getReader();
   let record=new Uint8Array(4+westwardTileBytes),offset=0;
   try{
    for(;;){
     const {value,done}=await reader.read();
     if(done)break;
     signal.throwIfAborted();
     for(let start=0;start<value.length;){
      const length=Math.min(record.length-offset,value.length-start);
      record.set(value.subarray(start,start+length),offset);
      start+=length;offset+=length;
      if(offset!==record.length)continue;
      const index=new DataView(record.buffer).getUint32(0,true);
      const data=new Float32Array(record.buffer,4);
      let finite=true;
      for(let i=0;i<data.length;i++)if(!Number.isFinite(data[i])){finite=false;break;}
      if(!tiles[index]||records.has(index)||!finite)throw Error('120 米高程瓦片无效');
      this.receiveTile(tiles[index],data);
      records.add(index);
      record=new Uint8Array(record.length);
      offset=0;
     }
    }
   }finally{
    await reader.cancel().catch(()=>{});
   }
   if(offset||records.size!==tiles.length)throw Error('120 米高程瓦片未全部就绪');
  })().catch(error=>{
   if(signal.aborted)return;
   for(const tile of tiles)if(!this.cache.has(tile.key))this.failures.set(tile.key,performance.now()+15_000);
   if(this.plan?.tiles.some(item=>tiles.some(tile=>tile.key===item.key&&!this.cache.has(tile.key)))){
    this.error=(error as Error).message;
    this.changed();
   }
   throw error;
  }).finally(()=>{
   for(const tile of tiles)if(this.pending.get(tile.key)===request)this.pending.delete(tile.key);
   if(this.lastMotion&&performance.now()-this.lastMotion.at>800)this.ahead=[];
   this.pump();
  })};
  for(const tile of tiles)this.pending.set(tile.key,request);
  return request.task;
 }

 private receiveTile(tile:Tile,data:Float32Array){
   this.cache.set(tile.key,data);
   this.failures.delete(tile.key);
   if(this.cache.size>48){
    const visible=new Set(this.plan?.tiles.map(item=>item.key));
    const spare=Array.from(this.cache.keys()).find(key=>!visible.has(key));
    if(spare!==undefined)this.cache.delete(spare);
   }
   const plan=this.plan;
   if(plan?.tiles.some(item=>item.key===tile.key)){
    this.error=undefined;
    for(const item of plan.tiles){
     if(Math.abs(item.x-tile.x)+Math.abs(item.y-tile.y)<=1&&this.cache.has(item.key))this.dirty.add(item.key);
    }
    if(!this.exact)this.scheduleAtlas();
   }
 }

 private scheduleAtlas(){
  if(this.pendingAtlas!==undefined)return;
  this.pendingAtlas=setTimeout(()=>{
   this.pendingAtlas=undefined;
   this.flushAtlas();
  },0);
 }

 private flushAtlas(){
  const plan=this.plan;
  if(!plan)return;
  if(this.atlas?.key!==plan.key)this.rebuild(plan);
  else for(const tile of plan.tiles)if(this.dirty.has(tile.key)&&this.cache.has(tile.key))this.uploadTile(plan,tile);
  this.dirty.clear();
  this.changed();
 }

 private filteredTile(plan:Plan,tile:Tile){
  const read=(x:number,y:number)=>x>=plan.west&&x<plan.east&&y>=plan.south&&y<plan.north?
   this.cache.get(tileKey(plan.chart,x,y)):undefined;
  const center=this.cache.get(tile.key)!;
  let neighbours=0;
  for(let y=-1;y<=1;y++)for(let x=-1;x<=1;x++){
   neighbours=(neighbours<<1)|Number(!!read(tile.x+x,tile.y+y));
  }
  const cached=this.filtered.get(center);
  if(cached?.neighbours===neighbours)return cached.data;
  const data=filterWestwardResidual(tile.x,tile.y,read);
  this.filtered.set(center,{neighbours,data});
  return data;
 }

 private uploadTile(plan:Plan,tile:Tile){
  const gl=this.gl;
  const data=this.filteredTile(plan,tile);
  gl.bindTexture(gl.TEXTURE_2D,this.atlas!.texture);
  gl.texSubImage2D(gl.TEXTURE_2D,0,(tile.x-plan.west)*westwardTileSide,
   (plan.north-1-tile.y)*westwardTileSide,westwardTileSide,westwardTileSide,gl.RED,gl.FLOAT,data);
 }

 private rebuild(plan:Plan){
  const gl=this.gl;
  const width=(plan.east-plan.west)*westwardTileSide;
  const height=(plan.north-plan.south)*westwardTileSide;
  if(!plan.tiles.some(tile=>this.cache.has(tile.key))){this.changed();return;}
  const data=new Float32Array(width*height);
  for(const tile of plan.tiles){
   if(!this.cache.has(tile.key))continue;
   const detail=this.filteredTile(plan,tile);
   const x0=(tile.x-plan.west)*westwardTileSide,y0=(plan.north-1-tile.y)*westwardTileSide;
   for(let y=0;y<westwardTileSide;y++){
    const start=y*westwardTileSide;
    data.set(detail.subarray(start,start+westwardTileSide),(y0+y)*width+x0);
   }
  }
  const texture=this.atlas?.texture??gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D,texture);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.R32F,width,height,0,gl.RED,gl.FLOAT,data);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
  const tileMetres=westwardTileMetres;
  this.atlas={key:plan.key,chart:plan.chart,texture,bounds:[plan.west*tileMetres,plan.south*tileMetres,
   plan.east*tileMetres,plan.north*tileMetres]};
 }
}
