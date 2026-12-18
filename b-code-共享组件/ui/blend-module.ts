import type {PanelCommand} from '../../../2026-052-NomosCore/b-code-图引擎/contracts/panel.js';
import {createBlendControls} from '../viewer/blend-controls.js';
export function mount(panel:HTMLElement,_tell:unknown,perform:(command:PanelCommand)=>void){
 return {paint:createBlendControls(panel,perform)};
}
