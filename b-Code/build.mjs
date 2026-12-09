import {build} from 'esbuild';
import {mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';

const codeDir=import.meta.dirname;
await mkdir(resolve(codeDir,'dist'),{recursive:true});
await build({
 entryPoints:{'render-map':resolve(codeDir,'tools/Render-Map.ts')},
 outdir:resolve(codeDir,'dist'),
 bundle:true,
 packages:'external',
 platform:'node',
 format:'esm',
 target:'node24',
 sourcemap:true,
});
