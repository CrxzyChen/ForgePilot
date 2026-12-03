import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync,copyFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {hashFile} from './evidence.ts';
export function preparePlayerCycleObserver(output:string){
 mkdirSync(output,{recursive:true});const sources=['crates/player/src/main.rs','crates/player/src/native_ui_bundle.rs','crates/player/Cargo.toml','Cargo.toml','Cargo.lock'];
 const before=Object.fromEntries(sources.map(p=>[p,hashFile(p)])),changes:{needle:string;replacement:string}[]=[];
 const original=readFileSync(sources[0]!,'utf8');let main=original;
 const once=(needle:string,replacement:string)=>{assert.equal(main.split(needle).length,2);changes.push({needle,replacement});main=main.replace(needle,replacement);};
 once('#![cfg_attr(target_os = "windows", windows_subsystem = "windows")]','#![cfg_attr(target_os = "windows", windows_subsystem = "windows")]\nuse winit::platform::run_on_demand::EventLoopExtRunOnDemand;');
 once('fn run() -> Result<(), String> {','fn run_with_loop(event_loop: &mut EventLoop<scheduling_probe::ProbeEvent>) -> Result<(), String> {');
 const loopBegin=main.indexOf('    let event_loop = EventLoop::<scheduling_probe::ProbeEvent>::with_user_event()'),loopEnd=main.indexOf('    let asset_root = path',loopBegin);assert(loopBegin>0&&loopEnd>loopBegin);
 once(main.slice(loopBegin,loopEnd),'    // The artifact host owns the surviving ordinary Windows event loop.\n');
 once('.run_app(&mut app)','.run_app_on_demand(&mut app)');
 const begin=main.indexOf('fn main() -> ExitCode {'),end=main.indexOf('#[cfg(test)]',begin);assert(begin>0&&end>begin);
 const wrapper=`fn main() -> ExitCode {
    fn observe() -> Result<(),String> {
        use std::io::Read;
        let args=env::args_os().skip(1).collect::<Vec<_>>();
        if args.len()!=5 || args[0]!="--package" || args[2]!="--native-window-input-trace" || args[3]!="--profile-frames" || args[4]!="1320" { return Err("PLAYER_CYCLE_OBSERVER_BOUNDED_INPUT_REQUIRED".into()) }
        let mut event_loop=EventLoop::<scheduling_probe::ProbeEvent>::with_user_event().build().map_err(|e|e.to_string())?;
        event_loop.set_control_flow(ControlFlow::Poll);
        for cycle in 0..4 {
            eprintln!("{}",json!({"kind":"player-cycle-begin/1","cycle":cycle,"pid":std::process::id()}));
            run_with_loop(&mut event_loop)?;
            std::thread::sleep(Duration::from_millis(500));
            eprintln!("{}",json!({"kind":"player-cycle-idle/1","cycle":cycle,"pid":std::process::id(),"normalRunReturned":true,"idleWaitMs":500}));
            let mut bytes=Vec::new();let mut input=std::io::stdin().lock();
            loop { let mut byte=[0];input.read_exact(&mut byte).map_err(|e|e.to_string())?;if byte[0]==b'\\n'{break}if bytes.len()>=128{return Err("PLAYER_CYCLE_OBSERVER_COMMAND_LIMIT".into())}bytes.push(byte[0]); }
            let command:Value=serde_json::from_slice(&bytes).map_err(|e|e.to_string())?;
            if command!=json!({"command":"continue","cycle":cycle}){return Err("PLAYER_CYCLE_OBSERVER_COMMAND_INVALID".into())}
        }
        Ok(())
    }
    match observe(){Ok(())=>ExitCode::SUCCESS,Err(error)=>{eprintln!("[player-cycle] {error}");ExitCode::FAILURE}}
}

`;
 once(main.slice(begin,end),wrapper);
 const uiSource='crates/player/src/native_ui_bundle.rs',uiOutput=join(output,'native_ui_bundle.rs'),uiChild=resolve('crates/player/src/native_ui_bundle/state.rs').replaceAll('\\','/');
 const uiOriginal=readFileSync(uiSource,'utf8');assert.equal(uiOriginal.split('mod state;').length,2);const ui=uiOriginal.replace('mod state;','#[path = '+JSON.stringify(uiChild)+']\nmod state;');writeFileSync(uiOutput,ui);
 const modules:string[]=[];main=main.replace(/^mod ([a-z0-9_]+);/gm,(_m,name:string)=>{const p=resolve('crates/player/src',name+'.rs').replaceAll('\\','/');modules.push(p);return '#[path = '+JSON.stringify(name==='native_ui_bundle'?uiOutput.replaceAll('\\','/'):p)+']\nmod '+name+';';});assert(modules.length>100);
 main=main.replace(/include_str!\("([^"]+)"\)/g,(_m,p:string)=>'include_str!('+JSON.stringify(resolve('crates/player/src',p).replaceAll('\\','/'))+')');
 const mainOutput=join(output,'main.rs');writeFileSync(mainOutput,main);
 let restored=main.replace(/^#\[path = "([^"]+)"\]\nmod ([a-z0-9_]+);/gm,(_m,p:string,name:string)=>{assert.equal(p,(name==='native_ui_bundle'?uiOutput:resolve('crates/player/src',name+'.rs')).replaceAll('\\','/'));return 'mod '+name+';';})
  .replace(/include_str!\("([^"]+)"\)/g,(_m,p:string)=>{let local=resolve('crates/player/src');const paths=[...original.matchAll(/include_str!\("([^"]+)"\)/g)].map(m=>m[1]!);const match=paths.find(s=>resolve(local,s).replaceAll('\\','/')===p);assert(match);return 'include_str!("'+match+'")';});
 for(const c of [...changes].reverse()){assert.equal(restored.split(c.replacement).length,2);restored=restored.replace(c.replacement,c.needle);}assert.equal(restored,original);
 assert.equal(ui.replace('#[path = '+JSON.stringify(uiChild)+']\nmod state;','mod state;'),uiOriginal);
 let cargo=readFileSync('crates/player/Cargo.toml','utf8').replace('name = "ai-game-player"','name = "ai-game-player-cycle-observer"').replace('default-run = "ai-game-player"','default-run = "ai-game-player-cycle-observer"');
 cargo=cargo.replace('version.workspace = true','version = "0.1.1"').replace('edition.workspace = true','edition = "2024"').replace('license.workspace = true','license = "Apache-2.0"').replace('rust-version.workspace = true','rust-version = "1.91"').replace(/\[lints\]\r?\nworkspace = true/g,'').replace(/path = "(\.\.\/[^"\n]+)"/g,(_m,p:string)=>'path = '+JSON.stringify(resolve('crates/player',p).replaceAll('\\','/')));
 cargo+='\n[workspace]\n\n[[bin]]\nname = "ai-game-player-cycle-observer"\npath = "main.rs"\n';const rootCargo=readFileSync('Cargo.toml','utf8');cargo+='\n'+rootCargo.slice(rootCargo.indexOf('[profile.release]')).replace('[profile.dev.package.ai-game-player]','[profile.dev.package.ai-game-player-cycle-observer]').replace(/path = "(third-party\/[^"\n]+)"/g,(_m,p:string)=>'path = '+JSON.stringify(resolve(p).replaceAll('\\','/')));
 const manifest=join(output,'Cargo.toml'),lock=join(output,'Cargo.lock');writeFileSync(manifest,cargo);copyFileSync('Cargo.lock',lock);
 const generated=[mainOutput,uiOutput,manifest,lock],receipt=join(output,'source-diff.json');for(const[p,h]of Object.entries(before))assert.equal(hashFile(p),h);
 writeFileSync(receipt,JSON.stringify({identity:'r15-player-cycle-observer-source/1',originalHashes:before,generatedHashes:Object.fromEntries(generated.map(p=>[p,hashFile(p)])),changes,originalModules:modules,reverseByteEquality:true,nestedModuleRoutingOnly:true,allShaders:'ABSOLUTE_ORIGINAL_UNCHANGED',normalRunBody:'UNCHANGED_EXCEPT_SURVIVING_EVENT_LOOP_ROUTING',performance:'NOT_RUN'},null,2));return{manifest,lock,receipt,generated};
}
if(process.argv[1]?.replaceAll('\\','/').endsWith('/prepare-player-cycle-observer.ts')){assert(process.argv[2]);console.log(JSON.stringify(preparePlayerCycleObserver(resolve(process.argv[2]!))));}
