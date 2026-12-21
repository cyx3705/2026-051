import {fieldRender,type MapState} from '../../../2026-052-NomosCore/b-code-图引擎/src/component-api.js';
import {controlled} from './polity-style.js';

// Resolve after frame modifiers. A mode can supply its selection or overrides
// after the atlas has already prepared the dated mesh.
export function visiblePolitySubdivision(state:Partial<MapState>){
 const field=state.politySubdivision;
 if(!field||field.literalInk)return field;
 const id=field.owner;
 if(state.externalTerritories||state.highlightCountry===id||state.countryOverrides?.[id]||
    (!state.maskSelected&&(state.preselectRed?.includes(id)||state.preselectBlue?.includes(id))))return;
 return field;
}

// Ownership edits and a highlighted country change the atlas pigment, not the
// light on the ground. Only independent thematic and selection passes own RGB.
export function polityFillComposite(state:Partial<MapState>,selection:boolean,overrides:boolean){
 return fieldRender.composition.fillMode(state,selection,overrides);
}

const usa='United States of America';

// The US subdivision palette supplies its own coverage. Preserve the
// original fallback for unpartitioned US geometry as well.
export function countryFillAlpha(id:string){
 return id===usa ? .55 : .86;
}

// Keep the stable hue. Mix in neutral grey at fixed midtone so broad
// country washes stay muted without changing their coverage.
export function countryRGB(id:string):number[]{
 // Undivided geometry, including reassigned land, uses the atlas base hue.
 if(id===usa)return [...controlled.rgb];
 return fieldRender.composition.colorForId(id);
}

// Scale all three channels together after lighting. Coverage and line widths stay independent.
export const nationalBorderBrightness = 0.85;

// Shared by precise strokes and the interactive distance field. Keep the
// opacity adjustment on premultiplied coverage so it cannot change the hue.
export const borderWidthScale = 1.16;
export const borderOpacityScale = .80;
