/** Compact only explicitly related, nearby events on the same day. */
export function groupEventLabels<T extends {id:string; date:string; groupTitle?:string; title:string}>(
  visible:readonly T[], project:(event:T)=>[number,number]|null,
): T[] {
  if (visible.length<4) return [...visible];
  const points=visible.map(e=>e.groupTitle?project(e):null);
  const taken=new Set<number>();
  const output:T[]=[];
  for (const [i,e] of visible.entries()) {
    if (taken.has(i)) continue;
    const anchor=points[i];
    if (!anchor) { output.push(e); continue; }
    const cluster:number[]=[];
    for (let j=i;j<visible.length;j++) {
      const other=visible[j], pt=points[j];
      if (!pt||taken.has(j)||other.date!==e.date||other.groupTitle!==e.groupTitle) continue;
      if (Math.abs(pt[0]-anchor[0])<210&&Math.abs(pt[1]-anchor[1])<130) cluster.push(j);
    }
    if (cluster.length<4) { output.push(e); continue; }
    for (const j of cluster) taken.add(j);
    output.push({...e,title:e.groupTitle!.replace('{count}',String(cluster.length))});
  }
  return output;
}
