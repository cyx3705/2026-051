import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {COMPUTE,DATA,ROOT} from '../../host/src/paths.js';
import {CountryRenderCache} from '../../../../2026-052-NomosCore/b-code-图引擎/server/country-render-cache.js';
import {TerritoryTopology,type AtlasRequest} from '../contracts/territory-topology.js';
import {ArbitrationSessions} from './arbitration.js';
import type {LiveSession} from './live-session.js';

export type BattleInteractions=ReturnType<typeof createBattleInteractions>;

export function createBattleInteractions(url:string,live:LiveSession){
 const atlasMemory=new Map<string,Promise<TerritoryTopology>>();
 const atlasCache=new CountryRenderCache(DATA,COMPUTE,'territory-atlas');
 let atlasRevision:Promise<string>|undefined;
 const arbitration=new ArbitrationSessions(url,undefined,spec=>{
  const key=JSON.stringify(spec),found=atlasMemory.get(key);
  if(found)return found;
  const next=atlasBytes(spec).then(data=>new TerritoryTopology(JSON.parse(data.toString())));
  if(atlasMemory.size>=4)atlasMemory.delete(atlasMemory.keys().next().value!);
  atlasMemory.set(key,next);
  next.catch(()=>{if(atlasMemory.get(key)===next)atlasMemory.delete(key);});
  return next;
 });
 async function atlasBytes(spec:AtlasRequest):Promise<Buffer>{
  if(spec.cuts?.length){
   const {cuts,...base}=spec;
   const atlas=JSON.parse((await atlasBytes(base)).toString());
   const refined=await arbitration.executePoliticalEvent({action:'refine_territory_cuts',atlas,cuts},{timeoutMs:180000});
   return Buffer.from(JSON.stringify(refined));
  }
  atlasRevision??=Promise.all(['Settlement.py','settlement_topology.py'].map(name=>readFile(join(ROOT,'video','host',name))))
   .then(parts=>createHash('sha256').update(parts[0]).update(parts[1]).digest('hex'))
   .catch(error=>{atlasRevision=undefined;throw error;});
  const build=async()=>Buffer.from(JSON.stringify(await arbitration.executePoliticalEvent({action:'build_territory_atlas',spec},{timeoutMs:180000})));
  return atlasCache.get('atlas:'+await atlasRevision+':'+JSON.stringify(spec),build);
 }

 return {
  live,arbitration,atlasBytes,
  get busy(){return !!live.state.session||arbitration.busy;},
  close(){live.close();arbitration.close();atlasMemory.clear();}
 };
}
