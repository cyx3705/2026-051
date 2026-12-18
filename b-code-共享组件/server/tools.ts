import {features} from '../contracts/features.ts';
// Each component has its own recipe, browser revision and request lifetime.
export const components=[
 {id:'preferences',label:'地图偏好',server:'server/preferences-module.ts',viewer:'viewer/viewer-preferences.ts'},
 ...features.map(f=>({...f,server:'server/feature-module.ts'}))
];
