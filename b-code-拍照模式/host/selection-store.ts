import {createHash,randomUUID} from 'node:crypto';
import {mkdir,readFile,writeFile,rename,rm,readdir,stat} from 'node:fs/promises';
import {promisify} from 'node:util';
import {gzip,gunzip} from 'node:zlib';
import {driveCachePath} from '../../../2026-052-NomosCore/b-code-图引擎/server/field-store.js';
import {parseCountryPhotoRequest,type PhotoEdit,type PhotoPolygons,type SavedSelection,type SelectionInfo} from '../contracts/country-photo.js';

const compress=promisify(gzip),expand=promisify(gunzip);
const digest=(data:Buffer)=>createHash('sha256').update(data).digest('hex');
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
type RecordEdit=Extract<PhotoEdit,{level:0}>|(Omit<Exclude<PhotoEdit,{level:0}>,'geometry'>&{object:string});
type Manifest=Omit<SavedSelection,'edits'>&SelectionInfo&{version:1;edits:RecordEdit[]};
function path(...parts:string[]){
 const file=driveCachePath(process.env.NOMOS_SELECTION_CACHE||process.env.NOMOS_GRID_CACHE||'F:/NomosCache','photo-selections-v1',...parts);
 if(!file)throw Error('F 盘选区缓存不可用');
 return file;
}
async function atomic(file:string,data:Buffer|string){
 const tmp=file+'.'+randomUUID()+'.tmp';
 try{await writeFile(tmp,data);await rename(tmp,file);}
 finally{await rm(tmp,{force:true}).catch(()=>{});}
}
function info({selection,date,name,updated,count,draft}:Manifest):SelectionInfo{
 return {selection,date,name,updated,count,draft};
}
async function manifest(id:string):Promise<Manifest>{
 if(!uuid.test(id))throw Error('选区编号无效');
 const data=JSON.parse(await readFile(path(id+'.json'),'utf8'));
 if(data.version!==1||data.selection!==id||!Array.isArray(data.edits))throw Error('选区索引无效');
 return data;
}
export async function listSelections(){
 await mkdir(path(),{recursive:true});
 const files=await readdir(path());
 const entries:SelectionInfo[]=[];
 for(const file of files)if(file.endsWith('.json')&&uuid.test(file.slice(0,-5))){
  try{entries.push(info(await manifest(file.slice(0,-5))));}catch{/* One damaged index must not hide the others. */}
 }
 return entries.sort((a,b)=>b.updated-a.updated);
}
async function storeEdit(edit:PhotoEdit):Promise<RecordEdit>{
 if(edit.level===0)return edit;
 const {geometry,...fields}=edit;
 const bytes=Buffer.from(JSON.stringify(geometry));
 const object=digest(bytes),file=path('geometry',object+'.json.gz');
 // Only the geometry is shared. Owners and edit order belong to the manifest.
 const existing=await stat(file).catch(()=>undefined);
 if(!existing?.size)await atomic(file,await compress(bytes,{level:1}));
 return {...fields,object};
}
export async function readSelection(id:string):Promise<SavedSelection>{
 const m=await manifest(id);
 const edits:PhotoEdit[]=[];
 const shapes=new Map<string,PhotoPolygons>();
 for(const edit of m.edits){
  if(edit.level===0){edits.push(edit);continue;}
  const {object,...fields}=edit;
  if(!/^[0-9a-f]{64}$/.test(object))throw Error('选区轮廓编号无效');
  let geometry=shapes.get(object);
  if(!geometry){
   const bytes=await expand(await readFile(path('geometry',object+'.json.gz')));
   if(digest(bytes)!==object)throw Error('选区轮廓校验失败');
   geometry=JSON.parse(bytes.toString()) as PhotoPolygons;
   shapes.set(object,geometry);
  }
  edits.push({...fields,geometry});
 }
 const result={country:m.country,size:m.size,date:m.date,customCountries:m.customCountries,displayQuality:m.displayQuality,edits};
 parseCountryPhotoRequest(result);
 return result;
}

// A restored selection branches on first edit. Only the original writer may
// advance its draft, and an explicit AI selection is never overwritten.
export async function writeSelection(input:unknown,update?:{id?:string;keep:number;updated?:number;fork?:boolean;copy?:boolean}){
 const parsed=parseCountryPhotoRequest(input);
 const {country,date,customCountries=[],edits=[],displayQuality}=parsed;
 const keep=update?.keep??0;
 const prior=update?.id?await manifest(update.id):undefined;
 if(!Number.isSafeInteger(keep)||keep<0||keep>(prior?.edits.length??0)||
    prior&&((!prior.draft&&!update?.fork&&!update?.copy)||prior.updated!==update?.updated||prior.date!==date))
  throw Error('选区版本已变化，请重新保存');
 const selection=prior&&!update?.fork&&!update?.copy?prior.selection:randomUUID();
 await mkdir(path('geometry'),{recursive:true});
 const records=prior?.edits.slice(0,keep)??[];
 for(const edit of edits)records.push(await storeEdit(edit));
 const name=customCountries.find(c=>c.id===country)?.name??country;
 const m:Manifest={version:1,selection,date,country,customCountries,name,edits:records,
  count:records.length,draft:!!update&&!update.copy,updated:Math.max(Date.now(),(prior?.updated??0)+1),
  size:(input as SavedSelection).size,displayQuality:displayQuality as number|undefined};
 await atomic(path(selection+'.json'),JSON.stringify(m));
 return info(m);
}
