use crate::native_components::*;
use crate::native_object_graph::ObjectState;
use crate::{
    native_components::{ComponentData, ComponentKey},
    native_execution::{NativeExecution, NativeModule, NativeSystem},
    native_schema::ComponentSchemas,
};
use serde_json::json;
use std::{collections::BTreeSet, rc::Rc, time::Duration};
fn schema() -> ComponentSchemas {
    ComponentSchemas::from_json(br#"{"schemaVersion":"2.0.0-alpha.1","components":[{"type":"fixture:counter","label":"Counter","fields":[{"name":"n","type":"number","default":0}]}]}"#).unwrap()
}
fn initial(child: &str) -> ResidentComponents<ComponentSchemas> {
    let objects = vec!["obj:root".to_owned(), child.to_owned()];
    let components = objects
        .iter()
        .map(|id| {
            (
                ComponentKey {
                    object: id.clone(),
                    component: "instance:n".into(),
                },
                ComponentData {
                    enabled: true,
                    component_type: Some("fixture:counter".into()),
                    value: json!({"n":0}),
                },
            )
        })
        .collect();
    let states = objects
        .iter()
        .map(|id| {
            (
                id.clone(),
                ObjectState {
                    name: "Object".into(),
                    parent: (id != "obj:root").then(|| "obj:root".into()),
                    enabled: true,
                    visible: true,
                    order: 0,
                },
            )
        })
        .collect();
    ResidentComponents::open_typed(objects, components, schema())
        .unwrap()
        .with_object_states(states)
        .unwrap()
}
fn program(code: &str) -> (Vec<NativeModule>, Vec<NativeSystem>) {
    (
        vec![NativeModule {
            id: "fixture:module".into(),
            source: "scripts/objects.ts".into(),
            code: code.into(),
        }],
        vec![
            NativeSystem {
                id: "fixture:writer".into(),
                module: "fixture:module".into(),
                export: "writer".into(),
                writable: Rc::new(BTreeSet::new()),
                object_namespace: Some("obj".into()),
            },
            NativeSystem {
                id: "fixture:reader".into(),
                module: "fixture:module".into(),
                export: "reader".into(),
                writable: Rc::new(BTreeSet::new()),
                object_namespace: None,
            },
        ],
    )
}
fn open(code: &str, child: &str) -> NativeExecution<ComponentSchemas> {
    let (modules, systems) = program(code);
    NativeExecution::open(initial(child), modules, systems, Duration::from_secs(1)).unwrap()
}
const CODE: &str = r#"
function check(x){if(!x)throw Error('assertion');}
function rejects(f,c){try{f();}catch(e){check(e.code===c);return;}throw Error('no rejection');}
let prior;
exports.writer={onFixedUpdate(ctx){
 const root=ctx.readObject('obj:root');
 ctx.writeField('obj:root','instance:n','/n',ctx.tick+1);
 check(ctx.readField('obj:root','instance:n','/n')===ctx.tick+1);
 if(ctx.tick===0){
   ctx.writeObjectState('obj:root',{...root.local,enabled:false});
   check(ctx.readObject('obj:root').effective.enabled);
   ctx.spawnTyped('obj:new',{'instance:n':{component_type:'fixture:counter',value:{n:4}}});
   ctx.writeObjectState('obj:new',{name:'New',parent:'obj:root',enabled:true,visible:true,order:0});
   rejects(()=>ctx.readObject('obj:new'),'SDK_OBJECT_MISSING');
 }else if(ctx.tick===1){ctx.writeObjectState('obj:root',{...root.local,enabled:true});check(!ctx.readObject('obj:root').effective.enabled);}
 else if(ctx.tick===2){ctx.destroy('obj:root');check(ctx.queryObjects().length===3);check(ctx.readObject('obj:child').effective.enabled);}
 prior=ctx;
}};
exports.reader={onFixedUpdate(ctx){
 rejects(()=>prior.readObject('obj:root'),'SDK_VIEW_EXPIRED');
 if(ctx.tick===2){check(ctx.queryObjects().length===0);rejects(()=>ctx.readObject('obj:root'),'SDK_OBJECT_MISSING');return;}
 const root=ctx.readObject('obj:root');check(root.effective.enabled===(ctx.tick>0));
 check(ctx.readObject('obj:child').effective.enabled===root.effective.enabled);
 check(ctx.readObject('obj:new').local.parent==='obj:root');
 root.local.enabled=false;check(ctx.readObject('obj:root').local.enabled===(ctx.tick>0));
}};
"#;
#[test]
fn native_object_world_sdk_visibility_delta_and_checkpoint_restore() {
    let mut host = open(CODE, "obj:child");
    let receipt = host.step(0).unwrap();
    assert_eq!(receipt.world.object_metadata.as_ref().unwrap().len(), 3);
    let saved = host.checkpoint();
    assert_eq!(saved.version, 4);
    assert!(saved.object_metadata.is_some());
    let (modules, systems) = program(CODE);
    let mut restored = NativeExecution::open_checkpoint(
        saved.clone(),
        schema(),
        modules,
        systems,
        Duration::from_secs(1),
    )
    .unwrap();
    for tick in 1..3 {
        assert_eq!(host.step(tick).unwrap(), restored.step(tick).unwrap());
        assert_eq!(host.checkpoint(), restored.checkpoint());
    }
    assert!(host.checkpoint().objects.is_empty());
    assert!(host.checkpoint().components.is_empty());
    assert!(host.checkpoint().object_metadata.unwrap().is_empty());
    let mut corrupt = saved.clone();
    corrupt
        .object_metadata
        .as_mut()
        .unwrap()
        .get_mut("obj:child")
        .unwrap()
        .effective
        .enabled = true;
    let (modules, systems) = program(CODE);
    assert_eq!(
        NativeExecution::open_checkpoint(
            corrupt,
            schema(),
            modules,
            systems,
            Duration::from_secs(1)
        )
        .unwrap_err()
        .code,
        "SDK_OBJECT_CHECKPOINT_INVALID"
    );
    let mut old = saved;
    old.version = 3;
    old.object_metadata = None;
    let (modules, systems) = program(CODE);
    assert_eq!(
        NativeExecution::open_checkpoint(old, schema(), modules, systems, Duration::from_secs(1))
            .unwrap_err()
            .code,
        "SDK_REVISION_CONFLICT"
    );
}
#[test]
fn native_object_world_failure_reverts_metadata_and_components_together() {
    let code = r#"exports.writer={onFixedUpdate(ctx){ctx.writeField('obj:root','instance:n','/n',9);ctx.writeObjectState('obj:root',{...ctx.readObject('obj:root').local,visible:false});ctx.destroy('obj:child');ctx.setState(9);}};exports.reader={onFixedUpdate(){throw Error('failure')}};"#;
    let mut host = open(code, "obj:child");
    let before = host.checkpoint();
    assert!(host.step(0).is_err());
    assert_eq!(host.checkpoint(), before);
}
#[test]
fn native_object_world_checks_all_descendant_authority_and_preserves_accepted_work() {
    let code = r#"function rejects(f){try{f();}catch(e){if(e.code==='SDK_STRUCTURE_DENIED')return;throw e;}throw Error('missing denial');}exports.writer={onFixedUpdate(ctx){ctx.writeField('obj:root','instance:n','/n',3);rejects(()=>ctx.writeObjectState('obj:root',{...ctx.readObject('obj:root').local,enabled:false}));rejects(()=>ctx.destroy('obj:root'));}};exports.reader={onFixedUpdate(ctx){if(!ctx.readObject('foreign:child').effective.enabled||ctx.queryObjects().length!==2||ctx.readField('obj:root','instance:n','/n')!==3)throw Error('partial write')}};"#;
    let mut host = open(code, "foreign:child");
    let result = host.step(0).unwrap();
    assert!(result.world.object_metadata.unwrap().is_empty());
    assert_eq!(result.world.components.len(), 1);
}
