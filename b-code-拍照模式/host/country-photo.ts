import {createHash} from 'node:crypto';
import {readRenderAppearance,renderPageUrl} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/render-appearance.js';
import {mapAppearance} from '../../b-code-共享组件/media/contracts/map-appearance.js';
import {readFile} from '../../../2026-052-NomosCore/b-code-图引擎/server/field-store.js';
import {dirname, resolve} from 'node:path';
import {MAX_STILL_RENDER_DIMENSION} from '../../../2026-052-NomosCore/b-code-图引擎/src/render-surface.js';
import {launchChromium} from '../../b-code-共享组件/media/host/chromium.mjs';
import {countryZhName} from '../src/country-meta.js';
import type {StillElevation,Bounds} from '../../b-code-共享组件/media/src/engine-types.js';
import {DATA} from '../../b-code-共享组件/media/host/paths.js';
import type {CountryPhotoCountry} from '../contracts/country-photo.js';
import {planCountryPhoto,readCountryCodes,resolvePhotoSubject as resolveSubject,type CountryPhotoOptions,type PhotoPlan} from '../src/photo-plan.js';
export {readHistoricalPhotoSnapshot,type HistoricalPhotoSnapshot} from '../src/photo-plan.js';

export function resolvePhotoSubject(options:Parameters<typeof resolveSubject>[0]){
 return resolveSubject(options,countryZhName);
}

type RenderWindow=Window&{
 nomosRender?:{renderPhoto(plan:PhotoPlan):Promise<HTMLCanvasElement>};
 nomosMap?:{renderer:{gpu?:{loadStillElevation(url:string,grid:StillElevation):Promise<void>}}};
};

async function readElevation(descriptorPath: string, requested: boolean, projectedMetres: number) {
 const raw = await readFile(descriptorPath, 'utf8').catch(error => {
  if (error.code === 'ENOENT' && !requested) return null;
  throw error;
 });
 if (!raw) return undefined;
 const {version, encoding, crs, width, height, spacing, bounds, file, sha256} = JSON.parse(raw);
 if (version !== 1 || crs !== 'EPSG:3857' || encoding !== 'r32-f32le' ||
     ![width, height].every(size => Number.isInteger(size) && size > 3 && size <= MAX_STILL_RENDER_DIMENSION) ||
     !Number.isFinite(spacing) || spacing <= 0 || !Array.isArray(bounds) || bounds.length !== 4 ||
     !bounds.every(Number.isFinite) || Math.abs((bounds[2] - bounds[0]) / spacing - width) > 1e-3 ||
     Math.abs((bounds[3] - bounds[1]) / spacing - height) > 1e-3 ||
     typeof file !== 'string' || !/^[\w.-]+\.f32$/.test(file) || !/^[0-9a-f]{64}$/.test(sha256)) {
  throw Error('单帧高程清单无效');
 }
 // Match observedCoordinates in Core. At three cells per sample the shader
 // gives the measured grid zero weight, so avoid reading the large payload.
 if(!requested&&projectedMetres>=3*spacing)return undefined;
 const data = await readFile(resolve(dirname(descriptorPath), file));
 if (data.length !== width * height * 4 || createHash('sha256').update(data).digest('hex') !== sha256) {
  throw Error('单帧高程文件的尺寸或校验值错误');
 }
 return {grid: {width, height, spacing, bounds} as StillElevation, data};
}

export async function listCountryPhotos(origin:string,signal:AbortSignal):Promise<CountryPhotoCountry[]>{
 const {countryCodes:codes,territories}=await readCountryCodes(origin,signal);
 return Object.entries(codes).filter(([iso])=>/^[A-Z]{3}$/.test(iso))
  .map(([iso,id])=>({iso,id,name:territories[iso]?.name??countryZhName(iso,id),parent:territories[iso]?.parent}))
  .sort((a,b)=>a.name.localeCompare(b.name,'zh-CN'));
}

export async function renderCountryPhoto(options:CountryPhotoOptions){
 const {origin,country,height,dusk,elevationPath,signal}=options;
 const appearance=await readRenderAppearance(origin,signal,options.appearance);
 const plan=await planCountryPhoto({...options,appearance:{highlight:options.appearance===undefined,...options.appearance,...appearance}},countryZhName);
 const {strips}=plan;
 if (elevationPath !== undefined && !dusk) throw Error('--elevation 需要球面渲染（--dusk）');
 const automatic=!options.historical&&/^[A-Z]{3}$/.test(country)&&plan.config.layers?.height!==false&&
  plan.config.blend?.height!==0;
 const elevation = elevationPath !== undefined || automatic
  ? await readElevation(elevationPath === undefined ? resolve(DATA, '高度场', 'still', `${country}-z9.json`)
    : elevationPath, elevationPath !== undefined,plan.config.camera.scale/plan.config.displayQuality)
  : undefined;
 const args = ['--enable-webgl', '--ignore-gpu-blocklist'];
 if (process.platform === 'win32') args.push('--use-gl=angle', '--use-angle=vulkan');
 signal?.throwIfAborted();
 const browser = await launchChromium({headless: true, args});
 const abort=()=>{void browser.close().catch(()=>{});};
 signal?.addEventListener('abort',abort,{once:true});
 try {
  signal?.throwIfAborted();
  const page = await browser.newPage({viewport: {width: strips[0].frame.width, height}, deviceScaleFactor: 1});
  const elevationURL = `${origin}/__nomos_still_elevation.f32`;
  if (elevation) await page.route(elevationURL, async route => {
   const range = /^bytes=(\d+)-(\d+)$/.exec(route.request().headers().range ?? '');
   if (!range) { await route.fulfill({status: 416}); return; }
   const [, first, last] = range.map(Number);
   if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last) || first > last || last >= elevation.data.length) {
    await route.fulfill({status: 416}); return;
   }
   await route.fulfill({status: 206, contentType: 'application/octet-stream', body: elevation.data.subarray(first, last + 1)});
  });
  const response = await page.goto(renderPageUrl(origin,'/?render=1&mode=country-photo&still=1',appearance), {waitUntil: 'domcontentloaded'});
  if (!response?.ok()) throw Error(`Nomos 渲染页面未就绪（HTTP ${response?.status() ?? '无响应'}）`);
  await page.waitForFunction(() => !!(window as RenderWindow).nomosRender, undefined, {timeout: 60_000});
  const png = await page.evaluate(async ({plan,elevationURL,grid}) => {
   const {nomosRender, nomosMap} = window as RenderWindow;
   if (!nomosRender) throw Error('Nomos 单帧渲染入口未就绪');
   if (grid) {
    if (!nomosMap?.renderer.gpu) throw Error('WebGL 地形渲染未就绪');
    await nomosMap.renderer.gpu.loadStillElevation(elevationURL, grid);
   }
   const canvas=await nomosRender.renderPhoto(plan);
   const prefix = 'data:image/png;base64,';
   const result = canvas.toDataURL('image/png');
   if (!result.startsWith(prefix)) throw Error('引擎输出画布无法编码为 PNG');
   return result.slice(prefix.length);
  }, {plan, elevationURL, grid: elevation?.grid});
   return {png:Buffer.from(png,'base64'),elevationSpacing:elevation?.grid.spacing,appearance:mapAppearance(plan.config)};
 }catch(error){
  signal?.throwIfAborted();
  throw error;
 }finally{
  signal?.removeEventListener('abort',abort);
  await browser.close();
 }
}
