import type {ViewerSettings,ViewerSnapshot} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/panel.js';
import type {BlendKey} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/field-blend.js';

export const demographicOwner={id:'demographics',overlays:['populationOverlay','buildingOverlay','ethnicityOverlay'] as const};
export const overlayOwners=[demographicOwner];
export function overlayDisabled(key:keyof ViewerSettings,s:ViewerSnapshot){
 if(key==='mobilityOverlay'||key==='frontTemperatureOverlay'){
  const catalog=s.fieldCatalog;
  const fields=catalog?.fieldDirectory?.flatMap(g=>g.fields);
  const field=fields?.find(f=>f.layer===viewerLayers[key]);
  return !s.gpu||!catalog||!field?.inputs||field.inputs.some(id=>{
   const layer=fields?.find(f=>f.id===id)?.layer??id;
   return catalog.fields[layer as keyof typeof catalog.fields]!==true;
  });
 }
 if(key==='buildingOverlay')return !s.gpu||!s.buildingAvailable;
 if(key==='populationOverlay')return !s.gpu||!s.populationAvailable;
 if(key==='ethnicityOverlay')return !s.gpu||!s.ethnicityAvailable;
 if(key==='waterOverlay'||key==='trafficOverlay')return !s.waterOverlayAvailable||s.fieldCatalog?.fields[overlayFields[key]]===false;
 if(key==='dividesOverlay'&&s.fieldCatalog?.fields.divides===false)return true;
 if(key==='heightOverlay'||key==='landscapeOverlay'||key==='economyOverlay'||key==='eventsOverlay')
  return !s.gpu||s.fieldCatalog?.fields[overlayFields[key]]===false;
 return false;
}
export const MAP_OVERLAY_KEYS=['heightOverlay','landscapeOverlay','economyOverlay','populationOverlay','buildingOverlay','ethnicityOverlay','dividesOverlay','eventsOverlay','regionFill','trafficOverlay','cities','borders','waterOverlay'] as const;
export const TERRAIN_DETAIL_KEYS=['terrainFractal'] as const;
export const overlayFields={
 heightOverlay:'height',landscapeOverlay:'landscape',economyOverlay:'economy',populationOverlay:'population',buildingOverlay:'building',
 ethnicityOverlay:'ethnicity',regionFill:'regionFill',waterOverlay:'water',dividesOverlay:'divides',
 trafficOverlay:'traffic',borders:'borders',cities:'cities',eventsOverlay:'events'
} as const satisfies Record<typeof MAP_OVERLAY_KEYS[number],BlendKey>;

// Map controls include displays without a blend slider.
export const viewerLayers={...overlayFields,mobilityOverlay:'mobility',frontTemperatureOverlay:'frontTemperature'} as const;
