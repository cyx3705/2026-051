import type {ToolMethod,ToolSchema} from '../contracts/tool-sdk.js';
import {layerGrid} from '../../../../2026-052-NomosCore/b-code-图引擎/contracts/layer-grid.js';

const bounds={type:'array',items:{type:'number'},minItems:4,maxItems:4,description:'EPSG:3857 米，[西,南,东,北]；西大于东表示跨日期变更线'};
const kind={enum:['country','province','county','city']};
const field={enum:['height','landscape','coast','economy']};
const point={type:'array',items:{type:'number'},minItems:2,maxItems:2};
const feature={type:'object',required:['kind','bounds'],properties:{id:{type:'string'},kind,bounds,name:{type:'string'},point}};
const area={type:'object',required:['id','bounds','polygons'],properties:{id:{type:'string'},bounds,
 polygons:{type:'array',description:'多面 → 含孔环 → XY 点；packed 时每个环为 Float64Array'}}};
const nullableArea={anyOf:[area,{type:'null'}]};
const base={group:'map',version:'1.0.0',typescriptImport:"import type { ToolContext, HostMap, MapBounds } from '../contracts/tool-sdk.js'"};
const shape=(properties:Record<string,unknown>,required:string[]):ToolSchema=>({type:'object',properties,required,additionalProperties:false});

export const mapToolMethods:ToolMethod[]=[
 {...base,id:'map.getLayers',sdk:'host.map.getLayers',label:'读取图层目录',description:'查询共享格网、可用图层、时间口径和单位。',
  signature:'host.map.getLayers(options?: {signal?: AbortSignal}): Promise<LayerCatalog>',
  inputSchema:shape({},[]),outputSchema:shape({grid:{type:'object'},layers:{type:'array'}},['grid','layers']),
  examples:[{id:'catalog',label:'离线格网目录',args:{},expect:{grid:{crs:'EPSG:4326'}}}],
  run:(_,{host})=>host.map.getLayers()},
 {...base,id:'map.readGrid',sdk:'host.map.readGrid',label:'读取多图层窗口',description:'按格网列行读取同一窗口，返回每层的值与覆盖标记。',
  signature:'host.map.readGrid(query: GridQuery, options?: {signal?: AbortSignal}): Promise<GridWindow>',
  inputSchema:shape({layers:{type:'array',items:{type:'string'},uniqueItems:true,minItems:1},
   level:{type:'integer',minimum:layerGrid.minLevel,maximum:layerGrid.maxLevel},x:{type:'integer',minimum:0},y:{type:'integer',minimum:0},
   width:{type:'integer',minimum:1,maximum:layerGrid.tile},height:{type:'integer',minimum:1,maximum:layerGrid.tile},
   year:{type:'integer',minimum:0,maximum:9999}},['layers','level','x','y','width','height']),
  outputSchema:{type:'object',required:['bands'],properties:{bands:{type:'array'}}},
  notes:['用 getLayers 查询图层 ID。x、y 为从西北角起算的列行。regions 是省县线长度，polities 用当前窗口的 labels 解码政权。'],
  examples:[{id:'admin',label:'同格读取省界与政权',args:{layers:['regions','polities'],level:0,x:16384,y:8192,width:1,height:1},
   expect:{bands:[{id:'regions',values:{0:10}},{id:'polities',labels:[['TST']]}]}}],
  run:(query,{host})=>host.map.readGrid(query)},
 {...base,id:'map.fields',sdk:'host.map.fields',label:'地图场表达式',description:'通过只读 fields 属性构造场表达式。示例计算单个格心的政权归属。',
  signature:'readonly host.map.fields: Fields',
  inputSchema:shape({id:{type:'string'},lon:{type:'number'},lat:{type:'number'},year:{type:'integer'}},['id','lon','lat']),
  outputSchema:{type:'object',required:['value','coverage'],properties:{value:{type:'number'},coverage:{type:'integer'}}},
  notes:['host.map.fields.polities.contains(id) 生成归属场，host.map.fields.regions 表示省县边线长度。'],
  examples:[{id:'membership',label:'离线政权归属',args:{id:'TST',lon:0,lat:0},expect:{value:1,coverage:1}}],
  run:({id,lon,lat,year},{host})=>host.map.fields.polities.contains(id).evaluate(lon,lat,year)},
 {...base,id:'map.findFeatures',version:'2.0.0',sdk:'host.map.findFeatures',label:'按视口查询地图要素',description:'按类型与范围分页读取要素摘要。',
  signature:'host.map.findFeatures(kind: MapFeatureKind, bounds: MapBounds, options?: MapQueryOptions): Promise<MapPage>',
  inputSchema:shape({kind,bounds,options:shape({country:{type:'string',description:'区域的 ISO3 筛选'},limit:{type:'integer',minimum:1,maximum:512,default:128},cursor:{type:'string'}},[])},['kind','bounds']),
  outputSchema:shape({items:{type:'array',items:feature},nextCursor:{type:'string'}},['items']),
  notes:['区域按包围盒相交匹配，城市按点落入视口匹配。国家和城市返回 ID，省县请用世界坐标查询。','只要返回 nextCursor 就继续传入 cursor，包括当前页为空时。TypeScript 调用可传 options.signal 取消请求。'],
  examples:[{id:'one-city',label:'查询小型夹具中的一座城市',args:{kind:'city',bounds:[0,0,10,10]},expect:{items:[{kind:'city',id:'city:fixture'}]}}],
  run:({kind,bounds,options},{host})=>host.map.findFeatures(kind,bounds,options)},
 {...base,id:'map.queryAreas',sdk:'host.map.queryAreas',label:'按空间查询省县',
  description:'在一个世界坐标选取省县，或按国家和视口读取指定层级的省县轮廓。',
  signature:'host.map.queryAreas(query: MapAreaQuery, options?: {signal?: AbortSignal}): Promise<MapArea[]>',
  inputSchema:{oneOf:[
   shape({level:{enum:[1,2]},point,country:{type:'string'}},['level','point']),
   shape({level:{enum:[1,2]},bounds,country:{type:'string'}},['level','bounds','country'])
  ]},
  outputSchema:{type:'array',items:shape({level:{enum:[1,2]},country:{type:'string'},name:{type:'string'},bounds,polygons:{type:'array'}},['level','country','bounds','polygons'])},
  notes:['point 使用 EPSG:3857 世界坐标（米）。level 1 为省，2 为县。点查询按多面和孔环精确匹配。','TypeScript 调用可传 {packed:true}，按交错 x,y 读取 Float64Array。'],
  examples:[{id:'one-county',label:'按坐标查询夹具中的县',args:{level:2,point:[5,5]},expect:[{level:2,country:'TST',name:'Fixture County'}]}],
  run:(query,{host})=>host.map.queryAreas(query)},
 {...base,id:'map.getBoundary',version:'2.0.0',sdk:'host.map.getBoundary',label:'读取区域轮廓',description:'按 ISO3 读取单个或一批国家的多面与孔环。',
  signature:['host.map.getBoundary(id: string, options?: {signal?: AbortSignal}): Promise<MapBoundary | null>',
   'host.map.getBoundary(ids: readonly string[], options?: {signal?: AbortSignal}): Promise<(MapBoundary | null)[]>',
   'host.map.getBoundary(ids: readonly string[], options?: {packed:true, signal?: AbortSignal}): Promise<(PackedMapBoundary | null)[]>'].join('\n'),
  inputSchema:{oneOf:[shape({id:{type:'string'}},['id']),shape({ids:{type:'array',items:{type:'string'},maxItems:128},packed:{type:'boolean'}},['ids'])]},
  outputSchema:{anyOf:[nullableArea,{type:'array',items:nullableArea}]},
  notes:['传入 ISO3；省县轮廓使用 map.queryAreas。批量最多 128 个，结果保持输入顺序；城市及缺失 ID 返回 null。','单个或批量都可传 signal。批量可传 {packed:true} 直接消费 Float64Array 环，按 x,y 交错读取。'],
  run:({id,ids,packed},{host})=>ids?host.map.getBoundary(ids,{packed}):host.map.getBoundary(id)},
 {...base,id:'map.readField',sdk:'host.map.readField',label:'采样连续场窗口',description:'按视口和像素尺寸读取一个连续场通道。',
  signature:'host.map.readField(field: MapField, bounds: MapBounds, size: [number,number], options?: {signal?: AbortSignal}): Promise<MapRaster>',
  inputSchema:shape({field,bounds,size:{type:'array',items:{type:'integer',minimum:1,maximum:640},minItems:2,maxItems:2}},['field','bounds','size']),
  outputSchema:shape({field,bounds,width:{type:'integer'},height:{type:'integer'},values:{description:'Float32Array，长度为 width × height'}},['field','bounds','width','height','values']),
  notes:['宽、高各为 1 到 640，视口需有正面积。以像素中心采样，北侧为首行。高度单位为米，海岸距离为带符号的千米，缺测值沿用对应源数据约定。','一次取一个通道。可使用 options.signal 取消已移出视口的请求。'],
  run:({field,bounds,size},{host})=>host.map.readField(field,bounds,size)},
];
