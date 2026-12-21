import {launchChromium} from '../../b-code-共享组件/media/host/chromium.mjs';
import {readFile,rename,rm,writeFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {basename,join,resolve} from 'node:path';
import {videoMediaNames} from '../../b-code-共享组件/media/contracts/video-form.js';
import {GlobeCamera} from '../../../2026-052-NomosCore/b-code-图引擎/src/globe.js';
import {photoOwnership} from '../contracts/country-photo.js';
import {filmCamera,photoFilm,type PhotoFilmScene} from '../contracts/photo-video.js';

export function coverFiles(stem:string):[string,string]{
 const media=videoMediaNames(stem);
 return [media.cover,media.cover4x3];
}

// Reproject the saved selection at the exact pose used by the clean overview.
// Apply transfers in order, including territory ceded by the subject.
function coverArt(scene:PhotoFilmScene,edited:boolean,image:string){
 const {profile,rings}=scene;
 if(!profile?.name||!rings?.length)throw Error('封面需要成片场景、国名和疆界');
 const globe=new GlobeCamera();
 globe.pitch=0;
 globe.syncFromMercator(filmCamera(rings));
 const frame=globe.frame(photoFilm.width,photoFilm.height);
 const project=(ring:PhotoFilmScene['rings'][number])=>ring.map(([x,y])=>{
  const p=globe.projectMercator(x,y,frame);
  return [p.x/photoFilm.width,p.y/photoFilm.height];
 });
 const shapes=[{add:true,rings:rings.slice(0,scene.baseRings??rings.length).map(project)}];
 for(const region of photoOwnership(scene.photoEdits??[]).regions){
  for(const polygon of region.geometry)shapes.push({add:region.destination===scene.subjectId,rings:polygon.map(project)});
 }
 const {name,nativeName,stripes,vertical,flagImage}=profile;
 return {name,nativeName,stripes,vertical,flagImage,edited,shapes,image};
}

// Runs in a blank Chromium page. Render 16:9 and 4:3 independently without centre-cropping.
async function paint({name,nativeName,stripes,vertical,flagImage,edited,shapes,image}:ReturnType<typeof coverArt>){
 const w=1920,h=1080,classic=1440;
 function surface(width=w,height=h){
  return Object.assign(document.createElement('canvas'),{width,height}).getContext('2d')!;
 }
 async function decode(src:string){
  const img=new Image();
  img.src=src;
  await img.decode();
  return img;
 }
 const map=await decode(image),mask=surface();
 for(const {add,rings} of shapes){
  mask.globalCompositeOperation=add?'source-over':'destination-out';
  mask.beginPath();
  for(const ring of rings){
   ring.forEach(([x,y],i)=>i?mask.lineTo(x*w,y*h):mask.moveTo(x*w,y*h));
   mask.closePath();
  }
  mask.fill('evenodd');
 }
 const pixels=mask.getImageData(0,0,w,h).data;
 let left=w,right=0,top=h,bottom=0;
 for(let i=3;i<pixels.length;i+=4)if(pixels[i]>127){
  const p=i>>2,px=p%w,py=(p-px)/w;
  left=Math.min(left,px);right=Math.max(right,px);
  top=Math.min(top,py);bottom=Math.max(bottom,py);
 }
 if(left>=right||top>=bottom)throw Error('参考图内没有可见的国土轮廓');
 const color=surface();
 color.drawImage(map,0,0,w,h);
 color.globalCompositeOperation='destination-in';
 color.drawImage(mask.canvas,0,0);
 const rim=surface();
 rim.drawImage(mask.canvas,0,0);
 rim.globalCompositeOperation='source-in';
 rim.fillStyle='#ffe5a2';rim.fillRect(0,0,w,h);

 const flag=flagImage?.startsWith('data:image/')?await decode(flagImage):undefined;
 await document.fonts.ready;

 function clampAxis(loA:number,hiA:number,loB:number,hiB:number,val:number){
  const lo=Math.max(loA,loB),hi=Math.min(hiA,hiB);
  return lo<=hi?Math.max(lo,Math.min(hi,val)):Math.max(loA,Math.min(hiA,val));
 }

 function renderVariant(outW:number){
  const wide=outW>1600;
  const x=wide?88:56,titleWidth=wide?610:470,start=x+titleWidth,end=outW-(wide?44:24);
  const padY=52,bw=right-left,bh=bottom-top;
  const scale=Math.max(0.2,Math.min(wide?1.24:1.08,(end-start)/bw,(h-2*padY)/bh));
  const rawDx=(start+end)/2-((left+right)/2)*scale,rawDy=h/2-((top+bottom)/2)*scale;
  const dx=clampAxis(start-left*scale,end-right*scale,outW-w*scale,0,rawDx);
  const dy=clampAxis(padY-top*scale,h-padY-bottom*scale,h-h*scale,0,rawDy);

  const ctx=surface(outW,h);
  ctx.fillStyle='#29484f';ctx.fillRect(0,0,outW,h);
  ctx.save();
  ctx.globalAlpha=.82;ctx.filter='saturate(0.72)';
  ctx.drawImage(map,dx,dy,w*scale,h*scale);
  if(dx>0)ctx.drawImage(map,0,0,1,h,0,dy,dx+1,h*scale);
  if(dx+w*scale<outW)ctx.drawImage(map,w-1,0,1,h,dx+w*scale-1,dy,outW-(dx+w*scale)+1,h*scale);
  if(dy>0)ctx.drawImage(map,0,0,w,1,dx,0,w*scale,dy+1);
  if(dy+h*scale<h)ctx.drawImage(map,0,h-1,w,1,dx,dy+h*scale-1,w*scale,h-(dy+h*scale)+1);
  ctx.restore();

  ctx.save();
  ctx.translate(dx,dy);ctx.scale(scale,scale);
  ctx.shadowColor='#041a20';ctx.shadowBlur=40;
  ctx.drawImage(mask.canvas,0,0);
  ctx.shadowBlur=0;
  for(let a=0;a<12;a++)ctx.drawImage(rim.canvas,Math.cos(a*Math.PI/6)*3/scale,Math.sin(a*Math.PI/6)*3/scale);
  ctx.filter='saturate(1.5) brightness(1.16)';
  ctx.drawImage(color.canvas,0,0);
  ctx.restore();

  const shade=ctx.createLinearGradient(0,0,outW,0);
  shade.addColorStop(0,'#09212878');
  shade.addColorStop((start-20)/outW,'#09212842');
  shade.addColorStop(Math.min(1,(start+140)/outW),'#0b202700');
  ctx.fillStyle=shade;ctx.fillRect(0,0,outW,h);

  const room=Math.min(720,Math.max(titleWidth-24,left*scale+dx-x-36));
  const serif='Georgia,"Source Han Serif SC","Noto Serif SC","SimSun",serif';
  const sans='"Microsoft YaHei","Noto Sans SC",sans-serif';
  const chars=Array.from(name);
  const split=Math.ceil(chars.length/2);
  const stack=chars.length>6||(chars.length>=4&&/^\p{Script=Han}+$/u.test(name));
  const lines=stack?[chars.slice(0,split).join(''),chars.slice(split).join('')]:[name];
  const maxSize=256;
  ctx.font='bold '+maxSize+'px '+serif;
  const size=Math.min(maxSize,Math.floor(maxSize*room/Math.max(...lines.map(s=>ctx.measureText(s).width))));
  const gap=Math.round(size*1.04),titleHeight=size+(lines.length-1)*gap;
  const subtitle=nativeName&&nativeName!==name;
  const flagW=wide?176:156,flagH=Math.round(flagW*3/4);
  const headerGap=flagH+44,rule=headerGap+titleHeight+(subtitle?112:42);
  ctx.save();
  ctx.translate(0,Math.round((h-rule)/2));
  ctx.fillStyle='#f9eaca';ctx.fillRect(x-3,-3,flagW+6,flagH+6);
  if(flag)ctx.drawImage(flag,x,0,flagW,flagH);
  else if(stripes?.length){
   const n=stripes.length;
   stripes.forEach((c,i)=>{
    ctx.fillStyle=c;
    if(vertical)ctx.fillRect(x+Math.round(i*flagW/n),0,Math.ceil(flagW/n),flagH);
    else ctx.fillRect(x,Math.round(i*flagH/n),flagW,Math.ceil(flagH/n));
   });
  }
  const brandX=x+flagW+30;
  ctx.textBaseline='middle';
  ctx.shadowColor='#001018';ctx.shadowBlur=14;ctx.shadowOffsetY=4;
  ctx.font='bold '+(wide?42:38)+'px '+serif;ctx.fillStyle='#fff6de';
  ctx.fillText('Nomos',brandX,Math.round(flagH*.33));
  ctx.fillStyle='#e6c687';ctx.fillRect(brandX,Math.round(flagH*.56),36,2);
  ctx.font='600 '+(wide?32:29)+'px '+sans;
  ctx.fillText(edited?'架空地理':'世界地理',brandX,Math.round(flagH*.74));
  ctx.font='bold '+size+'px '+serif;
  ctx.fillStyle='#fff9e9';ctx.shadowBlur=26;
  lines.forEach((line,i)=>ctx.fillText(line,x-5,headerGap+size/2+i*gap,room));
  ctx.fillStyle='#f1d69f';ctx.font='italic '+(wide?46:42)+'px '+serif;
  if(subtitle)ctx.fillText(nativeName,x,rule-68,room);
  ctx.shadowBlur=0;ctx.shadowOffsetY=0;
  ctx.fillRect(x,rule,room*.63,2);
  ctx.translate(x+room*.63+14,rule+1);ctx.rotate(Math.PI/4);ctx.fillRect(-5,-5,10,10);
  ctx.restore();
  return ctx.canvas.toDataURL('image/jpeg',.95).split(',')[1];
 }

 return [renderVariant(w),renderVariant(classic)];
}

export async function generateFilmCovers(dir:string,signal:AbortSignal,stem=basename(resolve(dir))){
 signal.throwIfAborted();
 const [snapshot,draft,overview]=await Promise.all([
  readFile(join(dir,'scene.json'),{encoding:'utf8',signal}),
  readFile(join(dir,'draft.json'),{encoding:'utf8',signal}),
  readFile(join(dir,'参考图','1-国家简介.jpg'),{signal}),
 ]);
 const art=coverArt(JSON.parse(snapshot),JSON.parse(draft).edited,'data:image/jpeg;base64,'+overview.toString('base64'));
 const browser=await launchChromium({channel:'chromium'});
 const close=()=>void browser.close();
 signal.addEventListener('abort',close);
 try{
  signal.throwIfAborted();
  const page=await browser.newPage({offline:true});
  const images=await page.evaluate(paint,art);
  return await writeCovers(dir,images,signal,stem);
 }finally{
  signal.removeEventListener('abort',close);
  await browser.close();
 }
}

export async function writeCovers(dir:string,images:string[],signal:AbortSignal,stem=basename(resolve(dir))){
 const files=coverFiles(stem).map(f=>join(dir,f));
 const temp=files.map(f=>f+'.'+randomUUID()+'.tmp');
 try{
  for(const [i,file] of temp.entries())await writeFile(file,Buffer.from(images[i],'base64'),{signal});
  signal.throwIfAborted();
  for(const [i,file] of files.entries())await rename(temp[i],file);
  return files;
 }finally{
  await Promise.all(temp.map(f=>rm(f,{force:true})));
 }
}
