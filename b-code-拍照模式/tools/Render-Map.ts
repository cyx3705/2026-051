import {mkdir,writeFile} from 'node:fs/promises';
import {dirname,extname,resolve} from 'node:path';
import {parseArgs} from 'node:util';
import {MAX_STILL_RENDER_DIMENSION} from '../../../2026-052-NomosCore/b-code-图引擎/src/render-surface.js';
import {DISPLAY_QUALITY_MIN,DISPLAY_QUALITY_MAX} from '../../../2026-052-NomosCore/b-code-图引擎/src/field-precision.js';
import {defaultSunsetAt} from '../../b-code-共享组件/media/src/globe-math.js';
import {renderCountryPhoto} from '../host/country-photo.js';
import {EXPORTS,NOMOS_RENDER_URL} from '../../b-code-共享组件/media/host/paths.js';

function readInteger(value: string, option: string, min: number, max: number) {
 const number = Number(value);
 if (!Number.isInteger(number) || number < min || number > max) {
  throw Error(`${option} 必须是 ${min} 至 ${max} 的整数`);
 }
 return number;
}

async function main() {
 const {values} = parseArgs({options: {
  country: {type: 'string'}, width: {type: 'string', default: '2160'},
  height: {type: 'string', default: '2400'}, port: {type: 'string'},quality:{type:'string',default:'1'},
  dusk: {type: 'boolean'}, 'sunset-at': {type: 'string'}, title: {type: 'string'}, 'title-at': {type: 'string', default: '0.06,0.07'},
  elevation: {type: 'string'}, output: {type: 'string'}, help: {type: 'boolean', short: 'h'},
 }});
 if (values.help) {
  console.log('用法：npm run render:map -- --country <ISO3> [--dusk [--sunset-at 0.82]] [--elevation <实测高程清单.json>] [--title <标题>] [--title-at <x,y>] [--width 2160] [--height 2400] [--quality 0.5–2.5] [--port 8047] [--output <文件.png>]');
  return;
 }
 const iso = values.country?.toUpperCase();
 if (!iso || !/^[A-Z]{3}$/.test(iso)) throw Error('--country 必须是三字母 ISO3 国家代码');
 const width = readInteger(values.width, '--width', 16, MAX_STILL_RENDER_DIMENSION);
 const height = readInteger(values.height, '--height', 16, MAX_STILL_RENDER_DIMENSION);
 const displayQuality=Number(values.quality);
 if(!Number.isFinite(displayQuality)||displayQuality<DISPLAY_QUALITY_MIN||displayQuality>DISPLAY_QUALITY_MAX)
  throw Error(`--quality 必须在 ${DISPLAY_QUALITY_MIN} 至 ${DISPLAY_QUALITY_MAX} 之间`);
 const sunsetAt = Number(values['sunset-at'] ?? defaultSunsetAt);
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
 const {png,elevationSpacing,appearance}=await renderCountryPhoto({
  origin,country:iso,width,height,displayQuality,dusk:values.dusk,sunsetAt,title:values.title,titlePosition:[titleX,titleY],
  elevationPath:values.elevation===undefined?undefined:resolve(process.env.INIT_CWD||process.cwd(),values.elevation),
 });
 await mkdir(dirname(output),{recursive:true});
 await writeFile(output,png,{flag:'wx'});
 console.log('地图画面预设',JSON.stringify(appearance));
 if(elevationSpacing!==undefined)console.log(`实测高程网格间距 ${elevationSpacing.toFixed(1)} 投影米`);
 console.log(output);
}

main().catch(error => {
 console.error(error instanceof Error && 'code' in error && error.code === 'EEXIST'
  ? `输出文件已存在（${'path' in error ? error.path : '请指定其他路径'}）`
  : (error instanceof Error ? error.message : String(error)));
 process.exitCode = 1;
});
