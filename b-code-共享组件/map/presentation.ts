export {DEFAULT_CAMERA,DEFAULT_LAYERS,viewDefaults,resolveViewAction,type ViewerAction} from '../contracts/view-presets.js';
import {beginEventFrame} from './event-frame.js';
import {buildEventSpecs} from './event-specs.js';
import {NomosCities} from './cities.js';
import {loadPointLabels} from './province-index.js';
import {drawPolities,provinceGain} from './polity-labels.js';
import {RiverProjection} from './river-projection.js';
import {drawRiverNames} from './river-labels.js';
export type {EventSurface} from './event-surface.js';
export type {EventFrame} from './event-frame.js';
export type {LabelBox} from './river-labels.js';

// A fresh set of instances belongs to each map, including offscreen renderers.
export const presentation=Object.freeze({
  createCities:(...args:ConstructorParameters<typeof NomosCities>)=>new NomosCities(...args),
  createRiverProjection:()=>new RiverProjection(),
  loadEventSurface:()=>import('./event-surface.js'),
  loadPointLabels, beginEventFrame, buildEventSpecs, drawPolities, provinceGain, drawRiverNames,
});
