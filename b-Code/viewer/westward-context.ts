// https://www.prd.uscourts.gov/node/566
// https://www.si.edu/spotlight/flag-day/flag-facts
// https://www.nationalflagfoundation.org/the-flag/
// Illustrative rows. Star positions were not standardized during the film.
export function drawWestwardFlag(ctx:CanvasRenderingContext2D,rows:readonly number[],stripes:number){
 const w=228,h=120,red='#af303c',white='#fffdf6';
 ctx.save();
 ctx.fillStyle=white;ctx.fillRect(0,0,w,h);
 ctx.fillStyle=red;
 for(let i=0;i<stripes;i+=2)ctx.fillRect(0,i*h/stripes,w,h/stripes);
 const cw=w*.4,ch=h*(stripes===15?8:7)/stripes;
 ctx.fillStyle='#253963';ctx.fillRect(0,0,cw,ch);
 if(!rows.length){
  ctx.beginPath();ctx.rect(0,0,cw,ch);ctx.clip();
  ctx.strokeStyle=white;ctx.lineWidth=ch*.15;
  ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(cw,ch);ctx.moveTo(0,ch);ctx.lineTo(cw,0);ctx.stroke();
  for(const color of [white,red]){
   ctx.strokeStyle=color;ctx.lineWidth=ch*(color===white?.32:.2);
   ctx.beginPath();ctx.moveTo(cw/2,0);ctx.lineTo(cw/2,ch);ctx.moveTo(0,ch/2);ctx.lineTo(cw,ch/2);ctx.stroke();
  }
 }else{
  const dx=cw/(Math.max(...rows)+.3),dy=ch/(rows.length+.3),radius=Math.min(dx,dy)*.45;
  ctx.fillStyle=white;ctx.beginPath();
  rows.forEach((count,i)=>{
   for(let j=0;j<count;j++){
    const x=cw/2+(j-(count-1)/2)*dx,y=ch/2+(i-(rows.length-1)/2)*dy;
    ctx.moveTo(x,y-radius);
    for(let k=1;k<10;k++){
     const a=k*Math.PI/5,r=k%2?radius*.4:radius;
     ctx.lineTo(x+Math.sin(a)*r,y-Math.cos(a)*r);
    }
    ctx.closePath();
   }
  });
  ctx.fill();
 }
 ctx.restore();
 ctx.strokeStyle='rgba(42,32,19,.28)';ctx.lineWidth=1;ctx.strokeRect(0,0,w,h);
}
