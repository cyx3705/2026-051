import {UsTracts} from '../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';
import type {NomosMap} from '../../../2026-052-NomosCore/b-code-图引擎/src/index.js';
import {densityAt,distributionAt,type Settlement} from '../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';
import {DEG,RAD,lonLatToMercator,mercatorToLonLat} from '../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';
import {settlementName as label} from '../map/settlement-names.js';

import type {ExtensionContext} from './extensions.js';
export function mount({map,render,signal}:ExtensionContext){
 if(!render)attachDemographicLayers(map,signal);
}
export function attachDemographicLayers(map:NomosMap,signal?:AbortSignal){
 const {gpu,state,cities}=map.renderer;
 if(!gpu)return;
 const data=gpu.demographics;
 const tip=document.createElement('div');
 tip.className='field-readout surface';tip.hidden=true;
 document.body.append(tip);
 let tracts:UsTracts|undefined,loading:Promise<void>|undefined,failed=false;
 const inUs=(lon:number,lat:number)=>data.usCensus&&Object.values(data.usCensus.boxes).some(([w,n,e,s])=>{
  const x=w>0&&lon<0?lon+360:lon;
  return x>=w&&x<=e&&lat>=s&&lat<=n;
 });
 const loadUs=()=>loading??=UsTracts.load().then(v=>{tracts=v;}).catch(()=>{failed=true;});
 let version=0;
 const hide=()=>{version++;tip.hidden=true;};
 const viewport=document.getElementById('viewport')!;
 viewport.addEventListener('pointerleave',hide,{signal});
 viewport.addEventListener('pointerdown',hide,{signal});
 viewport.addEventListener('wheel',hide,{passive:true,signal});
 viewport.addEventListener('pointermove',async e=>{
  const move=++version;
  if(e.buttons||(!state.populationOverlay&&!state.ethnicityOverlay))return hide();
  const point=map.unproject([e.clientX,e.clientY]);
  if(!point)return hide();
  const ll=mercatorToLonLat(...point),lon=ll.lon*RAD,lat=ll.lat*RAD;
  const lines:string[]=[];
  if(state.ethnicityOverlay&&data.regions){
   const us=data.usCensus;
   const query=us&&inUs(lon,lat);
   if(query&&!tracts&&!failed){
    tip.hidden=true;
    await loadUs();
    if(move!==version||!state.ethnicityOverlay)return;
   }
   const tract=query&&tracts?.at(lon,lat);
   const hits=distributionAt(data.regions,lon,lat);
   if(tract&&us){
    const total=tract.counts.reduce((s,v)=>s+v,0);
    const groups=tract.counts.map((n,i)=>({n,name:us.groups[i]})).filter(g=>g.n).sort((a,b)=>b.n-a.n);
    lines.push('美国人口普查局 · 2020','普查小区 '+tract.id+' · '+total.toLocaleString('zh-CN')+' 人');
    if(!total)lines.push('无常住人口');
    else{
     lines.push(groups[1]?.n===groups[0].n?'人数并列最多':groups[0].n*2>total?'首类超过半数':'首类未超过半数');
     for(const {n,name} of groups)lines.push(name+'  '+(100*n/total<.1?'<0.1':(100*n/total).toFixed(1))+'%');
     lines.push('西语裔单列，其余各类均为非西语裔');
    }
   }else if(query&&failed&&!hits.length)lines.push('美国普查小区查询暂不可用');
   else if(!hits.length)lines.push('此处未收录民族分布资料');
   else{
    lines.push([...new Set(hits.map(label))].join(' · '));
    lines.push(hits[0].kind==='statewide'?'全国分布 · GeoEPR 2023（当地占比未知）':
      hits[0].kind==='heg'?'欧洲族群分布 · HEG 2020':'区域聚居 · GeoEPR 2023');
   }
  }
  if(state.populationOverlay&&data.density){
   const cell=data.population.sample(lon,lat);
   const d=cell?.density??densityAt(data.density,lon,lat);
   const density=d===0?'0':d<1?'< 1':d>99999&&cell?.seconds!==3?'≥ 100,000':'约 '+Math.round(d).toLocaleString('zh-CN');
   lines.push('人口密度  '+density+' 人/km²');
   lines.push(cell?'2025 · GHS-POP · '+cell.seconds+' 角秒':'2025 · GHS-POP · 全球概览');
  }
  if(!lines.length)return hide();
  tip.textContent=lines.join('\n');tip.hidden=false;
  tip.style.left=Math.max(6,Math.min(innerWidth-tip.offsetWidth-8,e.clientX+16))+'px';
  tip.style.top=Math.max(6,e.clientY+tip.offsetHeight+24>innerHeight?e.clientY-tip.offsetHeight-15:e.clientY+18)+'px';
 },{signal});
 // Place larger regions first, without covering existing city labels.
 let previous:Settlement[]|undefined;
 let labels:{region:Settlement;span:number;points:[number,number][]}[]=[];
 const remove=map.registerLayer('annotations',({ctx,project,camera,width,height,state:frame})=>{
  if(frame.exportMode||!frame.ethnicityOverlay||!data.regions)return;
  const us=data.usCensus;
  const worldKey=document.querySelector<HTMLElement>('.ethnic-world'),usKey=document.querySelector<HTMLElement>('.ethnic-us');
  if(us&&worldKey&&usKey){
   const centre=map.unproject([width/2,height/2]);
   const ll=centre&&mercatorToLonLat(...centre);
   const show=!!(ll&&inUs(ll.lon*RAD,ll.lat*RAD));
   if(show&&usKey.hidden){
    const key=usKey.querySelector('.tract-key')!;
    if(!key.children.length)us.groups.forEach((name,i)=>{
     const s=document.createElement('span');s.style.borderColor=us.colors[i];s.textContent=name;key.append(s);
    });
    void loadUs();
   }
   if(usKey.hidden===show){usKey.hidden=!show;worldKey.hidden=show;}
  }
  if(previous!==data.regions){
   previous=data.regions;
   const anchors:Settlement[]=[];
   if(us)for(const section of Object.values(us.sections))for(const {lon,lat,name} of section.groups){
    if(lon!==undefined&&lat!==undefined)anchors.push({area:'USA',iso:'USA',name,lon,lat,parts:[]});
   }
   labels=previous.concat(anchors).map(region=>{
    const points=(region.anchors??[[region.lon!,region.lat!]]).map(([lon,lat])=>{
     const {x,y}=lonLatToMercator(lon*DEG,lat*DEG);
     return [x,y] as [number,number];
    });
    const span=region.iso==='USA'?310000:Math.max(...region.parts.map(({bounds:[w,s,e,n]})=>Math.sqrt((e-w)*(n-s))))*111000;
    return {region,span,points};
   }).sort((a,b)=>b.span-a.span);
  }
  const boxes=frame.cities?[...cities.lastScreenBoxes].map(({x,y,w,h})=>({x,y,w,h})):[];
  const shown:{name:string;x:number;y:number}[]=[];
  ctx.save();ctx.font='600 15px "Microsoft YaHei",sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
  ctx.globalAlpha*=Math.min(1,frame.blend?.ethnicity??1);
  ctx.strokeStyle='#fff9e6';ctx.lineWidth=3.5;ctx.lineJoin='round';ctx.fillStyle='#262820';
  for(const {region,span,points} of labels){
   if(span<camera.scale*38)break;
   for(const xy of points){
    const p=project(xy);if(!p)continue;
    const group=label(region);
    const name=group+(region.kind==='statewide'?' · 全国分布':'');
    const [x,y]=p,w=Math.min(168,ctx.measureText(name).width)+14;
    if(x<w/2||x>width-w/2||y<15||y>height-15)continue;
    if(boxes.some(b=>b.x<x+w/2&&b.x+b.w>x-w/2&&b.y<y+12&&b.y+b.h>y-12))continue;
    if(shown.some(b=>b.name===group&&Math.hypot(x-b.x,y-b.y)<210))continue;
    shown.push({name:group,x,y});
    boxes.push({x:x-w/2,y:y-12,w,h:24});
    ctx.strokeText(name,x,y,w-14);ctx.fillText(name,x,y,w-14);
    break;
   }
  }
  ctx.restore();
 });
 signal?.addEventListener('abort',()=>{hide();tip.remove();remove();},{once:true});
}
