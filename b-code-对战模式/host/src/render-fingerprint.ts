import {createHash} from 'node:crypto';
import {readdir} from 'node:fs/promises';
import {join} from 'node:path';
export {hashFile,hashRenderInput,mapDataFingerprint} from '../../../../2026-052-NomosCore/b-code-图引擎/server/map-data-fingerprint.js';

export async function renderBundleFiles(web:string,mode:string,entries:string[]){
 const files=new Set(entries);
 for(const root of [web,mode]){
  for(const path of await readdir(root,{recursive:true})){
   if(/\.(js|html|css|svg|wasm)$/.test(path))files.add(join(root,path));
  }
 }
 return files;
}

export function renderIdentity(modeId:string,source:string,content:unknown,settings:object){
 const digest=createHash('sha256');
 let chunk='';
 function append(part:string){
  chunk+=part;
  if(chunk.length>=65536){digest.update(chunk);chunk='';}
 }
 // Stable JSON key order across file/object inputs. A large settlement never
 // needs a second full-size Unicode string merely to identify the render.
 function visit(value:unknown){
  if(Array.isArray(value)){
   if(value.length<=4&&value.every(n=>typeof n==='number')){append(JSON.stringify(value));return;}
   append('[');
   for(let i=0;i<value.length;i++){if(i)append(',');visit(value[i]);}
   append(']');
  }else if(value&&typeof value==='object'){
   const record=value as Record<string,unknown>;
   append('{');let separator='';
   for(const key of Object.keys(record).sort()){
    if(record[key]===undefined)continue;
    append(separator+JSON.stringify(key)+':');visit(record[key]);separator=',';
   }
   append('}');
  }else append(JSON.stringify(value)??'null');
 }
 visit([modeId,1,source,settings,content]);return digest.update(chunk).digest('hex');
}
