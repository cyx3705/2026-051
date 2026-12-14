import {build} from 'esbuild';
import {mkdir,readdir,unlink} from 'node:fs/promises';
import {resolve} from 'node:path';

const codeDir=import.meta.dirname;
await mkdir(resolve(codeDir,'dist'),{recursive:true});
await build({
 entryPoints:{server:resolve(codeDir,'host/server.ts'),'render-map':resolve(codeDir,'tools/Render-Map.ts'),
  'render-cover':resolve(codeDir,'tools/Render-Cover.ts')},
 outdir:resolve(codeDir,'dist'),
 bundle:true,
 packages:'external',
 platform:'node',
 format:'esm',
 target:'node24',
 sourcemap:true,
});

const modeBuild=await build({
 metafile:true,
 entryPoints:{...Object.fromEntries(['historical-map','country-photo'].map(id=>[id,resolve(codeDir,'viewer',id+'-mode.ts')])),
  'photo-island-worker':resolve(codeDir,'viewer/photo-island-worker.ts')},
 outdir:resolve(codeDir,'dist/mode'),entryNames:'[name]',bundle:true,format:'esm',splitting:true,target:'es2022',
 loader:{'.html':'text','.css':'text'},minify:true,
});

// Only prune hashed chunks produced by previous builds of this mode bundle.
const modeDir=resolve(codeDir,'dist/mode');
const outputs=new Set(Object.keys(modeBuild.metafile.outputs).map(name=>resolve(name)));
for(const name of await readdir(modeDir)){
 const file=resolve(modeDir,name);
 if(/^[a-z-]+-[A-Z0-9]{8}\.js$/.test(name)&&!outputs.has(file))await unlink(file);
}
