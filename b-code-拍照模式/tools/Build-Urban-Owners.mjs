// Cache only the base-map ownership of GHS-SMOD cells. Borders and components
// are resolved again for each film, including countries outside the selection.
import {build} from 'esbuild';
import {createHash} from 'node:crypto';
import {readFile} from '../../../2026-052-NomosCore/b-code-图引擎/server/field-store.ts';
import {writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const code=resolve(import.meta.dirname,'..');
const data=process.env.NOMOS_DATA_DIR||resolve(code,'../../2026-052-NomosCore/b-Data');
const origin=process.env.NOMOS_RENDER_URL||'http://127.0.0.1:8047';
const bundle=await build({entryPoints:[resolve(code,'host/film-grid.ts')],write:false,bundle:true,format:'esm'});
const {gridRows,sparseRanges,width,height}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
const prefix=resolve(data,'城市场/urban-2025');
const info=JSON.parse(await readFile(prefix+'.json','utf8'));
const raw=await readFile(prefix+'.bin');
if(info.year!==2025||info.width!==width||info.height!==height||raw.length!==info.count*8||
 createHash('sha256').update(raw).digest('hex')!==info.sha256)throw Error('城市场格式或校验值不符');
const cells=new Uint32Array(raw.buffer,raw.byteOffset,info.count);
if(!cells.every((cell,i)=>!i||cell>cells[i-1]))throw Error('城区格必须按编号升序排列');
async function get(path){
 const response=await fetch(origin+path,{signal:AbortSignal.timeout(60000)});
 if(!response.ok)throw Error(path+' HTTP '+response.status);
 return response.json();
}
const {countryCodes}=await get('/_engine/regions/codes');
const {items,nextCursor}=await get('/api/map/features?kind=country&bounds=-20037508.34,-20037508.34,20037508.34,20037508.34&limit=500');
if(nextCursor||items.length<200)throw Error('地图目录不完整');
const owners=new Map(),assigned=new Uint8Array(cells.length);
for(const {id:iso} of items){
 const id=countryCodes[iso];
 if(!id)throw Error('国家目录缺少 '+iso);
 if(owners.has(id)||iso==='ATA')continue;
 const {rings}=await get('/_engine/regions/footprint/'+iso);
 const ranges=sparseRanges(cells,gridRows(rings));
 if(!ranges.length)continue;
 owners.set(id,ranges);
 for(let i=0;i<ranges.length;i+=2)assigned.fill(1,ranges[i],ranges[i+1]);
}
const matched=assigned.reduce((a,b)=>a+b,0);
if(matched<cells.length*.95)throw Error('城市场与地图边界覆盖不足');
const lines=[...owners].map(([key,ranges])=>'  '+JSON.stringify(key)+':'+JSON.stringify(ranges));
const json='{"sha256":"'+info.sha256+'","owners":{\n'+lines.join(',\n')+'\n}}\n';
await writeFile(resolve(code,'host/urban-owners.json'),json);
console.log('城区格归属',matched,'/',cells.length,'涉及',owners.size,'个选区');
