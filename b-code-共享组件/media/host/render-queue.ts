// The two independent ESM bundles register only their live jobs.
const key=Symbol.for('nomos.media.render-queue');
const queues:Set<()=>boolean>=(globalThis as any)[key]??=new Set<()=>boolean>();
export function registerQueue(busy:()=>boolean,signal:AbortSignal){
 queues.add(busy);
 signal.addEventListener('abort',()=>queues.delete(busy),{once:true});
 return (excludeSelf=false)=>[...queues].some(q=>(!excludeSelf||q!==busy)&&q());
}
