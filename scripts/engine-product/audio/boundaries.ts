import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=(p:string)=>readFileSync(p,'utf8'),clean=(s:string)=>s.replace(/\/\*[\s\S]*?\*\//gu,'').replace(/\/\/[^\n]*/gu,'').replace(/\s+/gu,'');
const graph='crates/servers/audio/src/graph.rs',buses='crates/servers/audio/src/buses.rs',runtime='crates/engine-runtime/src/systems/audio/v2.rs',state='crates/servers/audio/src/state_v2.rs',web='studio/electron/renderer/native-audio-output-v2.ts';
export function validateAudioRoutingBoundaries(get=read){
 const g=clean(get(graph)),b=clean(get(buses)),r=clean(get(runtime)),s=clean(get(state));
 const callback=g.slice(g.indexOf('implOutput{'),g.indexOf('implSourceforOutput'));
 assert(callback.includes('transfer.try_lock()'),'Audio callback waits for transfer');
 assert(!/\.lock\(|Vec::|vec!|Box::|Arc::new|\.push\(|\.collect|std::fs|sleep\(/u.test(callback),'Audio callback allocates, blocks or performs I/O');
 assert(g.includes('retired:[Option<Voice>;MAX_VOICES]')&&g.includes('forretiredin&muttransfer.retired{*retired=None;}'),'PCM retirement left bounded owner mailbox');
 assert(g.includes('(0..MAX_VOICES).find')&&b.includes('pubconstMAX_VOICES:usize=128'),'Voice capacity lost');
 assert(b.includes('rows.len()>MAX_BUSES')&&b.includes('pubconstMAX_BUSES:usize=32'),'Bus capacity lost');
 assert(b.includes('!seen.insert(node)')&&b.includes('node!=master'),'Routing cycle/master closure lost');
 assert(callback.includes('!v.permitted()'),'Prefetched PCM bypasses permit fence');
 assert(g.includes('!(8000..=192000).contains(&format.sample_rate)')&&g.includes('!(1..=8).contains(&format.channels)'),'Device format bound lost');
 assert(r.includes('super::graph::routes(rows.into_iter())?'),'World commit bypasses full routing validation');
 assert(s.includes('!bus.extension.is_empty()')&&s.includes('s.right().is_err()'),'Selected/legacy or unit-axis admission lost');
 assert(get(web).includes('NATIVE_AUDIO_GRAPH_REQUIRES_NATIVE_OUTPUT'),'Legacy browser silently ignores selected DSP');
 return {routingDspCursors:'Audio Server',intentPermissions:'World Systems',committedProjection:'Presentation',endpointPcm:'Platform',limits:{buses:32,voices:128},performance:'NOT_QUALIFIED'};
}
export function audioRoutingControls(){
 const mutations:[string,string,(s:string)=>string][]=[
  ['callback-blocking',graph,s=>s.replace('transfer.try_lock()','transfer.lock()')],
  ['callback-allocation',graph,s=>s.replace('fnrender(&mutself)->[f32;2]{','fnrender(&mutself)->[f32;2]{let_=Vec::new();')],
  ['retirement-owner',graph,s=>s.replace('forretiredin&muttransfer.retired{*retired=None;}','')],
  ['voice-budget',buses,s=>s.replace('MAX_VOICES:usize=128','MAX_VOICES:usize=1024')],
  ['bus-budget',buses,s=>s.replace('rows.len()>MAX_BUSES','false')],
  ['cycle',buses,s=>s.replace('!seen.insert(node)','false')],
  ['output-closure',buses,s=>s.replace('node!=master','false')],
  ['permit-fence',graph,s=>s.replace('!v.permitted()','false')],
  ['format-budget',graph,s=>s.replace('!(8000..=192000).contains(&format.sample_rate)','false')],
  ['precommit-graph',runtime,s=>s.replace('super::graph::routes(rows.into_iter())?','()')],
  ['legacy-version',state,s=>s.replace('!bus.extension.is_empty()','false')],
  ['spatial-axis',state,s=>s.replace('s.right().is_err()','false')],
  ['unsupported-backend',web,s=>s.replace('NATIVE_AUDIO_GRAPH_REQUIRES_NATIVE_OUTPUT','SILENT_FALLBACK')],
 ];
 return mutations.map(([name,path,mutate])=>{const original=clean(read(path)),changed=mutate(original);assert.notEqual(changed,original,name);assert.throws(()=>validateAudioRoutingBoundaries(p=>p===path?changed:read(p)),Error,name);return 'audio-routing-'+name;});
}
