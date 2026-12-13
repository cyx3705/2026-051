import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {dirname, resolve} from 'node:path';
import {MAX_STILL_RENDER_DIMENSION} from '../../../2026-052-NomosCore/b-code-图引擎/src/render-surface.js';
import {normalizeDisplayQuality} from '../../../2026-052-NomosCore/b-code-图引擎/src/field-precision.js';
import {chromium} from 'playwright';
import {countryZhName} from '../src/country-meta.js';
import {decodeCountriesBinary} from '../../../2026-052-NomosCore/b-code-底座服务/contracts/country-directory.js';
import type {Bounds, FrameConfig, Point, StillElevation, VideoRenderAPI} from '../src/engine-types.js';
import {EARTH_R,fitDeclarationOutlines, sunsetLongitudeForView,wrapLon} from '../src/globe-math.js';
import {DATA} from '../src/paths.js';
import {photoOwnership,type CountryPhotoCountry,type PhotoCustomCountry,type PhotoEdit,type PhotoPolygons} from '../contracts/country-photo.js';

const nomosFont = (size: number, weight: string | number = 400) =>
 `${weight} ${size}px Georgia, "Noto Serif SC", "Source Han Serif SC", "SimSun", serif`;
type RenderWindow = Window & {
 nomosRender?: VideoRenderAPI;
 nomosMap?: {renderer:{gpu?: {globalReady: boolean; gl: WebGL2RenderingContext; error?: string; paletteError?: string;
   loadStillElevation(url: string, grid: StillElevation): Promise<void>}}};
};

async function readElevation(descriptorPath: string, requested: boolean) {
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
 const data = await readFile(resolve(dirname(descriptorPath), file));
 if (data.length !== width * height * 4 || createHash('sha256').update(data).digest('hex') !== sha256) {
  throw Error('单帧高程文件的尺寸或校验值错误');
 }
 return {grid: {width, height, spacing, bounds} as StillElevation, data};
}

async function readCountryCodes(origin:string,signal:AbortSignal){
 const response=await fetch(`${origin}/_engine/regions/codes`,{signal});
 if(!response.ok)throw Error(`国家目录读取失败（HTTP ${response.status}）`);
 const {countryCodes,territories={}}:{countryCodes:Record<string,string>;territories?:Record<string,{name:string;source:string;parent:string}>}=await response.json();
 return {countryCodes,territories};
}

export async function listCountryPhotos(origin:string,signal:AbortSignal):Promise<CountryPhotoCountry[]>{
 const {countryCodes:codes,territories}=await readCountryCodes(origin,signal);
 return Object.entries(codes).filter(([iso])=>/^[A-Z]{3}$/.test(iso))
  .map(([iso,id])=>({iso,id,name:territories[iso]?.name??countryZhName(iso,id),parent:territories[iso]?.parent}))
  .sort((a,b)=>a.name.localeCompare(b.name,'zh-CN'));
}

export async function readHistoricalPhotoSnapshot(origin:string,date:string,signal:AbortSignal){
 const year=Number(date.slice(0,4));
 const query=new URLSearchParams({date,year:String(year),format:'bin'});
 const response=await fetch(`${origin}/_engine/regions/snapshot?${query}`,{signal});
 if(!response.ok)throw Error(`历史疆界读取失败（${date}，HTTP ${response.status}）`);
 return {date,year,data:decodeCountriesBinary(await response.arrayBuffer())};
}

export type HistoricalPhotoSnapshot=Awaited<ReturnType<typeof readHistoricalPhotoSnapshot>>;

function historicalPhotoCountry(snapshot:HistoricalPhotoSnapshot,id:string){
 const entry=snapshot.data.countries.find(c=>c.id===id);
 if(!entry)throw Error(`${snapshot.date} 的疆界中没有 ${id}`);
 const polygons:PhotoPolygons=entry.components.map(({first,count}:{first:number;count:number})=>entry.rings.slice(first,first+count));
 return {id,name:snapshot.data.aliases[id]||entry.name||id,bounds:entry.bounds as Bounds,polygons};
}

interface CountryPhotoOptions {
 origin:string;
 country:string;
 historical?:HistoricalPhotoSnapshot;
 width:number;
 height:number;
 displayQuality?:number;
 dusk?:boolean;
 sunsetAt?:number;
 title?:string;
 titlePosition?:[number,number];
 elevationPath?:string;
 edits?:PhotoEdit[];
 customCountries?:PhotoCustomCountry[];
 signal?:AbortSignal;
}

export async function resolvePhotoSubject({origin,country,historical,edits=[],customCountries=[],signal}:
 Pick<CountryPhotoOptions,'origin'|'country'|'historical'|'edits'|'customCountries'|'signal'>){
 const fetchSignal=signal
  ? AbortSignal.any([signal,AbortSignal.timeout(90_000)])
  : AbortSignal.timeout(90_000);
 const modern=historical?undefined:await readCountryCodes(origin,fetchSignal);
 const entries=historical?historical.data.countries.map(({id})=>[id,id] as const)
  :Object.entries(modern!.countryCodes);
 const directory=new Map(entries);
 const drafts=new Map(customCountries.map(({id,name})=>[id,name]));
 const resolveCountry=(key:string)=>{
  const id=directory.get(key)??(drafts.has(key)?key:undefined);
  if(!id)throw Error(`当前地图没有国家 ${key}`);
  return id;
 };
 const id=resolveCountry(country);
 const name=drafts.get(id)??modern?.territories[country]?.name??(historical?(historical.data.aliases[id]||historical.data.countries.find(c=>c.id===id)?.name||id):countryZhName(country,id));
 const photoEdits=edits.map(edit=>{
  const destination=resolveCountry(edit.destination);
  return edit.level===0?{...edit,source:resolveCountry(edit.source),destination}:{...edit,destination};
 });
 const ownership=photoOwnership(photoEdits);
 // A directory alias can share a base with the canonical code. Fetch that
 // footprint once, or duplicate rings cancel in the even-odd selection mask.
 const bases=new Map<string,string[]>();
 for(const [key,base] of entries)if((ownership.countries.get(base)??base)===id){
  const keys=bases.get(base)??[];
  keys.push(key);bases.set(base,keys);
 }
 const footprints=await Promise.all([...bases].map(async ([base,keys])=>{
  if(historical)return {iso:base,rings:historicalPhotoCountry(historical,base).polygons.flat()};
  for(const iso of keys){
   const response=await fetch(`${origin}/_engine/regions/footprint/${iso}`,{signal:fetchSignal});
   if(response.status===404)continue;
   if(!response.ok)throw Error(`${iso} 行政外缘读取失败（HTTP ${response.status}）`);
   return {iso,rings:(await response.json() as {rings:Point[][]}).rings};
  }
  throw Error(`${keys.join('/')} 行政外缘读取失败（HTTP 404）`);
 }));
 const addedRings=ownership.regions.filter(edit=>edit.destination===id).flatMap(edit=>edit.geometry.flat());
 const rings=[...footprints.flatMap(f=>f.rings),...addedRings];
 const bounds:Bounds=[Infinity,Infinity,-Infinity,-Infinity];
 for(const ring of rings)for(const [x,y] of ring){
  bounds[0]=Math.min(bounds[0],x);bounds[1]=Math.min(bounds[1],y);
  bounds[2]=Math.max(bounds[2],x);bounds[3]=Math.max(bounds[3],y);
 }
 if(!bounds.every(Number.isFinite)){
  throw Error(`${name} 尚无可拍照的领土`);
 }
 // ADM1 rasters can use either the territory code or its original parent.
 const baseIsos=new Set(footprints.map(f=>f.iso));
 for(const {iso} of footprints){
  const part=modern?.territories[iso];
  if(part)baseIsos.add(part.source);
 }
 return {bounds,rings,id,name,photoEdits,baseIsos:[...baseIsos],baseRings:rings.length-addedRings.length,
  parent:modern?.territories[country]?.parent};
}

export async function renderCountryPhoto({
 origin,country,width,height,displayQuality,historical,dusk=false,sunsetAt=.82,title:customTitle,titlePosition:[titleX,titleY]=[.06,.07],elevationPath,edits=[],customCountries=[],signal,
}:CountryPhotoOptions){
 const {bounds,rings,id,name,photoEdits}=await resolvePhotoSubject({origin,country,historical,edits,customCountries,signal});
 let [west, south, east, north] = bounds;
 if (east <= west || north <= south) throw Error(`${country} 的平面投影范围无效`);
 // A Pacific-centred frame keeps both ends of the Aleutian chain together.
 if(!dusk&&east-west>Math.PI*EARTH_R){
  let left=Infinity,right=-Infinity;
  for(const ring of rings)for(const [x] of ring){
   const shifted=x<0?x+2*Math.PI*EARTH_R:x;
   left=Math.min(left,shifted);right=Math.max(right,shifted);
  }
  if(right-left<east-west){west=left;east=right;}
 }
 const flatCamera = {
  x: wrapLon((west+east)/(2*EARTH_R))*EARTH_R, y: (south + north) / 2,
  scale: Math.max((east - west) / width, (north - south) / height) * 1.16,
 };
 const camera = dusk
  ? fitDeclarationOutlines(rings.flat(), {width, height, globe: true}, 0, true)
  : flatCamera;
 if (!camera) throw Error(`${country} 的全部疆域无法同时纳入当前球面画幅`);
 if (elevationPath !== undefined && !dusk) throw Error('--elevation 需要球面渲染（--dusk）');
 const elevation = elevationPath !== undefined || (dusk && camera.scale < 700)
  ? await readElevation(elevationPath === undefined ? resolve(DATA, '高度场', 'still', `${country}-z9.json`)
    : elevationPath, elevationPath !== undefined)
  : undefined;
 const config: FrameConfig = {
  width, height, camera, projection: dusk ? 'globe' : 'flat',
  displayQuality: normalizeDisplayQuality(displayQuality),
  contourDetail: true,
  ...(dusk ? {globeLighting: 'solar', sunLon: sunsetLongitudeForView(camera, width, height, sunsetAt * 2 - 1)} : {}),
  layers: {heightOverlay: true, landscapeOverlay: true, waterOverlay: true, borders: true, cities: true},
  regionTimeline: Boolean(historical), regionYear:historical?.year, regionFill: true,
  highlightCountry: id, highlightColor: [171, 146, 91],
  hideCornerHud: true, hideSituationHud: true, hideEventBar: true,
 };
 const title = customTitle ?? (historical?`${name} · ${historical.date}`:name);
 const titleSize = Math.min(width, height) * .054;
 const titleFont = nomosFont(titleSize, 600);
 const photoDate=historical?.date;
 const args = ['--enable-webgl', '--ignore-gpu-blocklist'];
 if (process.platform === 'win32') args.push('--use-gl=angle', '--use-angle=vulkan');
 // Chromium clamps default WebGL drawing buffers by pixel area as well as by side length.
 const maxWidth = Math.floor(5760 * 5760 / height), overlap = 128;
 const count = width <= maxWidth ? 1 : Math.ceil(width / (maxWidth - overlap * 2));
 const strips = Array.from({length: count}, (_, i) => {
  const x0 = Math.round(width * i / count), x1 = Math.round(width * (i + 1) / count);
  const left = Math.max(0, x0 - overlap), right = Math.min(width, x1 + overlap);
  const frame: FrameConfig = {...config, width: right - left};
  if (count > 1) {
   frame.stillStrip = {x: left, fullWidth: width};
   if (!dusk) frame.camera = {...camera, x: camera.x + ((left + right - width) / 2) * camera.scale};
  }
  return {frame, x0, x1, left};
 });
 signal?.throwIfAborted();
 const browser = await chromium.launch({headless: true, args});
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
  const response = await page.goto(`${origin}/?render=1&mode=country-photo&still=1`, {waitUntil: 'domcontentloaded'});
  if (!response?.ok()) throw Error(`Nomos 渲染页面未就绪（HTTP ${response?.status() ?? '无响应'}）`);
  await page.waitForFunction(() => !!(window as RenderWindow).nomosRender, undefined, {timeout: 60_000});
  const png = await page.evaluate(async ({config, strips, title, titleFont, titleSize, titleX, titleY, photoEdits, photoDate, elevationURL, grid}) => {
   const {nomosRender, nomosMap} = window as RenderWindow;
   if (!nomosRender) throw Error('Nomos 单帧渲染入口未就绪');
   if (grid) {
    if (!nomosMap?.renderer.gpu) throw Error('WebGL 地形渲染未就绪');
    await nomosMap.renderer.gpu.loadStillElevation(elevationURL, grid);
   }
   const canvas = document.createElement('canvas');
   canvas.width = config.width;
   canvas.height = config.height;
   const ctx = canvas.getContext('2d', {alpha: false, willReadFrequently: true});
   if (!ctx) throw Error('无法创建 PNG 合成画布');

   for (const {frame, x0, x1, left} of strips) {
    await nomosRender.renderAt(0, {...frame,photoEdits,photoDate});
    const gpu = nomosMap?.renderer.gpu;
    if (!gpu?.globalReady || gpu.gl.isContextLost() || gpu.error || gpu.paletteError) {
     throw Error(gpu?.error || gpu?.paletteError || 'WebGL 地形渲染未就绪');
    }
    const {drawingBufferWidth, drawingBufferHeight} = gpu.gl;
    if (drawingBufferWidth < frame.width || drawingBufferHeight < frame.height) {
     throw Error(`GPU 的原生画幅为 ${drawingBufferWidth} × ${drawingBufferHeight}，小于请求尺寸`);
    }
    const tile = document.querySelector<HTMLCanvasElement>('#renderSurface');
    if (tile?.width !== frame.width || tile.height !== frame.height) throw Error('引擎输出画布尺寸错误');
    ctx.drawImage(tile, x0 - left, 0, x1 - x0, frame.height, x0, 0, x1 - x0, frame.height);
   }
   if (title) {
    await document.fonts.load(titleFont, title);
    const x = canvas.width * titleX, y = canvas.height * titleY;
    const maxWidth = canvas.width - x - canvas.width * .04;
    ctx.save();
    ctx.font = titleFont;
    ctx.textBaseline = 'top';
    ctx.lineJoin = 'round';
    ctx.lineWidth = titleSize * .048;
    ctx.strokeStyle = 'rgba(19, 28, 33, .65)';
    ctx.fillStyle = '#f8e6bf';
    ctx.strokeText(title, x, y, maxWidth);
    ctx.fillText(title, x, y, maxWidth);
    ctx.fillStyle = '#d4b279';
    ctx.fillRect(x, y + titleSize * 1.24, Math.min(titleSize * .95, maxWidth), titleSize * .023);
    ctx.restore();
   }
   const prefix = 'data:image/png;base64,';
   const result = canvas.toDataURL('image/png');
   if (!result.startsWith(prefix)) throw Error('引擎输出画布无法编码为 PNG');
   return result.slice(prefix.length);
  }, {config, strips, title, titleFont, titleSize, titleX, titleY, photoEdits, photoDate, elevationURL, grid: elevation?.grid});
   return {png:Buffer.from(png,'base64'),elevationSpacing:elevation?.grid.spacing};
 }catch(error){
  signal?.throwIfAborted();
  throw error;
 }finally{
  signal?.removeEventListener('abort',abort);
  await browser.close();
 }
}
