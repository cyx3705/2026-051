import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';

async function loadTs(relativePath){
 const entry=new URL(relativePath,import.meta.url);
 const {outputFiles:[bundle]}=await build({entryPoints:[fileURLToPath(entry)],platform:'node',format:'esm',bundle:true,write:false});
 return import('data:text/javascript;base64,'+Buffer.from(bundle.contents).toString('base64'));
}
const {fillRound,nextRound}=await loadTs('../../b-code-拍照模式/contracts/film-script.ts');
const longLines=()=>Array(6).fill('河流排名按照最终选区的水系边界计算');
const markers=[
 {name:'主河入海口',detail:'河流在这里注入海湾，河口两岸分布着大片湿地。',lon:10,lat:20},
 {name:'上游河谷汇流处',detail:'支流在这里汇入干流，河道沿着山谷向南延伸。',lon:12,lat:22},
];
const baseScript=()=>({nativeName:'测试国',flag:'de',lines:{
 complete:['这是一个位于河流与山地之间的测试国家。'.repeat(3)],
 terrain:longLines(),
 },markers:{terrain:markers},rivers:[{name:'境内主河',km:512.4,international:true,lon:11,lat:21}],
 riverSource:'NomosData 按当前最终选区估算；未匹配项未计入。',riverEstimated:true});

test('auto river estimates let a water draft continue without manual resubmission',()=>{
 const original=baseScript();
 assert.equal(nextRound(original),'water');
 const saved=fillRound(original,{stage:'water',lines:longLines(),markers});
 assert.deepEqual(saved.rivers,original.rivers);
 assert.equal(saved.riverSource,original.riverSource);
 assert.equal(saved.riverEstimated,true);
});

test('manual river corrections require their source and clear estimated status',()=>{
 const original=baseScript();
 assert.throws(()=>fillRound(original,{stage:'water',lines:longLines(),markers,rivers:[]}),/同时提交 rivers 与 riverSource/);
 const saved=fillRound(original,{stage:'water',lines:longLines(),markers,
  rivers:[{name:'核实河流',km:423,international:false}],riverSource:'国家水文年鉴 2025，境内河段 GIS 汇总'});
 assert.equal(saved.rivers[0].name,'核实河流');
 assert.equal(saved.riverEstimated,false);
});

test('an unavailable automatic result can be represented without claiming there are no rivers',()=>{
 const script=baseScript();script.rivers=[];script.riverSource='NomosData 不可用；未生成无河结论。';
 assert.equal(nextRound(script),'water');
});
