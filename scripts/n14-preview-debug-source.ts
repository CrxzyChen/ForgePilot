/** Authored through the ordinary source editor in the GUI acceptance. */
export const previewDebugModule=`import {defineSystem} from '@aigame/sdk';
export const debugSystem=defineSystem({onFixedUpdate(ctx){
 const value=Number(ctx.readInput('input:primary-action')??0);
 if(value===99)throw new Error('N14_DEBUG_GAMEPLAY_FAILURE');
 const state=(ctx.getState()??{ticks:0,total:0}) as {ticks:number;total:number};
 state.ticks++;state.total+=value;ctx.setState(state);
}});
`;
export function previewDebugManifest(manifest:Record<string,unknown>){return {...manifest,modules:[{id:'game:debug',source:'scripts/debug.ts'}],systems:[{id:'game:debug',module:'game:debug',export:'debugSystem',object_namespace:null,writable:[]}]};}
