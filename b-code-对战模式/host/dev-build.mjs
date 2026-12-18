import {build} from 'esbuild';
import {join} from 'node:path';
import {writeFile} from 'node:fs/promises';

// Compile only the registered source entry. The separate Node permission
// sandbox in dev-tools.ts runs it without access to the checkout.
const out=process.argv[2];
const result=await build({
  stdin:{resolveDir:import.meta.dirname,contents:`
    import {run} from './src/dev-tool-runner.ts';
    const report=await run(JSON.parse(process.argv[2]));
    console.log(JSON.stringify(report));
  `},
  platform:'node',format:'esm',target:'node24',bundle:true,write:false,logLevel:'silent',
}).catch(error=>{
  if(!error.errors?.length)throw error;
  const issues=error.errors.map(({text,location})=>({module:'registry',message:text,
    ...(location?{file:location.file+':'+location.line}:{})}));
  console.log(JSON.stringify({ok:false,issues}));
});
if(result)await writeFile(join(out,'run.mjs'),result.outputFiles[0].contents);
