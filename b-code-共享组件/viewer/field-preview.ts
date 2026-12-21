import {polityPartitionStyle} from '../map/polity-style.js';
import {fieldRender,globePoseKey,globeVectorView,NomosGlobeUniforms,prepareWebGLPrograms,apiFetch,compilePolityField,type FieldSource,claimed,controlled,admitted}
 from '../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';
import {fieldDay,layerGrid,type GridDescriptor,type GridWindow}
 from '../../../2026-052-NomosCore/b-code-图引擎/contracts/index.js';
import type {MapLayerDrawContext as Frame,NomosMap,MapCatalog} from '../../../2026-052-NomosCore/b-code-图引擎/src/index.js';

type Entry=NonNullable<MapCatalog['fieldDirectory']>[number]['fields'][number];
type Layer=Parameters<NomosMap['previewLayer']>[0];
type Geometry={
 origin:readonly [number,number];vertices:Float32Array;primitive?:'lines'|'triangles'|'points';
 spans:readonly {first:number;count:number;ink:{rgb:readonly [number,number,number];alpha:number}}[];
};
type Draw=(frame:Frame,date:string)=>void;
type Release=()=>void;

// A single session-local, replaceable overlay. The canvas is never attached
// to the DOM. A producer supplies geometry or field samples, not a paint loop.
export function createFieldPreview(map:NomosMap,life:AbortSignal,fail:(error:Error)=>void){
 let active:AbortController|undefined;
 let canvas:HTMLCanvasElement,gl:WebGL2RenderingContext;
 let limit:number;
 type Pass='geometry'|'points'|'grid';
 const programs=new Map<Pass,Promise<WebGLProgram>>();
 function initialize(){
  const surface=document.createElement('canvas');
  const ctx=surface.getContext('webgl2',{depth:false,antialias:false,premultipliedAlpha:true,
   preserveDrawingBuffer:true,failIfMajorPerformanceCaveat:true});
  if(!ctx)throw Error('临时显示需要硬件 WebGL2');
  programs.clear();
  canvas=surface;gl=ctx;
  limit=Math.min(4096,gl.getParameter(gl.MAX_RENDERBUFFER_SIZE),gl.getParameter(gl.MAX_TEXTURE_SIZE));
  gl.pixelStorei(gl.UNPACK_ALIGNMENT,1);
  surface.addEventListener('webglcontextlost',()=>{
   if(canvas!==surface)return;
   programs.clear();
   if(active&&!life.aborted)fail(Error('临时显示 GPU 上下文丢失'));
  },{once:true,signal:life});
 }
 async function compile(pass:Pass){
  const batch=prepareWebGLPrograms(gl,life);
  const shader=fieldRender.temporary[pass];
  const program=batch.link(shader.vertex,shader.fragment);
  await batch.ready();
  return program;
 }
 function reset(){
  active?.abort();active=undefined;
  return map.previewLayer();
 }
 life.addEventListener('abort',()=>{
  void reset().catch(()=>{});
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
 },{once:true});
 async function show(field?:Entry,layer?:Layer,geometry?:(date:string)=>Geometry[]){
  active?.abort();active=undefined;
  if((!field&&!geometry)||layer)return map.previewLayer(layer);
  life.throwIfAborted();
  const {signal}=active=new AbortController();
  await map.previewLayer();
  signal.throwIfAborted();
  const release=(fn:Release)=>signal.addEventListener('abort',fn,{once:true});
  const point=field?.preview==='dated-points';
  const pass=point?'points':geometry||field?.preview==='polity-subdivision'?'geometry':'grid';
  if(!gl||gl.isContextLost())initialize();
  if(!programs.has(pass)){
   const pending=compile(pass);
   programs.set(pass,pending);
   pending.catch(()=>{if(programs.get(pass)===pending)programs.delete(pass);});
  }
  const program=await programs.get(pass)!;
  signal.throwIfAborted();
  const date=(frame:Frame)=>{
   const stamp=frame.state.historyDate||'2000-01-01';
   return stamp.length===4?stamp+'-01-01':stamp.slice(0,10);
  };
  let draw:Draw,last='';
  const dynamic=!!geometry;
  if(pass!=='grid'){
   let records:ArrayBuffer|undefined;
   if(point){
    if(!map.map.readFieldPoints)throw Error('未接入点数据读取接口');
    records=await map.map.readFieldPoints(field!.id,{signal});
    if(!records.byteLength||records.byteLength%28)throw Error('无效的时序点数据');
   }else if(!geometry){
    const response=await apiFetch('/api/map/all/polity-subdivision',{signal});
    if(!response.ok)throw Error('读取时序分区失败 '+response.status);
    const sources:(FieldSource&{first?:string;until?:string})[]=
     response.status===204?[]:await response.json();
    signal.throwIfAborted();
    const partitions=sources.map(source=>({source,paint:compilePolityField(source,polityPartitionStyle(source.owner)?.palette??{claimed,controlled,admitted})}));
    geometry=day=>partitions.flatMap(({source,paint})=>{
     if(source.first&&day<source.first||source.until&&day>=source.until)return [];
     return [paint.at(!source.first&&!source.until&&day>'2000-01-01'?'2000-01-01':day)];
    });
   }
   signal.throwIfAborted();
   draw=geometryPass(gl,program,release,records,geometry);
  }else{
   const {layers}=await map.map.getLayers({signal});
   signal.throwIfAborted();
   const descriptor=layers.find(l=>l.id===field!.id&&l.available);
   if(!descriptor)throw Error('该场尚未提供空间坐标、几何或格网窗口');
   draw=gridPass(gl,program,release,descriptor,map,signal,fail,()=>{last='';map.invalidate();});
  }
  release(map.registerLayer('overlay',frame=>{
   if(frame.deterministic||frame.state.exportMode||signal.aborted)return;
   try{
    const {width,height,dpr,camera,globeFrame}=frame;
    const scale=Math.min(dpr,limit/width,limit/height,Math.sqrt(2_000_000/(width*height)));
    const w=Math.max(1,Math.floor(width*scale)),h=Math.max(1,Math.floor(height*scale));
    const day=date(frame);
    const pose=globeFrame?globePoseKey(globeFrame):[camera.x,camera.y,camera.scale];
    const key=[w,h,width,height,day,globeFrame?.fovY,pose].join('|');
    if(dynamic||key!==last){
     // Shrink first so a rotation cannot allocate a full square buffer.
     if(canvas.height>h)canvas.height=h;
     if(canvas.width!==w)canvas.width=w;
     if(canvas.height!==h)canvas.height=h;
     gl.viewport(0,0,w,h);gl.clear(gl.COLOR_BUFFER_BIT);
     draw(frame,day);
     last=key;
    }
    frame.ctx.drawImage(canvas,0,0,frame.width,frame.height);
   }catch(e){fail(e as Error);}
  }));
 }
 return {show,reset};
}

function locations(gl:WebGL2RenderingContext,p:WebGLProgram){
 const cache=new Map<string,WebGLUniformLocation|null>();
 return (key:string)=>{
  if(!cache.has(key))cache.set(key,gl.getUniformLocation(p,key));
  return cache.get(key)!;
 };
}

function geometryPass(gl:WebGL2RenderingContext,p:WebGLProgram,release:(fn:Release)=>void,
 records?:ArrayBuffer,meshes?:(day:string)=>Geometry[]):Draw{
 const buffers=new Map<ArrayBuffer|Float32Array,WebGLBuffer>();
 const loc=locations(gl,p);
 const vao=gl.createVertexArray();
 release(()=>{gl.deleteVertexArray(vao);for(const b of buffers.values())gl.deleteBuffer(b);});
 function bind(data:ArrayBuffer|Float32Array){
  let b=buffers.get(data);
  if(!b){
   b=gl.createBuffer()!;buffers.set(data,b);
   gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);
  }else gl.bindBuffer(gl.ARRAY_BUFFER,b);
 }
 gl.useProgram(p);gl.bindVertexArray(vao);
 if(records){
  bind(records);
  for(const i of [1,2,3])gl.enableVertexAttribArray(i);
  gl.vertexAttribIPointer(1,4,gl.UNSIGNED_INT,28,0);
  gl.vertexAttribIPointer(2,1,gl.UNSIGNED_INT,28,16);
  gl.vertexAttribIPointer(3,2,gl.INT,28,20);
 }else{
  gl.enableVertexAttribArray(0);
 }
 return (f,date)=>{
  gl.useProgram(p);gl.bindVertexArray(vao);
  NomosGlobeUniforms.bind(gl,p,f.globeFrame);
  const x=f.globeFrame?.camMercX??f.camera.x,y=f.globeFrame?.camMercY??f.camera.y;
  gl.uniform2f(loc('resolution'),f.width,f.height);gl.uniform1f(loc('pixel'),f.camera.scale);
  gl.uniform1f(loc('diameter'),6*gl.drawingBufferHeight/f.height);
  if(records){
   gl.uniform1i(loc('day'),fieldDay(date));gl.uniform1i(loc('dots'),1);
   gl.uniform2f(loc('offset'),x,y);
   gl.uniform2f(loc('residual'),x-Math.fround(x),y-Math.fround(y));
   gl.drawArrays(gl.POINTS,0,records.byteLength/28);
   return;
  }
  for(const mesh of meshes!(date)){
   if(!mesh.spans.length)continue;
   bind(mesh.vertices);
   gl.vertexAttribPointer(0,2,gl.FLOAT,false,0,0);
   gl.uniform2f(loc('offset'),mesh.origin[0]-x,mesh.origin[1]-y);
   const mode=mesh.primitive==='points'?gl.POINTS:mesh.primitive==='lines'?gl.LINES:gl.TRIANGLES;
   gl.uniform1i(loc('dots'),+(mode===gl.POINTS));
   for(const {first,count,ink} of mesh.spans){
    gl.uniform4f(loc('ink'),ink.rgb[0]/255,ink.rgb[1]/255,ink.rgb[2]/255,ink.alpha);
    gl.drawArrays(mode,first,count);
   }
  }
 };
}

function gridPass(gl:WebGL2RenderingContext,p:WebGLProgram,release:(fn:Release)=>void,
 descriptor:GridDescriptor,map:NomosMap,signal:AbortSignal,fail:(e:Error)=>void,invalidate:()=>void):Draw{
 const {tile}=layerGrid;
 type Box=ReturnType<typeof fieldRender.temporary.windowFor>;
 let request:AbortController|undefined,requested='',ready:{box:Box;date?:string;keys:number}|undefined;
 const textures=['samples','coverage','keys'].map(()=>gl.createTexture());
 const loc=locations(gl,p);
 function bind(i:number){
  gl.activeTexture(gl.TEXTURE0+i);gl.bindTexture(gl.TEXTURE_2D,textures[i]);
 }
 gl.useProgram(p);
 for(const [i,k] of ['samples','coverage','keys'].entries()){
  bind(i);gl.uniform1i(loc(k),i);
  for(const param of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,param,gl.NEAREST);
 }
 release(()=>{request?.abort();for(const tex of textures)gl.deleteTexture(tex);});
 async function update(box:Box,date:string|undefined,pending:AbortSignal){
  const jobs:{x:number;y:number}[]=[];
  for(let y=0;y<box.height;y+=tile)for(let x=0;x<box.width;x+=tile)jobs.push({x,y});
  const windows:GridWindow[]=[];
  let cursor=0;
  async function worker(){
   while(cursor<jobs.length){
    pending.throwIfAborted();
    const i=cursor++,q=jobs[i];
    const x=(box.x+q.x)%box.world,y=box.y+q.y;
    const data=await map.map.readGrid({layers:[descriptor.id],date,x,y,width:tile,height:tile,level:box.level},{signal:pending});
    if(data.bands[0]?.id!==descriptor.id||data.width!==tile||data.height!==tile||data.x!==x||data.y!==y||
       data.level!==box.level||data.date!==date)throw Error('预览窗口不匹配');
    windows[i]=data;
   }
  }
  await Promise.all([worker(),worker(),worker()]);
  pending.throwIfAborted();
  const keys=Math.max(0,...windows.map(w=>Math.ceil((w.bands[0].labels?.length??0)/tile)));
  if(keys*windows.length>gl.getParameter(gl.MAX_TEXTURE_SIZE))throw Error('预览分类表过大');
  bind(0);gl.texImage2D(gl.TEXTURE_2D,0,gl.RG32UI,box.width,box.height,0,gl.RG_INTEGER,gl.UNSIGNED_INT,null);
  bind(1);gl.texImage2D(gl.TEXTURE_2D,0,gl.R8UI,box.width,box.height,0,gl.RED_INTEGER,gl.UNSIGNED_BYTE,null);
  bind(2);gl.texImage2D(gl.TEXTURE_2D,0,gl.R32UI,tile,Math.max(1,keys*windows.length),0,gl.RED_INTEGER,gl.UNSIGNED_INT,null);
  windows.forEach(({bands:[band]},i)=>{
   const {x,y}=jobs[i],{values,coverage,labels}=band;
   bind(0);gl.texSubImage2D(gl.TEXTURE_2D,0,x,y,tile,tile,gl.RG_INTEGER,gl.UNSIGNED_INT,
    new Uint32Array(values.buffer,values.byteOffset,values.length*2));
   bind(1);gl.texSubImage2D(gl.TEXTURE_2D,0,x,y,tile,tile,gl.RED_INTEGER,gl.UNSIGNED_BYTE,coverage);
   if(labels&&keys){
    const table=new Uint32Array(tile*keys);
    table.set(labels.map(fieldRender.temporary.categoryKey));
    bind(2);gl.texSubImage2D(gl.TEXTURE_2D,0,0,i*keys,tile,keys,gl.RED_INTEGER,gl.UNSIGNED_INT,table);
   }
  });
  ready={box,date,keys};invalidate();
 }
 return (f,day)=>{
  const date=descriptor.time==='timeline'?day:undefined;
  const target=fieldRender.temporary.windowFor({...f.camera,width:f.width,height:f.height,globe:f.globeFrame?globeVectorView(f.globeFrame):undefined},layerGrid);
  const key=JSON.stringify([target,date]);
  if(key!==requested){
   requested=key;request?.abort();
   const {signal:pending}=request=new AbortController();
   void update(target,date,pending).catch(e=>{if(!signal.aborted&&!pending.aborted)fail(e);});
  }
  if(!ready||ready.date!==date)return;
  const {box,keys}=ready;
  gl.bindVertexArray(null);gl.useProgram(p);
  NomosGlobeUniforms.bind(gl,p,f.globeFrame);
  gl.uniform2f(loc('resolution'),gl.drawingBufferWidth,gl.drawingBufferHeight);
  gl.uniform2f(loc('centre'),f.camera.x,f.camera.y);
  gl.uniform2f(loc('span'),f.width*f.camera.scale,f.height*f.camera.scale);
  gl.uniform2f(loc('world'),box.world,box.world/2);gl.uniform2f(loc('origin'),box.x,box.y);
  gl.uniform1i(loc('categorical'),+!!keys);gl.uniform1i(loc('keyRows'),keys);
  gl.drawArrays(gl.TRIANGLES,0,3);
 };
}
