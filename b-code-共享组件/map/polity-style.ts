// Ordinary atlas ink preserves terrain luminance. Vary chroma as well as hue
// so the legal stages remain distinct on the same slope.
export const flashColor=[255,255,255] as const;
export const claimed={rgb:[145,210,255],alpha:.99} as const;
export const admitted={rgb:[8,36,161],alpha:1} as const;
export const controlled={rgb:[0,137,246],alpha:.98} as const;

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

// Historical partitions carry dated classifications. Appearance belongs to the shared theme.
const britishRed={rgb:[208,20,70],alpha:1} as const;
const britishColonies={
 palette:{claimed:britishRed,controlled:britishRed,settled:{rgb:[255,178,18],alpha:1}},
 legend:{claimed:'英方主张',controlled:'英方实际控制',settled:'英方定居区'},
} as const;
const partitionStyles = {
 'British North America':{
  palette:{interior:{rgb:[229,199,178],alpha:0.93},colony:{rgb:[192,77,98],alpha:0.98}},
  legend:{interior:'其余英属北美底图范围',colony:'东部殖民地（概略）'},
 },
 'Canada':{
  palette:{territory:{rgb:[255,192,164],alpha:0.97},numbered:{rgb:[255,102,45],alpha:1},province:{rgb:[174,8,52],alpha:1}},
  legend:{territory:'联邦辖地',numbered:'编号条约覆盖辖地',province:'已建省'},
 },
 'English Colonial Empire':britishColonies,
 'Spanish Empire':{
  palette:{claimed:{rgb:[253,225,134],alpha:0.73},controlled:{rgb:[211,104,17],alpha:1},settled:{rgb:[145,27,14],alpha:1}},
  legend:{claimed:'西班牙主张',controlled:'西班牙实际控制',settled:'西班牙定居区'},
 },
 'First French colonial empire':{
  palette:{claimed:{rgb:[89,201,248],alpha:0.73},controlled:{rgb:[27,36,246],alpha:1},settled:{rgb:[255,108,0],alpha:1}},
  legend:{claimed:'法国主张',controlled:'法国实际控制',settled:'法国定居区'},
 },
 'British Colonial Empire':britishColonies,
 'New France':{
  palette:{claimed:{rgb:[89,201,248],alpha:0.72},controlled:{rgb:[27,36,246],alpha:1},settled:{rgb:[255,108,0],alpha:1}},
  legend:{claimed:'法国主张',controlled:'实际控制',settled:'定居区'},
 },
 'New Netherland':{
  palette:{claimed:{rgb:[107,222,180],alpha:0.73},controlled:{rgb:[7,125,116],alpha:1},settled:{rgb:[255,155,12],alpha:1}},
  legend:{claimed:'荷兰主张',controlled:'荷兰实际控制',settled:'荷兰定居区'},
 },
 'New Sweden':{
  palette:{claimed:{rgb:[202,176,243],alpha:0.73},controlled:{rgb:[99,48,184],alpha:1},settled:{rgb:[255,186,40],alpha:1}},
  legend:{claimed:'瑞典主张',controlled:'瑞典实际控制',settled:'瑞典定居区'},
 },
} as const;
export function polityPartitionStyle(owner:string){
 return Object.hasOwn(partitionStyles,owner)?partitionStyles[owner as keyof typeof partitionStyles]:undefined;
}
