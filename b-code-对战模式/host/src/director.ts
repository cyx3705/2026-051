import {NomosDirector as BattleDirector,type DirectorOptions} from '../../video/host/director.js';
import {exportVideo} from './export.js';
export * from '../../video/host/director.js';

/** Existing host callers receive the scheduler, while the mode owns its directing session. */
export class NomosDirector extends BattleDirector {
 constructor(options:DirectorOptions={}){super({...options,exportVideo:options.exportVideo??exportVideo});}
}
