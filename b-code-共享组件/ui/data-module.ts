import {node,section,loadDocument,status} from './panel-elements.js';
export function mount(data:HTMLElement){
data.append(node('h1','数据显示'),node('p','查看鼠标所在位置的源坐标和采样值；移回地图即可更新探针。'));
const probe=section(data,'坐标探针'),list=node('dl',undefined,'data-list');
for(const key of ['X','Y','经度','纬度','高程 (m)','景观','海岸距离 (km)','经济','比例尺']){
 const dd=node('dd','—');dd.dataset.text=key;list.append(node('dt',key==='经济'?'2023 GDP（2015 年价）':key),dd);
}
probe.append(list);
const metadata=section(data,'数据集与加载状态');status(metadata,'datasetInfo');status(metadata,'cityStatus');status(metadata,'borderStatus');status(metadata,'status');const metaButton=node('button','查看数据集元信息'),metaOutput=node('pre');metaOutput.hidden=true;metaButton.onclick=()=>void loadDocument('/api/map/catalog',metaOutput);metadata.append(metaButton,metaOutput);
}
