import {moduleBuild} from '../../2026-052-NomosCore/b-code-图引擎/host/module-build.ts';
import {historyAssetPath} from '../b-code-共享组件/media/host/paths.ts';
import {readFile} from '../../2026-052-NomosCore/b-code-图引擎/server/field-store.ts';
import {mkdir,readdir,unlink,copyFile,rm,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const codeDir=import.meta.dirname;
const {build,finish}=moduleBuild(resolve(codeDir,'dist/module.js'));
await mkdir(resolve(codeDir,'dist'),{recursive:true});
await build({
 entryPoints:{module:resolve(codeDir,'host/module.ts'),'render-map':resolve(codeDir,'tools/Render-Map.ts')},
 outdir:resolve(codeDir,'dist'),
 bundle:true,
 packages:'external',
 platform:'node',
 format:'esm',
 target:'node24',
 sourcemap:true,
});

await build({
 define:{NOMOS_MAPLAB_LOGO:JSON.stringify('data:image/svg+xml;base64,'+
  (await readFile(resolve(codeDir,'../z-MapLab账号/logo.svg'))).toString('base64'))},
 metafile:true,
 entryPoints:{'country-photo':resolve(codeDir,'viewer/country-photo-mode.ts'),
  'photo-mask-worker':resolve(codeDir,'viewer/photo-mask-worker.ts'),
  'photo-island-worker':resolve(codeDir,'viewer/photo-island-worker.ts')},
 outdir:resolve(codeDir,'dist/mode'),entryNames:'[name]',bundle:true,format:'esm',target:'es2022',
 loader:{'.html':'text','.css':'text'},minify:true,
});

await finish();
