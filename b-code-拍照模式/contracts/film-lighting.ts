import type {Point} from '../../b-code-共享组件/media/src/engine-types.js';
import {DEG,RAD,SOLAR_DECLINATION,mercatorToLonLat,wrapLon,GlobeEyeAdaptation,type GlobeFrame} from '../../../2026-052-NomosCore/b-code-图引擎/src/globe.js';

// Signed distance to the terminator is Earth radius times solar elevation.
export const filmMinSunElevationDeg=9;
export function filmSunLongitude(border:Point[]){
 if(!border.length)throw Error('缺少国境，无法确定日照');
 const anchor=mercatorToLonLat(...border[0]).lon;
 const sinD=Math.sin(SOLAR_DECLINATION),cosD=Math.cos(SOLAR_DECLINATION);
 // Intersect the permitted solar longitude intervals for all border points.
 // Pick the western end to preserve the direction of afternoon light.
 function range(elevation:number){
  const threshold=Math.sin(elevation);
  let west=-Infinity,east=Infinity;
  for(const [x,y] of border){
   const {lon,lat}=mercatorToLonLat(x,y);
   const cosine=(threshold-Math.sin(lat)*sinD)/(Math.cos(lat)*cosD);
   if(cosine>1)return;
   if(cosine<=-1)continue;
   const hour=Math.acos(cosine);
   const center=anchor+wrapLon(lon-anchor);
   west=Math.max(west,center-hour);
   east=Math.min(east,center+hour);
   if(west>east)return;
  }
  return Number.isFinite(west)?west:anchor;
 }
 const target=filmMinSunElevationDeg*DEG;
 let sun=range(target);
 if(sun===undefined){
  // Fixed solar declination can make the requested margin impossible near
  // the poles or across wide territories. Maximise the minimum elevation.
  let low=-Math.PI/2,high=target;
  sun=anchor;
  for(let i=0;i<24;i++){
   const mid=(low+high)/2;
   const candidate=range(mid);
   if(candidate===undefined)high=mid;
   else{low=mid;sun=candidate;}
  }
 }
 return wrapLon(sun)*RAD;
}

// Match the viewer's settled exposure at each pose, independent of render order and speed.
export function meterShot(pose:GlobeFrame,measured?:GlobeFrame){
 // A shot's labels, background and subject use separate frame objects.
 // Share only the settled meter readings, never the mutable projection.
 if(measured&&pose.lightingMode===measured.lightingMode&&
    pose.width===measured.width&&pose.height===measured.height&&
    pose.lon===measured.lon&&pose.lat===measured.lat&&pose.scale===measured.scale&&
    pose.pitch===measured.pitch&&pose.bearing===measured.bearing&&
    pose.fovX===measured.fovX&&pose.fovY===measured.fovY&&pose.shiftX===measured.shiftX&&
    pose.sunVisibleFraction===measured.sunVisibleFraction&&
    pose.sunDirEcef.every((v,i)=>v===measured.sunDirEcef[i])){
  pose.exposure=measured.exposure;
  pose.starExposure=measured.starExposure;
  return;
 }
 new GlobeEyeAdaptation().update(pose,0);
}
