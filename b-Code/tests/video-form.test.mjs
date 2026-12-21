import {scratchDirectory} from '../../../2026-052-NomosCore/b-缓存库/index.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,readdir,readFile,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';

async function loadTs(relativePath){
 const entry=new URL(relativePath,import.meta.url);
 const {outputFiles:[bundle]}=await build({
  entryPoints:[fileURLToPath(entry)],
  platform:'node',
  format:'esm',
  bundle:true,
  write:false,
  define:{'import.meta.url':JSON.stringify(entry.href)},
 });
 return import('data:text/javascript;base64,'+Buffer.from(bundle.contents).toString('base64'));
}

const form=await loadTs('../../b-code-共享组件/media/contracts/video-form.ts');
const folder=await loadTs('../../b-code-共享组件/media/host/video-folder.ts');
const publish=await loadTs('../../b-code-视频发布/server/publish-videos.ts');
const musicLib=await loadTs('../../b-code-共享曲库/server/music-library.ts');
const battlePaths=await loadTs('../../b-code-对战模式/host/src/paths.ts');

async function tempDir(t){
 const dir=await mkdtemp(join(scratchDirectory(),'nomos-video-form-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 return dir;
}

test('normalizeVideoTitle, withKindPrefix, and stripKindPrefix behave cleanly and idempotently',()=>{
 assert.equal(form.normalizeVideoTitle('a/b:c*d?'), 'a／b：c＊d？');
 assert.equal(form.normalizeVideoTitle('CON'), '视频 CON');
 assert.equal(form.normalizeVideoTitle(form.normalizeVideoTitle('a/b:c')), 'a／b：c');

 const battle=form.withKindPrefix('battle','希腊/土耳其');
 assert.equal(battle,'[架空对战]希腊／土耳其');
 assert.equal(form.withKindPrefix('battle',battle),battle);
 assert.equal(form.withKindPrefix('country-intro','[架空对战]低地'),'[架空国家]低地');
 assert.equal(form.stripKindPrefix(battle),'希腊／土耳其');
 assert.equal(form.stripKindPrefix('[正片]昭昭天命'),'昭昭天命');
 assert.equal(form.stripKindPrefix('[架空国家]法国（France）'),'法国（France）');
});

test('validateVideoForm enforces alignment, prefixes, and cross-platform limits',()=>{
 const valid={
  schemaVersion:1,
  kind:'battle',
  title:'[架空对战]样例',
  description:'测试简介内容',
  tags:['Nomos','对战'],
  partition:'游戏',
  declaration:'含虚构演绎内容',
 };
 assert.deepEqual(form.validateVideoForm(valid,'[架空对战]样例'),[]);
 assert.ok(form.validateVideoForm(valid,'别的目录').some(x=>x.includes('不一致')));
 assert.ok(form.validateVideoForm({...valid,title:'样例'},'样例').some(x=>x.includes('[架空对战]')));
 assert.ok(form.validateVideoForm({...valid,description:'含<标签>'},valid.title).some(x=>x.includes('< 或 >')));
 assert.ok(form.validateVideoForm({...valid,description:''},valid.title).some(x=>x.includes('简介')));
 assert.ok(form.validateVideoForm({...valid,tags:['x'.repeat(21)]},valid.title).some(x=>x.includes('长度')));
 assert.ok(form.validateVideoForm({...valid,tags:Array.from({length:11},(_,i)=>'t'+i)},valid.title).some(x=>x.includes('数量')));
 assert.ok(form.validateVideoForm({...valid,tags:['重复','重复']},valid.title).some(x=>x.includes('重复')));
});

test('inspectVideoFolder and replaceVideoFolder handle aligned, incomplete, and legacy folders',async t=>{
 const root=await tempDir(t);
 const good=join(root,'[架空对战]样例');
 await mkdir(good);
 const goodForm={
  schemaVersion:1,
  kind:'battle',
  title:'[架空对战]样例',
  description:'有效简介',
  tags:['Nomos'],
  partition:'游戏',
  declaration:'含虚构演绎内容',
 };
 await folder.writeVideoForm(good,goodForm);
 await writeFile(join(good,'[架空对战]样例.mp4'),'mp4');
 await writeFile(join(good,'[架空对战]样例.jpg'),'jpg');
 await writeFile(join(good,'[架空对战]样例-4x3.jpg'),'jpg4x3');
 const ok=await folder.inspectVideoFolder(good);
 assert.equal(ok.compliant,true);
 assert.deepEqual(ok.issues,[]);

 const missing4x3=join(root,'[架空国家]缺封面');
 await mkdir(missing4x3);
 await folder.writeVideoForm(missing4x3,{...goodForm,kind:'country-intro',title:'[架空国家]缺封面'});
 await writeFile(join(missing4x3,'[架空国家]缺封面.mp4'),'mp4');
 await writeFile(join(missing4x3,'[架空国家]缺封面.jpg'),'jpg');
 const miss=await folder.inspectVideoFolder(missing4x3);
 assert.equal(miss.compliant,false);
 assert.ok(miss.issues.some(x=>x.includes('4:3')));

 const legacy=join(root,'低地联邦-20261214-091707-e932bb57886d');
 await mkdir(legacy);
 await writeFile(join(legacy,'低地联邦-成片.mp4'),'mp4');
 const old=await folder.inspectVideoFolder(legacy);
 assert.equal(old.compliant,false);
 assert.ok(old.issues.some(x=>x.includes('video-info.json')));

 const stage=join(root,'.stage-new');
 await mkdir(stage);
 await writeFile(join(stage,'fresh.txt'),'new');
 await folder.replaceVideoFolder(stage,good);
 assert.deepEqual(await readdir(good),['fresh.txt']);
 assert.equal((await readdir(root)).some(n=>n.startsWith('.replaced-')),false);
});

test('listVideos and selectVideo gate compliance and lock title/cover',async t=>{
 const root=await tempDir(t);
 const runtime=join(root,'runtime');
 const videosDir=join(root,'z-视频');
 const goodDir=join(videosDir,'[架空对战]样例');
 const badDir=join(videosDir,'旧国家-20261214-000000-abcdef123456');
 await mkdir(goodDir,{recursive:true});
 await mkdir(badDir,{recursive:true});
 await folder.writeVideoForm(goodDir,{
  schemaVersion:1,
  kind:'battle',
  title:'[架空对战]样例',
  description:'合法简介',
  tags:['Nomos','战线'],
  partition:'游戏',
  declaration:'含虚构演绎内容',
 });
 await writeFile(join(goodDir,'[架空对战]样例.mp4'),'mp4');
 await writeFile(join(goodDir,'[架空对战]样例.jpg'),'jpg');
 await writeFile(join(goodDir,'[架空对战]样例-4x3.jpg'),'jpg4x3');
 await writeFile(join(badDir,'旧国家-成片.mp4'),'mp4');
 const altCover=join(root,'other.jpg');
 await writeFile(altCover,'other');

 const modes=[{label:'对战模式',videoSources:[{dir:videosDir,layout:'folders'}]}];
 const list=await publish.listVideos(runtime,modes);
 assert.equal(list.length,2);
 const good=list.find(x=>x.folder==='[架空对战]样例');
 const bad=list.find(x=>x.folder==='旧国家-20261214-000000-abcdef123456');
 assert.equal(good.compliant,true);
 assert.equal(good.source,'对战视频');
 assert.equal(bad.compliant,false);
 assert.ok(bad.issues.length>0);

 const picked=await publish.selectVideo(runtime,modes,{folder:good.folder});
 assert.equal(picked.title,'[架空对战]样例');
 assert.equal(await readFile(picked.coverPath,'utf8'),'jpg');

 await assert.rejects(publish.selectVideo(runtime,modes,{folder:bad.folder}),/视频不合规/);
 await assert.rejects(publish.selectVideo(runtime,modes,{folder:good.folder,title:'改过的标题'}),/标题须与表单一致/);
 await assert.rejects(publish.selectVideo(runtime,modes,{folder:good.folder,coverPath:altCover}),/封面须使用/);
});

test('defaultBgmDir finds BGM or sibling z-BGM and battle EXPORTS points to root z-视频',async t=>{
 const root=await tempDir(t);
 const dataDir=join(root,'b-Data');
 await mkdir(dataDir,{recursive:true});
 assert.equal(musicLib.defaultBgmDir(dataDir),join(dataDir,'BGM'));
 const zBgm=join(root,'z-BGM');
 await mkdir(zBgm);
 assert.equal(musicLib.defaultBgmDir(dataDir),zBgm);
 const nestedBgm=join(dataDir,'BGM');
 await mkdir(nestedBgm);
 assert.equal(musicLib.defaultBgmDir(dataDir),nestedBgm);
 const repoRoot=fileURLToPath(new URL('../..',import.meta.url));
 assert.equal(battlePaths.EXPORTS,join(repoRoot,'z-视频'));
});
