import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';

async function loadTs(relativePath){
 const entry=new URL(relativePath,import.meta.url);
 const {outputFiles:[bundle]}=await build({entryPoints:[fileURLToPath(entry)],platform:'node',format:'esm',bundle:true,write:false,define:{'import.meta.url':JSON.stringify(entry.href)}});
 return import('data:text/javascript;base64,'+Buffer.from(bundle.contents).toString('base64'));
}
const {measureRivers,estimateRiverFlows}=await loadTs('../../b-code-拍照模式/host/film-rivers.ts');
const {gridRows}=await loadTs('../../b-code-拍照模式/host/film-grid.ts');
const R=6378137,rad=Math.PI/180;
const merc=(lon,lat)=>[R*lon*rad,R*Math.log(Math.tan(Math.PI/4+lat*rad/2))];
const polygon=(west,south,east,north)=>[[merc(west,south),merc(east,south),merc(east,north),merc(west,north),merc(west,south)]];
const feature=(id,name,coordinates,extras={})=>({type:'Feature',properties:{river_id:id,name,...extras},geometry:{type:'LineString',coordinates}});
const signal=new AbortController().signal;

test('clips lines to final selection, totals unique river IDs, and derives international status',()=>{
 const scene={rings:polygon(0,0,2,2),displayQuality:1};
 const result=measureRivers(scene,[
  feature('cross','跨境河',[[-1,1],[3,1]],{flow_cms:40}),
  feature('local','境内河',[[.2,.5],[1.5,.5]],{flow_cms:12}),
  feature('branch-a','同名河',[[.2,1.2],[.8,1.2]]),
  feature('branch-b','同名河',[[1.2,1.2],[1.8,1.2]]),
 ],signal,'test data / 350 m estimate',[gridRows(polygon(2,0,4,2))]);
 assert.equal(result.rivers.length,4);
 const cross=result.rivers.find(r=>r.name==='跨境河');
 assert.ok(cross.km>200&&cross.km<230);
 assert.equal(cross.international,true);
 const local=result.rivers.find(r=>r.name==='境内河');
 assert.ok(local.km>140&&local.km<150);
 assert.equal(local.international,false);
 assert.equal(result.rivers.filter(r=>r.name==='同名河').length,2,'same-name rivers must remain separate by stable ID');
 assert.ok(result.maxFlow.flowCms===40);
 assert.ok(result.maxFlow.lon>=0&&result.maxFlow.lon<=2);
 assert.ok(result.maxFlow.lat>=0&&result.maxFlow.lat<=2);
 assert.match(result.source,/estimate/);
});

test('applies ordered province edits, holes, and islands from the video scene',()=>{
 const base=polygon(0,0,4,4);
 const edit=(destination,west,south,east,north)=>({level:1,destination,geometry:[polygon(west,south,east,north)]});
 const scene={rings:base,subjectId:'x',photoEdits:[edit('other',1,1,3,3),edit('x',1.5,1.5,2.5,2.5)],displayQuality:1};
 const result=measureRivers(scene,[
  feature('whole','全域河',[[.25,2],[3.75,2]]),
  feature('hole','孔洞河',[[1.1,1.1],[1.4,1.4]]),
  feature('island','回归河',[[1.6,2],[2.4,2]]),
 ],signal,'test');
 const byName=new Map(result.rivers.map(r=>[r.name,r]));
 assert.ok(byName.get('全域河').km>270&&byName.get('全域河').km<300);
 assert.equal(byName.has('孔洞河'),false);
 assert.ok(byName.get('回归河').km>80);
});

test('uses only high-confidence in-country flow points and rejects one-point spikes',()=>{
 const rows=gridRows(polygon(0,0,2,2));
 const point=(river_id,source_feature_id,sample_index,flow_cms,lon)=>({
  properties:{river_id,source_feature_id,sample_index,flow_cms},geometry:{coordinates:[lon,.5]},
 });
 const candidates=[
  point('main','reach-a',0,100,.25),point('main','reach-a',1,105,.5),point('main','reach-a',2,1000,.75),
  point('tributary','reach-b',0,500,.25),point('tributary','reach-b',1,600,.5),
  point('far','reach-c',0,900,3),point('far','reach-c',1,900,3.1),point('far','reach-c',2,900,3.2),
 ];
 const result=estimateRiverFlows(rows,candidates,new Set(['main\0reach-a','tributary\0reach-b','far\0reach-c']),new Map([['main','主河'],['tributary','支流'],['far','远河']]));
 assert.equal(result.byRiver.get('main').flowCms,105);
 assert.equal(result.byRiver.has('tributary'),false,'two samples do not establish a stable reach estimate');
 assert.equal(result.byRiver.has('far'),false,'outside points cannot supply domestic flow');
 assert.equal(result.maxFlow.name,'主河');
 assert.ok(result.maxFlow.lon>=0&&result.maxFlow.lon<=2);
});

test('counts a sustained shared-border river once across raster cell sides',()=>{
 const scene={rings:polygon(0,0,1,1),displayQuality:1};
 const coordinates=[];for(let i=0;i<=12;i++)coordinates.push([i%2?-.002:.002,.2+i*.05]);
 const border=feature('border','界河',coordinates);
 const foreign=gridRows(polygon(-1,0,0,1));
 const result=measureRivers(scene,[border],signal,'border estimate',[foreign]);
 assert.equal(result.rivers.length,1);
 assert.ok(result.rivers[0].km>60&&result.rivers[0].km<70);
 assert.equal(result.rivers[0].international,true);
 assert.ok(result.rivers[0].lon>=0&&result.rivers[0].lon<=1,'reported position is snapped into a selected grid cell');
});

test('falls back to sustained boundary evidence without mistaking a short sea mouth',()=>{
 const scene={rings:polygon(0,0,1,1),displayQuality:1};
 const coordinates=[];for(let i=0;i<=12;i++)coordinates.push([i%2?-.002:.002,.2+i*.05]);
 const border=measureRivers(scene,[feature('border','边界河',coordinates)],signal,'fallback estimate',[],false);
 assert.equal(border.rivers[0].international,true);
 const mouth=measureRivers(scene,[feature('mouth','河口河',[[.5,.05],[.5,-.05]])],signal,'fallback estimate',[],false);
 assert.equal(mouth.rivers[0].international,false);
});
