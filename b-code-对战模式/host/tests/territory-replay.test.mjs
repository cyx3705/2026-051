import {scratchDirectory} from '../../../../2026-052-NomosCore/b-缓存库/index.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {build} from 'esbuild';

const bundled=await build({stdin:{contents:`
 export * from '../video/contracts/battle-script.ts';
 export {pointHistory,directAnnexSequence} from '../video/contracts/settlement.ts';
 export * from '../video/host/director-territories.ts';
 export * from '../video/contracts/territory-replay.ts';
 export * from '../video/contracts/territory-topology.ts';`,resolveDir:fileURLToPath(new URL('..',import.meta.url))},
 bundle:true,format:'esm',platform:'node',write:false});
const {applyFactionTransition,pointHistory,directAnnexSequence,projectPointHistory,DirectorTerritories,TerritoryTopology,TerritoryOwners,replayTerritories,hydrateFrozenSettlement,arbitrationScript,formatBattleScriptWithAssets,parseBattleScript}=await import(
 'data:text/javascript;base64,'+Buffer.from(bundled.outputFiles[0].contents).toString('base64'));

function grid(w,h,members){
 const arcs=[],faces=[],samples=[],ids=new Map();
 function arc(a,b){
  const key=JSON.stringify([a,b]),rev=ids.get(JSON.stringify([b,a]));
  if(rev)return -rev;
  const id=arcs.push([a,b]);ids.set(key,id);return id;
 }
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const p=[[x,y],[x+1,y],[x+1,y+1],[x,y+1]];
  faces.push(p.map((a,i)=>arc(a,p[(i+1)%4])));
  samples.push([x+0.5,y+0.5,1]);
 }
 return new TerritoryTopology({arcs,faces,samples,members,regions:{}});
}

test('zero-cession peace preserves a large frozen union, islands, holes and empty owners',async()=>{
 const polygons=Array.from({length:4616},(_,x)=>[[[x,0],[x+1,0],[x,1],[x,0]]]);
 polygons[0].push([[0.1,0.1],[0.2,0.1],[0.1,0.2],[0.1,0.1]]);
 const base={Union:polygons,Other:[polygons[0]],Absorbed:[]};
 const s={topology:'adm-v1',pair:['Other','Union'],claims:[],affectedIds:Object.keys(base),
  sequence:{steps:[{marks:[{shape:'Union'}]}],shapes:{}}};
 await hydrateFrozenSettlement(s,base,()=>undefined,()=>assert.fail('frozen countries must not load an atlas'));
 for(const [id,shape] of Object.entries(base))assert.equal(s.countryBorders[id],shape);
 assert.deepEqual(s.borders,[base.Other,polygons]);
 assert.deepEqual(s.sequence.shapes.Union,polygons.flat());
 const legacy={borders:s.borders};
 const payload=arbitrationScript({transitions:[{settlement:s},{settlement:legacy}]});
 assert.equal(payload.transitions[1].settlement,legacy);
 assert.deepEqual(payload.transitions[0].settlement.borders,[[],[]]);
 assert.deepEqual(payload.transitions[0].settlement.sequence.shapes,{});
 assert.equal(s.countryBorders.Union,polygons);
});

test('ADM-v1 stitches shells, enclaves and point-touching islands',()=>{
 const t=grid(3,3,{});
 const polys=t.paths(t.boundary([0,1,2,3,5,6,7,8]));
 assert.equal(polys.length,1);assert.equal(polys[0].length,2);
 for(const ring of polys[0])assert.deepEqual(ring.at(-1),ring[0]);
 assert.deepEqual(t.paths(t.boundary([0,4,8])).map(p=>p.length),[1,1,1]);
});

test('a province with a returned county retains the same hole after a standalone script round-trip',async()=>{
 const t=grid(4,1,{'country:AAA':[0,1,2],'country:BBB':[3],'AAA-1-1':[0,1,2],'AAA-2-1':[1]});
 const script=parseBattleScript('battle "A" vs "B" duration=40');
 script.settlement={topology:'adm-v1',affectedIds:['A','B'],time:1,pair:['A','B'],budget:[0,0],spent:[0,0],borders:[[],[]],
  claims:[{region:'AAA-1-1',from:'A',to:'B',price:0,excludedRegions:['AAA-2-1']}]};
 const loaded=parseBattleScript(formatBattleScriptWithAssets(script).code);
 assert.deepEqual(loaded.settlement.claims[0].excludedRegions,['AAA-2-1']);
 await replayTerritories([],loaded.settlement,id=>id==='A'?'AAA':'BBB',async()=>t);
 assert.deepEqual(loaded.settlement.countryBorders.A,t.paths(t.boundary([1])));
 const extents=loaded.settlement.countryBorders.B.map(([ring])=>{
  const xs=ring.map(([x])=>x);return [Math.min(...xs),Math.max(...xs)];
 }).sort(([a],[b])=>a-b);
 assert.deepEqual(extents,[[0,1],[2,4]]);
});

test('ADM-v1 cession, split, annex and terminal county award replay immutable snapshots from a standalone file',async()=>{
 const t=grid(4,1,{'country:AAA':[0,1,2],'country:BBB':[3],'AAA-1-1':[1],'AAA-2-2':[2]});
 const script=parseBattleScript('battle "A" vs "B" duration=40');
 const record=(time,ids,claims=[])=>({topology:'adm-v1',affectedIds:ids,time,pair:['A','B'],budget:[0,0],spent:[0,0],claims,borders:[[],[]]});
 const tr=(id,time,settlement,extra)=>({id,time,duration:2,country:'A',fromSide:'red',toSide:'neutral',settlement,...extra});
 const claim=(region,from,to)=>({region,from,to,price:0});
 script.transitions=[tr('cession',1,record(1,['A','B'],[claim('AAA-1-1','A','B')])),
  tr('split',5,record(5,['B','C']),{kind:'split',country:'B',split:{id:'C',name:'C',parentCountry:'B',side:'neutral',regions:['AAA-1-1']}}),
  tr('annex',10,{...record(10,['C','A']),annex:{from:'C',to:'A'}},{kind:'annex',country:'C',targetCountry:'A'})];
 script.settlement=record(18,['A','B'],[claim('AAA-2-2','A','B')]);
 const load=async()=>t,codes=id=>({A:'AAA',B:'BBB'})[id];
 await replayTerritories(script.transitions,script.settlement,codes,load);
 const snapshots=script.transitions.map(tr=>tr.settlement.countryBorders);
 assert.equal(snapshots[0].A.length,2);
 assert.equal(snapshots[1].C.length,1);
 assert.equal(snapshots[2].C.length,0);
 assert.equal(snapshots[2].A.length,1);
 assert.equal(snapshots[2].A[0][0].length,9);
 assert.equal(script.settlement.countryBorders.B[0][0].length,7);
 const {code,assets}=formatBattleScriptWithAssets(script);
 assert.deepEqual(assets,{});
 assert.doesNotMatch(code,/"(?:countryBorders|borders|shapes|geometryRef)"/);
 const restored=parseBattleScript(code);
 await replayTerritories(restored.transitions,restored.settlement,codes,load);
 assert.deepEqual(restored.transitions.map(tr=>tr.settlement.countryBorders),snapshots);
 assert.deepEqual(restored.settlement.countryBorders,script.settlement.countryBorders);
});

test('MAP-COMBAT-017: retries of the same union retain Nordic members and add each new member once',async()=>{
 const atlas=grid(4,1,{'country:SWE':[0],'country:FIN':[1],'country:DNK':[2],'country:IRL':[3]});
 const merge=(id,countries)=>({id,time:444,duration:2.6,kind:'merge',country:countries[0],
  fromSide:'neutral',toSide:'blue',merge:{id:'Union',name:'Union',side:'blue',countries},
  settlement:{time:444,pair:[countries[0],'Union'],affectedIds:[...countries,'Union'],topology:'adm-v1',claims:[],
   sequence:{shapes:{},steps:[{marks:[...countries,'Union'].map(shape=>({shape}))}]}}});
 const records=[merge('a',['SWE','FIN','DNK']),merge('b',['DNK','SWE']),merge('c',['DNK','IRL']),merge('d',['FIN','DNK'])];
 await replayTerritories(records,undefined,id=>id,async()=>atlas);
 const extent=t=>t.settlement.countryBorders.Union[0][0].map(p=>p[0]);
 for(const [index,end] of [3,3,4,4].entries()){
  const xs=extent(records[index]);assert.equal(Math.min(...xs),0);assert.equal(Math.max(...xs),end);
  for(const id of records[index].merge.countries)assert.ok(records[index].settlement.sequence.shapes[id].length);
 }
});

test('point transfers compose from the latest partition without embedding any coordinates',()=>{
 const box=x=>[[[[x,0],[x+1,0],[x+1,1],[x,1],[x,0]]]];
 const frozen={A:box(0),B:box(1),Other:box(7)};
 const claims=Array.from({length:96},(_,i)=>({from:'Other',to:'B',level:2,point:[i,2]}));
 const history=[{id:'peace',time:1,duration:2,country:'Other',settlement:{claims,countryBorders:frozen}}];
 const data={countries:[{id:'C',rings:box(2).flat(),components:[{first:0,count:1}]}]};
 const move=(time,sources,to,create)=>({time,id:'p'+time,settlement:{claims:[],borders:[[],[]],
  pointTransfer:{sources,to,create},sequence:{steps:[],shapes:Object.fromEntries([...sources,...(create?[to]:[])].map(k=>[k,[]]))}}});
 history.push(move(5,['A','C'],'B',false),move(7,['B','Other'],'Union',true));
 const before=JSON.stringify(history);
 projectPointHistory(history,data);
 const s=history[1].settlement,m=history[2].settlement;
 assert.deepEqual(s.countryBorders,Object.assign(Object.create(null),{A:[],C:[],B:[...box(1),...box(0),...box(2)]}));
 assert.equal(s.countryBorders.B[0],frozen.B[0]);
 assert.equal(m.countryBorders.Union[1],frozen.A[0]);
 assert.deepEqual(m.sequence.shapes.Union,m.countryBorders.Union.flat());
 assert.equal(frozen.B.length,1);
 assert.equal(before,JSON.stringify(history));
 const old=m.countryBorders;
 projectPointHistory(history,data);
 assert.equal(m.countryBorders,old);
 const restored=JSON.parse(before);
 restored.unshift({id:'opening',time:0,settlement:{topology:'adm-v1',pair:['A','B'],claims:[],annex:{from:'A',to:'B'}}});
 projectPointHistory(restored,data);
 assert.deepEqual(restored.at(-1).settlement.countryBorders,old);
 assert.throws(()=>projectPointHistory([...history,move(9,['A'],'Union',false)],data),/归属点/);
});

test('an unavailable county fails the replay atomically',async()=>{
 const t=grid(1,1,{'country:AAA':[0]});
 const settlement={topology:'adm-v1',affectedIds:['A','B'],time:2,pair:['A','B'],budget:[0,0],spent:[0,0],
  claims:[{region:'AAA-2-99',from:'A',to:'B',price:1}]};
 await assert.rejects(replayTerritories([],settlement,id=>id==='A'?'AAA':'BBB',async()=>t),/AAA-2-99/);
 assert.equal(settlement.countryBorders,undefined);
});

test('MAP-COMBAT-014 restores a verified political prefix and replays only outstanding awards',async t=>{
 const dir=await mkdtemp(join(scratchDirectory(),'nomos-territory-test-'));
 t.after(()=>rm(dir,{force:true,recursive:true}));
 const first={id:'t1',time:1,duration:2,country:'A',fromSide:'red',toSide:'neutral',
  settlement:{time:1,topology:'adm-v1',affectedIds:['A','B'],pair:['A','B'],budget:[0,0],spent:[0,0],
   claims:[{region:'AAA-1-1',from:'A',to:'B',price:0}]}};
 const make=(...transitions)=>({...parseBattleScript('battle "A" vs "B" duration=40'),transitions:structuredClone(transitions)});
 const initial={'country:AAA':[0,1,2],'country:BBB':[3],'AAA-1-1':[1],'AAA-1-2':[2]};
 const atlas=(members,inspect=()=>{})=>async()=>({codeFor:id=>id==='A'?'AAA':'BBB',load:async spec=>{
  inspect(spec);return grid(4,1,members);
 }});
 const store=new DirectorTerritories(dir),cold=make(first);
 await store.restore(cold,atlas(initial));await store.save(cold);
 const duplicate={...first,id:'t2'};
 const warm=make(first);
 await new DirectorTerritories(dir).restore(warm,async()=>assert.fail('queried atlas on cache hit'));
 assert.deepEqual(warm.transitions[0].settlement.borders,cold.transitions[0].settlement.borders);
 const tail=structuredClone(first);
 tail.id='t3';tail.time=tail.settlement.time=9;tail.settlement.claims[0].region='AAA-1-2';
 const extended=make(first,duplicate,tail),reference=make(first,tail);
 await new DirectorTerritories(dir).restore(extended,atlas({...initial,'owner:A':[0,2],'owner:B':[1,3]},spec=>{
  assert.deepEqual(spec.overrides.A,cold.transitions[0].settlement.countryBorders.A);
 }));
 await replayTerritories(reference.transitions,undefined,id=>id==='A'?'AAA':'BBB',async()=>grid(4,1,initial));
 assert.deepEqual(extended.transitions[0].settlement.borders,extended.transitions[1].settlement.borders);
 // A fresh atlas can start a closed ring at a different vertex. Compare every directed edge by side.
 const edges=borders=>borders.map(polys=>polys.flatMap(poly=>poly.flatMap(r=>r.slice(1).map((p,i)=>JSON.stringify([r[i],p])))).sort());
 assert.deepEqual(edges(extended.transitions[2].settlement.borders),edges(reference.transitions[1].settlement.borders));
 // Append a changed tail to an already compressed prefix, then restore it in
 // a new instance. This also verifies concatenated gzip member compatibility.
 cold.transitions.push(extended.transitions[2]);
 await store.save(cold);
 const appended=make(first,tail);
 await new DirectorTerritories(dir).restore(appended,async()=>assert.fail('lost incremental geometry'));
 assert.deepEqual(edges(appended.transitions[1].settlement.borders),edges(reference.transitions[1].settlement.borders));
 cold.transitions.pop();
 await store.save(cold);
 const branch=make(first);
 branch.transitions[0].settlement.claims[0].region='AAA-1-9';
 await assert.rejects(new DirectorTerritories(dir).restore(branch,atlas(initial)),/AAA-1-9/);
 await writeFile(join(dir,'current.territories.v1.gz'),'truncated');
 const repaired=make(first);
 await store.restore(repaired,atlas(initial));await store.save(repaired);
 await new DirectorTerritories(dir).restore(make(first),async()=>assert.fail('cache was not repaired'));
 const cachePath=join(dir,'current.territories.v1.gz'),originalCache=await readFile(cachePath);
 const peace=make(first);
 peace.settlement={time:20,topology:'adm-v1',affectedIds:['A','B'],pair:['A','B'],claims:[],borders:[[],[]]};
 const peaceStore=new DirectorTerritories(dir);
 await peaceStore.restore(peace,async()=>assert.fail('zero-cession treaty reuses the frozen map'));
 assert.deepEqual(peace.settlement.countryBorders,repaired.transitions[0].settlement.countryBorders);
 await peaceStore.save(peace);
 assert.deepEqual(await readFile(cachePath),originalCache);
});

test('annexing overlapping source footprints keeps one exterior and allows later county cessions',()=>{
 const topology=grid(4,1,{'country:AAA':[0,1],'country:BBB':[1,2],'country:CCC':[3],'AAA-2-1':[1]});
 const owners=new TerritoryOwners(topology,{A:'country:AAA',B:'country:BBB',C:'country:CCC'});
 owners.annex('A','B');
 assert.equal(owners.size('B'),3);
 assert.deepEqual(owners.perimeter('B'),topology.boundary([0,1,2]));
 const county=owners.select('B',['AAA-2-1']);
 owners.move('B','C',county,topology.boundary(county));
 owners.annex('C','B');
 assert.deepEqual(owners.perimeter('B'),topology.boundary([0,1,2,3]));
 assert.equal(owners.size('B'),4);
});

test('point history preserves breakaways, prior annexations and unrelated polities',()=>{
 const owners=[[[1,2],'IndependentUkraine']];
 const history=[
  {time:300,duration:2,settlement:{annex:{from:'Ukraine',to:'Russia'}}},
  {time:380,duration:2,merge:{id:'Union',countries:['France','Poland']}},
  {time:516,duration:2,settlement:{pointOwners:owners}}
 ];
 const before=pointHistory(history,515);
 assert.equal(before.length,2);
 assert.equal(before[0].rename.Ukraine,'Russia');
 assert.deepEqual({...before[1].rename},{France:'Union',Poland:'Union'});
 assert.deepEqual(pointHistory(history,518)[2].owners,owners);
});

test('one multi-country annex preserves each owner, highlight and withdrawal after a cold script replay',async()=>{
 const script=parseBattleScript('battle "A" vs "B" duration=40');
 const sources=['A','C'];
 script.transitions=[{id:'batch',time:1,duration:2,kind:'annex',country:'A',targetCountry:'B',fromSide:'red',toSide:'blue',
  settlement:{topology:'adm-v1',time:1,affectedIds:['A','C','B'],pair:['A','B'],claims:[],borders:[[],[]],
   annex:{from:'A',to:'B',sources},sequence:directAnnexSequence('A','B',sources)}}];
 const restored=parseBattleScript(formatBattleScriptWithAssets(script).code);
 const t=grid(3,1,{'country:AAA':[0],'country:BBB':[1],'country:CCC':[2]});
 await replayTerritories(restored.transitions,undefined,id=>id.repeat(3),async()=>t);
 const [tr]=restored.transitions;
 const {countryBorders,sequence}=tr.settlement;
 // Ring starts may rotate after the second transfer. Compare all directed edges.
 const edges=polys=>polys.map(poly=>poly.map(ring=>{
  assert.deepEqual(ring[0],ring.at(-1));
  return ring.slice(1).map((p,i)=>JSON.stringify([ring[i],p])).sort();
 }));
 assert.deepEqual(edges(countryBorders.B),edges(t.paths(t.boundary([0,1,2]))));
 assert.deepEqual(sequence.steps[0].marks.map(m=>m.shape),sources);
 const factions={red:['A','C','D'],blue:['B']},annexed=new Set();
 applyFactionTransition(factions,annexed,{},tr);
 assert.deepEqual([...annexed],sources);
 assert.deepEqual(factions,{red:['D'],blue:['B']});
 const [{rename}]=pointHistory(restored.transitions,3);
 for(const id of sources){
  assert.deepEqual(countryBorders[id],[]);
  assert.equal(rename[id],'B');
  assert.ok(sequence.shapes[id].length);
 }
});
