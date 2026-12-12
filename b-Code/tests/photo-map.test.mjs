import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';

async function moduleFrom(path){
 const result=await build({entryPoints:[new URL(path,import.meta.url).pathname.replace(/^\/(\w:)/,'$1')].map(decodeURIComponent),bundle:true,format:'esm',platform:'node',write:false});
 return import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].contents).toString('base64'));
}

test('NOMOS-STUDIO-PHOTO-008 adds exact dated edges to the county rows and promotes them on whole annexation',async()=>{
 const {photoMap}=await moduleFrom('../viewer/photo-map.ts');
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
 const {photoMap}=await moduleFrom('../viewer/photo-map.ts');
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
