import {readFile} from '../../../2026-052-NomosCore/b-code-图引擎/server/field-store.js';
import {join} from 'node:path';
import {DATA} from '../../b-code-共享组件/media/host/paths.js';
import {NOMOS_RENDER_URL} from '../../b-code-共享组件/media/host/paths.js';
import type {PhotoFilmScene} from '../contracts/photo-video.js';
import {selectionRows,gridRows,width,height,step,rad,radius,type Rows} from './film-grid.js';

type LineFeature={type?:string;properties?:{river_id?:string|number;name?:string;name_zh?:string|null;name_alt?:string[];length_km?:number;flow_cms?:number|null;international?:boolean|null;is_lake_centerline?:boolean};geometry?:{type:string;coordinates:any}};
type RiverFile={type?:string;metadata?:{source?:string;limitations?:string};features?:LineFeature[]};
type Stat={name:string;km:number;international:boolean;lon:number;lat:number;flowCms?:number};
type RankedStat=Stat&{riverId:string};
const sampleMeters=350;
const radians=Math.PI/180;
const mercY=(lat:number)=>radius*Math.asinh(Math.tan(lat*radians));
const col=(lon:number)=>Math.max(0,Math.min(width-1,Math.floor((lon+180)/step)));
const row=(lat:number)=>Math.max(0,Math.min(height-1,Math.floor((90-Math.atan(Math.sinh(mercY(lat)/radius))/radians)/step)));
function inRows(rows:Rows,lon:number,lat:number){
 const xs=rows.get(row(lat));if(!xs)return false;const x=col(lon);
 let low=0,high=xs.length/2-1;
 while(low<=high){const mid=(low+high)>>1,start=xs[mid*2],end=xs[mid*2+1];if(x<start)high=mid-1;else if(x>=end)low=mid+1;else return true;}
 return false;
}
function selectedCell(rows:Rows,x:number,j:number){
 const xs=rows.get(j);if(!xs)return false;let low=0,high=xs.length/2-1;
 while(low<=high){const mid=(low+high)>>1,start=xs[mid*2],end=xs[mid*2+1];if(x<start)high=mid-1;else if(x>=end)low=mid+1;else return true;}
 return false;
}
const distance=(a:number[],b:number[])=>{
 const lat1=a[1]*radians,lat2=b[1]*radians,dlat=lat2-lat1,dlon=(b[0]-a[0])*radians;
 const h=Math.sin(dlat/2)**2+Math.cos(lat1)*Math.cos(lat2)*Math.sin(dlon/2)**2;
 return 2*radius*Math.asin(Math.min(1,Math.sqrt(h)));
};
function nearSelection(rows:Rows,lon:number,lat:number):[number,number]|undefined{
 const j=row(lat),x=col(lon);
 let nearest:[number,number]|undefined,nearestDistance=Infinity;
 for(let y=Math.max(0,j-1);y<=Math.min(height-1,j+1);y++){
  const xs=rows.get(y);if(!xs)continue;
  for(let xx=Math.max(0,x-2);xx<=Math.min(width-1,x+2);xx++){
   let low=0,high=xs.length/2-1,selected=false;
   while(low<=high){const mid=(low+high)>>1,start=xs[mid*2],end=xs[mid*2+1];if(xx<start)high=mid-1;else if(xx>=end)low=mid+1;else{selected=true;break;}}
   if(selected){
    let edge=false;
    for(let dy=-1;dy<=1&&!edge;dy++)for(let dx=-1;dx<=1;dx++)if((dx||dy)&&!selectedCell(rows,xx+dx,y+dy)){edge=true;break;}
    if(!edge)continue;
    const point:[number,number]=[-180+(xx+.5)*step,90-(y+.5)*step],d=distance([lon,lat],point);if(d<=950&&d<nearestDistance){nearest=point;nearestDistance=d;}
   }
  }
 }
 return nearest;
}
function lines(feature:LineFeature):number[][][]{
 const g=feature.geometry;if(!g)return [];
 if(g.type==='LineString')return [g.coordinates];
 if(g.type==='MultiLineString')return g.coordinates;
 return [];
}
function shortName(f:LineFeature){return String(f.properties?.name_zh||f.properties?.name||'').trim();}
function csvFields(line:string){
 const out:string[]=[];let value='',quoted=false;
 for(let i=0;i<line.length;i++){const ch=line[i];if(ch==='"'){if(quoted&&line[i+1]==='"'){value+='"';i++;}else quoted=!quoted;}else if(ch===','&&!quoted){out.push(value);value='';}else value+=ch;}
 out.push(value);return out;
}
type FlowCandidate={properties?:{river_id?:string;source_feature_id?:string;name?:string;sample_index?:number;flow_cms?:number;distance_m?:number};geometry?:{coordinates?:[number,number]}};
export function estimateRiverFlows(rows:Rows,candidates:FlowCandidate[],highConfidence:Set<string>,names:Map<string,string>){
 const samples=new Map<string,Map<number,Array<{flow:number;lon:number;lat:number}>>>();
 for(const candidate of candidates){
  const p=candidate.properties,point=candidate.geometry?.coordinates;
  if(!p?.river_id||!p.source_feature_id||!highConfidence.has(`${p.river_id}\0${p.source_feature_id}`)||!Number.isInteger(p.sample_index)||!point||typeof p.flow_cms!=='number'||!Number.isFinite(p.flow_cms)||p.flow_cms<0||!inRows(rows,point[0],point[1]))continue;
  const key=`${p.river_id}\0${p.source_feature_id}`;let byIndex=samples.get(key);if(!byIndex)samples.set(key,byIndex=new Map());
  const values=byIndex.get(p.sample_index!)||[];values.push({flow:p.flow_cms,lon:point[0],lat:point[1]});byIndex.set(p.sample_index!,values);
 }
 const byRiver=new Map<string,{name:string;flowCms:number;lon:number;lat:number}>();
 for(const [key,byIndex] of samples){
  const [riverId]=key.split('\0'),indices=[...byIndex.keys()].sort((a,b)=>a-b);
  for(let i=0;i+2<indices.length;i++){
   const a=indices[i],b=indices[i+1],c=indices[i+2];if(b!==a+1||c!==b+1)continue;
   const med=(values:Array<{flow:number;lon:number;lat:number}>)=>[...values].sort((x,y)=>x.flow-y.flow)[Math.floor(values.length/2)].flow;
   const flowCms=[med(byIndex.get(a)!),med(byIndex.get(b)!),med(byIndex.get(c)!)].sort((x,y)=>x-y)[1],center=byIndex.get(b)![0],prior=byRiver.get(riverId);
   if(!prior||flowCms>prior.flowCms)byRiver.set(riverId,{name:names.get(riverId)||'具名河流',flowCms,lon:center.lon,lat:center.lat});
  }
 }
 let maxFlow:{name:string;lon:number;lat:number;flowCms:number}|undefined;
 for(const estimate of byRiver.values())if(!maxFlow||estimate.flowCms>maxFlow.flowCms)maxFlow=estimate;
 return {byRiver,maxFlow};
}

// Sample each source reach along its centreline; the 350 m intervals bound
// selection-edge quantisation while keeping global processing practical.
export function measureRivers(scene:PhotoFilmScene,features:LineFeature[],signal:AbortSignal,source:string,foreignRows:Rows[]=[],foreignAvailable=foreignRows.length>0):{rivers:RankedStat[];maxFlow?:{name:string;lon:number;lat:number;flowCms:number};source:string}{
 const rows=selectionRows(scene),byId=new Map<string,{name:string;inside:number;positions:Array<{lon:number;lat:number;km:number}>;flow?:number;international:boolean}>(),seenSamples=new Set<string>();
 const rowIds=[...rows.keys()],minRow=Math.min(...rowIds),maxRow=Math.max(...rowIds);
 let minX=width,maxX=0;for(const xs of rows.values())for(let i=0;i<xs.length;i+=2){minX=Math.min(minX,xs[i]);maxX=Math.max(maxX,xs[i+1]);}
 const minLat=90-(maxRow+1)*step,maxLat=90-minRow*step;
 // Avoid a world-wide bbox for selections crossing the date line.
 const broadLongitude=maxX-minX>width/2;
 let maxFlow:{name:string;lon:number;lat:number;flowCms:number}|undefined;
 for(const feature of features){
  signal.throwIfAborted();const p=feature.properties||{},id=String(p.river_id??'').trim(),name=shortName(feature);
  if(!id||!name||p.is_lake_centerline)continue;
  let stat=byId.get(id);if(!stat){stat={name,inside:0,positions:[],international:p.international===true};byId.set(id,stat);}
  const flow=typeof p.flow_cms==='number'&&Number.isFinite(p.flow_cms)&&p.flow_cms>=0?p.flow_cms:undefined;
  for(const line of lines(feature)){
   const samples:{lon:number;lat:number;km:number;inside:boolean;near:boolean;nearPoint?:[number,number];foreign:boolean}[]=[];
   for(let k=1;k<line.length;k++){
    const a=line[k-1],b=line[k],len=distance(a,b);if(!Number.isFinite(len)||len<=0)continue;
    const segmentMinLat=Math.min(a[1],b[1]),segmentMaxLat=Math.max(a[1],b[1]);
    const crossesDateLine=Math.abs(b[0]-a[0])>180;
    if(segmentMaxLat<minLat-4||segmentMinLat>maxLat+4||(!broadLongitude&&!crossesDateLine&&(Math.max(a[0],b[0])<(minX/width*360-180)-4||Math.min(a[0],b[0])>(maxX/width*360-180)+4)))continue;
    const n=Math.max(1,Math.ceil(len/sampleMeters));
    for(let i=0;i<n;i++){
     const t=(i+.5)/n,deltaLon=((b[0]-a[0]+540)%360)-180,rawLon=a[0]+deltaLon*t,lon=((rawLon+540)%360)-180,lat=a[1]+(b[1]-a[1])*t,part=len/n;
     const inside=inRows(rows,lon,lat),nearPoint=nearSelection(rows,lon,lat);
     samples.push({lon,lat,km:part,inside,near:!!nearPoint,nearPoint,foreign:!inside&&foreignRows.some(other=>inRows(other,lon,lat))});
    }
   }
   // A route that keeps close to the outline for at least 2.5 km is treated
   // as a border river when it also touches the adjacent country mask. If no
   // country masks were available, continuity is the explicit fallback.
   const borderSamples=new Uint8Array(samples.length);
   for(let i=0;i<samples.length;){if(!samples[i].near){i++;continue;}let end=i,length=0,foreign=false,outside=false;while(end<samples.length&&samples[end].near){length+=samples[end].km;foreign||=samples[end].foreign;outside||=!samples[end].inside;end++;}if(length>=2500&&(foreign||!foreignAvailable))borderSamples.fill(1,i,end);if(length>=2500&&(foreign||(!foreignAvailable&&outside)))stat.international=true;i=end;}
   for(let i=0;i<samples.length;i++){
    const sample=samples[i],inside=sample.inside||borderSamples[i]===1;
    if(!inside){if(sample.foreign)stat.international=true;if(borderSamples[i]!==1)continue;}
    // Regional supplements can duplicate a base line. Suppress coincident
    // centreline samples while keeping distinct tributaries/features separate.
    const key=`${id}:${Math.round(sample.lat*111320/25)},${Math.round(sample.lon*111320*Math.cos(sample.lat*radians)/25)}`;
    const point=sample.inside?[sample.lon,sample.lat] as [number,number]:sample.nearPoint!;
    if(!seenSamples.has(key)){seenSamples.add(key);stat.inside+=sample.km;stat.positions.push({lon:point[0],lat:point[1],km:sample.km});}
    if(flow!==undefined&&(stat.flow===undefined||flow>stat.flow))stat.flow=flow;
    if(flow!==undefined&&(!maxFlow||flow>maxFlow.flowCms))maxFlow={name:stat.name,lon:point[0],lat:point[1],flowCms:flow};
   }
  }
  // A source tag is advisory only; actual cross-border status is derived below.
 }
 const rivers:RankedStat[]=[];
 for(const [riverId,stat] of byId)if(stat.inside>0){
  let accumulated=0,center=stat.positions[0];for(const position of stat.positions){accumulated+=position.km;center=position;if(accumulated>=stat.inside/2)break;}
  rivers.push({riverId,name:stat.name,km:stat.inside/1000,international:stat.international,lon:center.lon,lat:center.lat,...(stat.flow===undefined?{}:{flowCms:stat.flow})});
 }
 rivers.sort((a,b)=>b.km-a.km||a.name.localeCompare(b.name));
 return {rivers:rivers.slice(0,8),...(maxFlow?{maxFlow}:{}),source};
}

export async function riverStats(scene:PhotoFilmScene,signal:AbortSignal){
 const file=JSON.parse(await readFile(join(DATA,'内水场','named-rivers.geojson'),'utf8')) as RiverFile;
 if(file.type&&file.type!=='FeatureCollection')throw Error('具名河流数据格式不符');
 if(!Array.isArray(file.features))throw Error('具名河流数据缺少 features');
 const rows=selectionRows(scene),rowIds=[...rows.keys()];
 if(!rowIds.length)throw Error('最终选区没有可用的境内面积，无法核算河流');
 let minX=width,maxX=0;for(const xs of rows.values())for(let i=0;i<xs.length;i+=2){minX=Math.min(minX,xs[i]);maxX=Math.max(maxX,xs[i+1]);}
 const mercatorRow=(j:number)=>radius*Math.asinh(Math.tan((90-j*step)*rad));
 const bounds=[minX/width*2*Math.PI*radius-Math.PI*radius,mercatorRow(Math.max(...rowIds)+1),maxX/width*2*Math.PI*radius-Math.PI*radius,mercatorRow(Math.min(...rowIds))];
 const padding=400_000;
 const foreignRows:Rows[]=[];let internationalNote='',foreignAvailable=false;
 try{
  const url=new URL('/api/map/features',NOMOS_RENDER_URL);url.searchParams.set('kind','country');url.searchParams.set('bounds','-20037508.34,-20037508.34,20037508.34,20037508.34');url.searchParams.set('limit','500');
  const indexResponse=await fetch(url,{signal});if(!indexResponse.ok)throw Error(`HTTP ${indexResponse.status}`);
  const index=await indexResponse.json() as {items?:Array<{id:string;name?:string;bounds?:number[]}>;nextCursor?:string};
  if(!Array.isArray(index.items)||index.nextCursor)throw Error('国家目录不完整');
  const candidates=index.items.filter(c=>c.id!==scene.subjectId&&c.bounds?.length===4&&c.bounds[0]<=bounds[2]+padding&&c.bounds[2]>=bounds[0]-padding&&c.bounds[1]<=bounds[3]+padding&&c.bounds[3]>=bounds[1]-padding);
  const nearby=await Promise.all(candidates.map(async c=>{
   const response=await fetch(`${NOMOS_RENDER_URL}/_engine/regions/footprint/${encodeURIComponent(c.id)}`,{signal});
   if(!response.ok)throw Error(`${c.id} HTTP ${response.status}`);
   const footprint=await response.json() as {rings?:[number,number][][]};
   if(!Array.isArray(footprint.rings))throw Error(`${c.id} 边界格式不符`);
   return gridRows(footprint.rings);
  }));
  foreignRows.push(...nearby);foreignAvailable=true;
 }catch(error){
  signal.throwIfAborted();internationalNote='周边国家边界不可用，国际/国内分类仅按具名源数据估算';
 }
 for(const edit of scene.photoEdits??[])if(edit.level!==0&&edit.destination!==scene.subjectId)for(const polygon of edit.geometry)foreignRows.push(gridRows(polygon));
 const result=measureRivers(scene,file.features,signal,'',foreignRows,foreignAvailable);
 let maxFlow:typeof result.maxFlow=result.maxFlow,flowNote='';
 try{
  const [summaryText,candidateText]=await Promise.all([
   readFile(join(DATA,'内水场','named-river-flow-summary.csv'),{encoding:'utf8',signal}),
   readFile(join(DATA,'内水场','named-river-flow-candidates.geojson'),{encoding:'utf8',signal}),
  ]);
  const lines=summaryText.trim().split(/\r?\n/),header=csvFields(lines[0]),confidenceAt=header.indexOf('confidence'),riverAt=header.indexOf('river_id'),featureAt=header.indexOf('source_feature_id');
  if(confidenceAt<0||riverAt<0||featureAt<0)throw Error('水流量匹配清单字段缺失');
  const accepted=new Set(lines.slice(1).filter(line=>{const f=csvFields(line);return f[confidenceAt]==='high';}).map(line=>{const f=csvFields(line);return `${f[riverAt]}\0${f[featureAt]}`;}));
  const candidateFile=JSON.parse(candidateText) as {features?:FlowCandidate[]};
  if(!Array.isArray(candidateFile.features))throw Error('水流量匹配点缺少 features');
  const names=new Map(file.features.map(feature=>[String(feature.properties?.river_id),shortName(feature)]));
  const estimates=estimateRiverFlows(rows,candidateFile.features,accepted,names);
  maxFlow=estimates.maxFlow||maxFlow;
  for(const river of result.rivers){const estimate=estimates.byRiver.get(river.riverId);if(estimate)river.flowCms=estimate.flowCms;}
 }catch(error){
  signal.throwIfAborted();flowNote='HydroRIVERS流量匹配估算不可用';
 }
 const source=`${file.metadata?.source||'NomosData具名河流线'}；沿最终疆界以350米间隔采样估算；连续贴近国界的河段计入一次；国际属性按选区周边400公里内国家边界及改归区域判定；可用流量为高置信度但尚未人工验收的HydroRIVERS匹配 reach 的多年平均流量估算（m³/s），每河要求境内连续三个5公里流量采样点取中位数，与河长名次独立。${internationalNote?` ${internationalNote}。`:''}${flowNote?` ${flowNote}。`:''}${file.metadata?.limitations?` 数据限制：${file.metadata.limitations}`:''}`;
 result.source=source;
 return {rivers:result.rivers,...(maxFlow?{maxFlow}:{}),source};
}
