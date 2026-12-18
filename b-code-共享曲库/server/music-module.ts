import {createMusicTool} from './music-tool.js';
export function activate({dataDir}:{dataDir:string}){
 return {tools:[createMusicTool(dataDir)]};
}
