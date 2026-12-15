import type {Bounds,Camera,Point} from './engine-types.js';

export const EARTH_R=6378137.0;
export const DEG=Math.PI/180;
export const RAD=180/Math.PI;
export const MAX_MERC_LAT=85.05112878*DEG;
export const FOV_Y=38*DEG;
export const TAN_HALF_FOV=Math.tan(FOV_Y*0.5);
export const SOLAR_DECLINATION=16.5*DEG;
export const GLOBE_MAX_SCALE=38000;
export type Vec3=[number,number,number];

export interface GlobeFrame {
 lon:number;lat:number;cosLat:number;sinLat:number;scale:number;pitch:number;bearing:number;
 width:number;height:number;aspect:number;fovX:number;fovY:number;distance:number;altitude:number;
 camPosU:Vec3;camEcefU:Vec3;cR:Vec3;cU:Vec3;cF:Vec3;E:Vec3;N:Vec3;U:Vec3;camMercX:number;camMercY:number;
}

export function wrapLon(lon:number){let r=(lon+Math.PI)%(2*Math.PI);if(r<0)r+=2*Math.PI;return r-Math.PI;}
export function clamp(v:number,lo:number,hi:number){return v<lo?lo:v>hi?hi:v;}
export function mercatorToLonLat(x:number,y:number){return {lon:wrapLon(x/EARTH_R),lat:2*Math.atan(Math.exp(clamp(y/EARTH_R,-6.5,6.5)))-Math.PI*0.5};}
export function lonLatToMercator(lon:number,lat:number){const c=clamp(lat,-MAX_MERC_LAT,MAX_MERC_LAT);return {x:EARTH_R*lon,y:EARTH_R*Math.log(Math.tan(Math.PI*0.25+c*0.5))};}
export function lonLatToUnit(lon:number,lat:number):Vec3{const c=Math.cos(lat);return [c*Math.cos(lon),c*Math.sin(lon),Math.sin(lat)];}

export class GlobeCamera {
 lon=12.5*DEG;lat=47*DEG;scale=14500;pitch=16*DEG;bearing=0;
 syncFromMercator(cam:{x:number;y:number;scale:number}){const ll=mercatorToLonLat(cam.x,cam.y);this.lon=ll.lon;this.lat=clamp(ll.lat,-84.5*DEG,84.5*DEG);this.scale=clamp(cam.scale,0.05,GLOBE_MAX_SCALE);}
 syncToMercator(cam:{x:number;y:number;scale:number}){const m=lonLatToMercator(this.lon,this.lat);cam.x=m.x;cam.y=m.y;cam.scale=this.scale;}
 frame(width:number,height:number,_lighting:'studio'|'solar'='studio',_sunLon=22):GlobeFrame{
  const w=Math.max(1,width),h=Math.max(1,height),aspect=w/h;
  const cosLat=Math.cos(this.lat),sinLat=Math.sin(this.lat),cosLon=Math.cos(this.lon),sinLon=Math.sin(this.lon);
  const cosP=Math.cos(this.pitch),sinP=Math.sin(this.pitch),cosB=Math.cos(this.bearing),sinB=Math.sin(this.bearing);
  const E:Vec3=[-sinLon,cosLon,0],N:Vec3=[-sinLat*cosLon,-sinLat*sinLon,cosLat],U:Vec3=[cosLat*cosLon,cosLat*sinLon,sinLat];
  const distance=clamp((h*this.scale*Math.max(0.28,cosLat))/(2*TAN_HALF_FOV),25,4.4e7),dU=distance/EARTH_R;
  const cR:Vec3=[cosB,-sinB,0],cF:Vec3=[sinP*sinB,sinP*cosB,-cosP],cU:Vec3=[cosP*sinB,cosP*cosB,sinP];
  const camPosU:Vec3=[-dU*cF[0],-dU*cF[1],-dU*cF[2]];
  const camEcefU:Vec3=[U[0]+camPosU[0]*E[0]+camPosU[1]*N[0]+camPosU[2]*U[0],U[1]+camPosU[0]*E[1]+camPosU[1]*N[1]+camPosU[2]*U[1],U[2]+camPosU[0]*E[2]+camPosU[1]*N[2]+camPosU[2]*U[2]];
  const altitude=Math.max(0,(Math.hypot(...camEcefU)-1)*EARTH_R),merc=lonLatToMercator(this.lon,this.lat);
  return {lon:this.lon,lat:this.lat,cosLat,sinLat,scale:this.scale,pitch:this.pitch,bearing:this.bearing,width:w,height:h,aspect,fovX:TAN_HALF_FOV*aspect,fovY:TAN_HALF_FOV,distance,altitude,camPosU,camEcefU,cR,cU,cF,E,N,U,camMercX:merc.x,camMercY:merc.y};
 }
 projectLonLat(lon:number,lat:number,f:GlobeFrame){
  const p=lonLatToUnit(lon,lat);
  if(p[0]*f.camEcefU[0]+p[1]*f.camEcefU[1]+p[2]*f.camEcefU[2]<=1+1e-10)return {x:-1e6,y:-1e6,visible:false,limb:0};
  const dx=p[0]-f.U[0],dy=p[1]-f.U[1],dz=p[2]-f.U[2];
  const rE=dx*f.E[0]+dy*f.E[1]+dz*f.E[2],rN=dx*f.N[0]+dy*f.N[1]+dz*f.N[2],rU=dx*f.U[0]+dy*f.U[1]+dz*f.U[2];
  const vx=rE-f.camPosU[0],vy=rN-f.camPosU[1],vz=rU-f.camPosU[2],z=vx*f.cF[0]+vy*f.cF[1]+vz*f.cF[2];
  if(z<=1e-7)return {x:-1e6,y:-1e6,visible:false,limb:0};
  const ndcX=(vx*f.cR[0]+vy*f.cR[1]+vz*f.cR[2])/(z*f.fovX),ndcY=(vx*f.cU[0]+vy*f.cU[1]+vz*f.cU[2])/(z*f.fovY);
  const vLen=Math.hypot(vx,vy,vz)||1;
  const vxE=(vx*f.E[0]+vy*f.N[0]+vz*f.U[0])/vLen,vyE=(vx*f.E[1]+vy*f.N[1]+vz*f.U[1])/vLen,vzE=(vx*f.E[2]+vy*f.N[2]+vz*f.U[2])/vLen;
  return {x:(ndcX*0.5+0.5)*f.width,y:(0.5-ndcY*0.5)*f.height,visible:true,limb:clamp(-(vxE*p[0]+vyE*p[1]+vzE*p[2]),0,1)};
 }
 projectMercator(mx:number,my:number,f:GlobeFrame){const ll=mercatorToLonLat(mx,my);return this.projectLonLat(ll.lon,ll.lat,f);}
 unproject(px:number,py:number,f:GlobeFrame){
  const ndcX=(px/f.width)*2-1,ndcY=1-(py/f.height)*2,rayX=ndcX*f.fovX;
  const dx=f.cF[0]+rayX*f.cR[0]+ndcY*f.fovY*f.cU[0],dy=f.cF[1]+rayX*f.cR[1]+ndcY*f.fovY*f.cU[1],dz=f.cF[2]+rayX*f.cR[2]+ndcY*f.fovY*f.cU[2];
  const dLen=Math.hypot(dx,dy,dz)||1,rx=dx/dLen,ry=dy/dLen,rz=dz/dLen,r0=f.camPosU;
  const rDotD=r0[0]*rx+r0[1]*ry+r0[2]*rz,qx=r0[0]-rDotD*rx,qy=r0[1]-rDotD*ry,qz=r0[2]-rDotD*rz,qDotU=r0[2]-rDotD*rz;
  const disc=rz*rz-2*qDotU-(qx*qx+qy*qy+qz*qz);
  if(disc<0)return {hit:false,lon:this.lon,lat:this.lat,x:f.camMercX,y:f.camMercY};
  const b=-(rDotD+rz),c=r0[0]*r0[0]+r0[1]*r0[1]+r0[2]*r0[2]+2*r0[2],t=c/Math.max(1e-12,b+Math.sqrt(disc));
  const hE=r0[0]+t*rx,hN=r0[1]+t*ry,hU=r0[2]+t*rz;
  const nx=f.U[0]+hE*f.E[0]+hN*f.N[0]+hU*f.U[0],ny=f.U[1]+hE*f.E[1]+hN*f.N[1]+hU*f.U[1],nz=f.U[2]+hE*f.E[2]+hN*f.N[2]+hU*f.U[2];
  const nLen=Math.hypot(nx,ny,nz)||1,lon=Math.atan2(ny/nLen,nx/nLen),lat=Math.asin(clamp(nz/nLen,-1,1)),m=lonLatToMercator(lon,lat);
  return {hit:true,lon,lat,x:m.x,y:m.y};
 }
}

export const defaultSunsetAt=.82;
export function sunsetLongitudeForView(camera:{x:number;y:number;scale:number},width:number,height:number,fraction=.94,eastOffsetDeg=0):number{
 const globe=new GlobeCamera();globe.syncFromMercator(camera);globe.pitch=0;globe.bearing=0;
 const frame=globe.frame(width,height),center=width/2,y=height/2;
 let right=width;
 if(!globe.unproject(right,y,frame).hit){
  let visible=center;for(let i=0;i<16;i++){const mid=(visible+right)/2;if(globe.unproject(mid,y,frame).hit)visible=mid;else right=mid;}
  right=visible;
 }
 let aim=center+(right-center)*fraction;
 if(!globe.unproject(aim,y,frame).hit){
  let visible=center;for(let i=0;i<16;i++){const mid=(visible+aim)/2;if(globe.unproject(mid,y,frame).hit)visible=mid;else aim=mid;}
  aim=visible;
 }
 const {lon,lat}=globe.unproject(aim,y,frame);
 const hourAngle=Math.acos(clamp(-Math.tan(lat)*Math.tan(SOLAR_DECLINATION),-1,1));
 return wrapLon(lon+eastOffsetDeg*DEG-hourAngle)*RAD;
}

export function fitDeclarationOutlines(points:readonly Point[],view:{width:number;height:number;globe?:boolean;pitch?:number;bearing?:number},minSpan=120000,preferBoundsCenter=false):Camera|undefined{
 if(!points.length)return;
 const pad=0.08,width=view.width*(1-2*pad),height=view.height*(1-2*pad);
 if(!view.globe){
  let west=Infinity,east=-Infinity,south=Infinity,north=-Infinity;
  for(const [x,y] of points){west=Math.min(west,x);east=Math.max(east,x);south=Math.min(south,y);north=Math.max(north,y);}
  return {x:(west+east)/2,y:(south+north)/2,scale:Math.max(minSpan/Math.min(width,height),(east-west)/width,(north-south)/height)};
 }
 const coordinates=points.map(p=>mercatorToLonLat(...p));
 const sum:Vec3=[0,0,0],longitudes:number[]=[];
 let south=Infinity,north=-Infinity;
 for(const {lon,lat} of coordinates){
  const v=lonLatToUnit(lon,lat);sum[0]+=v[0];sum[1]+=v[1];sum[2]+=v[2];
  longitudes.push(lon);south=Math.min(south,lat);north=Math.max(north,lat);
 }
 longitudes.sort((a,b)=>a-b);
 let gap=0,west=longitudes[0],span=0;
 for(let i=0;i<longitudes.length;i++){
  const next=longitudes[i+1]??(longitudes[0]+2*Math.PI),diff=next-longitudes[i];
  if(diff>gap){gap=diff;west=next;span=2*Math.PI-diff;}
 }
 const center=lonLatToMercator(wrapLon(west+span/2),(south+north)/2);
 const len=Math.hypot(...sum)||1,point=lonLatToMercator(Math.atan2(sum[1]/len,sum[0]/len),Math.asin(clamp(sum[2]/len,-1,1)));
 const globe=new GlobeCamera();globe.pitch=view.pitch??0;globe.bearing=view.bearing??0;
 let best:Camera|undefined;
 for(const candidate of [center,point]){
  const fits=(scale:number)=>{
   globe.syncFromMercator({...candidate,scale});
   const frame=globe.frame(view.width,view.height);
   return coordinates.every(({lon,lat})=>{
    const p=globe.projectLonLat(lon,lat,frame);
    return p.visible&&p.limb>.02&&Math.abs(p.x-view.width/2)<=width/2&&Math.abs(p.y-view.height/2)<=height/2;
   });
  };
  let hi=best?.scale??GLOBE_MAX_SCALE,lo=minSpan/Math.min(width,height);
  if(!fits(hi))continue;
  for(let i=0;i<14;i++){const mid=(lo+hi)/2;if(fits(mid))hi=mid;else lo=mid;}
  best={...candidate,scale:hi};
  if(preferBoundsCenter)return best;
 }
 return best;
}

export function boundsOf(points:readonly Point[]):Bounds{
 let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
 for(const [x,y] of points){x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y);}
 return [x0,y0,x1,y1];
}
