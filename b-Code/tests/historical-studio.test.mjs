import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';

async function loadTs(relativePath){
 const entry=new URL(relativePath,import.meta.url);
 const {outputFiles:[bundle]}=await build({entryPoints:[fileURLToPath(entry)],platform:'node',format:'esm',bundle:true,write:false,define:{'import.meta.url':JSON.stringify(entry.href)}});
 return import('data:text/javascript;base64,'+Buffer.from(bundle.contents).toString('base64'));
}

const {calendarMonth,calendarMonthStart,historicalSnapshotDate,historicalEventsAt,historicalTimelineEvents,parseHistoricalEventField,parseHistoricalProject,parseHistoricalTimeline}=await loadTs('../contracts/project.ts');
const {historicalVideoMode}=await loadTs('../host/video-mode.ts');
const {parseCountryPhotoRequest,parsePhotoArea,photoOwnership}=await loadTs('../contracts/country-photo.ts');

test('NOMOS-STUDIO-PHOTO-001 accepts a baseline country code and a supported photo size',()=>{
 assert.deepEqual(parseCountryPhotoRequest({country:'ITA',size:'large'}),{country:'ITA',width:3686,height:4096,edits:[],date:undefined});
 const outline=[[[[0,0],[10,0],[10,10],[0,10],[0,0]]]];
 const edits=[{destination:'ITA',level:2,geometry:outline}];
 assert.deepEqual(parseCountryPhotoRequest({country:'ITA',size:'maximum',edits}),{country:'ITA',width:7372,height:8192,edits,date:undefined});
 assert.throws(()=>parseCountryPhotoRequest({country:'../ITA',size:'large'}),/国家代码/);
 assert.throws(()=>parseCountryPhotoRequest({country:'ITA',size:'constructor'}),/图片尺寸/);
 assert.throws(()=>parseCountryPhotoRequest({country:'ITA',size:'large',edits:[{...edits[0],level:3}]}),/层级/);
 const linework={coverage:{lat:0,lon:0,radius:.1},reference:[],province:[5,0,5,10],county:[]};
 assert.deepEqual(parsePhotoArea({point:[2,2],linework}),{point:[2,2],linework});
 assert.throws(()=>parsePhotoArea({source:'FRA',point:[2,2]}),/线图/);
});

test('NOMOS-STUDIO-PHOTO-002 accepts dated polities and their boundary edits',()=>{
 const date='1912-10-09',country='Kingdom of Italy';
 const edits=[{destination:country,level:1,geometry:[[[[0,0],[10,0],[10,10],[0,0]]]],lineSource:{scale:150,detail:400,quality:1}}];
 assert.deepEqual(parseCountryPhotoRequest({country,date,size:'standard',edits}),{country,date,width:2160,height:2400,edits});
 assert.throws(()=>parseCountryPhotoRequest({country,date:'1900-02-29',size:'standard'}),/历史日期无效/);
 assert.throws(()=>parseCountryPhotoRequest({country,date:'2000-01-01',size:'standard'}),/历史日期无效/);
});

test('NOMOS-STUDIO-PHOTO-006 merges whole countries and their existing regions into a draft',()=>{
 const draft='photo-'+'a'.repeat(32);
 const geometry=[[[[0,0],[10,0],[10,10],[0,0]]]];
 const edits=[
  {destination:'ITA',level:1,geometry},
  {source:'ITA',destination:draft,level:0},
  {destination:'ITA',level:2,geometry},
 ];
 const parsed=parseCountryPhotoRequest({country:draft,size:'standard',edits,customCountries:[{id:draft,name:' 新国家 '}]});
 assert.deepEqual(parsed.customCountries,[{id:draft,name:'新国家'}]);
 const owners=photoOwnership(parsed.edits);
 assert.equal(owners.countries.get('ITA'),draft);
 assert.deepEqual(owners.regions.map(edit=>edit.destination),[draft,'ITA']);
 assert.throws(()=>parseCountryPhotoRequest({country:'FRA',size:'standard',edits}),/无效/);
});

test('MODE-HISTORY-001 stages the westward production timeline and rejects invalid calendar dates',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'nomos-historical-video-'));
 t.after(()=>rm(dir,{force:true,recursive:true}));
 const projectFile=fileURLToPath(new URL('../../z-正片/1-美国西进/project.json',import.meta.url));
 const {modeId,payload}=parseHistoricalProject(JSON.parse((await readFile(projectFile,'utf8')).replace(/^\uFEFF/,'')));
 assert.equal(modeId,'historical-map');
 const prepared=await historicalVideoMode.prepare(payload,null);
 assert.equal(prepared.duration,120);
 assert.equal(prepared.identity.regionCountry,'United States of America');
 assert.equal(prepared.identity.terrainPrediction,'westward-120m');
 const legacy=await historicalVideoMode.prepare({...payload,terrainPrediction:'westward-240m'},null);
 assert.equal(legacy.identity.terrainPrediction,'westward-120m');
 assert.ok(prepared.fingerprint.files.some(path=>path.endsWith('Terrain-Prediction.py')));
 assert.ok(prepared.fingerprint.files.some(path=>path.endsWith('history-regions.json')));
 assert.equal(prepared.fingerprint.viewerEntry,'historical-map-viewer.js');
 const file=await prepared.stage(dir);
 assert.deepEqual(JSON.parse(await readFile(join(dir,file),'utf8')),prepared.identity);
 await assert.rejects(historicalVideoMode.prepare({...payload,startDate:'1776-02-30'},null),/日期/);
 await assert.rejects(historicalVideoMode.prepare({...payload,endDate:payload.startDate},null),/结束日期/);
 await assert.rejects(historicalVideoMode.prepare({...payload,regionCountry:''},null),/政权 ID 无效/);
 await assert.rejects(historicalVideoMode.prepare({...payload,regionCountry:'France'},null),/仅适用于美国西进/);
 await assert.rejects(historicalVideoMode.prepare({...payload,terrainPrediction:'30m'},null),/仅适用于美国西进/);
});

test('MODE-HISTORY-004 stages explicit boundary periods and preserves empty production data',async()=>{
 const source=fileURLToPath(new URL('../../z-正片/1-美国西进/project.json',import.meta.url));
 const {payload}=parseHistoricalProject(JSON.parse((await readFile(source,'utf8')).replace(/^\uFEFF/,'')));
 assert.equal(payload.boundaries,undefined);
 const period={from:'1800-01-01',until:'1801-01-01',territories:[{id:'fixture',rings:[[[0,0],[500,0],[500,500],[0,0]]]}]};
 const prepared=await historicalVideoMode.prepare({...payload,boundaries:[period]},{globeLighting:'solar',sunLon:-90});
 assert.deepEqual(prepared.identity.boundaries,[period]);
 assert.equal(prepared.persistedView.globeLighting,'solar');
 assert.equal(prepared.persistedView.sunLon,-90);
 await assert.rejects(historicalVideoMode.prepare({...payload,boundaries:[period,period]},null),/重叠/);
 const openRing={...period,territories:[{id:'fixture',rings:[[[0,0],[500,0],[500,500],[0,500]]]}]};
 await assert.rejects(historicalVideoMode.prepare({...payload,boundaries:[openRing]},null),/闭合/);
});

test('MODE-HISTORY-012 keeps sourced map events on their dated timeline and in the staged project',async t=>{
 const projectFile=fileURLToPath(new URL('../../z-正片/1-美国西进/project.json',import.meta.url));
 const {payload}=parseHistoricalProject(JSON.parse((await readFile(projectFile,'utf8')).replace(/^\uFEFF/,'')));
 const events=[
  {id:'declaration',date:'1776-07-04',title:'Declaration',description:'Adopted in Philadelphia.',coordinates:[-75.15,39.95],source:'https://example.com/declaration'},
  {id:'yorktown',date:'1781-10-19',title:'Yorktown',coordinates:[-76.50,37.23],source:'https://example.com/yorktown'},
  {id:'before-project',date:'1775-01-01',title:'Before project',coordinates:[0,0],source:'https://example.com/earlier'},
 ];
 const field=parseHistoricalEventField({schemaVersion:1,events});
 const [declaration,yorktown]=historicalTimelineEvents(payload,field.events);
 assert.deepEqual([declaration,yorktown],events.slice(0,2));
 assert.deepEqual(historicalTimelineEvents({...payload,events:[]},field.events),[]);
 assert.throws(()=>parseHistoricalEventField({schemaVersion:2,events}),/版本/);
 const timeline=parseHistoricalTimeline({...payload,events:[{...yorktown,until:'1781-11-03'},declaration]});
 assert.deepEqual(historicalEventsAt(timeline,'1776-07-03'),[]);
 assert.deepEqual(historicalEventsAt(timeline,'1776-07-04'),[declaration]);
 assert.deepEqual(historicalEventsAt(timeline,'1781-10-18'),[]);
 assert.equal(historicalEventsAt(timeline,'1781-11-02')[0].id,yorktown.id);
 assert.deepEqual(historicalEventsAt(timeline,'1781-11-03'),[]);
 for(const [patch,message] of [
  [{date:'1775-07-04'},/超出项目时间轴/],
  [{until:yorktown.date},/结束日须晚于/],
  [{coordinates:[120,100]},/经纬度/],
  [{source:'javascript:alert(1)'},/HTTPS/],
  [{description:' '},/事件描述/],
  [{id:declaration.id},/ID 须唯一/],
 ]){
  assert.throws(()=>parseHistoricalTimeline({...payload,events:[declaration,{...yorktown,...patch}]}),message);
 }
 assert.equal(parseHistoricalTimeline({...payload,events:undefined}).events,undefined);
 const dir=await mkdtemp(join(tmpdir(),'nomos-historical-events-'));
 t.after(()=>rm(dir,{force:true,recursive:true}));
 const prepared=await historicalVideoMode.prepare(timeline,null);
 const file=await prepared.stage(dir);
 assert.deepEqual(JSON.parse(await readFile(join(dir,file),'utf8')).events,timeline.events);
});

test('MAP-TIMELINE-013 advances calendar months and retains each monthly event for five seconds',async()=>{
 const {MonthlyEvents}=await loadTs('../viewer/monthly-events.ts');
 const playback=new MonthlyEvents();
 const december={id:'december',date:'1782-12-14',until:'1782-12-15'};
 const january={id:'january',date:'1783-01-20'};
 const february={id:'february',date:'1783-02-01'};
 const events=[december,january,february];
 const month=calendarMonth(december.date);
 assert.equal(calendarMonthStart(month+1),'1783-01-01');
 assert.equal(historicalSnapshotDate('1783-10-01',['1783-09-03']),'1783-09-03');
 playback.advance(month,events,100);
 assert.deepEqual(playback.visible(1099),[december]);
 playback.advance(month+2,events,2100);
 assert.deepEqual(playback.visible(5099),events);
 assert.equal(playback.nextExpiry(),5100);
 assert.deepEqual(playback.visible(5100),[january,february]);
 playback.advance(month+2,events,6000);
 assert.deepEqual(playback.visible(7100),[]);
 assert.equal(playback.nextExpiry(),undefined);
 playback.advance(month,events,7100);
 assert.deepEqual(playback.visible(7100),[december]);
 playback.reset();
 assert.deepEqual(playback.visible(7100),[]);
});

test('MAP-RELIEF-013 plans worldwide terrain and preserves nonblocking viewport prefetch',async t=>{
 const {outputFiles:[bundle]}=await build({stdin:{contents:`
  export {planWestwardTerrain,lookAheadWestward,filterWestwardResidual,terrainSuperResolutionEnabled,WestwardTerrainWindow} from './viewer/westward-terrain-window.ts';
  export {nearestTerrainChart,projectTerrain,terrainNativeLatitude,westwardTileAvailable,westwardTileBatchSize,westwardTileMetres,westwardTileSide} from './contracts/westward-terrain.ts';
  export {lonLatToMercator} from './src/globe-math.ts';
 `,resolveDir:fileURLToPath(new URL('..',import.meta.url))},platform:'node',bundle:true,format:'esm',write:false});
 const {planWestwardTerrain,lookAheadWestward,filterWestwardResidual,terrainSuperResolutionEnabled,WestwardTerrainWindow,
  nearestTerrainChart,projectTerrain,terrainNativeLatitude,westwardTileAvailable,westwardTileBatchSize,westwardTileMetres,westwardTileSide,lonLatToMercator}=
  await import('data:text/javascript;base64,'+Buffer.from(bundle.contents).toString('base64'));
 const lonLat={lon:7600/6378137/Math.cos(Math.PI/4),lat:Math.PI/4+7600/6378137};
 const camera={...lonLatToMercator(lonLat.lon,lonLat.lat),scale:20};
 const view={width:740,height:500,resolution:740};
 const plan=planWestwardTerrain(camera,view);
 assert.ok(plan);
 assert.deepEqual(plan.tiles.map(({x,y})=>[x,y]),[[0,0]]);
 const now=150;
 const east=lookAheadWestward(plan,{x:plan.focus.x-3000,y:plan.focus.y,at:0},now);
 const west=lookAheadWestward(plan,{x:plan.focus.x+3000,y:plan.focus.y,at:0},now);
 assert.ok(east.length&&west.length);
 assert.ok(east.length<=3&&west.length<=3);
 assert.ok(east.every(tile=>tile.x>0&&westwardTileAvailable(tile.x+plan.chart.tileX,tile.y+plan.chart.tileY)));
 assert.ok(west.every(tile=>tile.x<0&&westwardTileAvailable(tile.x+plan.chart.tileX,tile.y+plan.chart.tileY)));
 assert.deepEqual(lookAheadWestward(plan,{x:plan.focus.x-3000,y:plan.focus.y,at:0},900),[]);
 assert.ok(planWestwardTerrain({...camera,scale:140/Math.cos(lonLat.lat)},view));
 assert.equal(planWestwardTerrain({...camera,scale:151/Math.cos(lonLat.lat)},view),null);
 const wide={width:1600,height:900,resolution:1600};
 const wideCamera=span=>({...camera,scale:span/(wide.width*Math.cos(lonLat.lat))});
 assert.ok(planWestwardTerrain(wideCamera(140_000),wide));
 assert.equal(planWestwardTerrain(wideCamera(151_000),wide),null);
 assert.equal(planWestwardTerrain({...camera,scale:1800},view),null);
 for(const [lon,lat] of [[7.4,46.5],[-108.7,43.8],[138,-35],[178,-45],[20,-84],[37,81]]){
  const local=planWestwardTerrain({...lonLatToMercator(lon*Math.PI/180,lat*Math.PI/180),scale:18},view);
  assert.ok(local?.tiles.length,`Terrain near ${lon},${lat}`);
  assert.ok(local.tiles.every(tile=>westwardTileAvailable(tile.x+local.chart.tileX,tile.y+local.chart.tileY)));
 }
 const across=lon=>planWestwardTerrain({...lonLatToMercator(lon,.75),scale:100},{...view,width:1200,resolution:1200});
 const crossing=across(Math.PI-0.0001),wrapped=across(-Math.PI+0.0001);
 assert.equal(crossing.chart.id,wrapped.chart.id);
 assert.ok(crossing.tiles.some(tile=>wrapped.tiles.some(other=>other.key===tile.key)));
 assert.ok(crossing.tiles.length<120);
 assert.equal(westwardTileAvailable(250,0),false);
 assert.equal(westwardTileAvailable(512*16,0),false);
 assert.equal(planWestwardTerrain(wideCamera(140_000),{...wide,fullWidth:1920}),null);

 await t.test('MAP-RELIEF-012 uses the same elevation switches in map, battle, history and frame exports',()=>{
  const settings={dataset:'europe',layer:'background',heightOverlay:true,terrainSuperResolution:true};
  for(const mode of [
   {},{combatVisible:true},{historicalVideoActive:true},{regionTimeline:true},
   {exportMode:true,deterministicFields:true},{exportMode:true,combatVisible:true},
  ]){
   const state={...settings,...mode};
   assert.equal(terrainSuperResolutionEnabled(state),true);
   assert.equal(terrainSuperResolutionEnabled({...state,terrainSuperResolution:false}),false);
   assert.equal(terrainSuperResolutionEnabled({...state,heightOverlay:false}),false);
   assert.equal(terrainSuperResolutionEnabled({...state,heightOverlay:false,layer:'height'}),true);
  }
  assert.equal(terrainSuperResolutionEnabled({...settings,dataset:'procedural'}),false);
  assert.equal(terrainSuperResolutionEnabled({...settings,frontfieldOverlay:true}),false);
 });

 await t.test('MAP-RELIEF-010 keeps two bounded 120 m batches in flight in a wide viewport',async t=>{
  const requests=[];
  t.mock.method(globalThis,'fetch',(_url,{body,signal})=>{
   requests.push(JSON.parse(body));
   return new Promise((_resolve,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));
  });
  const middle=new WestwardTerrainWindow({},()=>{});
  try{
   await middle.update(wideCamera(140_000),wide);
   assert.equal(requests.length,2);
   assert.ok(requests.every(({tiles,priority})=>priority==='visible'&&tiles.length===westwardTileBatchSize&&tiles.every(tile=>tile.length===2)));
   assert.equal(new Set(requests.flatMap(({tiles})=>tiles.map(tile=>tile.join(',')))).size,2*westwardTileBatchSize);
  }finally{
   middle.clear();
  }
 });

 await t.test('MAP-RELIEF-010 reads out-of-order tiles across chunk boundaries before drawing an exact frame',async t=>{
  const upload=[];
  const gl={createTexture:()=>({}),bindTexture(){},texParameteri(){},deleteTexture(){},
   texImage2D(_target,_level,_format,width,height,_border,_color,_type,data){
    upload.push({width,height,peak:data.reduce((max,cell)=>Math.max(max,cell),0)});
   }};
  t.mock.method(globalThis,'fetch',(_url,{body})=>{
   const {tiles}=JSON.parse(body);
   const stream=new ReadableStream({start(controller){
    for(let i=tiles.length-1;i>=0;i--){
     const packet=new Uint8Array(4+westwardTileSide**2*8);
     new DataView(packet.buffer).setUint32(0,i,true);
     const samples=new Float32Array(packet.buffer,4);
     for(let j=0;j<samples.length;j+=2){samples[j]=300;samples[j+1]=10+i;}
     controller.enqueue(packet.subarray(0,2));
     controller.enqueue(packet.subarray(2,151));
     controller.enqueue(packet.subarray(151));
    }
    controller.close();
   }});
   return Promise.resolve(new Response(stream));
  });
  const terrain=new WestwardTerrainWindow(gl,()=>{});
  try{
   await terrain.update(wideCamera(46_000),wide,true);
   assert.ok(terrain.complete);
   assert.ok(terrain.progress.total>1);
   assert.equal(terrain.progress.ready,terrain.progress.total);
   assert.ok(upload.some(tile=>tile.peak>15&&tile.width>=256));
  }finally{terrain.clear();}
 });

 await t.test('MAP-RELIEF-006 retains the coarse residual and attenuates fine detail across a tile seam',()=>{
  const side=westwardTileSide,cache=new Map();
  const signal=x=>20*Math.sin(x*Math.PI/8)+20*Math.cos(x*Math.PI/2);
  for(let tile=0;tile<=1;tile++){
   const data=new Float32Array(2*side**2);
   for(let i=0;i<side**2;i++){
    const residual=signal(tile*side+i%side);
    data[2*i]=500+residual;
    data[2*i+1]=residual;
   }
   cache.set(tile,data);
  }
  const read=(x,y)=>y===0?cache.get(x):undefined;
  const westFiltered=filterWestwardResidual(0,0,read),eastFiltered=filterWestwardResidual(1,0,read);
  const row=side*32;
  for(let x=side-3;x<=side+3;x++){
   const actual=x<side?westFiltered[row+x]:eastFiltered[row+x-side];
   const expected=1.55*(20*Math.cos(Math.PI/16)**4*Math.sin(x*Math.PI/8)+5*Math.cos(x*Math.PI/2));
   assert.ok(Math.abs(actual-expected)<1e-5,`Band-limited elevation at seam column ${x}`);
  }
 });
});
