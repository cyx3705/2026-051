import {scratchDirectory} from '../../../../2026-052-NomosCore/b-缓存库/index.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,rm,stat,writeFile} from 'node:fs/promises';
import {join,relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';

async function source(name){
 const entry=new URL('../src/'+name+'.ts',import.meta.url);
 const {outputFiles}=await build({entryPoints:[fileURLToPath(entry)],platform:'node',format:'esm',bundle:true,
  write:false,define:{'import.meta.url':JSON.stringify(entry.href)}});
 return import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
}
const {mapDataFingerprint,renderIdentity,renderBundleFiles,hashRenderInput}=await source('render-fingerprint');
const {allocateExportFolder}=await source('export-folder');
async function temp(t){
 const dir=await mkdtemp(join(scratchDirectory(),'nomos-fingerprint-'));
 t.after(()=>rm(dir,{force:true,recursive:true}));
 return dir;
}
test('map revision tracks catalog-selected packs, rasters and pinned transport without walking the dataset',async t=>{
 const dir=await temp(t),signal=new AbortController().signal;
 const region=join(dir,'省份归属场','cache'),display=join(dir,'共享显示'),roads=join(dir,'交通场'),water=join(dir,'内水场'),boundary=join(dir,'边界场');
 await Promise.all([region,display,roads,water,boundary].map(folder=>mkdir(folder,{recursive:true})));
 await writeFile(join(region,'region-field.json'),JSON.stringify({segments:'selected.bin'}));
 await writeFile(join(region,'selected.bin'),'coordinate-data');
 await writeFile(join(region,'composition.json'),JSON.stringify({binFile:'shapes.bin'}));
 await writeFile(join(region,'shapes.bin'),'time-indexed geometry');
 await writeFile(join(water,'field.json'),'{}');
 await writeFile(join(boundary,'field.json'),'{}');
 await writeFile(join(boundary,'edges.bin'),'edges-a');
 await writeFile(join(boundary,'exterior.bin'),'exterior-a');
 await writeFile(join(water,'tiles.bin'),'water-a');
 const pinned='1'.repeat(64),key=()=>mapDataFingerprint(dir,signal,pinned);
 let previous=await key();
 await writeFile(join(display,'display.json'),JSON.stringify({revision:'rev-a'}));
 await writeFile(join(display,'display.bin'),'display-a');
 await writeFile(join(water,'rivers.bin'),'derived rivers');
 await writeFile(join(water,'overview-river.bin'),'derived river overview');
 await writeFile(join(region,'archived.bin'),'unused data');
 await writeFile(join(region,'borders.json'),'offline source');
 assert.equal(await key(),previous);
 for(const [file,contents] of [
  [join(region,'selected.bin'),'different coordinates'],
  [join(region,'shapes.bin'),'different historical geometry'],
  [join(region,'composition.json'),JSON.stringify({binFile:'shapes.bin',maxYear:2000})],
  [join(boundary,'edges.bin'),'next edges'],
  [join(boundary,'exterior.bin'),'next exterior'],
  [join(water,'tiles.bin'),'next water'],
  [join(water,'field.json'),JSON.stringify({revision:'rev-b'})],
  [join(roads,'transport-'+pinned+'.bin'),'pinned roads'],
  [join(region,'region-field.json'),JSON.stringify({segments:'rebuilt.bin'})]
 ]){
  await writeFile(file,contents);const next=await key();assert.notEqual(next,previous);previous=next;
 }
});

test('render identity includes the selected reachable bundles and ignores JSON setting order',async t=>{
 const dir=await temp(t),signal=new AbortController().signal;
 const web=join(dir,'web'),mode=join(dir,'mode');
 await mkdir(join(web,'chunks'),{recursive:true});await mkdir(mode);
 const main=join(web,'viewer-app.js'),battle=join(mode,'battle.js'),shared=join(web,'chunks/shared.js');
 for(const f of [main,battle,shared,main+'.map'])await writeFile(f,'');
 const files=await renderBundleFiles(web,mode,[]);
 assert.deepEqual(files,new Set([main,battle,shared]));
 await assert.rejects(renderBundleFiles(web,join(dir,'absent'),[]),/ENOENT/);
 await writeFile(main,'one');const first=await hashRenderInput(main,signal);
 await writeFile(main,'changed');const next=await hashRenderInput(main,signal);assert.notEqual(first,next);
 assert.equal(renderIdentity('battle',first,{foo:1},{view:{a:1,b:2},width:16}),
  renderIdentity('battle',first,{foo:1},{width:16,view:{b:2,a:1}}));
 assert.notEqual(renderIdentity('battle',first,{},{}),renderIdentity('battle',next,{},{}));
});

test('concurrent outputs overwrite the prefixed directory and resumes require an unambiguous folder',async t=>{
 const dir=await temp(t);
 const first=await allocateExportFolder('same',false,'test',dir);
 assert.equal(first.folderName,'[架空对战]same');
 await writeFile(join(first.folder,'stale.txt'),'old');
 const attempts=await Promise.all(Array.from({length:3},()=>allocateExportFolder('same',false,'test',dir)));
 for(const result of attempts)assert.equal(result.folderName,'[架空对战]same');
 assert.equal(new Set(attempts.map(result=>result.folderName)).size,1);
 await assert.rejects(stat(join(first.folder,'stale.txt')),{code:'ENOENT'});
 await assert.rejects(allocateExportFolder('missing',true,'test',dir),/找不到续导目录/);
 assert.deepEqual(await allocateExportFolder(attempts[0].folderName,true,'test',dir),attempts[0]);
 const fallback=await allocateExportFolder('...',false,'../../outside',dir);
 assert.equal(relative(dir,fallback.folder),fallback.folderName);
 assert.ok(fallback.folderName.startsWith('[架空对战]'));
 assert.doesNotMatch(fallback.folderName,/[\\/]/);
});
