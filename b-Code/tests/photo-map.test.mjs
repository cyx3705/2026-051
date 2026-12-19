import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';

async function moduleFrom(path){
 const result=await build({entryPoints:[new URL(path,import.meta.url).pathname.replace(/^\/(\w:)/,'$1')].map(decodeURIComponent),bundle:true,format:'esm',platform:'node',write:false});
 return import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].contents).toString('base64'));
}

test('NOMOS-STUDIO-PHOTO-065 associates changed countries with the chosen name for stills and video',async()=>{
 const {photoMap}=await moduleFrom('../../b-code-拍照模式/viewer/photo-map.ts');
 const {filmOwnerNames,filmLayers}=await moduleFrom('../../b-code-拍照模式/contracts/photo-video.ts');
 const edits=[{level:0,source:'France',destination:'photo-new'}];
 const customNames={'photo-new':'Union'};
 const scene={subjectId:'photo-new',photoEdits:edits,customNames};
 const map=photoMap(edits,customNames);
 assert.equal(map.ownerNames[map.ownerAt(1,1,'France')],'Union');
 assert.equal(photoMap(edits,customNames),map);
 const subjectLabel={name:'波旁联合王国',nativeName:'Royaume-Uni des Bourbons'};
 assert.equal(filmOwnerNames(scene),customNames);
 for(const label of [{subjectLabel},{profile:subjectLabel}]){
  assert.equal(filmOwnerNames({...scene,...label},'zh')['photo-new'],subjectLabel.name);
  assert.equal(filmOwnerNames({...scene,...label},'en')['photo-new'],subjectLabel.nativeName);
 }
 assert.equal(filmOwnerNames({...scene,photoEdits:[],subjectLabel}),customNames);
 assert.equal(customNames['photo-new'],'Union');
 for(const [stage,national,local] of [['complete',true,true],['polity',false,true],
   ['divisions',false,true],['terrain',false,false],['diplomacy',true,true]]){
  const layers=filmLayers(stage);
  assert.deepEqual([layers.regionFill,layers.borders],[national,local]);
 }
});

test('NOMOS-STUDIO-HOST-002 preserves independent flags from Core and legacy views',async()=>{
 const {historicalLayerSettings,viewerSettingsToView}=await moduleFrom('../../b-code-共享组件/media/src/engine-types.ts');
 for(const regionFill of [true,false])for(const borders of [true,false]){
  const layers={regionFill,borders,water:true,height:false,cities:false,terrainPrediction:'local'};
  const expected={regionFill,borders,waterOverlay:true,heightOverlay:false,cities:false};
  assert.deepEqual(historicalLayerSettings({layers,regionFill:!regionFill}),expected);
  assert.deepEqual(viewerSettingsToView({regionFill:!regionFill,layers,polityLanguage:'zh'}),{layers:expected,polityLanguage:'zh'});
 }
 assert.deepEqual(historicalLayerSettings({regionFill:true,layers:{waterOverlay:false}}),{regionFill:true,waterOverlay:false});
});

test('NOMOS-STUDIO-PHOTO-061 freezes the saved preset for all workers without copying scene settings',async t=>{
 const {readRenderAppearance,renderPageUrl}=await moduleFrom('../../../2026-052-NomosCore/b-code-图引擎/contracts/render-appearance.ts');
 const origin='http://localhost';
 const first={mapStyle:'jade',paperLightness:0,contrast:.91,saturation:0,polityLanguage:'zh',blend:{regionFill:2,water:0}};
 const saved={...first,camera:{x:3},historyDate:'1900-01-01',sunLon:112,layers:{cities:false}};
 t.mock.method(globalThis,'fetch',async url=>{
  assert.equal(url.pathname,'/viewer-appearance.json');
  return Response.json(saved);
 });
 const preset=await readRenderAppearance(origin);
 saved.mapStyle='atlas';
 for(const mode of ['country-photo&video=1','country-photo&still=1','historical-map','battle']){
  const params=new URL(renderPageUrl(origin,'/?render=1&mode='+mode,preset)).searchParams;
  assert.equal(params.get('render'),'1');
  assert.deepEqual(JSON.parse(params.get('appearance')),first);
 }
 assert.equal((await readRenderAppearance(origin)).mapStyle,'atlas');
 const legacy={mapStyle:'natural',paperLightness:1,saturation:1,blend:{water:1,height:.82},camera:{x:0}};
 assert.deepEqual(await readRenderAppearance(origin,undefined,legacy),
  {...first,mapStyle:'atlas',blend:{...first.blend,height:.82}});
 assert.equal(new URL(renderPageUrl(origin,'/?render=1&appearance=old',{})).searchParams.has('appearance'),false);
});

test('NOMOS-STUDIO-PHOTO-002 returns to ISO selections for an explicit modern date',async()=>{
 const {photoSnapshotDate}=await moduleFrom('../../b-code-拍照模式/contracts/country-photo.ts');
 assert.equal(photoSnapshotDate(false,'2000-01-01'),undefined);
 assert.equal(photoSnapshotDate(false,null),undefined);
 assert.equal(photoSnapshotDate(true,'1913'),'1913-01-01');
 assert.equal(photoSnapshotDate(true,'1913-06-07'),'1913-06-07');
});

test('NOMOS-STUDIO-HOST-002 limits photo preferences to supported display keys',async()=>{
 const {parseCountryPhotoRequest}=await moduleFrom('../../b-code-拍照模式/contracts/country-photo.ts');
 const photo=appearance=>parseCountryPhotoRequest({country:'ITA',size:'standard',appearance});
 const appearance={polityLanguage:'zh',mapStyle:'etching',paperLightness:.5,saturation:1.2,contrast:1,blend:{borders:.4,regionFill:1}};
 assert.deepEqual(photo({...appearance,width:1,camera:{scale:4},photoDate:'1900-01-01'}).appearance,appearance);
 assert.deepEqual(photo({polityLanguage:'xx',mapStyle:'bad',blend:{cities:8,borders:-1,unknown:2}}).appearance,
  {blend:{cities:1,borders:0}});
});

test('NOMOS-STUDIO-PHOTO-061 keeps solar light, detail and independent layer switches without importing a camera',async()=>{
 const {photoAppearance}=await moduleFrom('../../b-code-拍照模式/contracts/country-photo.ts');
 const view={projection:'globe',globeLighting:'solar',globePitch:0,sunLon:-68,globeAtmosphere:false,
  phaseShift:0,contourDetail:false,sourceStrength:.6,terrainFractal:true,bendScale:7,bendStrength:0,
  fractalIntensity:1,crossSamples:true,highlight:false,layers:{regionFill:true,borders:false,population:true,cities:false}};
 assert.deepEqual(photoAppearance({...view,camera:{x:99},highlightCountry:'ITA',historyDate:'1000',
  layers:{...view.layers,water:'false',unknown:true}}),view);
 assert.deepEqual(photoAppearance({globePitch:100,sunLon:-360,globeLighting:'bad',phaseShift:NaN,highlight:1}),
  {globePitch:62,sunLon:-180});
});

test('NOMOS-STUDIO-PHOTO-061 preserves framing and the same globe camera across 8K strips',async t=>{
 const {planCountryPhoto}=await moduleFrom('../../b-code-拍照模式/src/photo-plan.ts');
 const rings=[[[800000,4600000],[1800000,4600000],[1800000,5700000],[800000,4600000]]];
 t.mock.method(globalThis,'fetch',async url=>Response.json(url.endsWith('/codes')?{countryCodes:{ITA:'Italy'}}:{rings}));
 const plan=appearance=>planCountryPhoto({origin:'http://localhost',country:'ITA',width:7372,height:8192,appearance},()=> '意大利');
 const view={projection:'globe',globeLighting:'solar',globePitch:12,sunLon:-68,layers:{borders:false,regionFill:true}};
 const {config,strips}=await plan(view);
 assert.equal(config.highlightCountry,undefined);
 assert.ok(strips.length>1);
 for(const {frame,left} of strips){
  assert.equal(frame.projection,'globe');
  assert.equal(frame.sunLon,-68);
  assert.equal(frame.globePitch,12);
  assert.deepEqual(frame.layers,view.layers);
  assert.deepEqual(frame.camera,config.camera);
  assert.deepEqual(frame.stillStrip,{x:left,fullWidth:7372});
 }
 const flat=await plan({...view,projection:'flat',highlight:true});
 assert.equal(flat.config.highlightCountry,'Italy');
 assert.equal(flat.config.projection,'flat');
 assert.ok(flat.strips[0].frame.camera.x<flat.config.camera.x);
 assert.equal((await plan()).config.highlightCountry,'Italy');
 const sunset=await planCountryPhoto({origin:'http://localhost',country:'ITA',width:7372,height:8192,
  dusk:true,displayQuality:1.5},()=> '意大利');
 assert.ok(sunset.strips.every(({frame})=>frame.globeLighting==='solar'&&frame.displayQuality===1.5));
 assert.equal(sunset.config.mapStyle,undefined);
 assert.equal(sunset.config.contrast,undefined);
 assert.equal(sunset.config.saturation,undefined);
});

test('NOMOS-STUDIO-PHOTO-008 adds exact dated edges to the county rows and promotes them on whole annexation',async()=>{
 const {photoMap}=await moduleFrom('../../b-code-拍照模式/viewer/photo-map.ts');
 const {sharedAdministrativeEdges}=await moduleFrom('../../../2026-052-NomosCore/b-code-图引擎/src/administrative-edges.ts');
 const {borderRows}=await moduleFrom('../../../2026-052-NomosCore/b-code-图引擎/src/region-window.ts');
 const ring=(x,y,w,h)=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h],[x,y]];
 const base=[
  {id:'West',bounds:[0,0,10,10],neighbors:['East'],rings:[ring(0,0,10,10)]},
  {id:'East',bounds:[10,0,20,10],neighbors:['West','Far'],rings:[ring(10,0,10,10)]},
  {id:'Far',bounds:[20,0,30,10],neighbors:['East'],rings:[ring(20,0,10,10)]},
 ];
 const countyEdges=sharedAdministrativeEdges(base);
 assert.deepEqual(countyEdges,[{left:'West',right:'East',a:[10,0],b:[10,10]},
  {left:'East',right:'Far',a:[20,0],b:[20,10]}]);
 const data={administrative:[[4,0,4,10,2,0,0,50000,180000],[6,0,6,10,0,0,0]],countryCodes:['West']};
 const state={regionTimeline:true,regionYear:1901,coloredBorders:true};
 const draw=countyOwners=>borderRows(data,{x:0,y:0},{...state,regionPalette:{countyEdges,countyOwners}});
 const buffer=draw(undefined);
 assert.equal(buffer.count,3);
 assert.deepEqual([...buffer.values.filter((_,i)=>i%8===0)],[4,10,20]);
 const merged=draw(photoMap([{level:0,source:'East',destination:'West'}]).countryOwners);
 assert.deepEqual([7,15,23].map(i=>merged.values[i]>>3&3),[2,1,2]);
});

test('NOMOS-STUDIO-PHOTO-004 keeps the selected geometry in the shared country renderer',async()=>{
 const {photoMap}=await moduleFrom('../../b-code-拍照模式/viewer/photo-map.ts');
 const {borderRows}=await moduleFrom('../../../2026-052-NomosCore/b-code-图引擎/src/region-window.ts');
 const ring=[[.125,.25],[10.5,.125],[11.25,9.5],[.125,.25]];
 const edit={destination:'New',level:2,geometry:[[ring]]};
 const map=photoMap([edit]);
 assert.deepEqual(map.countries[0].rings,[ring]);
 assert.equal(map.affectedIds.size,0);
 assert.equal(map.ownerAt(6,2,'West'), 'New');
 assert.equal(map.ownerAt(8,3,'East'), 'New');
 const lines={administrative:[[5,-10,5,20,0,0,0,0,0]],countryCodes:['Old']};
 const camera={x:0,y:0},state={coloredBorders:true,regionTimeline:true,regionYear:1905};
 assert.deepEqual(borderRows(lines,camera,{...state,countryPaintMap:map}),borderRows(lines,camera,state));
 const overlay=[[5,1],[12,1],[12,5],[5,5],[5,1]];
 const newer={destination:'Later',level:2,geometry:[[overlay]]};
 const changed=photoMap([edit,newer]);
 assert.equal(changed.ownerAt(6,2,'West'),'Later');
 assert.equal(changed.ownerAt(2,1,'West'),'New');
 assert.equal(changed.ownerAt(-1,0,'West'),'West');
});

function coastFile(rings){
 const buffer=new ArrayBuffer(4+rings.reduce((sum,r)=>sum+4+r.length*16,0));
 const data=new DataView(buffer);
 data.setUint32(0,rings.length,true);
 let offset=4;
 for(const ring of rings){
  data.setUint32(offset,ring.length,true);offset+=4;
  for(const point of ring)for(const value of point){
   data.setFloat64(offset,value,true);offset+=8;
  }
 }
 return buffer;
}

test('NOMOS-STUDIO-PHOTO-016 selects complete islands only and preserves holes in a single reversible edit',async()=>{
 const {islandSelector}=await moduleFrom('../../b-code-拍照模式/viewer/photo-islands.ts');
 const {photoMap}=await moduleFrom('../../b-code-拍照模式/viewer/photo-map.ts');
 const {parsePhotoEdits}=await moduleFrom('../../b-code-拍照模式/contracts/country-photo.ts');
 const box=(x,y,w)=>[[x,y],[x+w,y],[x+w,y+w],[x,y+w],[x,y]];
 const island=box(0,0,30),lake=box(10,10,10),other=box(38.025,0,8).reverse();
 const select=islandSelector(coastFile([lake,box(-100,0,90),island,box(48,0,15),other]));
 const view={width:200,height:200,frame:null,camera:{x:0,y:0,scale:1}};
 const geometry=select({...view,rect:[80,70,150,110]});
 assert.deepEqual(geometry,[[island,lake],[other]]);
 assert.deepEqual(select({...view,rect:[102,72,128,98]}),[]);
 const edits=parsePhotoEdits([{level:2,destination:'ITA',geometry}]);
 const map=photoMap(edits);
 assert.equal(map.ownerAt(5,5,'HRV'),'ITA');
 assert.equal(map.ownerAt(42,2,'HRV'),'ITA');
 assert.equal(map.ownerAt(15,15,''),'');
 assert.equal(map.ownerAt(49,4,'HRV'),'HRV');
 assert.equal(map.ownerAt(-12,5,'HRV'),'HRV');
 assert.equal(photoMap(edits.slice(0,-1)),undefined);
});

test('NOMOS-STUDIO-PHOTO-016 rejects continental land and islands clipped or behind the globe',async()=>{
 const {islandSelector}=await moduleFrom('../../b-code-拍照模式/viewer/photo-islands.ts');
 const {GlobeCamera}=await moduleFrom('../../../2026-052-NomosCore/b-code-图引擎/src/globe.ts');
 const globe=new GlobeCamera();
 const camera={x:0,y:0,scale:20000};
 globe.syncFromMercator(camera);
 globe.pitch=0;
 const frame=globe.frame(1000,800,'off',0);
 const ring=[[0,0],[100000,0],[50000,100000],[0,0]];
 const behind=ring.map(([x,y])=>[x+19000000,y]);
 const continent=[[2000000,0],[6000000,0],[6000000,4000000],[2000000,4000000],[2000000,0]];
 const select=islandSelector(coastFile([ring,behind,continent]));
 const view={width:1000,height:800,camera,frame,rect:[0,0,1000,800]};
 assert.deepEqual(select(view),[[ring]]);
 assert.deepEqual(select({...view,rect:[0,0,501,800]}),[]);
 assert.deepEqual(select({...view,frame:null}),[[ring]]);
});

test('NOMOS-STUDIO-PHOTO-074 region boxes follow flat wrap and discard globe envelope corners',async()=>{
 const {regionBox,appendProvinceEdits}=await moduleFrom('../../b-code-拍照模式/viewer/photo-box.ts');
 const {GlobeCamera,MERCATOR_WORLD_WIDTH}=await moduleFrom('../../../2026-052-NomosCore/b-code-图引擎/src/globe.ts');
 const camera={x:MERCATOR_WORLD_WIDTH+5000,y:30000,scale:100};
 const view={width:1000,height:800,camera,rect:[400,300,600,500],frame:null};
 const box=regionBox(view);
 const reference=[];
 const ring=[[0,30000],[5000,30000],[5000,31000],[0,30000]];
 appendProvinceEdits(reference,[{level:0},{level:1,geometry:[[ring],[[[0,0],[0,1],[1,1],[0,0]]]]}],box.bounds);
 assert.deepEqual(reference,[0,30000,5000,30000,5000,30000,5000,31000,5000,31000,0,30000]);
 assert.deepEqual(box.point,[5000,30000]);
 assert.deepEqual(box.bounds,[-5000,20000,15000,40000]);
 assert.throws(()=>regionBox({...view,camera:{...camera,scale:18000}}),/范围过大/);
 const globe=new GlobeCamera();
 camera.x=5000;
 globe.syncFromMercator(camera);
 globe.bearing=.62;
 globe.pitch=.4;
 const frame=globe.frame(1000,800,'off',0);
 const {bounds,enclosed}=regionBox({...view,frame});
 const at=(u,v)=>{
  const {x,y}=globe.unproject(u,v,frame);
  assert.ok(x>=bounds[0]&&x<=bounds[2]&&y>=bounds[1]&&y<=bounds[3]);
  return [x,y];
 };
 const near=at(405,310),far=at(595,490);
 assert.ok(enclosed([[near,at(550,320),far,near]]));
 assert.ok(!enclosed([[near,[bounds[0],bounds[1]],far,near]]));
});

test('NOMOS-MAP-BORDER-007 photoMap spatial index matches linear last-writer-wins across many edits',async()=>{
 const {photoMap}=await moduleFrom('../../b-code-拍照模式/viewer/photo-map.ts');
 const sq=(x,y,s)=>[[[x,y],[x+s,y],[x+s,y+s],[x,y+s],[x,y]]];
 const edits=[];
 for(let i=0;i<24;i++){
  edits.push({level:2,destination:'P'+(i%5),geometry:[sq(i*100,0,150)]});
 }
 edits.push({level:2,destination:'TOP',geometry:[sq(220,20,80)]});
 edits.push({level:0,source:'BASE',destination:'MERGED'});
 const map=photoMap(edits);
 assert.equal(map.ownerAt(250,50,'BASE'),'TOP');
 assert.equal(map.ownerAt(210,50,'BASE'),'P2');
 assert.equal(map.ownerAt(2350,50,'BASE'),'P3');
 assert.equal(map.ownerAt(-500,-500,'BASE'),'MERGED');
 assert.equal(map.ownerAt(-500,-500,'OTHER'),'OTHER');
});
