import {bindMapFields} from '../map-fields.js';
import type {ExtensionContext} from '../extensions.js';
export async function mount({map,render,mode,currentSignal,status,signal}:ExtensionContext){
 const fields=bindMapFields(map,render,mode,currentSignal,status,signal);
 await fields.ready;
 return fields;
}
