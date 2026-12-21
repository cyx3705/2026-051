import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';

async function moduleFrom(path){
 const result=await build({
  entryPoints:[new URL(path,import.meta.url).pathname.replace(/^\/(\w:)/,'$1')].map(decodeURIComponent),
  bundle:true,
  format:'esm',
  platform:'node',
  write:false,
 });
 return import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].contents).toString('base64'));
}

test('NOMOS-BATTLE-EPOCH-001 sends whole intersecting components and keeps the source for expansion',async()=>{
 const {gridCountryPolygons}=await moduleFrom('../../video/viewer/combat-builder.ts');
 const square=(x,y,size)=>[[x,y],[x+size,y],[x+size,y+size],[x,y+size],[x,y]];
 const mainland=[square(100,0,30)],enclave=[square(0,0,10),square(2,2,3)],edge=[square(8,5,2)];
 const source={A:[mainland,enclave],B:[edge]};
 const local=gridCountryPolygons(source,[1,1,8,8]);
 assert.deepEqual(local,{A:[enclave],B:[edge]});
 assert.equal(local.A[0],enclave);
 assert.deepEqual(gridCountryPolygons(source,[0,0,130,30]),source);
});

test('NOMOS-BATTLE-EPOCH-001 solver packets restore nested typed fields and reject invalid offsets',async()=>{
 const {packSolverPacket,unpackSolverPacket}=await moduleFrom('../../video/contracts/solver-packet.ts');
 const outer=Array.from({length:512},(_,i)=>[Math.PI+i,1/3-i]);
 const packet={domain:[[outer]],countryPolygons:{A:[[outer]]},fields:[
  new Float32Array([1.5,NaN]),null,{indices:new Int32Array([-1,2])},new Uint8Array([3]),Infinity,-Infinity,NaN
 ]};
 const packed=packSolverPacket(packet);
 assert.ok(packed.size<outer.length*16+1024);
 const restored=unpackSolverPacket(await packed.arrayBuffer());
 assert.deepEqual(restored,packet);
 assert.equal(restored.domain[0][0],restored.countryPolygons.A[0][0]);
 const bad=await packSolverPacket({fields:[{array:'u8',byteLength:1,offset:-1}]}).arrayBuffer();
 assert.throws(()=>unpackSolverPacket(bad),/Invalid export checkpoint array/);
});

function buildCoastBin(rings){
 let bytes=4;
 for(const ring of rings)bytes+=4+ring.length*16;
 const buf=new ArrayBuffer(bytes);
 const dv=new DataView(buf);
 dv.setUint32(0,rings.length,true);
 let off=4;
 for(const ring of rings){
  dv.setUint32(off,ring.length,true);off+=4;
  for(const [x,y] of ring){
   dv.setFloat64(off,x,true);
   dv.setFloat64(off+8,y,true);
   off+=16;
  }
 }
 return buf;
}

const rectRing=(x0,y0,x1,y1)=>[[x0,y0],[x1,y0],[x1,y1],[x0,y1],[x0,y0]];

function polyBounds(rings){
 let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
 for(const r of rings)for(const [x,y] of r){
  if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y;
 }
 return [x0,y0,x1,y1];
}

test('NOMOS-BATTLE-POCKET-001 cuts exposed tongues on land and at sea without annexing ordinary coasts',async()=>{
 const {NomosFrontModel}=await moduleFrom('../../video/viewer/frontline-model.ts');
 const w=48,h=30,n=w*h,start=12,row=10,index=(x,y)=>y*w+x;
 function fixture({shore='',thickness=3,length=23,capital=false,untouched=false,reverse=false,detached=false,last=false}={}){
  const domain=new Uint8Array(n).fill(1),sea=new Uint8Array(n),phi=new Float32Array(n);
  const coastEdges=[],externalEdges=[],sign=reverse?-1:1;
  for(let x=0;x<w;x++){
   for(let y=0;y<h;y++){
    const i=index(x,y),main=!last&&x<start-Number(detached);
    const strip=x>=start&&x<start+length&&y>=row&&y<row+thickness;
    phi[i]=sign*(main||strip?-750:750);
    if(shore&&y<row){
     if(shore==='sea'){sea[i]=1;phi[i]=-750*sign;}
     else domain[i]=0;
    }
   }
   if(shore==='coast')coastEdges.push(index(x,row),0,1);
   if(shore)externalEdges.push(index(x,row),0,1);
  }
  const grid={width:w,height:h,participants:['A','B'],bounds:[0,0,(w-1)*1500,(h-1)*1500],metric:1,dt:.1,
   domain,sea,phi,evidence:new Float32Array(n),nearest:Int32Array.from({length:n},(_,i)=>i),
   pocketGeography:{capitals:capital?[index(16,row)]:[],coastEdges,externalEdges},
   drives:[],campaign:{enabled:false},dynamics:{seed:47,stableSeconds:3,temperature:0,correlationSeconds:1.3,thermalSpeedGroundMetresPerSecond:0}};
  const m=new NomosFrontModel(grid);
  if(!untouched)m.affected[index(start+2,row+thickness)]=1;
  return {m,sign};
 }
 for(const options of [{},{shore:'sea'},{shore:'coast',reverse:true},{thickness:1},{detached:true}]){
  const {m,sign}=fixture(options),before=m.captureSnapshot();
  m.updatePockets(.05);
  for(let x=start;x<start+23;x++)for(let y=row;y<row+(options.thickness??3);y++){
   const i=index(x,y);
   assert.ok(m.phi[i]*sign>0,'cut '+JSON.stringify(options));
   assert.equal(m.affected[i],1);assert.equal(m.changed[i],0);
  }
  assert.ok(m.phi[index(start-2,row)]*sign<0);
  if(options.shore==='sea')assert.ok(m.phi[index(start+2,row-1)]*sign<0);
  assert.equal(m.pocketDrives.length,0);
  const result=m.phi.slice();
  m.restoreSnapshot(0,before);m.updatePockets(.05);assert.deepEqual(m.phi,result);
 }
 // A stair-stepped coast is one exposed strip even if adjacent coastal
 // samples touch only at a corner. Do not give the sea a land connection.
 const {m:diagonal}=fixture({shore:'sea',thickness:1});
 const steps=[];
 for(let x=start;x<start+23;x++){
  const y=row+Math.floor((x-start)/2);
  for(let j=row;j<y;j++)diagonal.data.sea[index(x,j)]=diagonal.sea[index(x,j)]=1;
  const i=index(x,y);steps.push(i);diagonal.phi[i]=-750;
 }
 diagonal.rebuildBand();diagonal.updatePockets(.05);
 assert.ok(steps.every(i=>diagonal.phi[i]>0));
 for(const options of [{untouched:true,shore:'coast'},{capital:true},{last:true},{shore:'neutral'},
  {length:5},{thickness:4},{thickness:10},{length:w-start}]){
  const {m}=fixture(options);
  m.updatePockets(.05);
  assert.ok(m.phi[index(start+2,row)]<0,'preserve '+JSON.stringify(options));
 }
});

test('maritime coalition builds active sea theater, preserves islands, and isolates sea from land shares',async()=>{
 const {buildCombatCoalition}=await moduleFrom('../../video/viewer/combat-builder.ts');
 const {extractFrontlineAnchors,collectBattleTelemetry}=await moduleFrom('../../video/viewer/battle-compiler-runtime.ts');
 const {NomosFrontModel}=await moduleFrom('../../video/viewer/frontline-model.ts');
 const {planCityAttack}=await moduleFrom('../../video/viewer/battle-orders.ts');

 // Projected coordinates ~720km x 550km at mid-latitude (~38N, Greece-Turkey scale)
 const redMain=rectRing(2340000,4250000,2560000,4750000);
 const redIsland=rectRing(2620000,4460000,2675000,4515000); // ~55x55km island in active sea
 const blueMain=rectRing(2765000,4250000,3020000,4750000);
 const neutralNorth=rectRing(2340000,4770000,3020000,4850000);

 const redEntry={
  id:'RedSeaState',name:'RedSeaState',zhName:'红方海国',
  rings:[redMain,redIsland],bounds:polyBounds([redMain,redIsland]),
 };
 const blueEntry={
  id:'BlueSeaState',name:'BlueSeaState',zhName:'蓝方海国',
  rings:[blueMain],bounds:polyBounds([blueMain]),
 };
 const neutralEntry={
  id:'NeutralShore',name:'NeutralShore',zhName:'中立岸国',
  rings:[neutralNorth],bounds:polyBounds([neutralNorth]),
 };
 const countriesData={
  crs:'EPSG:3857',
  countries:[redEntry,blueEntry,neutralEntry],
  borders:[],
 };
 const cities=[
  {name:'RedPort',zhName:'红港',x:2520000,y:4500000,country:'RedSeaState',capital:true},
  {name:'IslandPort',zhName:'岛港',x:2648000,y:4488000,country:'RedSeaState'},
  {name:'BluePort',zhName:'蓝港',x:2782000,y:4500000,country:'BlueSeaState',capital:true},
 ];

 const coastBuf=buildCoastBin([redMain,redIsland,blueMain,neutralNorth]);
 const mockFetcher=async(url)=>{
  if(url==='/_engine/water/coast.bin')return new Response(coastBuf,{status:200});
  if(url.includes('/cities'))return new Response(JSON.stringify({crs:'EPSG:3857',cities:[]}),{status:200});
  return new Response('[]',{status:200});
 };

 const built=await buildCombatCoalition(
  countriesData,
  cities,
  [redEntry],
  [blueEntry],
  {skipField:true},
  undefined,
  mockFetcher
 );

 const m=built.model;
 assert.ok(m.sea,'maritime coalition should populate model.sea');
 const seaCells=Array.from(m.sea).filter(Boolean).length;
 assert.ok(seaCells>100,`expected substantial active sea corridor, got ${seaCells}`);

 const w=m.width,h=m.height,b=m.bounds;
 const dx=(b[2]-b[0])/(w-1),dy=(b[3]-b[1])/(h-1);
 const idxAt=(wx,wy)=>Math.round((b[3]-wy)/dy)*w+Math.round((wx-b[0])/dx);

 // Small island inside active sea is preserved in domain (not demoted) and remains Red (< 0).
 const islIdx=idxAt(2648000,4488000);
 assert.equal(m.domain[islIdx],1);
 assert.equal(m.sea[islIdx],0);
 assert.ok(m.phi[islIdx]<0,`expected small Red island phi < 0, got ${m.phi[islIdx]}`);

 // Mid-channel between island (~2675km) and Blue coast (~2765km) is active sea with opposing sides.
 const westStrait=idxAt(2700000,4490000);
 const eastStrait=idxAt(2742000,4490000);
 assert.equal(m.domain[westStrait],1);
 assert.equal(m.sea[westStrait],1);
 assert.ok(m.phi[westStrait]<0);
 assert.equal(m.domain[eastStrait],1);
 assert.equal(m.sea[eastStrait],1);
 assert.ok(m.phi[eastStrait]>0);

 // Neutral north coast outside warring territory must stay inactive (domain=0).
 const neutralIdx=idxAt(2700000,4810000);
 if(neutralIdx>=0&&neutralIdx<w*h){
  assert.equal(m.domain[neutralIdx],0);
 }

 // Telemetry: shares reflect land only, uninvaded island is NOT flagged as pocket, front crosses water.
 const cx=(b[0]+b[2])/2,cy=(b[1]+b[3])/2;
 const front={
  time:0,
  modelData:m,
  scene:{peacetime:false},
  activeFactions:()=>({red:['RedSeaState'],blue:['BlueSeaState']}),
 };
 const telem=collectBattleTelemetry(front,{x:cx,y:cy,scale:1500},1280,720,m.cities,{RedSeaState:'红方',BlueSeaState:'蓝方'});
 assert.equal(telem.pockets.red,0,'uninvaded island separated by sea must not be reported as a Red pocket');
 assert.equal(telem.pockets.blue,0);
 // Red has main + small island (220kmx500km + 55kmx55km), Blue has 255kmx500km -> Red land share around 46%, unaffected by sea area
 assert.ok(telem.shares.red>40&&telem.shares.red<55,`unexpected land share ${telem.shares.red}%`);

 // Frontline anchors and coastal city attacks work across the sea.
 const anchors=extractFrontlineAnchors(front,{x:cx,y:cy,scale:1500},1280,720,8);
 const redAnchors=anchors.filter(a=>a.side==='red'&&a.role==='concave');
 const blueAnchors=anchors.filter(a=>a.side==='blue'&&a.role==='concave');
 assert.ok(redAnchors.length>0&&blueAnchors.length>0,'expected maritime frontline anchors on both sides');

 const plan=planCityAttack(
  m,
  i=>m.phi[i],
  {name:'BluePort',zhName:'蓝港',x:2782000,y:4500000},
  {red:['RedSeaState'],blue:['BlueSeaState']}
 );
 assert.equal(plan.side,'red');
 assert.equal(plan.actor,'RedSeaState');
 assert.deepEqual(plan.city.world,[2782000,4500000]);

 // Calm stepping does not auto-crush the uninvaded island, while an amphibious push advances across the strait.
 const solver=new NomosFrontModel(m);
 for(let s=0;s<60;s++)solver.step(1/30);
 assert.ok(solver.phi[islIdx]<0,`calm maritime stepping must preserve uninvaded island (phi=${solver.phi[islIdx]})`);

 solver.addDrive({
  kind:'attack',
  actor:'RedSeaState',
  x:2715000,
  y:4500000,
  headingDegrees:0,
  start:solver.time,
  duration:12,
  rampSeconds:0.5,
  lengthMetres:120000,
  sectorMetres:90000,
  pressureGroundMetresPerSecond:14000,
 });
 const blueCoastIdx=idxAt(2772000,4500000);
 const phiBefore=solver.phi[blueCoastIdx];
 for(let s=0;s<180;s++)solver.step(1/30);
 assert.ok(solver.phi[eastStrait]<0,`amphibious offensive should push across east strait (phi=${solver.phi[eastStrait]})`);
 assert.ok(solver.phi[blueCoastIdx]<phiBefore,`amphibious landing should pressure opposite Blue shore (${phiBefore} -> ${solver.phi[blueCoastIdx]})`);
});
