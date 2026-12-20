import {historyAssetPath} from '../b-code-共享组件/media/host/paths.ts';
import {readFile,fieldNames} from '../../2026-052-NomosCore/b-code-图引擎/server/field-store.ts';
import {mkdir,rm,writeFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';

const codeDir=import.meta.dirname;
await mkdir(resolve(codeDir,'dist'),{recursive:true});
export const builds=[{
 entryPoints:{module:resolve(codeDir,'host/module.ts'),'render-cover':resolve(codeDir,'tools/Render-Cover.ts')},
 outdir:resolve(codeDir,'dist'),
 bundle:true,
 packages:'external',
 platform:'node',
 format:'esm',
 target:'node24',
 sourcemap:true,
},{
 define:{NOMOS_MAPLAB_LOGO:JSON.stringify('data:image/svg+xml;base64,'+
  (await readFile(resolve(codeDir,'../z-MapLab账号/logo.svg'))).toString('base64'))},
 metafile:true,
 entryPoints:{'historical-map':resolve(codeDir,'viewer/historical-map-mode.ts')},
 outdir:resolve(codeDir,'dist/mode'),entryNames:'[name]',bundle:true,format:'esm',target:'es2022',
 loader:{'.html':'text','.css':'text'},minify:true,
}];

const modeDir=resolve(codeDir,'dist/mode');
await mkdir(modeDir,{recursive:true});
// A map asset, not part of the server bundle. Developers without the local
// atlas can still build other modes. Never leave a stale atlas in dist.

for(const historyAsset of ['north-america-history.json','history-footprints.json','history-state-changes.json','westward-parcels.json']){
try{
 const source=historyAssetPath(historyAsset),target=resolve(modeDir,historyAsset);
 if(historyAsset==='north-america-history.json'){
  // The inspector only needs the records. The host owns the actual map fields.
  const {version,crosswalk,features}=JSON.parse(await readFile(source,'utf8'));
  const supplements=(await fieldNames(dirname(historyAssetPath('westward-parcels.json'))))
   .filter(name=>/^treaty-history-[A-Z0-9_]+[.]json$/.test(name)).sort();
  for(const file of supplements){
   const data=JSON.parse(await readFile(historyAssetPath(file),'utf8'));
   if(data.version!==1||!data.features?.length)throw Error('条约分期资料无效 '+file);
   // An atlas cutoff is not the date a treaty ended.
   for(const feature of features)if(['treaty','treaty_site','aggregate'].includes(feature.kind)&&feature.until==='1901-01-01')delete feature.until;
   features.push(...data.features);
  }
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
