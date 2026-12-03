use crate::native_components::ComponentData;
use crate::native_components::*;
use serde_json::{Value, json};
use std::collections::BTreeSet;
use std::{cell::RefCell, rc::Rc};

#[derive(Debug)]
struct Schema;
impl ComponentValidator for Schema {
    fn schema_revision(&self) -> &str {
        "query-test/1"
    }
    fn validate(&self, _: &ComponentKey, _: &Value) -> Result<(), String> {
        Ok(())
    }
    fn validate_typed(&self, _: &ComponentKey, _: Option<&str>, _: &Value) -> Result<(), String> {
        Ok(())
    }
}
fn key(i: usize) -> ComponentKey {
    ComponentKey {
        object: format!("obj:o{i:04}"),
        component: "instance:n".into(),
    }
}
fn data(kind: &str) -> ComponentData {
    ComponentData {
        enabled: true,
        component_type: Some(kind.into()),
        value: json!({"n":0}),
    }
}
fn world() -> ResidentComponents<Schema> {
    ResidentComponents::open_typed(
        (0..2048).map(|i| key(i).object).collect(),
        (0..2048)
            .map(|i| {
                (
                    key(i),
                    data(if i % 400 == 0 && i < 2000 {
                        "type:rare"
                    } else {
                        "type:common"
                    }),
                )
            })
            .collect(),
        Schema,
    )
    .unwrap()
}
fn begin(w: &mut ResidentComponents<Schema>) {
    w.begin_system_access(Rc::new(BTreeSet::new()), Some("obj".into()))
        .unwrap();
}

#[test]
fn typed_query_binding_rejects_bad_arguments_and_stale_scope() {
    let mut w = world();
    w.begin_tick(0).unwrap();
    begin(&mut w);
    let w = Rc::new(RefCell::new(w));
    let runtime = ai_game_script_quickjs::rquickjs::Runtime::new().unwrap();
    let context = ai_game_script_quickjs::rquickjs::Context::full(&runtime).unwrap();
    context.with(|ctx| {
        ctx.globals().set("sdk",ai_game_script_quickjs::world_bindings::binding::component_sdk(ctx.clone(),Rc::clone(&w)).unwrap()).unwrap();
        ctx.eval::<(),_>(r#"
          JSON.parse=JSON.stringify=()=>{throw Error('JSON text forbidden');};
          function reject(fn,code){try{fn()}catch(e){if(e.code===code)return;throw e}throw Error('accepted');}
          const p=sdk.queryComponents('type:rare');if(p.keys.length!==5||p.next!==null)throw Error('page');
          p.keys[0].object='obj:bad';if(sdk.queryComponents('type:rare',null,1).keys[0].object!=='obj:o0000')throw Error('alias');
          for(const limit of [0,257,-1,1.5,null,true,'2',Infinity,NaN])reject(()=>sdk.queryComponents('type:rare',null,limit),'SDK_QUERY_LIMIT');
          for(const cursor of [{},[],1,{object:'obj:o0000',component:'instance:n',extra:true}])reject(()=>sdk.queryComponents('type:rare',cursor),'SDK_QUERY_CURSOR_INVALID');
          reject(()=>sdk.queryComponents('invalid'),'SDK_ID_INVALID');
          reject(()=>sdk.queryComponents('type:rare',{object:'invalid',component:'instance:n'}),'SDK_ID_INVALID');
        "#).unwrap();
        w.borrow_mut().end_system().unwrap();
        ctx.eval::<(),_>(r#"reject(()=>sdk.queryComponents('type:rare'),'SDK_VIEW_EXPIRED');"#).unwrap();
    });
}
