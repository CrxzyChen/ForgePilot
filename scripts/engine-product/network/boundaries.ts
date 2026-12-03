import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=(p:string)=>readFileSync(p,'utf8');
const clean=(s:string)=>s.replace(/\/\*[\s\S]*?\*\//gu,'').replace(/\/\/[^\n]*/gu,'').replace(/\s+/gu,'');
const server='crates/servers/networking/src/lib.rs',runtime='crates/engine-runtime/src/network.rs';
const obligations:[string,string,string][]=[
 ['frame-bound',server,'len>MAX_FRAME'],['frame-budget',server,'frames==32'],
 ['epoch',server,'self.epoch.as_deref()!=Some(epoch)'],['sequence',server,'sequence!=self.receive_sequence+1'],
 ['handshake-challenge',server,'nonce!=format!("{}:{}",self.identity,self.transport)'],
 ['runtime-role',runtime,'self.role!=role'],['runtime-generation',runtime,'g!=self.generation'],
 ['scope',runtime,'target.borrow().check_scope(scope)'],['failed-output-discard',runtime,'self.output=None'],
 ['source-capability','crates/engine-application/src/network.rs','"NETWORK_CAPABILITY_REQUIRED"'],
 ['host-opt-in','crates/player/src/network_host.rs','if!player.selected_network(){returnOk(());}'],
 ['online-persistence','crates/engine-application/src/operations.rs','ifplayer.selected_network(){returnPreparation::Complete(network_denied(request));}'],
 ['worker-bounded-queue','crates/platform/drivers/src/network.rs','mpsc::sync_channel(QUEUE_SLOTS)'],
 ['worker-bounded-connect','crates/platform/drivers/src/network.rs','TcpStream::connect_timeout(&address,Duration::from_millis(50))'],
 ['worker-join','crates/platform/drivers/src/network.rs','worker.join()'],
 ['replacement-denied','crates/engine-application/src/execution/install.rs','ifself.selected_network(){returnErr("NETWORK_ONLINE_PERSISTENCE".into());}'],
 ['capture-denied','crates/engine-application/src/execution/save.rs','ifself.selected_network(){returnErr("NETWORK_ONLINE_PERSISTENCE".into());}'],
 ['headless-unavailable','studio/runtime-host/native-project-session.ts',"if(definition.network)thrownewProjectError('NETWORK_HOST_UNSUPPORTED'"],
];
export function validateNetworkOwner(owner:'driver'|'server'|'runtime',source:string){
 const s=source.replace(/\/\*[\s\S]*?\*\//gu,'').replace(/\/\/[^\n]*/gu,'');
 if(owner==='driver')assert(!/ai_game_(?:runtime|world|networking|application)\s*::/u.test(s),'Network Driver imports domain/upper owner');
 if(owner==='server')assert(!/ai_game_(?:platform_drivers|runtime|world|script_quickjs)\s*::|std\s*::\s*(?:net|fs|thread|time)\b/u.test(s),'Networking Server imports concrete device/upper owner');
 if(owner==='runtime')assert(!/ai_game_(?:platform_api|platform_drivers|networking)\s*::|std\s*::\s*(?:net|fs|thread)\b|\b(?:TcpStream|NetworkPort)\b/u.test(s),'Runtime owns network I/O/protocol');
}
export function validateNetworkBoundaries(get=read){
 for(const [name,path,needle]of obligations)assert(clean(get(path)).includes(needle),'network-'+name);
 for(const [owner,path]of [['driver','crates/platform/drivers/src/network.rs'],['server',server],['runtime',runtime]] as const)validateNetworkOwner(owner,get(path));
 return {scope:'network-session/1 bounded trusted local/LAN TCP, fixed authority and one client',obligations:obligations.length,authority:'Runtime',protocol:'Networking Server',socket:'Platform Drivers',performance:'NOT_QUALIFIED'};
}
export function networkControls(){
 const rows=obligations.map(([name,path,needle])=>{const original=clean(read(path)),changed=original.replaceAll(needle,'REMOVED_NETWORK_GUARD');assert.notEqual(changed,original,name);assert.throws(()=>validateNetworkBoundaries(p=>p===path?changed:read(p)));return 'network-'+name;});
 for(const [owner,source]of [['driver','use ai_game_networking::Session;'],['driver','use ai_game_world::World;'],['server','use ai_game_platform_drivers::network::TcpPort;'],['server','use std::net::TcpStream;'],['server','use ai_game_runtime::WorldRuntime;'],['runtime','use ai_game_platform_api::network::NetworkPort;'],['runtime','use std::net::TcpStream;']] as const){assert.throws(()=>validateNetworkOwner(owner,source));rows.push('network-owner-'+owner+'-'+source);}
 return rows;
}
