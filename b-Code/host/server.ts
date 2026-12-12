import {exportHistory} from './export-history.js';
import {createServer,type IncomingMessage,type ServerResponse} from 'node:http';
import {closedBoundaryEndpoint,encodeBoundarySelection} from '../../../2026-052-NomosCore/b-code-底座服务/contracts/closed-boundary.js';
import {NOMOS_RENDER_URL as url} from '../src/paths.js';
import { historicalEventsEndpoint, westwardProjectEndpoint } from '../contracts/project.js';
import { countryPhotoEndpoint, countryPhotoAreasEndpoint, countryPhotoFilename, parseCountryPhotoRequest, parsePhotoArea } from '../contracts/country-photo.js';
import { listCountryPhotos, readHistoricalPhotoSnapshot, renderCountryPhoto } from '../host/country-photo.js';
import { readHistoricalEventField } from '../host/events.js';
import { readWestwardProject } from '../host/video-mode.js';
async function body(req: IncomingMessage, limit = 1048576) {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw Error('Request body too large');
    chunks.push(c);
  }
  return JSON.parse(Buffer.concat(chunks).toString() || '{}');
}

function json(res:ServerResponse,status:number,value:unknown){
 res.writeHead(status,{'Content-Type':'application/json;charset=utf-8'});res.end(JSON.stringify(value));
}
const port=Number(process.env.NOMOS_STUDIO_PORT??8051);
let exporting=false;
let activePhoto:AbortController|undefined;
createServer(async(req,res)=>{
 try{
    const path=new URL(req.url||'/',url).pathname;
    if(req.headers.origin&&req.headers.origin!=='http://127.0.0.1:'+port){json(res,403,{error:'Origin mismatch'});return;}
    if(req.method==='POST'&&path===westwardProjectEndpoint){
      const input=await body(req,16*1024*1024);
      if(exporting){json(res,409,{error:'已有视频正在导出'});return;}
      exporting=true;
      const controller=new AbortController();
      res.once('close',()=>controller.abort());
      res.writeHead(200,{'Content-Type':'application/x-ndjson','Cache-Control':'no-store'});
      res.flushHeaders();
      try{
        const output=await exportHistory(input,controller.signal,progress=>res.write(JSON.stringify({progress})+'\n'));
        res.end(JSON.stringify({output})+'\n');
      }catch(e){if(!res.destroyed)res.end(JSON.stringify({error:(e as Error).message})+'\n');}
      finally{exporting=false;}
      return;
    }
    if (req.method==="GET" &&(path===westwardProjectEndpoint||path===historicalEventsEndpoint)) {
      const value = path === westwardProjectEndpoint ? await readWestwardProject() : await readHistoricalEventField();
      json(res, 200, value);
      return;
    }
    if (path === countryPhotoEndpoint || path === countryPhotoAreasEndpoint) {
      if (req.method === 'GET' && path === countryPhotoEndpoint) {
        json(res, 200, await listCountryPhotos(url, AbortSignal.timeout(30_000)));
        return;
      }
      if (req.method !== 'POST') {
        json(res, 405, { error: 'GET or POST required' });
        return;
      }
      const input=await body(req,64*1024*1024);
      if (res.destroyed) return;
      if(path!==countryPhotoEndpoint){
        const controller=new AbortController();
        const cancel=()=>controller.abort();
        res.once('close',cancel);
        try{
          const signal=controller.signal;
          const selection=parsePhotoArea(input);
          const result=await fetch(url+closedBoundaryEndpoint,{method:'POST',body:Buffer.from(encodeBoundarySelection({...selection,coast:true})),signal});
          const bytes=Buffer.from(await result.arrayBuffer());
          res.writeHead(result.status,{'Content-Type':'application/json','X-Nomos-Geometry-Backend':result.headers.get('X-Nomos-Geometry-Backend')??'unknown'});
          res.end(bytes);
        }catch(error){
          if(!controller.signal.aborted)throw error;
        }finally{res.off('close',cancel);}
        return;
      }
      const {country,width,height,edits,date,customCountries,displayQuality}=parseCountryPhotoRequest(input);
      if (activePhoto) {
        json(res, 409, { error: '已有照片正在渲染，请稍后重试。' });
        return;
      }
      const controller=activePhoto=new AbortController();
      const cancel=()=>controller.abort();
      const limit=AbortSignal.timeout(300_000);
      res.once('close',cancel);
      try {
        const signal=AbortSignal.any([controller.signal,limit]);
        const historical=date?await readHistoricalPhotoSnapshot(url,date,signal):undefined;
        const {png}=await renderCountryPhoto({origin:url,country,width,height,displayQuality:Number(displayQuality??1),edits,customCountries,historical,signal});
        if (controller.signal.aborted) return;
        res.writeHead(200,{
          'Content-Type':'image/png','Content-Length':png.length,
          'Content-Disposition':`attachment; filename="${countryPhotoFilename(country,width,height,date)}"`,
        });
        res.end(png);
      } catch(error) {
        if (controller.signal.aborted) return;
        if (limit.aborted) json(res,504,{error:'图片渲染超时，请重试或选择较小的尺寸。'});
        else throw error;
      } finally {
        res.off('close',cancel);
        activePhoto=undefined;
      }
      return;
    }

    json(res,404,{error:'Unknown route'});
 }catch(error){
  if(!res.headersSent)json(res,400,{error:(error as Error).message});else res.destroy();
 }
}).listen(port,'127.0.0.1');
