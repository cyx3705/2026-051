import type {Camera,FrameConfig} from '../../b-code-共享组件/media/src/engine-types.js';
import {DEG,GlobeCamera,lonLatToMercator} from '../../b-code-共享组件/media/src/globe-math.js';
import type {HistoricalTimeline} from './project.js';

type MapShot=FrameConfig&{photoDate:string;bearing:number;sunLonFromScene:false};
export const westwardCoverDate='1849-01-01';

// Compose each ratio around the continent. The tighter width needs a
// different globe pose, not a cut through the coast or the title.
export function westwardCamera(width:number,height:number){
 const wide=width/height>=1.55;
 return {...lonLatToMercator((wide?-70.2:-70)*DEG,38*DEG),scale:(wide?4910:6260)*1080/height};
}

export function westwardPlate(width:number,sunLon:number,height=1080){
 const camera=westwardCamera(width,height);
 const shot:MapShot={
  width,height,camera,photoDate:westwardCoverDate,bearing:0,projection:'globe',globePitch:0,
  globeLighting:'solar',globeAtmosphere:true,sunLon,sunLonFromScene:false,displayQuality:2,
  terrainFractal:true,crossSamples:true,contourDetail:true,
  layers:{height:true,landscape:true,water:true,borders:true,regionFill:true,
   events:false,cities:false,population:false,economy:false,ethnicity:false,traffic:false,divides:false},
 };
 return shot;
}

export function westwardLettering(t:HistoricalTimeline){
 return {title:t.sidebar?.title??t.title,subject:t.opening?.subtitle??'美国西进运动',
  years:t.startDate.slice(0,4)+' — '+t.endDate.slice(0,4)};
}

export function coverGrid(camera:Camera,width:number,height:number){
 // Project the graticule at the same pose as the underlying atlas.
 const globe=new GlobeCamera();globe.pitch=0;globe.syncFromMercator(camera);
 const frame=globe.frame(width,height),grid:number[][]=[];
 function line(lon:number,lat:number,dx:number,dy:number,n:number){
  let path:number[]=[];
  for(let i=0;i<=n;i++){
   const p=globe.projectLonLat((lon+dx*i)*DEG,(lat+dy*i)*DEG,frame);
   if(p.visible){
    if(!path.length)grid.push(path);
    path.push(p.x,p.y);
   }else path=[];
  }
 }
 for(let lon=-180;lon<=30;lon+=15)line(lon,-30,0,.5,240);
 for(let lat=-15;lat<=75;lat+=15)line(-180,lat,.5,0,420);
 return grid;
}
