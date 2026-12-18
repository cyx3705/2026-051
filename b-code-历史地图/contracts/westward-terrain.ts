const rad = Math.PI / 180;
export const westwardTerrainId = 'westward-120m';
export const westwardTerrainEndpoint = '/terrain/super-resolution';
export const westwardSampleMetres = 120;
export const westwardTileBatchSize = 4;
export const westwardFullPixelMetres = 100;
export const westwardMaxPixelMetres = 150;
export const westwardTileSide = 256;
export const westwardTileBytes = westwardTileSide ** 2 * 2 * Float32Array.BYTES_PER_ELEMENT;
export const westwardTileMetres = westwardTileSide * westwardSampleMetres;
export const westwardFullViewMetres = 120_000;
export const westwardMaxViewMetres = 150_000;

export const terrainEarthRadius = 6378137;
export const terrainNativeLatitude = Math.atan(Math.sinh(Math.PI));
export const terrainChartStride = 512;
export const terrainChartColumns = 16;
export const terrainChartRadius = 96;
export type TerrainChart = {id:number;lon:number;lat:number;tileX:number;tileY:number};

// Nearby stereographic grids keep the 120 m projection scale within roughly 1%
// of ground scale. Inference addresses leave room for the model's context halo.
export const terrainCharts:TerrainChart[]=[];
for(let degrees=-90;degrees<=90;degrees+=15){
 const lat=degrees*rad, count=Math.max(1,2*Math.round(12*Math.cos(lat)));
 for(let col=0;col<count;col++){
  const id=terrainCharts.length;
  terrainCharts.push({id,lon:2*Math.PI*col/count,lat,
   tileX:(id%terrainChartColumns)*terrainChartStride,tileY:Math.floor(id/terrainChartColumns)*terrainChartStride});
 }
}

export function nearestTerrainChart(lon:number,lat:number):TerrainChart{
 let selected=terrainCharts[0],best=-Infinity;
 const cosLat=Math.cos(lat),sinLat=Math.sin(lat);
 for(const chart of terrainCharts){
  const score=sinLat*Math.sin(chart.lat)+cosLat*Math.cos(chart.lat)*Math.cos(lon-chart.lon);
  if(score>best){selected=chart;best=score;}
 }
 return selected;
}

export function projectTerrain(lon:number,lat:number,chart:TerrainChart){
 const sinLat=Math.sin(lat),cosLat=Math.cos(lat),sinOrigin=Math.sin(chart.lat),cosOrigin=Math.cos(chart.lat);
 const meridian=lon-chart.lon, facing=cosLat*Math.cos(meridian);
 const scale=2*terrainEarthRadius/(1+sinOrigin*sinLat+cosOrigin*facing);
 return {x:scale*cosLat*Math.sin(meridian),y:scale*(cosOrigin*sinLat-sinOrigin*facing)};
}

export function westwardTileAvailable(x:number,y:number){
 if(!Number.isSafeInteger(x)||!Number.isSafeInteger(y))return false;
 const col=Math.round(x/terrainChartStride),row=Math.round(y/terrainChartStride);
 if(col<0||col>=terrainChartColumns||row<0)return false;
 const chart=terrainCharts[row*terrainChartColumns+col];
 return !!chart&&Math.abs(x-chart.tileX)<=terrainChartRadius&&Math.abs(y-chart.tileY)<=terrainChartRadius;
}
