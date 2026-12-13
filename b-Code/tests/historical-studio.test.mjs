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
const {photoFilm:format,chapters,filmTimeline,checkMarkerView,filmCamera,filmTrack,filmFrame:frameAt,filmLayers,filmSunLongitude,filmMinSunElevationDeg}=await loadTs('../contracts/photo-video.ts');
const {rounds,filmTool,nextRound,fillRound,makeProfile,writingContext,writingHelp,authorNote}=await loadTs('../contracts/film-script.ts');
const {gridRows,selectionRows,areaPercentages}=await loadTs('../host/film-grid.ts');
const {integrate}=await loadTs('../host/film-economy.ts');
const {measureTerrain,terrainKind}=await loadTs('../host/film-terrain.ts');
const {decodeLandscape,measureLandscape}=await loadTs('../host/film-landscape.ts');

const points=[{name:'柏林',detail:'德国首都，也是一个联邦州',lon:13.4,lat:52.52},{name:'汉堡',detail:'易北河上的港口城市',lon:10,lat:53.55}];
const markers=Object.fromEntries(chapters.map(stage=>[stage,points]));
const riverData={
 rivers:Array.from({length:8},(_,i)=>({name:'河流'+i,km:800-i*50,international:i%2===0})),
 riverSource:'测试年鉴，境内河段含界河',
};
const timeline=filmTimeline(markers);
const photoFilm={...format,duration:timeline.duration};
const filmFrame=t=>frameAt(t,timeline);


function captions(stage,letter='字'){
 return letter.repeat(stage==='complete'?50:100).match(/.{1,15}/gu);
}

test('NOMOS-STUDIO-PHOTO-025 requires distinct map positions and supports marker-only draft repairs',()=>{
 const script={nativeName:'Demo',flag:'de',lines:Object.fromEntries(rounds.map(k=>[k,captions(k)])),...riverData};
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
 assert.throws(()=>checkMarkerView(rings,[{name:'图外',lon:-90,lat:0}]),/参考图/);
});

test('NOMOS-STUDIO-PHOTO-030 requires a short explanation and repairs old markers without rewriting captions',()=>{
 const schema=filmTool.inputSchema.properties.markers.items;
 assert.ok(schema.required.includes('detail'));
 assert.equal(schema.properties.detail.maxLength,22);
 const script={nativeName:'Demo',flag:'de',lines:Object.fromEntries(rounds.map(k=>[k,captions(k)])),markers,...riverData};
 for(const stage of chapters){
  assert.match(writingHelp(stage,false),/小字解释 detail/);
  const legacy=points.map(({detail,...p})=>p);
  const draft={...script,markers:{...markers,[stage]:legacy}};
  assert.equal(nextRound(draft),stage);
  assert.throws(()=>makeProfile('示例国',draft),/还需填写/);
  for(const detail of [undefined,'　','\u200b','……','汉堡','说明\n换行','字'.repeat(23)]){
   assert.throws(()=>fillRound(draft,{stage,markers:[points[0],{...points[1],detail}]}),/标注.*detail/);
  }
  const detail='𠀀'.repeat(22);
  const updated=fillRound(draft,{stage,markers:[points[0],{...points[1],detail}]});
  assert.deepEqual(updated.lines,script.lines);
  const profile=makeProfile('示例国',updated);
  const tour=filmTimeline(profile.markers);
  const cue=tour.cues.find(c=>c.points&&c.stage===stage);
  assert.equal(frameAt(cue.start+12,tour).focus.point.detail,detail);
 }
});

test('NOMOS-STUDIO-PHOTO-025 keeps four seconds of reading per marker, including extra stops',()=>{
 const tour=filmTimeline({...markers,water:[...points,{name:'波恩',lon:7.1,lat:50.73}]});
 assert.equal(timeline.duration,123.5);
 assert.equal(tour.duration,131);
 assert.equal(tour.cues.find(c=>c.stage==='landscape'&&c.mode==='explain').start,51.5);
 for(const {start,stage,points} of tour.cues.filter(c=>c.mode==='explain')){
  const holds=points.map(()=>0);
  for(let i=60;i<(1+points.length*7.5)*60;i++){
   const f=frameAt(start+i/60,tour);
   assert.equal(f.stage,stage);
   assert.equal(f.card,1);
   assert.equal(f.noteOpacity,1);
   assert.equal(f.textOpacity,1);
   if(f.focus.hold){
    assert.equal(f.focus.point,points[f.focus.index]);
    assert.equal(f.focus.opacity,1);
    holds[f.focus.index]++;
   }
  }
  assert.deepEqual(holds,points.map(()=>240));
 }
});

test('NOMOS-STUDIO-PHOTO-026 reveals each destination before the camera responds',()=>{
 const base={x:755246,y:6640220,scale:1136},at=filmTrack(base,timeline);
 for(const [start,index] of [[8,0],[15.5,1],[26.5,0]]){
  const f=filmFrame(start+.65);
  assert.equal(f.focus.point,points[index]);
  assert.equal(f.focus.opacity,1);
  assert.equal(filmFrame(start+3.5).focus.hold,true);
  const a=at(start).camera,b=at(start+.75).camera;
  assert.ok(Math.hypot(b.x-a.x,b.y-a.y)/a.scale<1);
 }
});

test('NOMOS-STUDIO-PHOTO-027 follows smoothly within each layer and settles without a sudden stop',()=>{
 const base={x:755246,y:6640220,scale:1136},at=filmTrack(base,timeline);
 const {fps}=photoFilm;
 let maxSpeed=0,maxChange=0,previous=0;
 for(let i=8*fps;i<timeline.restoreStart*fps;i++){
  const t=i/fps,a=at(t).camera,b=at(t+1/fps).camera;
  const speed=Math.hypot(a.x-b.x,a.y-b.y)/a.scale;
  maxSpeed=Math.max(maxSpeed,speed);
  maxChange=Math.max(maxChange,Math.abs(speed-previous));
  previous=speed;
  if(filmFrame(t).focus?.hold)assert.ok(a.scale<base.scale);
 }
 assert.ok(maxSpeed<8);
 assert.ok(maxChange<.2);
 assert.ok(previous<.01);
 assert.equal(at(timeline.restoreStart).camera,base);
 assert.notDeepEqual(at(11.5).camera,at(13).camera);
 const replay=filmTrack(base,timeline);
 for(const t of [87.4,12,103,23,16.5])assert.deepEqual(at(t),replay(t));
});

test('NOMOS-STUDIO-PHOTO-028 returns to the full country before every wipe and waits for the next marker',()=>{
 const base={x:755246,y:6640220,scale:1136};
 for(const tour of [timeline,filmTimeline({...markers,water:[...points,{name:'波恩',lon:7.1,lat:50.73}]})]){
  const at=filmTrack(base,tour);
  const cues=tour.cues.filter(c=>c.mode==='explain'||c.mode==='restore');
  for(const [i,cue] of cues.entries()){
   const {start,duration}=cue;
   const preview=cue.points ? .75 : 0;
   if(i){
    assert.ok(at(start-2.5).camera.scale<base.scale);
    assert.equal(frameAt(start-.25,tour).stage,cues[i-1].stage);
    assert.equal(frameAt(start-.25,tour).focus.opacity,0);
   }
   for(let j=-15;j<=(duration+preview)*60;j++){
    const time=start+j/60;
    assert.equal(at(time).camera,base);
    if(j>=0&&j<duration*60)assert.equal(frameAt(time,tour).focus,undefined);
   }
   if(cue.points)assert.ok(at(start+3.5).camera.scale<base.scale);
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
  assert.ok(visible&&x>800&&x<2520&&y>202&&y<1400);
  held++;
 }
 assert.equal(held,12*240);
});

test('NOMOS-STUDIO-PHOTO-024 enforces each caption minimum on creation, revision and old drafts',()=>{
 assert.equal(filmTool.inputSchema.properties.lines.maxItems,8);
 let draft={lines:{}};
 for(const stage of rounds){
  const min=stage==='complete'?50:100,maxLines=stage==='complete'?4:8;
  for(const edited of [false,true]){
   const help=writingHelp(stage,edited);
   assert.ok(help.includes('至少 '+min+' 字'));
   assert.ok(help.includes('最多 '+maxLines+' 行'));
  }
  const args={stage,markers:markers[stage],nativeName:'Demo',flag:'it',notes:'底稿'.repeat(60),...(stage==='water'?riverData:{})};
  const short=('𠀀'.repeat(min-2)+'　 。').match(/.{1,15}/gu);
  const rejectShort=()=>assert.throws(()=>fillRound(draft,{...args,lines:short}),/还差 1 字/);
  rejectShort();
  assert.throws(()=>fillRound(draft,{...args,lines:Array(maxLines+1).fill('字'.repeat(17))}),/行/);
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
 assert.match(writingHelp('cities',true),/不套经济权重/);
 const script=fillRound({lines:{}},{stage:'complete',lines:captions('complete'),nativeName:'Demo',flag:'de',notes:'仅底稿'});
 assert.ok(!JSON.stringify(script).includes('仅底稿'));
});

test('NOMOS-STUDIO-PHOTO-032 ranks the eight longest domestic reaches, preserving flags and old captions',()=>{
 const old={nativeName:'Demo',flag:'de',lines:Object.fromEntries(rounds.map(k=>[k,captions(k)])),markers};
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
 assert.equal(await integrate(file,origin,false,[add,remove],signal),undefined);
 assert.deepEqual(await integrate(file,origin,true,[remove,add],signal),{share:1,whole:true});
});

test('NOMOS-STUDIO-PHOTO-021 requests the full map first and one matching layer for each remaining answer',()=>{
 assert.deepEqual(rounds,['complete','terrain','water','landscape','economy','cities','divisions']);
 let draft={lines:{}};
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
 const panel=await readFile(new URL('../modes/country-photo/panel.html',import.meta.url),'utf8');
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
    assert.ok(visible&&x>822&&x<width*.96&&y>height*.04&&y<height*.96);
   }
  }
 }
 assert.throws(()=>filmCamera([]),/球面镜头/);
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
 for(const t of [0,.8,1.75,2.5,3.5,8,120,121.5,122.7,123.5]){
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

test('NOMOS-STUDIO-PHOTO-018 peels in 0.45 s steps then explains the same layers in reverse',()=>{
 const {fps,duration}=photoFilm;
 const frames=Array.from({length:fps*duration},(_,i)=>filmFrame(i/fps));
 assert.equal(frames.length,7410);
 const changes=frames.filter((f,i)=>f.stage!==frames[i-1]?.stage);
 const order=['complete','divisions','cities','economy','landscape','water','terrain','blank'];
 assert.deepEqual(changes.map(f=>f.stage),[...order,...order.slice(0,-1).reverse()]);
 for(const [i,f] of changes.entries()){
  if(!i)continue;
  assert.equal(f.previous,changes[i-1].stage);
  assert.equal(f.blend,0);
  assert.equal(f.mode,i<8?'peel':i===14?'restore':'explain');
 }
 for(let i=0;i<7;i++){
  const t=(210+27*i)/fps,step=filmFrame(t);
  assert.equal(step.stage,order[i+1]);
  assert.equal(filmFrame(t+.4).blend,1);
  assert.equal(filmFrame(t+.4).textOpacity,1);
  assert.ok(filmFrame(t+.18).blend>0&&filmFrame(t+.18).blend<1);
 }
 for(const [time,key] of [[12,'terrain'],[31,'water'],[49,'landscape'],[68,'economy'],[86,'cities'],[105,'divisions']]){
  const f=filmFrame(time);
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

test('NOMOS-STUDIO-PHOTO-018 uses native empty terrain and keeps the economy through cities and divisions',()=>{
 const active=stage=>Object.entries(filmLayers(stage)).filter(([,on])=>on).map(([layer])=>layer);
 const stack=['height','water','landscape','economy','cities','borders'];
 for(const [i,stage] of ['blank','terrain','water','landscape','economy','cities','divisions'].entries()){
  assert.deepEqual(active(stage),stack.slice(0,i));
 }
 assert.deepEqual(active('complete'),['height','water','landscape','cities','borders','regionFill']);
 for(const t of [3.9,4.33,4.79,68,86,105,117.99])assert.equal(filmLayers(filmFrame(t).stage).economy,true);
 assert.equal(filmLayers(filmFrame(119.3).stage).economy,false);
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
 for(let i=1;i<=6;i++){
  const t=(210+i*27)/fps;
  const start=filmFrame(t),mid=filmFrame(t+.12),end=filmFrame(t+.24);
  assert.equal(start.previousOpacity,1);
  assert.equal(start.textOpacity,0);
  assert.ok(Math.abs(mid.textOpacity-.5)<1e-9);
  assert.equal(mid.previousOpacity+mid.textOpacity,1);
  assert.ok(end.textOpacity>.999);
 }
 for(const t of [7,25.5,44,62.5,81,99.5]){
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
 assert.equal(prepared.fingerprint.viewerEntry,'historical-map.js');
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
