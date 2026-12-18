import type {MapState} from '../contracts/battle-types.js';

export function usesBaseAtlas(state:Partial<MapState>){
 return !!state.combatActive&&!state.settlementMap&&!state.warBorderMap&&!state.countryOverrides&&
  state.layer!=='frontfield'&&!state.frontfieldOverlay;
}

/** Translate the scene into the map SDK's rendering properties at the plugin boundary. */
export function mapStyle(state:Partial<MapState>){
 return {
  coloredBorders:!!state.combatVisible,
  // Neutral countries still use the map's reference strokes behind the faction lines.
  emphasizeNationalBorders:state.combatVisible ? !!state.borders : undefined,
  maskSelected:!!state.combatActive,
  selectionPair:state.combatPair,
  maskedCountries:state.combatCountries,
  territoryMap:state.settlementMap,
  referenceMap:state.warBorderMap,
  resistanceOverlay:state.layer==='frontfield'||!!state.frontfieldOverlay,
 };
}

// The line field still needs coalition ownership for its moving strokes.
// That flag must not select a different terrain shader or fill composite.
export function surfaceStyle(state:Partial<MapState>){
 const style=mapStyle(state);
 if(usesBaseAtlas(state))style.coloredBorders=false;
 return style;
}
