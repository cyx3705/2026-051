/* Each transport connects to the workspace host, which owns the shared director. */
import {createInterface} from 'node:readline';
import {coreUrl,ensureHostHandle} from './host-client.js';
import type {RpcRequest} from './mcp-surface.js';
import {ScriptInputError,validateScriptTool} from './script-input.js';
import {battleMcpTool} from '../../video/contracts/command-bindings.js';

const url=new URL(coreUrl);
function send(msg:unknown){
 process.stdout.write(JSON.stringify(msg)+'\n');
}

const rl=createInterface({input:process.stdin,crlfDelay:Infinity});
rl.on('line',line=>{
 const trimmed=line.trim();
 if(!trimmed)return;
 void(async()=>{
  let req:RpcRequest;
  try{req=JSON.parse(trimmed);}catch{return;}
  try{
   const {name,arguments:args}=req.params??{};
   const groupedValidation=name===battleMcpTool&&args?.action==='call'&&args.operation==='nomos_validate_script'&&
    (args.arguments===undefined||args.arguments&&typeof args.arguments==='object'&&!Array.isArray(args.arguments));
   const input=groupedValidation?args.arguments:args;
   if(req.method==='tools/call'&&(name==='nomos_validate_script'||groupedValidation)&&(input?.script!==undefined||input?.scriptPath!==undefined)){
    const result=await validateScriptTool(groupedValidation?args.arguments:args);
    send({jsonrpc:'2.0',id:req.id,result});
    return;
   }
   await ensureHostHandle(url.origin);
   const response=await fetch(new URL('/modes/battle/api/mcp',url),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(req)});
   if(!response.ok)throw Error('Nomos HTTP '+response.status);
   if(response.status!==202)send(await response.json());
  }catch(e){
   if(req.id!==undefined&&req.id!==null){
    const error=e instanceof ScriptInputError?e.rpcError:{code:-32603,message:(e as Error).message||String(e)};
    send({jsonrpc:'2.0',id:req.id,error});
   }
  }
 })();
});
