/* Both projections classify the uploaded control fields after the shared inverse warp.
   The domain mask clips country coverage. Contact and highlight layers are sampled in world coordinates.
   Advancing frontlines render a speed-reactive leading-edge glow and ambient illumination (default preset 3;
   presets 0-5 selectable via __nomosGlowStyle or ?glowStyle=). */
import type {Bounds,Camera,FractalModel,GridModel,MapState,PackedDomainMask,Point,Scene} from '../contracts/battle-types.js';
import {packDomainMask} from './control-zones.js';
import {PROVINCE_FLASH_SECONDS,TIER3_FADE_SECONDS} from './spatial-control.js';
import {CONTROL_PAINT_STRIDE,controlPaintSize} from '../contracts/frozen-control.js';
import {resizeMaskStencil} from '../../../../2026-052-NomosCore/b-code-图引擎/src/webgl-programs.js';
import {fieldPrecision} from '../../../../2026-052-NomosCore/b-code-图引擎/src/field-precision.js';
import {NomosMapFractalView} from '../../../../2026-052-NomosCore/b-code-图引擎/src/fractal.js';
import {EARTH_R,MERCATOR_WORLD_WIDTH,NomosGlobeUniforms,type GlobeFrame} from '../../../../2026-052-NomosCore/b-code-图引擎/src/globe.js';

import {fieldRender} from '../../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';

const shaders=fieldRender.frontline(TIER3_FADE_SECONDS,PROVINCE_FLASH_SECONDS);

type DomainGroup=PackedDomainMask['groups'][number];
function outsideMaskView(bounds:Bounds,view:Bounds){
 return bounds[2]<view[0]||bounds[0]>view[2]||bounds[3]<view[1]||bounds[1]>view[3];
}

export class FrontlineGPU{
 canvas:HTMLCanvasElement;
 gl:WebGL2RenderingContext;
 maskProgram:WebGLProgram;
 texA:WebGLTexture;
 texB:WebGLTexture;
 texEnv:WebGLTexture;
 private texBase:WebGLTexture;
 private texTraffic:WebGLTexture;
 private texHeat:WebGLTexture;
 private heatUntil?:Float32Array;
 private uploadedHeat?:Float32Array;
 texGuide:WebGLTexture;
 texSea:WebGLTexture;
 private terrainTexture:WebGLTexture;
 private terrainSource?:MapState['terrainFrame'];
 private hasSea=false;
 private paintTextures: [WebGLTexture, WebGLTexture];
 private paintFbo: WebGLFramebuffer;
 private paintProgram: WebGLProgram;
 private paintSizeUniform: WebGLUniformLocation | null;
 private paintVao: WebGLVertexArrayObject;
 private paintBuffer: WebGLBuffer;
 private paintSize: [number, number] = [1, 1];
 private allocatedPaintSize: [string, string] = ['', ''];
 private hasPaint: [boolean, boolean] = [false, false];
 private lastPaint?: Float32Array;
 private lastPaintRevision?: number;
 private lastHighlightAt?: number;
 private simulationTime=0;
 private floatPaint: boolean;
 maskFbo:WebGLFramebuffer;
 maskTex:WebGLTexture;
 maskRb:WebGLRenderbuffer;
 maskW=0;
 maskH=0;
 domainVao:WebGLVertexArrayObject;
 domainVbo:WebGLBuffer;
 domainRings:DomainGroup[]=[];
 domainExceedsGrid=false;
 domainFullBounds:Bounds=[0,0,1,1];
 domainOrigin:[number,number]=[0,0];
 private fieldProgram:WebGLProgram;
 private fieldVao:WebGLVertexArrayObject;
 private fieldInput:WebGLBuffer;
 private fieldOutput:WebGLBuffer[];
 private fieldFeedback:WebGLTransformFeedback;
 width=0;
 height=0;
 metric=1;
 guidanceId='';
 hasGuidance=false;
 guideBounds:[number,number,number,number]=[0,0,1,1];
 guideSize:[number,number]=[1,1];
 guideSpacing=1;
 uLoc:Record<string,WebGLUniformLocation|null>={};
 flatCols=new Float32Array(18);
 lastMaskKey='';
 private fieldUploaded=false;
 private readonly maxTextureSize:number;
 private surfaceProgram:WebGLProgram;
 private surfaceUniforms!:Record<string,WebGLUniformLocation|null>;
 surfaceBakes=0;
 private bakedMaskOrigin:{x:number;y:number;scale:number}|null=null;
 private bakedMaskW=0;
 private bakedMaskH=0;
 private bakedDomainOriginKey='';
 bakedInteractiveLowRes=false;

 constructor(){
  this.canvas=document.createElement('canvas');
  const gl=this.canvas.getContext('webgl2',{depth: false, alpha:true,antialias:false,premultipliedAlpha:false,preserveDrawingBuffer:true});
  if(!gl)throw Error('WebGL2 unavailable');
  this.gl=gl;
  this.terrainTexture=gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D,this.terrainTexture);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  this.maxTextureSize=gl.getParameter(gl.MAX_TEXTURE_SIZE);
  const compile=(type:number,src:string,deferCheck=false)=>{
   const s=gl.createShader(type)!;
   gl.shaderSource(s,src);
   gl.compileShader(s);
   if(!deferCheck&&!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s)||'shader');
   return s;
  };
  const mp=this.maskProgram=gl.createProgram()!;
  gl.attachShader(mp,compile(gl.VERTEX_SHADER,shaders.maskVS));
  gl.attachShader(mp,compile(gl.FRAGMENT_SHADER,shaders.maskFS));
  gl.linkProgram(mp);
  if(!gl.getProgramParameter(mp,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(mp)||'mask link');

  // The worker transfers five floats per cell. Split these on-device so the
  // surface shader can keep using vector texture fetches for cubic sampling.
  const pack=this.fieldProgram=gl.createProgram()!;
  gl.attachShader(pack,compile(gl.VERTEX_SHADER,shaders.packVS));
  gl.attachShader(pack,compile(gl.FRAGMENT_SHADER,shaders.packFS));
  gl.transformFeedbackVaryings(pack,['fieldA','fieldB'],gl.SEPARATE_ATTRIBS);
  gl.linkProgram(pack);
  if(!gl.getProgramParameter(pack,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(pack)||'field pack link');
  this.fieldInput=gl.createBuffer()!;
  this.fieldFeedback=gl.createTransformFeedback()!;
  this.fieldOutput=[gl.createBuffer()!,gl.createBuffer()!];
  this.fieldVao=gl.createVertexArray()!;
  gl.bindVertexArray(this.fieldVao);
  gl.bindBuffer(gl.ARRAY_BUFFER,this.fieldInput);
  gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,3,gl.FLOAT,false,20,0);
  gl.enableVertexAttribArray(1);gl.vertexAttribPointer(1,2,gl.FLOAT,false,20,12);

  this.domainVao=gl.createVertexArray()!;gl.bindVertexArray(this.domainVao);
  this.domainVbo=gl.createBuffer()!;gl.bindBuffer(gl.ARRAY_BUFFER,this.domainVbo);
  gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,2,gl.FLOAT,false,0,0);

  gl.bindVertexArray(null);

  this.maskFbo=gl.createFramebuffer()!;
  this.maskTex=gl.createTexture()!;gl.bindTexture(gl.TEXTURE_2D,this.maskTex);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  this.maskRb=gl.createRenderbuffer()!;

  const mkTex=()=>{
   const t=gl.createTexture()!;
   gl.bindTexture(gl.TEXTURE_2D,t);
   gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);
   gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
   gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
   gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
   return t;
  };
  this.texA=mkTex();this.texB=mkTex();this.texEnv=mkTex();this.texBase=mkTex();this.texTraffic=mkTex();this.texHeat=mkTex();this.texGuide=mkTex();
  this.texSea=gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D,this.texSea);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  this.paintTextures=[mkTex(),mkTex()];
  for(const texture of this.paintTextures){
   gl.bindTexture(gl.TEXTURE_2D,texture);
   gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA32F,1,1,0,gl.RGBA,gl.FLOAT,null);
  }
  this.floatPaint=!!gl.getExtension('EXT_color_buffer_float');
  this.paintFbo=gl.createFramebuffer()!;
  this.paintVao=gl.createVertexArray()!;
  this.paintBuffer=gl.createBuffer()!;
  const paint=this.paintProgram=gl.createProgram()!;
  gl.attachShader(paint,compile(gl.VERTEX_SHADER,shaders.paintVS));
  gl.attachShader(paint,compile(gl.FRAGMENT_SHADER,shaders.paintFS));
  gl.linkProgram(paint);
  if(!gl.getProgramParameter(paint,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(paint)||'spatial paint link');
  this.paintSizeUniform=gl.getUniformLocation(paint,'size');

  this.uLoc.mOffset=gl.getUniformLocation(mp,'uOffset');
  this.uLoc.mHalfSpan=gl.getUniformLocation(mp,'uHalfSpan');
  this.uLoc.mColor=gl.getUniformLocation(mp,'uMaskColor');

  // A status or uniform query here would block the UI on the largest shader.
  gl.getExtension('KHR_parallel_shader_compile');
  const surface=this.surfaceProgram=gl.createProgram()!;
  gl.attachShader(surface,compile(gl.VERTEX_SHADER,shaders.surfaceVS));
  gl.attachShader(surface,compile(gl.FRAGMENT_SHADER,shaders.surfaceFS,true));
  gl.linkProgram(surface);
  gl.flush();
 }

 finishSurface(){
  if(this.surfaceUniforms)return;
  const gl=this.gl,surface=this.surfaceProgram;
  if(!gl.getProgramParameter(surface,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(surface)||'front surface link');
  this.surfaceUniforms=Object.fromEntries([
   'fieldA','fieldB','envField','ambientField','trafficField','heatUntilField','diagnostic','mobilityStrength','temperatureGain','domainMask','controlTexture','highlightTexture','seaField','simulationTime','terrain','terrainScale',
   'useDomainMask','hasControl','hasHighlight','drawDomainOutline','hasSea','uGlowStyle',
   'resolution','center','maskOffset','span','gridSpan','gridNW','pixel','opacity','colors',
   'stripePeriod','stripeWidth','cellMetres','metricScale',
  ].map(name=>[name,gl.getUniformLocation(surface,name)]));
 }

 initDomain(scene:Scene){
  const geom=scene.political?.domain;
  if(!geom){this.domainRings=[];this.domainExceedsGrid=false;return;}
  const b=scene.bounds;
  const cx=(b[0]+b[2])*0.5,cy=(b[1]+b[3])*0.5;
  this.domainOrigin=[cx,cy];
  let qx0=b[0]-cx,qy0=b[1]-cy,qx1=b[2]-cx,qy1=b[3]-cy;
  const units:{mercRings:Point[][];homeSide:number}[]=[];
  const pushPolys=(polygons:Point[][][],sideAlpha:number)=>{
   for(const poly of polygons){
    const rings=poly.filter(ring=>ring.length>=3);
    if(!rings.length)continue;
    for(const ring of rings)for(const [x,y] of ring){
     const dx=x-cx,dy=y-cy;
     qx0=Math.min(qx0,dx);qx1=Math.max(qx1,dx);
     qy0=Math.min(qy0,dy);qy1=Math.max(qy1,dy);
    }
    units.push({mercRings:rings,homeSide:sideAlpha});
   }
  };
  const countries=scene.political?.countries;
  const factions=scene.factions;
  if(countries&&factions){
   for(const id of factions.red||[]){
    const coords=countries[id]?.coordinates;
    if(coords?.length)pushPolys(coords,0.25);
   }
   for(const id of factions.blue||[]){
    const coords=countries[id]?.coordinates;
    if(coords?.length)pushPolys(coords,0.75);
   }
  }
  if(!units.length){
   const polygons=geom.type==='Polygon'?[geom.coordinates]:geom.coordinates;
   pushPolys(polygons,0);
  }
  this.domainFullBounds=[cx+qx0,cy+qy0,cx+qx1,cy+qy1];
  this.domainExceedsGrid=(qx1-qx0)>(b[2]-b[0])*1.05||(qy1-qy0)>(b[3]-b[1])*1.05;
  const mask=packDomainMask(b,units);
  const gl=this.gl;
  gl.bindBuffer(gl.ARRAY_BUFFER,this.domainVbo);
  gl.bufferData(gl.ARRAY_BUFFER,mask.vertices,gl.STATIC_DRAW);
  this.domainRings=mask.groups;
  this.lastMaskKey='';
  this.bakedMaskOrigin=null;
  this.bakedInteractiveLowRes=false;
 }

 ensureMaskFbo(w:number,h:number){
  if(this.maskW===w&&this.maskH===h)return;
  const gl=this.gl;
  gl.bindTexture(gl.TEXTURE_2D,this.maskTex);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
  gl.bindFramebuffer(gl.FRAMEBUFFER,this.maskFbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,this.maskTex,0);
  resizeMaskStencil(gl,this.maskRb,[this.maskFbo],w,h);
  this.maskW=w;this.maskH=h;
 }

 initModel(model:GridModel){
  this.width=model.width;this.height=model.height;this.metric=model.metric||1;
  this.paintSize=controlPaintSize(this.width,this.height);
  this.hasPaint=[false,false];
  this.lastPaint=undefined;
  const n=this.width*this.height;
  const env=new Float32Array(n*4),b=model.bounds;
  const sx=(b[2]-b[0])/Math.max(1,this.width-1),sy=(b[3]-b[1])/Math.max(1,this.height-1);
  const cellMetres=Math.min(sx,sy),cityR=Math.min(Math.max(cellMetres*.45,3500),6000),invCityR2=1/(cityR*cityR);
  for(let i=0,k=0;i<n;i++,k+=4){
   env[k]=model.evidence?.[i]??0;
   env[k+1]=model.phi?.[i]??0;
   const nearest=model.nearest?.[i]??i;
   env[k+3]=nearest>=0&&Math.abs(nearest%this.width-i%this.width)<=1&&
    Math.abs(Math.floor(nearest/this.width)-Math.floor(i/this.width))<=1?1:0;
  }
  if(model.cities?.length){
   const rx=Math.ceil(cityR*2.2/Math.max(1,sx)),ry=Math.ceil(cityR*2.2/Math.max(1,sy));
   for(const c of model.cities){
    const cx=(c.x-b[0])/sx,cy=(b[3]-c.y)/sy;
    const x0=Math.max(0,Math.floor(cx-rx)),x1=Math.min(this.width-1,Math.ceil(cx+rx));
    const y0=Math.max(0,Math.floor(cy-ry)),y1=Math.min(this.height-1,Math.ceil(cy+ry));
    for(let gy=y0;gy<=y1;gy++){
     const wy=b[3]-gy*sy,dy=wy-c.y;
     for(let gx=x0;gx<=x1;gx++){
      const wx=b[0]+gx*sx,dx=wx-c.x,d2=dx*dx+dy*dy;
      if(d2>cityR*cityR*4.84)continue;
      const w=Math.exp(-0.5*d2*invCityR2),idx=(gy*this.width+gx)*4+2;
      if(w>env[idx])env[idx]=w;
     }
    }
   }
  }
  const gl=this.gl;
  gl.bindBuffer(gl.ARRAY_BUFFER,this.fieldInput);
  gl.bufferData(gl.ARRAY_BUFFER,n*20,gl.STREAM_DRAW);
  gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,this.fieldFeedback);
  for(const [i,channels] of [4,2].entries()){
   gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER,this.fieldOutput[i]);
   gl.bufferData(gl.TRANSFORM_FEEDBACK_BUFFER,n*channels*4,gl.STREAM_COPY);
   gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER,i,this.fieldOutput[i]);
  }
  gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,null);
  gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER,null);
  gl.bindTexture(gl.TEXTURE_2D,this.texA);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA32F,this.width,this.height,0,gl.RGBA,gl.FLOAT,null);
  gl.bindTexture(gl.TEXTURE_2D,this.texB);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RG32F,this.width,this.height,0,gl.RG,gl.FLOAT,null);
  gl.bindTexture(gl.TEXTURE_2D,this.texEnv);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA32F,this.width,this.height,0,gl.RGBA,gl.FLOAT,env);
  const seaArr=model.sea;
  this.hasSea=Boolean(seaArr&&seaArr.length===n&&seaArr.some(Boolean));
  gl.bindTexture(gl.TEXTURE_2D,this.texSea);
  if(this.hasSea&&seaArr){
   const seaBytes=new Uint8Array(n);
   for(let i=0;i<n;i++)seaBytes[i]=seaArr[i]?255:0;
   gl.pixelStorei(gl.UNPACK_ALIGNMENT,1);
   gl.texImage2D(gl.TEXTURE_2D,0,gl.R8,this.width,this.height,0,gl.RED,gl.UNSIGNED_BYTE,seaBytes);
   gl.pixelStorei(gl.UNPACK_ALIGNMENT,4);
  }else{
   gl.texImage2D(gl.TEXTURE_2D,0,gl.R8,1,1,0,gl.RED,gl.UNSIGNED_BYTE,new Uint8Array([0]));
  }
  this.heatUntil=this.uploadedHeat=undefined;
  for(const [texture,plane] of [[this.texBase,model.ambient],[this.texTraffic,model.trafficWeight]] as const){
   gl.bindTexture(gl.TEXTURE_2D,texture);
   gl.texImage2D(gl.TEXTURE_2D,0,gl.R32F,this.width,this.height,0,gl.RED,gl.FLOAT,
    plane instanceof Float32Array?plane:plane?Float32Array.from(plane):null);
  }
  gl.bindTexture(gl.TEXTURE_2D,this.texHeat);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.R32F,this.width,2*this.height,0,gl.RED,gl.FLOAT,null);
  this.fieldUploaded=false;
  this.uploadGuidance(model.guidance);
 }

 uploadGuidance(guidance?:FractalModel['guidance']){
  const id=guidance?.identity||'none';
  if(id===this.guidanceId)return;
  this.guidanceId=id;
  const gl=this.gl;
  gl.bindTexture(gl.TEXTURE_2D,this.texGuide);
  if(!guidance||!guidance.angles?.length){
   this.hasGuidance=false;
   gl.texImage2D(gl.TEXTURE_2D,0,gl.RG32F,1,1,0,gl.RG,gl.FLOAT,new Float32Array([0,1]));
   return;
  }
  this.hasGuidance=true;
  this.guideBounds=guidance.bounds as [number,number,number,number];
  this.guideSize=[guidance.width,guidance.height];
  this.guideSpacing=guidance.spacing;
  const n=guidance.width*guidance.height,data=new Float32Array(n*2);
  for(let i=0;i<n;i++){data[i*2]=guidance.angles[i]||0;data[i*2+1]=guidance.gains?guidance.gains[i]:1;}
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RG32F,guidance.width,guidance.height,0,gl.RG,gl.FLOAT,data);
 }

 uploadField(packed:Float32Array,paint?:Float32Array,highlightAt=0,revision?:number,time=0,heatUntil?:Float32Array){
  this.heatUntil=heatUntil;
  this.simulationTime=time;
  if(!this.width||!this.height)return;
  const gl=this.gl;
  gl.bindBuffer(gl.ARRAY_BUFFER,this.fieldInput);
  gl.bufferSubData(gl.ARRAY_BUFFER,0,packed);
  gl.useProgram(this.fieldProgram);
  gl.bindVertexArray(this.fieldVao);
  gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,this.fieldFeedback);
  gl.enable(gl.RASTERIZER_DISCARD);
  gl.beginTransformFeedback(gl.POINTS);
  gl.drawArrays(gl.POINTS,0,this.width*this.height);
  gl.endTransformFeedback();
  gl.disable(gl.RASTERIZER_DISCARD);
  gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,null);
  gl.bindVertexArray(null);
  gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER,this.fieldOutput[0]);
  gl.bindTexture(gl.TEXTURE_2D,this.texA);
  gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,this.width,this.height,gl.RGBA,gl.FLOAT,0);
  gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER,this.fieldOutput[1]);
  gl.bindTexture(gl.TEXTURE_2D,this.texB);
  gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,this.width,this.height,gl.RG,gl.FLOAT,0);
  gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER,null);
  this.fieldUploaded=true;

  this.uploadPaint(paint,highlightAt,revision);
 }

 private uploadPaint(paint:Float32Array|undefined,highlightAt:number,revision?:number) {
  if(this.lastPaintRevision===revision&&this.lastHighlightAt===highlightAt&&this.lastPaint?.length===paint?.length&&
     (!paint||paint.every((value,i)=>value===this.lastPaint![i])))return;
  this.lastPaint=paint;
  this.lastPaintRevision=revision;
  this.lastHighlightAt=highlightAt;
  const count=(paint?.length??0)/CONTROL_PAINT_STRIDE;
  this.hasPaint=[highlightAt>0,count>highlightAt];
  if(!paint?.length)return;

  const gl=this.gl,[w,h]=this.paintSize;
  const key=w+':'+h,stride=CONTROL_PAINT_STRIDE*4;
  const previous=gl.getParameter(gl.FRAMEBUFFER_BINDING) as WebGLFramebuffer|null;
  if(this.floatPaint){
   gl.useProgram(this.paintProgram);
   gl.uniform2f(this.paintSizeUniform,w,h);
   gl.bindVertexArray(this.paintVao);
   gl.bindBuffer(gl.ARRAY_BUFFER,this.paintBuffer);
   gl.bufferData(gl.ARRAY_BUFFER,paint,gl.STREAM_DRAW);
   gl.bindFramebuffer(gl.FRAMEBUFFER,this.paintFbo);
   gl.viewport(0,0,w,h);
   gl.disable(gl.BLEND);
   gl.clearColor(0,0,0,0);
  }
  for(const layer of [0,1] as const){
   if(!this.hasPaint[layer])continue;
   const begin=layer===0?0:highlightAt,end=layer===0?highlightAt:count;
   const texture=this.paintTextures[layer];
   const channels=layer===0?4:2,format=layer===0?gl.RGBA:gl.RG,storage=layer===0?gl.RGBA32F:gl.RG32F;
   gl.bindTexture(gl.TEXTURE_2D,texture);
   if(this.allocatedPaintSize[layer]!==key){
    gl.texImage2D(gl.TEXTURE_2D,0,storage,w,h,0,format,gl.FLOAT,null);
    this.allocatedPaintSize[layer]=key;
   }
   if(this.floatPaint){
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,texture,0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,3,gl.FLOAT,false,stride,begin*stride);gl.vertexAttribDivisor(0,1);
    gl.enableVertexAttribArray(1);gl.vertexAttribPointer(1,4,gl.FLOAT,false,stride,begin*stride+12);gl.vertexAttribDivisor(1,1);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,end-begin);
   }else{
    const pixels=new Float32Array(w*h*channels);
    for(let run=begin;run<end;run++){
     const i=run*CONTROL_PAINT_STRIDE,row=paint[i+2]*w;
     for(let x=paint[i];x<paint[i+1];x++){
      const pixel=(row+x)*channels;
      for(let c=0;c<channels;c++)pixels[pixel+c]=paint[i+3+c];
     }
    }
    gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,w,h,format,gl.FLOAT,pixels);
   }
  }
  if(this.floatPaint){
   gl.bindVertexArray(null);
   gl.bindFramebuffer(gl.FRAMEBUFFER,previous);
  }
 }

 render(camera:Camera,wCss:number,hCss:number,dpr:number,scene:Scene,fractalModel:FractalModel,fractalOn:boolean,strength:number,intensity:number,sourceStrength:number,useDomainMask:boolean,gFrame:GlobeFrame|null=null,regionState?:MapState,layer="control",mobilityStrength=1,temperatureGain=1){
  if(!this.fieldUploaded)return;
  const gl=this.gl;
  const [x0,y0,x1,y1]=scene.bounds;
  const pitch=Math.max((x1-x0)/Math.max(2,this.width*2),(y1-y0)/Math.max(2,this.height*2),
   Math.max(x1-x0,y1-y0)/Math.min(2044,this.maxTextureSize-4));
  const bw=Math.ceil((x1-x0)/pitch)+4,bh=Math.ceil((y1-y0)/pitch)+4;
  const origin={x:(x0+x1)*.5,y:(y0+y1)*.5,scale:pitch};
  const ref=gFrame?{x:gFrame.camMercX,y:gFrame.camMercY,scale:gFrame.scale}:camera;
  const masked=useDomainMask&&this.domainRings.length>0;
  const interacting=!!regionState?.regionInteracting&&!regionState?.exportMode;
  let maskOrigin=origin,maskWidth=bw,maskHeight=bh;
  const localPitch=fieldPrecision(camera,regionState??{},gFrame).projectedMetres;
  const useLocalMask=masked&&regionState?.combatVisible&&(localPitch<pitch||this.domainExceedsGrid);
  if(useLocalMask){
   const globeView=gFrame&&regionState.globe?.visibleBoundsBox(gFrame,this.domainExceedsGrid?this.domainFullBounds:scene.bounds);
   const pad=ref.scale*8;
   const crossesSeam=globeView&&globeView.sx>MERCATOR_WORLD_WIDTH/2&&
    Math.abs(ref.x)>MERCATOR_WORLD_WIDTH/4&&wCss*ref.scale<MERCATOR_WORLD_WIDTH/4;
   const viewWidth=crossesSeam?globeView.sy*wCss/hCss:globeView?.sx??0;
   const spanX=Math.max(wCss*ref.scale,viewWidth)+2*pad;
   const spanY=Math.max(hCss*ref.scale,globeView?.sy??0)+2*pad;
   const maxMaskDim=interacting?2048:4096;
   const targetDiv=interacting?1920:3840;
   const spacing=2**Math.max(Math.floor(Math.log2(localPitch)),Math.ceil(Math.log2(Math.max(spanX,spanY)/targetDiv)));
   const step=spacing*128;
   const x=crossesSeam?ref.x:globeView?.cx??ref.x,y=globeView?.cy??ref.y;
   maskOrigin={x:Math.round(x/step)*step,y:Math.round(y/step)*step,scale:spacing};
   const worldWidth=2*Math.PI*EARTH_R;
   if(gFrame)maskOrigin.x-=Math.round((maskOrigin.x-origin.x)/worldWidth)*worldWidth;
   maskWidth=Math.min(maxMaskDim,Math.ceil(spanX/step+1)*128);
   maskHeight=Math.min(maxMaskDim,Math.ceil(spanY/step+1)*128);
  }
  if(masked){
   const domainKey=`${this.domainOrigin[0]}:${this.domainOrigin[1]}`;
   let reusedDuringDrag=false;
   if(interacting&&this.lastMaskKey&&this.bakedMaskOrigin&&this.bakedDomainOriginKey===domainKey){
    const bHalfX=this.bakedMaskW*this.bakedMaskOrigin.scale*0.5;
    const bHalfY=this.bakedMaskH*this.bakedMaskOrigin.scale*0.5;
    const rHalfX=maskWidth*maskOrigin.scale*0.5;
    const rHalfY=maskHeight*maskOrigin.scale*0.5;
    const inside=
     maskOrigin.x-rHalfX>=this.bakedMaskOrigin.x-bHalfX&&
     maskOrigin.x+rHalfX<=this.bakedMaskOrigin.x+bHalfX&&
     maskOrigin.y-rHalfY>=this.bakedMaskOrigin.y-bHalfY&&
     maskOrigin.y+rHalfY<=this.bakedMaskOrigin.y+bHalfY;
    const ratioOk=this.bakedMaskOrigin.scale<=maskOrigin.scale*3.0&&maskOrigin.scale<=this.bakedMaskOrigin.scale*3.0;
    if(inside&&ratioOk){
     maskOrigin=this.bakedMaskOrigin;
     maskWidth=this.bakedMaskW;
     maskHeight=this.bakedMaskH;
     reusedDuringDrag=true;
    }
   }
   if(!reusedDuringDrag){
    if(interacting&&useLocalMask){
     // Reserve space in world coordinates for the next few camera positions.
     // Stable allocation sizes also avoid reallocating both stencil targets on each wheel event.
     maskWidth=Math.min(2048,Math.ceil((maskWidth+128)/512)*512);
     maskHeight=Math.min(2048,Math.ceil((maskHeight+128)/512)*512);
    }
    this.bakeDomain(maskOrigin,maskWidth,maskHeight,interacting,!!gFrame);
   }
  }
  const w=Math.max(2,Math.round(wCss*dpr)),h=Math.max(2,Math.round(hCss*dpr));
  if(this.canvas.width!==w||this.canvas.height!==h){this.canvas.width=w;this.canvas.height=h;}
  const u=this.surfaceUniforms;
  gl.viewport(0,0,w,h);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);
  gl.useProgram(this.surfaceProgram);
  gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,this.texA);
  gl.uniform1i(u.fieldA,0);
  gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,this.texB);
  gl.uniform1i(u.fieldB,1);
  gl.activeTexture(gl.TEXTURE2);gl.bindTexture(gl.TEXTURE_2D,this.texEnv);
  gl.uniform1i(u.envField,2);
  gl.uniform1i(u.diagnostic,layer==='mobility'?1:layer==='temperature'?2:0);
  gl.uniform1f(u.mobilityStrength,mobilityStrength);
  gl.uniform1f(u.temperatureGain,temperatureGain);
  gl.activeTexture(gl.TEXTURE8);gl.bindTexture(gl.TEXTURE_2D,this.texBase);
  gl.uniform1i(u.ambientField,8);
  gl.activeTexture(gl.TEXTURE10);gl.bindTexture(gl.TEXTURE_2D,this.texTraffic);
  gl.uniform1i(u.trafficField,10);
  gl.activeTexture(gl.TEXTURE9);gl.bindTexture(gl.TEXTURE_2D,this.texHeat);
  gl.uniform1i(u.heatUntilField,9);
  if(layer==='temperature'&&this.heatUntil&&this.uploadedHeat!==this.heatUntil){
   gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,this.width,2*this.height,gl.RED,gl.FLOAT,this.heatUntil);
   this.uploadedHeat=this.heatUntil;
  }
  gl.activeTexture(gl.TEXTURE3);gl.bindTexture(gl.TEXTURE_2D,this.maskTex);
  gl.uniform1i(u.domainMask,3);
  gl.activeTexture(gl.TEXTURE4);gl.bindTexture(gl.TEXTURE_2D,this.paintTextures[0]);
  gl.uniform1i(u.controlTexture,4);
  gl.activeTexture(gl.TEXTURE5);gl.bindTexture(gl.TEXTURE_2D,this.paintTextures[1]);
  gl.uniform1i(u.highlightTexture,5);
  gl.activeTexture(gl.TEXTURE6);gl.bindTexture(gl.TEXTURE_2D,this.texSea);
  gl.uniform1i(u.seaField,6);
  // Reuse the texture across simulation ticks while Core reuses its terrain.
  // An export strip occupies the lower-left viewport of the larger GL canvas.
  const terrain=regionState?.terrainFrame;
  gl.activeTexture(gl.TEXTURE7);
  gl.bindTexture(gl.TEXTURE_2D,this.terrainTexture);
  gl.uniform1i(u.terrain,7);
  if(terrain&&terrain.revision&&terrain.canvas.width&&terrain.canvas.height){
   const {canvas,revision,width,height}=terrain;
   if(this.terrainSource?.canvas!==canvas||this.terrainSource.revision!==revision){
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,canvas);
    this.terrainSource=terrain;
   }
   gl.uniform2f(u.terrainScale,width/canvas.width,height/canvas.height);
  }else gl.uniform2f(u.terrainScale,0,0);
  gl.uniform1f(u.simulationTime,this.simulationTime);
  gl.uniform1i(u.useDomainMask,masked?1:0);
  gl.uniform1i(u.hasControl,this.hasPaint[0]?1:0);
  gl.uniform1i(u.hasHighlight,this.hasPaint[1]?1:0);
  gl.uniform1i(u.hasSea,this.hasSea?1:0);
  gl.uniform1i(u.drawDomainOutline,scene.political.administrativeDomain||!regionState?.combatVisible?1:0);
  const rawGlow=(regionState as any)?.glowStyle??(regionState as any)?.frontGlowStyle??(globalThis as any).__nomosGlowStyle??new URLSearchParams(typeof location!=='undefined'?location.search:'').get('glowStyle');
  const parsedGlow=rawGlow!==null&&rawGlow!==undefined&&rawGlow!==''?Number(rawGlow):NaN;
  const glowStyle=Number.isInteger(parsedGlow)?Math.max(0,Math.min(5,parsedGlow)):3;
  gl.uniform1i(u.uGlowStyle,glowStyle);
  gl.uniform1f(u.opacity,scene.controlStyle.opacity);
  gl.uniform2f(u.resolution,w,h);
  gl.uniform1f(u.pixel,ref.scale*wCss/w);
  gl.uniform2f(u.center,ref.x-origin.x,ref.y-origin.y);
  gl.uniform2f(u.maskOffset,maskOrigin.x-origin.x,maskOrigin.y-origin.y);
  gl.uniform2f(u.span,maskWidth*maskOrigin.scale,maskHeight*maskOrigin.scale);
  gl.uniform2f(u.gridSpan,x1-x0,y1-y0);
  gl.uniform2f(u.gridNW,x0,y1);
  gl.uniform1f(u.cellMetres,Math.min((x1-x0)/Math.max(1,this.width-1),(y1-y0)/Math.max(1,this.height-1)));
  gl.uniform1f(u.metricScale,this.metric||1);
  gl.uniform1f(u.stripePeriod,pitch*6/Math.SQRT2);
  gl.uniform1f(u.stripeWidth,pitch*1.56/Math.SQRT2);
  const cols=(regionState as any)?.controlColorsOverride??scene.controlStyle.colors.slice(1,7);
  for(let i=0;i<6;i++){
   const c=cols[i];
   this.flatCols.set([c[0]/255,c[1]/255,c[2]/255],i*3);
  }
  gl.uniform3fv(u.colors,this.flatCols);
  NomosGlobeUniforms.bind(gl,this.surfaceProgram,gFrame);
  NomosMapFractalView.bind(gl,this.surfaceProgram,ref,ref,regionState??{contourDetail:fractalOn,fractalDpr:dpr,bendStrength:strength,fractalIntensity:intensity,sourceStrength,fractalModel,experimentActive:false,sharedMapFractal:true});
  gl.drawArrays(gl.TRIANGLES,0,3);
 }

 private bakeDomain(camera:Camera,pw:number,ph:number,lowRes=false,globe=false){
  const gl=this.gl;
  const pixel=camera.scale,maskCx=camera.x,maskCy=camera.y;
  const fboSpanX=pw*pixel,fboSpanY=ph*pixel;
  const maxDim=lowRes?2048:4096;
  const fboW=Math.min(maxDim,Math.max(2,Math.round(fboSpanX/pixel)));
  const fboH=Math.min(maxDim,Math.max(2,Math.round(fboSpanY/pixel)));
  const maskKey=[this.domainOrigin[0],this.domainOrigin[1],maskCx,maskCy,fboSpanX,fboSpanY,fboW,fboH,lowRes?'L':'H',globe].join(':');
  if(this.lastMaskKey!==maskKey){
   this.ensureMaskFbo(fboW,fboH);
   gl.bindFramebuffer(gl.FRAMEBUFFER,this.maskFbo);
   gl.viewport(0,0,fboW,fboH);
   gl.disable(gl.BLEND);
   gl.clearColor(0,0,0,0);gl.clearStencil(0);
   gl.clear(gl.COLOR_BUFFER_BIT|gl.STENCIL_BUFFER_BIT);
   gl.enable(gl.STENCIL_TEST);gl.stencilMask(1);
   gl.useProgram(this.maskProgram);gl.bindVertexArray(this.domainVao);
   const halfX=Math.fround(fboSpanX*.5),halfY=Math.fround(fboSpanY*.5);
   const offsetX=Math.fround(this.domainOrigin[0]-maskCx),offsetY=Math.fround(this.domainOrigin[1]-maskCy);
   gl.uniform2f(this.uLoc.mHalfSpan,halfX,halfY);
   const firstCopy=globe?Math.ceil((maskCx-halfX-this.domainFullBounds[2]-pixel)/MERCATOR_WORLD_WIDTH):0;
   const lastCopy=globe?Math.floor((maskCx+halfX-this.domainFullBounds[0]+pixel)/MERCATOR_WORLD_WIDTH):0;
   for(let copy=firstCopy;copy<=lastCopy;copy++){
    const offset=offsetX+copy*MERCATOR_WORLD_WIDTH;
    gl.uniform2f(this.uLoc.mOffset,offset,offsetY);
    const view:Bounds=[-halfX-offset-pixel,-halfY-offsetY-pixel,halfX-offset+pixel,halfY-offsetY+pixel];
    for(const poly of this.domainRings){
     if(outsideMaskView(poly.bounds,view))continue;
     gl.colorMask(false,false,false,false);
     gl.stencilFunc(gl.ALWAYS,0,1);gl.stencilOp(gl.KEEP,gl.KEEP,gl.INVERT);
     for(const r of poly.rings)gl.drawArrays(gl.TRIANGLE_FAN,r.first,r.count);
     gl.colorMask(true,false,false,true);
     gl.uniform4f(this.uLoc.mColor,1,0,0,poly.homeSide);
     gl.stencilFunc(gl.NOTEQUAL,0,1);gl.stencilOp(gl.ZERO,gl.ZERO,gl.ZERO);
     gl.drawArrays(gl.TRIANGLE_STRIP,poly.quadFirst,4);
    }
   }
   gl.colorMask(true,true,true,true);
   gl.disable(gl.STENCIL_TEST);
   gl.bindFramebuffer(gl.FRAMEBUFFER,null);
   this.lastMaskKey=maskKey;
   this.bakedMaskOrigin={...camera};
   this.bakedMaskW=fboW;
   this.bakedMaskH=fboH;
   this.bakedDomainOriginKey=`${this.domainOrigin[0]}:${this.domainOrigin[1]}`;
   this.bakedInteractiveLowRes=lowRes;
   this.surfaceBakes++;
  }
 }

}
