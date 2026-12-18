import {resolve} from 'node:path';
import {parseArgs} from 'node:util';
import {generateWestwardCovers} from '../host/westward-cover.js';
import {westwardProjectPath} from '../contracts/project.js';
import {ROOT} from '../../b-code-共享组件/media/host/paths.js';
import {generateFilmCovers} from '../../b-code-拍照模式/host/film-cover.js';

const {values:{folder}}=parseArgs({options:{folder:{type:'string'}}});
if(!folder)throw Error('请用 --folder 指定成片目录');
const dir=resolve(process.env.INIT_CWD||process.cwd(),folder);
const westward=resolve(ROOT,westwardProjectPath);
const files=resolve(dir,'project.json')===westward
 ?await generateWestwardCovers(dir,AbortSignal.timeout(240000))
 :await generateFilmCovers(dir,AbortSignal.timeout(60000));
console.log(files.join('\n'));
