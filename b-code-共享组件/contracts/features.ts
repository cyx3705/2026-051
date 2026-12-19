import {demographicOwner} from './panel-overlays.js';
// One declaration determines the owner for controls, MCP schemas and browser dispatch.
type Feature={
 id:string;
 label:string;
 viewer?:string;
 panel?:string;
 worker?:string;
 assets?:string[];
 keys:string[];
 overlays?:readonly ('populationOverlay'|'buildingOverlay'|'ethnicityOverlay')[];
};
export const features:Feature[]=[
 {id:'commands',label:'命令调度',viewer:'viewer/commands.ts',keys:[]},
 {id:'workbench',label:'工作台',viewer:'viewer/workbench.ts',keys:[]},
 {id:'window-manager',label:'窗口管理',viewer:'viewer/window-manager.ts',keys:[]},
 {id:'control-panel',label:'控制面板',viewer:'viewer/panel-shell.ts',keys:[],
  assets:['ui/control-panel.ts','ui/control-panel.html','ui/control-panel.css']},
 {id:'cities',label:'城市标注',viewer:'viewer/modules/cities.ts',keys:['cities']},
 {id:'polity-labels',label:'国家与行政区标注',viewer:'viewer/modules/polity-labels.ts',keys:['polityLanguage']},
 {id:'river-labels',label:'河流标注',worker:'map/river-label-worker.ts',viewer:'viewer/modules/river-labels.ts',keys:[]},
 {id:'events',label:'历史事件',viewer:'viewer/modules/events.ts',keys:['eventsOverlay']},
 {id:'map-fields',label:'政权与历史区划',viewer:'viewer/modules/fields.ts',keys:['regionFill']},
 {...demographicOwner,label:'人口、建筑与民族专题',viewer:'viewer/demographic-layers.ts',keys:[...demographicOwner.overlays]},
 {id:'hud',label:'地图角标与日期',viewer:'viewer/modules/hud.ts',keys:[]},
 {id:'map-tools',label:'地图工具栏',viewer:'viewer/map-tools.ts',keys:[]},
 {id:'style',label:'画面风格',panel:'ui/style-module.ts',keys:['mapStyle','paperLightness','saturation','contrast']},
 {id:'blend',label:'叠加系数',panel:'ui/blend-module.ts',keys:[]},
 {id:'data',label:'数据显示',viewer:'viewer/modules/probe.ts',panel:'ui/data-module.ts',keys:[]},
 {id:'about',label:'关于',panel:'ui/about-module.ts',keys:[]}
];
