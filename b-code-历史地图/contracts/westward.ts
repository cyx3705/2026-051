import type {HistoricalTimeline} from './project.js';

// Old shortcut routes resolve the same directory as every other film.
export const westwardId='westward-expansion';
export const westwardPolityId='United States of America';
export function usesUsLand(t?:Pick<HistoricalTimeline,'regionCountry'|'direction'|'landView'>){
 return t?.regionCountry===westwardPolityId&&(t.direction?.records==='us-land'||!t.direction&&!!t.landView);
}
