import {createPublishingTools} from './publishing.js';
export function activate({runtimeDir}:{runtimeDir:string}){
 return {tools:createPublishingTools(runtimeDir)};
}
