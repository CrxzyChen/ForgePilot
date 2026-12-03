use ai_game_world::native_components::*;
use serde_json::Value;
use serde_json::json;
use std::cell::{Cell, RefCell};
use std::collections::BTreeSet;
use std::rc::Rc;

thread_local! { static CHARGES: Cell<usize> = const { Cell::new(0) }; }

pub(super) fn reset() {
    CHARGES.with(|n| n.set(0));
}
pub(super) fn calls() -> usize {
    CHARGES.with(Cell::get)
}
#[derive(Debug)]
struct Allow;
impl ComponentValidator for Allow {
    fn schema_revision(&self) -> &str {
        "batch-charge-test/1"
    }
    fn validate(&self, _: &ComponentKey, _: &Value) -> Result<(), String> {
        Ok(())
    }
}
fn key() -> ComponentKey {
    ComponentKey {
        object: "fixture:0".into(),
        component: "instance:state".into(),
    }
}
fn world(value: Value) -> ResidentComponents<Allow> {
    let mut world = ResidentComponents::open(vec![(key(), value)], Allow).unwrap();
    world.begin_tick(0).unwrap();
    world.begin_system(BTreeSet::from([key()])).unwrap();
    world
}

#[test]
fn native_batch_charge_binding_copies_and_duplicate_budget() {
    let runtime = ai_game_script_quickjs::rquickjs::Runtime::new().unwrap();
    let context = ai_game_script_quickjs::rquickjs::Context::full(&runtime).unwrap();
    context.with(|ctx| {
        let store=Rc::new(RefCell::new(world(json!({"n":0}))));
        ctx.globals().set("sdk",ai_game_script_quickjs::world_bindings::binding::component_sdk(ctx.clone(),store).unwrap()).unwrap();
        reset();
        let okay:bool=ctx.eval(r#"
          const request={object:'fixture:0',component:'instance:state',pointer:''};
          const values=sdk.readBatch(Array.from({length:64},()=>request));
          values[0].n=99;
          let requestRejected=false;
          try {sdk.readBatch(Array.from({length:256},()=>request));}
          catch(e) {requestRejected=e.code==='SDK_VALUE_LIMIT';}
          requestRejected && values.length===64 && values[1].n===0 && sdk.readField(request.object,request.component,'/n')===0;
        "#).unwrap();
        assert!(okay);assert_eq!(calls(),0);
        let store=Rc::new(RefCell::new(world(json!({"text":"x".repeat(7000)}))));
        ctx.globals().set("large",ai_game_script_quickjs::world_bindings::binding::component_sdk(ctx.clone(),store).unwrap()).unwrap();
        reset();
        let rejected:bool=ctx.eval(r#"
          let result=false;
          try { large.readBatch(Array.from({length:25},()=>({object:'fixture:0',component:'instance:state',pointer:''}))); }
          catch(e) {result=e.code==='SDK_BATCH_RESULT_LIMIT' && e.operation===24 && e.objectId==='fixture:0' && e.componentId==='instance:state';}
          result;
        "#).unwrap();
        assert!(rejected);assert_eq!(calls(),0);
    });
}
