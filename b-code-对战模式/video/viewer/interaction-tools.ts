import {callTool} from '../../../b-code-共享组件/contracts/tool-client.js';
import {battleMcpTool} from '../contracts/command-bindings.js';
import {interactionCall,type Interaction} from '../contracts/interaction-tools.js';

export function callInteraction<T>(operation:Interaction,args:object,signal:AbortSignal){
 return callTool<T>(battleMcpTool,interactionCall(operation,args),signal);
}
