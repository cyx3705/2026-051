import {battleMcpCommands} from './command-bindings.js';
import type {ArbitrationCommand} from './settlement.js';

export const interactions={
 live:'nomos_live_edit',
 arbitration:'nomos_arbitration',
 political:'nomos_political_event',
} as const;
export type Interaction=typeof interactions[keyof typeof interactions];

export function interactionCall(operation:Interaction,args:object){
 return {action:'call',operation,arguments:args} as const;
}

export const livePoliticalCommands=new Map([
 ['faction',battleMcpCommands.faction],['peace',battleMcpCommands.peace],
 ['provinces',battleMcpCommands.provinces],['counties',battleMcpCommands.counties],
 ['cut',battleMcpCommands.cut],['finish_settlement',battleMcpCommands.finish],
]);
export const liveActions=['playback_rate','play','pause','seek','rewind',battleMcpCommands.orders,
 'orders','draw','situation','dynamics','arbitration','annex','split','merge','chronicle',
 ...livePoliticalCommands.keys()] as const;
export const arbitrationActions=['begin','status','preview','annex','confirm','cancel','counties',
 'candidates','hit','fill_enclaves'] as const satisfies readonly ArbitrationCommand['action'][];
export const politicalActions=['list_provinces','direct_annex','split_country'] as const;
