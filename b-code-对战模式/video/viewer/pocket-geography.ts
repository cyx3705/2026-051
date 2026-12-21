import {apiFetch,loadHistoricalCities} from '../../../../2026-052-NomosCore/b-code-图引擎/src/api.js';
import type {Bounds,GridModel} from '../contracts/battle-types.js';

type Grid = {width:number;height:number;bounds:Bounds;domain:ArrayLike<number>;sea?:ArrayLike<number>;cities?:GridModel['cities'];pocketGeography?:GridModel['pocketGeography']};
const SMALL_POCKET_AREA_SHARE=0.02;

function capitalCells(grid:Grid, capitals:Iterable<{x:number;y:number}>){
 const [west,south,east,north]=grid.bounds,ids=new Set<number>();
 for(const {x,y} of capitals){
  if(x<west||x>east||y<south||y>north)continue;
  const i=Math.round((north-y)/(north-south)*(grid.height-1))*grid.width+Math.round((x-west)/(east-west)*(grid.width-1));
  if(grid.domain[i]&&!grid.sea?.[i])ids.add(i);
 }
 return [...ids];
}

// Index original coastline segments in short runs. Scanlines only visit runs that
// can contribute a crossing to the right of some cell in the requested window.
function indexCoast(data:DataView){
 const runs:{start:number;end:number;east:number;south:number;north:number}[]=[];
 let offset=4;
 for(let r=0;r<data.getUint32(0,true);r++){
  const count=data.getUint32(offset,true);offset+=4;
  const end=offset+count*16;
  if(count<2||end>data.byteLength)throw Error('海岸线数据不完整');
  for(let start=offset;start+16<end;start+=64*16){
   const last=Math.min(start+64*16,end-16);
   let east=-Infinity,south=Infinity,north=-Infinity;
   for(let at=start;at<=last;at+=16){
    const x=data.getFloat64(at,true),y=data.getFloat64(at+8,true);
    east=Math.max(east,x);south=Math.min(south,y);north=Math.max(north,y);
   }
   runs.push({start,end:last,east,south,north});
  }
  offset=end;
 }
 return {data,runs};
}

const coastIndexes=new WeakMap<typeof apiFetch,Promise<ReturnType<typeof indexCoast>>>();
function loadCoastIndex(fetcher:typeof apiFetch){
 let pending=coastIndexes.get(fetcher);
 if(!pending){
  pending=fetcher('/_engine/water/coast.bin').then(async res=>{
   if(!res.ok)throw Error('无法读取包围圈判定所需的海岸线数据');
   return indexCoast(new DataView(await res.arrayBuffer()));
  }).catch(error=>{coastIndexes.delete(fetcher);throw error;});
  coastIndexes.set(fetcher,pending);
 }
 return pending;
}

function rasterizeCoastIndex(coast:ReturnType<typeof indexCoast>,bounds:Bounds,w:number,h:number){
 const {data,runs}=coast;
 const [west,south,east,north]=bounds;
 const dx=(east-west)/Math.max(1,w-1),dy=(north-south)/Math.max(1,h-1);
 const rows=Array.from({length:h},()=>[] as number[]);
 for(const run of runs){
  if(run.east<west||run.north<south||run.south>north)continue;
  for(let a=run.start;a<run.end;a+=16){
   const ax=data.getFloat64(a,true),ay=data.getFloat64(a+8,true),bx=data.getFloat64(a+16,true),by=data.getFloat64(a+24,true);
   if(ay===by||Math.max(ax,bx)<west)continue;
   const first=Math.max(0,Math.floor((north-Math.max(ay,by))/dy)+1),last=Math.min(h-1,Math.floor((north-Math.min(ay,by))/dy));
   for(let row=first;row<=last;row++)rows[row].push(ax+(north-row*dy-ay)*(bx-ax)/(by-ay));
  }
 }
 const sea=new Uint8Array(w*h);
 for(let y=0;y<h;y++){
  const hits=rows[y].sort((a,b)=>a-b);
  let j=hits.length;
  for(let x=w-1;x>=0;x--){
   while(j>0&&hits[j-1]>west+x*dx)j--;
   sea[y*w+x]=1-((hits.length-j)%2);
  }
 }
 return sea;
}

export async function rasterizeCoastSea(bounds:Bounds,w:number,h:number,fetcher=apiFetch):Promise<Uint8Array>{
 const coast=await loadCoastIndex(fetcher);
 return rasterizeCoastIndex(coast,bounds,w,h);
}

const sources=new WeakMap<typeof apiFetch,Map<string,ReturnType<typeof loadSources>>>();
async function loadSources(fetcher:typeof apiFetch,year:number){
 const [coast,catalog]=await Promise.all([loadCoastIndex(fetcher),loadHistoricalCities(year,fetcher)]);
 const capitals=(catalog.cities as {capital?:boolean;x:number;y:number}[]).filter(c=>c.capital);
 return {coast,capitals};
}

export async function preparePocketGeography(grid:Grid,thirdCountries:Uint8Array,fetcher=apiFetch,historicalYear:number|null=null,precomputedCoastSea?:Uint8Array){
 if(grid.pocketGeography?.externalEdges)return;
 const year=Math.round(historicalYear??2000);
 const key=String(year);
 let byYear=sources.get(fetcher);
 if(!byYear){byYear=new Map();sources.set(fetcher,byYear);}
 let pending=byYear.get(key);
 if(!pending){
  pending=loadSources(fetcher,year).catch(error=>{byYear!.delete(key);throw error;});
  byYear.set(key,pending);
 }
 const {coast,capitals}=await pending;
 const {bounds,width:w,height:h,domain}=grid;
 const sea=precomputedCoastSea&&precomputedCoastSea.length===w*h?precomputedCoastSea:rasterizeCoastIndex(coast,bounds,w,h);
 const externalEdges:number[]=[],coastEdges:number[]=[];
 const isLand=(i:number)=>Boolean(domain[i])&&!grid.sea?.[i];
 const isExternal=(i:number)=>Boolean(sea[i]||(!domain[i]&&thirdCountries[i]));
 for(let i=0;i<domain.length;i++){
  if(!isLand(i))continue;
  const x=i%w;
  const v=Number(x>0&&isExternal(i-1))+Number(x<w-1&&isExternal(i+1));
  const hEdges=Number(i>=w&&isExternal(i-w))+Number(i+w<domain.length&&isExternal(i+w));
  if(!v&&!hEdges)continue;
  externalEdges.push(i,v,hEdges);
  // A neutral neighbour protects a pocket but must never act as a sea wall.
  const cv=Number(x>0&&sea[i-1])+Number(x<w-1&&sea[i+1]);
  const ch=Number(i>=w&&sea[i-w])+Number(i+w<domain.length&&sea[i+w]);
  if(cv||ch)coastEdges.push(i,cv,ch);
 }
 grid.pocketGeography={capitals:capitalCells(grid,[...capitals,...(grid.cities??[]).filter(c=>c.capital)]),externalEdges,coastEdges};
}

const MAX_STRIP_WIDTH=4,MIN_STRIP_LENGTH=7,EDGE_SHARE=.60;
const COAST_X=1,COAST_Y=2,CAPITAL=4,STRIP=8,SEEN=16,CUT=32;

// A thin strip can still be part of the largest component. Trace short cross
// sections from hostile land to hostile land or coast, then test each strip
// as a whole before changing either side. Reuse the pocket pass's scratch.
export function exposedPocketCells(grid:Grid,phi:Float32Array,affected:Uint8Array,
 active:Int32Array,band:Int32Array,count:number,flags:Int32Array,queue:Int32Array,cells:Int32Array){
 const {domain,sea,width:w,height:h,pocketGeography:geo}=grid;
 const coast=geo?.coastEdges??[];
 flags.fill(0);
 for(let k=0;k<coast.length;k+=3)flags[coast[k]]=(coast[k+1]?COAST_X:0)|(coast[k+2]?COAST_Y:0);
 for(const i of geo?.capitals??capitalCells(grid,(grid.cities??[]).filter(c=>c.capital)))flags[i]|=CAPITAL;
 let size=0;
 const dirs=[-1,1,-w,w];
 for(let k=0;k<count;k++){
  const i=active[band[k]],x=i%w;
  if(sea?.[i])continue;
  const neg=phi[i]<0;
  for(const d of dirs){
   const horizontal=d===1||d===-1;
   if(horizontal?(x===0||x===w-1):(i<w||i>=w*(h-1)))continue;
   const enemy=i-d;
   if(!domain[enemy]||sea?.[enemy]||(phi[enemy]<0)===neg)continue;
   for(let span=1,j=i;span<=MAX_STRIP_WIDTH;span++,j+=d){
    if(horizontal?(j%w===0||j%w===w-1):(j<w||j>=w*(h-1)))break;
    const next=j+d;
    if(!sea?.[next]&&domain[next]&&(phi[next]<0)===neg)continue;
    if(!domain[next]&&!sea?.[next]&&!(flags[j]&(horizontal?COAST_X:COAST_Y)))break;
    for(let at=i;at!==next;at+=d)if(!(flags[at]&STRIP)){flags[at]|=STRIP;cells[size++]=at;}
    break;
   }
  }
 }
 for(let k=0;k<size;k++){
  const root=cells[k];
  if(flags[root]&SEEN)continue;
  const neg=phi[root]<0;
  let n=1,left=w,right=0,top=h,bottom=0,edges=0,hostile=0,links=0,changed=false,protectedLand=false;
  flags[root]|=SEEN;queue[0]=root;
  for(let q=0;q<n;q++){
   const i=queue[q],x=i%w,y=(i-x)/w;
   left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
   if(flags[i]&CAPITAL||!x||x===w-1||!y||y===h-1){protectedLand=true;}
   if(affected[i])changed=true;
   let front=false,shore=!!(flags[i]&(COAST_X|COAST_Y));
   for(const d of dirs){
    if((d===1&&x===w-1)||(d===-1&&!x))continue;
    const j=i+d;
    if(sea?.[j]){shore=true;continue;}
    if(!domain[j])continue;
    if((phi[j]<0)!==neg){
     if(!(flags[j]&STRIP))front=true;
     if(affected[j])changed=true;
    }else if(!(flags[j]&STRIP))links++;
    else if(!(flags[j]&SEEN)){flags[j]|=SEEN;queue[n++]=j;}
   }
   // A one-cell coast steps diagonally. Join its samples for the shape
   // test only; territorial connectivity and enemy contact stay four-sided.
   if(shore&&x>0&&x<w-1){
    for(const j of [i-w-1,i-w+1,i+w-1,i+w+1]){
     if((flags[j]&(STRIP|SEEN))===STRIP&&(phi[j]<0)===neg){flags[j]|=SEEN;queue[n++]=j;}
    }
   }
   if(front)hostile++;
   if(front||shore)edges++;
  }
  const dx=right-left+1,dy=bottom-top+1;
  if(protectedLand||!changed||Math.max(dx,dy)<MIN_STRIP_LENGTH||dx*dx+dy*dy<3*n)continue;
  if(edges<=EDGE_SHARE*n||hostile*4<n||links>2*MAX_STRIP_WIDTH)continue;
  for(let q=0;q<n;q++)flags[queue[q]]|=CUT;
 }
 let cuts=0,redCuts=0;
 for(let k=0;k<size;k++){
  const i=cells[k];
  if(flags[i]&CUT){cells[cuts++]=i;if(phi[i]<0)redCuts++;}
 }
 if(!cuts)return 0;
 // A narrow theatre can contain an entire side. Never erase its main force.
 let red=0,blue=0;
 for(const i of active)if(!sea?.[i]){if(phi[i]<0)red++;else blue++;}
 let kept=0;
 for(let k=0;k<cuts;k++){
  const i=cells[k];
  if(phi[i]<0?redCuts*2<red:(cuts-redCuts)*2<blue)cells[kept++]=i;
 }
 return kept;
}

/** Only sea and third-country sides enter the numerator. The full grid
 * perimeter enters the denominator, weighted by the two side lengths. */
export function protectedPocketComponents(grid:Grid,labels:Int32Array,componentSizes:readonly number[],mainRed:number,mainBlue:number){
 const protectedIds=new Uint8Array(componentSizes.length);
 if(componentSizes.length===Number(mainRed>=0)+Number(mainBlue>=0))return protectedIds;
 const capitals=grid.pocketGeography?.capitals??capitalCells(grid,(grid.cities??[]).filter(c=>c.capital));
 for(const i of capitals)if(labels[i]>=0)protectedIds[labels[i]]=1;
 const edges=grid.pocketGeography?.externalEdges??grid.pocketGeography?.coastEdges??[];
 if(!edges.length)return protectedIds;
 // The grid cells have a uniform projected area. Only the controlled land enters this total.
 const smallArea=componentSizes.reduce((total,size)=>total+size,0)*SMALL_POCKET_AREA_SHARE;
 const external=new Map<number,{vertical:number;horizontal:number;perimV:number;perimH:number}>();
 for(let j=0;j<edges.length;j+=3){
  const id=labels[edges[j]];
  if(id<0||id===mainRed||id===mainBlue||protectedIds[id]||componentSizes[id]<smallArea)continue;
  let lengths=external.get(id);
  if(!lengths){lengths={vertical:0,horizontal:0,perimV:0,perimH:0};external.set(id,lengths);}
  lengths.vertical+=edges[j+1];lengths.horizontal+=edges[j+2];
 }
 if(external.size){
  const {width:w,bounds:b,sea}=grid,dx=(b[2]-b[0])/(w-1),dy=(b[3]-b[1])/(grid.height-1);
  for(let i=0;i<labels.length;i++){
   if(sea?.[i])continue;
   const id=labels[i],lengths=external.get(id);
   if(!lengths)continue;
   const x=i%w;
   lengths.perimV+=Number(x===0||labels[i-1]!==id||Boolean(sea?.[i-1]))+Number(x===w-1||labels[i+1]!==id||Boolean(sea?.[i+1]));
   lengths.perimH+=Number(i<w||labels[i-w]!==id||Boolean(sea?.[i-w]))+Number(i+w>=labels.length||labels[i+w]!==id||Boolean(sea?.[i+w]));
  }
  for(const [id,e] of external){
   const excess=(5*e.vertical-2*e.perimV)*dy+(5*e.horizontal-2*e.perimH)*dx;
   if(excess>Number.EPSILON*8*(e.perimV*dy+e.perimH*dx))protectedIds[id]=1;
  }
 }
 return protectedIds;
}
