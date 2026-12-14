// Rank against the same selectable map footprints as the country video.
import {build} from 'esbuild';
import {writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const code=resolve(import.meta.dirname,'..');
const origin=process.env.NOMOS_RENDER_URL||'http://127.0.0.1:8047';
const bundle=await build({entryPoints:[resolve(code,'host/film-grid.ts')],write:false,bundle:true,format:'esm'});
const {gridRows,gridAreaKm2,width}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
async function get(path){
 const response=await fetch(origin+path,{signal:AbortSignal.timeout(60000)});
 if(!response.ok)throw Error(path+' HTTP '+response.status);
 return response.json();
}
const {territories,countryCodes}=await get('/_engine/regions/codes');
const {items,nextCursor}=await get('/api/map/features?kind=country&bounds=-20037508.34,-20037508.34,20037508.34,20037508.34&limit=500');
if(nextCursor||items.length<200)throw Error('地图目录不完整');
const peers=[],seen=new Set();
for(const {id:iso,name} of items){
 if(territories[iso]||['ATA','ESH','COK','NIU'].includes(iso))continue;
 const subjectId=countryCodes[iso];
 if(!subjectId)throw Error('国家目录缺少 '+iso);
 if(seen.has(subjectId))continue;
 seen.add(subjectId);
 const {rings}=await get('/_engine/regions/footprint/'+iso);
 const areaKm2=gridAreaKm2(gridRows(rings));
 if(!Number.isFinite(areaKm2))throw Error('面积计算异常 '+iso);
 if(areaKm2>0)peers.push({iso,subjectId,name,areaKm2});
}
if(peers.length<185)throw Error('面积参照国过少');
peers.sort((a,b)=>b.areaKm2-a.areaKm2||a.iso.localeCompare(b.iso));
await writeFile(resolve(code,'host/area-peers.json'),JSON.stringify({width,peers},null,1)+'\n');
console.log('面积参照国',peers.length);
