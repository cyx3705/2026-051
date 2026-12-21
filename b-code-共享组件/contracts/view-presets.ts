import type {Camera,MapLayerFlags,MapViewSettings} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/index.js';

export const DEFAULT_CAMERA: Camera = { x: 1100000, y: 6150000, scale: 6200 };
export const DEFAULT_LAYERS: Required<MapLayerFlags> = {
  height: true,
  landscape: true,
  economy: false,
  population: false,
  building: false,
  ethnicity: false,
  mobility: false,
  frontTemperature: false,
  water: true,
  borders: true,
  regionFill: false,
  cities: true,
  divides: false,
  traffic: false,
  terrainPrediction: false,
  events: false,
};

export const viewDefaults={
    mapStyle:'natural',polityLanguage:'en',highlightColor:[216,165,64],soloHighlight:false,
    grid: false,
    projection: 'globe',
    globeLighting: 'studio',
    globeAtmosphere: true,
    globePitch: 16,
    sunLon: 22,
    sunLonFromScene: false,
    phaseShift: 0,
    terrainFractal: true,
    bendScale: 7,
    bendStrength: 1,
    fractalIntensity: 1,
    sourceStrength: 0.6,
    crossSamples: true,
    contourDetail: true,
} satisfies MapViewSettings;

// The panel, toolbar, MCP and mode adapters share the same names and camera targets.
export const viewPresets=[
 {name:'reset',title:'复位',kind:'reset'},
 {name:'viewGlobe',title:'全球',toolbar:'全球轨道',kind:'flight',lon:18,lat:28,scale:23500,pitch:10,durationMs:850},
 {name:'viewEurope',title:'欧洲',toolbar:'欧洲轨道',kind:'flight',lon:12.5,lat:47.5,scale:8200,pitch:22,durationMs:850},
 {name:'alignNorth',title:'正北',toolbar:'回正北向',kind:'flight',pitch:0,durationMs:480},
 {name:'view1',title:'1×',kind:'scale',zoom:1},
 {name:'view100',title:'100×',kind:'scale',zoom:100},
 {name:'view10000',title:'10000×',toolbar:'10k×',kind:'scale',zoom:10000},
] as const;
export type ViewerAction=typeof viewPresets[number]['name'];
export const VIEWER_ACTIONS:readonly ViewerAction[]=viewPresets.map(p=>p.name);

const radians=Math.PI/180;
export function resolveViewAction(name:ViewerAction,camera:Camera,globe:{lon:number;lat:number;scale:number}){
 const preset=viewPresets.find(p=>p.name===name);
 if(!preset)throw Error('未知地图操作 '+name);
 switch(preset.kind){
  case 'reset':return {camera:{...DEFAULT_CAMERA},globePitch:viewDefaults.globePitch,bearing:0};
  case 'scale':return {camera:{...camera,scale:20000/preset.zoom}};
  case 'flight':{
   const center='lon' in preset?{lon:preset.lon*radians,lat:preset.lat*radians,scale:preset.scale}
    :{lon:globe.lon,lat:globe.lat,scale:globe.scale};
   return {flight:{...center,pitch:preset.pitch*radians,bearing:0,durationMs:preset.durationMs}};
  }
 }
}
