import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {DATA,ROOT} from '../src/paths.js';
import {viewerSettingsToView,type VideoHostMode} from '../src/engine-types.js';
import {historicalModeId,historicalTimelineEvents,parseHistoricalProject,parseHistoricalTimeline,westwardProjectPath} from '../contracts/project.js';
import {westwardTerrainInputs} from './westward-terrain.js';
import {readHistoricalEventField} from './events.js';

function regionDirectory(dataDir:string,_kind:string){return join(dataDir,'区域场');}

export async function readWestwardProject(){
 const source=await readFile(join(ROOT,westwardProjectPath),'utf8');
 return parseHistoricalProject(JSON.parse(source.replace(/^\uFEFF/,'')));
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
  if(timeline.events===undefined){
   const {events}=await readHistoricalEventField();
   const included=historicalTimelineEvents(timeline,events);
   if(included.length)timeline.events=included;
  }
  const {layers:_,...persistedView}=viewerSettingsToView(settings);
  return {
   title:timeline.regionCountry?timeline.title:`${timeline.title}（流程样片）`,duration:timeline.duration,fps:timeline.fps,resolution:timeline.resolution,
   includeIntro:false,identity:timeline,persistedView,
   async stage(folder){
    const file='historical-timeline.json';
    await writeFile(join(folder,file),JSON.stringify(timeline,null,2)+'\n');
    return file;
   },
   fingerprint:{files:[
    ...(timeline.regionCountry?[join(regionDirectory(DATA,'fields'),'history-regions.json')]:[]),
    ...(timeline.terrainPrediction?westwardTerrainInputs:[]),
   ],viewerEntry:'historical-map-viewer.js'},
  };
 },
};
