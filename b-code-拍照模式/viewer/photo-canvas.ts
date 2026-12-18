import type {PhotoPlan} from '../src/photo-plan.js';
import type {FrameConfig} from '../../b-code-共享组件/media/src/engine-types.js';

export async function renderPhotoCanvas({config,strips,title,titleFont,titleSize,titleX,titleY,photoEdits,photoDate,customNames}:PhotoPlan,
 renderAt:(time:number,frame:FrameConfig)=>Promise<HTMLCanvasElement>){
 const canvas = document.createElement('canvas');
 canvas.width = config.width;
 canvas.height = config.height;
 const ctx = canvas.getContext('2d', {alpha: false, willReadFrequently: true});
 if (!ctx) throw Error('无法创建 PNG 合成画布');

 for (const {frame, x0, x1, left} of strips) {
  const tile=await renderAt(0,{...frame,photoEdits,photoDate,customNames});
  if (tile?.width !== frame.width || tile.height !== frame.height) throw Error('引擎输出画布尺寸错误');
  ctx.drawImage(tile, x0 - left, 0, x1 - x0, frame.height, x0, 0, x1 - x0, frame.height);
 }
 if (title) {
  await document.fonts.load(titleFont, title);
  const x = canvas.width * titleX, y = canvas.height * titleY;
  const maxWidth = canvas.width - x - canvas.width * .04;
  ctx.save();
  ctx.font = titleFont;
  ctx.textBaseline = 'top';
  ctx.lineJoin = 'round';
  ctx.lineWidth = titleSize * .048;
  ctx.strokeStyle = 'rgba(19, 28, 33, .65)';
  ctx.fillStyle = '#f8e6bf';
  ctx.strokeText(title, x, y, maxWidth);
  ctx.fillText(title, x, y, maxWidth);
  ctx.fillStyle = '#d4b279';
  ctx.fillRect(x, y + titleSize * 1.24, Math.min(titleSize * .95, maxWidth), titleSize * .023);
  ctx.restore();
 }
 return canvas;
}
