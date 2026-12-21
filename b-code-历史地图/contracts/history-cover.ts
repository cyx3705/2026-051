import type {Camera,FrameConfig} from '../../b-code-共享组件/media/src/engine-types.js';
import {DEG,GlobeCamera,lonLatToMercator} from '../../b-code-共享组件/media/src/globe-math.js';
import type {HistoricalTimeline} from './project.js';

type MapShot=FrameConfig&{photoDate:string;bearing:number;sunLonFromScene:false};
type Pose=[lon:number,lat:number,scale:number];
export type HistoryCover={date:string;region:string;kicker:string;wide:Pose;narrow:Pose};
export function validCover(c:HistoryCover){
 const pose=(p:Pose)=>Array.isArray(p)&&p.length===3&&p.every(Number.isFinite)&&
  Math.abs(p[0])<=180&&Math.abs(p[1])<=85&&p[2]>0;
 return c&&typeof c.date==='string'&&/^\d{4}-\d\d-\d\d$/.test(c.date)&&Number.isFinite(Date.parse(c.date))&&
  new Date(c.date).toISOString().slice(0,10)===c.date&&pose(c.wide)&&pose(c.narrow)&&
  [c.region,c.kicker].every(s=>typeof s==='string'&&s.trim()&&s.length<=80);
}

// Compose each ratio around the continent. The tighter width needs a
// different globe pose, not a cut through the coast or the title.
export function coverCamera(cover:HistoryCover,width:number,height:number){
 const [lon,lat,scale]=width/height>=1.55?cover.wide:cover.narrow;
 return {...lonLatToMercator(lon*DEG,lat*DEG),scale:scale*1080/height};
}

export function coverPlate(cover:HistoryCover,width:number,sunLon:number,height=1080){
 const camera=coverCamera(cover,width,height);
 const shot:MapShot={
  width,height,camera,photoDate:cover.date,bearing:0,projection:'globe',globePitch:0,
  globeLighting:'solar',globeAtmosphere:true,sunLon,sunLonFromScene:false,displayQuality:2,
  terrainFractal:true,crossSamples:true,contourDetail:true,
  layers:{height:true,landscape:true,water:true,borders:true,regionFill:true,
   events:false,cities:false,population:false,economy:false,ethnicity:false,traffic:false,divides:false},
 };
 return shot;
}

export function coverLettering(t:HistoricalTimeline){
 return {title:t.sidebar?.title??t.title,subject:t.opening?.subtitle??'',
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
 for(let lon=-180;lon<180;lon+=15)line(lon,-85,0,.5,340);
 for(let lat=-75;lat<=75;lat+=15)line(-180,lat,.5,0,720);
 return grid;
}
