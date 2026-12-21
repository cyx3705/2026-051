import type {MapStyle} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/map-style.js';
export * from './panel-overlays.js';
export * from './view-presets.js';

export interface ViewerSettings {
 polityLanguage:'en'|'zh';
 mapStyle:MapStyle;
 paperLightness:number;
 saturation:number; contrast:number;
 projection:'globe'|'flat'; globeLighting:'studio'|'solar'; globeAtmosphere:boolean; globePitch:number; sunLon:number;
 borders:boolean; regionTimeline:boolean; regionYear:number; regionFill:boolean; waterOverlay:boolean; cities:boolean; contourDetail:boolean; grid:boolean; terrainPrediction:string|false;
 heightOverlay:boolean; landscapeOverlay:boolean; economyOverlay:boolean; populationOverlay:boolean; buildingOverlay:boolean; ethnicityOverlay:boolean; mobilityOverlay:boolean; frontTemperatureOverlay:boolean; dividesOverlay:boolean; eventsOverlay:boolean; trafficOverlay:boolean;
 displayQuality:number; bendStrength:number; fractalIntensity:number; sourceStrength:number; phaseShift:number;
 terrainFractal:boolean;
}
