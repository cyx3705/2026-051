import {scratchDirectory} from '../../../2026-052-NomosCore/b-缓存库/index.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as fields from '../../../2026-052-NomosCore/b-code-图引擎/server/field-store.ts';
import {glob,mkdir,mkdtemp,readFile,rm,writeFile,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';

async function loadTs(relativePath){
 const entry=new URL(relativePath,import.meta.url);
 const {outputFiles:[bundle]}=await build({entryPoints:[fileURLToPath(entry)],platform:'node',format:'esm',bundle:true,write:false,define:{'import.meta.url':JSON.stringify(entry.href)},
  plugins:[{name:'native-playwright',setup(b){b.onResolve({filter:/^playwright$/},()=>({path:import.meta.resolve('playwright'),external:true}));}}]});
 return import('data:text/javascript;base64,'+Buffer.from(bundle.contents).toString('base64'));
}

const {calendarMonth,calendarMonthStart,historicalSnapshotDate,historicalEventsAt,historicalTimelineEvents,parseHistoricalEventField,parseHistoricalProject,parseHistoricalTimeline}=await loadTs('../../b-code-历史地图/contracts/project.ts');
const {historicalVideoMode}=await loadTs('../../b-code-历史地图/host/video-mode.ts');
const {parseCountryPhotoRequest,parsePhotoArea,photoOwnership}=await loadTs('../../b-code-拍照模式/contracts/country-photo.ts');
const {photoFilm:format,filmMapLeft,colorEthnicChart,chapters,filmTimeline,checkMarkerView,filmCamera,filmTrack,filmFrame:frameAt,filmLayers,filmBackdropLayers,filmSunLongitude,filmMinSunElevationDeg}=await loadTs('../../b-code-拍照模式/contracts/photo-video.ts');
const {rounds,filmTool,nextRound,fillRound,makeProfile,writingContext,writingHelp,divisionMarkerTopic,authorNote,renameCities,maxChars}=await loadTs('../../b-code-拍照模式/contracts/film-script.ts');
const {rankCities,urbanOwners,preserveCityNames}=await loadTs('../../b-code-拍照模式/host/film-cities.ts');
test('NOMOS-VIDEO-AI-001 country writing sends only the requested layer without changing the draft',async()=>{
 const {stageContext}=await loadTs('../../b-code-拍照模式/host/film-author.ts');
 const draft={edited:true,name:'三河联邦',capital:{lon:4,lat:50},script:{nativeName:'Test',lines:{complete:['简介'],terrain:['地形']},rivers:[{name:'A'}],riverSource:'source'},
  notes:{terrain:'依据'},terrainShares:[1],divisionStats:{top:[1],year:2025,areaTop:[2],economy:{top:[3]}},neighbors:[1],ethnicTable:{groups:[2]}};
 const saved=structuredClone(draft);
 const get=stage=>JSON.parse(JSON.stringify(stageContext(draft,stage)));
 assert.equal(get().script,undefined);
 assert.equal(get('complete').divisionStats,undefined);
 assert.deepEqual(get('complete').capital,draft.capital);
 assert.deepEqual(get('terrain').notes,{terrain:'依据'});
 assert.deepEqual(get('terrain').terrainShares,[1]);
 assert.equal(get('terrain').rivers,undefined);
 assert.equal(get('water').script.rivers,undefined);
 assert.deepEqual(get('water').rivers,draft.script.rivers);
 assert.deepEqual(get('divisions').divisionStats,{areaTop:[2]});
 assert.deepEqual(get('population').divisionStats,{top:[1],year:2025});
 assert.deepEqual(get('economy').divisionStats,{economy:{top:[3]},year:2025});
 assert.deepEqual(get('diplomacy').neighbors,[1]);
 assert.equal(get('ethnicity').neighbors,undefined);
 assert.deepEqual(draft,saved);
 assert.ok(filmTool.description.length<400);
});
test('NOMOS-MAP-ENGINE-002 modes never depend on the retired Core host directory',async()=>{
 const cwd=join(import.meta.dirname,'..');
 const patterns=[
  '../project.manifest.json',
  '../README.md',
  '../AGENTS.md',
  '../b-Office/现行约定.md',
  '*.{ps1,mjs,ts,json}',
  '{src,viewer,contracts,host,tools,tests}/**/*.{ts,mts,cts,tsx,js,mjs,cjs,ps1,json}'
 ];
 for await(const file of glob(patterns,{cwd})){
  const code=await readFile(join(cwd,file),'utf8');
  assert.ok(!code.toLowerCase().includes('b-code-'+'宿主'),file);
 }
});

test('NOMOS-STUDIO-PHOTO-073 mask workers keep one request, release on abort and fall back on errors',async t=>{
 const {maskRenderer}=await loadTs('../../b-code-拍照模式/viewer/photo-mask.ts');
 const orig=globalThis.Worker;
 t.after(()=>{if(orig)globalThis.Worker=orig;else delete globalThis.Worker;});
 const workers=[];
 globalThis.Worker=class {
  messages=[];
  constructor(){workers.push(this);}
  postMessage(data){this.messages.push(data);}
  terminate(){this.stopped=true;}
 };
 const abort=new AbortController(),geometry={base:[],edits:[]};
 const draw=maskRenderer(geometry,abort.signal);
 const first=draw({width:32});
 assert.equal(draw({width:48}),undefined);
 const image={};
 workers[0].onmessage({data:image});
 assert.equal(await first,image);
 const next=draw({width:32});
 assert.equal(workers[0].messages.length,3);
 abort.abort();
 assert.equal(await next,undefined);
 assert.ok(workers[0].stopped);
 const retry=maskRenderer(geometry,new AbortController().signal);
 const pending=retry({});
 workers[1].onerror();
 assert.equal(await pending,undefined);
 assert.equal(retry({}),undefined);
});

test('NOMOS-HOST-VIDEO-001 both studio renderers use the common canvas exporter',async()=>{
 const adapter=await readFile(new URL('../../b-code-共享组件/media/host/encode-video.ts',import.meta.url),'utf8');
 assert.match(adapter,/\.\.\/\.\.\/server\/video-export/);
 assert.doesNotMatch(adapter,/node:child_process|toDataURL|image2pipe/);
 for(const name of ['export-history','export-photo-video']){
  const src=await readFile(new URL('../../'+(name==='export-history'?'b-code-历史地图':'b-code-拍照模式')+'/host/'+name+'.ts',import.meta.url),'utf8');
  assert.match(src,/encodeVideo\(/);
 }
});
test('MODE-HISTORY-053 only confirmed host clips supply audio, including the looping slice offset',async t=>{
 const {withHistoryMusic}=await loadTs('../../b-code-共享组件/media/host/music-clip.ts');
 const signal=new AbortController().signal;
 const id='12345678-1234-1234-1234-123456789abc';
 const request=t.mock.method(globalThis,'fetch',async url=>{
  assert.ok(url.endsWith('/host/music/'+id));
  return new Response('whole track',{headers:{'x-nomos-track':'a.mp3','x-nomos-start':'8.5','x-nomos-duration':'10'}});
 });
 const play=(clip,offset,render)=>withHistoryMusic(clip,offset,signal,render);
 assert.equal(await play(undefined,0,async music=>music),undefined);
 await assert.rejects(play('../a.mp3',0,assert.fail),/试听编号/);
 assert.equal(request.mock.callCount(),0);
 let path;
 assert.equal(await play(id,0,async music=>{
  path=music.file;
  assert.equal(await readFile(path,'utf8'),'whole track');
  return music.start;
 }),8.5);
 await assert.rejects(readFile(path),{code:'ENOENT'});
 await assert.rejects(play(id,23,async music=>{
  path=music.file;
  assert.equal(music.start,1.5);
  throw Error('cancelled');
 }),/cancelled/);
 await assert.rejects(readFile(path),{code:'ENOENT'});
 request.mock.mockImplementation(async()=>new Response(null,{status:404}));
 await assert.rejects(play(id,0,assert.fail),/失效/);
});
const {gridRows,selectionRows,areaPercentages}=await loadTs('../../b-code-拍照模式/host/film-grid.ts');
const {integrate}=await loadTs('../../b-code-拍照模式/host/film-economy.ts');
const {measureTerrain,terrainKind,rankArea}=await loadTs('../../b-code-拍照模式/host/film-terrain.ts');
const {decodeLandscape,measureLandscape}=await loadTs('../../b-code-拍照模式/host/film-landscape.ts');

test('NOMOS-STUDIO-PHOTO-051 keeps one capital after annexation, transfer, secession and undo',async()=>{
 const {photoMap}=await loadTs('../../b-code-拍照模式/viewer/photo-map.ts');
 const {photoCapitals}=await loadTs('../../b-code-拍照模式/contracts/photo-capitals.ts');
 const cities=[
  {owner:'A',name:'A1',capital:true,provincial:true,population:50,x:1,y:0},
  {owner:'B',name:'B1',capital:true,population:10,x:2,y:0},
  {owner:'A',name:'A2',population:4,x:3,y:0},
  {owner:'A',name:'A3',minor:true,pop:99,x:4,y:0},
  {owner:'A',name:'A4',minor:true,pop:100,x:5,y:0},
  {owner:'A',name:'A5',population:5,x:6,y:0}
 ].map(Object.freeze);
 const merge=photoMap([{level:0,source:'A',destination:'B'}]).ownerAt;
 const annexed=photoCapitals(cities,merge);
 assert.deepEqual(annexed.rows.filter(c=>c.capital).map(c=>c.name),['B1']);
 assert.deepEqual(annexed.rows.find(c=>c.name==='A1'),{...cities[0],capital:false,provincial:false});
 assert.equal(photoCapitals(cities,merge,{country:'B',x:3,y:0}).seats.get('B').name,'A2');
 assert.throws(()=>photoCapitals(cities,merge,{country:'B',x:50000,y:0}),/指定首都/);
 const strip=(lo,hi,destination)=>({level:1,destination,geometry:[[[[lo,-1],[hi,-1],[hi,1],[lo,1],[lo,-1]]]]});
 const split=photoMap([strip(0,1.5,'B'),strip(3.5,5.5,'C'),strip(7,8,'D')]).ownerAt;
 const {seats,rows,promoted}=photoCapitals(cities,split);
 assert.equal(seats.get('A').name,'A5');
 assert.equal(seats.get('C').name,'A4');
 assert.equal(seats.has('D'),false);
 assert.deepEqual(promoted,[cities[4]]);
 assert.equal(rows.filter(c=>c.capital&&!c.minor).length,3);
 assert.equal(photoCapitals(cities,photoMap([strip(0,1.5,'B')]).ownerAt).seats.get('A').name,'A5');
 assert.equal(photoCapitals(cities).seats.get('A').name,'A1');
 const union=photoMap(['A','B'].map(source=>({level:0,source,destination:'C'}))).ownerAt;
 assert.equal(photoCapitals(cities,union).seats.get('C').name,'A1');
});

test('NOMOS-STUDIO-PHOTO-051 reads small towns and disambiguates offshore capitals',async()=>{
 const {coastalOwner}=await loadTs('../../b-code-拍照模式/contracts/photo-capitals.ts');
 const {readTowns,photoCityCatalog}=await loadTs('../../b-code-拍照模式/host/photo-capitals.ts');
 assert.equal(coastalOwner(0,0,x=>x>1500?'Island':undefined),'Island');
 assert.equal(coastalOwner(0,0,x=>x>80?'A':x< -1500?'B':undefined),'');
 assert.equal(coastalOwner(0,0,()=>undefined),'');
 assert.throws(()=>photoCityCatalog('1900-02-30'),/日期/);
 const bytes=Buffer.alloc(29);
 bytes.write('NMCT');bytes.writeUInt32LE(1,4);bytes.writeUInt32LE(1,8);
 bytes.writeUInt32LE(350,20);bytes[25]=3;bytes.write('港',26);
 const [town]=readTowns(bytes);
 assert.deepEqual([town.name,town.pop,town.minor],['港',350,true]);
 assert.throws(()=>readTowns(bytes.subarray(0,-1)),/不完整/);
});

test('NOMOS-STUDIO-PHOTO-052 embeds the Lowlands lion flag in the film and cover input',async()=>{
 const {flagImage}=await loadTs('../../b-code-拍照模式/host/film-author.ts');
 const data={stage:'complete',nativeName:'Federatie der Lage Landen',lines:captions('complete'),flag:'lowlands-lion'};
 const draft=fillRound({lines:{}},data);
 assert.equal(draft.flag,'lowlands-lion');
 const png=Buffer.from((await flagImage(draft.flag)).split(',')[1],'base64');
 assert.equal(png.toString('ascii',1,4),'PNG');
 assert.equal(png.readUInt32BE(16)*3,png.readUInt32BE(20)*4);
 assert.throws(()=>fillRound({lines:{}},{...data,flag:'../lowlands-lion'}),/flag/);
 await assert.rejects(flagImage('../lowlands-lion'),/国旗/);
 const bourbon=fillRound({lines:{}},{stage:'complete',nativeName:'Royaume-Uni des Bourbons',lines:captions('complete'),flag:'bourbon'});
 assert.equal(bourbon.flag,'bourbon');
 assert.ok((await flagImage(bourbon.flag)).startsWith('data:image/svg+xml;base64,'));
});

const points=[{name:'柏林国会大厦',detail:'德国联邦议院在施普雷河畔的国会大厦里开会。',lon:13.4,lat:52.52},{name:'易北河上的汉堡港',detail:'远洋货轮沿易北河驶入港区，货物再转运至内陆。',lon:10,lat:53.55}];
const markers=Object.fromEntries(chapters.map(stage=>[stage,points]));
const {ethnicChart,summarize,selectRegions,editedSubject,censusChart,usCensusArea,contextLabels}=await loadTs('../../b-code-拍照模式/host/film-ethnicity.ts');
const diplomacy={basis:'fiction',metric:'架空评价',ratings:[]};
const ethnicity={basis:'fiction',groups:[{name:'示例族',percent:100,lon:13,lat:52}]};
const riverData={
 rivers:Array.from({length:8},(_,i)=>({name:'河流'+i,km:800-i*50,international:i%2===0})),
 riverSource:'测试年鉴，境内河段含界河',
};
test('NOMOS-STUDIO-PHOTO-044 uses the official US tract map and locks the scope and colours',()=>{
 const groups=Array.from({length:8},(_,i)=>({name:'类别'+i,people:8-i,color:'#00112'+i}));
 const row={basis:'government',source:'https://mtgis-server.geo.census.gov/arcgis/',year:2020,scope:'美国相连48州及华盛顿特区',tracts:83776,groups,total:36};
 const chart=censusChart(row);
 assert.equal(chart.groups[0].color,'#001120');
 assert.equal(chart.groups[0].percent,100*8/36);
 assert.equal(chart.censusScope,row.scope);
 assert.equal(ethnicChart(undefined,false,undefined,{usCensus:chart}),chart);
 assert.throws(()=>ethnicChart(ethnicity,false,undefined,{usCensus:chart}),/自动生成/);
 assert.throws(()=>censusChart({...row,total:37}),/合计/);
 assert.ok(['USA','XAK','XHI','PRI'].every(usCensusArea));
 assert.ok(!usCensusArea('CHN'));
 assert.match(writingHelp('ethnicity',false,true),/普查小区/);
 assert.doesNotMatch(writingHelp('ethnicity',false,true),/GeoEPR|UNdata/);
});

test('NOMOS-STUDIO-PHOTO-043 requires the ethnicity chapter and separates official totals from fiction',()=>{
 const scene={rings:[[[1000000,6000000],[2000000,6000000],[2000000,7500000],[1000000,7500000]]]};
 const data={area:'test',url:'https://data.un.org/',year:2020,total:100,series:'test',
  groups:[{name:'A',people:70},...Array.from({length:10},(_,i)=>({name:'B'+i,people:3}))]};
 const table=summarize(data);
 assert.equal(table.groups.length,8);
 assert.equal(table.groups.at(-1).people,12);
 const groups=table.groups.map(({name})=>({name,lon:13,lat:52}));
 const chart=ethnicChart({basis:'un',groups},false,table,scene);
 assert.equal(chart.groups[0].percent,70);
 assert.equal(chart.groups.reduce((s,g)=>s+g.percent,0),100);
 assert.throws(()=>ethnicChart({basis:'un',groups},false,undefined,scene),/官方数据/);
 assert.throws(()=>ethnicChart({basis:'un',groups:groups.map(g=>({...g,percent:10}))},false,table,scene),/手填/);
 assert.throws(()=>ethnicChart(ethnicity,false,table,scene),/现实国家/);
 assert.throws(()=>ethnicChart({basis:'un',groups},true,table,scene),/架空国家/);
 assert.equal(ethnicChart(ethnicity,true,undefined,scene).groups[0].percent,100);
 const govt={basis:'government',source:'https://stats.example.org/table',year:2020,reason:'范围不符'};
 assert.throws(()=>ethnicChart({...govt,groups:[{...ethnicity.groups[0],percent:99}]},false,table,scene),/100%/);
 assert.throws(()=>ethnicChart({...govt,groups:[{...ethnicity.groups[0],lon:0}]},false,table,scene),/选区/);
 assert.throws(()=>ethnicChart({...govt,groups:[{...ethnicity.groups[0],regionIds:[1]}]},false,table,scene),/聚居区/);
 assert.throws(()=>ethnicChart({...govt,source:'',groups:ethnicity.groups},false,table,scene),/链接/);
 assert.equal(ethnicChart({...govt,groups:ethnicity.groups},false,table,scene).year,2020);
 const official={...govt,total:200,groups:[{name:'示例族',people:200}]};
 const auto=ethnicChart({basis:'government',groups:[{name:'示例族',lon:13,lat:52}]},false,undefined,scene,official);
 assert.equal(auto.groups[0].percent,100);
 assert.equal(auto.source,official.source);
 const single={...govt,basis:'undivided'};
 assert.deepEqual(ethnicChart(single,false,undefined,scene).groups,[{name:'全国人口',percent:100}]);
 assert.throws(()=>ethnicChart({...single,groups:ethnicity.groups},false,undefined,scene),/未细分/);
 const old={lines:Object.fromEntries(rounds.map(k=>[k,captions(k)])),markers,...riverData};
 assert.equal(nextRound(old),'ethnicity');
 assert.throws(()=>fillRound(old,{stage:'economy',ethnicity}),/仅用于民族轮/);
 assert.match(writingHelp('ethnicity',false),/联合国|UNdata/);
 assert.match(writingHelp('ethnicity',true),/架空国家/);
});
test('NOMOS-STUDIO-PHOTO-044 uses the official US tract map and locks the scope and colours',()=>{
 const groups=Array.from({length:8},(_,i)=>({name:'类别'+i,people:8-i,color:'#00112'+i}));
 const row={basis:'government',source:'https://mtgis-server.geo.census.gov/arcgis/',year:2020,scope:'美国相连48州及华盛顿特区',tracts:83776,groups,total:36};
 const chart=censusChart(row);
 assert.equal(chart.groups[0].color,'#001120');
 assert.equal(chart.groups[0].percent,100*8/36);
 assert.equal(chart.censusScope,row.scope);
 assert.equal(ethnicChart(undefined,false,undefined,{usCensus:chart}),chart);
 assert.throws(()=>ethnicChart(ethnicity,false,undefined,{usCensus:chart}),/自动生成/);
 assert.throws(()=>censusChart({...row,total:37}),/合计/);
 assert.ok(['USA','XAK','XHI','PRI'].every(usCensusArea));
 assert.ok(!usCensusArea('CHN'));
 assert.match(writingHelp('ethnicity',false,true),/普查小区/);
 assert.doesNotMatch(writingHelp('ethnicity',false,true),/GeoEPR|UNdata/);
});

test('NOMOS-STUDIO-PHOTO-045 renders the atlas only for ethnicity and keeps background labels separate from statistics',()=>{
 for(const stage of ['blank',...chapters,'complete']){
  assert.equal(filmLayers(stage).ethnicity,stage==='ethnicity');
 }
 const rect=(a,b)=>[[a,a],[b,a],[b,b],[a,b]];
 const scene={subjectId:'photo-demo',rings:[rect(0,1000000),rect(100000,400000)],
  photoEdits:[{level:1,destination:'other',geometry:[[rect(500000,600000)]]}],
  ethnicRegions:[{id:1,name:'瓦隆人',color:'#c56364'}]};
 scene.ethnicContext=contextLabels(scene,[
  {name:'dutch',kind:'heg',anchors:[[23,3],[2,2],[5,5],[6,6]],color:'#558780'},
  {name:'frisian',kind:'heg',anchors:[[7,7]],color:'#c56364'},
  {name:'French',kind:'statewide',anchors:[]},
  {name:'german',kind:'heg',anchors:[[23,3]]},
 ]);
 assert.deepEqual(scene.ethnicContext.map(r=>[r.name,r.lon]),[['荷兰人',6],['弗里斯兰人',7]]);
 const chart=ethnicChart({basis:'fiction',groups:[
  {name:'荷兰人',lon:6,lat:6,percent:65,color:'#ffffff'},
  {name:'瓦隆人',regionIds:[1],percent:25},
  {name:'弗里斯人',lon:7,lat:7,percent:10},
 ]},true,undefined,scene);
 assert.deepEqual(chart.groups.map(g=>g.percent),[65,25,10]);
 assert.equal(chart.groups[0].color,'#558780');
 assert.equal(chart.groups[1].color,'#c56364');
 assert.notEqual(chart.groups[2].color,chart.groups[1].color);
 const fixed={censusScope:'USA',groups:[{name:'类别',color:'#123456'}]};
 assert.equal(colorEthnicChart(fixed,scene).groups[0].color,'#123456');
 assert.match(writingHelp('ethnicity',true),/ethnicContext/);
});

test('NOMOS-STUDIO-PHOTO-043 filters settlement shapes by final boundaries with holes',()=>{
 const square=(x,y,size)=>[[x,y],[x+size,y],[x+size,y+size],[x,y+size]];
 const scene={rings:[square(0,0,1000000),square(100000,100000,400000)]};
 const shapes=[1,5,22].map(lon=>({id:lon,lon,lat:2,parts:[{rings:[square(lon,2,1)]}]}));
 assert.deepEqual(selectRegions(scene,shapes).map(g=>g.id),[5]);
 scene.baseIsos=['AAA'];
 assert.deepEqual(selectRegions(scene,shapes.map(g=>({...g,iso:'BBB'}))),[]);
 scene.subjectId='AAA';
 scene.photoEdits=[{level:0,source:'BBB',destination:'CCC'}];
 assert.equal(editedSubject(scene),false);
 scene.photoEdits=[{level:1,destination:'BBB',geometry:[[square(500000,0,500000)]]}];
 assert.equal(selectRegions(scene,shapes).length,0);
 assert.equal(editedSubject(scene),true);
});
const timeline=filmTimeline(markers);
const photoFilm={...format,duration:timeline.duration};
const filmFrame=t=>frameAt(t,timeline);

function captions(stage,letter='字'){
 return letter.repeat(stage==='complete'?50:100).match(/.{1,15}/gu);
}

test('NOMOS-STUDIO-PHOTO-025 requires distinct map positions and supports marker-only draft repairs',()=>{
 const script={diplomacy,ethnicity,nativeName:'Demo',flag:'de',lines:Object.fromEntries(rounds.map(k=>[k,captions(k)])),...riverData};
 assert.equal(nextRound(script),'terrain');
 assert.throws(()=>makeProfile('示例国',script),/terrain/);
 let draft=script;
 for(const stage of chapters){
  assert.equal(nextRound(draft),stage);
  for(const bad of [[],[points[0]],[points[0],points[0]],...[{lon:181},{lat:NaN},{name:'  '},{lat:90},{lon:'13'}].map(p=>[points[0],{...points[1],...p}])]){
   assert.throws(()=>fillRound(draft,{stage,markers:bad}),/标注/);
  }
  draft=fillRound(draft,{stage,markers:points});
 }
 assert.equal(nextRound(draft),undefined);
 const changed=fillRound(draft,{stage:'water',markers:points.slice().reverse()});
 assert.deepEqual(changed.lines,script.lines);
 assert.deepEqual(changed.markers.water,points.slice().reverse());
 assert.deepEqual(draft.markers.water,points);
 assert.deepEqual(makeProfile('示例国',changed).markers.cities,points);
 const rings=[[[653043,5986275],[1674432,5986275],[1674432,7373236],[653043,7373236]]];
 checkMarkerView(rings,points);
 assert.doesNotThrow(()=>checkMarkerView(rings,[{name:'图外',lon:-90,lat:0}]));
});

test('NOMOS-STUDIO-PHOTO-030 requires a short explanation and repairs old markers without rewriting captions',()=>{
 const schema=filmTool.inputSchema.properties.markers.items;
 assert.ok(schema.required.includes('detail'));
 assert.equal(schema.properties.name.minLength,4);
 assert.equal(schema.properties.name.maxLength,18);
 assert.equal(schema.properties.detail.minLength,10);
 assert.equal(schema.properties.detail.maxLength,120);
 const script={diplomacy,ethnicity,nativeName:'Demo',flag:'de',lines:Object.fromEntries(rounds.map(k=>[k,captions(k)])),markers,...riverData};
 for(const stage of chapters){
  assert.match(writingHelp(stage,false),/小字解释 detail/);
  const legacy=points.map(({detail,...p})=>p);
  const draft={...script,markers:{...markers,[stage]:legacy}};
  assert.equal(nextRound(draft),stage);
  assert.throws(()=>makeProfile('示例国',draft),/还需填写/);
  for(const name of ['柏林国　','名'.repeat(19),'　甲乙丙\u200b','……。。。']){
   const invalid=[points[0],{...points[1],name}];
   assert.equal(nextRound({...script,markers:{...markers,[stage]:invalid}}),stage);
   assert.throws(()=>fillRound(draft,{stage,markers:invalid}),/标注标题/);
  }
  for(const detail of [undefined,'　','\u200b','……','汉堡','说明\n换行','字'.repeat(121),'字'.repeat(9)+'　\u200b']){
   assert.throws(()=>fillRound(draft,{stage,markers:[points[0],{...points[1],detail}]}),/标注.*detail/);
  }
  const short={...points[1],detail:'字'.repeat(9)};
  assert.equal(nextRound({...script,markers:{...markers,[stage]:[points[0],short]}}),stage);
  const lower={...short,name:'柏林国会',detail:short.detail+'。'};
  const upper={...points[0],name:'名'.repeat(18),detail:'字'.repeat(120)};
  assert.equal(nextRound(fillRound(draft,{stage,markers:[lower,upper]})),undefined);
  const detail='𠀀'.repeat(120);
  const updated=fillRound(draft,{stage,markers:[points[0],{...points[1],detail}]});
  assert.deepEqual(updated.lines,script.lines);
  const profile=makeProfile('示例国',updated);
  const tour=filmTimeline(profile.markers);
  const cue=tour.cues.find(c=>c.points&&c.stage===stage);
  assert.equal(frameAt(cue.start+cue.duration+6,tour).focus.point.detail,detail);
 }
});

test('NOMOS-STUDIO-PHOTO-038 counts travel and reading within four seconds per marker, including extra stops',()=>{
 const tour=filmTimeline({...markers,water:[...points,{name:'波恩',lon:7.1,lat:50.73}]});
 assert.equal(timeline.duration,119.5);
 assert.equal(tour.duration,123.5);
 assert.equal(tour.cues.find(c=>c.stage==='landscape'&&c.mode==='explain').start,34);
 for(const {start,stage,points,duration} of tour.cues.filter(c=>c.mode==='explain')){
  const events=points.map(()=>0);
  for(let i=duration*60;i<(duration+points.length*4)*60;i++){
   const f=frameAt(start+i/60,tour);
   assert.equal(f.stage,stage);
   assert.equal(f.card,1);
   assert.equal(f.noteOpacity,1);
   assert.equal(f.textOpacity,1);
   assert.equal(f.focus.index,Math.floor((i-duration*60)/240));
   assert.equal(f.focus.point,points[f.focus.index]);
   events[f.focus.index]++;
   if(f.focus.hold)assert.equal(f.focus.opacity,1);
  }
  assert.deepEqual(events,points.map(()=>240));
  assert.equal(frameAt(start+duration+points.length*4,tour).focus,undefined);
  assert.match(writingHelp(stage,false),/共 4 秒，标注先显示，0.25 秒后镜头移向目标/);
 }
});

test('NOMOS-STUDIO-PHOTO-026 NOMOS-STUDIO-PHOTO-048 introduces the marker before the camera starts moving',()=>{
 assert.match(filmTool.inputSchema.properties.markers.description,/4 秒/);
 const base={x:755246,y:6640220,scale:1136},at=filmTrack(base,timeline);
 for(const cue of timeline.cues.filter(c=>c.points)){
  for(const [index,point] of cue.points.entries()){
   const start=cue.start+cue.duration+4*index,f=filmFrame(start+1/60);
   assert.equal(f.focus.point,point);
   assert.ok(f.focus.opacity>0);
   const a=at(start).camera;
   const offset=dt=>{
    const b=at(start+dt).camera;
    return Math.hypot(b.x-a.x,b.y-a.y)/a.scale;
   };
   assert.equal(at(start+.25).camera,a);
   assert.equal(filmFrame(start+.2).focus.opacity,1);
   assert.ok(offset(.25+1/60)>0&&offset(.25+1/60)<1);
   assert.ok(offset(.5)>offset(.25));
   assert.equal(filmFrame(start+2.5).focus.hold,true);
   assert.deepEqual(at(start+2.5).camera,at(start+3.5).camera);
  }
 }
});

test('NOMOS-STUDIO-PHOTO-067 interleaved workers share a camera only during exact marker stops',()=>{
 const base={x:755246,y:6640220,scale:1136},regional={...base,scale:1680};
 const at=filmTrack(base,timeline,regional);
 for(const cue of timeline.cues.filter(c=>c.points)){
  for(const [i] of cue.points.entries()){
   const start=cue.start+cue.duration+4*i;
   const end=i+1===cue.points.length?3.75:4.25;
   const stop=at(start+2.5),saved=structuredClone(stop);
   for(const step of [1,2,3]){
    for(let n=Math.round(end*60);n>=150;n-=step){
     const shot=at(start+n/60);
     assert.equal(shot.camera,stop.camera);
     assert.equal(shot.bearing,stop.bearing);
     assert.equal(shot.pitch,stop.pitch);
    }
   }
   assert.notEqual(at(start+149/60).camera,stop.camera);
   assert.notEqual(at(start+end+1/60).camera,stop.camera);
   assert.deepEqual(stop,saved);
  }
 }
});

test('NOMOS-STUDIO-PHOTO-027 follows smoothly within each layer and settles without a sudden stop',()=>{
 const base={x:755246,y:6640220,scale:1136},at=filmTrack(base,timeline);
 const {fps}=photoFilm;
 // At fixed magnification the distance determines the mean speed. Bound
 // peaks and acceleration relative to each leg, including starts and stops.
 for(const cue of timeline.cues.filter(c=>c.points)){
  const first=cue.start+cue.duration;
  for(const [start,end] of [[first+.25,first+2.5],[first+4.25,first+6.5],[first+7.75,first+10.25]]){
   const speeds=[];
   for(let i=start*fps;i<end*fps;i++){
    const a=at(i/fps).camera,b=at((i+1)/fps).camera;
    speeds.push(Math.hypot(a.x-b.x,a.y-b.y)/a.scale);
   }
   const mean=speeds.reduce((a,b)=>a+b,0)/speeds.length;
   assert.ok(mean>0&&Math.max(...speeds)<mean*1.38);
   assert.ok(speeds[0]<.02&&speeds.at(-1)<.02);
   assert.ok(speeds.every((v,i)=>!i||Math.abs(v-speeds[i-1])<mean*.07));
  }
 }
 assert.equal(at(timeline.restoreStart).camera,base);
 assert.notDeepEqual(at(11.5).camera,at(13).camera);
 const replay=filmTrack(base,timeline);
 for(const t of [87.4,12,103,23,16.5])assert.deepEqual(at(t),replay(t));
});

test('NOMOS-STUDIO-PHOTO-027 uses a shallow symmetric pullback only in transit between stops',()=>{
 const base={x:755246,y:6640220,scale:1136},regional={...base,scale:2200};
 const sites=[...points,{name:'远点',lon:-9.1,lat:38.7}];
 const tour=filmTimeline(Object.fromEntries(chapters.map(stage=>[stage,sites])));
 const at=filmTrack(base,tour,regional,1_200_000);
 for(const cue of tour.cues.filter(c=>c.points)){
  const overview=cue.stage==='diplomacy'?regional:base;
  const start=cue.start+cue.duration,back=start+sites.length*4-.25;
  let previous=overview.scale;
  for(let i=start*format.fps;i<=(back+2.5)*format.fps;i++){
   const t=i/format.fps,scale=at(t).camera.scale;
   if(t<start+2.5)assert.ok(scale<=previous);
   else if(t<=back){
    const phase=(t-start)%4;
    if(phase<=.25||phase>=2.5)assert.equal(scale,overview.scale/5);
    else{
     assert.ok(scale>overview.scale/5&&scale<=overview.scale/4.7);
     assert.ok(phase<1.375?scale>=previous:scale<=previous+1e-9);
    }
   }
   else assert.ok(scale>=previous&&scale<=overview.scale);
   previous=scale;
  }
  assert.equal(previous,overview.scale);
  const near=at(start+5.375).camera.scale,far=at(start+9.375).camera.scale;
  assert.ok(near>overview.scale/5&&near<far);
  // At 60 fps the peak falls halfway between frames 67 and 68.
  assert.ok(overview.scale/far>=4.7&&overview.scale/far<4.7001);
  assert.ok(Math.abs(at(start+9).camera.scale-at(start+9.75).camera.scale)<1e-9);
  assert.notEqual(at(start+9).camera.x,at(start+10.5).camera.x);
 }
});

test('NOMOS-STUDIO-PHOTO-063 introduces an off-screen event and frames its true location independently of adjacent stops',async()=>{
 const {markerLayout}=await loadTs('../../b-code-拍照模式/viewer/photo-video.ts');
 const {GlobeCamera,DEG,lonLatToMercator}=await loadTs('../../../2026-052-NomosCore/b-code-图引擎/src/globe.ts');
 const base={...lonLatToMercator(2.35*DEG,48.85*DEG),scale:1500};
 const paris={...points[0],lon:2.35,lat:48.85},madrid={...points[1],lon:-3.71,lat:40.42};
 const tour=filmTimeline(Object.fromEntries(chapters.map(k=>[k,[paris,madrid]])));
 const at=filmTrack(base,tour),globe=new GlobeCamera();
 globe.pitch=0;
 const ctx={save(){},restore(){},measureText(){return {width:600}}};
 function marker(t){
  const shot=at(t);
  globe.syncFromMercator(shot.camera);
  return markerLayout(ctx,frameAt(t,tour),globe,globe.frame(format.width,format.height));
 }
 const early=marker(12.2);
 assert.ok(early&&!early.onMap&&early.opacity>.99);
 assert.ok(early.p.y>format.height);
 assert.ok(early.p.x+early.left>filmMapLeft&&early.p.x+early.left+early.width<format.width);
 const held=marker(14.7);
 assert.ok(held.onMap);
 assert.ok(Math.abs(held.p.x-(format.width+filmMapLeft)/2)<2);
 assert.ok(Math.abs(held.p.y-format.height*.55)<2);
 assert.ok(Math.abs(held.left+held.p.x-early.left-early.p.x)<.01);
 const other=filmTimeline(Object.fromEntries(chapters.map(k=>[k,[points[0],madrid]])));
 const alternate=filmTrack(base,other)(14.7).camera;
 for(const axis of ['x','y','scale'])assert.ok(Math.abs(alternate[axis]-at(14.7).camera[axis])<1e-6);
 const longParis={...paris,detail:'字'.repeat(60)};
 const longTour=filmTimeline(Object.fromEntries(chapters.map(k=>[k,[longParis,madrid]])));
 const wrapCtx={save(){},restore(){},measureText:s=>({width:Array.from(s).length*29})};
 globe.syncFromMercator(filmTrack(base,longTour)(8.2).camera);
 const wrapped=markerLayout(wrapCtx,frameAt(8.2,longTour),globe,globe.frame(format.width,format.height));
 assert.ok(wrapped.detailLines.length>=2);
 assert.ok(wrapped.height>164);
 const {wrapTextLines,drawCountryIntro}=await loadTs('../../b-code-拍照模式/viewer/photo-video.ts');
 const lines=wrapTextLines({measureText:s=>({width:Array.from(s).length*36})},'字'.repeat(22)+'，'+'文'.repeat(20),800);
 assert.deepEqual(lines,['字'.repeat(22)+'，','文'.repeat(20)]);
 const introTexts=[];
 const introCtx=new Proxy({measureText:s=>({width:Array.from(s).length*29}),fillText(text){introTexts.push(text);}},{get:(t,k)=>t[k]??(()=>{})});
 drawCountryIntro(introCtx,{name:'波旁联合王国',nativeName:'Royaume-Uni des Bourbons',stripes:['#ffffff'],introduction:['字'.repeat(30)+'。'],chapters:{},markers:{},rivers:[]});
 assert.ok(introTexts.length>=4);
});

test('NOMOS-STUDIO-PHOTO-063 interpolates each world label once and preserves both sampled layouts',async()=>{
 const {mixStamps}=await loadTs('../../b-code-拍照模式/viewer/photo-video.ts');
 const a=[{x:1,y:2,alpha:1},{x:3,y:4,alpha:.8}];
 const b=[{x:3,y:4,alpha:.8},{x:4,y:4,alpha:1}];
 const ref=structuredClone([a,b]);
 assert.deepEqual(mixStamps(a,b,0),a);
 assert.deepEqual(mixStamps(a,b,1),b);
 for(let frame=0;frame<=15;frame++){
  const stamps=mixStamps(a,b,frame/15);
  const opacity=x=>stamps.find(s=>s.x===x)?.alpha??0;
  assert.ok(Math.abs(opacity(3)-.8)<1e-9);
  assert.ok(Math.abs(opacity(1)+opacity(4)-1)<1e-9);
  if(frame>0&&frame<15)assert.equal(stamps.length,3);
  stamps[0].alpha=0;
 }
 assert.deepEqual([a,b],ref);
});

test('NOMOS-STUDIO-PHOTO-064 sizes the zoom from the final area for both domestic and diplomatic stops',async()=>{
 const {markerZoom}=await loadTs('../../b-code-拍照模式/contracts/photo-video.ts');
 const base={x:755246,y:6640220,scale:1136},regional={...base,scale:3200};
 for(const [area,expected] of [[100,1.535],[1e4,1.85],[4e4,2.2],[25e4,3.25],[1e6,5],[1_202_120,5],[16e6,5]]){
  assert.ok(Math.abs(markerZoom(area,base)-expected)<1e-9);
  const at=filmTrack(base,timeline,regional,area);
  for(const cue of timeline.cues.filter(c=>c.points)){
   const overview=cue.stage==='diplomacy'?regional:base;
   const start=cue.start+cue.duration;
   assert.equal(at(start+.25).camera,overview);
   for(const t of [start+3,start+7]){
    assert.ok(Math.abs(overview.scale/at(t).camera.scale-expected)<1e-9);
   }
   const mid=overview.scale/at(start+5.375).camera.scale;
   assert.ok(mid>=expected*.94&&mid<expected);
  }
 }
 const tiny={...base,scale:4};
 for(const missing of [undefined,0,-1,NaN,Infinity]){
  assert.ok(markerZoom(missing,tiny)>=1.5&&markerZoom(missing,tiny)<1.52);
 }
 assert.ok(markerZoom(undefined,tiny)<markerZoom(undefined,base));
});

test('NOMOS-STUDIO-PHOTO-063 magnifies stops and limits layer emphasis to the current chapter',async()=>{
 const {chapterBlend}=await loadTs('../../b-code-拍照模式/contracts/photo-video.ts');
 const base=Object.freeze({x:755246,y:6640220,scale:1136}),at=filmTrack(base,timeline,base,1_202_120);
 for(const cue of timeline.cues.filter(c=>c.points)){
  for(let i=0;i<cue.points.length;i++){
   const zoom=base.scale/at(cue.start+cue.duration+4*i+3).camera.scale;
   assert.ok(Math.abs(zoom-5)<1e-6);
  }
 }
 const saved=Object.freeze({height:1,water:1,landscape:1,borders:.5,population:1,ethnicity:1,economy:1,cities:.5,regionFill:1});
 for(const stage of chapters){
  const layer=({terrain:'height',divisions:'borders',diplomacy:'regionFill'})[stage]??stage;
  if(stage==='water'){
   assert.equal(chapterBlend({...saved,water:.72},stage).water,.72);
  }else assert.ok(chapterBlend(saved,stage)[layer]>saved[layer]);
  assert.equal(chapterBlend({...saved,[layer]:0},stage)[layer],0);
 }
 assert.equal(chapterBlend(saved,'complete'),saved);
 assert.equal(chapterBlend(saved,'polity'),saved);
 assert.equal(chapterBlend(saved,'population').economy,1);
 assert.equal(chapterBlend(saved,'economy').population,1);
});

test('NOMOS-STUDIO-PHOTO-028 returns to the full country before every wipe and waits for the next marker',()=>{
 const base={x:755246,y:6640220,scale:1136};
 for(const tour of [timeline,filmTimeline({...markers,water:[...points,{name:'波恩',lon:7.1,lat:50.73}]})]){
  const at=filmTrack(base,tour);
  const cues=tour.cues.filter(c=>c.mode==='explain'||c.mode==='restore');
  for(const [i,cue] of cues.entries()){
   const {start,duration}=cue;
   if(i){
    assert.ok(at(start-2.5).camera.scale<base.scale);
    assert.equal(frameAt(start-.25,tour).stage,cues[i-1].stage);
    assert.equal(frameAt(start-.25,tour).focus,undefined);
   }
   for(let j=-15;j<=duration*60;j++){
    const time=start+j/60;
    assert.equal(at(time).camera,base);
    if(j>=0&&j<duration*60)assert.equal(frameAt(time,tour).focus,undefined);
   }
   if(cue.points)assert.ok(at(start+duration+2.5).camera.scale<base.scale);
  }
 }
});

test('NOMOS-STUDIO-PHOTO-027 takes the short arc and keeps markers clear of the two cards',async()=>{
 const {GlobeCamera,DEG,lonLatToMercator}=await loadTs('../../../2026-052-NomosCore/b-code-图引擎/src/globe.ts');
 const base={...lonLatToMercator(179*DEG,0),scale:950};
 const pair=[{name:'东',lon:179,lat:2},{name:'西',lon:-179,lat:-2}];
 const tour=filmTimeline(Object.fromEntries(chapters.map(k=>[k,pair])));
 const at=filmTrack(base,tour),globe=new GlobeCamera();
 globe.pitch=0;
 let held=0;
 for(let i=0;i<tour.duration*60;i++){
  const t=i/60,{camera}=at(t),{focus}=frameAt(t,tour);
  assert.ok(Math.abs(camera.x-base.x)<1000000);
  if(!focus?.hold)continue;
  globe.syncFromMercator(camera);
  const {x,y,visible}=globe.projectLonLat(focus.point.lon*DEG,focus.point.lat*DEG,globe.frame(2560,1440));
  assert.ok(visible&&Math.abs(x-(format.width+filmMapLeft)/2)<2&&Math.abs(y-format.height*.55)<2);
  held++;
 }
 assert.equal(held,chapters.length*2*75);
});

test('NOMOS-STUDIO-PHOTO-024 enforces each caption minimum on creation, revision and old drafts',()=>{
 assert.ok(Array.isArray(filmTool.inputSchema.properties.lines.oneOf));
 let draft={diplomacy,ethnicity,lines:{}};
 for(const stage of rounds){
  const min=stage==='complete'?50:100,max=maxChars(stage),maxSegs=stage==='complete'?5:12;
  for(const edited of [false,true]){
   const help=writingHelp(stage,edited);
   assert.ok(help.includes(`${min} 至 ${max} 字`));
   assert.ok(help.includes('自动换行'));
  }
  const args={stage,markers:markers[stage],nativeName:'Demo',flag:'it',notes:'底稿'.repeat(60),...(stage==='water'?riverData:{})};
  const short=('𠀀'.repeat(min-2)+'　 。').match(/.{1,15}/gu);
  const rejectShort=()=>assert.throws(()=>fillRound(draft,{...args,lines:short}),/还差 1 字/);
  rejectShort();
  assert.throws(()=>fillRound(draft,{...args,lines:Array(maxSegs+1).fill('字'.repeat(12))}),/段/);
  assert.throws(()=>fillRound(draft,{...args,lines:'字'.repeat(max+1)}),/最多/);
  const full=fillRound(draft,{...args,lines:'整'.repeat(min+4)+'，'+'段'.repeat(10)+'。'});
  assert.deepEqual(full.lines[stage],['整'.repeat(min+4)+'，'+'段'.repeat(10)+'。']);
  const lines=[...short];
  lines[lines.length-1]+='！';
  draft=fillRound(draft,{...args,lines});
  rejectShort();
  assert.deepEqual(draft.lines[stage],lines);
 }
 for(const stage of rounds){
  const old={...draft,lines:{...draft.lines,[stage]:['旧稿']}};
  assert.equal(nextRound(old),stage);
  assert.throws(()=>makeProfile('示例国',old),/还需填写/);
  assert.equal(nextRound(fillRound(old,{stage,lines:captions(stage)})),undefined);
 }
});

test('NOMOS-STUDIO-PHOTO-022 grounds every chapter in the selected country and keeps notes off screen',()=>{
 assert.match(writingContext(true),/第三人称.*setting/);
 assert.match(writingContext(false),/勿虚构/);
 assert.equal(authorNote('  首都设在河口。 '),'首都设在河口。');
 assert.throws(()=>authorNote('字'.repeat(4001)));
 for(const key of rounds)assert.notEqual(writingHelp(key,true),writingHelp(key,false));
 assert.match(writingHelp('economy',true),/GDP × 经济场积分占比/);
 assert.doesNotMatch(writingHelp('economy',false),/economyShares/);
 assert.match(writingHelp('cities',true),/估算城市 GDP/);
 const script=fillRound({lines:{}},{stage:'complete',lines:captions('complete'),nativeName:'Demo',flag:'de',notes:'仅底稿'});
 assert.ok(!JSON.stringify(script).includes('仅底稿'));
});

test('NOMOS-STUDIO-PHOTO-042 separates overseas footprints while retaining their administrative source',async t=>{
 const {resolvePhotoSubject,listCountryPhotos}=await loadTs('../../b-code-拍照模式/host/country-photo.ts');
 const origin='http://localhost',signal=new AbortController().signal;
 const countryCodes={NLD:'Netherlands',XBO:'XBO',BEL:'Belgium',LUX:'Luxembourg'};
 const territories={XBO:{source:'NLD',parent:'NLD',name:'荷属博奈尔'}};
 const seen=[];
 t.mock.method(globalThis,'fetch',async url=>{
  const code=url.split('/').at(-1);
  if(code==='codes')return Response.json({countryCodes,territories});
  seen.push(code);
  const x=code==='XBO'?-80:4;
  return Response.json({rings:[[[x,1],[x+1,2],[x,3],[x,1]]]});
 });
 const list=await listCountryPhotos(origin,signal);
 assert.deepEqual(list.find(v=>v.iso==='XBO'),{iso:'XBO',id:'XBO',parent:'NLD',name:'荷属博奈尔'});
 const country='photo-'+'a'.repeat(32),customCountries=[{id:country,name:'低地联合国'}];
 const edits=['NLD','BEL','LUX'].map(source=>({source,destination:country,level:0}));
 const union=await resolvePhotoSubject({origin,signal,country,edits,customCountries});
 assert.deepEqual(seen,['NLD','BEL','LUX']);
 assert.equal(union.baseRings,3);
 assert.equal(union.bounds[0],4);
 const island=await resolvePhotoSubject({origin,signal,country:'XBO'});
 assert.equal(island.name,'荷属博奈尔');
 assert.equal(island.parent,'NLD');
 assert.deepEqual(island.baseIsos,['XBO','NLD']);
 assert.equal(island.baseRings,1);
 assert.equal(island.bounds[0],-80);
 assert.match(writingContext(false,island.parent),/NLD.*行政中心/);
});

test('NOMOS-STUDIO-PHOTO-041 NOMOS-STUDIO-PHOTO-050 packages both covers with each completed video',async()=>{
 const {filmPath,packageFilm}=await loadTs('../../b-code-拍照模式/host/film-package.ts');
 const base=await mkdtemp(join(scratchDirectory(),'nomos-bundle-'));
 try{
  const library=join(base,'library'),signal=new AbortController().signal;
  const draft={name:'低地/联合国',script:{nativeName:'Demo',lines:{complete:['简介']},markers}};
  const music={file:join(base,'test.audio'),track:'曲目.mp3',start:0};
  await writeFile(music.file,'music');
  for(const stage of rounds)await writeFile(join(base,stage+'.jpg'),stage);
  // Use a tiny opaque test map. The snapshot is intentionally wider than the safe crop.
  await writeFile(join(base,'complete.jpg'),Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64'));
  const scene={profile:{name:'低地联合国',nativeName:'Demo',stripes:['#18355b','#f5c44b','#b43138'],vertical:true},
   rings:[[[0,0],[3000000,0],[3000000,500000],[0,500000]]]};
  const save=encode=>packageFilm(draft,base,music,scene,signal,encode,library);
  const render=(dir,name)=>writeFile(join(dir,name),'video');
  const output=await save(render);
  const expectedName='[架空国家]低地／联合国（Demo）';
  assert.equal(output,`${expectedName}/${expectedName}.mp4`);
  scene.profile.name='一个有很长名字的架空联邦';
  assert.equal(await save(render),output);
  const file=filmPath(output,library);
  assert.equal(await readFile(file,'utf8'),'video');
  for(const [name,width] of [[`${expectedName}.jpg`,1920],[`${expectedName}-4x3.jpg`,1440]]){
   const jpeg=await readFile(join(file,'..',name));
   assert.equal(jpeg.readUInt16BE(),0xffd8);
   const sof=jpeg.indexOf(Buffer.from([0xff,0xc0]));
   assert.ok(sof>0);
   assert.equal(jpeg.readUInt16BE(sof+5),1080);
   assert.equal(jpeg.readUInt16BE(sof+7),width);
  }
  assert.equal((await readdir(join(file,'..','参考图'))).length,10);
  assert.equal(await readFile(join(file,'..','配乐.mp3'),'utf8'),'music');
  assert.equal(JSON.parse(await readFile(join(file,'..','draft.json'),'utf8')).output,output);
  const info=JSON.parse(await readFile(join(file,'..','video-info.json'),'utf8'));
  assert.equal(info.schemaVersion,1);
  assert.equal(info.kind,'country-intro');
  assert.equal('coverPath' in info,false);
  assert.equal(info.partition,'知识');
  assert.equal(info.declaration,'');
  assert.equal(info.title,expectedName);
  assert.match(info.description,/简介.*Nomos Studio.*《曲目》/s);
  assert.ok(info.tags.includes('Nomos'));
  const {countryVideoInfo}=await loadTs('../../b-code-拍照模式/host/film-package.ts');
  const editedInfo=countryVideoInfo({...draft,edited:true,setting:'架空历史总述'},{track:'国家音乐/西班牙-卡门序曲.mp3'});
  assert.equal(editedInfo.schemaVersion,1);
  assert.equal(editedInfo.kind,'country-intro');
  assert.equal(editedInfo.partition,'游戏');
  assert.equal(editedInfo.declaration,'含虚构演绎内容');
  assert.equal(editedInfo.title,expectedName);
  assert.match(editedInfo.description,/虚构推演.*《卡门序曲》/s);
  const {historyVideoInfo}=await loadTs('../../b-code-历史地图/host/export-history.ts');
  const histPayload={title:'美国西进运动',startDate:'1783-01-01',endDate:'1853-01-01',duration:60,fps:60,resolution:[1920,1080],viewBounds:[0,0,1,1],regionCountry:'美国',events:[{id:'ev1',title:'路易斯安那购地',date:'1803-04-30',lon:-90,lat:30,source:'x'}]};
  const histInfo=historyVideoInfo(histPayload,'music/主题曲.mp3',{eventId:'ev1',seconds:10});
  assert.equal(histInfo.schemaVersion,1);
  assert.equal(histInfo.kind,'history-feature');
  assert.equal(histInfo.title,'美国西进运动｜路易斯安那购地');
  assert.equal(histInfo.partition,'知识');
  assert.ok(histInfo.tags.includes('美国'));
  assert.match(histInfo.description,/1783-01-01—1853-01-01.*《主题曲》/s);
  const histFull=historyVideoInfo(histPayload,'music/主题曲.mp3');
  assert.equal(histFull.schemaVersion,1);
  assert.equal(histFull.kind,'history-feature');
  assert.equal(histFull.title,'[正片]美国西进运动');
  await assert.rejects(save(async()=>{throw Error('cancelled')}),/cancelled/);
  await writeFile(join(base,'complete.jpg'),'bad image');
  await assert.rejects(save(render));
  assert.equal((await readdir(library)).length,1);
  assert.ok(filmPath('country-DEU-4fe3bcdd-0f89-43d6-8aac-e19a672ff407.mp4'));
  for(const bad of ['../'+output,output.replace('/','\\'),output.replace(/\.mp4$/,'draft.json')])assert.equal(filmPath(bad),undefined);
 }finally{await rm(base,{recursive:true,force:true});}
});

test('NOMOS-STUDIO-PHOTO-040 guides the history of the mapped country and revises only its introduction',async()=>{
 const real=writingHelp('complete',false),edited=writingHelp('complete',true);
 for(const help of [real,edited,filmTool.description,filmTool.inputSchema.properties.lines.description]){
  assert.match(help,/国家形成与版图演变/);
 }
 assert.match(real,/联网核实.*notes.*2000 年底图/);
 assert.match(edited,/setting.*最终疆界.*史实、设定和推演/);
 const readme=await readFile(new URL('../../README.md',import.meta.url),'utf8');
 const sample=JSON.parse(readme.match(/`(\{"action":"fill",[^\n`]*"stage":"complete"[^\n`]*\})`/)[1]);
 const draft={diplomacy,ethnicity,nativeName:sample.nativeName,flag:sample.flag,lines:Object.fromEntries(rounds.map(k=>[k,captions(k)])),markers,...riverData};
 const updated=fillRound(draft,{stage:sample.stage,lines:sample.lines,notes:sample.notes});
 assert.deepEqual(updated,{...draft,lines:{...draft.lines,complete:sample.lines}});
 assert.deepEqual(makeProfile('德国',updated).introduction,sample.lines);
});

test('NOMOS-STUDIO-PHOTO-032 ranks the eight longest domestic reaches, preserving flags and old captions',()=>{
 const old={diplomacy,ethnicity,nativeName:'Demo',flag:'de',lines:Object.fromEntries(rounds.map(k=>[k,captions(k)])),markers};
 assert.equal(nextRound(old),'water');
 assert.throws(()=>makeProfile('示例国',old),/water/);
 const stage='water',source=riverData.riverSource;
 const reversed=[...riverData.rivers,{name:'短河',km:1,international:true}].reverse();
 const draft=fillRound(old,{stage,rivers:reversed,riverSource:source});
 assert.equal(nextRound(draft),undefined);
 assert.deepEqual(draft.markers,old.markers);
 assert.deepEqual(draft.lines,old.lines);
 assert.equal(draft.riverSource,source);
 const edited=fillRound(draft,{stage,markers:points.slice().reverse()});
 const profile=makeProfile('示例国',edited);
 assert.deepEqual(profile.rivers,riverData.rivers);
 assert.ok(!('riverSource' in profile));
 assert.deepEqual(fillRound(edited,{stage,lines:captions(stage,'河')}).rivers,profile.rivers);
 const island=fillRound(old,{stage,rivers:[],riverSource:'无常年河流'});
 assert.deepEqual(makeProfile('示例国',island).rivers,[]);
 for(const invalid of [null,undefined,[riverData.rivers[0],riverData.rivers[0]],
  ...[{name:' '},{km:0},{km:Infinity},{km:-1},{km:'100'},{international:'false'},{international:undefined}].map(r=>[{...riverData.rivers[0],...r}])]){
  assert.throws(()=>fillRound(draft,{stage,rivers:invalid,riverSource:source}));
 }
 assert.throws(()=>fillRound(draft,{stage,rivers:[]}),/riverSource/);
 assert.throws(()=>fillRound(draft,{stage:'landscape',...riverData}),/水文轮/);
});

test('NOMOS-STUDIO-PHOTO-032 separates discharge, rainfall, cultural names and within-border lengths',()=>{
 for(const edited of [true,false]){
  const help=writingHelp('water',edited);
  for(const word of ['世界名河','母亲河','多年平均流量','多雨','少雨','年降水量','毫米','沿国界','境内河长前八','riverSource','international'])assert.ok(help.includes(word));
 }
 assert.deepEqual(filmTool.inputSchema.properties.rivers.items.required,['name','km','international']);
 assert.match(writingHelp('water',true),/最终疆界/);
});

test('NOMOS-STUDIO-PHOTO-031 keeps the landscape round after water and requests verified sites',()=>{
 assert.equal(chapters.indexOf('landscape'),chapters.indexOf('water')+1);
 for(const edited of [true,false]){
  const help=writingHelp('landscape',edited);
  for(const word of ['气候带','亚热带','landscapeShares','特色景观','自然保护区','世界自然遗产','世界文化遗产','最终疆界','标注'])assert.ok(help.includes(word));
 }
 assert.doesNotMatch(writingHelp('water',false),/landscapeShares/);
});

test('NOMOS-STUDIO-PHOTO-031 decodes sparse source blocks without reading the TIFF header as pixels',()=>{
 const data=Buffer.alloc(2048+16384);
 data.writeUInt32LE(0x002a4949);
 data.writeUInt32LE(8,4);
 const tags=[[256,2048],[257,2048],[258,8],[259,1],[277,1],[322,128],[323,128],[324,256],[325,1280]];
 data.writeUInt16LE(tags.length,8);
 tags.forEach(([tag,value],i)=>{
  const pos=10+i*12;
  data.writeUInt16LE(tag,pos);
  data.writeUInt16LE(tag===324?4:3,pos+2);
  data.writeUInt32LE(tag>=324?256:1,pos+4);
  data.writeUInt32LE(value,pos+8);
 });
 data.writeUInt32LE(2048,256+17*4);
 data.writeUInt16LE(16384,1280+17*2);
 data.fill(5,2048);
 const pixels=decodeLandscape(data);
 assert.equal(pixels[0],0);
 assert.equal(pixels[128*2048+128],5);
 assert.equal(pixels[255*2048+255],5);
 assert.equal(pixels[256*2048+255],0);
 assert.throws(()=>decodeLandscape(data.subarray(0,3000)),/不完整/);
});

test('NOMOS-STUDIO-PHOTO-031 weighs land cover by area across source tiles and excludes clouds',async()=>{
 const signal=new AbortController().signal;
 const sample=(rows,load)=>measureLandscape(new Map(rows),load,signal);
 const calls=[];
 const shares=await sample([[8192,[2043,2053]],[2730,[2043,2053]]],async(row,col)=>{
  calls.push([row,col]);
  return new Uint8Array(2048*2048).fill(row===1?2:5);
 });
 assert.deepEqual(calls,[[1,0],[1,1],[4,0],[4,1]]);
 assert.deepEqual(shares,[{name:'农田',percent:66.7},{name:'林地',percent:33.3}]);
 const pixels=new Uint8Array(2048*2048);
 for(let i=0;i<40;i++)pixels[i]=[1,2,4,5,7,8,9,11][i%8];
 pixels[40]=10;
 const all=await sample([[8192,[0,42]]],async()=>pixels);
 assert.equal(all.length,8);
 assert.ok(all.every(s=>s.percent===12.5));
 await assert.rejects(sample([[8192,[0,43]]],async()=>pixels),/样本不足/);
 await assert.rejects(sample([[8192,[0,8]]],async()=>pixels),/样本不足/);
 await assert.rejects(measureLandscape(new Map([[8192,[0,42]]]),async()=>pixels,AbortSignal.abort()),/abort/i);
});

test('NOMOS-STUDIO-PHOTO-057 ranks the final spherical footprint and excludes the real subject from comparison',async()=>{
 const {gridAreaKm2}=await loadTs('../../b-code-拍照模式/host/film-grid.ts');
 const rows=new Map([[8192,[1,10001]],[2048,[2,7,10,20]]]);
 const equator=gridAreaKm2(new Map([[8192,[0,1]]]));
 const polar=gridAreaKm2(new Map([[2048,[0,1]]]));
 assert.ok(equator>1.49&&equator<1.50&&polar<equator*.4);
 assert.equal(rankArea(new Map()),undefined);
 const fictional=rankArea(rows);
 assert.ok(Math.abs(fictional.areaKm2-(10000*equator+15*polar))<1e-8);
 const {peers}=JSON.parse(await readFile(new URL('../../b-code-拍照模式/host/area-peers.json',import.meta.url),'utf8'));
 assert.equal(new Set(peers.map(p=>p.subjectId)).size,peers.length);
 assert.ok(peers.length>=185&&!peers.some(p=>['XHI','XAK','ATA'].includes(p.iso)));
 assert.equal(fictional.sample,peers.length+1);
 assert.equal(fictional.rank,peers.filter(p=>p.areaKm2>fictional.areaKm2).length+1);
 const closest=peers.find(p=>p.iso===fictional.comparison.iso);
 const real=rankArea(rows,closest.subjectId);
 assert.notEqual(real.comparison.iso,closest.iso);
 assert.equal(real.sample,peers.length);
 assert.equal(real.rank,fictional.rank-Number(closest.areaKm2>fictional.areaKm2));
 assert.equal(rankArea(new Map([[8192,[0,32768]]])).rank<fictional.rank,true);
 assert.match(writingHelp('terrain',true),/nationalArea.*最终选区/);
});

test('NOMOS-STUDIO-PHOTO-057 shows territory, world rank and comparison above the terrain pie',async()=>{
 const {drawNationalArea}=await loadTs('../../b-code-拍照模式/viewer/photo-video.ts');
 const texts=[];
 drawNationalArea({fillRect(){},fillText(...args){texts.push(args);}},
  {areaKm2:70775.229,rank:118,sample:193,comparison:{name:'参照国',areaKm2:71200.13}});
 assert.deepEqual(texts.filter(t=>t[2]===105).map(t=>t[0]),['70,775','第118名']);
 assert.ok(texts.some(t=>t[0]==='面积约为参照国的99.4%'));
 assert.ok(texts.every(([,x,y])=>x>0&&x<920&&y<178));
});

test('NOMOS-STUDIO-PHOTO-029 keeps the terrain commentary aligned with the area chart',()=>{
 for(const edited of [true,false]){
  const help=writingHelp('terrain',edited);
  for(const word of ['terrainShares','最大平原','最高峰','海拔','特色地貌','特有','标注','最终国界'])assert.ok(help.includes(word));
 }
 assert.equal(terrainKind(499,99),'平原');
 assert.equal(terrainKind(500,99),'高原');
 assert.equal(terrainKind(500,100),'丘陵');
 assert.equal(terrainKind(50,300),'山地');
 const shares=areaPercentages({平原:2,丘陵:1,山地:0,高原:4});
 assert.deepEqual(shares.map(s=>s.name),['高原','平原','丘陵','山地']);
 assert.deepEqual(shares.map(s=>s.percent),[57.1,28.6,14.3,0]);
 const thirds=areaPercentages({平原:1,丘陵:1,山地:1,高原:0});
 assert.equal(thirds.reduce((sum,s)=>sum+Math.round(s.percent*10),0),1000);
});

test('NOMOS-STUDIO-PHOTO-029 measures only final territory, respecting holes and ordered changes',()=>{
 const point=(i,j)=>[6378137*Math.PI*(i/16384-1),6378137*Math.asinh(Math.tan((8192-j)*Math.PI/16384))];
 const box=(l,r)=>[point(l,8192),point(r,8192),point(r,8193),point(l,8193),point(l,8192)];
 const edit=(destination,...polygon)=>({level:1,destination,geometry:[polygon]});
 const photoEdits=[edit('A',box(254,263),box(260,261)),edit('B',box(252,257)),edit('A',box(254,255))];
 const rows=selectionRows({subjectId:'A',rings:[box(250,256),box(254,263)],baseRings:1,photoEdits});
 assert.deepEqual(rows.get(8192),[250,252,254,255,257,260,261,263]);
 assert.equal(rankArea(rows).areaKm2,rankArea(new Map([[8192,[0,8]]])).areaKm2);
 assert.deepEqual(selectionRows({subjectId:'A',rings:[box(250,256)],baseRings:0,photoEdits}).get(8192),[254,255,257,260,261,263]);
});

test('NOMOS-STUDIO-PHOTO-029 weights by latitude and reads relief across tiles and the date line',async()=>{
 const signal=new AbortController().signal;
 const file={async read(values,_,bytes,offset){
  const id=offset/bytes,band=Math.floor(id/128),col=id%128;
  values.fill(band===10?900:0);
  if(col===1||col===127)values.fill(350);
  return {bytesRead:bytes};
 }};
 const sample=rows=>measureTerrain(file,new Map(rows),signal);
 const weighted=await sample([[8192,[0,10]],[2730,[0,10]]]);
 assert.deepEqual(weighted.map(s=>s.percent),[66.7,33.3,0,0]);
 assert.deepEqual(weighted.slice(0,2).map(s=>s.name),['平原','高原']);
 for(const xs of [[250,262],[0,6,32762,32768]]){
  const edge=await sample([[8192,xs]]);
  assert.deepEqual(edge[0],{name:'山地',percent:66.7});
 }
 await assert.rejects(sample([[8192,[0,8]]]),/样本不足/);
 await assert.rejects(measureTerrain({async read(values,_,bytes){values.fill(NaN);return {bytesRead:bytes};}},
  new Map([[8192,[0,10]]]),signal),/样本不足/);
 await assert.rejects(measureTerrain(file,new Map([[8192,[0,10]]]),AbortSignal.abort()),/abort/i);
});

test('NOMOS-STUDIO-PHOTO-022 integrates final ownership across native tiles, holes and repeated edits',async()=>{
 const point=(i,j)=>[6378137*Math.PI*(i/16384-1),6378137*Math.asinh(Math.tan((8192-j)*Math.PI/16384))];
 const box=(l,t,r,b)=>[point(l,t),point(r,t),point(r,b),point(l,b),point(l,t)];
 const origin=gridRows([box(254,0,258,1),box(254,8192,258,8193)]);
 const rows=gridRows([box(254,8192,258,8193),box(255,8192,257,8193)]);
 assert.deepEqual(rows.get(8192),[254,255,257,258]);
 const file={async read(values,_,bytes,offset){
  const tile=offset/bytes;
  assert.ok([0,1,4096,4097].includes(tile));
  values.fill(0);
  values[254]=1;values[255]=.5;values[0]=.25;values[1]=.75;
  return {bytesRead:bytes};
 }};
 const add={include:true,rows},remove={include:false,rows};
 const signal=new AbortController().signal;
 const a=await integrate(file,origin,false,[add,remove,add],signal);
 const b=await integrate(file,origin,true,[remove],signal);
 assert.ok(Math.abs(a.share-.7/(1+Math.tan(Math.PI/32768)))<1e-10);
 assert.ok(Math.abs(a.share+b.share-1)<1e-10);
 const partial=await integrate({async read(values,_,bytes){values.fill(1);values[254]=NaN;return {bytesRead:bytes};}},origin,false,[add],signal);
 assert.ok(typeof partial.share==='number'&&partial.share>0&&partial.share<1);
 const gap=await integrate({async read(values,_,bytes){values.fill(NaN);return {bytesRead:bytes};}},origin,false,[add],signal);
 assert.equal(gap.share,null);
 assert.equal(await integrate(file,origin,false,[add,remove],signal),undefined);
 assert.deepEqual(await integrate(file,origin,true,[remove,add],signal),{share:1,whole:true});
});

test('NOMOS-STUDIO-PHOTO-021 requests the full map first and one matching layer for each remaining answer',()=>{
 assert.deepEqual(rounds,['complete','terrain','water','landscape','divisions','population','ethnicity','economy','cities','diplomacy']);
 let draft={diplomacy,ethnicity,lines:{}};
 assert.throws(()=>fillRound(draft,{stage:'cities',lines:['跳过']}),/先填写/);
 for(const stage of rounds){
  assert.equal(nextRound(draft),stage);
  assert.throws(()=>makeProfile('示例国',draft),/还需填写/);
  draft=fillRound(draft,{stage,markers:markers[stage],lines:captions(stage),nativeName:'Demo',flag:{stripes:['#884422','#ffffff'],vertical:true},...(stage==='water'?riverData:{})});
 }
 assert.equal(nextRound(draft),undefined);
 const updated=fillRound(draft,{stage:'water',lines:captions('water','河')});
 const profile=makeProfile('示例国',updated);
 assert.deepEqual(profile.introduction,captions('complete'));
 assert.equal(profile.vertical,true);
 assert.deepEqual(profile.chapters.water,captions('water','河'));
 assert.deepEqual(profile.chapters.cities,captions('cities'));
 assert.deepEqual(draft.lines.water,captions('water'));
});

test('NOMOS-STUDIO-PHOTO-021 rejects missing flags, unsafe codes and captions that do not fit',()=>{
 const data={stage:'complete',lines:captions('complete'),flag:'DE',nativeName:'Deutschland'};
 for(const bad of [{lines:[]},{lines:['词'.repeat(18)]},{lines:['文\n字']},
  {nativeName:''},{flag:'../'},{flag:{stripes:[]}},{flag:{stripes:['red']}}]){
  assert.throws(()=>fillRound({lines:{}},{...data,...bad}));
 }
 const first=fillRound({lines:{}},data);
 assert.equal(first.flag,'de');
 assert.equal(nextRound(first),'terrain');
 assert.throws(()=>fillRound(first,{stage:'__proto__',lines:['无效']}));
});

test('NOMOS-STUDIO-PHOTO-024 keeps AI selection and PNG without the sample export controls',async()=>{
 const panel=await readFile(new URL('../../b-code-拍照模式/viewer/panel.html',import.meta.url),'utf8');
 assert.match(panel,/data-film-share/);
 assert.match(panel,/type="submit"/);
 assert.doesNotMatch(panel,/data-film-(export|download|cancel|progress)/);
});

test('NOMOS-STUDIO-PHOTO-017 fits the country on the shared globe throughout the camera move',async()=>{
 const {GlobeCamera,DEG}=await loadTs('../../../2026-052-NomosCore/b-code-图引擎/src/globe.ts');
 const {width,height}=photoFilm;
 for(const [west,south,east,north] of [[653043,5986275,1674432,7373236],[-200000,-10000,200000,10000]]){
  const points=[[west,south],[west,north],[east,north],[east,south]];
  const globe=new GlobeCamera();
  const base=filmCamera([points]);
  const track=filmTrack(base,timeline);
  for(let i=0;i<=3.5*photoFilm.fps;i++){
   const shot=track(i/photoFilm.fps);
   globe.syncFromMercator(shot.camera);
   globe.pitch=shot.pitch*DEG;
   globe.bearing=shot.bearing*DEG;
   const frame=globe.frame(width,height);
   for(const [mx,my] of points){
    const {x,y,visible}=globe.projectMercator(mx,my,frame);
    assert.ok(visible&&x>filmMapLeft&&x<width*.96&&y>height*.04&&y<height*.96);
   }
  }
 }
 assert.throws(()=>filmCamera([]),/球面镜头/);
});

test('NOMOS-STUDIO-PHOTO-069 shares settled exposure only for the same camera and sunlight',async()=>{
 const {meterShot}=await loadTs('../../b-code-拍照模式/contracts/film-lighting.ts');
 const {GlobeCamera}=await loadTs('../../../2026-052-NomosCore/b-code-图引擎/src/globe.ts');
 const globe=new GlobeCamera();
 globe.syncFromMercator({x:500000,y:6000000,scale:1500});
 const frame=(sun=22)=>globe.frame(2560,1440,'solar',sun);
 const measured=frame();
 meterShot(measured);
 const subject=frame();
 meterShot(subject,measured);
 assert.deepEqual(subject,measured);
 const sentinel={...measured,exposure:7,starExposure:9};
 meterShot(subject,sentinel);
 assert.deepEqual([subject.exposure,subject.starExposure],[7,9]);
 globe.bearing=.01;
 const moved=frame();
 globe.bearing=measured.bearing;
 for(const next of [moved,frame(90),globe.frame(2560,1440,'studio')]){
  const expected={...next};
  meterShot(expected);
  meterShot(next,sentinel);
  assert.deepEqual(next,expected);
 }
});

test('NOMOS-STUDIO-PHOTO-017 keeps Germany in daylight for the entire orbit',async()=>{
 const {GlobeCamera,DEG,SOLAR_DECLINATION,mercatorToLonLat}=await loadTs('../../../2026-052-NomosCore/b-code-图引擎/src/globe.ts');
 const {width,height}=photoFilm;
 const corners=[[653043,5986275],[1674432,5986275],[1674432,7373236],[653043,7373236]];
 const camera=filmCamera([corners]);
 const sun=filmSunLongitude(corners);
 const daylight=({lon,lat})=>Math.sin(lat)*Math.sin(SOLAR_DECLINATION)
  +Math.cos(lat)*Math.cos(SOLAR_DECLINATION)*Math.cos(lon-sun*DEG);
 const elevations=corners.map(([x,y])=>Math.asin(daylight(mercatorToLonLat(x,y)))/DEG);
 assert.ok(Math.abs(Math.min(...elevations)-filmMinSunElevationDeg)<1e-8);
 const globe=new GlobeCamera();
 const track=filmTrack(camera,timeline);
 for(const t of [0,.8,1.75,2.5,3.5,8,timeline.duration-3.5,timeline.duration-2,timeline.duration-.8,timeline.duration]){
  const shot=track(t);
  globe.syncFromMercator(shot.camera);
  globe.pitch=shot.pitch*DEG;
  globe.bearing=shot.bearing*DEG;
  const frame=globe.frame(width,height,'solar',sun);
  // The minimum elevation applies at the border, not at the moving frame edge.
  for(const y of [0,height/2,height])assert.ok(daylight(globe.unproject(width,y,frame))>0);
  for(const [x,y] of corners){
   const p=globe.projectMercator(x,y,frame);
   assert.ok(p.visible);
   const location=globe.unproject(p.x,p.y,frame);
   assert.ok(location.hit&&daylight(location)>=Math.sin(filmMinSunElevationDeg*DEG)-1e-10);
  }
 }
});

test('NOMOS-STUDIO-PHOTO-023 places the terminator relative to the country, even across the date line',async()=>{
 const {DEG,SOLAR_DECLINATION:d,EARTH_R:r,lonLatToMercator}=await loadTs('../../../2026-052-NomosCore/b-code-图引擎/src/globe.ts');
 function distance(border){
  const sun=filmSunLongitude(border.map(([lon,lat])=>{
   const {x,y}=lonLatToMercator(lon*DEG,lat*DEG);
   return [x,y];
  }));
  assert.ok(sun>=-180&&sun<180);
  return Math.min(...border.map(([lon,lat])=>r/1000*Math.asin(Math.sin(lat*DEG)*Math.sin(d)
   +Math.cos(lat*DEG)*Math.cos(d)*Math.cos((lon-sun)*DEG))));
 }
 assert.equal(filmMinSunElevationDeg,9);
 const targetKm=filmMinSunElevationDeg*DEG*r/1000;
 for(const border of [[[14,50],[14.01,50.01]],[[6,47],[15,55],[15,47]],[[179,5],[-179,7]],
     [[-75,-34],[-63,-33]],[[20,71],[25,70]]]){
  assert.ok(Math.abs(distance(border)-targetKm)<1e-6);
  assert.ok(Math.abs(distance(border.reverse())-targetKm)<1e-6);
 }
 // At 68 S the fixed solar declination only permits 5.5 degrees at noon.
 assert.ok(Math.abs(distance([[20,-68]])-5.5*DEG*r/1000)<.01);
 assert.throws(()=>filmSunLongitude([]),/国境/);
});

test('NOMOS-STUDIO-PHOTO-019 orbits on a curved path, settles before peeling and loops smoothly',()=>{
 const {duration,fps}=photoFilm;
 const base=Object.freeze({x:755246,y:6640220,scale:1136});
 const at=filmTrack(base,timeline);
 const start=at(0),mid=at(1.75);
 assert.deepEqual(start,at(duration));
 assert.equal(start.pitch,10);
 assert.equal(start.bearing,-6);
 assert.equal(start.camera.scale,base.scale*1.055);
 assert.ok(start.camera.scale>mid.camera.scale&&mid.camera.scale>base.scale);
 assert.ok(start.camera.x>mid.camera.x&&mid.camera.x>base.x);
 assert.ok(mid.camera.y<(base.y+start.camera.y)/2-10*base.scale);
 for(const t of [0,3.5,duration-3.5,duration]){
  const a=at(t),b=at(t+(t<30?1:-1)/fps);
  assert.ok(Math.hypot(a.camera.x-b.camera.x,a.camera.y-b.camera.y)<base.scale*.01);
  assert.ok(Math.abs(a.pitch-b.pitch)<.001&&Math.abs(a.bearing-b.bearing)<.001);
 }
 let last=start;
 for(let i=0;i<=3.5*fps;i++){
  const t=i/fps,a=at(t),b=at(duration-t);
  assert.ok(a.pitch<=last.pitch&&a.bearing>=last.bearing&&a.camera.scale<=last.camera.scale);
  if(t>=3.5)assert.deepEqual(a,{camera:base,pitch:0,bearing:0});
  for(const key of ['x','y','scale'])assert.ok(Math.abs(a.camera[key]-b.camera[key])<1e-7);
  assert.ok(Math.abs(a.pitch-b.pitch)<1e-9&&Math.abs(a.bearing-b.bearing)<1e-9);
  last=a;
 }
});

test('NOMOS-STUDIO-PHOTO-019 keeps the slower move clear of the wipes and captions',()=>{
 const {fps,duration}=photoFilm;
 const base={x:755246,y:6640220,scale:1136};
 const at=filmTrack(base,timeline);
 for(let i=0;i<3.5*fps;i++){
  const t=i/fps,shot=at(t),next=at(t+1/fps);
  assert.ok(shot.pitch>0&&shot.pitch-next.pitch<5.4/fps);
  assert.ok(next.bearing-shot.bearing<3.25/fps);
  for(const time of [t,duration-t]){
   const f=filmFrame(time);
   assert.equal(f.stage,'complete');
   assert.equal(f.blend,1);
   assert.equal(f.textOpacity,0);
  }
 }
 assert.equal(filmFrame(3.5).mode,'peel');
 assert.equal(filmFrame(7).mode,'explain');
 assert.equal(filmFrame(timeline.restoreStart).mode,'restore');
 assert.equal(filmFrame(duration-3.5).card,0);
});

test('NOMOS-STUDIO-PHOTO-018 peels political colour first and reserves diplomacy for the explanation',()=>{
 const {fps,duration}=photoFilm;
 const frames=Array.from({length:fps*duration},(_,i)=>filmFrame(i/fps));
 assert.equal(frames.length,7170);
 const changes=frames.filter((f,i)=>f.stage!==frames[i-1]?.stage);
 const order=['complete','polity','cities','economy','ethnicity','population','divisions','landscape','water','terrain','blank'];
 assert.deepEqual(changes.map(f=>f.stage),[...order,...chapters,'complete']);
 for(const [i,f] of changes.entries()){
  if(!i)continue;
  assert.equal(f.previous,changes[i-1].stage);
  assert.equal(f.blend,0);
  assert.equal(f.mode,i<order.length?'peel':i===changes.length-1?'restore':'explain');
 }
 for(let i=0;i<order.length-1;i++){
  const t=(210+21*i)/fps,step=filmFrame(t);
  assert.equal(step.stage,order[i+1]);
  assert.equal(filmFrame(t+.32).blend,1);
  assert.equal(filmFrame(t+.32).textOpacity,1);
  assert.ok(filmFrame(t+.18).blend>0&&filmFrame(t+.18).blend<1);
 }
 for(const {stage:key,start,duration:lead} of timeline.cues.filter(c=>c.points)){
  const f=filmFrame(start+lead+3);
  assert.equal(f.stage,key);assert.equal(f.mode,'explain');
  assert.equal(f.textOpacity,1);assert.equal(f.card,1);assert.equal(f.hudTime,2.45);
  assert.equal(f.focus.hold,true);assert.equal(f.focus.index,0);
 }
 for(const f of [frames[0],frames.at(-1),filmFrame(duration)]){
  assert.equal(f.stage,'complete');assert.equal(f.blend,1);
  assert.equal(f.card,0);assert.equal(f.textOpacity,0);assert.ok(f.hudTime<.25);
 }
 for(let i=0;i<fps*2;i++)assert.ok(Math.abs(frames[i].hudTime-filmFrame(duration-i/fps).hudTime)<1e-6);
});

test('NOMOS-STUDIO-PHOTO-047 separates the global sample from the neighbor palette and requires evidence',async()=>{
 const {parseDiplomacy,diplomaticBars,diplomaticPalette,relationColor}=await loadTs('../../b-code-共享组件/media/contracts/diplomacy.ts');
 const countries=['AAA','BBB','CCC','DDD','EEE','FFF','GGG','HHH','III','JJJ','KKK','LLL'].map(iso=>({iso,name:iso,id:'id'+iso}));
 const map={countries,neighbors:[countries[1],countries[5],countries[11]]};
 const ratings=[94,66,59,18,12,-82,-96,-22,-11,-31,0].map((score,i)=>({iso:countries[i].iso,score}));
 const input={ratings,basis:'government',source:'https://example.org/report',year:2024,metric:'净好感度'};
 const parse=value=>parseDiplomacy({...input,...value},map,false,input.source);
 const chart=parse({});
 const {friendly,unfriendly}=diplomaticBars(chart);
 assert.deepEqual(friendly.map(r=>r.score),[94,66,59,18]);
 assert.deepEqual(unfriendly.map(r=>r.score),[-96,-82,-31,-22]);
 const colors=diplomaticPalette(map,'test',chart);
 assert.deepEqual(colors.idBBB.rgb,relationColor(66));
 assert.deepEqual(colors.idFFF.rgb,relationColor(-82));
 assert.deepEqual(colors.idAAA,colors.idGGG);
 assert.notDeepEqual(colors.idLLL.rgb,relationColor(0));
 assert.notDeepEqual(colors.test,colors.idAAA);
 assert.throws(()=>parse({basis:'fiction'}));
 assert.throws(()=>parse({source:''}));
 assert.throws(()=>parse({ratings:[...ratings,ratings[0]]}));
 assert.throws(()=>parse({ratings:[{iso:'XYZ',score:10}]}));
 assert.throws(()=>parse({ratings:[{iso:'AAA',score:120}]}));
 assert.throws(()=>parseDiplomacy(input,map,true,'架空'));
 assert.deepEqual(diplomaticBars(parse({basis:'unavailable',ratings:[]})),{friendly:[],unfriendly:[]});
 assert.match(writingHelp('diplomacy',false),/美国、中国/);
 assert.match(writingHelp('diplomacy',true),/民众感受/);
 assert.throws(()=>fillRound({lines:{cities:['x']}},{stage:'cities',diplomacy}),/仅用于外交轮/);
});

test('NOMOS-STUDIO-PHOTO-047 checks land, open water, transferred territory and event locations',async()=>{
 const {diplomacyGeography}=await loadTs('../../b-code-拍照模式/host/film-diplomacy.ts');
 const rect=(x1,x2,y1=-50000,y2=50000)=>[[x1,y1],[x2,y1],[x2,y2],[x1,y2],[x1,y1]];
 const units=[['AAA',-100000,0],['BBB',0,100000],['CCC',-395000,-390000],['DDD',-460000,-405000],['EEE',140000,175000]];
 const data={countries:units.map(([id,w,e])=>({id,name:id,neighbors:[],bounds:[w,-50000,e,50000],rings:[rect(w,e)]})),
  countryCodes:Object.fromEntries(units.map(([id])=>[id,id]))};
 data.countryCodes.ZZZ='BBB'; // A later alias must not replace the neighbor's canonical code.
 // Extend the barrier beyond both coasts so the great-circle path cannot skirt it.
 data.countries[1].rings=[rect(0,100000,-90000,90000)];
 data.countries[1].bounds=[0,-90000,100000,90000];
 const scene={subjectId:'AAA',rings:data.countries[0].rings};
 const geo=diplomacyGeography(scene,data),map=geo.discover();
 assert.deepEqual(map.neighbors.map(n=>[n.iso,n.kind]),[['BBB','land'],['CCC','sea']]);
 assert.equal(map.countries.some(c=>c.iso==='ZZZ'),false);
 assert.ok(map.neighbors[1].km>285&&map.neighbors[1].km<=300);
 geo.check(map.neighbors,map);
 assert.throws(()=>geo.check([map.neighbors[0],{lon:-.1,lat:0}],map));
 assert.throws(()=>geo.check([map.neighbors[0],{lon:.1,lat:0}],map));
 const merged=diplomacyGeography({...scene,rings:[...scene.rings,...data.countries[1].rings],
  photoEdits:[{level:0,source:'BBB',destination:'AAA'}]},data).discover();
 assert.equal(merged.countries.some(n=>n.iso==='BBB'),false);
 assert.equal(merged.neighbors.some(n=>n.iso==='EEE'),true);
 const ceded=diplomacyGeography({...scene,photoEdits:[{level:1,destination:'EEE',geometry:[[rect(-30000,0)]]}]},data).discover();
 assert.equal(ceded.neighbors.some(n=>n.iso==='EEE'&&n.kind==='land'),true);
 assert.equal(ceded.neighbors.some(n=>n.iso==='BBB'&&n.kind==='land'),false);
});

test('NOMOS-STUDIO-PHOTO-047 finds opposite shores across the date line, never beyond 300 km',async()=>{
 const {diplomacyGeography}=await loadTs('../../b-code-拍照模式/host/film-diplomacy.ts');
 const x=Math.PI*6378137;
 const coast=(id,w,e)=>({id,name:id,bounds:[w,-5000,e,5000],neighbors:[],
  rings:[[[w,-5000],[w,5000],[e,5000],[e,-5000],[w,-5000]]]});
 const a=coast('AAA',x-20000,x-10000);
 const across=distance=>diplomacyGeography({subjectId:'AAA',rings:a.rings},{
  countryCodes:{AAA:'AAA',BBB:'BBB'},countries:[a,coast('BBB',-x+distance,-x+distance+5000)]
 }).discover().neighbors;
 assert.equal(across(288000)[0].iso,'BBB');
 assert.equal(across(292000).length,0);
});

test('NOMOS-STUDIO-PHOTO-047 returns to the regional overview and retains the ordinary opening pose',()=>{
 const base={x:500000,y:6500000,scale:500},wide={x:400000,y:6500000,scale:1000};
 const at=filmTrack(base,timeline,wide,1_200_000);
 const start=timeline.cues.find(c=>c.stage==='diplomacy'&&c.mode==='explain').start;
 assert.equal(at(start-1/60).camera,base);
 assert.equal(at(start+.5).camera,base);
 assert.equal(at(start+3).camera,wide);
 assert.equal(at(start+3.5).bearing,5);
 assert.equal(filmFrame(start+3.49).focus,undefined);
 assert.equal(filmFrame(start+3.55).focus.index,0);
 assert.equal(at(start+3.5).camera,wide);
 assert.equal(at(start+3.75).camera,wide);
 assert.notDeepEqual(at(start+4.25).camera,wide);
 assert.equal(at(start+6).camera.scale,wide.scale/5);
 for(let i=0;i<=150;i++){
  const t=i/60,shot=at(start+.5+t),back=at(timeline.restoreStart+2.5-t);
  assert.ok(Math.abs(shot.bearing-back.bearing)<1e-8);
  assert.ok(Math.abs(shot.camera.scale-back.camera.scale)<1e-6);
  if(i){
   const prev=at(start+.5+(i-1)/60);
   assert.ok(shot.bearing>=prev.bearing&&shot.bearing-prev.bearing<.07);
   assert.ok(shot.camera.scale>=prev.camera.scale);
  }
 }
 assert.equal(at(timeline.restoreStart-1/60).camera,wide);
 assert.equal(at(timeline.restoreStart).camera,wide);
 assert.equal(at(timeline.restoreStart+2.5).camera,base);
 assert.equal(filmFrame(timeline.restoreStart).previous,'diplomacy');
 assert.equal(filmFrame(start+5).diplomaticShot,true);
 assert.equal(filmFrame(timeline.restoreStart+2).diplomaticShot,true);
 for(let i=0;i<=210;i++){
  const t=timeline.duration-i/60;
  assert.equal(filmFrame(t).diplomaticShot,false);
  assert.equal(filmFrame(t).stage,'complete');
  const end=at(t),opening=at(i/60);
  assert.ok(Math.abs(end.bearing-opening.bearing)<1e-9);
  assert.ok(Math.abs(end.pitch-opening.pitch)<1e-9);
  for(const axis of ['x','y','scale'])assert.ok(Math.abs(end.camera[axis]-opening.camera[axis])<1e-7);
 }
});

test('NOMOS-STUDIO-PHOTO-046 inserts population without overwriting existing rounds or leaking density into other layers',()=>{
 for(const stage of [...rounds,'blank'])assert.equal(filmLayers(stage).population,stage==='population');
 assert.equal(filmLayers('population').borders,true);
 const old={diplomacy,ethnicity,...riverData,lines:Object.fromEntries(rounds.filter(k=>k!=='population').map(k=>[k,captions(k)])),markers:{...markers}};
 delete old.markers.population;
 assert.equal(nextRound(old),'population');
 const answer={stage:'population',lines:captions('population'),markers:points};
 assert.throws(()=>fillRound(old,{...answer,markers:points.slice(0,1)}));
 assert.throws(()=>fillRound(old,{...answer,lines:['人口排名']}));
 const updated=fillRound(old,answer);
 assert.equal(nextRound(updated),undefined);
 assert.deepEqual(updated.lines.divisions,old.lines.divisions);
 assert.deepEqual(updated.markers.ethnicity,old.markers.ethnicity);
});

test('NOMOS-STUDIO-PHOTO-060 ranks unrounded totals and densities across the same map sample',async()=>{
 const {rankPopulation,populationYear}=await loadTs('../../b-code-拍照模式/host/film-population.ts');
 const {peers}=JSON.parse(await readFile(new URL('../../b-code-拍照模式/host/area-peers.json',import.meta.url),'utf8'));
 const samples=peers.filter(p=>p.population>0&&p.areaKm2>0);
 assert.equal(populationYear,2025);
 assert.ok(samples.length>=185);
 const subject=samples.find(p=>p.iso==='BEL');
 const {population,areaKm2,subjectId}=subject;
 const actual=rankPopulation(population,areaKm2,subjectId);
 const fictional=rankPopulation(population,areaKm2);
 assert.equal(actual.sample,samples.length);
 assert.equal(fictional.sample,actual.sample+1);
 assert.notEqual(actual.comparison.iso,subject.iso);
 assert.equal(fictional.comparison.iso,subject.iso);
 assert.equal(actual.rank,fictional.rank);
 assert.equal(actual.densityRank,fictional.densityRank);
 assert.equal(actual.rank,1+samples.filter(p=>p.population>population).length);
 assert.equal(actual.densityRank,1+samples.filter(p=>p.population/p.areaKm2>population/areaKm2).length);
 const smaller=rankPopulation(population-.001,areaKm2);
 assert.ok(smaller.rank>fictional.rank);
 const larger=rankPopulation(population,areaKm2*10);
 assert.equal(larger.rank,fictional.rank);
 assert.ok(larger.densityRank>fictional.densityRank);
 for(const pair of [[0,10],[10,0],[NaN,1],[Infinity,1]])assert.equal(rankPopulation(...pair),undefined);
 assert.match(writingHelp('population',true),/nationalPopulation.*人口世界排名.*densityRank/);
});

test('NOMOS-STUDIO-PHOTO-060 keeps the population summary independent of the provincial top eight',async()=>{
 const {drawNationalPopulation}=await loadTs('../../b-code-拍照模式/viewer/photo-video.ts');
 const p={population:30070116.456,year:2025,density:424.8678,rank:53,densityRank:18,comparison:{name:'参照国',population:30077560}};
 const stats={year:2025,top:Array.from({length:8},(_,i)=>({name:'省'+i,population:800000-i*100000}))};
 for(const [national,regional] of [[p,stats],[p,undefined],[undefined,stats]]){
  const texts=[],bars=[];
  const ctx=new Proxy({
   fillText(s,x,y){texts.push({s,x,y});},
   fillRect(x,y,w,h){if(this.fillStyle==='#36756b'||this.fillStyle==='#ab542c')bars.push({x,y,w,h});}
  },{get:(t,k)=>t[k]??(()=>{})});
  drawNationalPopulation(ctx,national,regional);
  assert.deepEqual(texts.filter(t=>t.y===105).map(t=>t.s),national?['3,007万','第53名','424.9','第18名']:[]);
  assert.equal(bars.length,regional?8:0);
  assert.ok(bars.every((b,i)=>!i||b.x>bars[i-1].x+bars[i-1].w&&b.h<bars[i-1].h));
  assert.ok(!texts.some(t=>/undefined|NaN/.test(t.s)));
 }
});

test('NOMOS-STUDIO-PHOTO-034 ranks population independently of area across tiles and latitudes',async()=>{
 const {integrateDivisions}=await loadTs('../../b-code-拍照模式/host/film-population.ts');
 const units=[null,...Array.from({length:10},(_,i)=>({id:String(i+1),name:'区'+i,iso:'AAA'}))];
 const signal=new AbortController().signal;
 const rows=new Map([[8192,[254,265]],[2048,[254,256]]]);
 const file={async read(data,_,bytes,offset){
  const block=offset/bytes;
  const polar=Math.floor(block/128)===8;
  for(let i=0;i<256;i++){
   const x=(block%128)*256+i;
   const id=polar?1:Math.min(10,1+x-254);
   data[i*2]=id===10?.25:100/id;
   data[i*2+1]=id;
  }
  return {bytesRead:bytes};
 }};
 const result=await integrateDivisions(file,rows,units,2025,signal);
 const {gridPopulation,cellAreaKm2}=await loadTs('../../b-code-拍照模式/host/film-grid.ts');
 assert.equal(await gridPopulation(file,rows,signal),result.population);
 assert.equal(result.top.length,8);
 assert.deepEqual(result.top.map(r=>r.id),['1','2','3','4','5','6','7','8']);
 assert.ok(result.population>result.top.reduce((sum,row)=>sum+row.population,0),'GDP denominator includes areas outside the top eight');
 assert.ok(Math.abs(result.top[0].population-100*(cellAreaKm2(8192)+2*cellAreaKm2(2048)))<1e-9);
 assert.equal(result.largest.id,'10','largest by area is outside the eight most populous');
 assert.equal(result.largest.population,.5*cellAreaKm2(8192));
 assert.equal(result.areaTop.length,8);
 assert.equal(result.areaTop[0],result.largest);
 assert.equal(result.areaTop[1].id,'1');
 assert.equal(result.areaTop.some(u=>u.id==='8'),false);
 assert.ok(result.top[0].areaKm2<result.largest.areaKm2);
 assert.equal(result.year,2025);
 const small=await integrateDivisions(file,new Map([[8192,[254,257]]]),units,2025,signal);
 assert.equal(small.top.length,3);
 assert.equal(small.areaTop.length,3);
 const sparse=await integrateDivisions({async read(data,_,bytes){
  data.set([10,1,0,2,0,2]);return {bytesRead:bytes};
 }},new Map([[8192,[0,3]]]),units,2025,signal);
 assert.deepEqual(sparse.areaTop.map(u=>u.id),['2','1']);
 assert.deepEqual(sparse.top.map(u=>u.id),['1']);
 await assert.rejects(integrateDivisions(file,rows,units,2025,signal,new Set(['BBB'])),/覆盖不足/);
 const annexed=await integrateDivisions(file,rows,units,2025,signal,new Set(['BBB']),rows);
 assert.deepEqual(annexed.top,result.top);
 assert.deepEqual(annexed.areaTop,result.areaTop);
 await assert.rejects(integrateDivisions({read:async()=>({bytesRead:0})},rows,units,2025,signal),/不完整/);
 for(const edited of [false,true]){
  const help=writingHelp('divisions',edited);
  for(const term of ['面积最大','特色产业','divisionStats.areaTop','areaTop[0]','一级行政区','divisionWarning'])assert.ok(help.includes(term));
  assert.doesNotMatch(help,/人口最多/);
  const population=writingHelp('population',edited);
  for(const term of ['人口最多','人口密度','GHS-POP','divisionStats.top','top[0]','一级行政区','divisionWarning'])assert.ok(population.includes(term));
 }
});

test('NOMOS-STUDIO-PHOTO-055 allocates nominal GDP by source share and divides by the entire population field',async()=>{
 const {rankGdp,fieldGdp,verifiedGdp}=await loadTs('../../b-code-拍照模式/host/film-gdp.ts');
 const part=(iso,share=1)=>({iso,share});
 const total=fieldGdp([part('BEL'),part('LUX'),part('NLD')]);
 const g=rankGdp(total,30070116.45605765);
 assert.equal(g.year,2025);
 assert.equal(Math.round(g.usd/1e9),2159);
 assert.equal(Math.round(g.perCapitaUsd),71812);
 assert.equal(g.comparison.iso,'BRA');
 assert.ok(g.sample>=170&&g.perCapitaSample>=160);
 assert.equal(g.rank,12);
 const small=rankGdp(total,g.population/2);
 assert.equal(small.perCapitaUsd,2*g.perCapitaUsd);
 assert.ok(small.perCapitaRank<g.perCapitaRank);
 assert.equal(small.rank,g.rank);
 const de=fieldGdp([part('DEU')]);
 const real=rankGdp(de,83195139,'DEU');
 assert.notEqual(real.comparison.iso,'DEU');
 assert.equal(real.sample,g.sample-1);
 assert.equal(fieldGdp([part('DEU',.25),part('LUX')]),de*.25+fieldGdp([part('LUX')]));
 assert.ok(fieldGdp([part('USA'),part('XAK'),part('XHI')])>fieldGdp([part('USA')]));
 for(const bad of [[],[part('???')],[part('DEU'),part('DEU')],[part('DEU',null)],[part('DEU',1.1)]])assert.equal(fieldGdp(bad),undefined);
 assert.throws(()=>rankGdp(total,0),/人口/);
 assert.throws(()=>verifiedGdp(1,'无依据'),/链接/);
 assert.throws(()=>verifiedGdp(-1,'2025 https://example.org'),/正数/);
 assert.equal(verifiedGdp(100,'2025 https://example.org'),100);
 assert.match(writingHelp('economy',true),/nationalGdp.*人口密度场积分.*排名.*comparison/);
 assert.throws(()=>fillRound({lines:{cities:captions('cities')},markers},{stage:'cities',gdpUsd:10}),/仅用于经济轮/);
 const old={lines:{economy:captions('economy')},markers};
 assert.deepEqual(fillRound(old,{stage:'economy',gdpUsd:100}).lines,old.lines);
});

test('NOMOS-STUDIO-PHOTO-055 renders four large values, comparison and all eight province bars',async()=>{
 const {drawNationalGdp}=await loadTs('../../b-code-拍照模式/viewer/photo-video.ts');
 const {rankGdp}=await loadTs('../../b-code-拍照模式/host/film-gdp.ts');
 const texts=[],bars=[];
 let dy=0;
 const ctx=new Proxy({
  translate(_,y){dy+=y;},
  fillText(value,x,y){texts.push([value,x,y+dy]);},
  fillRect(x,y,w,h){if(this.fillStyle==='#36756b'||this.fillStyle==='#ab542c')bars.push({x,y:y+dy,w,h});}
 }, {get:(target,key)=>target[key]??(()=>{})});
 const g=rankGdp(2159391943451,30070116.45605765);
 drawNationalGdp(ctx,g,Array.from({length:8},(_,i)=>({name:'省'+i,percent:20-i})));
 assert.deepEqual(texts.filter(t=>t[2]===105).map(t=>t[0]),['2.16万亿','第'+g.rank+'名','71,812','第'+g.perCapitaRank+'名']);
 assert.ok(texts.some(t=>t[0]==='总量约为巴西的94.7%'));
 assert.equal(texts.filter(t=>/^省/.test(t[0])).length,8);
 assert.ok(texts.every(([,x,y])=>x>0&&x<920&&y<432));
 assert.equal(bars.length,8);
 assert.ok(bars.every((b,i)=>b.w===bars[0].w&&b.y+b.h===bars[0].y+bars[0].h&&(!i||b.x>bars[i-1].x+b.w&&b.h<bars[i-1].h)));
 assert.equal(texts.filter(([s])=>s.endsWith('%')&&!s.startsWith('总量')).length,8);
});

test('NOMOS-STUDIO-PHOTO-056 keeps long region names and small shares readable under vertical columns',async()=>{
 const {drawNationalGdp}=await loadTs('../../b-code-拍照模式/viewer/photo-video.ts');
 const texts=[];
 const ctx=new Proxy({fillText(...args){texts.push(args);}}, {get:(target,key)=>target[key]??(()=>{})});
 const names=['荷兰','佛兰德斯','瓦隆','卢森堡','布鲁塞尔首都区'];
 drawNationalGdp(ctx,undefined,names.map((name,i)=>({name,percent:[53,22,20,4.99,.01][i]})));
 const first=texts.find(([s])=>s==='布鲁塞尔'),last=texts.find(([s])=>s==='首都区');
 assert.ok(first&&last&&first[1]===last[1]&&first[2]<last[2]&&last[2]<254);
 assert.ok(texts.some(([s,x,y])=>s==='<0.1%'&&x===first[1]&&y<first[2]));
 assert.equal(new Set(texts.filter(([s])=>s.endsWith('%')).map(([,x])=>x)).size,5);
});

test('NOMOS-STUDIO-PHOTO-054 differentiates province events without changing the area ranking or population layer',()=>{
 const real=writingHelp('divisions',false),fiction=writingHelp('divisions',true);
 assert.equal(divisionMarkerTopic(true),'省份分离主义相关事件');
 assert.equal(divisionMarkerTopic(false),'省份介绍');
 assert.match(filmTool.inputSchema.properties.markers.description,/markerTopic/);
 assert.match(fiction,/省份分离主义相关事件.*setting.*维持统一/);
 assert.match(writingHelp('terrain',true),/架空历史故事/);
 assert.match(writingHelp('water',true),/母亲河/);
 assert.match(writingHelp('landscape',true),/皇家猎苑|国家公园/);
 assert.match(writingHelp('population',true),/人口聚散/);
 assert.match(writingHelp('cities',true),/建国史/);
 assert.match(real,/省份介绍.*省会.*联网核实/);
 assert.doesNotMatch(real,/分离主义|留邦/);
 for(const help of [real,fiction]){
  assert.match(help,/divisionStats\.areaTop/);
  assert.match(help,/至少两个不同地点.*每个标注共 4 秒/);
  assert.doesNotMatch(help,/按正文顺序标注各地的产业或特色地点/);
 }
 assert.doesNotMatch(writingHelp('population',true),/省份分离主义/);
 const script={lines:{divisions:captions('divisions')},markers};
 const events=[
  {name:'瓦隆留邦谈判',detail:'联邦承诺增建货运线后，瓦隆工会转而支持留邦。',lon:5.53,lat:50.61},
  {name:'佛兰德斯留邦集会',detail:'安特卫普码头工人集会，反对佛兰德斯脱离联邦。',lon:4.4,lat:51.22}
 ];
 const updated=fillRound(script,{stage:'divisions',markers:events});
 assert.deepEqual(updated.markers.divisions,events);
 assert.deepEqual(updated.lines,script.lines);
 assert.equal(updated.markers.population,markers.population);
});

test('NOMOS-STUDIO-PHOTO-035 compares all provinces, normalizes before truncation and retains the population chart',async()=>{
 const {integrateDivisions}=await loadTs('../../b-code-拍照模式/host/film-population.ts');
 const units=[null,...Array.from({length:10},(_,i)=>({id:String(i+1),name:'区'+i,iso:'AAA'}))];
 const signal=new AbortController().signal;
 const rows=new Map([[8192,[0,10]]]);
 const population={async read(data,_,bytes){
  for(let i=0;i<10;i++){data[2*i]=i===8?1:100;data[2*i+1]=i+1;}
  return {bytesRead:bytes};
 }};
 const measure=async values=>integrateDivisions(population,rows,units,2025,signal,undefined,undefined,
  {async read(data,_,bytes){data.set(values);return {bytesRead:bytes};}});
 const values=[10,9,8,7,6,5,4,3,2,1].map(v=>v/16);
 const {economy}=await measure(values);
 assert.equal(economy.count,10);
 assert.equal(economy.top.length,8);
 assert.ok(Math.abs(economy.top[0].percent-1000/55)<1e-8);
 assert.equal(economy.weakest.id,'10');
 assert.equal(economy.highestPerCapita.id,'9');
 assert.ok(Math.abs(economy.highestPerCapita.perCapitaIndex-200*901/55)<1e-8);
 const empty=await measure(Array(10).fill(0));
 assert.equal(empty.economy,undefined);
 assert.equal(empty.top.length,8);
 const partialGap=await measure([NaN,...values.slice(1)]);
 assert.equal(partialGap.economy?.weakest.id,'1');
 assert.equal(partialGap.economy?.weakest.percent,0);
 assert.equal((await measure(Array(10).fill(NaN))).economy,undefined);
 assert.equal((await measure([...values.slice(0,9),0])).economy.weakest.percent,0);
 const latitudes=await integrateDivisions({async read(data,_,bytes,offset){
  data[0]=100;data[1]=offset/bytes===128*32?1:2;return {bytesRead:bytes};
 }},new Map([[8192,[0,1]],[2048,[0,1]]]),units,2025,signal,undefined,undefined,
  {async read(data,_,bytes){data[0]=.5;return {bytesRead:bytes};}});
 assert.equal(latitudes.economy.top[0].id,'1');
 assert.ok(latitudes.economy.top[0].percent>70&&latitudes.economy.top[0].percent<74);
 for(const edited of [false,true]){
  const help=writingHelp('economy',edited);
  for(const term of ['weakest','highestPerCapita','全国人均','联网核实','经济质量','产业转型','regionalEconomyWarning'])assert.ok(help.includes(term));
 }
});

test('NOMOS-STUDIO-PHOTO-035 adds province borders without paint over landscape before the economy',()=>{
 const active=stage=>Object.entries(filmLayers(stage)).filter(([,on])=>on).map(([layer])=>layer);
 assert.deepEqual(active('blank'),[]);
 assert.deepEqual(active('divisions'),['height','water','landscape','borders']);
 assert.deepEqual(active('diplomacy'),['height','water','landscape','borders','regionFill']);
 const stack=['height','water','landscape','economy','cities'];
 for(const [i,stage] of ['terrain','water','landscape','economy','cities'].entries()){
  assert.deepEqual(active(stage),[...stack.slice(0,i+1),...(i>=3?['borders']:[])]);
 }
 for(const t of [3.92,4.31,80,91.5,98.99])assert.equal(filmLayers(filmFrame(t).stage).economy,true);
 assert.equal(filmLayers(filmFrame(100.3).stage).economy,false);
});

test('NOMOS-STUDIO-PHOTO-059 peels only domestic colour, restoring it at the end',()=>{
 const backdrop=filmBackdropLayers();
 assert.deepEqual(backdrop,{...filmLayers('complete'),regionFill:true,cities:false});
 assert.ok(backdrop.regionFill&&backdrop.height&&backdrop.borders);
 assert.deepEqual(filmLayers('polity'),{...filmLayers('complete'),regionFill:false});
 for(const stage of ['blank',...chapters,'polity']){
  assert.equal(filmLayers(stage).regionFill,stage==='diplomacy',stage);
 }
 const complete=filmLayers('complete');
 assert.ok(complete.regionFill&&complete.height&&complete.water&&complete.landscape&&complete.cities&&complete.borders);
 for(const stage of ['economy','cities','population','ethnicity']){
  assert.ok(filmLayers(stage)[stage]&&filmLayers(stage).borders);
 }
});

test('NOMOS-STUDIO-PHOTO-058 ranks the domestic three against every eligible world centre, including foreign ninth places',()=>{
 const j=8192,w=32768;
 const counts=[100000.25,90000,90000,80000,71000,70000,60000,58000,57000,...Array(9).fill(110000),100000.125,49999];
 const field={year:2025,cells:counts.map((_,i)=>w*j+10+i*3),counts,names:[]};
 const world=new Uint16Array(counts.length).fill(2);
 const stats=rankCities(new Map([[j,[10,35]]]),field,world);
 assert.equal(stats.top.length,8);
 assert.equal(stats.worldCount,19);
 assert.deepEqual(stats.top.map(c=>c.worldRank),[10,12,12,undefined,undefined,undefined,undefined,undefined]);
 assert.ok(world.every(owner=>owner===2));
 const names=stats.top.map((_,i)=>'城市'+i);
 const old=renameCities(stats,names);
 const backfill=preserveCityNames(stats,{year:2025,top:old.top.map(({worldRank,...rest})=>rest)});
 assert.deepEqual(backfill,old);
 assert.deepEqual(backfill.top.map(c=>c.name),names);
 assert.match(writingHelp('cities',true),/worldRank.*worldCount/);
});

test('NOMOS-STUDIO-PHOTO-058 joins only cities with the same final owner, with no duplicate before and after a transfer',()=>{
 const j=8192,w=32768,k=w*j;
 const cells=new Uint32Array([k,k+100,k+101,k+102,k+200,k+w-1]);
 const field={year:2025,cells,counts:[45000,60000,40000,45000,70000,45000],names:[]};
 const point=(x,y)=>[6378137*Math.PI*(x/16384-1),6378137*Math.asinh(Math.tan((8192-y)*Math.PI/16384))];
 const ring=[point(101,j),point(102,j),point(102,j+1),point(101,j+1),point(101,j)];
 const base={A:[1,2,4,5],B:[2,3],C:[3,4],D:[0,1,5,6]};
 const run=(photoEdits,intervals)=>{
  const world=urbanOwners({subjectId:'A',photoEdits},cells,base);
  return rankCities(new Map([[j,intervals]]),field,world);
 };
 const initial=run([],[100,101,200,201]);
 assert.equal(initial.worldCount,3);
 assert.deepEqual(initial.top.map(c=>c.worldRank),[2,3]);
 const merged=run([{level:0,source:'B',destination:'C'}],[100,101,200,201]);
 assert.equal(merged.worldCount,4);
 assert.deepEqual(merged.top.map(c=>c.worldRank),[3,4]);
 const shifted=run([{level:1,geometry:[[ring]],destination:'A'}],[100,102,200,201]);
 assert.equal(shifted.worldCount,3);
 assert.deepEqual(shifted.top.map(c=>[c.population,c.worldRank]),[[100000,1],[70000,3]]);
 const gdpWorld=rankCities(new Map([[j,[100,101,200,201]]]),field,{
  owners:new Uint16Array([2,0,2,2,0,2]),
  perCapita:new Float64Array([50000,10000,50000,50000,40000,50000]),
 });
 assert.equal(gdpWorld.metric,'gdp');
 assert.deepEqual(gdpWorld.top.map(c=>[c.population,c.gdpUsd,c.worldRank]),[[70000,2800000000,3],[60000,600000000,4]]);
});

test('NOMOS-STUDIO-PHOTO-058 draws up to three world ranks above all domestic bars',async()=>{
 const {drawCityChart}=await loadTs('../../b-code-拍照模式/viewer/photo-video.ts');
 for(const n of [1,2,8]){
  const texts=[];
  const ctx=new Proxy({measureText(){return {width:100};},fillText(s){texts.push(s);}}, {get:(t,k)=>t[k]??(()=>{})});
  const top=Array.from({length:n},(_,i)=>({name:'城区'+i,population:1000000-i,gdpUsd:(100-i)*1e9,worldRank:i+1}));
  drawCityChart(ctx,{year:2025,worldCount:10000,metric:'gdp',top});
  assert.equal(texts.filter(s=>s.startsWith('世界第')).length,Math.min(n,3));
  assert.ok(top.every(c=>texts.includes(c.name)));
  assert.ok(texts.some(s=>s.includes('估算 GDP')));
  assert.ok(!texts.some(s=>s.includes('undefined')));
 }
});

test('NOMOS-STUDIO-PHOTO-036 clips before merging contiguous urban cells and keeps only the domestic population',()=>{
 const w=32768,j=8000,k=j*w+1000;
 const label=(id,name)=>[id,name,(id%w+.5)*360/w-180,90-(Math.floor(id/w)+.5)*360/w,500000];
 const field={year:2025,cells:[k,k+1,k+2,k+3,k+10,k+11+w],counts:[82000,18000,0,51000,49000,49000],
  names:[label(k,'西城'),label(k+3,'东城')]};
 const merged=rankCities(new Map([[j,[1000,1012]],[j+1,[1000,1012]]]),field);
 assert.deepEqual(merged.top.map(c=>[c.name,c.population]),[['西城',151000]]);
 const cut=rankCities(new Map([[j,[1000,1001,1003,1004]]]),field);
 assert.deepEqual(cut.top.map(c=>[c.name,c.population]),[['西城',82000],['东城',51000]]);
 assert.equal(rankCities(new Map(),field),undefined);
 assert.throws(()=>rankCities(new Map([[j,[1000,1001]]]),{...field,counts:[NaN]}),/城区人口/);
 const unnamed=rankCities(new Map([[j,[1003,1004]]]),{...field,names:[[k+3,...field.names[0].slice(1)]]});
 assert.equal(unnamed.top[0].name,'未命名城区');
});

test('NOMOS-STUDIO-PHOTO-036 ranks continuous centres before rounding, independently of labels, and allows name repairs only',()=>{
 const w=32768,j=8000,k=j*w;
 const field={year:2025,cells:[k,k+w-1,...Array.from({length:9},(_,i)=>k+100+i*3)],
  counts:[45000,55000,50000,60000,70000,80000,90000,110000,120000,130000.2,130000.3],
  names:[[k+100,'小城',-179,2,9999999]]};
 const stats=rankCities(new Map([[j,[0,w]]]),field);
 assert.deepEqual(stats.top.map(c=>c.population),[130000.3,130000.2,120000,110000,100000,90000,80000,70000]);
 const names=stats.top.map((_,i)=>'城区'+i);
 const repaired=renameCities(stats,names);
 assert.deepEqual(repaired.top,stats.top.map((c,i)=>({...c,name:names[i]})));
 for(const bad of [[],names.slice(1),names.map(()=>''),names.map(()=>'重复'),names.map(()=>({population:1}))]){
  assert.throws(()=>renameCities(stats,bad));
 }
 const script={lines:{cities:captions('cities')},markers};
 assert.deepEqual(fillRound(script,{stage:'cities',cityNames:names}),script);
 assert.throws(()=>fillRound({...script,lines:{economy:captions('economy')}},{stage:'economy',cityNames:names}),/城市轮/);
 for(const edited of [true,false]){
  const help=writingHelp('cities',edited);
  for(const term of ['首都','著名城市','连续城区','cityStats.top','cityWarning','cityNames'])assert.ok(help.includes(term));
 }
 assert.match(writingHelp('cities',true),/尊重指定首都/);
});

test('NOMOS-STUDIO-PHOTO-039 aligns the expanded scale panel with the cards without stretching the ruler',async()=>{
 const {photoHudPanel:panel}=await loadTs('../../b-code-拍照模式/viewer/photo-video.ts');
 const {drawMapHud}=await loadTs('../../b-code-共享组件/map/index.ts');
 const logo={naturalWidth:100,naturalHeight:100};
 const draw=(time,custom)=>{
  const strokes=[],fills=[],texts=[];
  const ctx=new Proxy({
   strokeRect(...args){strokes.push(args);},fillRect(...args){fills.push([this.fillStyle,...args]);},
   fillText(...args){texts.push(args);},
  },{get:(target,key)=>target[key]??(()=>{})});
  const rect=drawMapHud(ctx,{scale:800},format.width,time,0,800,'德意志联邦共和国',logo,custom);
  return {rect,strokes,fills,texts};
 };
 const standard=draw(undefined),expanded=draw(undefined,panel);
 assert.equal(panel.width,920);
 assert.equal(expanded.rect.x,37);
 assert.equal(expanded.rect.width,panel.width);
 assert.deepEqual(expanded.strokes.slice(0,2),[[0,0,920,85],[6,6,908,73]]);
 assert.deepEqual(expanded.fills[0],['#f9f5e9',0,0,920,85]);
 assert.equal(expanded.strokes.at(-1)[2],standard.strokes.at(-1)[2]);
 assert.ok(Math.abs(expanded.texts.at(-1)[1]-(expanded.rect.dateX+panel.x+panel.width)/2)<1e-6);
 assert.ok(draw(0,panel).rect.width<draw(1.4,panel).rect.width);
 for(const t of [2.21,3.5,6,7.5,44,photoFilm.duration-3.51]){
  const frame=filmFrame(t);
  assert.ok(frame.card>0);
  assert.equal(draw(frame.hudTime,panel).rect.width,920);
 }
});

test('NOMOS-STUDIO-PHOTO-053 spans the bilingual heading and history with a full-height 4:3 flag',async()=>{
 const {drawCountryIntro,photoHudPanel:panel}=await loadTs('../../b-code-拍照模式/viewer/photo-video.ts');
 assert.ok(filmMapLeft>panel.x+panel.width);
 for(const kind of ['image','horizontal','vertical']){
  const images=[],fills=[],texts=[];
  const ctx=new Proxy({
   drawImage(_img,...args){images.push(args);},fillRect(...args){fills.push(args);},
   fillText(...args){texts.push(args);},
  },{get:(target,key)=>target[key]??(()=>{})});
  const p={name:'低地联邦',nativeName:'Federatie der Lage Landen',introduction:['甲','乙','丙','丁'],
   stripes:['navy','gold','white'],vertical:kind==='vertical'};
  drawCountryIntro(ctx,p,kind==='image'?{}:undefined);
  assert.deepEqual(fills[0],[0,0,920,320]);
  if(kind==='image')assert.deepEqual(images,[[28,28,352,264]]);
  else for(let i=0;i<3;i++)assert.deepEqual(fills[1+i],p.vertical?[28+i*352/3,28,352/3,264]:[28,28+i*88,352,88]);
  assert.equal(texts.length,6);
  for(const [,x,y,w] of texts)assert.ok(x>=408&&x+w<=892&&y>28&&y<292);
  assert.ok(texts.at(-1)[2]>276);
 }
});

test('NOMOS-STUDIO-PHOTO-039 draws four mirrored gold corners inside the shared frame',async()=>{
 const {photoHudPanel:panel}=await loadTs('../../b-code-拍照模式/viewer/photo-video.ts');
 for(const [w,h] of [[120,85],[920,85],[920,320],[920,848]]){
  const paths=[],fills=[];
  const ctx=new Proxy({
   fillRect(...rect){fills.push(rect);},
   moveTo(x,y){paths.push([[x,y]]);},
   lineTo(x,y){paths.at(-1).push([x,y]);},
   stroke(){assert.equal(this.lineWidth,1.5);},
  },{get:(target,key)=>target[key]??(()=>{})});
  panel.paint(ctx,w,h);
  assert.deepEqual(fills,[[0,0,w,h]]);
  assert.deepEqual(paths,[
   [[10,20],[10,10],[20,10]],
   [[10,h-20],[10,h-10],[20,h-10]],
   [[w-10,20],[w-10,10],[w-20,10]],
   [[w-10,h-20],[w-10,h-10],[w-20,h-10]],
  ]);
 }
});

test('NOMOS-STUDIO-PHOTO-020 fades the two cards independently and keeps the lower frame between chapters',()=>{
 const {fps,duration}=photoFilm;
 assert.ok(filmFrame(2.2).card<1e-9);
 assert.ok(Math.abs(filmFrame(2.8).card-.5)<1e-9);
 assert.ok(Math.abs(filmFrame(duration-4.1).card-.5)<1e-9);
 assert.equal(filmFrame(3.5).noteOpacity,0);
 assert.equal(filmFrame(timeline.restoreStart+.8).noteOpacity,0);
 let previous=filmFrame(0);
 for(let i=1;i<duration*fps;i++){
  const t=i/fps,f=filmFrame(t);
  assert.ok(Math.abs(f.card-previous.card)<.027);
  assert.ok(Math.abs(f.noteOpacity-previous.noteOpacity)<.083);
  if(t>=3.9&&t<=timeline.restoreStart){
   assert.equal(f.card,1);
   assert.equal(f.noteOpacity,1);
  }
  if(f.stage!==previous.stage&&f.mode!=='peel'){
   assert.equal(f.previousOpacity,1);
   assert.equal(f.textOpacity,0);
  }
  previous=f;
 }
});

test('NOMOS-STUDIO-PHOTO-020 rolls titles and resizes the frame before settling each paragraph',()=>{
 const {fps}=photoFilm;
 for(let i=1;i<=chapters.length;i++){
  const t=(210+i*21)/fps;
  const start=filmFrame(t),mid=filmFrame(t+.12),end=filmFrame(t+.24);
  assert.equal(start.previousOpacity,1);
  assert.equal(start.textOpacity,0);
  assert.ok(Math.abs(mid.textOpacity-.5)<1e-9);
  assert.equal(mid.previousOpacity+mid.textOpacity,1);
  assert.ok(end.textOpacity>.999);
 }
 for(const t of [7,18.5,30,41.5,53,64.5,76,87.5,99]){
  let last=filmFrame(t);
  assert.equal(last.resize,0);
  for(let i=1;i<=fps;i++){
   const f=filmFrame(t+i/fps);
   assert.ok(f.resize>=last.resize&&f.resize-last.resize<.044);
   assert.ok(f.previousOpacity<=last.previousOpacity&&f.textOpacity>=last.textOpacity);
   assert.ok(Math.min(f.previousOpacity,f.textOpacity)<.04);
   if(f.textOpacity>.01)assert.ok(f.resize>(t===7 ? .9 : .6));
   last=f;
  }
  assert.equal(last.resize,1);
  assert.equal(last.previousOpacity,0);
  assert.equal(last.textOpacity,1);
 }
});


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

const scriptFolder=fileURLToPath(new URL('../../z-视频/[正片]昭昭天命/',import.meta.url));
async function readProductionScript(){
 const {historySource}=await loadTs('../../b-code-历史地图/host/history-projects.ts');
 return (await historySource(scriptFolder)).project;
}

test('MODE-HISTORY-001 stages the westward production timeline and rejects invalid calendar dates',async t=>{
 const dir=await mkdtemp(join(scratchDirectory(),'nomos-historical-video-'));
 t.after(()=>rm(dir,{force:true,recursive:true}));
 const {modeId,payload}=await readProductionScript();
 assert.equal(modeId,'historical-map');
 const prepared=await historicalVideoMode.prepare(payload,null);
 assert.ok(prepared.duration>120);
 assert.equal(prepared.identity.duration,prepared.identity.shots.at(-1).end/payload.fps);
 const {creditsFrames}=await loadTs('../../b-code-历史地图/contracts/history-credits.ts');
 assert.equal(prepared.duration,prepared.identity.duration+(270+creditsFrames(prepared.identity))/payload.fps);
 assert.equal(payload.startDate,'1775-04-19');
 assert.equal(payload.endDate,'1900-12-31');
 assert.equal(prepared.identity.regionCountry,'United States of America');
 assert.equal(prepared.identity.terrainPrediction,'westward-120m');
 const legacy=await historicalVideoMode.prepare({...payload,terrainPrediction:'westward-240m'},null);
 assert.equal(legacy.identity.terrainPrediction,'westward-120m');
 assert.ok(prepared.fingerprint.files.some(path=>path.endsWith('Terrain-Prediction.py')));
 assert.ok(prepared.fingerprint.files.some(path=>path.endsWith('composition.json')));
 assert.equal(prepared.fingerprint.viewerEntry,'historical-map.js');
 const file=await prepared.stage(dir);
 assert.deepEqual(JSON.parse(await readFile(join(dir,file),'utf8')),prepared.identity);
 await assert.rejects(historicalVideoMode.prepare({...payload,startDate:'1776-02-30'},null),/日期/);
 await assert.rejects(historicalVideoMode.prepare({...payload,endDate:payload.startDate},null),/结束日期/);
 await assert.rejects(historicalVideoMode.prepare({...payload,regionCountry:''},null),/政权 ID 无效/);
 await assert.rejects(historicalVideoMode.prepare({...payload,regionCountry:'France'},null),/仅适用于美国西进/);
 await assert.rejects(historicalVideoMode.prepare({...payload,terrainPrediction:'30m'},null),/仅适用于美国西进/);
});

test('MODE-HISTORY-055 changing the film title keeps existing westward sidebar edits',async()=>{
 const {restoreSidebar}=await loadTs('../../b-code-历史地图/viewer/sidebar-editor.ts');
 const {payload:t}=await (await loadTs('../../b-code-历史地图/host/video-mode.ts')).readWestwardProject();
 const previous=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
 const key='nomos.sidebar.v1.'+JSON.stringify(['USA','美国西进',t.startDate,t.endDate]);
 const saved=JSON.stringify({...t.sidebar,label:'本机栏目'});
 const original=t.sidebar;
 try{
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:id=>id===key?saved:null}});
  await restoreSidebar(t);
  assert.equal(t.sidebar.label,'本机栏目');
  const other={...t,title:'另一部影片',sidebar:original};
  await restoreSidebar(other);
  assert.equal(other.sidebar,original);
 }finally{
  if(previous)Object.defineProperty(globalThis,'localStorage',previous);
  else delete globalThis.localStorage;
 }
});

test('MODE-HISTORY-055 the westward cover frames two dated globe views with no local pigment overrides',async()=>{
 const {coverPlate,coverLettering,coverGrid}=await loadTs('../../b-code-历史地图/contracts/history-cover.ts');
 const {payload:t}=await (await loadTs('../../b-code-历史地图/host/video-mode.ts')).readWestwardProject();
 const {GlobeCamera,DEG}=await loadTs('../../b-code-共享组件/media/src/globe-math.ts');
 for(const width of [1920,1440]){
  const shot=coverPlate(t.opening.cover,width,-160);
  const {title,subject,years}=coverLettering(t);
  const grid=coverGrid(shot.camera,width,shot.height);
  assert.equal(title,'昭昭天命');
  assert.equal(subject,'美国西进运动');
  assert.equal(years,'1775 — 1900');
  assert.equal(shot.photoDate,'1849-01-01');
  assert.equal(shot.width,width);
  assert.equal(shot.height,1080);
  assert.equal(shot.sunLon,-160);
  assert.ok(shot.layers.water&&shot.layers.regionFill&&shot.layers.borders);
  assert.ok(!shot.layers.cities&&!shot.layers.events&&!shot.polityPigments&&!shot.countryOverrides);
  for(const key of ['blend','saturation','contrast','mapStyle','paperLightness'])assert.equal(shot[key],undefined);
  assert.ok(grid.length>8&&grid.every(points=>points.every(Number.isFinite)));
  const globe=new GlobeCamera();globe.pitch=0;globe.syncFromMercator(shot.camera);
  const f=globe.frame(width,shot.height);
  for(const [lon,lat] of [[-124,41],[-123,48],[-67,45],[-81,25]]){
   const p=globe.projectLonLat(lon*DEG,lat*DEG,f);
   assert.ok(p.visible&&p.x>25&&p.x<width*.66&&p.y>25&&p.y<shot.height-40);
  }
 }
});

test('MODE-HISTORY-056 starts on the cover and changes the map date only while both sets of borders are hidden',async()=>{
 const {payload:t}=await (await loadTs('../../b-code-历史地图/host/video-mode.ts')).readWestwardProject();
 const {filmPosition,openingCamera,openingFrames}=await loadTs('../../b-code-历史地图/contracts/history-opening.ts');
 const {coverPlate}=await loadTs('../../b-code-历史地图/contracts/history-cover.ts');
 const {openingBlend}=await loadTs('../../b-code-历史地图/viewer/history-opening.ts');
 const first=t.shots[0].camera,n=openingFrames(t);
 const at=i=>filmPosition(t,i/t.fps).opening;
 const start=at(0);
 assert.deepEqual(start.cover,t.opening.cover);
 assert.equal(start.cover.kicker,'MANIFEST DESTINY');
 for(const key of ['title','ornament','shade','light','dates','fields'])assert.equal(start[key],1);
 for(const key of ['cities','hud','panel'])assert.equal(start[key],0);
 for(const width of [1920,1440]){
  const plate=coverPlate(t.opening.cover,width,-160);
  assert.equal(start.coverDate,plate.photoDate);
  assert.deepEqual(openingCamera(t,first,start,[width,1080]),plate.camera);
 }
 const base={height:1,water:.7,regionFill:.88,borders:.92,population:.35,events:.8,cities:.9};
 const before=openingBlend(base,start);
 assert.equal(before.population,0);
 assert.equal(before.regionFill,.88);
 assert.equal(before.borders,.92);
 let switches=0;
 for(let i=1;i<n;i++){
  const a=at(i-1),b=at(i);
  if(a.coverDate===b.coverDate)continue;
  switches++;
  assert.equal(b.coverDate,undefined);
  for(const stage of [a,b]){
   const gains=openingBlend(base,stage);
   for(const key of ['regionFill','borders','cities','events','population'])assert.equal(gains[key],0);
   assert.equal(gains.water,.7);
  }
 }
 assert.equal(switches,1);
 const last=at(n-1);
 for(const key of ['title','ornament','dates','shade'])assert.equal(last[key],0);
 for(const [key,gain] of Object.entries(base))assert.equal(openingBlend(base,last)[key],gain);
 assert.deepEqual(openingCamera(t,first,last),first);
 assert.deepEqual(at(0),start);
});

test('MODE-HISTORY-063 credits freeze the last map frame, fade to black and roll at constant speed',async()=>{
 const {payload:t}=await (await loadTs('../../b-code-历史地图/host/video-mode.ts')).readWestwardProject();
 const {filmPosition,filmDuration,historyExportRange,openingFrames}=await loadTs('../../b-code-历史地图/contracts/history-opening.ts');
 const {creditsFrames}=await loadTs('../../b-code-历史地图/contracts/history-credits.ts');
 const {parseHistoricalTimeline}=await loadTs('../../b-code-历史地图/contracts/project.ts');
 const {fps}=t,body=t.shots.at(-1).end,first=openingFrames(t)+body;
 assert.equal(t.credits.length,4);
 assert.equal(Math.round(historyExportRange(t).duration*fps),first+creditsFrames(t));
 const at=n=>filmPosition(t,(first+n)/fps);
 assert.equal(at(-1).credits,undefined);
 assert.equal(at(0).credits.black,0);
 assert.ok(at(20).credits.black>0&&at(20).credits.black<1);
 assert.equal(at(45).credits.black,1);
 assert.ok(at(45).credits.y>1080);
 for(let n=creditsFrames(t)-1;n>=1;n--){
  const p=at(n);
  assert.equal(p.bodyFrame,body-1);
  assert.equal(p.bodyTime,at(-1).bodyTime);
  assert.ok(Math.abs(at(n-1).credits.y-p.credits.y-3)<1e-9);
 }
 const legacy={...t,credits:undefined};
 assert.equal(filmDuration(legacy),t.duration+9);
 assert.equal(creditsFrames(legacy),0);
 const slice={eventId:t.shots.at(-2).ids[0],seconds:90};
 assert.deepEqual(historyExportRange(t,slice),historyExportRange(legacy,slice));
 assert.throws(()=>parseHistoricalTimeline({...t,credits:[{heading:'标题',entries:[['a','']]}]}),/片尾/);
});

test('MODE-HISTORY-054 the title sequence owns only presentation time, including on a reverse seek',async()=>{
 const {readWestwardProject}=await loadTs('../../b-code-历史地图/host/video-mode.ts');
 const {filmPosition,filmDuration,openingFrames,openingCamera,historyExportRange,titleSide}=await loadTs('../../b-code-历史地图/contracts/history-opening.ts');
 const {journeyAt,journeyTime}=await loadTs('../../b-code-历史地图/contracts/journey.ts');
 const {payload:t}=await readWestwardProject();
 const fps=t.fps,n=openingFrames(t),first=t.shots[0].camera;
 assert.equal(n,270);
 assert.equal(titleSide(t,first),'right');
 assert.equal(t.shots[0].ids[0],'lexington-concord');
 assert.equal(t.shots[0].start,0);
 assert.deepEqual(historyExportRange(t),{startFrame:0,duration:filmDuration(t)});
 assert.deepEqual(historyExportRange(t,{eventId:t.shots[0].ids[0],seconds:12}),{startFrame:n,duration:12});
 const treaty=t.shots.find(s=>s.ids[0]==='westward-treaty-greenville');
 assert.deepEqual(historyExportRange(t,{eventId:treaty.ids[0],seconds:20}),{startFrame:n+treaty.start-2*fps,duration:20});
 const at=i=>filmPosition(t,i/fps);
 const poses=Array.from({length:n},(_,i)=>{
  const {bodyTime,opening}=at(i);
  assert.equal(bodyTime,0);
  assert.equal(journeyAt(t,bodyTime).date,'1775-04-19');
  return openingCamera(t,first,opening);
 });
 assert.ok(poses[0].scale>first.scale*1.6);
 assert.deepEqual(poses.at(-1),first);
 for(let i=n-1;i>=0;i--){
  assert.deepEqual(openingCamera(t,first,at(i).opening),poses[i]);
  if(i>0){
   const a=poses[i-1],b=poses[i];
   assert.ok(a.scale>=b.scale);
   assert.ok(Math.hypot(a.x-b.x,a.y-b.y,800*(a.scale-b.scale))/b.scale<22);
  }
 }
 assert.equal(at(n).opening,undefined);
 for(const i of [0,84,85,174,Math.round(journeyTime(t,'1795-05-01')*fps),t.shots.at(-1).end-1]){
  assert.equal(at(n+i).bodyFrame,i);
  assert.deepEqual(journeyAt(t,at(n+i).bodyTime),journeyAt(t,i/fps));
 }
 for(const opening of [undefined,{enabled:false}]){
  const legacy={...t,opening,credits:undefined};
  assert.equal(filmDuration(legacy),t.duration);
  assert.equal(filmPosition(legacy,0).opening,undefined);
 }
});

test('MODE-HISTORY-054 the opening respects host field settings, title side and fractional durations',async()=>{
 const {openingBlend}=await loadTs('../../b-code-历史地图/viewer/history-opening.ts');
 const {filmPosition,openingFrames,titleSide}=await loadTs('../../b-code-历史地图/contracts/history-opening.ts');
 const {payload:t}=await (await loadTs('../../b-code-历史地图/host/video-mode.ts')).readWestwardProject();
 const base={height:.7,water:.82,regionFill:.56,borders:0,cities:.47};
 const legacy={...t,opening:{...t.opening,cover:undefined}};
 const stage=n=>filmPosition(legacy,n).opening;
 assert.equal(stage(0).light,0);
 assert.equal(stage(4).title,1);
 assert.equal(stage(4).panel,0);
 assert.equal(openingBlend(base,stage(4)).regionFill,0);
 assert.equal(openingBlend(base,stage(4)).water,.82);
 const mid=openingBlend(base,stage(6.5));
 assert.ok(mid.regionFill>0&&mid.regionFill<.56);
 assert.equal(mid.borders,0);
 assert.equal(mid.height,.7);
 assert.equal(openingBlend(base,stage(8.9)).cities,.47);
 assert.equal(base.cities,.47);
 const custom=parseHistoricalTimeline({...t,opening:{duration:6.25,subtitle:'版图变迁',titleSide:'left'}});
 assert.equal(openingFrames(custom),188);
 assert.equal(titleSide(custom,t.shots[0].camera),'left');
 for(const opening of [null,[],{enabled:1},{duration:0},{duration:Infinity},{subtitle:''},{titleSide:'top'},{cover:'missing'}])
  assert.throws(()=>parseHistoricalTimeline({...t,opening}),/片头/);
});

test('MODE-HISTORY-021/031 links tracts, states and changed outlines to dated events using one shared event per instrument',async()=>{
 const {readWestwardProject}=await loadTs('../../b-code-历史地图/host/video-mode.ts');
 const {payload:t}=await readWestwardProject();
 const {historyAssetPath}=await loadTs('../../b-code-共享组件/media/host/paths.ts');
 const read=async key=>JSON.parse(await fields.readFile(historyAssetPath(key+'.json'),'utf8'));
 const [polity,states,areas]=await Promise.all(['polity-subdivision','province-history','history-footprints'].map(read));
 const reads=t.shots.filter(s=>s.phase==='read');
 const ids=reads.flatMap(s=>s.ids);
 assert.equal(ids.length,new Set(ids).size);
 assert.ok(t.duration>120&&t.duration<1000);
 assert.ok(!ids.some(id=>/alaska|puerto-rico/.test(id)));
 assert.ok(!t.events.some(e=>/^[RS]\d+/.test(e.title)));
 assert.equal(t.events.filter(e=>e.date==='1795-08-03').length,1);
 for(const id of ['westward-san-juan','declaration-of-independence','paris-treaty-us-britain','westward-texas','westward-oregon','westward-act-black-hills'])assert.ok(ids.includes(id),id);
 const dated=reads.flatMap(s=>s.entry.records.map(id=>[id,s.date])),records=new Map(dated);
 assert.equal(records.size,dated.length);
 for(const s of polity.spans.filter(s=>s.id))assert.equal(records.get('westward-land-'+s.id.toLowerCase()),s.until);
 const seen=new Set();
 for(const p of states.records.filter(s=>s.start<=t.endDate).sort((a,b)=>a.start.localeCompare(b.start))){
  const key=seen.has(p.code)?'boundary:'+p.code+':'+p.start:'state:'+p.code;
  assert.equal(records.get(key),p.start,key);seen.add(p.code);
 }
 assert.equal(seen.size,45);
 for(const p of areas.USA)if(p.mesh||p.lossMesh)assert.equal(records.get('extent:'+p.start),p.start);
 const on=day=>reads.filter(s=>s.date===day);
 assert.equal(on('1795-08-03').length,1);
 assert.equal(on('1795-08-03')[0].entry.records.length,17);
 assert.deepEqual(on('1795-08-03')[0].ids,['westward-treaty-greenville']);
 assert.deepEqual(on('1855-06-09').map(s=>s.entry.records),[['westward-land-r364'],['westward-land-r362']]);
 assert.equal(on('1896-06-10').length,2);
 assert.equal(on('1889-11-02').length,2);
 assert.ok(on('1863-06-20')[0].heading.includes('西弗吉尼亚州'));
 for(const day of ['1778-01-01','1780-01-01','1781-01-01'])assert.deepEqual(on(day),[]);
 for(const day of ['1776-08-30','1776-11-16','1776-12-08','1777-05-20','1779-10-25','1783-11-25','1783-12-01']){
  assert.equal(on(day).length,1);
  assert.deepEqual(on(day)[0].entry.records,['extent:'+day]);
 }
 assert.equal(on('1777-05-20')[0].category,'原住民土地转移');
 assert.equal(on('1783-11-25')[0].category,'撤离与接管');
 assert.ok(!reads.some(s=>s.date<'1787-12-07'&&s.entry.records.some(r=>r.startsWith('state:'))));
 assert.ok(reads.every(s=>s.heading&&s.category&&!/^[RS]\d+/.test(s.heading)));
 const rebuilt=await historicalVideoMode.prepare(JSON.parse(JSON.stringify(t)),{});
 assert.deepEqual(JSON.parse(JSON.stringify(rebuilt.identity.shots)),JSON.parse(JSON.stringify(t.shots)));
 assert.throws(()=>parseHistoricalTimeline({...t,shots:[{...t.shots[0],start:9}]}),/镜头/);
 assert.throws(()=>parseHistoricalTimeline({...t,shots:[{...reads[0],entry:{coordinates:[999,0],records:[]}}]}),/历史事件/);
 assert.throws(()=>parseHistoricalTimeline({...t,direction:{...t.direction,windows:[]}}),/本土/);
 assert.throws(()=>parseHistoricalTimeline({...t,direction:{...t.direction,focusKm2:-1}}),/本土/);
});

test('MODE-HISTORY-038 aligns the full-height sidebar with the shared HUD and places headings after the letters',async()=>{
 const {drawJourney,eventPanelLayout}=await loadTs('../../b-code-历史地图/viewer/history-caption.ts');
 for(const [w,h] of [[1920,1080],[1280,720],[3840,2160]]){
  const layout=eventPanelLayout(w,h),unit=w/1920;
  assert.ok(Math.abs(layout.top-26*unit)<1e-6);
  assert.ok(Math.abs(layout.top+layout.height-h+26*unit)<1e-6);
  assert.ok(Math.abs(layout.left-w+(588+28)*unit)<1e-6);
 }
 const {payload:t}=await (await loadTs('../../b-code-历史地图/host/video-mode.ts')).readWestwardProject();
 const {journeyAt}=await loadTs('../../b-code-历史地图/contracts/journey.ts');
 const {GlobeCamera}=await loadTs('../../b-code-共享组件/media/src/globe-math.ts');
 const shot=t.shots.find(s=>s.ids.includes('state-ks'));
 const cue=journeyAt(t,shot.start/t.fps+.6),globe=new GlobeCamera();
 globe.pitch=0;globe.syncFromMercator(cue.camera);
 const texts=[];
 const ctx=new Proxy({
  fillText(text,x,y){texts.push({text,x,y});},
  measureText(text){return {width:[...text].length*23,actualBoundingBoxAscent:16,actualBoundingBoxDescent:2};}
 },{get:(target,key)=>target[key]??(()=>{})});
 drawJourney(ctx,t,cue,globe,globe.frame(1920,1080),1920,1080,true,true,[['blue','谈判实控']]);
 for(const s of cue.rows){
  assert.ok(!texts.some(r=>r.text===s.date||r.text===s.category));
  assert.ok(texts.some(r=>r.text===s.heading&&r.x===82&&r.y===37));
 }
 assert.equal(texts.filter(r=>r.text==='谈判实控').length,1);
 assert.deepEqual(texts.filter(r=>/^[A-D]$/.test(r.text)).map(r=>r.text),['A','B','C','A','B','C']);
 assert.ok(texts.some(r=>r.text==='联邦分裂危机'));
 texts.length=0;
 drawJourney(ctx,t,cue,globe,globe.frame(1920,1080),1920,1080,false,true,[['blue','谈判实控']]);
 assert.deepEqual(texts.map(r=>r.text),[t.title,'领土变迁','谈判实控']);
});

test('MODE-HISTORY-052 keeps the legend in the editor dock or the bottom of the exported panel',async()=>{
 const {drawJourney}=await loadTs('../../b-code-历史地图/viewer/history-caption.ts');
 const {journeyAt}=await loadTs('../../b-code-历史地图/contracts/journey.ts');
 const {payload:t}=await (await loadTs('../../b-code-历史地图/host/video-mode.ts')).readWestwardProject();
 const cue=journeyAt(t,10);
 const legend=[['skyblue','宣称领土'],['blue','谈判实控'],['navy','建州领土']];
 for(const events of [true,false]){
  for(const editing of [true,false]){
   let pos={x:0,y:0,k:1};
   const stack=[],texts=[];
   const ctx=new Proxy({
    save(){stack.push({...pos});},restore(){pos=stack.pop();},
    translate(x,y){pos.x+=x*pos.k;pos.y+=y*pos.k;},scale(k){pos.k*=k;},
    measureText(s){return {width:s.length*23,actualBoundingBoxAscent:16,actualBoundingBoxDescent:2};},
    fillText(s,x,y){texts.push({s,x:pos.x+x*pos.k,y:pos.y+y*pos.k});},
   },{get:(target,key)=>target[key]??(()=>{})});
   drawJourney(ctx,t,cue,{projectLonLat:()=>({visible:false})},{},1920,1080,events,true,legend,editing?700:undefined);
   const keys=texts.filter(r=>legend.some(([,title])=>title===r.s));
   if(editing){
    assert.equal(keys.length,0);
    if(!events)assert.equal(texts.length,0);
   }else{
    assert.deepEqual(keys.map(r=>r.s),legend.map(([,s])=>s));
    assert.ok(keys.every(r=>r.x>1304&&r.y>990&&r.y<1054));
    assert.ok(texts.filter(r=>!keys.includes(r)).every(r=>r.y<keys[0].y-24));
   }
  }
 }
});

test('MODE-HISTORY-050 shows each new flag on its effective date without changing shots or other frames',async()=>{
 const {payload:t}=await (await loadTs('../../b-code-历史地图/host/video-mode.ts')).readWestwardProject();
 const {journeyAt,journeyTime}=await loadTs('../../b-code-历史地图/contracts/journey.ts');
 const base={...t,sidebar:undefined,shots:t.shots.slice()};
 const at=(project,n)=>journeyAt(project,n/t.fps);
 const changes=new Set(t.sidebar.flags.map(f=>f.from));
 let prior='';
 for(let n=0;n<t.shots.at(-1).end;n++){
  const cue=at(t,n),old=at(base,n);
  assert.ok(cue.date>=prior);
  if(cue.date!==old.date){
   assert.ok(changes.has(cue.date));
   assert.deepEqual(cue.camera,old.camera);
   assert.equal(cue.shot,old.shot);
  }
  prior=cue.date;
 }
 for(const day of [...changes].reverse()){
  const n=Math.round(journeyTime(t,day)*t.fps);
  assert.equal(at(t,n).date,day);
  if(n)assert.ok(at(t,n-1).date<day);
  const next=new Date(Date.parse(day)+86400000).toISOString().slice(0,10);
  assert.ok(journeyAt(t,journeyTime(t,next)).date>=next);
 }
});

test('MODE-HISTORY-045 matches the period and flag to the displayed date in either direction',async()=>{
 const {sidebarAt}=await loadTs('../../b-code-历史地图/contracts/history-sidebar.ts');
 const {payload:t}=await (await loadTs('../../b-code-历史地图/host/video-mode.ts')).readWestwardProject();
 const at=date=>sidebarAt(t.sidebar,date);
 const stars=date=>at(date).flag.rows?.reduce((n,count)=>n+count,0);
 assert.equal(stars('1775-04-19'),undefined);
 assert.equal(stars('1775-12-03'),0);
 assert.equal(stars('1777-06-14'),13);
 assert.equal(stars('1795-04-30'),13);
 assert.equal(stars('1795-05-01'),15);
 assert.equal(at('1818-07-03').flag.stripes,15);
 assert.equal(at('1818-07-04').flag.stripes,13);
 assert.equal(stars('1818-07-04'),20);
 assert.equal(stars('1900-12-31'),45);
 assert.equal(stars('1896-01-04'),44);
 assert.equal(stars('1861-07-04'),34);
 assert.equal(stars('1861-07-03'),33);
 assert.equal(at('1861-04-12').period.title,'南北战争');
 assert.equal(at('1861-04-11').period.title,'联邦分裂危机');
 assert.equal(at('1775-04-18').period,undefined);
 for(let ms=Date.parse('1775-04-19');ms<=Date.parse('1900-12-31');ms+=86400000){
  const date=new Date(ms).toISOString().slice(0,10);
  const {title,text}=at(date).period;
  assert.ok(title.length<=10&&text.length>0&&[...text].length<=42,date);
 }
});

test('MODE-HISTORY-047 saves a portable sidebar, validates each track and preserves slot geometry',async()=>{
 const {validateSidebar}=await loadTs('../../b-code-历史地图/contracts/history-sidebar.ts');
 const {readWestwardProject}=await loadTs('../../b-code-历史地图/host/video-mode.ts');
 const {drawJourney}=await loadTs('../../b-code-历史地图/viewer/history-caption.ts');
 const {journeyAt}=await loadTs('../../b-code-历史地图/contracts/journey.ts');
 const {payload:t}=await readWestwardProject();
 const shot=t.shots.find(s=>s.ids.includes('state-ks'));
 const cue=journeyAt(t,(shot.end-1)/t.fps);
 const from=t.startDate,period={from,title:'阶段标题',text:'只需填写一段正文。'};
 const flag={from,kind:'text',title:'示例',caption:'旗帜位'};
 const event={date:shot.date,id:shot.ids[0],title:'本片标题',detail:'修改后的正文。'};
 const sidebar={title:'自定片名',label:'自定栏目',periods:[period],flags:[flag],events:[event]};
 const project=parseHistoricalTimeline({...t,sidebar});
 const prepared=await historicalVideoMode.prepare(project,null);
 assert.deepEqual(prepared.identity.sidebar,sidebar);
 assert.ok(prepared.fingerprint.files.some(file=>file.endsWith('sidebar.json')));
 const texts=[];
 const ctx=new Proxy({measureText:text=>({width:text.length*23,actualBoundingBoxAscent:12,actualBoundingBoxDescent:2}),
  fillText:(s,x,y)=>texts.push([s,x,y])},{get:(t,k)=>t[k]??(()=>{})});
 const render=()=>drawJourney(ctx,project,cue,{projectLonLat:()=>({visible:false})},{},1920,1080,true,true,[['blue','图例']]);
 render();
 assert.deepEqual(texts.filter(([s])=>/^[A-D]$/.test(s)).map(([s])=>s),['A','B','C']);
 for(const s of [sidebar.title,sidebar.label,period.title,period.text,flag.caption,event.title,event.detail])
  assert.ok(texts.some(([str])=>str===s),s);
 assert.deepEqual(texts.find(([s])=>s===event.title),[event.title,82,37]);
 assert.notEqual(shot.heading,event.title);
 project.sidebar={...sidebar,events:[{...event,date:from}]};
 texts.length=0;render();
 assert.ok(texts.some(([s])=>s===shot.heading));
 for(const patch of [{flags:[flag,flag]},{flags:[{...flag,from:'1861-02-29'}]},
  {flags:[{from,kind:'image',src:'https://example.org/f.png'}]},{flags:[{from,kind:'us',rows:[0],stripes:13}]},
  {periods:[{...period,text:'字'.repeat(43)}]},{periods:[{...period,title:'长'.repeat(11)}]},
  {events:[event,event]},{events:[{...event,detail:'字'.repeat(97)}]}])
  assert.throws(()=>validateSidebar({...sidebar,...patch}));
});

test('MODE-HISTORY-048 wraps one paragraph, migrates old drafts and keeps punctuation and years together',async()=>{
 const {validateSidebar,paragraph}=await loadTs('../../b-code-历史地图/contracts/history-sidebar.ts');
 const {sidebarLines,drawSidebarText}=await loadTs('../../b-code-历史地图/viewer/history-caption.ts');
 const {readHistorySidebar}=await loadTs('../../b-code-历史地图/host/history-sidebar.ts');
 const original=await readHistorySidebar(join(scriptFolder,'script.json'));
 const old={from:'1775-04-19',title:'测试',lines:['一段','旧版','文字。']};
 const converted=validateSidebar({...original,periods:[old]});
 assert.deepEqual(converted.periods,[{from:old.from,title:old.title,text:'一段旧版文字。'}]);
 assert.equal(old.lines.length,3);
 assert.equal(paragraph('  甲。\r\n 乙。 '),'甲。乙。');
 assert.equal(paragraph('New\nYork'),'New York');
 const calls=[];
 const ctx={measureText:s=>({width:[...s].reduce((n,c)=>n+(/\d/.test(c)?11:22),0)}),
   fillText:(s,x,y,w)=>calls.push([s,x,y,w])};
 assert.deepEqual(sidebarLines(ctx,'简短一句。'),['简短一句。']);
 const year='美国国会通过新法后，1854年的局势发生了变化。';
 assert.ok(sidebarLines(ctx,year).some(line=>line.includes('1854')));
 for(const text of [...original.periods.map(p=>p.text),year,'正'.repeat(42),'当时美国国会通过了《宅地法》，移民可向政府申请土地。']){
  const lines=sidebarLines(ctx,text);
  assert.ok(lines.length>=1&&lines.length<=3);
  assert.equal(lines.join(''),text);
  for(const line of lines)assert.doesNotMatch(line,/^[，。、！？）》；：”]|[《“（]$/);
  calls.length=0;
  drawSidebarText(ctx,text,252,-6);
  assert.deepEqual(calls,lines.map((s,i)=>[s,252,-6+32*i,276]));
 }
});

test('MODE-HISTORY-044 follows city-field seats in the shared event field and film, without land changes',async()=>{
 const {DATA}=await loadTs('../../b-code-共享组件/media/host/paths.ts');
 const {readHistoricalEventField}=await loadTs('../../b-code-历史地图/host/events.ts');
 const {payload:t}=await (await loadTs('../../b-code-历史地图/host/video-mode.ts')).readWestwardProject();
 const {HistoricalCityStore}=await loadTs('../../../2026-052-NomosCore/b-code-图引擎/server/historical-cities.ts');
 const cities=new HistoricalCityStore(join(DATA,'城市场'));
 const global=(await readHistoricalEventField()).events.filter(e=>e.id.startsWith('westward-seat-'));
 const shots=t.shots.filter(s=>s.ids[0]?.startsWith('westward-seat-'));
 assert.equal(global.length,12);
 // A new town record at the year boundary in Annapolis is not a relocation.
 assert.ok(!global.some(e=>e.date==='1784-01-01'));
 assert.deepEqual(shots.map(s=>s.ids[0]),global.map(e=>e.id));
 for(const [i,e] of global.entries()){
  const s=shots[i];
  assert.equal(s.date,e.date);
  assert.deepEqual(s.entry.coordinates,e.coordinates);
  assert.equal(s.heading,e.title);
  assert.deepEqual(s.entry.records,[]);
  const snapshot=cities.getYearSnapshot(+e.date.slice(0,4),e.date);
  const city=snapshot.major.filter(c=>c.capital&&Math.hypot(c.lon-e.coordinates[0],c.lat-e.coordinates[1])<.001);
  assert.equal(city.length,1,e.id);
  assert.ok(e.title.includes(city[0].zhName),e.id);
  assert.equal(s.category,i<6?'大陆会议驻地':i<10?'邦联国会驻地':'联邦迁都');
 }
 assert.equal(global[3].until,'1777-09-28');
 assert.deepEqual(global.at(-2).coordinates,[-75.1652,39.9526]);
 assert.deepEqual(global.at(-1).coordinates,[-77.0369,38.9073]);
});

test('MODE-HISTORY-039/051 uses shared events for all 409 readings and refreshes embedded previews',async()=>{
 const {readHistoricalEventField}=await loadTs('../../b-code-历史地图/host/events.ts');
 const {eventLines}=await loadTs('../../b-code-历史地图/viewer/history-caption.ts');
 const {payload:t}=await (await loadTs('../../b-code-历史地图/host/video-mode.ts')).readWestwardProject();
 const {events}=await readHistoricalEventField();
 const shared=new Map(events.filter(e=>e.series==='us-westward').map(e=>[e.id,e]));
 const reads=t.shots.filter(s=>s.entry);
 assert.equal(shared.size,413);
 assert.equal(reads.length,409);
 assert.equal(new Set(reads.map(s=>s.entry.detail)).size,reads.length);
 assert.equal(reads.filter(s=>s.heading.includes('脱离联邦')).length,11);
 const ctx={measureText:text=>({width:[...text].length*23})};
 for(const s of reads){
  const id=s.ids[0],e=shared.get(id);
  assert.ok(e,id);
  assert.equal(s.date,e.date,id);
  assert.equal(s.heading,e.title,id);
  assert.equal(s.entry.detail,e.description,id);
  assert.equal(s.entry.source,e.source,id);
  const lines=eventLines(ctx,e.description);
  assert.equal(lines.join(''),e.description,id);
  assert.ok(lines.length<=5,id);
  shared.delete(id);
 }
 assert.deepEqual([...shared.keys()].sort(),['westward-alaska-sale','westward-alaska-transfer',
  'westward-puerto-rico-cession','westward-puerto-rico-occupation']);
 const ks=t.events.find(e=>e.id==='state-ks');
 ks.title='旧标题';ks.description='旧文案。';
 const prepared=await historicalVideoMode.prepare(t,null);
 assert.ok(prepared.fingerprint.files.some(file=>file.endsWith('historical-events.json')));
 assert.deepEqual(prepared.identity.shots,t.shots);
});

test('MODE-HISTORY-057 follows dated wartime handovers through the Paris treaty',async()=>{
 const {payload:t}=await (await loadTs('../../b-code-历史地图/host/video-mode.ts')).readWestwardProject();
 const early=t.shots.filter(s=>s.entry&&s.date<'1784-01-01');
 const expected=[
  ['1776-07-02','westward-staten-landing'],
  ['1776-07-04','declaration-of-independence'],
  ['1776-08-30','westward-long-island-withdrawal'],
  ['1776-11-16','westward-manhattan-control'],
  ['1776-12-08','westward-newport-occupation'],
  ['1777-01-15','extent-1777-01-15'],
  ['1777-05-20','westward-dewitts-corner'],
  ['1779-10-25','westward-newport-evacuation'],
  ['1783-09-03','paris-treaty-us-britain'],
  ['1783-11-25','westward-new-york-evacuation'],
  ['1783-12-01','westward-staten-evacuation'],
 ];
 // Staten Island was occupied before the U.S. footprint starts.
 const changes=early.filter(s=>s.entry.records.some(id=>id.startsWith('extent:'))||
  s.ids[0]==='westward-staten-landing');
 assert.deepEqual(changes.map(s=>[s.date,s.ids[0]]),expected);
 assert.deepEqual(changes[0].entry.records,[]);
 for(const s of changes.slice(1))assert.ok(s.entry.records.includes('extent:'+s.date),s.date);
});

test('MODE-HISTORY-051 validates westward copy when reading the field, including offscreen events',async()=>{
 const {events}=await (await loadTs('../../b-code-历史地图/host/events.ts')).readHistoricalEventField();
 const e=events.find(e=>e.id==='westward-alaska-sale');
 const parse=patch=>parseHistoricalEventField({schemaVersion:1,events:[{...e,...patch}]});
 for(const patch of [{title:'短 标 题'}, {title:'长'.repeat(19)}, {description:'短'.repeat(63)+'。'},
  {description:'长'.repeat(96)+'。'}, {description:'缺'.repeat(70)}, {description:'换行\n'+e.description},
  {description:undefined}, {additionalSources:['file:///x']}])assert.throws(()=>parse(patch),/westward-alaska-sale/);
 parse({title:'美 俄签署条约',description:'字 '.repeat(64)+'。'});
 parse({title:'字'.repeat(18),description:'字'.repeat(95)+'！'});
});

test('MODE-HISTORY-058 classifies each westward reading once, independently of edited captions',async()=>{
 const {markerTitles}=await loadTs('../../../2026-052-NomosCore/b-code-图引擎/contracts/event-kinds.ts');
 const {payload:t}=await (await loadTs('../../b-code-历史地图/host/video-mode.ts')).readWestwardProject();
 const shared=t.events.filter(e=>e.series==='us-westward');
 const markerFor=id=>shared.find(e=>e.id===id)?.kind;
 assert.equal(shared.length,413);
 for(const e of shared)assert.ok(markerTitles[markerFor(e.id)],e.id);
 const reads=t.shots.filter(s=>s.entry);
 const counts={};
 for(const s of reads){
  const kind=markerFor(s.ids[0]);
  assert.equal(s.entry.pin.kind,kind);
  counts[kind]=(counts[kind]??0)+1;
 }
 assert.deepEqual(counts,{
  conflict:6,seat:12,claim:4,diplomacy:10,transfer:13,dispute:9,survey:42,law:11,
  ratification:13,union:32,secession:11,land:156,rights:35,relocation:24,taking:29,period:2,
 });
 assert.equal(markerFor('westward-treaty-greenville'),'land');
 assert.equal(markerFor('westward-land-r353'),'rights');
 assert.equal(markerFor('westward-act-black-hills'),'taking');
 assert.equal(markerFor('westward-treaty-new-echota'),'relocation');
 assert.equal(markerFor('westward-louisiana-purchase'),'diplomacy');
 assert.equal(markerFor('westward-lower-louisiana'),'transfer');
 assert.equal(markerFor('other-project'),undefined);
 const old=structuredClone(t);
 for(const s of old.shots)if(s.entry){
  s.entry.pin.angle=0;
  delete s.entry.pin.kind;
  s.heading='改写后的影片标题';
 }
 const restored=parseHistoricalTimeline(old).shots;
 assert.deepEqual(restored.map(s=>s.entry?.pin),t.shots.map(s=>s.entry?.pin));
 assert.ok(old.shots.every(s=>!s.entry||(!s.entry.pin.kind&&!s.entry.pin.angle)));
 assert.deepEqual(restored.map(s=>s.camera),old.shots.map(s=>s.camera));
});

test('MODE-HISTORY-058 each seal has a distinct drawing and animates its own strokes, with no persistent canvas state',async()=>{
 const {markerTitles}=await loadTs('../../../2026-052-NomosCore/b-code-图引擎/contracts/event-kinds.ts');
 const {drawEmblem}=await loadTs('../../b-code-共享组件/map/index.ts');
 function trace(kind,t){
  const ops=[];
  let depth=0;
  const ctx=new Proxy({
   globalAlpha:1,save(){depth++;},restore(){assert.ok(--depth>=0);},
  },{get:(o,k)=>o[k]??((...args)=>{
   assert.ok(args.every(Number.isFinite),kind);
   ops.push([k,...args]);
  })});
  drawEmblem(ctx,kind,t);
  assert.equal(depth,0);
  assert.ok(ops.some(([k])=>k==='stroke'||k==='fill'));
  return JSON.stringify(ops);
 }
 const marks=Object.keys(markerTitles).map(k=>{
  const end=trace(k,1);
  assert.notEqual(end,trace(k,.39),k);
  assert.equal(end,trace(k,1),k);
  return end;
 });
 assert.equal(new Set(marks).size,16);
});

test('MODE-HISTORY-058 keeps each emblem with its letter through later arrivals, swaps and reverse seeks',async()=>{
 const {payload:t}=await (await loadTs('../../b-code-历史地图/host/video-mode.ts')).readWestwardProject();
 const {journeyAt}=await loadTs('../../b-code-历史地图/contracts/journey.ts');
 const {eventSlots,eventPanelLayout}=await loadTs('../../b-code-历史地图/viewer/history-caption.ts');
 const {GlobeCamera,DEG}=await loadTs('../../b-code-共享组件/media/src/globe-math.ts');
 const kinds=new Map(t.events.map(e=>[e.id,e.kind]));
 const {sealOffset,sealRadius}=await loadTs('../../b-code-共享组件/map/index.ts');
 const globe=new GlobeCamera();globe.pitch=0;
 const [w,h]=t.resolution,edge=eventPanelLayout(w,h).left;
 const at=n=>eventSlots(journeyAt(t,n/t.fps));
 const arrivals=new Set();
 for(const s of t.shots){
  let last=-1,peak=0;
  for(let n=s.start;n<s.end;n++){
   const cue=journeyAt(t,n/t.fps),items=eventSlots(cue);
   const active=items.filter(m=>m.opacity>0);
   const m=items.find(item=>item.shot===s);
   if(m){
    assert.ok(m.progress>=last&&m.progress<=1&&m.seal<=1);
    if(peak===1)assert.equal(m.seal,1,s.heading);
    last=m.progress;peak=Math.max(peak,m.seal);
    arrivals.add(s.ids[0]);
   }
   globe.syncFromMercator(cue.camera);
   const f=globe.frame(w,h);
   function point(r,offset){
    const [lon,lat]=r.entry.coordinates,a=r.entry.pin.angle;
    const q=globe.projectLonLat(lon*DEG,lat*DEG,f);
    return [q.x+offset*Math.sin(a),q.y-offset*Math.cos(a)];
   }
   for(const item of active){
    const {shot:r}=item;
    assert.equal(item.kind,kinds.get(r.ids[0]));
    if(r!==s){
     assert.equal(item.progress,1,r.heading);
     assert.equal(item.seal,1,r.heading);
    }
    const [x,y]=point(r,sealOffset);
    assert.ok(Math.min(x,edge-x,y-(x<560?95:0),h-y)>sealRadius+2,r.heading);
    for(const other of active)if(item!==other){
     const [u,v]=point(other.shot,36),[a,b]=point(other.shot,sealOffset);
     assert.ok(Math.hypot(x-u,y-v)>sealRadius+25,r.heading+' / '+other.shot.heading);
     assert.ok(Math.hypot(x-a,y-b)>2*sealRadius,r.heading+' / '+other.shot.heading);
    }
   }
  }
  if(!s.entry)continue;
  assert.equal(peak,1,s.heading);
  assert.equal(last,1,s.heading);
  const mid=(s.start+s.end)>>1,sample=at(mid);
  at(s.end);at(s.start);
  assert.deepEqual(at(mid),sample);
 }
 assert.equal(arrivals.size,409);
});

test('MODE-HISTORY-060 a distant fourth arrival does not widen the current framing',async()=>{
 const {resolveHistory}=await loadTs('../../b-code-历史地图/host/history-shots.ts');
 async function framing(distant){
  const {payload:t}=historyFixture();
  const d=t.direction;
  d.majorEvents=[];d.changes=[];d.read=18;
  t.events=Array.from({length:8},(_,i)=>({...t.events[0],id:'e'+i,date:'1900-0'+(i+1)+'-01',
   coordinates:i===distant?[18,37]:[10+i*.1,45]}));
  await resolveHistory(t);
  return t.shots.filter(s=>s.entry)[1].camera;
 }
 const local=await framing(-1);
 assert.deepEqual(await framing(5),local);
 assert.ok((await framing(4)).scale>local.scale);
});

test('MODE-HISTORY-060 holds a three-event forecast across ABC swaps and protects the retiring seal',async()=>{
 const {payload:t}=await (await loadTs('../../b-code-历史地图/host/video-mode.ts')).readWestwardProject();
 const {journeyAt,parseShots,eventLetters}=await loadTs('../../b-code-历史地图/contracts/journey.ts');
 const {eventSlots,eventPanelLayout}=await loadTs('../../b-code-历史地图/viewer/history-caption.ts');
 const {GlobeCamera,DEG}=await loadTs('../../b-code-共享组件/media/src/globe-math.ts');
 const {sealOffset,sealRadius}=await loadTs('../../b-code-共享组件/map/index.ts');
 const reads=t.shots.filter(s=>s.entry),moves=reads.filter(s=>s.moveFrames);
 assert.equal(eventLetters,'ABC');
 assert.equal(reads.length,409);
 assert.equal(t.shots.at(-1).end,27372);
 assert.ok(moves.length>0&&moves.length<=100);
 const travel=t.shots.reduce((sum,s)=>sum+(s.moveFrames??0),0);
 assert.ok(travel<=t.shots.at(-1).end*.30);
 const [w,h]=t.resolution,right=eventPanelLayout(w,h).left,pad=sealOffset+sealRadius+3;
 const globe=new GlobeCamera();globe.pitch=0;
 const at=n=>journeyAt(t,n/t.fps);
 function check(shot){
  const [lon,lat]=shot.entry.coordinates;
  const p=globe.projectLonLat(lon*DEG,lat*DEG,globe.frame(w,h));
  assert.ok(p.visible&&Math.min(p.x,right-p.x,h-p.y,p.y-(p.x<560+pad?96:0))>=pad,shot.heading);
 }
 let last=reads[0],early=0;
 for(const s of moves){
  if(last!==reads[0]&&s.start-last.start<8*t.fps){
   // Only corrective pans or pullbacks may interrupt the nominal hold.
   assert.ok(s.camera.scale>=last.camera.scale&&s.start-last.start>=3*t.fps,s.date);
   early++;
  }
  if(s.camera.scale<last.camera.scale)assert.ok(last.camera.scale/s.camera.scale>=1.30,s.date);
  const start=s.start-s.moveFrames,middle=start+Math.floor(s.moveFrames/2);
  assert.deepEqual(at(start).camera,last.camera);
  assert.deepEqual(at(s.start).camera,s.camera);
  const midway=at(middle).camera;
  at(t.shots.at(-1).start);
  assert.deepEqual(at(middle).camera,midway);
  globe.syncFromMercator(s.camera);
  const i=reads.indexOf(s);
  for(const next of reads.slice(i+1,i+4))check(next);
  last=s;
 }
 assert.ok(early<=moves.length/4,'most moves must respect the eight-second hold');
 for(let n=0;n<t.shots.at(-1).end;n++){
  const cue=at(n);
  globe.syncFromMercator(cue.camera);
  for(const {shot} of eventSlots(cue))check(shot);
 }
 assert.throws(()=>parseShots([{...reads[0],moveFrames:1}],t.startDate,t.endDate),/运镜帧数/);
});

test('MODE-HISTORY-022/036 frames the active pins and two future arrivals throughout a continuous move',async()=>{
 const {payload:t}=await (await loadTs('../../b-code-历史地图/host/video-mode.ts')).readWestwardProject();
 const {journeyAt}=await loadTs('../../b-code-历史地图/contracts/journey.ts');
 const {GlobeCamera,DEG}=await loadTs('../../b-code-共享组件/media/src/globe-math.ts');
 const {eventSlots,eventPanelLayout}=await loadTs('../../b-code-历史地图/viewer/history-caption.ts');
 const globe=new GlobeCamera();globe.pitch=0;
 const [w,h]=t.resolution;
 const reads=t.shots.filter(s=>s.phase==='read');
 const tight=reads.find(s=>s.date==='1855-07-01'),wide=reads.find(s=>s.date==='1855-01-11');
 assert.ok(tight.camera.scale<wide.camera.scale*.55);
 assert.ok(reads.find(s=>s.date==='1857-09-24').camera.scale>tight.camera.scale*1.35);
 let prev;
 for(const [i,s] of t.shots.entries()){
  assert.ok(['read','opening','ending'].includes(s.phase));
  for(let n=s.start;n<s.end;n++){
   const cue=journeyAt(t,n/t.fps);
   if(prev){
    const move=Math.hypot(cue.camera.x-prev.x,cue.camera.y-prev.y,800*(cue.camera.scale-prev.scale));
    assert.ok(move/prev.scale<22,s.date+' jumped');
   }
   prev=cue.camera;
   globe.syncFromMercator(cue.camera);
   const f=globe.frame(w,h);
   const visible=eventSlots(cue).map(item=>item.shot);
   for(const r of [...visible,s,...reads.slice(i+1,i+3)]){
    if(!r.entry)continue;
    const [lon,lat]=r.entry.coordinates;
    const p=globe.projectLonLat(lon*DEG,lat*DEG,f);
    const a=r.entry.pin.angle,x=p.x+36*Math.sin(a),y=p.y-36*Math.cos(a);
    assert.ok(p.visible&&x>29&&x<eventPanelLayout(w,h).left-29&&y>(x<560?124:29)&&y<h-29,s.date+' '+r.heading);
   }
  }
 }
});

test('MODE-HISTORY-036 keeps letter pins between the open editor docks',async()=>{
 const {payload:t}=await (await loadTs('../../b-code-历史地图/host/video-mode.ts')).readWestwardProject();
 const {journeyAt,previewCamera}=await loadTs('../../b-code-历史地图/contracts/journey.ts');
 const {eventPanelLayout,eventSlots}=await loadTs('../../b-code-历史地图/viewer/history-caption.ts');
 const {sealOffset,sealRadius}=await loadTs('../../b-code-共享组件/map/index.ts');
 const {GlobeCamera,DEG}=await loadTs('../../b-code-共享组件/media/src/globe-math.ts');
 const globe=new GlobeCamera();globe.pitch=0;
 for(const [w,h] of [[1536,864],[1280,720],[1920,1080]]){
  const left=396,{left:panelLeft,scale}=eventPanelLayout(w,h,h-318);
  const right=Math.min(w-370,panelLeft);
  for(let n=0;n<t.shots.at(-1).end;n+=7){
   const cue=journeyAt(t,n/t.fps);
   globe.syncFromMercator(previewCamera(cue.camera,t.resolution,w,h,left,right));
   const f=globe.frame(w,h);
   const items=eventSlots(cue);
   for(const {shot,seal} of items){
    const [lon,lat]=shot.entry.coordinates;
    const p=globe.projectLonLat(lon*DEG,lat*DEG,f);
    const x=p.x+36*scale*Math.sin(shot.entry.pin.angle);
    assert.ok(p.visible&&x>left+28*scale&&x<right-28*scale,shot.heading);
    if(!seal)continue;
    const sx=p.x+sealOffset*scale*Math.sin(shot.entry.pin.angle);
    const sy=p.y-sealOffset*scale*Math.cos(shot.entry.pin.angle);
    assert.ok(Math.min(sx-left,right-sx,sy,h-sy)>(sealRadius+2)*scale,shot.heading);
    for(const {shot:r} of items)if(shot!==r){
     const [lng,lat]=r.entry.coordinates,angle=r.entry.pin.angle;
     const q=globe.projectLonLat(lng*DEG,lat*DEG,f);
     const d=Math.hypot(q.x+36*scale*Math.sin(angle)-sx,q.y-36*scale*Math.cos(angle)-sy);
     assert.ok(d>(sealRadius+25)*scale,shot.heading);
     const gap=Math.hypot(q.x+sealOffset*scale*Math.sin(angle)-sx,q.y-sealOffset*scale*Math.cos(angle)-sy);
     assert.ok(gap>2*sealRadius*scale,shot.heading+' / '+r.heading);
    }
   }
  }
 }
});

test('MODE-HISTORY-029/033 advances by event density and seeks to the first event on a shared day',async()=>{
 const {payload:t}=await (await loadTs('../../b-code-历史地图/host/video-mode.ts')).readWestwardProject();
 const {journeyAt,journeyTime}=await loadTs('../../b-code-历史地图/contracts/journey.ts');
 const day=n=>journeyAt(t,n/t.fps).date;
 const end=t.shots.at(-1).end;
 assert.equal(day(0),t.startDate);
 assert.equal(day(end-1),t.endDate);
 for(let i=1;i<end;i++)assert.ok(day(i)>=day(i-1));
 const reads=t.shots.filter(s=>s.phase==='read');
 for(let i=reads.length-1;i>=0;i--){
  const s=reads[i],cue=journeyAt(t,s.start/t.fps);
  assert.equal(cue.date,s.date);
  assert.deepEqual(cue.rows,reads.slice(Math.max(0,i-2),i+1).reverse());
  assert.deepEqual(cue.shown,cue.rows.flatMap(s=>s.ids));
  const frame=Math.round(journeyTime(t,s.date)*t.fps);
  assert.equal(day(frame),s.date);
  if(frame>0)assert.ok(day(frame-1)<s.date);
  if(reads[i+1]?.date===s.date)assert.equal(day(s.end-1),s.date);
 }
 const treaty=reads.find(s=>s.ids[0]==='westward-treaty-greenville');
 assert.ok(day(treaty.start+2*t.fps)>treaty.date);
 const delta=(a,b)=>journeyTime(t,b)-journeyTime(t,a);
 assert.ok(delta('1889-11-02','1889-11-11')>delta('1897-06-07','1899-10-20'));
 assert.equal(journeyAt(t,t.duration).rows.length,3);
});

test('MODE-HISTORY-032/035/037 keeps each letter, direction and panel slot for three events, even on a reverse seek',async()=>{
 const {payload:t}=await (await loadTs('../../b-code-历史地图/host/video-mode.ts')).readWestwardProject();
 const {journeyAt}=await loadTs('../../b-code-历史地图/contracts/journey.ts');
 const {eventSlots}=await loadTs('../../b-code-历史地图/viewer/history-caption.ts');
 const reads=t.shots.filter(s=>s.entry);
 const at=n=>eventSlots(journeyAt(t,n/t.fps));
 const ids=items=>items.map(r=>[r.letter,r.shot.ids[0]]);
 for(const [i,s] of reads.entries()){
  const before=at(s.start-1),after=at(s.end-1);
  const slot=i%3;
  assert.equal(after[slot].shot,s);
  assert.equal(after[slot].letter,'ABC'[slot]);
  assert.equal(after[slot].emphasis,1);
  assert.equal(after[slot].opacity,1);
  assert.equal(new Set(after.map(r=>r.letter)).size,Math.min(i+1,3));
  if(i>=3){
   assert.deepEqual(ids(at(s.start)),ids(before));
   assert.equal(before[slot].shot,reads[i-3]);
   assert.ok(at(s.start+2)[slot].opacity<1);
  }
  for(const item of before){
   if(item.slot===slot)continue;
   for(const n of [s.start,s.start+6,s.end-1]){
    const retained=at(n)[item.slot];
    assert.equal(retained.shot,item.shot);
    assert.equal(retained.letter,item.letter);
    assert.equal(retained.opacity,1);
   }
  }
  assert.deepEqual(at(s.end-1),after);
 }
 assert.deepEqual(ids(at(t.shots.at(-1).end-1)),ids(at(reads.at(-1).end-1)));
 const invalid=structuredClone(t);
 invalid.shots[0].entry.pin.slot=3;
 assert.throws(()=>parseHistoricalTimeline(invalid),/事件指针/);
 const legacy=structuredClone(t);
 legacy.shots.filter(s=>s.entry).forEach((s,i)=>s.entry.pin.slot=i%4);
 assert.deepEqual(parseHistoricalTimeline(legacy).shots,t.shots);
 assert.equal(legacy.shots[3].entry.pin.slot,3);
});

test('MODE-HISTORY-037 fades one slot gradually while keeping its frame and the other two entries stable',async()=>{
 const {payload:t}=await (await loadTs('../../b-code-历史地图/host/video-mode.ts')).readWestwardProject();
 const {journeyAt}=await loadTs('../../b-code-历史地图/contracts/journey.ts');
 const {eventSlots}=await loadTs('../../b-code-历史地图/viewer/history-caption.ts');
 const reads=t.shots.filter(s=>s.entry);
 const start=reads.find(s=>s.ids.includes('westward-treaty-greenville')).start;
 const at=n=>eventSlots(journeyAt(t,(start+n)/t.fps));
 const slot=at(36).findIndex(r=>r.emphasis===1);
 const old=at(0)[slot],latest=at(36)[slot];
 assert.notEqual(old.shot,latest.shot);
 assert.equal(old.letter,latest.letter);
 assert.equal(latest.detailOpacity,1);
 assert.ok(at(6)[slot].opacity>.4&&at(6)[slot].opacity<.7);
 const entering=at(21)[slot];
 assert.equal(entering.shot,latest.shot);
 assert.ok(entering.detailOpacity>0&&entering.detailOpacity<entering.opacity&&entering.opacity<1);
 assert.ok(at(33)[slot].detailOpacity<1);
 for(let n=0;n<=36;n++){
  const items=at(n);
  assert.equal(items[slot].badgeOpacity,1);
  assert.equal(new Set(items.map(item=>item.letter)).size,3);
  for(const item of items){
   if(item.slot!==slot){
    assert.equal(item.shot,at(0)[item.slot].shot);
    assert.equal(item.detailOpacity,1);
   }
  }
  if(n){
   const prev=at(n-1)[slot],now=items[slot];
   assert.ok(Math.abs(prev.opacity-now.opacity)<.13);
   if(prev.shot!==now.shot)assert.ok(prev.opacity<.03&&now.opacity<.03);
  }
 }
 assert.deepEqual(at(21)[slot],entering);
 for(const s of reads.slice(3)){
  const settled=s.start+Math.ceil((s.end-s.start)*.75);
  const item=eventSlots(journeyAt(t,settled/t.fps))[s.entry.pin.slot];
  assert.equal(item.shot,s);
  assert.equal(item.detailOpacity,1);
 }
});

test('MODE-HISTORY-026/040 keeps secession light across the change of owner and other pulses inside the host field',async()=>{
 const {readWestwardProject}=await loadTs('../../b-code-历史地图/host/video-mode.ts');
 const {journeyAt,journeyTime}=await loadTs('../../b-code-历史地图/contracts/journey.ts');
 const {compilePolityField,resolvePolityFlash,claimed}=await loadTs('../../../2026-052-NomosCore/b-code-图引擎/src/polity-partitions.ts');
 const {compileFlashes,createDepartureEffect}=await loadTs('../../b-code-历史地图/viewer/history-changes.ts');
 const {historyAssetPath}=await loadTs('../../b-code-共享组件/media/host/paths.ts');
 const read=async name=>JSON.parse(await fields.readFile(historyAssetPath(name+'.json'),'utf8'));
 const {payload:t}=await readWestwardProject();
 const [polity,areas,states,parcels]=await Promise.all(['polity-subdivision','history-footprints','history-state-changes','westward-parcels'].map(read));
 const periods=areas.USA;
 assert.equal(parcels.events.length,420);
 assert.equal(parcels.events.filter(e=>e.date==='1795-08-03').length,17);
 assert.ok(parcels.events.some(e=>e.id==='westward-land-r598'&&e.description.includes('黑山')));
 // Flashes consume the full transfer list independently of the visible plan.
 const transfer=polity.spans.find(s=>s.id);
 const {at:field}=compilePolityField({...polity,inks:['claimed'],
  plan:[[Date.parse(transfer.start)/86400000,transfer.first,transfer.count,0]]},{claimed});
 const {usLandChanges}=await loadTs('../../b-code-历史地图/viewer/north-america.ts');
 const changes=usLandChanges(periods,states,t);
 const flash=compileFlashes(field(t.startDate),changes);
 const lit=(day,offset=0)=>{
  const time=journeyTime(t,day)+offset/t.fps;
  const f=journeyAt(t,time);
  const base=field(f.date),frame={regionFill:true,politySubdivision:base,polityFlash:flash(t,f)};
  resolvePolityFlash(frame);
  const shown=frame.politySubdivision;
  assert.equal(shown.literalInk,base.literalInk);
  assert.equal(shown.spans[0],base.spans[0]);
  if(shown.spans.length===base.spans.length)assert.equal(shown,base);
  return shown.spans.filter(s=>s.flash);
 };
 const transfers=polity.spans.filter(s=>s.id);
 assert.ok(transfers.length>380);
 for(const s of transfers){
  const moment=journeyTime(t,s.until);
  assert.ok(journeyAt(t,moment).date>=s.until&&journeyAt(t,moment-1/t.fps).date<s.until,s.id);
  const pulse=lit(s.until).find(r=>r.first===s.first);
  assert.deepEqual(pulse?.ink,{rgb:[255,255,255],alpha:1},s.id);
  assert.ok(lit(s.until,t.fps).some(r=>r.first===s.first));
  assert.ok(!lit(s.until,Math.round(1.2*t.fps)).some(r=>r.first===s.first));
 }
 let first=Buffer.from(polity.vertices,'base64').length/8;
 const departures=t.shots.filter(s=>s.category==='南北战争');
 assert.equal(departures.length,11);
 // The old owner's stencil must not contribute a second flash. Other
 // changes can overlap this interval, notably Kansas before Texas.
 const bordersOnly=compileFlashes({...field(t.startDate),transfers:[]},{...changes,states:{}});
 const draw=createDepartureEffect(changes);
 const oldPath=globalThis.Path2D;
 globalThis.Path2D=class {
  area=0;vertices=0;
  moveTo(x,y){this.start=this.last=[x,y];this.vertices++;}
  lineTo(x,y){this.area+=this.last[0]*y-this.last[1]*x;this.last=[x,y];this.vertices++;}
  closePath(){this.lineTo(...this.start);}
 };
 try{
  for(const s of departures){
   const at=s.start;
   assert.ok(journeyAt(t,(at-1)/t.fps).date<s.date);
   assert.equal(journeyAt(t,at/t.fps).date,s.date);
   const raw=Buffer.from(periods.find(p=>p.start===s.date).lossMesh,'base64');
   const points=new Float32Array(raw.buffer,raw.byteOffset,raw.length/4);
   let area=0;
   for(let i=0;i<points.length;i+=2){
    const j=i%6===4?i-4:i+2;
    area+=points[i]*points[j+1]-points[i+1]*points[j];
   }
   function sample(n,regionFill=true){
    const cue=journeyAt(t,(at+n)/t.fps);
    let alpha=0;
    draw({state:{regionFill,politySubdivision:field(cue.date)},project:p=>p,
     ctx:{save(){},restore(){},fill(path){
      assert.ok(path.vertices<points.length/2);
      assert.ok(Math.abs(path.area-area)<Math.abs(area)*1e-8,s.date);
      assert.equal(this.fillStyle,'white');
      alpha=this.globalAlpha;
     }}},t,cue);
    return alpha;
   }
   const rise=Math.round(.24*t.fps),end=Math.round(1.2*t.fps)-rise;
   assert.equal(sample(0,false),0);
   assert.equal(sample(-rise-1),0);
   assert.ok(sample(-rise)>0&&sample(-rise)<sample(-2));
   assert.equal(sample(-1),1);
   assert.equal(sample(0),1);
   assert.ok(sample(6)<1&&sample(6)>sample(18)&&sample(18)>0);
   assert.equal(sample(end),0);
   assert.equal(sample(-1),1);
   for(let n=-Math.round(1.2*t.fps);n<=Math.round(1.2*t.fps);n++){
    assert.equal(bordersOnly(t,journeyAt(t,(at+n)/t.fps)),undefined,s.date+' '+n);
   }
  }
 }finally{
  if(oldPath===undefined)delete globalThis.Path2D;else globalThis.Path2D=oldPath;
 }
 for(const item of periods){
  if(departures.some(s=>s.date===item.start))continue;
  for(const [mesh,n] of [[item.mesh,0],[item.lossMesh,-1]]){
   if(!mesh)continue;
   assert.ok(lit(item.start,n).some(s=>s.first===first),item.start);
   first+=Buffer.from(mesh,'base64').length/8;
  }
 }
 for(const [day,mesh] of Object.entries(states)){
  assert.ok(lit(day).some(s=>s.first===first),day);
  first+=Buffer.from(mesh,'base64').length/8;
 }
 const active=lit('1795-08-03');
 assert.equal(active.length,17);
 assert.ok(lit('1795-08-03',20).every(s=>s.ink.alpha>0&&s.ink.alpha<1));
 assert.equal(lit('1795-08-03',36).length,0);
 assert.deepEqual(lit('1795-08-03'),active);
 assert.ok(!field('1795-08-03').spans.some(s=>s.over));
});

test('MODE-HISTORY-014 separates dated cessions, reservations, unratified entries and reference areas',async()=>{
 const {landChanges,visibleChanges}=await loadTs('../../b-code-历史地图/viewer/north-america.ts');
 const {payload}=await readProductionScript();
 assert.equal(payload.landView,'changes');
 const cessions=parseHistoricalTimeline({...payload,landView:'cessions'});
 const active=await historicalVideoMode.prepare(cessions,{layers:{events:true,population:true,regionFill:false}});
 assert.deepEqual(active.persistedView.layers,{eventOverlay:true,populationOverlay:true,regionFill:false});
 assert.ok(active.fingerprint.files.some(p=>p.endsWith('north-america-history.json')));
 assert.throws(()=>parseHistoricalTimeline({...payload,landView:'modern'}),/北美土地专题/);
 const rows=landChanges([
  {id:'R449',kind:'us',events:[{date:'1878-06-18',kind:'cession'},{date:'1864-05-05',kind:'reserve',until:'1878-06-18'}]},
  {id:'test',kind:'us',events:[{date:'1878-06-18',kind:'unratified'},{date:'1878-06-19',kind:'record'}]},
  {id:'reference',kind:'homeland',start:'1500-01-01',until:'2001-01-01'},
  {id:'area',kind:'dispute',start:'1783-09-03',until:'1842-08-09'},
  {id:'site',kind:'treaty_site',start:'1850-04-29',until:'1850-04-30'},
 ]);
 const kinds=(date,view='changes')=>visibleChanges(rows,date,view).map(r=>r.kind);
 assert.deepEqual(kinds('1842-08-08','frontiers'),['dispute']);
 assert.deepEqual(kinds('1842-08-09','frontiers'),[]);
 assert.deepEqual(kinds('1850-04-29','treaties'),['treaty_site']);
 assert.deepEqual(kinds('1850-04-30','treaties'),[]);
 assert.deepEqual(kinds('1878-06-17'),['reserve']);
 assert.deepEqual(kinds('1878-06-17','cessions'),[]);
 assert.deepEqual(kinds('1878-06-18','cessions'),['cession']);
 assert.deepEqual(kinds('1878-06-18'),['cession','unratified']);
 assert.deepEqual(kinds('1878-06-19'),['cession','record']);
 assert.deepEqual(kinds('1878-06-20'),['cession']);
 assert.deepEqual(kinds('1900-12-31','homelands'),['homeland']);
 assert.deepEqual(kinds('1900-12-31','off'),[]);
});

test('MODE-HISTORY-015 MODE-HISTORY-016 applies the transfer date before state shading and reverses when scrubbing backwards',async()=>{
 const {createLandLayer}=await loadTs('../../b-code-历史地图/viewer/north-america.ts');
 const {compilePolityField,admitted,claimed}=await loadTs('../../../2026-052-NomosCore/b-code-图引擎/src/polity-partitions.ts');
 const compilePolity=source=>compilePolityField(source,{admitted,claimed}).at;
 const {payload}=await readProductionScript();
 const spans=[
  {code:'ga',start:'1788-01-02',until:'1901-01-01'},
  {code:'oh',start:'1803-03-01',until:'1901-01-01'},
  {id:'R7',until:'1790-08-07'},{id:'R11',until:'1795-08-03'},{id:'R598',until:'1877-02-28'},
 ].map((s,i)=>({...s,first:i*3,count:3}));
 const day=date=>Date.parse(date)/86400000;
 const polity={owner:payload.regionCountry,origin:[0,0],spans,vertices:Buffer.alloc(spans.length*24).toString('base64'),
  inks:['admitted','claimed'],plan:[
   [day('1776-07-04'),6,9,1],[day('1788-01-02'),0,3,0,6,9,1],[day('1790-08-07'),0,3,0,9,6,1],
   [day('1795-08-03'),0,3,0,12,3,1],[day('1803-03-01'),0,6,0,12,3,1],[day('1877-02-28'),0,6,0]]};
 const field=compilePolity(polity);
 function status(day){
  return field(day).spans.map(({first,count})=>[first,count]);
 }
 assert.deepEqual(status('1790-08-06'),[[0,3],[6,9]]);
 assert.deepEqual(status('1790-08-07'),[[0,3],[9,6]]);
 assert.deepEqual(status('1795-08-03'),[[0,3],[12,3]]);
 assert.deepEqual(status('1803-03-01'),[[0,6],[12,3]]);
 assert.equal(field('1803-03-01'),field('1876-09-26'));
 assert.deepEqual(status('1877-02-28'),[[0,6]]);
 assert.deepEqual(status('1787-12-31'),[[6,9]]);
 assert.equal(field('1787-12-31').vertices,field('1877-02-28').vertices);
 const layer=createLandLayer({version:4,features:[{id:'R11',kind:'us',events:[{date:'1795-08-03',kind:'cession'}]}]});
 // No canvas, country readback or projection should be needed during playback.
 for(const view of ['changes','cessions'])layer.draw(null,null,1920,1080,'1803-03-01',view);
 assert.throws(()=>compilePolity({...polity,vertices:''})('1803-03-01'),/分区数据不完整/);
});

test('MODE-HISTORY-028 keeps host fields, colours and labels intact outside a timed flash',async()=>{
 const {createChangeOverlay}=await loadTs('../../b-code-历史地图/viewer/history-changes.ts');
 const {historicalFrameView}=await loadTs('../../b-code-历史地图/viewer/render-layers.ts');
 const {payload:t}=await (await loadTs('../../b-code-历史地图/host/video-mode.ts')).readWestwardProject();
 const {journeyAt}=await loadTs('../../b-code-历史地图/contracts/journey.ts');
 const cue=journeyAt(t,0);
 const frame={regionFill:true,administrativeLabels:true,polityPigments:{Canada:{rgb:[1,2,3]}},
  provinceAtlas:{countryCode:'USA'},politySubdivision:{owner:t.regionCountry,vertices:new Float32Array(),spans:[]}};
 const expected=structuredClone(frame);
 const apply=createChangeOverlay({periods:[],states:{}});
 for(const landView of ['changes','cessions','off','homelands','frontiers','treaties']){
  apply(frame,{...t,landView},cue);
  assert.deepEqual(frame,expected);
 }
 const layers={terrainPrediction:'local',height:false,landscape:true,economy:true,water:false,traffic:true,cities:false,
  divides:true,regionFill:false,borders:true,events:false,population:true,ethnicity:true};
 const cfg={mapStyle:'jade',blend:{water:.73,regionFill:.5},layers,historyDate:'1930-01-01',camera:{x:0,y:0,scale:1}};
 const view=historicalFrameView(cfg);
 assert.deepEqual(view.layers,layers);
 assert.equal(view.mapStyle,cfg.mapStyle);
 assert.deepEqual(view.blend,cfg.blend);
 assert.equal(view.historyDate,undefined);
 assert.equal(view.camera,undefined);
 const legacy=historicalFrameView({layers:{waterOverlay:false,eventOverlay:true,events:false}});
 assert.equal(legacy.layers.water,false);
 assert.equal(legacy.layers.events,false);
});

test('MODE-HISTORY-041 keeps one afternoon sun for the entire mainland even when the land layer is hidden',async()=>{
 const {historicalFilmLighting,historicalFrameView}=await loadTs('../../b-code-历史地图/viewer/render-layers.ts');
 const {DEG,SOLAR_DECLINATION:d}=await loadTs('../../../2026-052-NomosCore/b-code-图引擎/src/globe.ts');
 const {payload:t}=await (await loadTs('../../b-code-历史地图/host/video-mode.ts')).readWestwardProject();
 const {footprintFile}=await loadTs('../../b-code-历史地图/host/history-shots.ts');
 const periods=JSON.parse(await fields.readFile(footprintFile,'utf8'))[t.direction.home];
 const saved={globeLighting:'studio',sunLon:73,sunLonFromScene:true,layers:{regionFill:false,events:true}};
 const light=historicalFilmLighting({...t,landView:'off'},t.shots[0].camera,periods);
 const view={...historicalFrameView(saved),...light};
 assert.equal(view.globeLighting,'solar');
 assert.equal(view.sunLonFromScene,false);
 assert.equal(saved.sunLon,73);
 assert.deepEqual(view.layers,saved.layers);
 assert.deepEqual(historicalFilmLighting(t,t.shots.at(-1).camera,periods),light);
 const mainland=periods.filter(p=>p.start<=t.endDate&&p.until>t.startDate).flatMap(p=>p.outline);
 const min=Math.min(...mainland.map(([x,y])=>Math.asin(Math.sin(y*DEG)*Math.sin(d)
  +Math.cos(y*DEG)*Math.cos(d)*Math.cos((x-light.sunLon)*DEG))/DEG));
 assert.ok(Math.abs(min-filmMinSunElevationDeg)<1e-6);
 assert.ok(light.sunLon<Math.min(...mainland.map(([x])=>x)));
});

test('MODE-HISTORY-041 includes the last day, excludes expired borders and falls back to the photo dusk framing',async()=>{
 const {historicalFilmLighting}=await loadTs('../../b-code-历史地图/viewer/render-layers.ts');
 const {DEG,lonLatToMercator,sunsetLongitudeForView}=await loadTs('../../b-code-共享组件/media/src/globe-math.ts');
 const camera={x:0,y:0,scale:1800},t={startDate:'1800-01-01',endDate:'1801-01-01',resolution:[1920,1080]};
 const periods=[
  {start:'1799-01-01',until:t.startDate,outline:[[35,10]]},
  {start:t.startDate,until:t.endDate,outline:[[-85,35]]},
  {start:t.endDate,until:'1802-01-01',outline:[[-72,25]]},
  {start:'1802-01-01',until:'1803-01-01',outline:[[51,12]]},
 ];
 const rings=periods.slice(1,3).map(p=>p.outline.map(([lon,lat])=>{
  const {x,y}=lonLatToMercator(lon*DEG,lat*DEG);
  return [x,y];
 }));
 const expected=filmSunLongitude(rings.flat());
 assert.ok(Math.abs(historicalFilmLighting(t,camera,periods).sunLon-expected)<1e-9);
 const boundaries=[{from:t.startDate,until:t.endDate,territories:[{rings}]}];
 assert.equal(historicalFilmLighting({...t,boundaries},camera).sunLon,expected);
 assert.equal(historicalFilmLighting(t,camera).sunLon,sunsetLongitudeForView(camera,...t.resolution,.82*2-1));
});

test('MODE-HISTORY-013 frames the North American mainland, Arctic and island margins',async()=>{
 const {frameHistoricalMap}=await loadTs('../../b-code-历史地图/viewer/entry.ts');
 const {payload}=await readProductionScript();
 const [width,height]=payload.resolution;
 const {globe}=frameHistoricalMap(payload,width,height);
 const frame=globe.frame(width,height);
 for(const [lon,lat] of [[173,52],[-169,66],[-11.5,81],[-70,83],[-61,10],[-78,7.2],[-64.7,32.3],[-52.7,47.6]]){
  const p=globe.projectLonLat(lon*Math.PI/180,lat*Math.PI/180,frame);
  assert.ok(p.visible&&p.x>32&&p.x<width-32&&p.y>44&&p.y<height-44,JSON.stringify({lon,lat,p}));
 }
});

test('MODE-HISTORY-013 bounds the polar repair to the visible rim at half resolution',async()=>{
 const {frameHistoricalMap}=await loadTs('../../b-code-历史地图/viewer/entry.ts');
 const {arcticRegion}=await loadTs('../../b-code-历史地图/viewer/render-layers.ts');
 const {payload}=await readProductionScript();
 const {globe}=frameHistoricalMap(payload,1920,1080);
 const frame=globe.frame(1920,1080);
 const pole=globe.projectLonLat(0,Math.PI/2,frame);
 const rect=arcticRegion({width:960,height:540},globe,frame);
 assert.ok(rect&&rect.rim.length>=6&&rect.rim.length<=96);
 assert.ok(rect.x<=pole.x/2&&pole.x/2<rect.x+rect.width);
 assert.ok(rect.y<=pole.y/2&&pole.y/2<rect.y+rect.height);
 for(const [i,v] of rect.rim.entries())assert.ok(v>=0&&v<(i%2?rect.height:rect.width));
});

test('MODE-HISTORY-004 stages explicit boundary periods and preserves empty production data',async()=>{
 const {payload}=await readProductionScript();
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
 const {payload}=await readProductionScript();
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
 // Explicit event arrays on the original linear timeline retain the two-second display window.
 const timeline=parseHistoricalTimeline({...payload,direction:undefined,duration:120,events:[{...yorktown,until:'1781-11-03'},declaration]});
 assert.deepEqual(historicalEventsAt(timeline,'1776-07-03'),[]);
 assert.deepEqual(historicalEventsAt(timeline,'1776-07-04'),[declaration]);
 assert.deepEqual(historicalEventsAt(timeline,'1781-10-18'),[]);
 assert.equal(historicalEventsAt(timeline,'1781-11-02')[0].id,yorktown.id);
 assert.deepEqual(historicalEventsAt(timeline,'1781-11-03'),[]);
 for(const [patch,message] of [
  [{date:'1775-04-18'},/超出项目时间轴/],
  [{until:yorktown.date},/结束日须晚于/],
  [{coordinates:[120,100]},/经纬度/],
  [{source:'javascript:alert(1)'},/HTTPS/],
  [{description:' '},/事件描述/],
  [{id:declaration.id},/ID 须唯一/],
 ]){
  assert.throws(()=>parseHistoricalTimeline({...payload,events:[declaration,{...yorktown,...patch}]}),message);
 }
 assert.equal(parseHistoricalTimeline({...payload,events:undefined}).events,undefined);
 const dir=await mkdtemp(join(scratchDirectory(),'nomos-historical-events-'));
 t.after(()=>rm(dir,{force:true,recursive:true}));
 const prepared=await historicalVideoMode.prepare(timeline,null);
 const file=await prepared.stage(dir);
 assert.deepEqual(JSON.parse(await readFile(join(dir,file),'utf8')).events,timeline.events);
});

test('MODE-HISTORY-019 matches an inspector parcel by ID only on the relevant row and retains its group title',async()=>{
 const {parcelEvent}=await loadTs('../../b-code-历史地图/viewer/north-america.ts');
 const field=parseHistoricalEventField({schemaVersion:1,events:[{
  id:'westward-land-r24',date:'1795-08-03',title:'R24 芝加哥河口',groupTitle:'格林维尔条约 · {count}块',
  description:'芝加哥河口',coordinates:[-87.67,41.86],source:'https://www.loc.gov/item/13023487/',
 }]});
 const byId=new Map(field.events.map(e=>[e.id,e]));
 const row={kind:'cession',feature:{id:'R24',kind:'us'}};
 assert.equal(parcelEvent(row,byId).groupTitle,'格林维尔条约 · {count}块');
 assert.equal(parcelEvent({...row,kind:'reserve'},byId),undefined);
 assert.equal(parcelEvent({...row,feature:{id:'R240',kind:'us'}},byId),undefined);
});

test('MODE-HISTORY-018 separates nearby shared events without changing anchors or unrelated labels',async()=>{
 const {MapEventBoxLayer}=await loadTs('../../b-code-历史地图/src/viewer-runtime.ts');
 const labels=[],ctx={save(){},restore(){},measureText:text=>({width:13*text.length}),
  fillRect(){},strokeRect(){},fillText:(text,x,y)=>labels.push({text,x,y})};
 const boxes=['黑脚族协议','贝尔克纳普堡协议','温泉购地','远处交接'].map((text,i)=>({text,x:i===3?400:90+i*10,y:20+i,alpha:1}));
 const original=structuredClone(boxes);
 new MapEventBoxLayer().draw(ctx,boxes,null,null,500,100,'1');
 assert.deepEqual(boxes,original);
 assert.deepEqual(labels.map(e=>e.text),boxes.map(e=>e.text));
 assert.deepEqual(labels.map(e=>e.y),[20,48,76,23]);
});

test('MAP-TIMELINE-013 advances calendar months and retains each monthly event for five seconds',async()=>{
 const {MonthlyEvents}=await loadTs('../../b-code-历史地图/viewer/monthly-events.ts');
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
  export {planWestwardTerrain,lookAheadWestward,filterWestwardResidual,terrainSuperResolutionEnabled,WestwardTerrainWindow} from '../b-code-历史地图/viewer/westward-terrain-window.ts';
  export {nearestTerrainChart,projectTerrain,terrainNativeLatitude,westwardTileAvailable,westwardTileBatchSize,westwardTileMetres,westwardTileSide} from '../b-code-历史地图/contracts/westward-terrain.ts';
  export {lonLatToMercator} from '../b-code-共享组件/media/src/globe-math.ts';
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

test('MODE-HISTORY-042 keeps US claims, negotiating lines, occupation and awards on independent dates',async()=>{
 const {activeBorders}=await loadTs('../../b-code-历史地图/viewer/northern-borders.ts');
 const {readFrontiers}=await loadTs('../../b-code-共享组件/media/host/paths.ts');
 const {version,features}=await readFrontiers(fields.readFile);
 assert.equal(version,1);
 const names=(day,mode='changes')=>activeBorders(features,day,mode).map(r=>r.id.slice('us-border-'.length));
 const has=(day,id,mode)=>names(day,mode).includes(id);
 for(const r of features){
  assert.ok(r.source.startsWith('https://')&&r.start<r.until&&r.geometry.coordinates.length);
  assert.ok(activeBorders(features,r.start,'frontiers').includes(r),r.id);
  assert.ok(!activeBorders(features,r.until,'frontiers').includes(r),r.id);
 }
 assert.ok(has('1783-09-03','maine-early')&&!has('1798-10-24','maine'));
 assert.ok(has('1798-10-25','maine')&&has('1839-05-01','madawaska')&&has('1839-05-01','aroostook'));
 assert.ok(!has('1842-08-09','maine')&&has('1842-08-09','maine-treaty'));
 assert.ok(has('1818-10-20','open')&&!has('1818-10-20','polk'));
 assert.ok(has('1827-08-06','rush')&&has('1844-09-20','calhoun'));
 assert.ok(has('1845-07-20','polk')&&!has('1845-07-20','american-plan'));
 assert.ok(has('1845-07-20','american-plan','frontiers')&&has('1845-07-20','british-plan','frontiers'));
 assert.ok(!has('1845-08-30','american-plan','frontiers')&&has('1845-08-30','polk'));
 const day=names('1846-06-14');
 assert.ok(day.includes('polk')&&day.includes('open'));
 assert.ok(!has('1846-06-15','polk')&&has('1846-06-15','islands'));
 assert.ok(has('1859-07-27','us-camp')&&!has('1860-03-22','english-camp'));
 assert.ok(has('1860-03-23','english-camp')&&has('1872-10-20','rosario'));
 assert.ok(!has('1872-10-21','islands')&&has('1872-10-21','award'));
 assert.ok(has('1872-11-24','english-camp')&&!has('1872-11-25','english-camp'));
 assert.ok(has('1899-10-20','chilkoot')&&has('1899-10-20','white')&&has('1899-10-20','dalton'));
 assert.deepEqual(day,names('1846-06-14'));
 for(const mode of ['off','treaties','cessions','homelands'])assert.deepEqual(names('1845-07-20',mode),[]);
 const {payload:t}=await (await loadTs('../../b-code-历史地图/host/video-mode.ts')).readWestwardProject();
 const shot=id=>t.shots.find(s=>s.ids.includes('westward-'+id));
 for(const id of ['st-croix','oregon-london','oregon-renewal','aroostook','oregon-basin','oregon-polk',
  'oregon-offer','oregon-withdrawal','san-juan-channels','pig-war','san-juan-camps','washington-arbitration','lynn-canal']){
  assert.ok(shot(id)?.entry&&shot(id).category!=='领土交接',id);
 }
 assert.match(shot('san-juan').entry.detail,/依据《华盛顿条约》/);
 assert.match(shot('oregon-withdrawal').entry.detail,/54度40分/);
 assert.ok(!t.shots.some(s=>s.entry?.detail?.includes('否则开战')));
});

test('MODE-HISTORY-049 aligns inset edges with the loaded HUD and sidebar, clearing editor tools',async()=>{
 const {insetLayout}=await loadTs('../../b-code-历史地图/viewer/inset.ts');
 const {eventPanelLayout}=await loadTs('../../b-code-历史地图/viewer/history-caption.ts');
 const {createCornerHud}=await loadTs('../../b-code-共享组件/map/index.ts');
 const required=(value,expected)=>assert.ok(Math.abs(value-expected)<1e-6,[value,expected]);
 const ctx=new Proxy({},{get:(target,key)=>target[key]??(()=>{})});
 const canvas={style:{},getContext:()=>ctx,getAttribute(){},setAttribute(){}};
 const left={style:{}},date={style:{}},logo={naturalWidth:0,naturalHeight:0};
 const paint=createCornerHud(canvas,left,date,logo);
 const rect=()=>({x:parseFloat(left.style.left),width:parseFloat(left.style.width)+parseFloat(date.style.width)});
 const render=w=>paint(w,w,{scale:800},0,1845,0,'1845-08-30');
 render(1920);
 const before=rect().width;
 Object.assign(logo,{naturalWidth:360,naturalHeight:340});
 render(1920);
 required(rect().width,before+44*360/340);
 for(const [w,h] of [[1280,720],[1920,1080],[3840,2160]]){
  render(w);
  const hud=rect(),right=eventPanelLayout(w,h);
  for(const [title,caption] of [[true,true],[true,false],[false,false]]){
   const box=insetLayout(w,h,title,caption,{hud});
   required(box.x,hud.x);
   required(box.x+432*box.scale,hud.x+hud.width);
   required(box.y+box.cardHeight*box.scale,right.top+right.height);
  }
 }
 render(1600);
 const dock={top:417,right:396,bottom:918},hud=rect();
 const stacked=insetLayout(1600,940,true,true,{hud,dock});
 required(stacked.x,hud.x);
 assert.ok(stacked.y>=75&&stacked.y+stacked.cardHeight*stacked.scale<dock.top);
 const beside=insetLayout(1600,940,true,true,{hud,dock:{...dock,top:240}});
 assert.ok(beside.x>dock.right);
 required(beside.y+beside.cardHeight*beside.scale,dock.bottom);
});

test('MODE-HISTORY-061 event illustrations follow their ABC slot, clear pins and yield to local pictures',async()=>{
 const {payload:t}=await (await loadTs('../../b-code-历史地图/host/video-mode.ts')).readWestwardProject();
 const {eventIllustrations,cueInset,insetLookahead}=await loadTs('../../b-code-历史地图/viewer/history-insets.ts');
 const {parseHistoricalTimeline}=await loadTs('../../b-code-历史地图/contracts/project.ts');
 const {decodeArchive,insetLayout}=await loadTs('../../b-code-历史地图/viewer/inset.ts');
 const {journeyAt}=await loadTs('../../b-code-历史地图/contracts/journey.ts');
 const {eventSlots}=await loadTs('../../b-code-历史地图/viewer/history-caption.ts');
 const {GlobeCamera,DEG}=await loadTs('../../b-code-共享组件/media/src/globe-math.ts');
 const art=eventIllustrations(t);
 assert.equal(art.size,t.events.filter(e=>e.illustration).length);
 const [first,record]=art.entries().next().value;
 assert.equal(first.ids[0],'lexington-concord');
 assert.match(record.credit,/国会图书馆/);
 const at=n=>journeyAt(t,n/t.fps);
 const item=n=>cueInset(at(n),'changes',[],true,art);
 assert.equal(item(first.start).source.sha256,record.sha256);
 const custom={event:first.ids[0],title:'自选',src:'data:image/png;base64,AA=='};
 assert.equal(cueInset(at(first.start),'changes',[custom],true,art).source.kind,'image');
 assert.equal(item(first.start).source.kind,'archive');
 const next=insetLookahead(t.shots,{first:first.start,end:first.end},t.fps,'off',[],false,art);
 assert.equal(next(first.start-1).source.sha256,record.sha256);
 assert.equal(next(first.start),undefined);
 const seen=new Set(),globe=new GlobeCamera();globe.pitch=0;
 const [w,h]=t.resolution,hud={x:28,width:388+44*360/340};
 const box=insetLayout(w,h,true,true,{hud});
 for(let n=0;n<t.shots.at(-1).end;n++){
  const cue=at(n),picture=cueInset(cue,'changes',[],true,art);
  if(!picture)continue;
  const pins=eventSlots(cue);
  if(picture.source.kind==='archive'){
   assert.ok(pins.some(({shot})=>art.get(shot)?.sha256===picture.source.sha256),picture.title);
   seen.add(picture.source.sha256);
  }
  globe.syncFromMercator(cue.camera);
  const frame=globe.frame(w,h);
  for(const {shot} of pins){
   const [lon,lat]=shot.entry.coordinates,a=shot.entry.pin.angle;
   const p=globe.projectLonLat(lon*DEG,lat*DEG,frame);
   for(const d of [0,36,80]){
    const x=p.x+d*Math.sin(a),y=p.y-d*Math.cos(a);
    assert.ok(x>hud.x+hud.width+30||y<box.y-30,picture.title+' '+n);
   }
  }
 }
 assert.equal(seen.size,new Set([...art.values()].map(a=>a.sha256)).size);
 assert.equal(item(first.start).source.sha256,record.sha256);
 const event=t.events.find(e=>e.id===first.ids[0]);
 assert.equal(eventIllustrations({...t,events:[{...event,date:'1775-04-20'}]}).size,0);
 for(const edit of [{sha256:'../bad'},{source:'file:///bad'},{caption:'x\ny'}])
  assert.throws(()=>parseHistoricalTimeline({...t,events:[{...event,illustration:{...record,...edit}}]}),/史料图/);
 await assert.rejects(decodeArchive('https://example.org/not-local.jpg'),/史料图/);
});

test('MODE-HISTORY-062 the single inset fades as a unit and stays steady across readings',async()=>{
 const {payload:t}=await (await loadTs('../../b-code-历史地图/host/video-mode.ts')).readWestwardProject();
 const {eventIllustrations,cueInset,insetTrack}=await loadTs('../../b-code-历史地图/viewer/history-insets.ts');
 const {journeyAt}=await loadTs('../../b-code-历史地图/contracts/journey.ts');
 const art=eventIllustrations(t),track=insetTrack(t,'changes',[],true,art);
 const at=n=>journeyAt(t,n/t.fps);
 const first=art.keys().next().value;
 const custom={event:first.ids[0],title:'自选',src:'data:image/png;base64,AA=='};
 const override=insetTrack(t,'changes',[custom],true,art);
 assert.equal(override(at(first.start)).opacity,0);
 assert.equal(override(at(first.start+6)).source.kind,'image');
 assert.equal(override(at(first.end-1)).opacity,0);
 let previous,held=0;
 for(let n=0;n<t.shots.at(-1).end;n++){
  const cue=at(n),expected=cueInset(cue,'changes',[],true,art),item=track(cue);
  assert.equal(item?.title,expected?.title,'frame '+n);
  assert.equal(item?.source.kind,expected?.source.kind);
  const alpha=item?.opacity??0;
  assert.ok(alpha>=0&&alpha<=1&&Math.abs(alpha-(previous?.opacity??0))<.14,'fade '+n);
  if(item&&previous&&item.title!==previous.title)assert.equal(alpha+previous.opacity,0);
  if(item?.source.kind==='archive'&&cue.elapsed===0&&alpha===1)held++;
  previous=item;
 }
 assert.ok(held>0);
 assert.equal(track(at(first.start+20)).opacity,1);
 assert.ok(track(at(first.start+6)).opacity>0&&track(at(first.start+6)).opacity<1);
 assert.equal(track(at(first.start)).opacity,0);
});

test('MODE-HISTORY-071 reads the dated map photos without film camera instructions',async()=>{
 const {historyInset}=await loadTs('../../b-code-历史地图/viewer/history-insets.ts');
 const {payload:t}=await (await loadTs('../../b-code-历史地图/host/video-mode.ts')).readWestwardProject();
 const shots=t.shots.filter(s=>historyInset(s,'changes'));
 assert.equal(shots.length,16);
 for(const shot of [...shots].reverse()){
  const {source}=historyInset(shot,'changes');
  assert.deepEqual(source,{kind:'photo',date:shot.date,event:shot.ids[0],topicId:t.topicId});
  assert.equal(historyInset(shot,'off'),undefined);
  assert.equal(historyInset(shot,'changes',[],false),undefined);
  assert.deepEqual(historyInset(shot,'frontiers').source,source);
  assert.equal('heightKm' in shot.inset,false);
 }
 const {photoFrame}=await loadTs('../../b-code-历史地图/host/history-photo.ts');
 const frame=photoFrame('1900-01-01',[10,45],{heightKm:240,pitch:12,bearing:-9});
 assert.equal(frame.width/frame.height,1.5);
 assert.equal(frame.photoDate,'1900-01-01');
 assert.equal(frame.globePitch,12);
 assert.ok(frame.bearing<0);
 assert.throws(()=>photoFrame('1900-01-01',[10,45],{heightKm:0}));
});

test('MODE-HISTORY-071 reuses one static image per event without opening another map',async t=>{
 const {createInsetLibrary}=await loadTs('../../b-code-历史地图/viewer/inset.ts');
 const previous=globalThis.Image;
 t.after(()=>{if(previous)globalThis.Image=previous;else delete globalThis.Image;});
 const urls=[];
 globalThis.Image=class{async decode(){urls.push(this.src);}};
 const controller=new AbortController();
 const library=createInsetLibrary(controller.signal);
 const picture=event=>library.prepare({title:'',source:{kind:'photo',date:'1900-01-01',event,topicId:'demo'}});
 const [a,b]=await Promise.all([picture('one'),picture('one')]);
 assert.equal(a.image,b.image);
 await picture('two');
 assert.equal((await picture('one')).image,a.image);
 assert.deepEqual(urls,['/modes/historical-map/api/insets/demo/one.webp','/modes/historical-map/api/insets/demo/two.webp']);
 await assert.rejects(picture('../escape'),/无效/);
 library.clear();
 assert.notEqual((await picture('one')).image,a.image);
 controller.abort();
});

test('MODE-HISTORY-046 local images override one event, fit without cropping and cannot load URLs',async()=>{
 const {historyInset}=await loadTs('../../b-code-历史地图/viewer/history-insets.ts');
 const {drawInset,decodePicture}=await loadTs('../../b-code-历史地图/viewer/inset.ts');
 const event='westward-aroostook',shot={ids:[event],date:'1839-02-27',phase:'read',inset:{topicId:'demo',title:'地图'}};
 const pictures=[{event,title:'资料图',src:'data:image/png;base64,AA=='}];
 const item=historyInset(shot,'changes',pictures);
 assert.equal(item.source.kind,'image');
 assert.equal(historyInset(shot,'changes',[]).source.kind,'photo');
 assert.equal(historyInset({...shot,inset:undefined,ids:['other']},'changes',pictures),undefined);
 assert.equal(historyInset({...shot,phase:'opening'},'changes',pictures),undefined);
 const image={width:200,height:400},calls=[];
 const ctx={save(){},restore(){},translate(){},scale(){},fillRect(){},strokeRect(){},fillText(){},
  beginPath(){},moveTo(){},lineTo(){},stroke(){},drawImage(...args){calls.push(args);}};
 drawInset(ctx,{...item,image},1920,1080);
 assert.equal(calls.length,1);
 assert.equal(calls[0][0],image);
 assert.deepEqual(calls[0].slice(-2),[128,256]);
 await assert.rejects(decodePicture('https://example.org/picture.png'),/PNG/);
 await assert.rejects(decodePicture('data:image/svg+xml;base64,AA=='),/PNG/);
});

test('MODE-HISTORY-043 northern claims belong to the host polity without extra main-map fills',async()=>{
 const {historyAssetPath,readFrontiers}=await loadTs('../../b-code-共享组件/media/host/paths.ts');
 const {drawBorders}=await loadTs('../../b-code-历史地图/viewer/northern-borders.ts');
 const read=async name=>JSON.parse(await fields.readFile(historyAssetPath(name+'.json'),'utf8'));
 const {features}=await readFrontiers(fields.readFile);
 const {owner,spans}=await read('polity-subdivision');
 assert.equal(owner,'United States of America');
 assert.equal(spans.filter(s=>s.id).length,388);
 const claims=spans.filter(s=>s.claim);
 assert.deepEqual(claims.map(s=>s.claim),['maine','rush','calhoun','polk','islands']);
 for(const s of claims){
  const record=features.find(r=>r.id==='us-border-'+s.claim);
  assert.deepEqual([s.start,s.until,s.ink,s.priority],[record.start,record.until,'claimed',1]);
  assert.ok(s.count>0&&!s.code&&!s.id);
  const unexpected=()=>assert.fail('Main map repainted '+s.claim);
  const ctx={save(){},restore(){},fill:unexpected,stroke:unexpected};
  drawBorders(ctx,features,{},1920,1080,s.start,'changes',unexpected);
  drawBorders(ctx,features.filter(r=>['claimed','shared'].includes(r.ink)),{},1920,1080,
              s.start,'frontiers',unexpected);
 }
 const {records}=await read('province-history');
 const maine=records.filter(r=>r.code==='ma'||r.code==='me')
  .flatMap(r=>(r.temporary??[]).map(g=>[r.code,g.start,g.until]));
 assert.deepEqual(maine,[['ma','1798-10-25','1804-12-31'],['ma','1804-12-31','1820-03-15'],
                        ['me','1820-03-15','1842-08-09']]);
 const {USA}=await read('history-footprints');
 for(const s of claims.filter(s=>s.claim!=='islands')){
  const gain=USA.find(p=>p.start===s.start);
  assert.ok(gain?.mesh&&gain.gainKm2>0,s.claim);
 }
 for(const date of ['1842-08-09','1846-06-15'])assert.ok(USA.find(p=>p.start===date)?.lossMesh,date);
});

test('NOMOS-HOST-VIDEO-001 preloads one historical inset within the exported range only',async()=>{
 const {insetLookahead}=await loadTs('../../b-code-历史地图/viewer/history-insets.ts');
 const shots=[0,500,570,900].map(start=>({start,phase:'read',inset:{topicId:'demo',title:'地图'},ids:['westward-st-croix'],date:String(start)}));
 const range={first:20,end:900};
 const next=insetLookahead(shots,range,30,'changes',[],true);
 assert.equal(next(139),undefined);
 assert.equal(next(140).source.date,'500');
 assert.equal(next(499),undefined);
 assert.equal(next(500).source.date,'570');
 assert.equal(next(580),undefined);
 assert.equal(insetLookahead(shots,range,30,'changes',[],false)(140),undefined);
 assert.equal(insetLookahead(shots,range,30,'changes',[{event:'westward-st-croix',src:'image'}],true)(140),undefined);
});

test('MODE-HISTORY-059 restores untyped projects by exact ID and date without mutating the director or loading twice',async()=>{
 const {loadHistoricalProject}=await loadTs('../../b-code-历史地图/contracts/project.ts');
 const project=await (await loadTs('../../b-code-历史地图/host/video-mode.ts')).readWestwardProject();
 const fresh=project.payload,old=structuredClone(project);
 for(const row of old.payload.events)delete row.kind;
 for(const s of old.payload.shots)if(s.entry){delete s.entry.pin.kind;s.entry.pin.angle=0;}
 let count=0;
 const query=async()=>{count++;return {events:fresh.events};};
 const result=await loadHistoricalProject(old,query);
 assert.deepEqual(result.payload.shots.map(s=>s.entry?.pin),fresh.shots.map(s=>s.entry?.pin));
 assert.deepEqual(result.payload.shots.map(s=>s.camera),old.payload.shots.map(s=>s.camera));
 assert.equal(old.payload.events.some(e=>e.kind),false);
 await loadHistoricalProject(result,query);
 assert.equal(count,1);
 const chosen=fresh.events.find(e=>e.series==='us-westward');
 const stale=await loadHistoricalProject(old,async()=>({events:[{...chosen,date:'1901-02-03'}]}));
 assert.equal(stale.payload.events.find(e=>e.id===chosen.id).kind,undefined);
 old.payload.shots.find(s=>s.entry).entry.pin.kind='constructor';
 await assert.rejects(()=>loadHistoricalProject(old,query),/无效的事件指针/);
});

function historyFixture(){
 const events=['first','second','third','fourth'].map((id,i)=>({
  id,title:'测试事件'+id,date:['1900-02-01','1900-02-01','1900-04-01','1900-06-01'][i],
  coordinates:i===0?[-50,40]:[11+i,43],description:'仅用于测试。',source:'https://example.org/'+id,
 }));
 const rings=[[[10,42],[11,42],[11,43],[10,42]]];
 return {schemaVersion:1,modeId:'historical-map',payload:{
  title:'编排测试',topicId:'demo-one',regionCountry:'Italy',startDate:'1900-01-01',endDate:'1900-12-31',
  fps:30,resolution:[1920,1080],viewBounds:[6,36,19,48],events,
  direction:{home:'ITA',windows:[[6,36,19,48]],read:3,major:5,majorEvents:['fourth'],
   changes:[{eventId:'first',kind:'gain',anchor:[10,42],rings},
    {eventId:'second',kind:'departure',rings},{eventId:'third',kind:'loss',rings}]},
 }};
}

test('MODE-HISTORY-070 discovers a new script and reloads only its directory cues without code registration',async t=>{
 const {listHistoryProjects,openHistoryProject}=await loadTs('../../b-code-历史地图/host/history-projects.ts');
 const root=await mkdtemp(join(scratchDirectory(),'nomos-scripts-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const dir=join(root,'[正片]样片');
 await mkdir(dir);
 const {payload}=historyFixture();
 const {topicId,regionCountry,startDate,endDate,events}=payload;
 const direction={home:'ITA',windows:[[6,36,19,48]],slice:{eventId:'second',seconds:15},
  markers:{first:{anchor:[11,42],category:'签约',focus:[[12,43]],inset:{title:'局部图'}}}};
 const script={topicId,regionCountry,startDate,endDate,events,direction,
  opening:{cover:{date:startDate,region:'欧洲',kicker:'DEMO',wide:[20,44,1200],narrow:[22,44,1400]}}};
 const save=()=>writeFile(join(dir,'script.json'),JSON.stringify(script));
 const open=async()=>(await openHistoryProject(topicId,root)).project.payload;
 await save();
 assert.deepEqual(await listHistoryProjects(root),[{id:topicId,home:'ITA',country:regionCountry,title:'样片'}]);
 const film=await open(),first=film.shots.find(s=>s.entry);
 assert.deepEqual(film.resolution,[1920,1080]);
 assert.equal(film.fps,30);
 assert.equal(first.category,'签约');
 assert.deepEqual(first.entry.coordinates,[11,42]);
 assert.deepEqual(first.inset,{topicId,title:'局部图'});
 assert.equal(film.opening.cover.kicker,'DEMO');
 assert.equal(film.landView,undefined);
 assert.deepEqual(film.direction.slice,direction.slice);
 direction.markers.first.category='谈判';
 await save();
 assert.equal((await open()).shots.find(s=>s.entry).category,'谈判');
 direction.markers.first.inset.lon=10;
 await save();await assert.rejects(open,/局部图片/);
 delete direction.markers.first.inset.lon;
 direction.slice.eventId='unknown';
 await save();await assert.rejects(open,/未入镜/);
 await writeFile(join(dir,'project.json'),JSON.stringify(historyFixture()));
 await assert.rejects(open,/不能同时/);
});

test('MODE-HISTORY-064 registers sibling topics by id and resolves only the requested folder',async t=>{
 const {listHistoryProjects,openHistoryProject}=await loadTs('../../b-code-历史地图/host/history-projects.ts');
 const root=await mkdtemp(join(scratchDirectory(),'nomos-topics-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const fixture=historyFixture();
 async function register(folder,id){
  await mkdir(join(root,folder));
  await writeFile(join(root,folder,'project.json'),JSON.stringify({...fixture,payload:{...fixture.payload,topicId:id}}));
 }
 await register('one','demo-one');await register('two','demo-two');await register('draft',undefined);
 assert.deepEqual((await listHistoryProjects(root)).map(p=>p.id),['demo-one','demo-two']);
 const item=await openHistoryProject('demo-two',root);
 assert.equal(item.previewUrl,'/?mode=historical-map&history=demo-two');
 assert.equal(item.project.payload.direction.home,'ITA');
 assert.equal(item.project.payload.sidebar,undefined);
 assert.equal(item.project.payload.shots.filter(s=>s.entry).length,4);
 await assert.rejects(openHistoryProject('../one',root),/未注册/);
 await register('duplicate','demo-one');
 await assert.rejects(listHistoryProjects(root),/重复/);
 const api=(await loadTs('../../b-code-历史地图/host/tool-module.ts')).default.methods;
 const {projects}=await api.find(m=>m.id==='listProjects').run();
 assert.ok(projects.some(p=>p.id==='westward-expansion'&&p.home==='USA'));
 const {project}=await api.find(m=>m.id==='openProject').run({id:'westward-expansion'});
 assert.equal(project.payload.shots.length,410);
 assert.equal(project.payload.events.filter(e=>e.illustration).length,44);
});

test('MODE-HISTORY-065 compiles ordinary ids, series, event anchors and repeated export without US files',async()=>{
 const {payload}=historyFixture();
 const prepared=await historicalVideoMode.prepare(payload,null);
 const t=prepared.identity,reads=t.shots.filter(s=>s.entry);
 assert.deepEqual(reads.map(s=>s.ids[0]),['first','second','third','fourth']);
 assert.deepEqual(reads.map(s=>s.entry.pin.slot),[0,1,2,0]);
 assert.equal(reads[0].end-reads[0].start,75);
 assert.deepEqual(reads[0].entry.coordinates,[10,42]);
 assert.equal(reads[1].entry.detail,payload.events[1].description);
 assert.ok(!prepared.fingerprint.files.some(f=>/westward|province-history|polity-subdivision|north-america|history-state-changes/.test(f)));
 const again=await historicalVideoMode.prepare(JSON.parse(JSON.stringify(t)),null);
 assert.deepEqual(again.identity.shots,t.shots);
 const {historyEntries}=await loadTs('../../b-code-历史地图/host/history-entries.ts');
 const filtered={...payload,direction:{...payload.direction,changes:[],majorEvents:[],series:'fixture'},
  events:payload.events.map((e,i)=>({...e,series:i===2?'fixture':'ignored'}))};
 assert.deepEqual(historyEntries(filtered,[]).map(r=>r.id),['third']);
 const missing={...payload,events:payload.events.slice(1)};
 await assert.rejects(historicalVideoMode.prepare(missing,null),/未入镜 first/);
 await assert.rejects(historicalVideoMode.prepare({...payload,events:undefined},null),/事件系列/);
 const another={...payload,regionCountry:'United States of America',direction:{...payload.direction,home:'USA'}};
 assert.throws(()=>parseHistoricalTimeline({...another,landView:'changes'}),/北美土地专题/);
});

test('MODE-HISTORY-066 renders gain, departure and loss by shot without a subdivision stencil',async()=>{
 const {payload}=historyFixture();
 const {identity:t}=await historicalVideoMode.prepare(payload,null);
 const {createTerritoryEffects}=await loadTs('../../b-code-历史地图/viewer/history-changes.ts');
 const {journeyAt}=await loadTs('../../b-code-历史地图/contracts/journey.ts');
 const draw=createTerritoryEffects(t);
 const [a,b,c]=t.shots.filter(s=>s.entry).map(s=>s.start);
 const old=globalThis.Path2D;
 globalThis.Path2D=class {moveTo(){}lineTo(){}closePath(){}};
 try{
  function sample(n,regionFill=true){
   let alpha=0;
   draw({state:{regionFill},project:p=>p,ctx:{save(){},restore(){},fill(){alpha=this.globalAlpha;}}},
    journeyAt(t,n/t.fps));
   return alpha;
  }
  assert.equal(sample(a-1),0);assert.equal(sample(a),1);assert.equal(sample(a,false),0);
  assert.equal(sample(b-8),0);assert.equal(sample(b-1),1);assert.equal(sample(b),1);
  assert.ok(sample(b+8)>sample(b+21));assert.equal(sample(b+31),0);
  assert.equal(sample(c-1),1);assert.equal(sample(c),0);assert.equal(sample(b-1),1);
 }finally{if(old===undefined)delete globalThis.Path2D;else globalThis.Path2D=old;}
 payload.direction.changes[0].rings[0].pop();
 assert.throws(()=>parseHistoricalTimeline(payload),/闭合经纬度环/);
});
