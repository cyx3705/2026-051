import {createHash} from 'node:crypto';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {dirname, extname, resolve} from 'node:path';
import {parseArgs} from 'node:util';
import {chromium} from 'playwright';
import {countryZhName} from '../src/country-meta.js';
import type {Bounds, FrameConfig, Point, StillElevation, VideoProject, VideoRenderAPI} from '../src/engine-types.js';
import {fitDeclarationOutlines, sunsetLongitudeForView} from '../src/globe-math.js';
import {DATA, EXPORTS, NOMOS_RENDER_URL} from '../src/paths.js';

const MAX_STILL_RENDER_DIMENSION = 8192;
const nomosFont = (size: number, weight: string | number = 400) =>
 `${weight} ${size}px Georgia, "Noto Serif SC", "Source Han Serif SC", "SimSun", serif`;
const createEmptyShowcaseScript = (title: string, resolution: [number, number], highlightCountry: string) => ({
 version: 1,
 meta: {title, duration: 1, fps: 30, resolution, includeIntro: false, scenario: 'showcase', view: {highlightCountry}},
 initialDynamics: {fieldStrength: 1, temperature: 1},
 orders: [], dynamicsChanges: [], situations: [], cameras: [], transitions: [], music: [],
});

type RenderWindow = Window & {
 nomosRender?: VideoRenderAPI;
 nomos?: {gpu?: {globalReady: boolean; gl: WebGL2RenderingContext; error?: string; paletteError?: string;
   loadStillElevation(url: string, grid: StillElevation): Promise<void>}};
};

function readInteger(value: string, option: string, min: number, max: number) {
 const number = Number(value);
 if (!Number.isInteger(number) || number < min || number > max) {
  throw Error(`${option} 必须是 ${min} 至 ${max} 的整数`);
 }
 return number;
}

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

async function main() {
 const {values} = parseArgs({options: {
  country: {type: 'string'}, width: {type: 'string', default: '2160'},
  height: {type: 'string', default: '2400'}, port: {type: 'string'},
  dusk: {type: 'boolean'}, 'sunset-at': {type: 'string'}, title: {type: 'string'}, 'title-at': {type: 'string', default: '0.06,0.07'},
  elevation: {type: 'string'}, output: {type: 'string'}, help: {type: 'boolean', short: 'h'},
 }});
 if (values.help) {
  console.log('用法：npm run render:map -- --country <ISO3> [--dusk [--sunset-at 0.82]] [--elevation <实测高程清单.json>] [--title <标题>] [--title-at <x,y>] [--width 2160] [--height 2400] [--port 8053] [--output <文件.png>]');
  return;
 }
 const iso = values.country?.toUpperCase();
 if (!iso || !/^[A-Z]{3}$/.test(iso)) throw Error('--country 必须是三字母 ISO3 国家代码');
 const width = readInteger(values.width, '--width', 16, MAX_STILL_RENDER_DIMENSION);
 const height = readInteger(values.height, '--height', 16, MAX_STILL_RENDER_DIMENSION);
 const sunsetAt = Number(values['sunset-at'] ?? .82);
 if (values['sunset-at'] !== undefined && !values.dusk) throw Error('--sunset-at 需与 --dusk 一起使用');
 if (!Number.isFinite(sunsetAt) || sunsetAt < 0 || sunsetAt > 1.5 || values['sunset-at']?.trim() === '') {
  throw Error('--sunset-at 必须是 0 至 1.5 的横向画面坐标');
 }
 const position = values['title-at'].split(',');
 const [titleX, titleY] = position.map(Number);
 if (position.length !== 2 || position.some(value => !value.trim()) ||
     ![titleX, titleY].every(value => Number.isFinite(value) && value >= 0 && value <= .9)) {
  throw Error('--title-at 必须是以逗号分隔的两个 0 至 0.9 的画面坐标');
 }
 const output = values.output === undefined
  ? resolve(EXPORTS, `${iso}-map.png`)
  : resolve(process.env.INIT_CWD || process.cwd(), values.output);
 if (extname(output).toLowerCase() !== '.png') throw Error('--output 必须是 .png 文件路径');

 const origin = values.port === undefined ? NOMOS_RENDER_URL
  : `http://127.0.0.1:${readInteger(values.port, '--port', 1, 65535)}`;
 const [footprint, catalog] = await Promise.all([
  fetch(`${origin}/_engine/regions/footprint/${iso}`, {signal: AbortSignal.timeout(90_000)}),
  fetch(`${origin}/_engine/regions/codes`, {signal: AbortSignal.timeout(90_000)}),
 ]).catch(error => { throw Error(`无法连接 Nomos 宿主 ${origin}（${error.message}）`); });
 if (!catalog.ok) throw Error(`国家目录读取失败（HTTP ${catalog.status}）`);
 if (!footprint.ok) throw Error(`${iso} 行政外缘读取失败（HTTP ${footprint.status}）`);
 const {countryCodes}: {countryCodes: Record<string, string>} = await catalog.json();
 const {bounds, rings}: {bounds: Bounds; rings: Point[][]} = await footprint.json();
 if (!countryCodes[iso] || bounds?.length !== 4 || !bounds.every(Number.isFinite)) {
  throw Error(`${iso} 的国家标识或投影范围不可用`);
 }
 const [west, south, east, north] = bounds;
 if (east <= west || north <= south) throw Error(`${iso} 的平面投影范围无效`);
 const flatCamera = {
  x: (west + east) / 2, y: (south + north) / 2,
  scale: Math.max((east - west) / width, (north - south) / height) * 1.16,
 };
 const camera = values.dusk
  ? fitDeclarationOutlines(rings.flat(), {width, height, globe: true}, 0, true)
  : flatCamera;
 if (!camera) throw Error(`${iso} 的全部疆域无法同时纳入当前球面画幅`);
 if (values.elevation !== undefined && !values.dusk) throw Error('--elevation 需要球面渲染（--dusk）');
 const elevation = values.elevation !== undefined || (values.dusk && camera.scale < 700)
  ? await readElevation(values.elevation === undefined ? resolve(DATA, '高度场', 'still', `${iso}-z9.json`)
    : resolve(process.env.INIT_CWD || process.cwd(), values.elevation), values.elevation !== undefined)
  : undefined;
 const config: FrameConfig = {
  width, height, camera, projection: values.dusk ? 'globe' : 'flat',
  displayQuality: Math.min(2.5, Math.max(2, 2 + .5 * (Math.max(width, height) - 2400) / (MAX_STILL_RENDER_DIMENSION - 2400))),
  contourDetail: true,
  ...(values.dusk ? {globeLighting: 'solar', sunLon: sunsetLongitudeForView(camera, width, height, sunsetAt * 2 - 1)} : {}),
  layers: {heightOverlay: true, landscapeOverlay: true, waterOverlay: true, borders: true, cities: true},
  regionTimeline: false, regionFill: true,
  highlightCountry: countryCodes[iso], highlightColor: [171, 146, 91],
  hideCornerHud: true, hideSituationHud: true, hideEventBar: true,
 };
 const title = values.title ?? countryZhName(iso, countryCodes[iso]);
 const titleSize = Math.min(width, height) * .054;
 const titleFont = nomosFont(titleSize, 600);
 const project: VideoProject = {
  modeId: 'battle', schemaVersion: 1,
  payload: createEmptyShowcaseScript(countryCodes[iso], [width, height], countryCodes[iso]),
 };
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
   if (!values.dusk) frame.camera = {...camera, x: camera.x + ((left + right - width) / 2) * camera.scale};
  }
  return {frame, x0, x1, left};
 });
 const browser = await chromium.launch({headless: true, args});
 try {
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
  const response = await page.goto(`${origin}/?render=1&mode=battle&still=1`, {waitUntil: 'domcontentloaded'});
  if (!response?.ok()) throw Error(`Nomos 渲染页面未就绪（HTTP ${response?.status() ?? '无响应'}）`);
  await page.waitForFunction(() => !!(window as RenderWindow).nomosRender, undefined, {timeout: 60_000});
  const png = await page.evaluate(async ({project, config, strips, title, titleFont, titleSize, titleX, titleY, elevationURL, grid}) => {
   const {nomosRender, nomos} = window as RenderWindow;
   if (!nomosRender) throw Error('Nomos 单帧渲染入口未就绪');
   if (grid) {
    if (!nomos?.gpu) throw Error('WebGL 地形渲染未就绪');
    await nomos.gpu.loadStillElevation(elevationURL, grid);
   }
   const canvas = document.createElement('canvas');
   canvas.width = config.width;
   canvas.height = config.height;
   const ctx = canvas.getContext('2d', {alpha: false, willReadFrequently: true});
   if (!ctx) throw Error('无法创建 PNG 合成画布');
   await nomosRender.loadVideoProject(project, strips[0].frame);
   for (const {frame, x0, x1, left} of strips) {
    await nomosRender.renderAt(0, frame);
    const gpu = nomos?.gpu;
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
  }, {project, config, strips, title, titleFont, titleSize, titleX, titleY, elevationURL, grid: elevation?.grid});
  await mkdir(dirname(output), {recursive: true});
  await writeFile(output, Buffer.from(png, 'base64'), {flag: 'wx'});
  if (elevation) console.log(`实测高程网格间距 ${elevation.grid.spacing.toFixed(1)} 投影米`);
  console.log(output);
 } finally {
  await browser.close();
 }
}

main().catch(error => {
 console.error(error instanceof Error && 'code' in error && error.code === 'EEXIST'
  ? `输出文件已存在（${'path' in error ? error.path : '请指定其他路径'}）`
  : (error instanceof Error ? error.message : String(error)));
 process.exitCode = 1;
});
