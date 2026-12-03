use crate::{admission::NativeProgram, execution::WorldRuntime, persistence::RestorePoint};
use serde_json::{Value, json};
use std::time::Duration;

fn source(code: &str) -> Value {
    let state = |parent: Option<&str>, visible| json!({"name":"Node","parent":parent,"enabled":true,"visible":visible,"order":3});
    json!({"op":"open","input_actions":{"input:fail":"boolean"},"project_revision":"a".repeat(64),
      "registry":{"schemaVersion":"native-registry/2","components":[{"type":"game:counter","label":"Counter","fields":[{"name":"n","type":"number","default":0}]}],
        "prefabs":{"source:pair":{"root":"source:root","objects":[
          {"id":"source:root","state":state(None,true),"components":{"instance:counter":{"component_type":"game:counter","value":{"n":0}}}},
          {"id":"source:child","state":state(Some("source:root"),false),"components":{}}]}}},
      "objects":[],"components":[],"object_states":{},"modules":[{"id":"game:module","source":"scripts/gameplay.ts","code":code}],
      "systems":(["create","actor","inspect"].map(|name|json!({"id":format!("game:{name}"),"module":"game:module","export":name,"writable":[],"object_namespace":"spawn"}))),
      "seed":11,"scene_composition":{"version":"native-scene-composition/1","definitions":["source:pair"]},
      "behaviors":{"version":"native-object-behavior/1","bindings":[{"system":"game:actor","object":"spawn:a"}]}})
}
fn open(source: &Value, saved: Option<crate::native_execution::NativeCheckpoint>) -> WorldRuntime {
    WorldRuntime::open(
        serde_json::from_value(source.clone()).unwrap(),
        saved.map(RestorePoint::Components),
        Duration::from_secs(1),
    )
    .unwrap()
}
const JOURNEY: &str = r#"
let hidden=0, stale;
exports.create={onFixedUpdate(ctx){
 if(ctx.tick===0){
  const a=ctx.scene.instantiate('source:pair','spawn:a');
  ctx.scene.instantiate('source:pair','spawn:b');
  if(a.generation!==1||ctx.scene.describe('spawn:a')!==null||ctx.queryObjects().length)throw Error('early visibility');
  stale=ctx.scene;
 } else if(ctx.tick===1){
  ctx.scene.unload('spawn:a');
  if(ctx.scene.describe('spawn:a')===null)throw Error('early unload');
 } else if(ctx.tick===2){ctx.scene.instantiate('source:pair','spawn:a');}
}};
exports.actor={onFixedUpdate(ctx){
 if(++hidden!==1||ctx.behavior.object!=='spawn:a')throw Error('hidden state or wrong owner');
 const s=ctx.getState()||{calls:0};ctx.setState({calls:s.calls+1});
}};
exports.inspect={onFixedUpdate(ctx){
 let s=ctx.getState();
 if(ctx.tick===0){
  const a=ctx.scene.describe('spawn:a'), b=ctx.scene.describe('spawn:b');
  if(a.generation===b.generation||a.members['source:root']===b.members['source:root'])throw Error('instances');
  const child=ctx.readObject(a.members['source:child']);
  if(child.local.parent!=='spawn:a'||child.local.order!==3||child.effective.visible||!child.effective.enabled)throw Error('hierarchy');
  s={a:ctx.scene.reference('spawn:a','source:root'),b:ctx.scene.reference('spawn:b','source:child')};
  let denied=false;try{stale.describe('spawn:a')}catch(e){denied=e.code==='SDK_VIEW_EXPIRED'}
  if(!denied)throw Error('escaped scope');
 } else if(ctx.scene.resolve(s.a)!==null||ctx.scene.resolve(s.b)===null)throw Error('weak reference lifetime');
 ctx.setState(s);
}};
"#;

#[test]
fn two_instances_weak_reference_unload_aba_save_restore_and_same_vm_replay() {
    let source = source(JOURNEY);
    let mut world = open(&source, None);
    let mut replay = open(&source, None);
    assert_eq!(world.advance(&[]).unwrap(), replay.advance(&[]).unwrap());
    let saved = world.diagnostic_checkpoint();
    assert_eq!(saved.scene_instances.as_ref().unwrap().instances.len(), 2);
    let bytes = serde_json::to_vec(&saved).unwrap();
    let mut restored = open(
        &source,
        Some(crate::native_execution::NativeCheckpoint::read_json(bytes.as_slice()).unwrap()),
    );
    assert_eq!(saved, restored.diagnostic_checkpoint());
    for _ in 0..4 {
        assert_eq!(world.advance(&[]).unwrap(), restored.advance(&[]).unwrap());
        replay.advance(&[]).unwrap();
        assert_eq!(
            world.diagnostic_checkpoint(),
            replay.diagnostic_checkpoint()
        );
    }
    assert_eq!(
        world.diagnostic_checkpoint(),
        restored.diagnostic_checkpoint()
    );
    let saved = world.diagnostic_checkpoint();
    assert_eq!(
        saved.scene_instances.unwrap().instances["spawn:a"].generation,
        3
    );
    assert_eq!(saved.state.systems["game:actor"], json!({"calls":4}));
}

#[test]
fn behavior_enabled_per_event_visible_independent_and_global_system_unchanged() {
    let code = r#"
exports.create={onFixedUpdate(ctx){if(ctx.tick===0){ctx.scene.instantiate('source:pair','spawn:a');ctx.emit('game:one',{});ctx.emit('game:two',{});}}};
exports.actor={onEvent(e,ctx){const s=ctx.getState()||{events:0,fixed:0};s.events++;ctx.setState(s);ctx.writeObjectState('spawn:a',{...ctx.readObject('spawn:a').local,enabled:false});},
 onFixedUpdate(ctx){const s=ctx.getState()||{events:0,fixed:0};s.fixed++;ctx.setState(s);}};
exports.inspect={onFixedUpdate(ctx){ctx.setState((ctx.getState()||0)+1);if(ctx.tick===1)ctx.writeObjectState('spawn:a',{...ctx.readObject('spawn:a').local,enabled:true,visible:false});}};
"#;
    let mut world = open(&source(code), None);
    for _ in 0..3 {
        world.advance(&[]).unwrap();
    }
    let saved = world.diagnostic_checkpoint();
    assert_eq!(
        saved.state.systems["game:actor"],
        json!({"events":1,"fixed":2})
    );
    assert_eq!(saved.state.systems["game:inspect"], 3);
    assert!(!saved.object_metadata.unwrap()["spawn:a"].effective.visible);
}

#[test]
fn failed_tick_rolls_back_membership_generation_and_state_and_quarantines() {
    let code = r#"
exports.create={onFixedUpdate(ctx){ctx.scene.instantiate('source:pair','spawn:a');}};
exports.actor={onFixedUpdate(ctx){ctx.setState({n:1});if(ctx.readInput('input:fail'))throw Error('fail after create');}};
exports.inspect={};
"#;
    let source = source(code);
    let mut world = open(&source, None);
    let before = world.diagnostic_checkpoint();
    assert!(
        world
            .advance(&[json!({"action":"input:fail","value":true})])
            .is_err()
    );
    assert_eq!(world.diagnostic_checkpoint(), before);
    assert!(world.advance(&[]).is_err());
    let mut recovered = open(&source, Some(before));
    recovered.advance(&[]).unwrap();
    assert_eq!(
        recovered
            .diagnostic_checkpoint()
            .scene_instances
            .unwrap()
            .instances["spawn:a"]
            .generation,
        1
    );
}

#[test]
fn scene_member_ownership_and_foreign_children_cannot_expand_unload() {
    let code = r#"
exports.create={onFixedUpdate(ctx){if(ctx.tick===0){ctx.scene.instantiate('source:pair','spawn:a');ctx.scene.instantiate('source:pair','spawn:b');}}};
exports.actor={};
exports.inspect={onFixedUpdate(ctx){
 if(ctx.tick===0){ctx.writeObjectState('spawn:b',{...ctx.readObject('spawn:b').local,parent:'spawn:a'});}
 if(ctx.tick===1){
  for(const operation of [()=>ctx.destroy('spawn:a'),()=>ctx.scene.unload('spawn:a')]){let denied=false;try{operation()}catch(e){denied=['SDK_SCENE_MEMBER_OWNED','SDK_SCENE_FOREIGN_CHILD'].includes(e.code)}if(!denied)throw Error('ownership');}
  if(ctx.queryObjects().length!==4)throw Error('partial delete');
 }
}};
"#;
    let mut world = open(&source(code), None);
    world.advance(&[]).unwrap();
    world.advance(&[]).unwrap();
    assert_eq!(
        world
            .diagnostic_checkpoint()
            .scene_instances
            .unwrap()
            .instances
            .len(),
        2
    );
    assert_eq!(world.diagnostic_checkpoint().objects.len(), 4);
}

#[test]
fn forged_membership_unknown_versions_and_unselected_source_reject() {
    let source = source(JOURNEY);
    let mut world = open(&source, None);
    world.advance(&[]).unwrap();
    let saved = world.diagnostic_checkpoint();
    for mode in 0..5 {
        let mut bad = saved.clone();
        let scenes = bad.scene_instances.as_mut().unwrap();
        match mode {
            0 => scenes.version = "unknown/1".into(),
            1 => scenes.next_generation = 1,
            2 => scenes
                .instances
                .get_mut("spawn:a")
                .unwrap()
                .members
                .insert("source:root".into(), "spawn:b".into())
                .map(|_| ())
                .unwrap(),
            3 => scenes.instances.get_mut("spawn:a").unwrap().definition = "source:missing".into(),
            _ => {
                bad.scene_instances = None;
            }
        }
        assert!(
            WorldRuntime::open(
                serde_json::from_value(source.clone()).unwrap(),
                Some(RestorePoint::Components(bad)),
                Duration::from_secs(1)
            )
            .is_err()
        );
    }
    for field in ["scene_composition", "behaviors"] {
        let mut bad = source.clone();
        bad[field]["version"] = json!("unknown/1");
        assert!(
            serde_json::from_value::<NativeProgram>(bad)
                .unwrap()
                .open(Duration::from_secs(1))
                .is_err()
        );
    }
    let mut plain = source.clone();
    plain.as_object_mut().unwrap().remove("scene_composition");
    plain.as_object_mut().unwrap().remove("behaviors");
    assert!(
        WorldRuntime::open(
            serde_json::from_value(plain).unwrap(),
            Some(RestorePoint::Components(saved)),
            Duration::from_secs(1)
        )
        .is_err()
    );
}

#[test]
fn binding_grants_no_write_or_structural_budget_authority() {
    let code = r#"
exports.create={onFixedUpdate(ctx){ctx.scene.instantiate('source:pair','spawn:a');}};
exports.actor={onFixedUpdate(ctx){ctx.writeField(ctx.behavior.object,'instance:counter','/n',9);}};exports.inspect={};
"#;
    let mut selected = source(code);
    selected["systems"][1]["object_namespace"] = Value::Null;
    let mut world = open(&selected, None);
    let before = world.diagnostic_checkpoint();
    assert!(world.advance(&[]).is_err());
    assert_eq!(world.diagnostic_checkpoint(), before);
    let code = "exports.create={onFixedUpdate(ctx){for(let i=0;i<129;i++)ctx.scene.instantiate('source:pair','spawn:'+i);}};exports.actor={};exports.inspect={};";
    let mut world = open(&source(code), None);
    let before = world.diagnostic_checkpoint();
    assert!(world.advance(&[]).is_err());
    assert_eq!(world.diagnostic_checkpoint(), before);
}

#[test]
fn physical_restore_keeps_scene_membership_and_object_binding_in_both_vm_assemblies() {
    let mut physical: Value = serde_json::from_str(include_str!(
        "../../../../fixtures/engine/runtime/physics-source.json"
    ))
    .unwrap();
    let selected = source(&JOURNEY.replace(
        "ctx.queryObjects().length)",
        "ctx.queryObjects().length!==2)",
    ));
    physical["registry"]["schemaVersion"] = json!("native-registry/2");
    physical["registry"]["prefabs"] = selected["registry"]["prefabs"].clone();
    physical["registry"]["components"]
        .as_array_mut()
        .unwrap()
        .push(selected["registry"]["components"][0].clone());
    for key in ["modules", "systems", "behaviors", "scene_composition"] {
        physical[key] = selected[key].clone();
    }
    let mut live = open(&physical, None);
    live.advance(&[]).unwrap();
    let capture = |world: &WorldRuntime| {
        let crate::persistence::SaveCapture::Physics(saved) = world.capture_save(None).unwrap()
        else {
            panic!("physical capture");
        };
        crate::native_execution::UntrustedNativePhysicsCheckpoint::read(
            saved.encode_untrusted().unwrap().as_slice(),
        )
        .unwrap()
    };
    let mut independent = live
        .restore_physics_observed(capture(&live), Duration::from_secs(1), |_| {})
        .unwrap();
    let mut admitted = WorldRuntime::open(
        serde_json::from_value(physical).unwrap(),
        Some(RestorePoint::Physics(capture(&live))),
        Duration::from_secs(1),
    )
    .unwrap();
    assert_eq!(
        live.diagnostic_checkpoint(),
        independent.diagnostic_checkpoint()
    );
    assert_eq!(
        live.diagnostic_checkpoint(),
        admitted.diagnostic_checkpoint()
    );
    for _ in 0..3 {
        let expected = live.advance(&[]).unwrap();
        assert_eq!(expected, independent.advance(&[]).unwrap());
        assert_eq!(expected, admitted.advance(&[]).unwrap());
    }
    assert_eq!(
        live.diagnostic_checkpoint(),
        independent.diagnostic_checkpoint()
    );
    assert_eq!(
        live.diagnostic_checkpoint(),
        admitted.diagnostic_checkpoint()
    );
}

#[test]
fn dormant_object_does_not_instantiate_module_and_physical_template_selection_rejects() {
    let mut selected = source(
        "exports.create={onFixedUpdate(ctx){if(ctx.tick===1)ctx.scene.instantiate('source:pair','spawn:a');}};exports.inspect={};",
    );
    selected["systems"][1]["module"] = json!("game:inactive");
    selected["modules"].as_array_mut().unwrap().push(json!({"id":"game:inactive","source":"scripts/inactive.ts","code":"throw Error('active module failure');"}));
    let mut world = open(&selected, None);
    world.advance(&[]).unwrap();
    assert_eq!(world.work().module_instantiations, 1);
    let before = world.diagnostic_checkpoint();
    assert!(world.advance(&[]).is_err());
    assert_eq!(world.diagnostic_checkpoint(), before);
    selected["physics_prefabs"] = json!({"version":"native-physics-prefabs/1","catalog":{"dimension":"2d","prefabs":{"source:pair":[]}}});
    assert_eq!(
        serde_json::from_value::<NativeProgram>(selected)
            .unwrap()
            .open(Duration::from_secs(1))
            .unwrap_err()
            .code,
        "SDK_SCENE_PHYSICS_TEMPLATE_UNSUPPORTED"
    );
}
