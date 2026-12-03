use ai_game_world::native_components::*;
use serde_json::Value;
use serde_json::json;
use std::cell::RefCell;
use std::collections::BTreeMap;
use std::collections::BTreeSet;
use std::rc::Rc;

#[derive(Debug)]
struct Validator;
impl ComponentValidator for Validator {
    fn schema_revision(&self) -> &str {
        "access-work-test/1"
    }
    fn validate(&self, _: &ComponentKey, _: &Value) -> Result<(), String> {
        Ok(())
    }
}
fn key() -> ComponentKey {
    ComponentKey {
        object: "fixture:actor".into(),
        component: "fixture:state".into(),
    }
}
fn world() -> ResidentComponents<Validator> {
    ResidentComponents::open(vec![(key(), json!({"n":0}))], Validator).unwrap()
}

#[test]
fn binding_entries_count_rejections_reentrancy_and_survive_rollback() {
    let store = Rc::new(RefCell::new(world()));
    let zero = store.borrow().sdk_access_work();
    store.borrow_mut().begin_tick(0).unwrap();
    store.borrow_mut().begin_system([key()].into()).unwrap();
    let runtime = ai_game_script_quickjs::rquickjs::Runtime::new().unwrap();
    let context = ai_game_script_quickjs::rquickjs::Context::full(&runtime).unwrap();
    context.with(|ctx| {
        ctx.globals()
            .set(
                "sdk",
                ai_game_script_quickjs::world_bindings::binding::component_sdk(
                    ctx.clone(),
                    Rc::clone(&store),
                )
                .unwrap(),
            )
            .unwrap();
        assert_eq!(store.borrow().sdk_access_work(), zero);
        assert!(
            ctx.eval::<bool, _>(
                r#"
            const args = ['fixture:actor', 'fixture:state'];
            function assert(v) { if (!v) throw Error('assert'); }
            function reject(fn, code) {
                try { fn(); } catch (e) { if (code) assert(e.code === code); return; }
                throw Error('missing rejection');
            }
            // ABI argument-count rejection happens before binding entry.
            reject(() => sdk.readField());
            const v = sdk.readView(...args);
            assert(v.read('/n') === 0);
            assert(sdk.readField(...args, '/n') === 0);
            reject(() => sdk.readField(...args, '/missing'), 'SDK_FIELD_MISSING');
            sdk.writeField(...args, '/n', 1);
            reject(() => sdk.writeField('fixture:denied', args[1], '/n', 9), 'SDK_WRITE_DENIED');
            reject(() => v.read('/n'), 'SDK_VIEW_EXPIRED');
            const entry = {object: args[0], component: args[1], pointer: '/n'};
            assert(sdk.readBatch([entry, entry]).length === 2);
            sdk.writeBatch([{...entry, value:2}, {...entry, value:3}]);
            sdk.readBatch([]); sdk.writeBatch([]);
            reject(() => sdk.readBatch({}), 'SDK_BATCH_INVALID');
            reject(() => sdk.writeBatch({}), 'SDK_BATCH_INVALID');
            sdk.writeField(...args, '', {get n() {return sdk.readField(...args, '/n') + 1;}});
            assert(sdk.readBatch([{get object() {
                sdk.writeField(...args, '/n', 5); return args[0];
            }, component:args[1], pointer:'/n'}])[0] === 5);
            assert(!('sdk_access_work' in sdk));
            true;
        "#
            )
            .unwrap()
        );
        let counted = store.borrow().sdk_access_work();
        assert_eq!(
            (
                counted.read_field,
                counted.write_field,
                counted.read_batch,
                counted.write_batch,
                counted.read_view,
                counted.view_read
            ),
            (3, 4, 4, 3, 1, 2)
        );
        // Direct host reads do not pretend to be guest calls.
        assert_eq!(
            store.borrow().read_field_ref(&key(), "/n").unwrap(),
            &json!(5)
        );
        assert_eq!(store.borrow().sdk_access_work(), counted);
        store.borrow_mut().end_system().unwrap();
        assert!(
            ctx.eval::<bool, _>(
                r#"
            for (const call of [() => sdk.readField(...args, '/n'),
                () => sdk.writeField(...args, '/n', 1), () => sdk.readBatch([]),
                () => sdk.writeBatch([]), () => sdk.readView(...args), () => v.read('/n')])
                reject(call, 'SDK_VIEW_EXPIRED');
            true;
        "#
            )
            .unwrap()
        );
    });
    let counted = store.borrow().sdk_access_work();
    assert_eq!(
        (
            counted.read_field,
            counted.write_field,
            counted.read_batch,
            counted.write_batch,
            counted.read_view,
            counted.view_read
        ),
        (4, 5, 5, 4, 2, 3)
    );
    store.borrow_mut().rollback_tick().unwrap();
    assert_eq!(store.borrow().snapshot(), vec![(key(), json!({"n":0}))]);
    assert_eq!(store.borrow().sdk_access_work(), counted);
    // Exercise the production candidate reconstruction used by checkpoint restore.
    let saved = crate::native_execution::NativeCheckpoint {
        dormant_prefabs: None,
        scene_instances: None,
        persistence_regions: None,
        version: 3,
        execution_revision: "test".into(),
        tick: 0,
        object_metadata: None,
        objects: store.borrow().objects(),
        components: store.borrow().typed_snapshot(),
        state: crate::native_execution::StateSnapshot {
            game_pause: None,
            behavior: None,
            persistence: None,
            inputs: BTreeMap::new(),
            random: 1,
            systems: BTreeMap::new(),
            pending_events: Vec::new(),
        },
    };
    let restored = store
        .borrow()
        .restore_candidate(&saved, &BTreeSet::new())
        .unwrap();
    assert_eq!(restored.sdk_access_work(), zero);
    assert_eq!(restored.snapshot(), store.borrow().snapshot());
    assert!(
        !serde_json::to_value(saved)
            .unwrap()
            .as_object()
            .unwrap()
            .contains_key("sdk_access_work")
    );
    store.borrow_mut().close();
    assert_eq!(store.borrow().sdk_access_work(), counted);
    assert_eq!(world().sdk_access_work(), zero);
}
