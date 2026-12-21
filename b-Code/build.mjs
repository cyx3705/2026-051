import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {configure,install,root,core,manifest} from './install.mjs';

const {installModule}=await import(pathToFileURL(resolve(core,'b-code-图引擎/host/module-source.ts')).href);
const only=process.argv[2];
if(only&&!Object.hasOwn(manifest.moduleRoots,only))throw Error('未知模块 '+only);
if(!only){
 await configure();
 execFileSync(process.execPath,['b-算子库/tools/build-field.mjs'],{cwd:core,stdio:'inherit'});
}
for(const [id,path] of Object.entries(manifest.moduleRoots)){
 if(only&&id!==only)continue;
 const source=resolve(root,path),entry=manifest.buildEntries[id];
 const plan=entry?await import(pathToFileURL(resolve(source,entry)).href):undefined;
 await installModule(source,id,url=>import(url),plan);
}
if(!only){
 execFileSync(process.execPath,['b-code-图引擎/build.mjs'],{cwd:core,stdio:'inherit'});
 await install();
}
