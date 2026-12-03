//! Source-selected dynamic prefab authorization through the ordinary runtime.
use crate::{admission::{ComponentSchemas,NativeProgram},native_execution::{NativeCheckpoint,NativeExecution}};
use serde_json::{json,Value};
use std::time::Duration;
fn source(code:&str)->Value {
    json!({"op":"open","project_revision":"d".repeat(64),"input_actions":{},"seed":1,
    "registry":{"schemaVersion":"native-registry/2","components":[{"type":"game:counter","label":"Counter","fields":[{"name":"n","type":"number","default":0}]}],
    "prefabs":{"source:actor":{"root":"source:root","objects":[{"id":"source:root","state":{"name":"Actor","parent":null,"enabled":true,"visible":true,"order":0},"components":{"instance:state":{"component_type":"game:counter","value":{"n":0}}}}]}}},
    "objects":[],"components":[],"object_states":{},
    "modules":[{"id":"game:module","source":"scripts/game.ts","code":code}],
    "systems":[{"id":"game:control","module":"game:module","export":"control","object_namespace":"spawn","writable":[]},{"id":"game:actor","module":"game:module","export":"actor","writable":[]}],
    "behaviors":{"version":"native-object-behavior/3","templates":[{"id":"behavior:actor","system":"game:actor","prefab":"source:actor","object":"source:root","state":"instance:state","writable":["instance:state"]}]}})
}
fn open(raw:&Value,saved:Option<NativeCheckpoint>)->NativeExecution<ComponentSchemas>{
    let p:NativeProgram=serde_json::from_value(raw.clone()).unwrap();
    if let Some(saved)=saved {p.restore(saved,Duration::from_secs(2))}else{p.open(Duration::from_secs(2))}.unwrap()
}
const ACTOR:&str=r#"
let stale;
function mark(c,h){c.emit('game:life',{hook:h,object:c.behavior.object,generation:c.behavior.generation,prefab:c.behavior.origin.prefab});}
exports.actor={
 onInitialize(c){
   if(c.behavior.version!=='native-object-behavior/3')throw Error('contract');
   if(stale){let expired=false;try{stale.readField(c.behavior.object,'instance:state','/n')}catch(e){expired=e.code==='SDK_VIEW_EXPIRED'}if(!expired)throw Error('old view');}stale=c;
   let denied=0;
   for(const fn of [()=>c.writeField(c.behavior.object==='spawn:a'?'spawn:b':'spawn:a','instance:state','/n',777),()=>c.destroy(c.behavior.object),()=>c.getState(),()=>c.setState({shared:true})]){try{fn()}catch(e){denied++;}}
   if(denied!==4||c.requestSave!==undefined)throw Error('permission leak');
   c.writeField(c.behavior.object,'instance:state','/n',10);mark(c,'init');
 },
 onEnable(c){mark(c,'enable')},onDisable(c){mark(c,'disable')},onDestroy(c){if(c.writeField!==undefined||c.behavior.state.n<10)throw Error('retired writes');mark(c,'destroy')},
 onRestore(c){mark(c,'restore')},onParentChanged(c){mark(c,'parent')},
 onFixedUpdate(c){const b=c.behavior;c.writeField(b.object,b.stateComponent,'/n',Number(c.readField(b.object,b.stateComponent,'/n'))+1)}
};
"#;
fn hooks(receipt:crate::native_execution::TickReceipt)->Vec<String>{receipt.state.pending_events.iter().map(|e|format!("{}:{}",e.payload["hook"].as_str().unwrap(),e.payload["object"].as_str().unwrap())).collect()}
#[test]
fn dynamic_prefab_no_ids_permissions_restore_and_retire(){
    let raw=source(&format!("{ACTOR}exports.control={{onFixedUpdate(c){{if(c.tick===0){{c.instantiatePrefab('source:actor','spawn:a');c.instantiatePrefab('source:actor','spawn:b')}}if(c.tick===3)c.destroy('spawn:a')}}}};"));
    assert!(!raw["behaviors"].to_string().contains("spawn:"));
    let mut e=open(&raw,None);e.step(0).unwrap();let unborn=e.checkpoint();
    let mut e=open(&raw,Some(unborn.clone()));assert_eq!(e.checkpoint(),unborn);
    assert_eq!(hooks(e.step(1).unwrap()),["init:spawn:a","enable:spawn:a","init:spawn:b","enable:spawn:b"]);
    let saved=e.checkpoint();let mut restored=open(&raw,Some(saved.clone()));assert_eq!(saved,restored.checkpoint());
    assert_eq!(hooks(restored.step(2).unwrap()),["restore:spawn:a","restore:spawn:b"]);
    restored.step(3).unwrap();assert_eq!(hooks(restored.step(4).unwrap()),["disable:spawn:a","destroy:spawn:a"]);
    assert_eq!(restored.checkpoint().state.behavior.unwrap().facts.targets.len(),1);
    for mode in ["source","origin","generation","stages","target"] {
        let mut bad=saved.clone();let b=bad.state.behavior.as_mut().unwrap();
        match mode {"source"=>b.source.templates.as_mut().unwrap()[0].writable.push("instance:other".into()),"origin"=>b.facts.live.get_mut("spawn:a").unwrap().origin.as_mut().unwrap().prefab="source:forged".into(),"generation"=>b.facts.live.get_mut("spawn:a").unwrap().generation=999,"stages"=>b.initialized.clear(),_=>{b.facts.targets.insert("spawn:forged".into(),"instance:state".into());}}
        assert!(serde_json::from_value::<NativeProgram>(raw.clone()).unwrap().restore(bad,Duration::from_secs(2)).is_err(),"{mode}");
    }
}
#[test]
fn dynamic_parent_order_disable_scene_and_cancelled_birth(){
    let mut raw=source(&format!("{ACTOR}exports.control={{onFixedUpdate(c){{if(c.tick===0)c.scene.instantiate('source:actor','spawn:a');if(c.tick===1)c.writeObjectState('spawn:a',{{...c.readObject('spawn:a').local,enabled:false}});if(c.tick===3)c.scene.unload('spawn:a')}}}};"));
    let mut child=raw["registry"]["prefabs"]["source:actor"]["objects"][0].clone();child["id"]=json!("source:child");child["state"]["parent"]=json!("source:root");raw["registry"]["prefabs"]["source:actor"]["objects"].as_array_mut().unwrap().push(child);
    let mut template=raw["behaviors"]["templates"][0].clone();template["id"]=json!("behavior:child");template["object"]=json!("source:child");raw["behaviors"]["templates"].as_array_mut().unwrap().push(template);
    raw["scene_composition"]=json!({"version":"native-scene-composition/1","definitions":["source:actor"]});
    let mut e=open(&raw,None);e.step(0).unwrap();let h=hooks(e.step(1).unwrap());assert_eq!(h.len(),4);assert_eq!(h[0],"init:spawn:a");assert!(h[2].starts_with("init:spawn:a/"));
    let h=hooks(e.step(2).unwrap());assert_eq!(h.len(),2);assert!(h[0].starts_with("disable:spawn:a/"));assert_eq!(h[1],"disable:spawn:a");
    e.step(3).unwrap();let h=hooks(e.step(4).unwrap());assert_eq!(h.len(),2);assert!(h[0].starts_with("destroy:spawn:a/"));assert_eq!(h[1],"destroy:spawn:a");
    let mut raw=source("exports.control={onFixedUpdate(c){if(c.tick===0)c.instantiatePrefab('source:actor','spawn:a')}};exports.actor={onInitialize(){throw Error('cancelled')},onDestroy(){throw Error('cancelled')}};exports.remove={onFixedUpdate(c){if(c.tick===0)c.destroy('spawn:a')}}");
    raw["systems"].as_array_mut().unwrap().push(json!({"id":"game:remove","module":"game:module","export":"remove","object_namespace":"spawn","writable":[]}));
    let mut e=open(&raw,None);e.step(0).unwrap();e.step(1).unwrap();let facts=e.checkpoint().state.behavior.unwrap();assert!(facts.initialized.is_empty());assert!(facts.facts.targets.is_empty());
}
#[test]
fn dynamic_same_id_new_template_keeps_old_retirement_definition(){
    let mut raw=source(&format!("{ACTOR}exports.other={{onInitialize(c){{mark(c,'other-init')}},onFixedUpdate(c){{c.writeField(c.behavior.object,'instance:state','/n',99)}}}};exports.control={{onFixedUpdate(c){{if(c.tick===0)c.instantiatePrefab('source:actor','spawn:a');if(c.tick===2)c.destroy('spawn:a')}}}};exports.birth={{onFixedUpdate(c){{if(c.tick===2)c.instantiatePrefab('source:other','spawn:a')}}}};"));
    raw["registry"]["prefabs"]["source:other"]=raw["registry"]["prefabs"]["source:actor"].clone();
    raw["systems"].as_array_mut().unwrap().extend([json!({"id":"game:other","module":"game:module","export":"other","writable":[]}),json!({"id":"game:birth","module":"game:module","export":"birth","object_namespace":"spawn","writable":[]})]);
    let mut t=raw["behaviors"]["templates"][0].clone();t["id"]=json!("behavior:other");t["prefab"]=json!("source:other");t["system"]=json!("game:other");raw["behaviors"]["templates"].as_array_mut().unwrap().push(t);
    let mut e=open(&raw,None);e.step(0).unwrap();e.step(1).unwrap();e.step(2).unwrap();
    let saved=e.checkpoint();let mut e=open(&raw,Some(saved));
    assert_eq!(hooks(e.step(3).unwrap()),["disable:spawn:a","destroy:spawn:a","other-init:spawn:a"]);
    assert_eq!(e.checkpoint().components[0].1.value["n"],99);assert_eq!(e.checkpoint().state.behavior.unwrap().initialized["spawn:a"].generation,2);
}
#[test]
fn dynamic_rejects_authority_forgery_and_does_not_run_zero_instances(){
    let raw=source("exports.control={};exports.actor={onFixedUpdate(){throw Error('zero-instance global callback')}}");
    open(&raw,None).step(0).unwrap();
    for mode in ["namespace","global-write","missing-state","wrong-object","duplicate","unknown","old-bindings","empty"] {
        let mut bad=raw.clone();match mode {
            "namespace"=>bad["systems"][1]["object_namespace"]=json!("spawn"),"global-write"=>bad["systems"][1]["writable"]=json!([{"object":"spawn:a","component":"instance:state"}]),
            "missing-state"=>bad["behaviors"]["templates"][0]["writable"]=json!(["instance:other"]),"wrong-object"=>bad["behaviors"]["templates"][0]["object"]=json!("spawn:a"),
            "duplicate"=>{let t=bad["behaviors"]["templates"][0].clone();bad["behaviors"]["templates"].as_array_mut().unwrap().push(t);},"unknown"=>bad["behaviors"]["templates"][0]["authority"]=json!("all"),"old-bindings"=>bad["behaviors"]["bindings"]=json!([]),_=>bad["behaviors"]["templates"]=json!([])}
        let p=serde_json::from_value::<NativeProgram>(bad);assert!(p.is_err()||p.unwrap().open(Duration::from_secs(2)).is_err(),"{mode}");
    }
    let mut raw=raw.clone();raw["modules"][0]["code"]=json!("exports.control={onFixedUpdate(c){if(c.tick===0)c.spawn('spawn:forged',{})}};exports.actor={onFixedUpdate(){throw Error('forged')}};");
    let mut e=open(&raw,None);e.step(0).unwrap();e.step(1).unwrap();assert!(e.checkpoint().state.behavior.unwrap().facts.live.is_empty());
}
#[test]
fn dynamic_wave_capacity_churn_is_not_a_definition_or_tombstone_budget(){
    let raw=source("exports.control={onFixedUpdate(c){const phase=c.tick%4;if(phase===0)for(let i=0;i<128;i++)c.instantiatePrefab('source:actor','spawn:wave'+i);if(phase===2)for(let i=0;i<128;i++)c.destroy('spawn:wave'+i)}};exports.actor={onInitialize(c){c.writeField(c.behavior.object,'instance:state','/n',1)},onFixedUpdate(c){const b=c.behavior;c.writeField(b.object,b.stateComponent,'/n',Number(c.readField(b.object,b.stateComponent,'/n'))+1)}};");
    let mut e=open(&raw,None);for tick in 0..16 {e.step(tick).unwrap();let saved=e.checkpoint();let b=saved.state.behavior.as_ref().unwrap();assert_eq!(b.source.templates.as_ref().unwrap().len(),1);assert!(b.facts.live.len()<=128);assert!(b.facts.pending.len()<=128);assert_eq!(b.facts.targets.len(),b.facts.live.len());if tick%4==1{assert_eq!(b.initialized.len(),128);assert!(saved.components.iter().all(|(_,v)|v.value["n"]==2));}if tick==5{e=open(&raw,Some(saved));}}
    let b=e.checkpoint().state.behavior.unwrap();assert_eq!(b.facts.next_generation,513);assert!(b.facts.live.is_empty());assert!(b.facts.pending.is_empty());assert!(b.facts.targets.is_empty());
}
#[test]
fn dynamic_failure_saturation_timeout_and_cancel_are_terminal_and_rollback(){
    for code in ["throw Error('instance-failure')","for(let i=0;i<257;i++)c.emit('game:full',{})","while(true){}"] {
        let raw=source(&format!("exports.control={{onFixedUpdate(c){{if(c.tick===0)c.instantiatePrefab('source:actor','spawn:a')}}}};exports.actor={{onInitialize(c){{c.writeField(c.behavior.object,'instance:state','/n',123);{code}}}}};"));
        let mut e=serde_json::from_value::<NativeProgram>(raw).unwrap().open(Duration::from_millis(200)).unwrap();e.step(0).unwrap();let before=e.checkpoint();assert!(e.step(1).is_err());assert_eq!(e.checkpoint(),before);assert_eq!(e.step(1).unwrap_err().code,"SDK_SESSION_FAILED");
    }
    let raw=source("exports.control={onFixedUpdate(c){if(c.tick===0)c.instantiatePrefab('source:actor','spawn:a')}};exports.actor={onInitialize(){while(true){}}};");
    let mut e=open(&raw,None);e.step(0).unwrap();let saved=e.checkpoint();e.cancellation_handle().cancel();assert_eq!(e.step(1).unwrap_err().code,"SDK_EXECUTION_CANCELLED");assert_eq!(e.checkpoint(),saved);
    let raw=source("exports.control={onFixedUpdate(c){for(let i=0;i<256;i++)c.instantiatePrefab('source:actor','spawn:o'+i);c.emit('game:full',{})}};exports.actor={};");
    let mut e=open(&raw,None);let saved=e.checkpoint();assert_eq!(e.step(0).unwrap_err().code,"SDK_EVENT_LIMIT");assert_eq!(e.checkpoint(),saved);
}
#[test]
fn dynamic_paused_births_wait_and_control_never_receives_templates(){
    let mut raw=source("exports.control={onFixedUpdate(c){if(c.tick===0||c.tick===2)c.setGamePaused(c.tick===0)}};exports.actor={onInitialize(c){c.writeField(c.behavior.object,'instance:state','/n',5)}};exports.birth={onFixedUpdate(c){if(c.tick===0)c.instantiatePrefab('source:actor','spawn:a')}};");
    raw["systems"][0]["object_namespace"]=Value::Null;
    raw["systems"].as_array_mut().unwrap().push(json!({"id":"game:birth","module":"game:module","export":"birth","object_namespace":"spawn","writable":[]}));
    raw["game_pause"]=json!({"version":"native-game-pause/2","owner":"game:control","systems":{"game:control":"control","game:birth":"gameplay","game:actor":"gameplay"},"actions":{},"events":{},"outputs":{"animations":{},"audio":{}}});
    let mut e=open(&raw,None);e.step(0).unwrap();e.step(1).unwrap();let saved=e.checkpoint();assert!(saved.state.behavior.as_ref().unwrap().initialized.is_empty());assert_eq!(saved.state.behavior.as_ref().unwrap().facts.pending.len(),1);
    let mut e=open(&raw,Some(saved));e.step(2).unwrap();assert!(e.checkpoint().state.behavior.unwrap().initialized.is_empty());e.step(3).unwrap();assert_eq!(e.checkpoint().components[0].1.value["n"],5);
    raw["game_pause"]["systems"]["game:actor"]=json!("control");assert!(serde_json::from_value::<NativeProgram>(raw).unwrap().open(Duration::from_secs(1)).is_err());
}
#[test]
fn dynamic_uncooperative_retirement_and_inflight_cancel_drop_the_session(){
    for body in ["throw Error('retire-failure')","while(true){}"] {
        let raw=source(&format!("exports.control={{onFixedUpdate(c){{if(c.tick===0)c.instantiatePrefab('source:actor','spawn:a');if(c.tick===2)c.destroy('spawn:a')}}}};exports.actor={{onDestroy(c){{{body}}}}};"));
        let mut e=serde_json::from_value::<NativeProgram>(raw).unwrap().open(Duration::from_millis(200)).unwrap();for t in 0..3{e.step(t).unwrap();}let saved=e.checkpoint();assert!(e.step(3).is_err());assert_eq!(saved,e.checkpoint());assert_eq!(e.step(3).unwrap_err().code,"SDK_SESSION_FAILED");
    }
    let (send,receive)=std::sync::mpsc::sync_channel(1);
    let worker=std::thread::spawn(move||{
        let raw=source("exports.control={onFixedUpdate(c){if(c.tick===0)c.instantiatePrefab('source:actor','spawn:a')}};exports.actor={onInitialize(c){c.writeField(c.behavior.object,'instance:state','/n',99);while(true){}}};");
        let mut e=open(&raw,None);e.step(0).unwrap();let saved=e.checkpoint();let cancel=e.cancellation_handle();
        let error=e.step_with_persistence_input_observed(1,vec![],vec![],|phase|{if phase=="+controlLifecycleCallback"{send.send(cancel.clone()).unwrap();}}).unwrap_err();
        assert_eq!(error.code,"SDK_EXECUTION_CANCELLED");assert_eq!(e.checkpoint(),saved);assert_eq!(e.step(1).unwrap_err().code,"SDK_SESSION_FAILED");
    });
    let cancel=receive.recv_timeout(Duration::from_secs(5)).unwrap();cancel.cancel();worker.join().unwrap();
}
#[test]
fn dynamic_well_formed_saved_origin_cannot_escalate_creation_namespace(){
    let raw=source("exports.control={onFixedUpdate(c){if(c.tick===0)c.instantiatePrefab('source:actor','spawn:a')}};exports.actor={};");
    let mut e=open(&raw,None);e.step(0).unwrap();e.step(1).unwrap();
    // Change every correlated identity, including graph, components, stages,
    // origin and target. Mere shape/consistency checks cannot reject this.
    let forged:NativeCheckpoint=serde_json::from_str(&serde_json::to_string(&e.checkpoint()).unwrap().replace("spawn:a","foreign:a")).unwrap();
    let failed=serde_json::from_value::<NativeProgram>(raw).unwrap().restore(forged,Duration::from_secs(2)).err().expect("source namespace restriction");
    assert_eq!(failed.code,"SDK_BEHAVIOR_PERMISSION");
}

#[test]
fn dynamic_restore_rejects_retargeted_or_reused_generations() {
    let mut raw=source("exports.control={onFixedUpdate(c){if(c.tick===0)c.instantiatePrefab('source:actor','spawn:a');if(c.tick===2)c.writeObjectState('spawn:a',{...c.readObject('spawn:a').local,enabled:false})}};exports.actor={};");
    raw["registry"]["prefabs"]["source:other"]=raw["registry"]["prefabs"]["source:actor"].clone();
    let mut template=raw["behaviors"]["templates"][0].clone();
    template["id"]=json!("behavior:other");template["prefab"]=json!("source:other");
    raw["behaviors"]["templates"].as_array_mut().unwrap().push(template);
    let mut e=open(&raw,None);for tick in 0..3{e.step(tick).unwrap();}
    let saved=e.checkpoint();assert_eq!(saved.state.behavior.as_ref().unwrap().facts.pending.len(),1);
    for retarget in [true,false] {
        let mut forged=saved.clone();let behavior=forged.state.behavior.as_mut().unwrap();
        if retarget {
            // Both templates and the complete backward stage chain are valid.
            // A generation still cannot change its prefab identity in place.
            behavior.initialized.get_mut("spawn:a").unwrap().origin.as_mut().unwrap().prefab="source:other".into();
            behavior.facts.pending[0].before.as_mut().unwrap().origin.as_mut().unwrap().prefab="source:other".into();
        } else {
            // Split a valid disable into retirement+birth but reuse its generation.
            let change=behavior.facts.pending.pop().unwrap();
            behavior.facts.next_batch=change.batch+2;
            behavior.facts.pending=vec![
                super::lifecycle::LifetimeChange{batch:change.batch,object:change.object.clone(),before:change.before,after:None,retired_state:Some(json!({"n":0}))},
                super::lifecycle::LifetimeChange{batch:change.batch+1,object:change.object,before:None,after:change.after,retired_state:None},
            ];
        }
        assert!(serde_json::from_value::<NativeProgram>(raw.clone()).unwrap().restore(forged,Duration::from_secs(2)).is_err(),"retarget={retarget}");
    }
    // The unmodified pending disable still restores and delivers normally.
    let mut e=open(&raw,Some(saved));e.step(3).unwrap();
}
