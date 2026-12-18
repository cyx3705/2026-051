import type {HistoricalTimeline} from './project.js';

export const westwardId='westward-expansion';
export const westwardPolityId='United States of America';

// Pre-registry snapshots have no topic id. A different topic in the same
// country must never inherit the North American land or event rules.
export function isWestward(t?:Pick<HistoricalTimeline,'topicId'|'regionCountry'|'direction'>){
 if(t?.regionCountry!==westwardPolityId)return false;
 if(t.topicId)return t.topicId===westwardId;
 const d=t.direction;
 return !d||d.home==='USA'&&(!d.series||d.series==='us-westward');
}

// Effective dates in the film's USA footprint series, keyed independently
// of the translated headings and of the rotating event slots.
export const secessions:Readonly<Record<string,string>>={
 '1860-12-20':'sc','1861-01-09':'ms','1861-01-10':'fl','1861-01-11':'al','1861-01-19':'ga','1861-01-26':'la',
 '1861-02-01':'tx','1861-04-17':'va','1861-05-06':'ar','1861-05-20':'nc','1861-06-08':'tn',
};
