export interface NativeFramePreparation {
 appendSample(phi:Float32Array,snapshot:Float32Array,low:Float32Array,high:Float32Array,a:Float32Array,b:Float32Array,reset:boolean,advance:boolean):number;
 packField(phi:Float32Array, high:Float32Array, low:Float32Array, a:Float32Array, b:Float32Array, out:Float32Array):number;
 rebuildHistory(low:Float32Array[],high:Float32Array[]):number;
}

// JSON describes the state. Typed arrays travel as their original bytes.
export function packSolverPacket(state:unknown):Blob {
 const buffers:BlobPart[]=[];
 const rings=new WeakMap<object,{array:'xy64';offset:number;byteLength:number}>();
 let offset=0;
 const json=JSON.stringify(state,(_key,value)=>{
  // Domain, country geometry and control masks often share the same long
  // rings. Write their coordinates once, preserving double precision.
  if(Array.isArray(value)&&value.length>=64&&Array.isArray(value[0])&&value[0].length===2){
   const known=rings.get(value);
   if(known)return known;
   if(value.findIndex(p=>!Array.isArray(p)||p.length!==2||typeof p[0]!=='number'||typeof p[1]!=='number')<0){
    const xy=new Float64Array(2*value.length);
    for(let i=0;i<value.length;i++){xy[i*2]=value[i][0];xy[i*2+1]=value[i][1];}
    const descriptor={array:'xy64' as const,offset,byteLength:xy.byteLength};
    rings.set(value,descriptor);
    buffers.push(xy.buffer);
    offset+=xy.byteLength;
    return descriptor;
   }
  }
  if(value instanceof Float32Array||value instanceof Uint8Array||value instanceof Int32Array){
   const {byteLength}=value;
   const descriptor={array:value instanceof Float32Array?'f32':value instanceof Int32Array?'i32':'u8',offset,byteLength};
   buffers.push(new Uint8Array(value.buffer,value.byteOffset,byteLength) as Uint8Array<ArrayBuffer>);
   offset+=byteLength;
   return descriptor;
  }
  if(typeof value==='number'&&!Number.isFinite(value))return {number:String(value)};
  return value;
 });
 const header=new TextEncoder().encode(json);
 const size=new ArrayBuffer(4);
 new DataView(size).setUint32(0,header.length,true);
 return new Blob([size,header,...buffers],{type:'application/octet-stream'});
}

export function unpackSolverPacket(buffer:ArrayBuffer):unknown {
 if(buffer.byteLength<4)throw Error('Truncated export checkpoint');
 const size=new DataView(buffer).getUint32(0,true),start=4+size;
 if(start>buffer.byteLength)throw Error('Truncated export checkpoint header');
 const json=new TextDecoder().decode(new Uint8Array(buffer,4,size));
 const rings=new Map<number,number[][]>();
 // A JSON reviver allocates parser metadata for every coordinate in large
 // border rings. Parse once on the fast path and only visit object children.
 function restore(value:any):any{
  if(!value||typeof value!=='object')return value;
  if(Array.isArray(value)){
   for(let i=0;i<value.length;i++)if(typeof value[i]==='object')value[i]=restore(value[i]);
   return value;
  }
  if(value.array==='f32'||value.array==='u8'||value.array==='i32'||value.array==='xy64'){
   const {offset,byteLength}=value;
   const end=start+offset+byteLength;
   if(!Number.isSafeInteger(offset)||!Number.isSafeInteger(byteLength)||offset<0||byteLength<0||end>buffer.byteLength)
    throw Error('Invalid export checkpoint array');
   if(value.array==='xy64'){
    if(byteLength%16)throw Error('Invalid coordinate array');
    const known=rings.get(offset);
    if(known){
     if(known.length*16!==byteLength)throw Error('Inconsistent coordinate array');
     return known;
    }
    const xy=new Float64Array(buffer.slice(start+offset,end));
    const points=new Array<number[]>(xy.length/2);
    for(let i=0;i<points.length;i++)points[i]=[xy[i*2],xy[i*2+1]];
    rings.set(offset,points);
    return points;
   }
   const bytes=buffer.slice(start+offset,end);
   return value.array==='f32'?new Float32Array(bytes):value.array==='i32'?new Int32Array(bytes):new Uint8Array(bytes);
  }
  if(value.number==='NaN'||value.number==='Infinity'||value.number==='-Infinity')return Number(value.number);
  for(const key of Object.keys(value))if(typeof value[key]==='object')value[key]=restore(value[key]);
  return value;
 }
 return restore(JSON.parse(json));
}
