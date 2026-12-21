import {launchChromium} from '../../../b-code-共享组件/media/host/chromium.mjs';
export type {Browser,JSHandle,Page} from 'playwright';

export function launchRenderBrowser(args:string[]){
 return launchChromium({headless:true,args});
}
