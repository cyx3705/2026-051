// Ordinary atlas ink preserves terrain luminance. Vary chroma as well as hue
// so the legal stages remain distinct on the same slope.
export const flashColor=[255,255,255] as const;
export const claimed={rgb:[145,210,255],alpha:.99} as const;
export const admitted={rgb:[8,36,161],alpha:1} as const;
export const controlled={rgb:[0,137,246],alpha:.98} as const;

export function legacyPigment(name:string|undefined,hasStart:boolean){
 return name==='claimed'?claimed:name==='controlled'?controlled:name==='admitted'||hasStart?admitted:claimed;
}

export const controlLegend=([claimed,controlled,admitted] as const).map(({rgb},i)=>
 ['rgb('+rgb.join(',')+')',['宣称领土','谈判实控','建州领土'][i]] as const);

// Reference areas and selection cues belong to the same map palette.
const colors:Record<string,string>={cession:'#b14e00',reserve:'#00675d',treaty:'#6e397f',aggregate:'#795184',
 dispute:'#9f2851',boundary:'#833b28',unratified:'#72655e',record:'#66582c',agreement:'#99532d',statute:'#79366b',opening:'#47397d',taking:'#9f3909',ratification:'#a94508',treaty_site:'#6e397f',treaty_extent:'#1a6658'};
const swatches=['#19584c','#865734','#5c3979','#80512d','#225178','#943650','#494b21','#93422a'];

export const landStyle={
 activeFill:'#ffbc52',activeStroke:'#813706',selection:'#ffaf28',pin:'#fff2b8',
 land(kind:string,id:string){
  if(kind==='homeland')return swatches[(parseInt(id.slice(-4),16)>>>0)%swatches.length];
  return colors[kind]??'#6b452b';
 },
} as const;
