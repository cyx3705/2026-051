import {existsSync} from '../../../2026-052-NomosCore/b-code-图引擎/server/field-store.js';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {DATA,historyAssetPath} from '../../b-code-共享组件/media/host/paths.js';
import {viewerSettingsToView,type VideoHostMode} from '../../b-code-共享组件/media/src/engine-types.js';
import {historicalEventsPath,historicalModeId,parseHistoricalTimeline} from '../contracts/project.js';
import {westwardTerrainInputs} from './westward-terrain.js';
import {filmDuration} from '../contracts/history-opening.js';
import {resolveHistory,footprintFile} from './history-shots.js';
import {sidebarFile} from './history-sidebar.js';
import {isWestward,westwardId} from '../contracts/westward.js';
import {listHistoryProjects,openHistoryProject} from './history-projects.js';

export async function readWestwardProject(){
 return (await openHistoryProject(westwardId)).project;
}

export async function readCountryHistory(country:string){
 const topic=(await listHistoryProjects()).find(p=>p.home===country||p.country===country);
 return topic?(await openHistoryProject(topic.id)).project:null;
}

export const historicalVideoMode:VideoHostMode={
 id:historicalModeId,
 async prepare(payload,settings){
  const timeline=parseHistoricalTimeline(payload);
  await resolveHistory(timeline);
  const persistedView=viewerSettingsToView(settings);
  return {
   title:timeline.regionCountry?timeline.title:`${timeline.title}（流程样片）`,duration:filmDuration(timeline),fps:timeline.fps,resolution:timeline.resolution,
   includeIntro:false,identity:timeline,persistedView,
   async stage(folder){
    const file='historical-timeline.json';
    await writeFile(join(folder,file),JSON.stringify(timeline,null,2)+'\n');
    return file;
   },
   fingerprint:{files:[
    ...(timeline.regionCountry?[historyAssetPath('composition.json')]:[]),
    ...(isWestward(timeline)?['polity-subdivision.json','province-history.json','north-america-history.json','westward-frontiers.json','westward-disputes.json','history-state-changes.json','westward-parcels.json'].map(file=>historyAssetPath(file)):[]),
    ...(timeline.terrainPrediction?westwardTerrainInputs:[]),
    ...(timeline.direction&&existsSync(footprintFile)?[footprintFile]:[]),
    ...(timeline.direction?.series||isWestward(timeline)?[join(DATA,historicalEventsPath)]:[]),
    ...(isWestward(timeline)&&timeline.direction?[sidebarFile]:[]),
   ],viewerEntry:'historical-map.js'},
  };
 },
};
