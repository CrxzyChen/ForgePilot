use ai_game_world::native_components::*;
use serde_json::Value;
use serde_json::json;
use std::collections::BTreeSet;

#[test]
fn quickjs_batches_are_ordered_atomic_isolated_and_scope_bound() {
    use std::{cell::RefCell, rc::Rc};
    let mut store = world();
    start(&mut store);
    let store = Rc::new(RefCell::new(store));
    let runtime = ai_game_script_quickjs::rquickjs::Runtime::new().unwrap();
    let context = ai_game_script_quickjs::rquickjs::Context::full(&runtime).unwrap();
    context.with(|ctx| {
        ctx.globals().set("sdk", ai_game_script_quickjs::world_bindings::binding::component_sdk(ctx.clone(), Rc::clone(&store)).unwrap()).unwrap();
        let passed: bool = ctx.eval(r#"
            JSON.parse = JSON.stringify = () => {throw Error('JSON text forbidden');};
            function entry(i, pointer = '/n') {return {object:'fixture:'+i, component:'fixture:counter', pointer};}
            function assert(x) {if(!x)throw Error('assertion');}
            function rejects(fn, code, operation) {
                try {fn();} catch(e) {assert(e.code===code);if(operation!==undefined)assert(e.operation===operation);return e;}
                throw Error('expected rejection');
            }
            const view = sdk.readView('fixture:0','fixture:counter');
            let error = rejects(()=>sdk.writeBatch([{...entry(0),value:5},{...entry(2),value:6}]),'SDK_WRITE_DENIED',1);
            assert(error.objectId==='fixture:2' && error.componentId==='fixture:counter');
            rejects(()=>sdk.writeBatch([{...entry(0),value:5},{...entry(1),value:-1}]),'SDK_SCHEMA_INVALID',1);
            rejects(()=>sdk.writeBatch([{...entry(0),value:5},{...entry(1,'/missing'),value:1}]),'SDK_FIELD_MISSING',1);
            assert(view.read('/n')===0);
            sdk.writeBatch([{...entry(0),value:5},{...entry(1),value:8},{...entry(0),value:7}]);
            rejects(()=>view.read('/n'),'SDK_VIEW_EXPIRED');
            const copied = sdk.readBatch([entry(1,''),entry(0,''),entry(1,'')]);
            assert(copied[0].n===8 && copied[1].n===7 && copied[2].n===8);
            copied[0].nested.value=99;
            assert(copied[2].nested.value===2 && sdk.readBatch([entry(1,'/nested/value')])[0]===2);
            rejects(()=>sdk.readBatch([entry(0),entry(999)]),'SDK_COMPONENT_MISSING',1);
            for(const name of ['readBatch','writeBatch']) {
                rejects(()=>sdk[name](Array(257).fill(entry(0))),'SDK_BATCH_LIMIT');
                rejects(()=>sdk[name]({}),'SDK_BATCH_INVALID');
                rejects(()=>sdk[name]([{...entry(0),extra:true}]),'SDK_BATCH_INVALID',0);
            }
            sdk.writeBatch([]); assert(sdk.readBatch([]).length===0);
            rejects(()=>sdk.writeBatch([{...entry(0),value:'x'.repeat(20000)}]),'SDK_VALUE_LIMIT');
            rejects(()=>sdk.readBatch(Array(64).fill(entry(0,'x'.repeat(1024)))),'SDK_VALUE_LIMIT');
            assert(sdk.readBatch([entry(0)])[0]===7);
            const getter = {get object(){sdk.writeField('fixture:0','fixture:counter','/n',9);return 'fixture:0';},component:'fixture:counter',pointer:'/n'};
            assert(sdk.readBatch([getter])[0]===9);
            true;
        "#).unwrap();
        assert!(passed);
        store.borrow_mut().end_system().unwrap();
        assert!(ctx.eval::<bool, _>(r#"
            rejects(()=>sdk.readBatch([]),'SDK_VIEW_EXPIRED');
            rejects(()=>sdk.writeBatch([]),'SDK_VIEW_EXPIRED'); true;
        "#).unwrap());
    });
    store.borrow_mut().rollback_tick().unwrap();
    start(&mut store.borrow_mut());
    assert_eq!(read(&store.borrow(), 0), 0);
    assert_eq!(read(&store.borrow(), 1), 0);
}

#[test]
fn quickjs_batch_result_budget_is_enforced_before_returning_values() {
    use std::{cell::RefCell, rc::Rc};
    #[derive(Debug)]
    struct Data;
    impl ComponentValidator for Data {
        fn schema_revision(&self) -> &str {
            "batch-data-v1"
        }
        fn validate(&self, _: &ComponentKey, _: &Value) -> Result<(), String> {
            Ok(())
        }
    }
    let mut store =
        ResidentComponents::open(vec![(key(0), json!({"text":"x".repeat(8000)}))], Data).unwrap();
    store.begin_tick(0).unwrap();
    store.begin_system(BTreeSet::new()).unwrap();
    let runtime = ai_game_script_quickjs::rquickjs::Runtime::new().unwrap();
    let context = ai_game_script_quickjs::rquickjs::Context::full(&runtime).unwrap();
    context.with(|ctx| {
        ctx.globals().set("sdk",ai_game_script_quickjs::world_bindings::binding::component_sdk(ctx.clone(),Rc::new(RefCell::new(store))).unwrap()).unwrap();
        assert!(ctx.eval::<bool,_>(r#"
            const entry = {object:'fixture:0',component:'fixture:counter',pointer:'/text'};
            let caught=false;
            try {sdk.readBatch(Array(22).fill(entry));}
            catch(e){caught=e.code==='SDK_BATCH_RESULT_LIMIT' && e.operation===21 && e.objectId==='fixture:0';}
            caught && sdk.readBatch(Array(21).fill(entry)).every(value=>value.length===8000);
        "#).unwrap());
    });
}

#[derive(Debug)]
struct CounterSchema;
impl ComponentValidator for CounterSchema {
    fn schema_revision(&self) -> &str {
        "counter-v1"
    }
    fn validate(&self, _key: &ComponentKey, value: &Value) -> Result<(), String> {
        if value
            .get("n")
            .and_then(Value::as_u64)
            .is_some_and(|n| n <= 100)
            && value
                .pointer("/nested/value")
                .and_then(Value::as_i64)
                .is_some()
            && value.as_object().is_some_and(|v| v.len() == 2)
        {
            Ok(())
        } else {
            Err("Expected n in 0..=100 and nested integer value".into())
        }
    }
}
fn key(index: usize) -> ComponentKey {
    ComponentKey {
        object: format!("fixture:{index}"),
        component: "fixture:counter".into(),
    }
}
fn world() -> ResidentComponents<CounterSchema> {
    ResidentComponents::open(
        (0..512)
            .map(|n| (key(n), json!({"n":0,"nested":{"value":2}})))
            .collect(),
        CounterSchema,
    )
    .unwrap()
}
fn start(world: &mut ResidentComponents<CounterSchema>) {
    world.begin_tick(world.tick()).unwrap();
    world.begin_system([key(0), key(1)].into()).unwrap();
}

fn read(world: &ResidentComponents<CounterSchema>, index: usize) -> Value {
    world.read(&world.view(&key(index)).unwrap(), "/n").unwrap()
}

#[test]
fn quickjs_reads_and_writes_native_values_with_json_functions_disabled() {
    use std::{cell::RefCell, rc::Rc};
    let mut store = world();
    start(&mut store);
    let store = Rc::new(RefCell::new(store));
    let runtime = ai_game_script_quickjs::rquickjs::Runtime::new().unwrap();
    runtime.set_memory_limit(16 * 1024 * 1024);
    let context = ai_game_script_quickjs::rquickjs::Context::full(&runtime).unwrap();
    context.with(|ctx| {
        ctx.globals()
            .set(
                "sdk",
                ai_game_script_quickjs::world_bindings::binding::component_sdk(ctx.clone(), Rc::clone(&store)).unwrap(),
            )
            .unwrap();
        let result: bool = ctx
            .eval(
                r#"
            JSON.parse = JSON.stringify = () => { throw Error('JSON conversion forbidden'); };
            const old = sdk.readView('fixture:0', 'fixture:counter');
            sdk.writeField('fixture:0', 'fixture:counter', '/n', 1);
            let expired = false;
            try { old.read('/n'); } catch(e) { expired = e.code === 'SDK_VIEW_EXPIRED'; }
            const copy = sdk.readField('fixture:0', 'fixture:counter', '');
            copy.n = 99;
            copy.nested.value = 99;
            const current = sdk.readView('fixture:0', 'fixture:counter');
            const viewCopy = current.read('');
            viewCopy.nested.value = 77;
            expired && sdk.readField('fixture:0', 'fixture:counter', '/n') === 1
                && current.read('/nested/value') === 2
                && sdk.readField('fixture:0', 'fixture:counter', '/nested/value') === 2;
        "#,
            )
            .unwrap();
        assert!(result);
        let rejected: bool = ctx
            .eval(
                r#"
            let codes = [];
            for (const value of [NaN, Infinity, 9007199254740992]) {
                try { sdk.writeField('fixture:0', 'fixture:counter', '/n', value); }
                catch(e) { codes.push(e.code); }
            }
            codes.length === 3 && codes.every(c => c === 'SDK_NUMBER_INVALID');
        "#,
            )
            .unwrap();
        assert!(rejected);
        let bounded: bool = ctx.eval(r#"
            const cyclic = {}; cyclic.self = cyclic;
            const amplified = Object.fromEntries(Array.from({length: 100}, (_, i) => [String(i), 'x'.repeat(1000)]));
            let boundedCount = 0;
            for (const value of [cyclic, amplified]) {
                try { sdk.writeField('fixture:0', 'fixture:counter', '', value); }
                catch(e) { if (e.code === 'SDK_VALUE_LIMIT') boundedCount++; }
            }
            boundedCount === 2 && sdk.readField('fixture:0', 'fixture:counter', '/n') === 1;
        "#).unwrap();
        assert!(bounded);
        let errors: Vec<String> = ctx.eval(r#"
            [
                () => sdk.readField('fixture:missing','fixture:counter','x'.repeat(4097)),
                () => sdk.readField('fixture:0','fixture:counter','x'.repeat(4097)),
                () => sdk.readField('fixture:0','fixture:counter','/absent'),
                () => sdk.readBatch([{object:'fixture:missing',component:'fixture:counter',pointer:'x'.repeat(4097)}]),
                () => sdk.readBatch([{object:'fixture:0',component:'fixture:counter',pointer:'x'.repeat(4097)}]),
                () => sdk.readBatch([{object:'fixture:0',component:'fixture:counter',pointer:'/absent'}]),
            ].map(call => {try {call();return 'unexpected success';}catch(e){return e.code;}});
        "#).unwrap();
        assert_eq!(errors, ["SDK_COMPONENT_MISSING", "SDK_VALUE_LIMIT", "SDK_FIELD_MISSING",
            "SDK_COMPONENT_MISSING", "SDK_VALUE_LIMIT", "SDK_FIELD_MISSING"]);
        store.borrow_mut().end_system().unwrap();
        assert!(ctx.eval::<bool, _>(r#"
            [() => sdk.readField('fixture:0','fixture:counter','/n'),
             () => sdk.readBatch([{object:'fixture:0',component:'fixture:counter',pointer:'/n'}])]
             .every(call => {try{call();return false;}catch(e){return e.code==='SDK_VIEW_EXPIRED';}});
        "#).unwrap());
        let expired: bool = ctx
            .eval("try { old.read('/n'); false; } catch(e) { e.code === 'SDK_VIEW_EXPIRED'; }")
            .unwrap();
        assert!(expired);
    });
    assert_eq!(store.borrow_mut().commit_tick().unwrap(), vec![key(0)]);
}

#[test]
fn quickjs_copy_does_not_invoke_polluted_prototype_setters() {
    use std::{cell::RefCell, rc::Rc};
    #[derive(Debug)]
    struct AllowData;
    impl ComponentValidator for AllowData {
        fn schema_revision(&self) -> &str {
            "allow-data-v1"
        }
        fn validate(&self, _: &ComponentKey, _: &Value) -> Result<(), String> {
            Ok(())
        }
    }
    let mut store = ResidentComponents::open(
        vec![(key(0), json!({"array":[1,2],"__proto__":{"x":1}}))],
        AllowData,
    )
    .unwrap();
    store.begin_tick(0).unwrap();
    store.begin_system(BTreeSet::new()).unwrap();
    let runtime = ai_game_script_quickjs::rquickjs::Runtime::new().unwrap();
    let context = ai_game_script_quickjs::rquickjs::Context::full(&runtime).unwrap();
    context.with(|ctx| {
        ctx.globals().set("sdk", ai_game_script_quickjs::world_bindings::binding::component_sdk(ctx.clone(), Rc::new(RefCell::new(store))).unwrap()).unwrap();
        let result: bool = ctx.eval(r#"
            Object.defineProperty(Array.prototype, '0', {set() { throw Error('setter invoked'); }});
            Object.defineProperty(Error.prototype, 'code', {set() { throw Error('setter invoked'); }});
            const data = sdk.readField('fixture:0', 'fixture:counter', '');
            let rejected = false;
            try { sdk.writeField('fixture:0', 'fixture:counter', '/array', []); }
            catch(e) { rejected = e.code === 'SDK_WRITE_DENIED'; }
            data.array[0] === 1 && data.__proto__.x === 1 && Object.getPrototypeOf(data) === null && rejected;
        "#).unwrap();
        assert!(result);
    });
}

#[test]
fn component_enabled_binding_is_strict_and_scope_bound() {
    use std::{cell::RefCell, rc::Rc};
    let mut store = world();
    start(&mut store);
    let store = Rc::new(RefCell::new(store));
    let runtime = ai_game_script_quickjs::rquickjs::Runtime::new().unwrap();
    let context = ai_game_script_quickjs::rquickjs::Context::full(&runtime).unwrap();
    context.with(|ctx| {
        ctx.globals().set("sdk", ai_game_script_quickjs::world_bindings::binding::component_sdk(ctx.clone(), Rc::clone(&store)).unwrap()).unwrap();
        ctx.eval::<(), _>(r#"
          function reject(fn,code){try{fn()}catch(e){if(e.code===code)return;throw e}throw Error('not rejected');}
          const view=sdk.readView('fixture:0','fixture:counter');
          for(const v of [0,1,null,undefined,'false',{},[]])reject(()=>sdk.setComponentEnabled('fixture:0','fixture:counter',v),'SDK_COMPONENT_STATE_INVALID');
          sdk.setComponentEnabled('fixture:0','fixture:counter',false);
          if(sdk.readComponentEnabled('fixture:0','fixture:counter')!==false)throw Error('flag');
          if(sdk.readField('fixture:0','fixture:counter','/n')!==0)throw Error('data remains readable');
          reject(()=>view.read('/n'),'SDK_VIEW_EXPIRED');
        "#).unwrap();
        store.borrow_mut().end_system().unwrap();
        ctx.eval::<(), _>(r#"reject(()=>sdk.readComponentEnabled('fixture:0','fixture:counter'),'SDK_VIEW_EXPIRED');reject(()=>sdk.setComponentEnabled('fixture:0','fixture:counter',true),'SDK_VIEW_EXPIRED');"#).unwrap();
    });
    store.borrow_mut().rollback_tick().unwrap();
    assert!(store.borrow().typed_snapshot()[0].1.enabled);
}
