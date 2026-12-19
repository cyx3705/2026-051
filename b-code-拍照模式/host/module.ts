import {registerQueue} from '../../b-code-共享组件/media/host/render-queue.js';
import type {ActivateModule} from '../../../2026-052-NomosCore/b-code-图引擎/host/module-api.js';
import {createTransfers} from '../../b-code-共享组件/server/video/transfer.js';
import {filmBusy,filmTool,callFilmTool,cancelFilmJobs,saveFilmSelection} from './film-author.js';
import {photoCitiesPath} from '../contracts/photo-capitals.js';
import {photoCityCatalog} from './photo-capitals.js';
import {photoTools as photoNames} from '../../b-code-共享组件/media/contracts/studio-tools.js';
import {listSelections,readSelection,writeSelection,readSelectionEdges,writeSelectionEdges,edgeLimit} from './selection-store.js';
import {countryPhotoSizes,photoSelectionEndpoint} from '../contracts/country-photo.js';
import type {HostTool} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/host-tools.js';
import {videoPath} from '../contracts/photo-video.js';
import {createReadStream} from 'node:fs';
import {stat} from 'node:fs/promises';
import {pipeline} from 'node:stream/promises';
import {basename} from 'node:path';
import {filmPath} from './film-package.js';
import type {IncomingMessage,ServerResponse} from 'node:http';
import {closedBoundaryEndpoint,encodeBoundarySelection} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/closed-boundary.js';
import {bindRenderOrigin} from '../../b-code-共享组件/media/host/paths.js';
import { countryPhotoEndpoint, countryPhotoAreasEndpoint, countryPhotoFilename, parseCountryPhotoRequest, parsePhotoArea } from '../contracts/country-photo.js';
import { listCountryPhotos, readHistoricalPhotoSnapshot, renderCountryPhoto } from './country-photo.js';
async function bytes(req: IncomingMessage, limit = 1048576) {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw Error('Request body too large');
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}
async function body(req:IncomingMessage,limit=1048576){
  return JSON.parse((await bytes(req,limit)).toString()||'{}');
}

function json(res:ServerResponse,status:number,value:unknown){
 res.writeHead(status,{'Content-Type':'application/json;charset=utf-8'});res.end(JSON.stringify(value));
}
let activePhoto:AbortController|undefined;
export const activate:ActivateModule=({origin:url,id,signal})=>{
 bindRenderOrigin(url);
 const transfers=createTransfers(url,id,signal);
 const busy=()=>!!activePhoto||filmBusy();
 const occupied=registerQueue(busy,signal);
 const pictures=photoOperations(url,signal,occupied);
 return {
  busy,
  tools:pictures.tools.map(({definition,call})=>({definition,call:(args,modes)=>transfers.run(()=>call(args,modes))})),
  close(){activePhoto?.abort();cancelFilmJobs();},
  async handle(req,res,u){
    if(await transfers.dispatch(req,res,u))return;
    return transfers.run(async()=>{
 try{
    const path=u.pathname;
    if(path===photoSelectionEndpoint&&u.searchParams.has('edges')){
      const key=u.searchParams.get('edges')!;
      res.setHeader('Cache-Control','no-store');
      if(req.method==='POST'&&req.headers['content-type']==='application/octet-stream'){
        await writeSelectionEdges(key,await bytes(req,edgeLimit));
      }else if(req.method==='GET'){
        const data=await readSelectionEdges(key);
        if(data){
          res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':data.length});
          res.end(data);return;
        }
      }else{res.writeHead(400);res.end();return;}
      res.writeHead(204);res.end();return;
    }
    if(path===photoSelectionEndpoint&&req.method==='GET'){
      res.setHeader('Cache-Control','no-store');
      const id=u.searchParams.get('id');
      json(res,200,id?await readSelection(id):await listSelections());
      return;
    }
    if(req.method==='POST'&&path===photoSelectionEndpoint){
      if(u.searchParams.has('draft')){
        const {input,update}=await body(req,64*1024*1024);
        json(res,200,await writeSelection(input,update));return;
      }
      const result=await pictures.selection(await body(req,64*1024*1024));
      if(result===null){res.writeHead(202);res.end();}else json(res,200,result);
      return;
    }
    if(req.method==='GET'&&path.startsWith(videoPath+'/')){
      const file=filmPath(decodeURIComponent(path.slice(videoPath.length+1)));
      if(!file){json(res,404,{error:'视频不存在'});return;}
      const info=await stat(file).catch(()=>undefined);
      if(!info?.isFile()){json(res,404,{error:'视频不存在'});return;}
      res.writeHead(200,{'Content-Type':'video/mp4','Content-Length':info.size,
        'Content-Disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(basename(file))});
      await pipeline(createReadStream(file),res);
      return;
    }
    if(req.method==='GET'&&path===photoCitiesPath){
      const date=u.searchParams.get('date')||'2000-01-01';
      json(res,200,await pictures.cities({date}));
      return;
    }
    if (path === countryPhotoEndpoint || path === countryPhotoAreasEndpoint) {
      if (req.method === 'GET' && path === countryPhotoEndpoint) {
        if(u.searchParams.has('capabilities')){
          json(res,200,{photoAppearance:true});
          return;
        }
        json(res, 200, await pictures.countries());
        return;
      }
      if (req.method !== 'POST') {
        json(res, 405, { error: 'GET or POST required' });
        return;
      }
      const input=await body(req,64*1024*1024);
      if (res.destroyed) return;
      const controller=new AbortController();
      const cancel=()=>controller.abort();
      res.once('close',cancel);
      try{
       if(path===countryPhotoAreasEndpoint){
        const {status,backend,data}=await pictures.area(input,controller.signal);
        res.writeHead(status,{'Content-Type':'application/json','X-Nomos-Geometry-Backend':backend});
        res.end(data);
       }else{
        if(occupied()){json(res,409,{error:'已有视频或图片正在导出'});return;}
        const {png,filename}=await pictures.render(input,controller.signal);
        res.writeHead(200,{'Content-Type':'image/png','Content-Length':png.length,'Content-Disposition':'attachment; filename="'+filename+'"'});
        res.end(png);
       }
      }catch(error){
       if(controller.signal.aborted)return;
       if((error as Error).name==='TimeoutError')json(res,504,{error:'图片渲染超时，请重试或选择较小的尺寸。'});
       else throw error;
      }finally{res.off('close',cancel);}
      return;
    }

    json(res,404,{error:'Unknown route'});
 }catch(error){
  if(!res.headersSent)json(res,400,{error:(error as Error).message});else res.destroy();
 }
    });
  }
 };
};

function photoOperations(url:string,lifetime:AbortSignal,occupied:(skip?:boolean)=>boolean){
 const countries=()=>listCountryPhotos(url,AbortSignal.any([lifetime,AbortSignal.timeout(30_000)]));
 const cities=({date='2000-01-01'}:any)=>photoCityCatalog(date);
 async function area(input:unknown,signal=lifetime){
  const selection=parsePhotoArea(input);
  const result=await fetch(url+closedBoundaryEndpoint,{method:'POST',body:Buffer.from(encodeBoundarySelection({...selection,coast:true})),signal});
  return {data:Buffer.from(await result.arrayBuffer()),status:result.status,backend:result.headers.get('X-Nomos-Geometry-Backend')??'unknown'};
 }
 async function render(input:unknown,request=lifetime){
  const {country,width,height,edits,date,customCountries,displayQuality,appearance}=parseCountryPhotoRequest(input);
  if(occupied())throw Error('已有视频或图片正在导出');
  const controller=activePhoto=new AbortController();
  const limit=AbortSignal.timeout(300_000);
  const signal=AbortSignal.any([lifetime,request,controller.signal,limit]);
  try{
   const historical=date?await readHistoricalPhotoSnapshot(url,date,signal):undefined;
   const {png}=await renderCountryPhoto({origin:url,country,width,height,appearance,displayQuality:Number(displayQuality??1),edits,customCountries,historical,signal});
   return {png,filename:countryPhotoFilename(country,width,height,date)};
  }catch(error){if(limit.aborted)throw limit.reason;throw error;}
  finally{activePhoto=undefined;}
 }
 const photoSchema={type:'object',required:['country','size'],properties:{
  country:{type:'string'},size:{enum:Object.keys(countryPhotoSizes)},date:{type:'string'},edits:{type:'array'},
  customCountries:{type:'array'},displayQuality:{type:'number'},appearance:{type:'object'}
 }};
 const text=(value:unknown)=>({type:'text',text:JSON.stringify(value)});
 function tool(name:string,description:string,inputSchema:object,run:(args:any)=>Promise<unknown>):HostTool{
  return {definition:{name,description,inputSchema},async call(args){return {content:[text(await run(args))]};}};
 }
 const tools:HostTool[]=[
  {definition:filmTool,call:args=>callFilmTool(args,occupied(true)||!!activePhoto)},
  tool(photoNames.countries,'查询拍照模式可选的现代国家。',{type:'object',properties:{}},countries),
  tool(photoNames.cities,'按日期查询拍照模式的城市与首都候选。',{type:'object',properties:{date:{type:'string'}}},cities),
  tool(photoNames.selection,'保存 2000 年基准地图选区，供 nomos_country_video 开始制作。',photoSchema,saveFilmSelection),
  tool(photoNames.area,'按地图选点和行政边线查询闭合区域。',{type:'object',required:['point','linework'],properties:{
   point:{type:'array'},linework:{type:'object'},level:{enum:[1,2]}}},async args=>{
    const r=await area(args);
    if(r.status!==200)throw Error('区域查询失败 '+r.data.toString('utf8').slice(0,200));
    return JSON.parse(r.data.toString('utf8'));
   }),
  {definition:{name:photoNames.render,description:'按国家、日期、尺寸和选区调整渲染 PNG。',inputSchema:photoSchema},
   async call(args){
    const {png,filename}=await render(args);
    return {content:[text({filename}),{type:'image',mimeType:'image/png',data:png.toString('base64')}]};
   }}
 ];
 return {tools,render,area,cities,countries,selection:saveFilmSelection};
}
