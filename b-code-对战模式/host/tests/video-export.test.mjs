import {scratchDirectory} from '../../../../2026-052-NomosCore/b-缓存库/index.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import {glob,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import {build} from 'esbuild';
import {launchChromium} from '../../../b-code-共享组件/media/host/chromium.mjs';
import {chromium} from 'playwright';

const entry=resolve(import.meta.dirname,'../../../b-code-共享组件/server/video-export.ts');
const bundle=await build({entryPoints:[entry],platform:'node',format:'esm',bundle:true,write:false});
const {exportSegmentedVideo}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));

test('NOMOS-MAP-ENGINE-002 modes never depend on the retired Core host directory',async()=>{
 const cwd=join(import.meta.dirname,'..');
 const patterns=[
  '../project.manifest.json',
  '../README.md',
  '../AGENTS.md',
  '../b-Office/现行约定.md',
  '*.{ps1,mjs,ts,json}',
  '{src,viewer,contracts,tests}/**/*.{ts,mts,cts,tsx,js,mjs,cjs,ps1,json}',
  '../package.json',
  '../video/{contracts,host,viewer}/**/*.{ts,js,mjs,ps1,json}'
 ];
 for await(const file of glob(patterns,{cwd})){
  const code=await readFile(join(cwd,file),'utf8');
  assert.ok(!code.toLowerCase().includes('b-code-'+'宿主'),file);
 }
});

test('NOMOS-HOST-VIDEO-001 segmented render, intro, outro, validation and resume with the real browser driver',async t=>{
 if(!existsSync(chromium.executablePath()))return t.skip('Chromium not installed');
 const folder=await mkdtemp(join(scratchDirectory(),'nomos-segments-'));
 let raw=false;
 const server=createServer((_,res)=>{
  res.writeHead(200,{'Content-Type':'text/html'});
  res.end(`<canvas id="renderSurface" width="320" height="192"></canvas><script>
   if(${raw})window.VideoEncoder=undefined;
   const ctx=document.getElementById('renderSurface').getContext('2d');
   function paint(t){ctx.fillStyle='rgb('+Math.round(t*200)+',60,100)';ctx.fillRect(0,0,320,192)}
   window.nomosRender={loadVideoProject:async()=>{},introDuration:0.2,outroDuration:0.3,
     renderIntroAt:()=>paint(0),renderAt:paint,renderOutroAt:()=>paint(1)};
  </script>`);
 });
 server.listen(0,'127.0.0.1');
 await once(server,'listening');
 try{
  for(const disableWebCodecs of [true,false]){
   raw=disableWebCodecs;
   const final=join(folder,'clip-'+Number(disableWebCodecs)+'.mp4');
   const record={clips:[]};
   let launches=0;
   const lifecycle=[];
   const opts={
    start:0,duration:1,fps:10,width:320,height:192,includeIntro:true,includeOutro:true,workers:1,
    exportStarted:performance.now(),modeId:'test',identity:'ab'.repeat(32),title:'unit',
    renderUrl:'http://127.0.0.1:'+server.address().port,payloadUrl:null,appearance:{},baseView:{},
    runtime:folder,folder,final,targetCover:join(folder,'test.jpg'),record,save:async()=>{},
    hashFile:async path=>createHash('sha256').update(await readFile(path)).digest('hex'),
    coverPathFor4x3:path=>path+'.4x3.jpg',
    // NOMOS-BATTLE-COVER-002: the last scene reset for the cover still
    // needs the original lane's private simulation channel.
    openLane:()=>({
     configure(params,url){params.set('probe',url+'/probe');},
     dispatch(path,req,res){
      if(path!=='/probe')return false;
      lifecycle.push('probe');res.writeHead(204);res.end();return true;
     },
     isError:()=>false,
     close(){lifecycle.push('close');}
    }),
    async prepareCover(first,dir,target,page){
     const status=await page.evaluate(async()=>(
      await fetch(new URL(location.href).searchParams.get('probe'),{method:'POST'})
     ).status);
     lifecycle.push(status);
     await writeFile(target,'cover');
     return {};
    },
    async afterVideo(){},
    async launchRenderBrowser(args){
     launches++;
     const browser=await launchChromium({headless:true,args});
     return browser;
    },
   };
   const messages=[];
   const job=()=>exportSegmentedVideo(opts,AbortSignal.timeout(60000),(_,msg)=>messages.push(msg));
   await job();
   assert.deepEqual(lifecycle,['probe',204,'close']);
   const before=launches;
   assert.deepEqual(record.clips.map(c=>c.frames),[2,10,3]);
   assert.equal(record.completedFrames,15);
   const stream=JSON.parse(execFileSync('ffprobe',['-v','error','-select_streams','v:0','-show_streams','-of','json',final])).streams[0];
   assert.equal(stream.codec_name,'h264');
   assert.equal(stream.nb_frames,'15');
   const method=messages.find(m=>m.startsWith('FFmpeg ')||m.startsWith('GPU '));
   assert.ok(method);
   if(disableWebCodecs)assert.match(method,/^FFmpeg /);
   t.diagnostic(method);
   await job();
   assert.equal(launches,before);
   assert.deepEqual(lifecycle,['probe',204,'close']);
  }
 }finally{
  server.close();server.closeAllConnections();
  await rm(folder,{recursive:true,force:true});
 }
});
