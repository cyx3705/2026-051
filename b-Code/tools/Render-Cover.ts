import {resolve} from 'node:path';
import {parseArgs} from 'node:util';
import {generateFilmCovers} from '../host/film-cover.js';

const {values:{folder}}=parseArgs({options:{folder:{type:'string'}}});
if(!folder)throw Error('请用 --folder 指定单国成片目录');
const dir=resolve(process.env.INIT_CWD||process.cwd(),folder);
const files=await generateFilmCovers(dir,AbortSignal.timeout(60000));
console.log(files.join('\n'));
