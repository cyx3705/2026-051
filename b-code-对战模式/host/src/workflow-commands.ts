import {workflowCommands as command} from '../contracts/workflow-commands.js';
import type {ExportConfig,TaskInfo} from '../contracts/index.js';
import type {Tasks} from './tasks.js';
import {listExportDirectory} from './export-directory.js';

function taskStatus(tasks:Tasks):TaskInfo[];
function taskStatus(tasks:Tasks,id:string,waitMs?:number):Promise<TaskInfo|undefined>;
function taskStatus(tasks:Tasks,id?:string,waitMs=0){
 return id===undefined?tasks.list():tasks.wait(id,waitMs);
}

// HTTP and MCP normalize their own inputs, then invoke the same host operation.
export const workflowHandlers={
 [command.exportVideo]:(tasks:Tasks,config:ExportConfig)=>tasks.create('export',config),
 [command.taskStatus]:taskStatus,
 [command.cancelTask]:(tasks:Tasks,id:string)=>tasks.cancel(id),
 [command.listExports]:listExportDirectory,
};
