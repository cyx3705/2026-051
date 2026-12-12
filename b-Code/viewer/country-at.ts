 // Country boxes cheaply reject distant components. Cache contiguous edge runs in
 // latitude bands for the few components actually visited by the pointer.
 const hitBands=new WeakMap<object,Map<number,Map<number,number[]>>>();
export function countryAt(data:any,historical:boolean,x:number,y:number):string|undefined{
  const list=data.countries||[];

  const start=historical?list.length-1:0;
  const end=historical?-1:list.length;
  const step=historical?-1:1;
  for(let idx=start;idx!==end;idx+=step){
   const c=list[idx];
   const box=c.bounds;if(x<box[0]||x>box[2]||y<box[1]||y>box[3])continue;
   const pts=c._binPts as Float32Array|undefined;
   const parts=c.components??[{bounds:box,first:0,count:pts?c._binRingCounts.length:c.rings.length}];
   for(const {bounds,first,count} of parts){
    if(x<bounds[0]||x>bounds[2]||y<bounds[1]||y>bounds[3])continue;
    let components=hitBands.get(c);
    if(!components){components=new Map();hitBands.set(c,components);}
    let bands=components.get(first);
    if(!bands){
     bands=new Map();components.set(first,bands);
     for(let r=first;r<first+count;r++){
      const n=pts?c._binRingCounts[r]:c.rings[r].length;
      const offset=pts?c._binRingStarts[r]:0;
      for(let start=0;start<n;start+=32){
       const end=Math.min(n,start+32);
       let lo=Infinity,hi=-Infinity;
       for(let i=start;i<=end;i++){
        const j=i===n?0:i;
        const v=pts?pts[2*(offset+j)+1]:c.rings[r][j][1];
        lo=Math.min(lo,v);hi=Math.max(hi,v);
       }
       for(let k=Math.floor(lo/32000);k<=Math.floor(hi/32000);k++){
        let runs=bands.get(k);if(!runs){runs=[];bands.set(k,runs);}
        runs.push(r,start,end);
       }
      }
     }
    }
    const runs=bands.get(Math.floor(y/32000));if(!runs)continue;
    let inside=false;
    for(let k=0;k<runs.length;k+=3){
     const r=runs[k],ring=pts?undefined:c.rings[r],n=pts?c._binRingCounts[r]:ring.length,off=pts?c._binRingStarts[r]:0;
     for(let i=runs[k+1];i<runs[k+2];i++){
      const j=i+1===n?0:i+1;
      const ay=pts?pts[2*(off+i)+1]:ring[i][1],by=pts?pts[2*(off+j)+1]:ring[j][1];
      if((ay>y)===(by>y))continue;
      const ax=pts?pts[2*(off+i)]:ring[i][0],bx=pts?pts[2*(off+j)]:ring[j][0];
      if(x<ax+(y-ay)*(bx-ax)/(by-ay))inside=!inside;
     }
    }
    if(inside)return c.id;
   }
  }
 }
