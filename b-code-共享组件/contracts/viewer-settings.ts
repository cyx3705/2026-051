import type { MapViewSettings } from '../../../2026-052-NomosCore/b-code-图引擎/contracts/index.js';
import { blendPatch } from '../../../2026-052-NomosCore/b-code-图引擎/contracts/field-blend.js';
import { isMapStyle, paperLightness, normalizeTone } from '../../../2026-052-NomosCore/b-code-图引擎/contracts/map-style.js';

const ALLOWED_KEYS = new Set<keyof MapViewSettings>([
  'grid', 'camera',
  'projection',
  'globeLighting',
  'globeAtmosphere',
  'globePitch',
  'sunLon',
  'sunLonFromScene',
  'displayQuality',
  'phaseShift',
  'terrainFractal',
  'bendScale',
  'bendStrength',
  'fractalIntensity',
  'sourceStrength',
  'crossSamples',
  'contourDetail',
  'layers',
  'blend',
  'mapStyle',
  'polityLanguage',
  'paperLightness',
  'saturation','contrast',
  'historyDate',
  'highlightCountry',
  'highlightColor',
  'soloHighlight',
]);

export function sanitizeSettings(raw: Record<string, unknown>): MapViewSettings {
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(raw)) {
    if(key==='mapStyle'&&!isMapStyle(val))continue;
    if(key==='polityLanguage'&&val!=='en'&&val!=='zh')continue;
    if(key==='paperLightness'||key==='saturation'||key==='contrast'){
      if(Number.isFinite(val))out[key]=key==='paperLightness'?paperLightness(val):normalizeTone(val);
      continue;
    }
    if (ALLOWED_KEYS.has(key as keyof MapViewSettings) && val !== undefined) {
      out[key] = key==='blend'?blendPatch(val):val;
    }
  }
  return out as MapViewSettings;
}

export function mergeSettings(current:MapViewSettings,cleanPatch:MapViewSettings,defaultsOnly:boolean):MapViewSettings {
  const next: MapViewSettings = defaultsOnly
    ? { ...cleanPatch, ...current, layers: { ...cleanPatch.layers, ...current.layers } }
    : { ...current, ...cleanPatch, layers: cleanPatch.layers ? { ...current.layers, ...cleanPatch.layers } : current.layers };
  if(cleanPatch.blend)next.blend=defaultsOnly?{...cleanPatch.blend,...current.blend}:{...current.blend,...cleanPatch.blend};
  return next;
}
