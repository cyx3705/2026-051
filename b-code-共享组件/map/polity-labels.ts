import {MERCATOR_WORLD_WIDTH, type GlobeFrame} from '../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';
import type {MapState,Camera,Point,TerritoryOverrideMap} from '../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';
import {advanceLabel,fadeLabel,labelFadeMs,resetsLabelClock,type LabelOpacity,type VideoFrameTime} from './city-transitions.js';
import type {LabelBox} from './river-labels.js';
import type {PolityNames} from './polity-names.js';
import type {PointLabels,Province} from './province-index.js';
import {HISTORICAL_ADMIN_FIRST_YEAR} from '../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';

type Shape={
  id:string; name:string;
  bounds?:number[];
  customName?:string;
  edits?:Shape[];
  cacheKey?:object;
  evenOdd?:boolean;
  components:{bounds:number[];first:number;count:number}[];
  _binPts:Float32Array; _binRingStarts:Uint32Array; _binRingCounts:Uint32Array;
};
type Snapshot={countries:Shape[];aliases?:Record<string,string>};
type Box={x:number;y:number;size:number;cos:number;sin:number};
const placements=new WeakMap<object,Map<number,Box|null>>();
const placementKey=(c:Shape)=>c.edits?(c.cacheKey??c):c._binPts;

interface PackedRingShape {
  components:{bounds:number[];first:number;count:number}[];
  _binPts:Float32Array; _binRingStarts:Uint32Array; _binRingCounts:Uint32Array;
}
const packedRingShapes=new WeakMap<Point[][],PackedRingShape>();

/** Adapt a set of even/odd rings to the same fitter used by packed snapshots. */
export function polityShape(id:string,rings:Point[][]):Shape{
  let packed=packedRingShapes.get(rings);
  if(!packed){
    const points=new Float32Array(2*rings.reduce((n,ring)=>n+ring.length,0));
    const starts=new Uint32Array(rings.length),counts=new Uint32Array(rings.length);
    let w=Infinity,s=Infinity,e=-Infinity,n=-Infinity,k=0;
    rings.forEach((ring,i)=>{
      starts[i]=k/2;counts[i]=ring.length;
      for(const [x,y] of ring){
        points[k++]=x;points[k++]=y;
        w=Math.min(w,x);s=Math.min(s,y);e=Math.max(e,x);n=Math.max(n,y);
      }
    });
    packed={components:[{bounds:[w,s,e,n],first:0,count:rings.length}],
      _binPts:points,_binRingStarts:starts,_binRingCounts:counts};
    packedRingShapes.set(rings,packed);
  }
  return {id,name:id,evenOdd:true,...packed};
}

class BoxGrid {
  private readonly side:number;
  private readonly west:number;
  private readonly south:number;
  private readonly cw:number;
  private readonly ch:number;
  private readonly cells:(number[]|undefined)[];
  private readonly wide:number[]=[];
  constructor(private readonly boxes:readonly number[][]){
    let w=Infinity,s=Infinity,e=-Infinity,n=-Infinity;
    for(const b of boxes){
      if(b[0]<w)w=b[0];if(b[1]<s)s=b[1];if(b[2]>e)e=b[2];if(b[3]>n)n=b[3];
    }
    this.side=Math.max(1,Math.min(64,Math.ceil(Math.sqrt(boxes.length/4))));
    this.west=Number.isFinite(w)?w:0;
    this.south=Number.isFinite(s)?s:0;
    this.cw=Math.max(1,(e-w)/this.side);
    this.ch=Math.max(1,(n-s)/this.side);
    this.cells=new Array(this.side*this.side);
    for(let id=0;id<boxes.length;id++){
      const b=boxes[id];
      const l=this.col(b[0]),r=this.col(b[2]),bo=this.row(b[1]),t=this.row(b[3]);
      if((r-l+1)*(t-bo+1)>32){this.wide.push(id);continue;}
      for(let row=bo;row<=t;row++)for(let col=l;col<=r;col++){
        const idx=row*this.side+col;
        (this.cells[idx]??=[]).push(id);
      }
    }
  }
  private col(x:number){return Math.max(0,Math.min(this.side-1,Math.floor((x-this.west)/this.cw)));}
  private row(y:number){return Math.max(0,Math.min(this.side-1,Math.floor((y-this.south)/this.ch)));}
  query(box:number[],minId=0,out=new Set<number>()){
    for(const id of this.wide)if(id>=minId&&intersects(this.boxes[id],box))out.add(id);
    const l=this.col(box[0]),r=this.col(box[2]),bo=this.row(box[1]),t=this.row(box[3]);
    for(let row=bo;row<=t;row++)for(let col=l;col<=r;col++){
      const cell=this.cells[row*this.side+col];
      if(!cell)continue;
      for(const id of cell)if(id>=minId&&intersects(this.boxes[id],box))out.add(id);
    }
    return out;
  }
  queryPoint(x:number,y:number):number[]{
    const found:number[]=[];
    for(const id of this.wide){
      const b=this.boxes[id];
      if(x>=b[0]&&x<=b[2]&&y>=b[1]&&y<=b[3])found.push(id);
    }
    const cell=this.cells[this.row(y)*this.side+this.col(x)];
    if(cell)for(const id of cell){
      const b=this.boxes[id];
      if(x>=b[0]&&x<=b[2]&&y>=b[1]&&y<=b[3])found.push(id);
    }
    return found.length>1?found.sort((a,b)=>b-a):found;
  }
}

interface CacheTrieNode {
  key:object;
  same?:WeakMap<Float32Array,CacheTrieNode>;
  diff?:WeakMap<Float32Array,CacheTrieNode>;
}
const editCacheTrie=new WeakMap<Float32Array,CacheTrieNode>();
function editCacheKey(basePts:Float32Array,ownerId:string,edits:Shape[]):object{
  let node=editCacheTrie.get(basePts);
  if(!node)editCacheTrie.set(basePts,node={key:{}});
  for(const edit of edits){
    const map=edit.id===ownerId?(node.same??=new WeakMap()):(node.diff??=new WeakMap());
    let next=map.get(edit._binPts);
    if(!next)map.set(edit._binPts,next={key:{}});
    node=next;
  }
  return node.key;
}

const painted=new WeakMap<TerritoryOverrideMap,{source:Snapshot;countries:Shape[]}>();
function intersects([w,s,e,n]:number[],[a,b,c,d]:number[]){
  return w<c&&s<d&&e>a&&n>b;
}
function labelCountries(data:Snapshot,paint?:TerritoryOverrideMap){
  if(!paint)return data.countries;
  const previous=painted.get(paint);
  if(previous?.source===data)return previous.countries;
  const names=new Map(data.countries.map(c=>[c.id,c.name]));
  const edits=paint.countries.map(c=>polityShape(c.id,c.rings));
  const editGrid=edits.length?new BoxGrid(edits.map(e=>e.components[0].bounds)):undefined;
  const baseCount=data.countries.length;
  // Each original territory and addition is a candidate for its final owner.
  // Keep unaffected geometry and unchanged edit intersections on stable cache keys.
  const countries=[...data.countries,...edits].map((shape,i)=>{
    const id=i<baseCount?paint.countryOwners?.get(shape.id)??shape.id:shape.id;
    let relevant:Shape[]|undefined;
    if(editGrid){
      const minEdit=Math.max(0,i-baseCount+1);
      if(minEdit<edits.length){
        const hits=new Set<number>();
        for(const p of shape.components)editGrid.query(p.bounds,minEdit,hits);
        if(hits.size)relevant=[...hits].sort((a,b)=>a-b).map(j=>edits[j]);
      }
    }
    const customName=paint.ownerNames?.[id];
    const cacheKey=relevant&&shape._binPts?editCacheKey(shape._binPts,id,relevant):undefined;
    // Atlas rings are enumerable lazy getters. Copying the entire record
    // would unpack every country's vertices on the first territory edit.
    const {bounds,evenOdd,components,_binPts,_binRingStarts,_binRingCounts}=shape;
    return {id,name:names.get(id)??id,customName,edits:relevant,cacheKey,
      bounds,evenOdd,components,_binPts,_binRingStarts,_binRingCounts};
  });
  painted.set(paint,{source:data,countries});
  return countries;
}

export function polityName(c:Pick<Shape,'id'|'name'>,aliases?:Record<string,string>,language:'en'|'zh'='en',names?:PolityNames){
  const alias=aliases?.[c.id];
  if(language==='en'){
    for(const name of [names?.territoryNames[c.id],c.name,alias,c.id]){
      if(name&&/\p{Script=Latin}/u.test(name)&&!/\p{Script=Han}/u.test(name)){
        return name.replace(/^\(([^()]+)\)$/,'$1');
      }
    }
    return '';
  }
  for(const name of [c.name,alias,c.id,names?.historicalNames[c.name],names?.historicalNames[c.id]]){
    if(name&&/\p{Script=Han}/u.test(name)){
      return name.replace(/^(\p{Script=Han})(\p{Script=Han})$/u,'$1 $2');
    }
  }
  return '';
}


// Rasterize only one connected component at a time. Even/odd intersections
// preserve holes without materializing the full-resolution polygon arrays.
function* interior(c:Shape,part:Shape['components'][number],cols:number,rows:number,bounds=part.bounds,exclusive=false){
  const {first,count}=part;
  const [w,s,e,n]=bounds;
  const pts=c._binPts,step=(n-s)/rows;
  const cuts=Array.from({length:rows},():number[]=>[]);
  for(let r=first;r<first+count;r++){
    const start=c._binRingStarts[r]*2,end=start+c._binRingCounts[r]*2;
    for(let i=start,j=end-2;i<end;j=i,i+=2){
      if(i!==start&&((i-start)&65535)===0)yield;
      const y=pts[j+1],dy=pts[i+1]-y;
      if(!dy)continue;
      const lo=Math.max(0,Math.ceil((Math.min(y,y+dy)-s)/step-.5));
      const hi=Math.min(rows,Math.ceil((Math.max(y,y+dy)-s)/step-.5));
      for(let k=lo;k<hi;k++)cuts[k].push(pts[j]+(pts[i]-pts[j])*(s+(k+.5)*step-y)/dy);
    }
  }
  const mask=new Uint8Array(rows*cols);
  const cell=(x:number)=>Math.max(0,Math.min(cols,Math.ceil((x-w)*cols/(e-w)-.5)));
  for(let k=0;k<rows;k++){
    const row=cuts[k].sort((a,b)=>a-b);
    for(let j=1;j<row.length;j+=2)mask.fill(1,k*cols+cell(row[j-1]),k*cols+cell(row[j]));
  }
  // Restrict each candidate to cells still owned after all edits, in paint order,
  // rasterizing each overlapping edit directly onto only its intersecting rows.
  if(c.edits){
    const original=exclusive?undefined:mask.slice();
    for(const edit of c.edits){
      const ePart=edit.components[0];
      const [ew,es,ee,en]=ePart.bounds;
      if(w>=ee||s>=en||e<=ew||n<=es)continue;
      const rowLo=Math.max(0,Math.ceil((es-s)/step-.5));
      const rowHi=Math.min(rows,Math.ceil((en-s)/step-.5));
      if(rowLo>=rowHi)continue;
      const ePts=edit._binPts;
      const eCuts:number[][]=Array.from({length:rowHi-rowLo},():number[]=>[]);
      for(let r=ePart.first;r<ePart.first+ePart.count;r++){
        const start=edit._binRingStarts[r]*2,end=start+edit._binRingCounts[r]*2;
        for(let i=start,j=end-2;i<end;j=i,i+=2){
          if(i!==start&&((i-start)&65535)===0)yield;
          const y=ePts[j+1],dy=ePts[i+1]-y;
          if(!dy)continue;
          const lo=Math.max(rowLo,Math.ceil((Math.min(y,y+dy)-s)/step-.5));
          const hi=Math.min(rowHi,Math.ceil((Math.max(y,y+dy)-s)/step-.5));
          for(let k=lo;k<hi;k++)eCuts[k-rowLo].push(ePts[j]+(ePts[i]-ePts[j])*(s+(k+.5)*step-y)/dy);
        }
      }
      const restore=!!(original&&edit.id===c.id);
      for(let k=rowLo;k<rowHi;k++){
        const row=eCuts[k-rowLo];
        if(row.length<2)continue;
        row.sort((a,b)=>a-b);
        const base=k*cols;
        for(let j=1;j<row.length;j+=2){
          const c0=cell(row[j-1]),c1=cell(row[j]);
          if(restore)for(let x=base+c0;x<base+c1;x++)mask[x]=original![x];
          else mask.fill(0,base+c0,base+c1);
        }
      }
    }
  }
  return mask;
}

const orientations=Array.from({length:12},(_,i)=>{
  const angle=(i<6?i:i-12)*Math.PI/12;
  const cos=Math.cos(angle),sin=Math.sin(angle);
  // Prefer a level baseline when tilting adds little usable space.
  return {cos,sin,bias:i===0?1:.97-.16*Math.abs(sin)};
});

// Fit a single rectangle with the proportions of the entire name. Rotate the
// sampling grid, leaving the original polygon and the text metrics unchanged.
// A single coastline may exceed the entire live layout budget. Resume
// from its exact edge, preserving the order of intersections and sums.
// Still images and deterministic frames finish the same work immediately.
type LayoutJob<T>=Generator<void,T,unknown>;
function advanceLayout<T>(job:LayoutJob<T>,until:number):T|undefined{
  do{
    const next=job.next();
    if(next.done)return next.value;
  }while(until===Infinity||performance.now()<until);
}
const fitting=new WeakMap<object,Map<number,LayoutJob<Box|null>>>();
export function polityBox(c:Shape,aspect:number):Box|null{
  return fitPolygon(c,aspect,Infinity)!;
}
function fitPolygon(c:Shape,aspect:number,until:number){
  const pts=c._binPts;
  if(!pts||!(aspect>0))return null;
  const key=placementKey(c);
  let cache=placements.get(key);
  if(!cache)placements.set(key,cache=new Map());
  if(cache.has(aspect))return cache.get(aspect)!;
  let jobs=fitting.get(key);
  const job=jobs?.get(aspect)??placePolygon(c,aspect);
  const box=advanceLayout(job,until);
  if(box===undefined){
    if(!jobs)fitting.set(key,jobs=new Map());
    jobs.set(aspect,job);
  }else{
    jobs?.delete(aspect);
    cache.set(aspect,box);
  }
  return box;
}
function* placePolygon(c:Shape,aspect:number):LayoutJob<Box|null>{
  let best:Box|null=null,score=0;
  const area=({bounds:[w,s,e,n]}:Shape['components'][number])=>(e-w)*(n-s);
  const parts=c.components.length>1?[...c.components].sort((a,b)=>area(b)-area(a)):c.components;
  const maxResolution=96;
  const capacity=Math.ceil(maxResolution*Math.SQRT2)+2;
  const heights=new Uint8Array(capacity),starts=new Uint8Array(capacity),levels=new Uint8Array(capacity);
  for(const part of parts){
    const [w,s,e,n]=part.bounds,width=e-w,height=n-s;
    if(width*height<=score*score*aspect)break;
    if(Math.min(width,height)<=score)continue;
    const major=Math.max(width,height),minor=Math.min(width,height);
    const step=major/(major>2.5*minor?maxResolution:52);
    const cols=Math.ceil(2*width/step),rows=Math.ceil(2*height/step);
    const mask=yield* interior(c,part,cols,rows);
    const sx=cols/width,sy=rows/height;
    for(const {cos,sin,bias} of orientations){
      const across=Math.abs(sin);
      if((aspect*cos+across)*score>=width*bias||(aspect*across+cos)*score>=height*bias)continue;
      const nx=Math.ceil((width*cos+height*across)/step);
      const ny=Math.ceil((height*cos+width*across)/step);
      heights.fill(0);
      for(let j=0;j<ny;j++){
        const v=(j+.5-ny/2)*step;
        const x0=width/2-v*sin,y0=height/2+v*cos;
        let top=0;
        for(let i=0;i<=nx;i++){
          const u=(i+.5-nx/2)*step;
          const x=Math.floor((x0+u*cos)*sx),y=Math.floor((y0+u*sin)*sy);
          const inside=i<nx&&x>=0&&x<cols&&y>=0&&y<rows&&mask[y*cols+x];
          const h=heights[i]=inside?heights[i]+1:0;
          // Widest uninterrupted rectangle at each height ending in this row.
          let start=i;
          while(top&&levels[top-1]>h){
            --top;
            start=starts[top];
            const size=Math.min(levels[top],(i-start)/aspect)*step;
            if(size*bias<score)continue;
            const a=(start+i-nx)*step/2,b=(j+1-(levels[top]+ny)/2)*step;
            // Break near ties toward the middle instead of hugging the first edge scanned.
            const value=size*bias*(1-.12*(a*a+b*b)/(major*major));
            if(value<=score)continue;
            score=value;
            best={x:(w+e)/2+a*cos-b*sin,y:(s+n)/2+a*sin+b*cos,
              size:size*.90,cos,sin};
          }
          if(h&&(!top||levels[top-1]<h)){
            starts[top]=start;levels[top++]=h;
          }
        }
      }
    }
  }
  return best;
}

const fade=(x:number)=>Math.max(0,Math.min(1,x));
// Shape and rasterize the whole run once. Its native spacing survives every
// rotation and zoom, including mixed-script names and punctuation.
const em=96,pad=12;
const fonts={
  en:`600 ${em}px Georgia,"Times New Roman",serif`,
  zh:`600 ${em}px "Noto Serif SC","Songti SC","SimSun","Microsoft YaHei",serif`,
};
const footprints=new WeakMap<Province,Shape>();

// Decode only visible provinces. The generator stores each ring separately,
// preserving enclaves and holes when the shared placement routine rasterizes it.
export function provinceBox(row:Province,aspect:number){
  let shape=footprints.get(row);
  if(!shape){
    const [x,y,span,en,,encoded]=row;
    const rings=encoded.split('.').map(r=>atob(r));
    const pts=new Float32Array(rings.reduce((n,r)=>n+r.length,0));
    const starts=new Uint32Array(rings.length),counts=new Uint32Array(rings.length);
    let w=Infinity,s=Infinity,e=-Infinity,n=-Infinity,k=0;
    rings.forEach((ring,j)=>{
      starts[j]=k/2;
      counts[j]=ring.length/2;
      for(let i=0;i<ring.length;i+=2){
        const mx=pts[k++]=x+span*(ring.charCodeAt(i)/255-.5);
        const my=pts[k++]=y+span*(ring.charCodeAt(i+1)/255-.5);
        w=Math.min(w,mx);s=Math.min(s,my);e=Math.max(e,mx);n=Math.max(n,my);
      }
    });
    shape={id:en,name:en,components:[{first:0,count:rings.length,bounds:[w,s,e,n]}],
      _binPts:pts,_binRingStarts:starts,_binRingCounts:counts};
    footprints.set(row,shape);
  }
  return polityBox(shape,aspect);
}

const metrics=new Map<string,{key:string;width:number;height:number;baseline:number;font:string}>();
let measure:OffscreenCanvasRenderingContext2D|undefined;
function measureLabel(text:string,language:'en'|'zh'){
  const key=language+text;
  const cached=metrics.get(key);
  if(cached)return cached;
  measure??=new OffscreenCanvas(1,1).getContext('2d')!;
  measure.font=fonts[language];
  const m=measure.measureText(text);
  const width=Math.ceil(Math.max(m.width,m.actualBoundingBoxLeft+m.actualBoundingBoxRight));
  const height=Math.ceil(Math.max(em*.75,m.actualBoundingBoxAscent+m.actualBoundingBoxDescent));
  const result={key,width,height,baseline:(m.actualBoundingBoxAscent-m.actualBoundingBoxDescent)/2,font:measure.font};
  metrics.set(key,result);
  return result;
}

// Dense views can contain hundreds of names. Evict by raster memory and
// recency, so a small pan keeps the common part of both views resident.
const labels=new Map<string,OffscreenCanvas>();
const labelBudget=96*1024*1024;
let labelBytes=0;
function label(text:string,layout:ReturnType<typeof measureLabel>){
  const key=layout.key;
  const cached=labels.get(key);
  if(cached){
    labels.delete(key);
    labels.set(key,cached);
    return cached;
  }
  const {width,height,baseline,font}=layout;
  const canvas=new OffscreenCanvas(width+2*pad,height+2*pad);
  const ink=canvas.getContext('2d')!;
  ink.font=font;
  ink.textAlign='center';ink.textBaseline='alphabetic';ink.lineJoin='round';
  ink.fillStyle='#fff0c8';
  ink.strokeStyle='rgba(45,32,18,.54)';
  ink.lineWidth=em/16;
  const x=canvas.width/2,y=canvas.height/2+baseline;
  ink.strokeText(text,x,y);
  ink.fillText(text,x,y);
  labels.set(key,canvas);
  labelBytes+=canvas.width*canvas.height*4;
  while(labelBytes>labelBudget){
    const oldest=labels.keys().next().value!;
    const old=labels.get(oldest)!;
    labelBytes-=old.width*old.height*4;
    labels.delete(oldest);
  }
  return canvas;
}


export function provinceGain(state:MapState){
  if(!state.borders||(!state.provinceAtlas&&(state.administrativeLabels===false||(state.regionYear??2000)<HISTORICAL_ADMIN_FIRST_YEAR))||state.layer!=='background'||
    (state.externalTerritories&&state.administrativeLabels!==true)||state.coloredBorders||state.territoryMap||state.resistanceOverlay)return 0;
  return fade(state.blend?.borders??1);
}

// Full Mercator area, never clipped to the canvas. Packed components start
// with the exterior and may have holes of either winding.
const areas=new WeakMap<object,number>();
const measuring=new WeakMap<object,LayoutJob<number>>();
function footprintArea(c:Shape,until=Infinity){
  const key=placementKey(c);
  const cached=areas.get(key);
  if(cached!==undefined)return cached;
  const job=measuring.get(key)??measurePolygon(c);
  const result=advanceLayout(job,until);
  if(result===undefined)measuring.set(key,job);
  else{
    measuring.delete(key);
    areas.set(key,result);
  }
  return result;
}
function* measurePolygon(c:Shape):LayoutJob<number>{
  let area=0;
  const pts=c._binPts;
  for(const part of c.components){
    const [w,s,e,n]=part.bounds;
    if((c.evenOdd&&part.count>1)||c.edits?.some(edit=>intersects(part.bounds,edit.components[0].bounds))){
      // Edited polygons may overlap arbitrarily. Use the same even/odd
      // raster as the fitter, subtracting every later paint operation.
      const resolution=128;
      const mask=yield* interior(c,part,resolution,resolution,part.bounds,true);
      area+=mask.reduce((sum,v)=>sum+v,0)*(e-w)*(n-s)/mask.length;
      continue;
    }
    for(let r=part.first;r<part.first+part.count;r++){
      const start=c._binRingStarts[r]*2,end=start+c._binRingCounts[r]*2;
      let twice=0;
      for(let i=start,j=end-2;i<end;j=i,i+=2){
        if(i!==start&&((i-start)&65535)===0)yield;
        twice+=(pts[j]-w)*(pts[i+1]-s)-(pts[i]-w)*(pts[j+1]-s);
      }
      area+=(r===part.first?1:-1)*Math.abs(twice)/2;
    }
  }
  return area;
}

// Province rows have no stable political owner. Locate the fitted anchor
// in the dated snapshot, testing the last painted territory first via spatial grid.
const owners=new WeakMap<Shape[],WeakMap<Box,string>>();
const countryGrids=new WeakMap<Shape[],BoxGrid>();
function shapeOuterBounds(c:Shape){
  if(c.bounds)return c.bounds;
  let w=Infinity,s=Infinity,e=-Infinity,n=-Infinity;
  for(const p of c.components){
    const b=p.bounds;
    if(b[0]<w)w=b[0];if(b[1]<s)s=b[1];if(b[2]>e)e=b[2];if(b[3]>n)n=b[3];
  }
  return [w,s,e,n];
}
// Label anchors in the same country query the same coastline many times.
// Bound runs of edges by latitude, including the edge entering each run.
// Each packed point array has its own ring layout, shared across renames.
const labelBands=new WeakMap<Float32Array,Map<number,Float32Array>>();
const bandStride=256*2;
function latitudeBands(pts:Float32Array,start:number,end:number){
  if(end-start<=bandStride)return;
  let rings=labelBands.get(pts);
  if(!rings)labelBands.set(pts,rings=new Map());
  const old=rings.get(start);
  if(old)return old;
  const bands=new Float32Array(Math.ceil((end-start)/bandStride)*2);
  for(let base=start,k=0;base<end;base+=bandStride){
    let low=pts[base===start?end-1:base-1],high=low;
    const stop=Math.min(base+bandStride,end);
    for(let i=base+1;i<stop;i+=2){
      const y=pts[i];
      if(y<low)low=y;
      if(y>high)high=y;
    }
    bands[k++]=low;bands[k++]=high;
  }
  rings.set(start,bands);
  return bands;
}
function parentOf(countries:Shape[],box:Box){
  let cache=owners.get(countries);
  if(!cache)owners.set(countries,cache=new WeakMap());
  const cached=cache.get(box);
  if(cached!==undefined)return cached;
  let grid=countryGrids.get(countries);
  if(!grid){
    grid=new BoxGrid(countries.map(shapeOuterBounds));
    countryGrids.set(countries,grid);
  }
  const {x,y}=box;
  const outside=(b:number[])=>x<b[0]||x>b[2]||y<b[1]||y>b[3];
  for(const k of grid.queryPoint(x,y)){
    const c=countries[k],pts=c._binPts;
    if(!pts||c.bounds&&outside(c.bounds))continue;
    for(const part of c.components){
      if(outside(part.bounds))continue;
      let inside=false;
      for(let r=part.first;r<part.first+part.count;r++){
        const start=c._binRingStarts[r]*2,end=start+c._binRingCounts[r]*2;
        const bands=latitudeBands(pts,start,end);
        for(let base=start,k=0;base<end;base+=bandStride,k+=2){
          if(bands&&(y<bands[k]||y>=bands[k+1]))continue;
          const stop=Math.min(base+bandStride,end);
          for(let i=base,j=base===start?end-2:base-2;i<stop;j=i,i+=2){
            const a=pts[j+1],b=pts[i+1];
            if((a>y)!==(b>y)&&x<pts[j]+(pts[i]-pts[j])*(y-a)/(b-a))inside=!inside;
          }
        }
      }
      if(inside){cache.set(box,c.id);return c.id;}
    }
  }
  cache.set(box,'');
  return '';
}

type OwnerEntry={id:string;text:string;layout:ReturnType<typeof measureLabel>;box:Box;area:number};
const ownerSummaries=new WeakMap<Snapshot,WeakMap<Shape[],Map<string,OwnerEntry[]>>>();

const maxParentShare=.08,minChildShare=.002;
// Reuse the visible province shortlist for adjacent live zoom frames.
// Parent/child fades and collisions still use the current projection.
const motionRows=new WeakMap<CanvasRenderingContext2D,{
  source:readonly Province[];rows:Province[];scale:number;time:number;language:string;
  width:number;height:number;globe:boolean;
}>();
const movingDetail=new WeakMap<CanvasRenderingContext2D,Set<string>>();

type NameTrack=LabelOpacity & {
  text:string;layout:ReturnType<typeof measureLabel>;box:Box;province:boolean;branch:string;
};
type NameTimeline={tracks:Map<string,NameTrack>;previous?:VideoFrameTime};
const timelines=new WeakMap<CanvasRenderingContext2D,NameTimeline>();

export function drawPolities(ctx:CanvasRenderingContext2D,cam:Camera,state:MapState,frame:GlobeFrame|null,
  data:Snapshot|undefined,gain:number,redraw?:()=>void,boxes?:LabelBox[],videoFrame?:VideoFrameTime,labels?:PointLabels):boolean|void{
  // Lay out the full view for every export strip, then crop at draw time.
  const strip=state.stillFieldView;
  frame=strip?.frame??frame;
  const width=strip?.frame.width??state.width,height=state.height;
  const scale=frame?.scale??cam.scale;
  const logical=state.administrativeLabelScale>0?scale/state.administrativeLabelScale:1;
  const national=state.administrativeLabels!==false&&state.regionFill!==false&&data?.countries.length?fade(gain):0;
  const local=provinceGain(state);
  const live=!!redraw&&!state.exportMode&&!state.deterministicFields;
  // A still or strip must never advance a viewer or video clock.
  const timed=!strip&&(videoFrame||live&&state.liveComposite!==undefined);
  const timeline=timed?(timelines.get(ctx)??{tracks:new Map<string,NameTrack>(),previous:undefined}):undefined;
  const settled=!!videoFrame&&!!timeline&&resetsLabelClock(timeline.previous,videoFrame);
  if(timeline){
    if(settled)timeline.tracks.clear();
    timeline.previous=videoFrame?{...videoFrame}:undefined;
    timelines.set(ctx,timeline);
  }
  const now=videoFrame?1000*videoFrame.index/videoFrame.fps:timeline?performance.now():0;
  let remaining=state.regionInteracting?3:8,pending=false;
  // A first visit or language change can require hundreds of polygon fits.
  // Only charge cache misses, so already visible labels always track the pose.
  function fitLabel(source:Shape|Province,aspect:number){
    const shape=Array.isArray(source)?footprints.get(source):source;
    if(shape&&!shape._binPts)return null;
    const cached=shape&&placements.get(placementKey(shape))?.get(aspect);
    if(cached!==undefined)return cached;
    if(live&&remaining<=0){pending=true;return null;}
    const start=live?performance.now():0;
    const result=Array.isArray(source)?provinceBox(source,aspect):fitPolygon(source,aspect,live?start+remaining:Infinity);
    if(live)remaining-=performance.now()-start;
    if(result===undefined){pending=true;return null;}
    return result;
  }
  function fitArea(c:Shape){
    const cached=areas.get(placementKey(c));
    if(cached!==undefined)return cached;
    if(live&&remaining<=0){pending=true;return 0;}
    const start=live?performance.now():0;
    const result=footprintArea(c,live?start+remaining:Infinity);
    if(live)remaining-=performance.now()-start;
    if(result===undefined){pending=true;return 0;}
    return result;
  }
  const project=(x:number,y:number)=>frame?state.globe.projectMercator(x,y,frame):
    {x:width/2+(x-cam.x)/scale,y:height/2-(y-cam.y)/scale,limb:1,visible:true};
  ctx.save();
  ctx.imageSmoothingEnabled=true;
  ctx.imageSmoothingQuality='high';
  const language=state.polityLanguage??'en';
  const wrap=(x:number)=>x+Math.round(((frame?.camMercX??cam.x)-x)/MERCATOR_WORLD_WIDTH)*MERCATOR_WORLD_WIDTH;
  type Layout=ReturnType<typeof measureLabel>;
  type Candidate=ReturnType<typeof prepare>;
  const countries=national?labelCountries(data,state.countryPaintMap):[];
  const parents=new Map<string,Candidate>();
  const candidates:Candidate[]=[];
  const replacing=new Set<string>(),shown=new Set<string>();
  // Only panning retains its previous branch. Zoom and exact frames use the
  // same continuous distance from all three legibility thresholds.
  const previous=live&&state.regionInteracting&&!state.zoomMotion?movingDetail.get(ctx):undefined;
  const approach=new Map<string,number>();
  function reveal(distance:number){
    const t=fade(distance/.12);
    return t*t*(3-2*t);
  }
  if(national){
    const summaryKey=`${language}:${local?1:0}`;
    let byShapes=ownerSummaries.get(data);
    let byKey=byShapes?.get(countries);
    let summary=byKey?.get(summaryKey);
    if(!summary){
      const best=new Map<string,{text:string;layout:Layout;box:Box;area:number}>();
      const beforePending=pending;
      for(const c of countries){
        const text=c.customName?polityName({id:'',name:c.customName},undefined,language,labels)||c.customName:
          polityName(c,data.aliases,language,labels);
        if(!text)continue;
        const layout=measureLabel(text,language);
        const box=fitLabel(c,layout.width/layout.height);
        if(!box)continue;
        const prior=best.get(c.id);
        const area=(prior?.area??0)+(local?fitArea(c):0);
        if(!prior||box.size>prior.box.size)best.set(c.id,{text,layout,box,area});
        else prior.area=area;
      }
      const list:OwnerEntry[]=[];
      for(const [id,entry] of best)list.push({id,...entry});
      if(!pending&&!beforePending){
        if(!byShapes)ownerSummaries.set(data,byShapes=new WeakMap());
        if(!byKey)byShapes.set(countries,byKey=new Map());
        byKey.set(summaryKey,list);
      }
      summary=list;
    }
    for(const {id,text,layout,box,area} of summary){
      const candidate=prepare(text,layout,box,area,false);
      if(candidate){candidate.branch=id;parents.set(id,candidate);}
    }
  }
  if(local){
    const source=state.provinceAtlas?.labels??labels?.provinces??[];
    const motion=live&&timeline&&!videoFrame&&!strip;
    const last=motion&&state.regionInteracting&&state.zoomMotion?motionRows.get(ctx):undefined;
    const reuse=last&&last.source===source&&last.language===language&&last.width===width&&
      last.height===height&&last.globe===!!frame&&now-last.time<120&&Math.abs(Math.log(scale/last.scale))<.32;
    const visible:Province[]=[];
    for(const row of reuse?last.rows:source){
      const [mx,y,span,en,zh]=row;
      const extent=span/scale;
      if(extent*logical<(frame?3:8))continue;
      const mid=project(wrap(mx),y);
      if(!mid.visible||mid.x< -extent||mid.x>width+extent||mid.y< -extent||mid.y>height+extent)continue;
      if(motion&&!reuse)visible.push(row);
      const text=language==='zh'&&zh?zh:en;
      if(!text)continue;
      const layout=measureLabel(text,language);
      const aspect=layout.width/layout.height;
      if(extent*logical*(frame?3:Math.SQRT2)<8*aspect)continue;
      const box=fitLabel(row,aspect);
      if(!box)continue;
      const child=prepare(text,layout,box,national?footprintArea(footprints.get(row)):0,true);
      if(!child)continue;
      if(national){
        const id=parentOf(countries,box);
        child.branch=id;
        const parent=parents.get(id);
        const buffer=previous?(previous.has(id) ? .92 : 1.08):1;
        if(id){
          const ratio=Math.min(parent?parent.share/(maxParentShare*buffer):Infinity,
            child.share/(minChildShare*buffer),child.fit/12);
          if(parent)approach.set(id,Math.max(approach.get(id)??0,ratio));
          if(ratio<=1)continue;
          child.opacity=reveal(ratio-1);
        }
        if(parent){
          child.parent=id;
          replacing.add(id);
        }
      }
      candidates.push(child);
    }
    if(motion&&!reuse)motionRows.set(ctx,{source,rows:visible,scale,time:now,language,width,height,globe:!!frame});
  }
  for(const [id,parent] of parents)if(!replacing.has(id)){
    parent.opacity=reveal(1-(approach.get(id)??0));
    candidates.push(parent);
  }
  // Give larger, more legible runs first choice, including across branches.
  const occupied=new Map<number,Candidate[]>();
  const wanted=new Map<string,Candidate>();
  for(const candidate of candidates.sort((a,b)=>b.fit-a.fit)){
    if(draw(candidate)&&candidate.parent)shown.add(candidate.parent);
  }
  // Never remove a parent merely because children exist in the atlas.
  for(const id of replacing)if(!shown.has(id))draw(parents.get(id));
  if(live)movingDetail.set(ctx,shown);
  if(timeline)animate(timeline.tracks);
  ctx.restore();
  if(pending)redraw?.();
  return !!timeline?.tracks.size;

  function prepare(text:string,layout:Layout,box:Box,area:number,province:boolean,retiring=false){
    const x=wrap(box.x),{y,cos,sin}=box;
    const mid=project(x,y);
    if(!mid.visible||mid.limb<.12)return;
    const aspect=layout.width/layout.height;
    // The determinant measures projected area, including foreshortening on
    // the globe. Text uses the same local transform as its footprint.
    const d=scale*2;
    const u=project(x+d*cos,y+d*sin),v=project(x+d*sin,y-d*cos);
    if(!u.visible||!v.visible)return;
    const ux=(u.x-mid.x)/d,uy=(u.y-mid.y)/d,vx=(v.x-mid.x)/d,vy=(v.y-mid.y)/d;
    const share=area*Math.abs(ux*vy-uy*vx)/(width*height);
    const pixelsPerMetre=Math.max(Math.hypot(ux,uy),Math.hypot(vx,vy))*logical;
    const fit=box.size*pixelsPerMetre;
    if(!(fit>0)||!Number.isFinite(fit)||province&&!retiring&&fit<=8)return;
    // A tiny root has no larger substitute. Reserve a readable minimum
    // size, subject to the same collision and horizon checks as all names.
    const size=Math.min(128,province?fit:Math.max(10,fit))/pixelsPerMetre;
    const rx=size*(aspect*Math.abs(ux)+Math.abs(vx))*.65;
    const ry=size*(aspect*Math.abs(uy)+Math.abs(vy))*.65;
    // Keep an off-screen parent's size for its in-view children. Otherwise
    // panning past the national anchor alone would expose a new tier.
    const inView=mid.x>=-rx&&mid.x<=width+rx&&mid.y>=-ry&&mid.y<=height+ry;
    if(!inView&&province)return;
    if(frame){
      const a=size*(layout.width+2*pad)/(2*layout.height);
      const b=size*(layout.height+2*pad)/(2*layout.height);
      const onGlobe=(u:number,v:number)=>state.globe.unproject(mid.x+u*ux+v*vx,mid.y+u*uy+v*vy,frame).hit;
      if(!onGlobe(a,b)||!onGlobe(a,-b)||!onGlobe(-a,b)||!onGlobe(-a,-b))return;
    }
    const w=size*aspect*.53,h=size*.56;
    return {text,layout,box,province,share,fit,size,x,y,mid,ux,uy,vx,vy,inView,parent:'',branch:'',opacity:1,
      ax:ux*w,ay:uy*w,bx:vx*h,by:vy*h};
  }

  // Separating axes of both projected (possibly skewed) text rectangles.
  function overlaps(a:Candidate,b:Pick<Candidate,'mid'|'ax'|'ay'|'bx'|'by'>){
    const dx=a.mid.x-b.mid.x,dy=a.mid.y-b.mid.y;
    const crosses=(x:number,y:number)=>Math.abs(dx*y-dy*x)<
      Math.abs(a.ax*y-a.ay*x)+Math.abs(a.bx*y-a.by*x)+Math.abs(b.ax*y-b.ay*x)+Math.abs(b.bx*y-b.by*x);
    return crosses(a.ax,a.ay)&&crosses(a.bx,a.by)&&crosses(b.ax,b.ay)&&crosses(b.bx,b.by);
  }

  function draw(candidate:Candidate){
    if(!candidate.inView)return false;
    const {text,layout,province,fit,mid,box}=candidate;
    const reach=Math.abs(candidate.ay)+Math.abs(candidate.by);
    const first=Math.floor((mid.y-reach)/96),last=Math.floor((mid.y+reach)/96);
    for(let i=first;i<=last;i++){
      if(occupied.get(i)?.some(other=>overlaps(candidate,other)))return false;
    }
    for(let i=first;i<=last;i++){
      const band=occupied.get(i);
      if(band)band.push(candidate);
      else occupied.set(i,[candidate]);
    }
    candidate.opacity*=province ? .36*local*fade((fit-8)/4) : .54*national;
    if(timeline)wanted.set(JSON.stringify([province,layout.key,box.x,box.y]),candidate);
    else paint(candidate,candidate.opacity);
    return true;
  }

  function animate(tracks:Map<string,NameTrack>){
    // Keep the geographic anchor of a retiring name, not its screen position.
    // Reserve the branch until the previous tier is clear of the new one.
    const leavingParents=new Set<string>(),leavingChildren=new Set<string>();
    const outgoing:Candidate[]=[];
    for(const [id,row] of tracks){
      advanceLabel(row,now);
      if(wanted.has(id))continue;
      const old=prepare(row.text,row.layout,row.box,0,row.province,true);
      if(!old?.inView||row.alpha<=0){tracks.delete(id);continue;}
      const switching=row.branch&&(row.province?parents.has(row.branch)&&!shown.has(row.branch):shown.has(row.branch));
      fadeLabel(row,0,now,switching?labelFadeMs/2:labelFadeMs);
      if(row.branch)(row.province?leavingChildren:leavingParents).add(row.branch);
      outgoing.push(old);
      paint(old,row.alpha);
      pending=true;
    }
    for(const [id,item] of wanted){
      const {text,layout,box,province,branch,opacity}=item;
      let row=tracks.get(id);
      if(!row){
        if(branch&&(province?leavingParents:leavingChildren).has(branch))continue;
        if(outgoing.some(old=>overlaps(old,item)))continue;
        const alpha=settled?opacity:0;
        row={text,layout,box,province,branch,alpha,from:alpha,target:alpha,since:now,duration:0};
        tracks.set(id,row);
      }
      row.branch=branch;
      row.box=box;
      fadeLabel(row,opacity,now);
      if(row.alpha>0)paint(item,row.alpha);
      if(row.alpha!==opacity)pending=true;
    }
  }

  function paint(candidate:Candidate,opacity:number){
    const {text,layout,size,x,y,mid,ux,uy,vx,vy}=candidate;
    const reach=Math.abs(candidate.ay)+Math.abs(candidate.by);
    if(boxes&&opacity>.02){
      const halfWidth=Math.abs(candidate.ax)+Math.abs(candidate.bx);
      boxes.push({x:mid.x-halfWidth,y:mid.y-reach,w:2*halfWidth,h:2*reach,
        intersects:(x,y,w,h)=>overlaps(candidate,{mid:{...mid,x,y},ax:w,ay:0,bx:0,by:h})});
    }
    let daylight=1;
    if(frame?.lightingMode===1){
      const lon=x/6378137,lat=Math.atan(Math.sinh(y/6378137)),[a,b,d]=frame.sunDirEcef;
      const dot=Math.cos(lat)*(a*Math.cos(lon)+b*Math.sin(lon))+d*Math.sin(lat);
      daylight=.43+.57*fade((dot+.10)/.26);
    }
    const run=label(text,layout),k=size/layout.height;
    ctx.save();
    ctx.globalAlpha=opacity*fade((mid.limb-.12)/.3)*daylight;
    ctx.transform(ux*k,uy*k,vx*k,vy*k,mid.x-(strip?.x??0),mid.y);
    ctx.drawImage(run,-run.width/2,-run.height/2);
    ctx.restore();
  }
}
