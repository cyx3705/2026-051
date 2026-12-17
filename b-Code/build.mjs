import {build} from 'esbuild';
import {historyAssetPath} from './src/paths.ts';
import {readFile} from '../../2026-052-NomosCore/b-code-图引擎/server/field-store.ts';
import {mkdir,readdir,unlink,copyFile,rm,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const codeDir=import.meta.dirname;
await mkdir(resolve(codeDir,'dist'),{recursive:true});
await build({
 entryPoints:{server:resolve(codeDir,'host/server.ts'),'render-map':resolve(codeDir,'tools/Render-Map.ts'),
  'render-cover':resolve(codeDir,'tools/Render-Cover.ts')},
 outdir:resolve(codeDir,'dist'),
 bundle:true,
 packages:'external',
 platform:'node',
 format:'esm',
 target:'node24',
 sourcemap:true,
});

const modeBuild=await build({
 define:{NOMOS_MAPLAB_LOGO:JSON.stringify('data:image/svg+xml;base64,'+
  (await readFile(resolve(codeDir,'../../2026-052-NomosCore/z-MapLab账号/logo.svg'))).toString('base64'))},
 metafile:true,
 entryPoints:{...Object.fromEntries(['historical-map','country-photo'].map(id=>[id,resolve(codeDir,'viewer',id+'-mode.ts')])),
  'photo-mask-worker':resolve(codeDir,'viewer/photo-mask-worker.ts'),
  'photo-island-worker':resolve(codeDir,'viewer/photo-island-worker.ts')},
 outdir:resolve(codeDir,'dist/mode'),entryNames:'[name]',bundle:true,format:'esm',splitting:true,target:'es2022',
 loader:{'.html':'text','.css':'text'},minify:true,
});

// Only prune hashed chunks produced by previous builds of this mode bundle.
const modeDir=resolve(codeDir,'dist/mode');
// A map asset, not part of the server bundle. Developers without the local
// atlas can still build other modes. Never leave a stale atlas in dist.

for(const historyAsset of ['north-america-history.json','history-footprints.json','history-state-changes.json','westward-parcels.json']){
try{
 const source=historyAssetPath(historyAsset),target=resolve(modeDir,historyAsset);
 if(historyAsset==='north-america-history.json'){
  // The inspector only needs the records. The host owns the actual map fields.
  const {version,crosswalk,features}=JSON.parse(await readFile(source,'utf8'));
  const borders=JSON.parse(await readFile(historyAssetPath('westward-frontiers.json'),'utf8'));
  if(borders.version!==1||!borders.features.length)throw Error('北部争界资料版本不匹配');
  // DATA-042 replaces two coarse DATA-028 sketches in this film only.
  const replaced=new Set(['Maine–New Brunswick Boundary Dispute','Alaska–Canada Provisional Boundary, Lynn Canal']);
  await writeFile(target,JSON.stringify({version,crosswalk,
   features:[...features.filter(f=>!replaced.has(f.name)),...borders.features]}));
 }else await writeFile(target,await readFile(source));
}
catch(e){
 if(e.code!=='ENOENT')throw e;
 await rm(resolve(modeDir,historyAsset),{force:true});
 console.warn('Missing NomosData regional asset: '+historyAsset);
}
}
const outputs=new Set(Object.keys(modeBuild.metafile.outputs).map(name=>resolve(name)));
for(const name of await readdir(modeDir)){
 const file=resolve(modeDir,name);
 if(/^[a-z-]+-[A-Z0-9]{8}\.js$/.test(name)&&!outputs.has(file))await unlink(file);
}
