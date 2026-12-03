import {SCRIPT_DEBUG_WORLD,WORLD_TOOLS} from '../script-debug-world.ts';
import {SCRIPT_DEBUG_SAVE_TOOL} from '../script-debug-save.ts';
import {SCRIPT_DEBUG_PROGRESS_TOOL} from '../script-debug-progress.ts';
import {SCRIPT_DEBUG_COMMANDS} from '../script-debug.ts';
import {SAVE_EVOLUTION_SOURCE_DEBUG} from '../save-evolution-debug.ts';
const identity={session:{type:'string',minLength:1},revision:{type:'string',minLength:1},stop:{type:'integer',minimum:0}};
export const SCRIPT_DEBUG_TOOLS=[...SCRIPT_DEBUG_COMMANDS.map(name=>{
 const action=name.split('.').at(-1)!;
 const properties=action==='start'?{seed:{type:'integer',minimum:0,maximum:4294967295},scene:{type:'string'}}:action==='read'?{}:{...identity,...(action==='configure'?{configuration:{type:'object',required:['breakpoints','watches'],additionalProperties:false,properties:{breakpoints:{type:'array',maxItems:128,items:{type:'object',required:['source','sourceHash','site'],additionalProperties:false,properties:{source:{type:'string'},sourceHash:{type:'string',pattern:'^[a-f0-9]{64}$'},site:{type:'integer',minimum:1}}}},watches:{type:'array',maxItems:64,uniqueItems:true,items:{type:'string',minLength:1,maxLength:128}}}}}:{} )};
 if(action==='start')Object.assign(properties,{worldDebug:{type:'string',enum:[SCRIPT_DEBUG_WORLD]},saveEvolution:{type:'string',enum:[SAVE_EVOLUTION_SOURCE_DEBUG]}});
 return {name,description:`Explicit native-script-debug/1 ${action}. Optional saveEvolution explicitly admits current-source debugging for save-evolution projects; persistence and migration require ordinary Application preview. One existing controlled Runtime; start recompiles and resets. Breakpoints use immutable source hash/site, controls require current session/revision/stop. Step means next reached statement. Read-only lexical primitive values; objects opaque, no evaluated expressions. Saved source changes require restart.`,inputSchema:{type:'object',properties,required:action==='read'||action==='start'?[]:['session','revision','stop',...(action==='configure'?['configuration']:[])],additionalProperties:false},annotations:{readOnlyHint:action==='read',destructiveHint:false}};
}),SCRIPT_DEBUG_PROGRESS_TOOL,SCRIPT_DEBUG_SAVE_TOOL,...WORLD_TOOLS];
