import {resolve,relative} from 'node:path';
import {mkdir,readFile,rename,writeFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
export const root=resolve(import.meta.dirname,'..');
export const core=resolve(process.env.NOMOS_CORE_DIR||resolve(root,'../2026-052-NomosCore'));
const runtime=resolve(core,'b-code-图引擎/runtime');
export const manifest=JSON.parse(await readFile(resolve(root,'project.manifest.json'),'utf8'));
const pathFor=p=>relative(runtime,resolve(root,p)).replaceAll('\\','/');
const map=(entries,f)=>Object.fromEntries(Object.entries(entries).map(([k,v])=>[k,f(v)]));
async function save(file,value){
 const temp=file+'.'+randomUUID()+'.tmp';
 await writeFile(temp,JSON.stringify(value,null,2)+'\n');
 await rename(temp,file);
}
const entries=Object.entries(manifest.moduleRoots);
export async function configure(){
 await mkdir(runtime,{recursive:true});
 const {web,sdk,public:assets}=manifest.workspace;
 const config={compilerOptions:{paths:map(manifest.bindings,path=>[pathFor(path)])},
  workspace:{aliases:manifest.workspace.aliases,logo:pathFor(manifest.workspace.logo),web:map(web,pathFor),sdk:map(sdk,pathFor),public:pathFor(assets)},
  defaults:entries.filter(([id])=>!manifest.buildEntries[id]).map(([,dir])=>pathFor(dir+'/dist'))};
 await save(resolve(runtime,'bindings.json'),config);
}
export async function install(){
 const file=resolve(runtime,'modes.json');
 const current=JSON.parse(await readFile(file,'utf8').catch(e=>{if(e.code==='ENOENT')return '[]';throw e;}));
 const modes=Array.isArray(current)?current:current.modes;
 const installed=entries.filter(([id])=>manifest.buildEntries[id]).map(([,dir])=>pathFor(dir+'/module.json'));
 await save(file,{...(!Array.isArray(current)?current:{}),modes:[...new Set([...installed,...modes])]});
}
if(process.argv[1]===import.meta.filename){await configure();await install();}
