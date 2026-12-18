import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {ISO_COUNTRY_META} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/country-meta.js';
import {DATA} from '../../b-code-共享组件/media/host/paths.js';

// Resolve Chinese country display name from DATA/城市场 or fallback table.
let cachedNames:Record<string,string>|undefined;
export function countryZhName(iso:string,fallback:string){
 if(!cachedNames){
  cachedNames={};
  try{
   const raw=JSON.parse(readFileSync(resolve(DATA,'城市场','global-cities.json'),'utf8'));
   for(const c of raw?.countries??[]){if(c.iso&&c.zhName)cachedNames[c.iso]=c.zhName;}
  }catch{}
 }
 return cachedNames[iso]||ISO_COUNTRY_META[iso]?.[1]||fallback;
}
