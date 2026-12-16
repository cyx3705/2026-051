import {chromium} from 'playwright';
import {readFile,rename,rm,writeFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {GlobeCamera} from '../../../2026-052-NomosCore/b-code-图引擎/src/globe.js';
import {photoOwnership} from '../contracts/country-photo.js';
import {filmCamera,photoFilm,type PhotoFilmScene} from '../contracts/photo-video.js';

export const coverFiles=['cover.jpg','cover-4x3.jpg'] as const;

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

// Runs in a blank Chromium page. Keep both formats on one canvas until JPEG encoding.
async function paint({name,nativeName,stripes,vertical,flagImage,edited,shapes,image}:ReturnType<typeof coverArt>){
 const w=1920,h=1080,classic=1440,crop=(w-classic)/2;
 function surface(width=w){
  return Object.assign(document.createElement('canvas'),{width,height:h}).getContext('2d')!;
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
 // Fit the full silhouette within the classic crop, even for long east-west countries.
 const pixels=mask.getImageData(0,0,w,h).data;
 let left=w,right=0;
 for(let i=3;i<pixels.length;i+=4)if(pixels[i]>127){
  const x=(i>>2)%w;
  left=Math.min(left,x);right=Math.max(right,x);
 }
 if(left>=right)throw Error('参考图内没有可见的国土轮廓');
 const x=crop+72,start=x+590,end=w-crop-54;
 const scale=Math.min(1,(end-start)/(right-left));
 const dx=Math.max(start-left*scale,Math.min(0,end-right*scale)),dy=(1-scale)*h/2;
 const color=surface();
 color.drawImage(map,0,0,w,h);
 color.globalCompositeOperation='destination-in';
 color.drawImage(mask.canvas,0,0);
 const ctx=surface();
 ctx.save();
 ctx.translate(dx,dy);ctx.scale(scale,scale);
 ctx.globalAlpha=.57;
 ctx.filter='saturate(0.58)';
 ctx.drawImage(map,0,0,w,h);
 ctx.filter='none';ctx.globalAlpha=1;
 // Fade exposed edges of a reduced overview into the sea instead of stretching it.
 if(scale<1||dx){
  ctx.globalCompositeOperation='destination-in';
  for(const dim of [ctx.createLinearGradient(0,0,w,0),ctx.createLinearGradient(0,0,0,h)]){
   for(const p of [0,.08,.92,1])dim.addColorStop(p,p===0||p===1?'transparent':'black');
   ctx.fillStyle=dim;ctx.fillRect(0,0,w,h);
  }
 }
 ctx.restore();
 ctx.globalCompositeOperation='destination-over';
 ctx.fillStyle='#102b31';ctx.fillRect(0,0,w,h);
 ctx.globalCompositeOperation='source-over';
 ctx.save();
 ctx.translate(dx,dy);ctx.scale(scale,scale);
 ctx.shadowColor='#041a20';ctx.shadowBlur=40;
 ctx.drawImage(mask.canvas,0,0);
 ctx.shadowBlur=0;
 mask.globalCompositeOperation='source-in';
 mask.fillStyle='#ffe5a2';mask.fillRect(0,0,w,h);
 for(let a=0;a<12;a++)ctx.drawImage(mask.canvas,Math.cos(a*Math.PI/6)*3,Math.sin(a*Math.PI/6)*3);
 ctx.filter='saturate(1.5) brightness(1.16)';
 ctx.drawImage(color.canvas,0,0);ctx.restore();
 const shade=ctx.createLinearGradient(0,0,w,0);
 shade.addColorStop(0,'#061e28eb');shade.addColorStop(.31,'#071e28c9');
 shade.addColorStop(.59,'#0b202700');shade.addColorStop(1,'#081c253b');
 ctx.fillStyle=shade;ctx.fillRect(0,0,w,h);

 const room=Math.min(720,left*scale+dx-x-40);
 const serif='Georgia,"Source Han Serif SC","Noto Serif SC","SimSun",serif';
 const sans='"Microsoft YaHei","Noto Sans SC",sans-serif';
 const flag=flagImage?.startsWith('data:image/')?await decode(flagImage):undefined;
 await document.fonts.ready;
 // Keep short names legible in thumbnails. Stack four Chinese characters as two pairs.
 const chars=Array.from(name);
 const split=Math.ceil(chars.length/2);
 const stack=chars.length>6||(chars.length>=4&&/^\p{Script=Han}+$/u.test(name));
 const lines=stack?[chars.slice(0,split).join(''),chars.slice(split).join('')]:[name];
 const maxSize=256;
 ctx.font='bold '+maxSize+'px '+serif;
 const size=Math.min(maxSize,Math.floor(maxSize*room/Math.max(...lines.map(s=>ctx.measureText(s).width))));
 const gap=Math.round(size*1.04),titleHeight=size+(lines.length-1)*gap;
 const subtitle=nativeName&&nativeName!==name;
 const rule=124+titleHeight+(subtitle?112:42);
 ctx.translate(0,Math.round((h-rule)/2));
 ctx.fillStyle='#f9eaca';ctx.fillRect(x-2,-2,108,82);
 if(flag)ctx.drawImage(flag,x,0,104,78);
 else if(stripes?.length){
  const n=stripes.length;
  stripes.forEach((c,i)=>{
   ctx.fillStyle=c;
   if(vertical)ctx.fillRect(x+Math.round(i*104/n),0,Math.ceil(104/n),78);
   else ctx.fillRect(x,Math.round(i*78/n),104,Math.ceil(78/n));
  });
 }
 ctx.textBaseline='middle';
 ctx.shadowColor='#001018';ctx.shadowBlur=14;ctx.shadowOffsetY=4;
 ctx.font='bold 37px '+serif;ctx.fillStyle='#fff6de';
 ctx.fillText('Nomos',x+136,39);
 ctx.fillStyle='#e6c687';ctx.fillRect(x+298,22,2,34);
 ctx.font='600 29px '+sans;
 ctx.fillText(edited?'架空地理':'世界地理',x+323,39);
 ctx.font='bold '+size+'px '+serif;
 ctx.fillStyle='#fff9e9';ctx.shadowBlur=26;
 lines.forEach((line,i)=>ctx.fillText(line,x-5,124+size/2+i*gap,room));
 ctx.fillStyle='#f1d69f';ctx.font='italic 46px '+serif;
 if(subtitle)ctx.fillText(nativeName,x,rule-68,room);
 ctx.shadowBlur=0;ctx.shadowOffsetY=0;
 ctx.fillRect(x,rule,room*.63,2);
 ctx.translate(x+room*.63+14,rule+1);ctx.rotate(Math.PI/4);ctx.fillRect(-5,-5,10,10);
 const narrow=surface(classic);
 narrow.drawImage(ctx.canvas,-crop,0);
 return [ctx,narrow].map(c=>c.canvas.toDataURL('image/jpeg',.95).split(',')[1]);
}

export async function generateFilmCovers(dir:string,signal:AbortSignal){
 signal.throwIfAborted();
 const [snapshot,draft,overview]=await Promise.all([
  readFile(join(dir,'scene.json'),{encoding:'utf8',signal}),
  readFile(join(dir,'draft.json'),{encoding:'utf8',signal}),
  readFile(join(dir,'参考图','1-国家简介.jpg'),{signal}),
 ]);
 const art=coverArt(JSON.parse(snapshot),JSON.parse(draft).edited,'data:image/jpeg;base64,'+overview.toString('base64'));
 const browser=await chromium.launch({channel:'chromium'});
 const close=()=>void browser.close();
 signal.addEventListener('abort',close);
 try{
  signal.throwIfAborted();
  const page=await browser.newPage({offline:true});
  const images=await page.evaluate(paint,art);
  return await writeCovers(dir,images,signal);
 }finally{
  signal.removeEventListener('abort',close);
  await browser.close();
 }
}

export async function writeCovers(dir:string,images:string[],signal:AbortSignal){
 const files=coverFiles.map(f=>join(dir,f));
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
