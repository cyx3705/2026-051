import type {ExtensionContext} from '../extensions.js';
export function mount({map,signal,render,snapshot,notify}:ExtensionContext){
 if(render)return;
 const {text}=snapshot();
 const remove=map.on('probe',p=>{
  const values=[p.x,p.y,p.lon,p.lat,p.heightMetres,p.landscape,p.coastKm,p.economy];
  ['X','Y','经度','纬度','高程 (m)','景观','海岸距离 (km)','经济'].forEach((k,i)=>{
   text[k]=p.space?'太空':k==='经济'&&p.economy!=null
    ?p.economy.toLocaleString('zh-CN',{maximumFractionDigits:2})+' 美元/km²'
    :values[i]?.toFixed(3)??'—';
  });
  notify();
 });
 signal.addEventListener('abort',remove,{once:true});
}
