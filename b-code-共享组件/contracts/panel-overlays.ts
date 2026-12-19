import type {ViewerSettings,ViewerSnapshot} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/panel.js';
import type {BlendKey} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/field-blend.js';

export const demographicOwner={id:'demographics',overlays:['populationOverlay','buildingOverlay','ethnicityOverlay'] as const};
export const overlayOwners=[demographicOwner];
export function overlayDisabled(key:keyof ViewerSettings,s:ViewerSnapshot){
 if(key==='buildingOverlay')return !s.gpu||!s.buildingAvailable;
 if(key==='populationOverlay')return !s.gpu||!s.populationAvailable;
 if(key==='ethnicityOverlay')return !s.gpu||!s.ethnicityAvailable;
 if(key==='waterOverlay'||key==='trafficOverlay')return !s.waterOverlayAvailable;
 return !s.gpu&&['heightOverlay','landscapeOverlay','economyOverlay','eventsOverlay'].includes(key);
}
export const MAP_OVERLAY_KEYS=['heightOverlay','landscapeOverlay','economyOverlay','populationOverlay','buildingOverlay','ethnicityOverlay','dividesOverlay','eventsOverlay','regionFill','trafficOverlay','cities','borders','waterOverlay'] as const;
export const TERRAIN_DETAIL_KEYS=['terrainFractal'] as const;
export const overlayFields={
 heightOverlay:'height',landscapeOverlay:'landscape',economyOverlay:'economy',populationOverlay:'population',buildingOverlay:'building',
 ethnicityOverlay:'ethnicity',regionFill:'regionFill',waterOverlay:'water',dividesOverlay:'divides',
 trafficOverlay:'traffic',borders:'borders',cities:'cities',eventsOverlay:'events'
} as const satisfies Record<typeof MAP_OVERLAY_KEYS[number],BlendKey>;
