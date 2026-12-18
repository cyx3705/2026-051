import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {moduleBuild} from '../../2026-052-NomosCore/b-code-图引擎/host/module-build.ts';
import {configure,install,root,core,manifest} from './install.mjs';
await configure();
async function buildEntry(source,dir,{id,label,server,panel,viewer,worker,retainControl}){
  await mkdir(dir,{recursive:true});
  const builder=moduleBuild(resolve(dir,server?'module.js':'mode.json'));
  if(server)await builder.build({entryPoints:[resolve(source,server)],outfile:resolve(dir,'module.js'),
    bundle:true,platform:'node',format:'esm',target:'node24'});
  if(worker)await builder.build({entryPoints:[resolve(source,worker)],outfile:resolve(dir,'web/worker.js'),
    bundle:true,platform:'browser',format:'esm',target:'es2022',minify:true});
  if(viewer)await builder.build({entryPoints:[resolve(source,viewer)],outfile:resolve(dir,'web/viewer.js'),
    bundle:true,platform:'browser',format:'esm',target:'es2022',minify:true});
  if(panel)await builder.build({entryPoints:[resolve(source,panel)],outfile:resolve(dir,'web/panel.js'),
    bundle:true,platform:'browser',format:'esm',target:'es2022',minify:true,loader:{'.css':'text'}});
  await builder.finish();
  await writeFile(resolve(dir,'mode.json'),JSON.stringify({id,label,dist:panel||viewer?'web':undefined,
    contributes:{retainControl,viewer:viewer?'viewer.js':undefined,server:server?'module.js':undefined,panel:panel?'panel.js':undefined}}));
}

for(const [id,path] of Object.entries(manifest.moduleRoots)){
 const source=resolve(root,path),dir=resolve(source,'dist');
 const declaration=JSON.parse(await readFile(resolve(source,'module.json'),'utf8'));
 if(id!==declaration.id)throw Error('模块编号不一致 '+id);
 const entry=manifest.buildEntries[id];
 if(entry){
  await import(pathToFileURL(resolve(source,entry)).href);
 }else if(declaration.components){
  await mkdir(dir,{recursive:true});
  const {components}=await import(pathToFileURL(resolve(source,declaration.components)).href);
  for(const child of components)await buildEntry(source,resolve(dir,'components',child.id),child);
  await writeFile(resolve(dir,'mode.json'),JSON.stringify({id,label:declaration.label,components:components.map(child=>child.id)}));
 }else await buildEntry(source,dir,declaration);
}
execFileSync(process.execPath,['b-code-图引擎/build.mjs'],{cwd:core,stdio:'inherit'});
await install();
