import {battleVideoMode} from '../../video/host/video-mode.js';
import type {VideoHostMode} from './video-mode-host.js';

export const defaultVideoModeId=battleVideoMode.id;
export const registeredModes:ReadonlyMap<string,VideoHostMode>=new Map(
 [battleVideoMode].map(mode=>[mode.id,mode]),
);
