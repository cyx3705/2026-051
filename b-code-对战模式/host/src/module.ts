import {battleMcpTool} from '../../video/contracts/command-bindings.js';
import {interactionCall} from '../../video/contracts/interaction-tools.js';
import {createTransfers} from '../../../b-code-共享组件/server/video/transfer.js';
import type {IncomingMessage, ServerResponse} from 'node:http';
import { createReadStream, existsSync } from 'node:fs';
import {extname,relative,resolve,isAbsolute} from 'node:path';
import type {ActivateModule} from '../../../../2026-052-NomosCore/b-code-图引擎/host/module-api.js';
import { createBattleHttp } from '../../video/host/http.js';
import { UnifiedNomosMcp,NOMOS_MCP_TOOLS,type RpcRequest } from './mcp-surface.js';
import { EXPORTS } from './paths.js';
import { Tasks } from './tasks.js';
import { readViewerSettings, updateViewerSettings } from './viewer-settings.js';
import { workflowCommands as command } from '../contracts/workflow-commands.js';
import { workflowHandlers } from './workflow-commands.js';

const mime: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.mp4': 'video/mp4',
  '.nomos': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json',
};

function json(res: ServerResponse, status: number, value: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(value));
}

function file(res: ServerResponse, path: string) {
  if (!existsSync(path)) {
    json(res, 404, { error: 'Data unavailable' });
    return;
  }
  res.setHeader('Content-Type', mime[extname(path)] || 'application/octet-stream');
  const stream = createReadStream(path);
  stream.on('error', e => res.destroy(e));
  stream.pipe(res);
}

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

export const activate:ActivateModule=async ({origin:url,spatial:mapBase,id,signal})=>{
const transfers=createTransfers(url,id,signal);
const port=Number(new URL(url).port);
const tasks=new Tasks(url);
await tasks.restore();
const mcpSurface=new UnifiedNomosMcp({
 tasks,hostUrl:url,countryDirectory:async()=>mapBase.getCountryDirectory()
});
const battleHttp = createBattleHttp({
  url,
  port,
  runtime:mcpSurface.interactions!,
  async invoke(operation,command,requestSignal){
    const result=await mcpSurface.invokeTool(battleMcpTool,interactionCall(operation,command),requestSignal);
    return JSON.parse(result.content[0].text);
  },
  body,
  json,
});

return {
  busy:()=>!!mcpSurface.interactions?.busy||!!battleHttp.health().frontlineSessions||
    tasks.list().some(t=>t.state==='running'||t.state==='queued'),
  tools:NOMOS_MCP_TOOLS.map(definition=>({
    definition,
    call:(args,_modes,requestSignal)=>transfers.run(()=>mcpSurface.invokeTool(definition.name,args,requestSignal))
  })),
  rpc:(request,requestSignal)=>transfers.run(()=>mcpSurface.handleRpc(request as RpcRequest,requestSignal)),
  async close(){
    battleHttp.close();
    tasks.close();
    await mcpSurface.close();
  },
  async handle(req,res,u){
    if(await transfers.dispatch(req,res,u))return;
    return transfers.run(async()=>{
  try {
    // Old viewer URLs are aliases of the shared kernel routes.
    if (u.pathname === '/frontline-landscape') u.pathname = '/_engine/fields/frontline/landscape';
    if (u.pathname === '/compute-frontline-field') u.pathname = '/_engine/fields/frontline/grid';
    const path = u.pathname;

    if(await mapBase.handle(req,res,u))return;

    if (battleHttp.matches(req.method, path)) {
      await battleHttp.handle(req, res, u);
      return;
    }

    if (path === '/tasks' && req.method === 'GET') {
      json(res, 200, workflowHandlers[command.taskStatus](tasks));
      return;
    }
    if (path.startsWith('/tasks/') && !path.endsWith('/cancel') && req.method === 'GET') {
      const id = decodeURIComponent(path.slice('/tasks/'.length));
      const item = await workflowHandlers[command.taskStatus](tasks, id);
      if (!item) { json(res, 404, { error: 'Task not found' }); return; }
      json(res, 200, item);
      return;
    }
    if (path === '/tasks/export' && req.method === 'POST') {
      if (req.headers.origin && req.headers.origin !== url) throw Error('Origin mismatch');
      const config = await body(req, 64 * 1024 * 1024);
      const task = workflowHandlers[command.exportVideo](tasks, config);
      json(res, 202, task);
      return;
    }
    if (path.startsWith('/tasks/') && path.endsWith('/cancel') && req.method === 'POST') {
      json(res, 200, workflowHandlers[command.cancelTask](tasks, decodeURIComponent(path.split('/')[2])));
      return;
    }
    if (path === '/viewer-settings') {
      if (req.method === 'GET') { json(res, 200, await readViewerSettings()); return; }
      if (req.method === 'POST') {
        if (req.headers.origin && req.headers.origin !== url) throw Error('Origin mismatch');
        const patch = await body(req);
        if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
          json(res, 400, { error: 'Invalid viewer settings' });
          return;
        }
        json(res, 200, await updateViewerSettings(patch, u.searchParams.get('defaults') === '1'));
        return;
      }
    }

    if (req.method !== 'GET') {
      json(res, 405, { error: 'GET required' });
      return;
    }

    if (path === '/frontline-fractal') {
      json(res, 200, {
        bounds: [-3757032.814272983, 2504688.542848654, 6261721.357121639, 12523442.714243278],
        gridResolution: [512, 512],
        seed: 47,
      });
      return;
    }

    if (path.startsWith('/exports/')) {
      const rel = decodeURIComponent(path.slice('/exports/'.length));
      const expTarget = resolve(EXPORTS, rel);
      if (relative(EXPORTS, expTarget).startsWith('..')||isAbsolute(relative(EXPORTS,expTarget))) {
        json(res, 403, { error: 'Invalid export path' });
        return;
      }
      file(res, expTarget);
      return;
    }

    json(res,404,{error:'Not found'});
  } catch (e) {
    console.error('[HTTP error]', req.url, (e as Error).message);
    if (!res.headersSent) {
      const msg = (e as Error).message;
      json(res, msg === 'Superseded' ? 409 : msg.includes('queue') ? 503 : 400, { error: msg });
    } else {
      res.destroy();
    }
  }
    });
  }
};
};
