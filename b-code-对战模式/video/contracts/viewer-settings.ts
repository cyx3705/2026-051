import type {ViewSettings} from '../../host/contracts/index.js';
import {viewerSettingsToView} from '../../host/contracts/viewer-settings.js';
import type {BattleDynamicsParams} from './battle-script.js';

export function viewerSettingsToBattleDynamics(saved:Record<string,unknown>|null|undefined):Partial<BattleDynamicsParams>{
 if(!saved||typeof saved!=='object')return {};
 const num=(k:string,min:number,max:number)=>{const v=saved[k];return typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max?v:undefined;};
 const fieldStrength=num('frontFieldStrength',0,2.5);
 const temperature=num('frontTemperature',0,5);
 const surgeKm=num('frontSurgeKm',0,101);
 return {
  ...(fieldStrength!==undefined?{fieldStrength}:{}),
  ...(surgeKm!==undefined?{surgeKm}:{}),
  ...(temperature!==undefined?{temperature,temperatureMin:temperature}:{})
 };
}

/** Converts persisted viewer settings for battle-only callers that need both defaults. */
export function viewerSettingsToDefaults(saved:Record<string,unknown>|null|undefined):{dynamics:Partial<BattleDynamicsParams>;view:ViewSettings}{
 return {dynamics:viewerSettingsToBattleDynamics(saved),view:viewerSettingsToView(saved)};
}
