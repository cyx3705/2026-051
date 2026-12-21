import {resolve} from 'node:path';
import {parseArgs} from 'node:util';
import {generateHistoryCovers} from '../host/history-cover.js';
import {readHistoryFolder} from '../host/history-projects.js';
import {generateFilmCovers} from '../../b-code-拍照模式/host/film-cover.js';

const {values:{folder}}=parseArgs({options:{folder:{type:'string'}}});
if(!folder)throw Error('请用 --folder 指定成片目录');
const dir=resolve(process.env.INIT_CWD||process.cwd(),folder);
const item=await readHistoryFolder(dir);
const files=item
 ?await generateHistoryCovers(dir,item.project,AbortSignal.timeout(240000))
 :await generateFilmCovers(dir,AbortSignal.timeout(60000));
console.log(files.join('\n'));
