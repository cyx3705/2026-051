// Manual benchmark. Each navigation uses a fresh context in a shared browser process.
import {launchChromium} from '../../../b-code-共享组件/media/host/chromium.mjs';
(async()=>{
 const browser=await launchChromium({channel:'chromium',args:['--enable-webgl','--ignore-gpu-blocklist','--enable-unsafe-swiftshader']});
 try{
 const runs=process.argv.slice(2);
 for(const port of runs.length?runs:['8047','8047','8047']){
 if(!/^\d+$/.test(port))throw Error('Expected a loopback port');
 const p=await browser.newPage({viewport:{width:1280,height:720}});
 p.setDefaultTimeout(120000);p.on('console',m=>{if(m.type()==='error') console.log(m.text().slice(0,300))});p.on('pageerror',e=>console.log('ERROR',e.message.slice(0,200)));p.on('response',r=>{if(r.status()>=400&&r.status()!=409)console.log(r.status(),r.url().slice(0,130))});
 await p.route('**/viewer-settings',r=>r.request().method()==='POST'?r.fulfill({json:{}}):r.continue());
 await p.addInitScript(()=>{window.ready=0;requestAnimationFrame(function frame(){if((window.nomosMap||window.nomos)&&!document.querySelector('#mapStartup[open]'))window.ready=performance.now();else requestAnimationFrame(frame)})});
 await p.goto('http://127.0.0.1:'+port);
 await p.waitForFunction(()=>window.ready);
 console.log(port,await p.evaluate(()=>[ready,document.querySelector('#gpuMap').getContext('webgl2')?.getExtension('WEBGL_debug_renderer_info')&&document.querySelector('#gpuMap').getContext('webgl2').getParameter(37446)]));
 await p.waitForTimeout(2500);
 console.log(await p.evaluate(async()=>{
 const c=document.querySelector('#map'),ts=[];
 const frame=()=>new Promise(r=>requestAnimationFrame(r));
 let t=await frame();
 const mouse=(name,x)=>c.dispatchEvent(new PointerEvent(name,{pointerId:1,buttons:1,clientX:x,clientY:360,bubbles:true}));
 c.setPointerCapture=()=>{};mouse('pointerdown',640);
 for(let i=0;i<45;i++){if(i<30)mouse('pointermove',640+i*2);else{if(i===30)mouse('pointerup',760);c.dispatchEvent(new WheelEvent('wheel',{deltaY:-12,clientX:640,clientY:360,bubbles:true}))}const n=await frame();ts.push(n-t);t=n}
 await new Promise(r=>setTimeout(r,900));
 const start=performance.now();
 if(window.nomosMap)nomosMap.setView({historyDate:'1914-01-01'});else await nomos.execute({kind:'setting',key:'regionYear',value:1914});
 let end;
 while(performance.now()-start<8000){const entry=performance.getEntriesByType('resource').find(v=>v.name.includes('regions/snapshot')&&v.startTime>=start);if(entry){end=entry.responseEnd;break}await frame()}
 return {p95:ts.sort((a,b)=>a-b)[42],snapshotMs:end===undefined?null:end-start};
 }));
 await p.close();
 }
 }finally{await browser.close()}
})().catch(e=>{console.log(e);process.exitCode=1});
