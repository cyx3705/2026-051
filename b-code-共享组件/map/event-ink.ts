export function easeEventFade(progress: number): number {
  const t = Math.max(0, Math.min(1, progress));
  return t * t * t * (t * (t * 6 - 15) + 10);
}

export function drawCopperMedallionFace(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  radius: number,
  accent: string,
  fill = 'rgba(244, 239, 228, 0.94)',
) {
  ctx.save();
  ctx.shadowColor = 'rgba(12, 16, 15, 0.34)';
  ctx.shadowBlur = radius * 0.42;
  ctx.shadowOffsetY = radius * 0.12;
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.lineWidth = Math.max(1.4, radius * 0.068);
  ctx.strokeStyle = 'rgba(30, 36, 33, 0.92)';
  ctx.stroke?.();

  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.86, 0, Math.PI * 2);
  ctx.lineWidth = Math.max(0.9, radius * 0.038);
  ctx.strokeStyle = accent;
  ctx.stroke?.();
  ctx.restore();
}
