import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {DATA} from './paths.js';
import {ISO_COUNTRY_META} from '../../../2026-053-NomosBattle/b-code-对战宿主/src/country-names.js';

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
