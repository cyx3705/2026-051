// Refresh the offline 2025 comparison table from two unzipped World Bank WDI CSVs.
import {build} from 'esbuild';
import {open,readFile} from '../../../2026-052-NomosCore/b-code-图引擎/server/field-store.ts';
import {writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
const code=resolve(import.meta.dirname,'..');
const data=resolve(process.env.NOMOS_DATA_DIR||resolve(code,'../../2026-052-NomosCore/b-Data'));
const origin=process.env.NOMOS_RENDER_URL||'http://127.0.0.1:8047';
const year=2025;
async function indicator(file,id){
 const lines=(await readFile(file,'utf8')).trim().split(/\r?\n/);
 // WDI quotes every column, including empty observations. Commas in names are data.
 const cells=line=>line.slice(1).replace(/",?$/,'').split('","');
 const column=cells(lines[4]).indexOf(String(year));
 const values=new Map();
 for(const row of lines.slice(5).map(cells)){
  if(row[3]===id&&Number(row[column])>0)values.set(row[1],Number(row[column]));
 }
 if(values.size<200)throw Error('WDI 数据不足或 CSV 格式错误 '+id);
 return {values,date:cells(lines[2])[1]};
}
const gdp=await indicator(process.argv[2],'NY.GDP.MKTP.CD');
const pop=await indicator(process.argv[3],'SP.POP.TOTL');
async function get(path){
 const res=await fetch(origin+path,{signal:AbortSignal.timeout(60000)});
 if(!res.ok)throw Error(path+' HTTP '+res.status);
 return res.json();
}
const {territories}=await get('/_engine/regions/codes');
const {items,nextCursor}=await get('/api/map/features?kind=country&bounds=-20037508.34,-20037508.34,20037508.34,20037508.34&limit=500');
if(nextCursor||items.length<200)throw Error('地图目录不完整');
const bundle=await build({entryPoints:[resolve(code,'host/film-grid.ts')],write:false,bundle:true,format:'esm'});
const {gridReader,gridRows,width,cellAreaKm2,densityCells,step}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
const field=async dir=>{
 const meta=JSON.parse(await readFile(resolve(data,dir,'field.json'),'utf8'));
 if(meta.sampleSpacing!==step||meta.encoding!=='f32-le'||(dir==='人口密度场'&&(meta.year!==year||meta.units[0]!=='people/km^2')))throw Error('请核对数据年份或格式 '+dir);
 return open(resolve(data,dir,'tiles.bin'),'r');
};
const people=await field('人口密度场'),activity=await field('经济场');
const readPop=gridReader(people,2),readEcon=gridReader(activity);
const residents=new Float64Array(width),gdpTotals=new Float64Array(width);
const p=new Float32Array(width*2),e=new Float32Array(width);
async function measure(iso){
 const rows=gridRows((await get('/_engine/regions/footprint/'+iso)).rings);
 let population=0,weight=0;
 for(const [j,xs] of [...rows].sort((a,b)=>a[0]-b[0])){
  await readPop(j,xs,p);await readEcon(j,xs,e);
  const area=cellAreaKm2(j);
  densityCells(p,xs,area,residents,2);
  densityCells(e,xs,area,gdpTotals);
  for(let i=0;i<xs.length;i+=2)for(let x=xs[i];x<xs[i+1];x++){
   if(p[2*x]>0)population+=residents[x];
   if(!Number.isFinite(e[x])||e[x]<0)throw Error('经济场缺测 '+iso);
   weight+=gdpTotals[x];
  }
 }
 return {population,weight};
}
// Allocate a national series across its separated states/islands only. Dependencies
// with their own statistical scope must not take a share of the parent's GDP.
const split=new Set('XAK XHI XCN XCE XML XAZ XMD XKG XCH XEI XJF XGA XAN XFN XNI XLA XOG XRO XAB XLH GUF MTQ GLP REU MYT'.split(' '));
const groups=new Map();
try{
 for(const {id,name} of items){
  const base=split.has(id)?territories[id]?.parent:id;
  if(!gdp.values.has(base))continue;
  if(!groups.has(base))groups.set(base,[]);
  groups.get(base).push({id,name,...await measure(id)});
 }
}finally{await people.close();await activity.close();}
const anchors={},peers={};
for(const [base,parts] of groups){
 const country=parts.find(x=>x.id===base);
 if(!country)throw Error('缺少本土 '+base);
 const weight=parts.reduce((s,x)=>s+x.weight,0),usd=gdp.values.get(base);
 const population=parts.reduce((s,x)=>s+x.population,0);
 for(const part of parts)if(part.weight>0)anchors[part.id]=Math.round(usd*(part.weight/weight));
 if(territories[base])continue;
 const coverage=population/pop.values.get(base);
 // Official population is only a coverage check. The denominator is always the field sum.
 peers[base]={name:country.name,usd:Math.round(usd),population:coverage>=.75&&coverage<=1.25?population:null};
}
if(Object.keys(peers).length<160)throw Error('可比国家过少');
const snapshot={year,gdpUpdated:gdp.date,populationUpdated:pop.date,anchors,peers};
await writeFile(resolve(code,'host/gdp-2025.json'),JSON.stringify(snapshot,null,1)+'\n');
console.log('GDP',Object.keys(peers).length,'per capita',Object.values(peers).filter(p=>p.population).length);
