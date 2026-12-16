import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {DATA,ROOT} from '../src/paths.js';
import {viewerSettingsToView,type VideoHostMode} from '../src/engine-types.js';
import {historicalEventsPath,historicalModeId,parseHistoricalProject,parseHistoricalTimeline,westwardPolityId,westwardProjectPath} from '../contracts/project.js';
import {westwardTerrainInputs} from './westward-terrain.js';
import {filmDuration} from '../contracts/history-opening.js';
import {resolveHistory,footprintFile} from './history-shots.js';
import {sidebarFile} from './history-sidebar.js';

function regionDirectory(dataDir:string,_kind:string){return join(dataDir,'区域场');}

export async function readWestwardProject(){
 const source=await readFile(join(ROOT,westwardProjectPath),'utf8');
 const project=parseHistoricalProject(JSON.parse(source.replace(/^\uFEFF/,'')));
 if(project.payload.direction)await resolveHistory(project.payload);
 return project;
}

export async function readCountryHistory(country:string){
 if(country!=='USA')return null;
 const project=await readWestwardProject();
 return project.payload.regionCountry||project.payload.boundaries?.length?project:null;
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
    ...(timeline.regionCountry?[join(regionDirectory(DATA,'fields'),'history-regions.json')]:[]),
    ...(timeline.regionCountry===westwardPolityId?['polity-subdivision.json','province-history.json','north-america-history.json','westward-frontiers.json','history-state-changes.json','westward-parcels.json'].map(file=>join(DATA,'区域场',file)):[]),
    ...(timeline.terrainPrediction?westwardTerrainInputs:[]),
    ...(timeline.direction?[footprintFile]:[]),
    ...(timeline.direction?.home==='USA'&&timeline.regionCountry===westwardPolityId?[join(DATA,historicalEventsPath),sidebarFile]:[]),
   ],viewerEntry:'historical-map.js'},
  };
 },
};
