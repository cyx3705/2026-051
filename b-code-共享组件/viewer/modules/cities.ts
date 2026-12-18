import {NomosCities} from '../../map/cities.js';
export const presentation={createCities:(...args:ConstructorParameters<typeof NomosCities>)=>new NomosCities(...args)};
