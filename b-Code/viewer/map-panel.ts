export const ink='#1e2421',paper='#f4efe4',muted='#686458',gold='#8c6b32',line='rgba(32,38,35,.22)';
export const font=(px:number,weight=400)=>weight+' '+px+'px Georgia,"Noto Serif SC","Source Han Serif SC",SimSun,serif';

// The settled map HUD uses width-based offsets even for non-16:9 frames.
export function panelMargins(width:number){
 return {side:28*width/1920,vertical:26*width/1920};
}

export function drawMapPanel(ctx:CanvasRenderingContext2D,panelWidth:number,height:number){
 ctx.save();
 ctx.shadowColor='rgba(18,22,20,.24)';ctx.shadowBlur=20;ctx.shadowOffsetY=6;
 ctx.fillStyle='rgba(244,239,228,.97)';ctx.fillRect(0,0,panelWidth,height);
 ctx.restore();
 ctx.strokeStyle=ink;ctx.lineWidth=1.5;ctx.strokeRect(0,0,panelWidth,height);
 ctx.strokeStyle='rgba(140,107,50,.72)';ctx.lineWidth=1;ctx.strokeRect(5.5,5.5,panelWidth-11,height-11);
 ctx.strokeStyle=gold;ctx.lineWidth=1.5;
 for(const x of [0,panelWidth])for(const y of [0,height]){
  ctx.save();ctx.translate(x,y);ctx.scale(x?-1:1,y?-1:1);
  ctx.beginPath();ctx.moveTo(10,21);ctx.lineTo(10,10);ctx.lineTo(21,10);ctx.stroke();ctx.restore();
 }
}
