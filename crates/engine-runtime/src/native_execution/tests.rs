use super::*;
use ai_game_script_quickjs::module_loader as modules;
use ai_game_script_quickjs::rquickjs::FromJs;
use ai_game_script_quickjs::rquickjs::Value as JsValue;
use ai_game_script_quickjs::rquickjs::{Context, Function, Persistent, Runtime};
use serde_json::json;

#[derive(Debug)]
struct Schema;
impl ComponentValidator for Schema {
    fn schema_revision(&self) -> &str {
        "fixture-n-u64-v1"
    }
    fn validate(&self, _: &ComponentKey, value: &Value) -> Result<(), String> {
        if value.get("n").and_then(Value::as_u64).is_some() {
            Ok(())
        } else {
            Err("integer n required".into())
        }
    }
}
fn key() -> ComponentKey {
    ComponentKey {
        object: "fixture:object".into(),
        component: "fixture:counter".into(),
    }
}

fn checkpoint_program() -> (Vec<NativeModule>, Vec<NativeSystem>) {
    (vec![NativeModule {
        id: "fixture:module".into(), source: "scripts/main.ts".into(),
        code: r"module.exports.update={
            onEvent(event,ctx){ctx.writeField('fixture:object','fixture:counter','/n',event.payload.n);},
            onFixedUpdate(ctx){
                if(ctx.tick===0)ctx.spawn('fixture:empty',{});
                ctx.setState((ctx.getState()||0)+1);
                ctx.emit('fixture:event',{n:ctx.randomU32()});
            }
        };".into(),
    }], vec![NativeSystem {
        id: "fixture:first".into(), module: "fixture:module".into(), export: "update".into(),
        writable: Rc::new([key()].into()), object_namespace: Some("fixture".into()),
    }])
}

fn checkpoint_host() -> NativeExecution<Schema> {
    let (modules, systems) = checkpoint_program();
    NativeExecution::open_seeded(
        ResidentComponents::open(vec![(key(), json!({"n":0}))], Schema).unwrap(),
        modules,
        systems,
        Duration::from_millis(100),
        7,
    )
    .unwrap()
}

#[test]
fn execution_observation_preserves_receipts_and_terminal_cancellation() {
    let mut reference=checkpoint_host();let mut observed=checkpoint_host();
    for tick in 0..8 {
        let mut phases=Vec::new();
        let actual=observed.step_with_persistence_input_observed(tick,vec![],vec![],|phase|phases.push(phase)).unwrap();
        assert_eq!(actual,reference.step(tick).unwrap());
        assert_eq!(observed.checkpoint(),reference.checkpoint());
        assert!(phases.contains(&"commitProjection"));
        let mut scopes = Vec::new();
        for phase in &phases {
            if let Some(name) = phase.strip_prefix('+') { scopes.push(name); }
            if let Some(name) = phase.strip_prefix('-') { assert_eq!(scopes.pop(), Some(name)); }
        }
        assert!(scopes.is_empty());
        assert_eq!(phases.iter().filter(|p| **p == "+controlSdkBind").count(), if tick == 0 { 1 } else { 2 });
        assert!(phases.contains(&"+controlUpdateCallback"));
        assert_eq!(phases.into_iter().filter(|p|p.starts_with("runtime")).collect::<Vec<_>>(),vec!["runtimeBegin","runtimeAdmission","runtimeControl","runtimeAudio","runtimeAnimation","runtimeTerrain","runtimeNavigation","runtimePhysics","runtimeValidation","runtimeCommit"]);
    }
    let before=observed.checkpoint();observed.cancellation_handle().cancel();
    let mut phases=Vec::new();
    assert_eq!(observed.step_with_persistence_input_observed(8,vec![],vec![],|phase|phases.push(phase)).unwrap_err().code,"SDK_EXECUTION_CANCELLED");
    assert_eq!(phases,vec!["runtimeBegin"]);assert_eq!(observed.checkpoint(),before);
    assert_eq!(observed.step(8).unwrap_err().code,"SDK_SESSION_FAILED");

    let (mut modules, systems) = checkpoint_program();
    modules[0].code = "module.exports.update={onFixedUpdate(c){c.setState(17);throw Error('fixture');}};".into();
    let mut failing = NativeExecution::open_seeded(
        ResidentComponents::open(vec![(key(), json!({"n":0}))], Schema).unwrap(),
        modules, systems, Duration::from_millis(100), 7,
    ).unwrap();
    let before = failing.state_snapshot();
    let mut phases = Vec::new();
    assert_eq!(failing.step_with_persistence_input_observed(0, vec![], vec![], |p| phases.push(p)).unwrap_err().code, "SDK_SYSTEM_FAILED");
    let mut scopes = Vec::new();
    for phase in phases {
        if let Some(name) = phase.strip_prefix('+') { scopes.push(name); }
        if let Some(name) = phase.strip_prefix('-') { assert_eq!(scopes.pop(), Some(name)); }
    }
    assert!(scopes.is_empty());
    assert_eq!(failing.state_snapshot(), before);
    assert_eq!(failing.step(0).unwrap_err().code, "SDK_SESSION_FAILED");
}

#[test]
fn rollback_failure_still_terminates_the_execution() {
    let mut execution = checkpoint_host();
    let before = execution.state_snapshot();
    execution.state.borrow_mut().begin(vec![]);
    // Fault injection: no active world transaction is available to restore.
    // The rollback error must not leave the execution eligible for reuse.
    assert!(execution.finish_tick(Err(failure("SDK_SYSTEM_FAILED", "rollback fault")), &mut |_| {}).is_err());
    assert_eq!(execution.state_snapshot(), before);
    assert_eq!(execution.step(0).unwrap_err().code, "SDK_SESSION_FAILED");
}

#[test]
fn engine_cancellation_interrupts_guest_and_rolls_back_entire_tick() {
    let (ready_tx, ready_rx) = std::sync::mpsc::sync_channel(1);
    let (entered_tx, entered_rx) = std::sync::mpsc::sync_channel(1);
    let worker = std::thread::spawn(move || {
        #[derive(Debug)]
        struct SignalSchema(std::sync::mpsc::SyncSender<()>);
        impl ComponentValidator for SignalSchema {
            fn schema_revision(&self) -> &str {
                "fixture-n-u64-v1"
            }
            fn validate(&self, key: &ComponentKey, value: &Value) -> Result<(), String> {
                Schema.validate(key, value)?;
                if value["n"] == 100 {
                    self.0.send(()).unwrap();
                }
                Ok(())
            }
        }
        let (mut modules, systems) = checkpoint_program();
        modules[0].code = r"module.exports.update={onFixedUpdate(ctx){
            ctx.writeField('fixture:object','fixture:counter','/n',99);
            ctx.spawn('fixture:temporary',{});
            ctx.setState(123);ctx.randomU32();ctx.emit('fixture:event',{n:99});
            ctx.writeField('fixture:object','fixture:counter','/n',100);while(true){}
        }};"
        .into();
        let mut host = NativeExecution::open_seeded(
            ResidentComponents::open(vec![(key(), json!({"n":0}))], SignalSchema(entered_tx))
                .unwrap(),
            modules,
            systems,
            Duration::from_secs(25),
            7,
        )
        .unwrap();
        // Validator synchronization proves the prior guest writes have executed;
        // no test hook is added to the frozen guest globals or production SDK.
        let before = host.checkpoint();
        ready_tx.send(host.cancellation_handle()).unwrap();
        let error = host.step(0).unwrap_err();
        assert_eq!(error.code, "SDK_EXECUTION_CANCELLED");
        assert_eq!(error.system.as_deref(), Some("fixture:first"));
        assert_eq!(host.checkpoint(), before);
        assert_eq!(host.step(0).unwrap_err().code, "SDK_SESSION_FAILED");
    });
    let cancellation = ready_rx.recv_timeout(Duration::from_secs(5)).unwrap();
    entered_rx.recv_timeout(Duration::from_secs(5)).unwrap();
    let started = Instant::now();
    cancellation.cancel();
    cancellation.cancel();
    worker.join().unwrap();
    assert!(started.elapsed() < Duration::from_secs(1));
}

#[test]
fn engine_cancellation_before_tick_does_not_mutate_world_or_new_execution() {
    let mut host = checkpoint_host();
    let saved = host.checkpoint();
    let cancellation = host.cancellation_handle();
    cancellation.cancel();
    assert_eq!(host.step(0).unwrap_err().code, "SDK_EXECUTION_CANCELLED");
    assert_eq!(host.checkpoint(), saved);
    let mut fresh = checkpoint_host();
    assert!(!fresh.cancellation_handle().is_cancelled());
    fresh.step(0).unwrap();
    assert_eq!(fresh.tick(), 1);
}

#[test]
fn native_checkpoint_resume_preserves_events_rng_empty_objects_and_state() {
    let mut original = checkpoint_host();
    for tick in 0..4 {
        original
            .step_with_input(
                tick,
                if tick == 0 {
                    vec![InputAction {
                        action: "input:held".into(),
                        phase: InputPhase::Pressed,
                        value: json!(true),
                    }]
                } else {
                    vec![]
                },
            )
            .unwrap();
    }
    let checkpoint: NativeCheckpoint =
        serde_json::from_slice(&serde_json::to_vec(&original.checkpoint()).unwrap()).unwrap();
    assert!(checkpoint.objects.contains(&"fixture:empty".into()));
    assert_eq!(checkpoint.state.pending_events.len(), 1);
    let (modules, systems) = checkpoint_program();
    let mut resumed = NativeExecution::open_checkpoint(
        checkpoint,
        Schema,
        modules,
        systems,
        Duration::from_millis(100),
    )
    .unwrap();
    assert_eq!(original.sdk_access_work().write_field, 3);
    assert_eq!(resumed.sdk_access_work().write_field, 0);
    for tick in 4..24 {
        assert_eq!(original.step(tick).unwrap(), resumed.step(tick).unwrap());
    }
    assert_eq!(original.checkpoint(), resumed.checkpoint());
    assert_eq!(resumed.work().module_compilations, 1);
    assert_eq!(original.sdk_access_work().write_field, 23);
    assert_eq!(resumed.sdk_access_work().write_field, 20);
}

#[test]
fn native_checkpoint_rejects_invalid_data_without_replacing_live_session() {
    let mut live = checkpoint_host();
    live.step(0).unwrap();
    let saved = live.checkpoint();
    for case in 0..8 {
        let mut bad = saved.clone();
        match case {
            0 => bad.version += 1,
            1 => bad.execution_revision.push('0'),
            2 => bad.components[0].1.value = json!({"n":"invalid"}),
            3 => bad.objects.clear(),
            4 => {
                bad.state.systems.insert("fixture:unknown".into(), json!(1));
            }
            5 => bad.state.pending_events[0].source_system = "fixture:unknown".into(),
            6 => bad.state.pending_events = vec![bad.state.pending_events[0].clone(); 257],
            _ => bad.tick = u64::MAX,
        }
        let (modules, systems) = checkpoint_program();
        let candidate = NativeExecution::open_checkpoint(
            bad,
            Schema,
            modules,
            systems,
            Duration::from_millis(100),
        );
        assert!(candidate.is_err(), "case {case}");
        assert_eq!(live.checkpoint(), saved);
    }
    live.step(1).unwrap();
}

#[test]
fn native_checkpoint_identity_binds_code_schema_and_schedule() {
    let (mut modules, mut systems) = checkpoint_program();
    modules.push(NativeModule {
        id: "fixture:helper".into(),
        source: "scripts/helper.ts".into(),
        code: "module.exports=1;".into(),
    });
    systems.push(NativeSystem {
        id: "fixture:second".into(),
        module: systems[0].module.clone(),
        export: "update".into(),
        writable: Rc::new(BTreeSet::new()),
        object_namespace: None,
    });
    let revision = checkpoint::execution_revision("schema1", &modules, &systems).unwrap();
    modules.reverse();
    assert_eq!(
        revision,
        checkpoint::execution_revision("schema1", &modules, &systems).unwrap()
    );
    assert_ne!(
        revision,
        checkpoint::execution_revision("schema2", &modules, &systems).unwrap()
    );
    systems.reverse();
    assert_ne!(
        revision,
        checkpoint::execution_revision("schema1", &modules, &systems).unwrap()
    );
    systems.reverse();
    modules[0].code.push(' ');
    assert_ne!(
        revision,
        checkpoint::execution_revision("schema1", &modules, &systems).unwrap()
    );
    modules[0].code.pop();
    systems[0].object_namespace = None;
    assert_ne!(
        revision,
        checkpoint::execution_revision("schema1", &modules, &systems).unwrap()
    );
}
fn host(code: &str, second: Option<&str>) -> NativeExecution<Schema> {
    let world = ResidentComponents::open(vec![(key(), json!({"n":0}))], Schema).unwrap();
    let mut modules = vec![NativeModule {
        id: "fixture:module".into(),
        source: "scripts/main.ts".into(),
        code: code.into(),
    }];
    let mut systems = vec![NativeSystem {
        id: "fixture:first".into(),
        module: "fixture:module".into(),
        export: "update".into(),
        writable: Rc::new([key()].into()),
        object_namespace: None,
    }];
    if let Some(code) = second {
        modules.push(NativeModule {
            id: "fixture:second".into(),
            source: "scripts/second.ts".into(),
            code: code.into(),
        });
        systems.push(NativeSystem {
            id: "fixture:second".into(),
            module: "fixture:second".into(),
            export: "update".into(),
            writable: Rc::new([key()].into()),
            object_namespace: None,
        });
    }
    NativeExecution::open(world, modules, systems, Duration::from_millis(20)).unwrap()
}
const UPDATE: &str = r#"
let hidden = 0;
module.exports.update = { onFixedUpdate(sdk) {
  if (++hidden !== 1) throw Error('module local leaked');
  const n = sdk.readField('fixture:object','fixture:counter','/n');
  sdk.writeField('fixture:object','fixture:counter','/n',n+1);
}};
"#;

#[test]
fn native_receipts_reconstruct_world_and_state_including_empty_objects() {
    let mut host = host(
        r#"
        module.exports.update={onFixedUpdate(ctx){
            if(ctx.tick===0) {
                ctx.spawn('fixture:empty',{});
                ctx.spawn('fixture:new',{'fixture:counter':{n:4}});
                ctx.setState({count:1});
            } else if(ctx.tick===1) {
                ctx.destroy('fixture:empty');
                ctx.removeComponent('fixture:new','fixture:counter');
            } else {
                ctx.destroy('fixture:new');
                ctx.writeField('fixture:object','fixture:counter','/n',9);
            }
            ctx.randomU32();
            if(ctx.tick===0)ctx.emit('fixture:event',{n:1});
        }};
    "#,
        None,
    );
    host.control.definitions[0].object_namespace = Some("fixture".into());
    let mut components: BTreeMap<_, _> = host.snapshot().into_iter().collect();
    let mut objects: BTreeSet<_> = host.objects_snapshot().into_iter().collect();
    let mut state = host.state_snapshot();
    for tick in 0..3 {
        let receipt = host.step(tick).unwrap();
        let receipt: TickReceipt =
            serde_json::from_slice(&serde_json::to_vec(&receipt).unwrap()).unwrap();
        assert_eq!(receipt.world.tick, tick + 1);
        if tick == 0 {
            assert!(
                receipt
                    .world
                    .objects
                    .contains(&("fixture:empty".into(), true))
            );
        } else {
            assert!(receipt.state.systems.is_empty());
            assert!(receipt.state.pending_events.is_empty());
        }
        for (key, value) in receipt.world.components {
            if let Some(value) = value {
                components.insert(key, value);
            } else {
                components.remove(&key);
            }
        }
        for (id, present) in receipt.world.objects {
            if present {
                objects.insert(id);
            } else {
                objects.remove(&id);
            }
        }
        state.random = receipt.state.random;
        state.systems.extend(receipt.state.systems);
        state.pending_events = receipt.state.pending_events;
        assert_eq!(components, host.snapshot().into_iter().collect());
        assert_eq!(objects, host.objects_snapshot().into_iter().collect());
        assert_eq!(state, host.state_snapshot());
    }
}

#[test]
fn native_batch_execution_matches_scalar_and_rolls_back_failed_tick() {
    let code = r#"module.exports.update={onFixedUpdate(sdk){
        const field={object:'fixture:object',component:'fixture:counter',pointer:'/n'};
        const [n]=sdk.readBatch([field]);
        sdk.writeBatch([{...field,value:n+1}]);
    }};"#;
    let mut batch = host(code, None);
    let mut scalar = host(UPDATE, None);
    for tick in 0..24 {
        assert_eq!(batch.step(tick).unwrap(), scalar.step(tick).unwrap());
    }
    assert_eq!(batch.snapshot(), scalar.snapshot());
    assert_eq!(batch.work().module_compilations, 1);
    let counted = batch.sdk_access_work();
    assert_eq!(
        (
            counted.read_batch,
            counted.write_batch,
            counted.read_field,
            counted.write_field
        ),
        (24, 24, 0, 0)
    );
    let mut failed = host(
        code,
        Some("module.exports.update={onFixedUpdate(){throw Error('rollback')}};"),
    );
    assert!(failed.step(0).is_err());
    assert_eq!(failed.snapshot()[0].1["n"], 0);
    assert_eq!(failed.tick(), 0);
    assert_eq!(failed.sdk_access_work().read_batch, 1);
    assert_eq!(failed.sdk_access_work().write_batch, 1);
    let counted = failed.sdk_access_work();
    assert_eq!(failed.step(0).unwrap_err().code, "SDK_SESSION_FAILED");
    assert_eq!(failed.sdk_access_work(), counted);
}

#[test]
fn native_execution_caches_compilation_but_not_module_state() {
    let mut a = host(
        UPDATE,
        Some(
            r#"module.exports.update={onFixedUpdate(sdk){
        if(sdk.readField('fixture:object','fixture:counter','/n')!==sdk.tick+1) throw Error('write not visible');
    }};"#,
        ),
    );
    let mut b = host(UPDATE, None);
    for tick in 0..24 {
        a.step(tick).unwrap();
        b.step(tick).unwrap();
    }
    assert_eq!(a.snapshot(), b.snapshot());
    assert_eq!(a.snapshot()[0].1["n"], 24);
    assert_eq!(a.work().module_compilations, 2);
    assert_eq!(a.work().module_instantiations, 48);
    assert_eq!(a.work().system_calls, 48);
}

#[test]
fn native_execution_rolls_back_exception_and_deadline() {
    for (code, expected) in [
        (
            "module.exports.update={onFixedUpdate(){throw Error('fail')}};",
            "SDK_SYSTEM_FAILED",
        ),
        (
            "module.exports.update={onFixedUpdate(){while(true){}}};",
            "SDK_EXECUTION_TIMEOUT",
        ),
    ] {
        let mut host = host(UPDATE, Some(code));
        let original = host.snapshot();
        let error = host.step(0).unwrap_err();
        assert_eq!(error.code, expected);
        assert_eq!(error.system.as_deref(), Some("fixture:second"));
        assert_eq!(error.source.as_deref(), Some("scripts/second.ts"));
        assert_eq!(host.snapshot(), original);
        assert_eq!(host.tick(), 0);
        assert_eq!(host.step(0).unwrap_err().code, "SDK_SESSION_FAILED");
    }
}

#[test]
fn native_execution_locks_shared_globals_and_evaluators() {
    let mut host = host(
        r#"module.exports.update={onFixedUpdate(){
      if (typeof Date!=='undefined' || typeof eval!=='undefined' || typeof Function!=='undefined') throw Error('ambient API');
      if ((()=>{}).constructor || (async()=>{}).constructor || (function*(){}).constructor) throw Error('constructor escape');
      if (typeof process!=='undefined'||typeof fetch!=='undefined') throw Error('host API');
      let rejected=0;
      for (const attempt of [()=>{globalThis.leak=1},()=>{Array.prototype.leak=1},()=>{Math.random()},
        ()=>{Object.getPrototypeOf([][Symbol.iterator]()).leak=1},
        ()=>{Object.getPrototypeOf(new Map().entries()).leak=1},
        ()=>{(async()=>{})().constructor.leak=1}]) {
        try { attempt(); } catch(e) { rejected++; }
      }
      if(rejected!==6) throw Error('shared mutable state');
    }};"#,
        None,
    );
    for tick in 0..3 {
        host.step(tick).unwrap();
    }
}

#[test]
fn native_execution_rejects_async_and_imports_without_committing() {
    for code in [
        "module.exports.update={async onFixedUpdate(){}};",
        "module.exports.update={onFixedUpdate(){(async()=>{await 0})()}};",
        "require('node:fs');module.exports.update={onFixedUpdate(){}};",
    ] {
        let mut host = host(UPDATE, Some(code));
        let original = host.snapshot();
        assert!(host.step(0).is_err());
        assert_eq!(host.snapshot(), original);
        assert_eq!(host.tick(), 0);
    }
}

#[test]
fn native_execution_load_does_not_execute_source_and_rejects_missing_module() {
    let mut host = host("throw Error('module body executes only at Tick');", None);
    assert_eq!(host.work().module_instantiations, 0);
    assert!(host.step(0).is_err());
    let world = ResidentComponents::open(vec![(key(), json!({"n":0}))], Schema).unwrap();
    let error = NativeExecution::open(
        world,
        vec![],
        vec![NativeSystem {
            id: "fixture:bad".into(),
            module: "fixture:absent".into(),
            export: "update".into(),
            writable: Rc::new(BTreeSet::new()),
            object_namespace: None,
        }],
        Duration::from_secs(1),
    )
    .unwrap_err();
    assert_eq!(error.code, "SDK_SCHEDULE_INVALID");
}

#[test]
fn native_async_failure_reports_origin_before_later_system_and_drops_resolved_origins() {
    for (first, second, system, source) in [
        ("module.exports.update={onFixedUpdate(){(async()=>{await 0})()}};", UPDATE, "fixture:first", "scripts/main.ts"),
        ("module.exports.update={onFixedUpdate(){(async()=>{})()}};", "module.exports.update={onFixedUpdate(){(async()=>{await 0})()}};", "fixture:second", "scripts/second.ts"),
    ] {
        let mut execution = host(first, Some(second));
        let before = execution.checkpoint();
        let error = execution.step(0).unwrap_err();
        assert_eq!(error.code, "SDK_ASYNC_UNSUPPORTED");
        assert_eq!(error.system.as_deref(), Some(system));
        assert_eq!(error.source.as_deref(), Some(source));
        assert_eq!(execution.checkpoint(), before);
        assert_eq!(execution.tick(), 0);
        assert_eq!(execution.step(0).unwrap_err().code, "SDK_SESSION_FAILED");
    }
}

fn dependency_host(mut modules: Vec<NativeModule>, exports: &[&str]) -> NativeExecution<Schema> {
    // Registration order must not be an implicit dependency order.
    modules.reverse();
    let world = ResidentComponents::open(vec![(key(), json!({"n":0}))], Schema).unwrap();
    let systems = exports
        .iter()
        .map(|name| NativeSystem {
            id: format!("fixture:{name}"),
            module: "fixture:main".into(),
            export: (*name).into(),
            writable: Rc::new([key()].into()),
            object_namespace: None,
        })
        .collect();
    NativeExecution::open(world, modules, systems, Duration::from_secs(1)).unwrap()
}
fn module(id: &str, source: &str, code: &str) -> NativeModule {
    NativeModule {
        id: id.into(),
        source: source.into(),
        code: code.into(),
    }
}

#[test]
fn native_execution_resolves_local_graph_and_sdk_once_per_tick() {
    let mut host = dependency_host(
        vec![
            module(
                "fixture:main",
                "scripts/main.ts",
                r#"
            const sdk = require('@aigame/sdk');
            const a = require('./helpers/counter');
            const b = require('./helpers/counter/index.ts');
            if (a !== b) throw Error('duplicate dependency instance');
            module.exports.first = sdk.defineSystem({onFixedUpdate(ctx) {
                if(a.next()!==1) throw Error('state leaked across Tick');
                ctx.writeField('fixture:object','fixture:counter','/n',ctx.tick+1);
            }});
            module.exports.second = sdk.defineBehavior({onFixedUpdate(ctx) {
                if(b.next()!==2) throw Error('state not shared within Tick');
                if(ctx.readField('fixture:object','fixture:counter','/n')!==ctx.tick+1) throw Error('write not visible');
            }});
        "#,
            ),
            module(
                "fixture:counter",
                "scripts/helpers/counter/index.ts",
                "let n=0;const delta=require('../delta');module.exports={next(){n+=delta;return n}};",
            ),
            module(
                "fixture:delta",
                "scripts/helpers/delta.ts",
                "module.exports=1;",
            ),
        ],
        &["first", "second"],
    );
    for tick in 0..24 {
        host.step(tick).unwrap();
    }
    assert_eq!(host.snapshot()[0].1["n"], 24);
    assert_eq!(host.work().module_compilations, 3);
    assert_eq!(host.work().module_instantiations, 72);
    assert_eq!(host.work().system_calls, 48);
}

#[test]
fn native_execution_import_failures_roll_back_prior_system() {
    for (request, expected) in [
        ("./loop", "SDK_IMPORT_CYCLE"),
        ("../../outside", "SDK_IMPORT_UNAVAILABLE"),
        ("./missing", "SDK_IMPORT_UNAVAILABLE"),
        ("https://example.invalid/code", "SDK_IMPORT_UNAVAILABLE"),
        ("node:fs", "SDK_IMPORT_UNAVAILABLE"),
    ] {
        let code = format!(
            r#"
            module.exports.first={{onFixedUpdate(ctx){{ctx.writeField('fixture:object','fixture:counter','/n',1)}}}};
            module.exports.second={{onFixedUpdate(){{require('{request}')}}}};
        "#
        );
        // loop -> itself is a true initialization cycle; main already initialized.
        let mut host = dependency_host(
            vec![
                module("fixture:main", "scripts/main.ts", &code),
                module("fixture:loop", "scripts/loop.ts", "require('./loop');"),
            ],
            &["first", "second"],
        );
        let initial = host.snapshot();
        let error = host.step(0).unwrap_err();
        assert!(error.detail.contains(expected), "{error:?}");
        assert_eq!(host.snapshot(), initial);
        assert_eq!(host.tick(), 0);
    }
}

#[test]
fn native_execution_rejects_duplicate_and_noncanonical_sources() {
    for source in [
        "scripts/main.ts",
        "../escape.ts",
        "/absolute.ts",
        "scripts//bad.ts",
        "scripts/./bad.ts",
        "C:\\bad.ts",
    ] {
        let world = ResidentComponents::open(vec![(key(), json!({"n":0}))], Schema).unwrap();
        let result = NativeExecution::open(
            world,
            vec![
                module("fixture:a", "scripts/main.ts", ""),
                module("fixture:b", source, ""),
            ],
            vec![],
            Duration::from_secs(1),
        );
        assert_eq!(result.unwrap_err().code, "SDK_SCHEDULE_INVALID");
    }
}

#[test]
fn native_execution_compile_error_identifies_source_without_running_module() {
    let world = ResidentComponents::open(vec![(key(), json!({"n":0}))], Schema).unwrap();
    let error = NativeExecution::open(
        world,
        vec![module(
            "fixture:bad",
            "scripts/bad.ts",
            "module.exports = ;",
        )],
        vec![],
        Duration::from_secs(1),
    )
    .unwrap_err();
    assert_eq!(error.code, "SDK_COMPILE_ERROR");
    assert_eq!(error.source.as_deref(), Some("scripts/bad.ts"));
    assert!(!error.detail.is_empty());
}

#[test]
fn native_execution_require_closure_cannot_retain_tick_cache() {
    let runtime = Runtime::new().unwrap();
    let context = Context::full(&runtime).unwrap();
    context.with(|ctx| {
        let factory: Function = ctx
            .eval("(function(module,exports,require){module.exports=require})")
            .unwrap();
        let factories = Rc::new([("fixture:m".into(), Persistent::save(&ctx, factory))].into());
        let sources = Rc::new([("fixture:m".into(), "scripts/main.ts".into())].into());
        let by_source = Rc::new([("scripts/main.ts".into(), "fixture:m".into())].into());
        let loader = modules::TickModules::new(&ctx, factories, sources, by_source).unwrap();
        let weak = Rc::downgrade(&loader);
        let require = Function::from_js(&ctx, loader.load(&ctx, "fixture:m").unwrap()).unwrap();
        drop(loader);
        assert!(weak.upgrade().is_none());
        assert!(require.call::<_, JsValue>(("@aigame/sdk",)).is_err());
        let caught = ctx.catch();
        assert!(
            caught
                .as_object()
                .unwrap()
                .get::<_, String>("message")
                .unwrap()
                .contains("SDK_MODULE_EXPIRED")
        );
    });
}

fn seeded_host(code: &str, seed: u32) -> NativeExecution<Schema> {
    let world = ResidentComponents::open(vec![(key(), json!({"n":0}))], Schema).unwrap();
    let systems = ["first", "second"]
        .into_iter()
        .map(|name| NativeSystem {
            id: format!("fixture:{name}"),
            module: "fixture:main".into(),
            export: name.into(),
            writable: Rc::new([key()].into()),
            object_namespace: None,
        })
        .collect();
    NativeExecution::open_seeded(
        world,
        vec![module("fixture:main", "scripts/main.ts", code)],
        systems,
        Duration::from_secs(1),
        seed,
    )
    .unwrap()
}

#[test]
fn native_execution_events_are_ordered_deferred_and_state_is_system_local() {
    let mut host = seeded_host(
        r#"
        let saved;
        module.exports.first={
            onEvent(event,ctx){
                saved=ctx;
                const state=ctx.getState()||{seen:[]};state.seen.push(event.payload.n);ctx.setState(state);
                if(event.payload.n===1)ctx.emit('fixture:deferred',{n:99});
            },
            onFixedUpdate(ctx){
                if(ctx.tick===0){ctx.emit('fixture:test',{n:1});ctx.emit('fixture:test',{n:2});}
                if(ctx.tick===1){
                    if(ctx.getState().seen.join(',')!=='1,2,3')throw Error('event order');
                    if(ctx.readField('fixture:object','fixture:counter','/n')!==3)throw Error('event phase not complete');
                    let rejected=0;
                    for(const call of [()=>saved.randomU32(),()=>saved.getState(),()=>saved.emit('fixture:bad',{}),
                        ()=>saved.readField('fixture:object','fixture:counter','/n')]) {
                        try{call()}catch(e){if(e.code==='SDK_VIEW_EXPIRED')rejected++;}
                    }
                    if(rejected!==4)throw Error('old SDK context remained active');
                    let invoked=false;
                    try {saved.setState({get sideEffect(){invoked=true;return 1}})}catch(e){if(e.code!=='SDK_VIEW_EXPIRED')throw e;}
                    if(invoked)throw Error('expired context evaluated payload getter');
                }
            }
        };
        module.exports.second={
            onEvent(event,ctx){
                const count=(ctx.getState()||0)+1;ctx.setState(count);
                ctx.writeField('fixture:object','fixture:counter','/n',count);
            },
            onFixedUpdate(ctx){if(ctx.tick===0)ctx.emit('fixture:test',{n:3});}
        };
    "#,
        7,
    );
    host.step(0).unwrap();
    assert_eq!(
        host.state_snapshot()
            .pending_events
            .iter()
            .map(|e| e.payload["n"].as_i64().unwrap())
            .collect::<Vec<_>>(),
        vec![1, 2, 3]
    );
    host.step(1).unwrap();
    assert_eq!(host.state_snapshot().pending_events.len(), 1);
    assert_eq!(host.state_snapshot().pending_events[0].payload["n"], 99);
    host.step(2).unwrap();
    assert_eq!(
        host.state_snapshot().systems["fixture:first"]["seen"],
        json!([1, 2, 3, 99])
    );
    assert_eq!(host.state_snapshot().systems["fixture:second"], 4);
    assert!(host.state_snapshot().pending_events.is_empty());
}

#[test]
fn native_execution_seeded_random_and_system_state_are_replayable() {
    let code = r#"
        module.exports.first={onFixedUpdate(ctx){const values=ctx.getState()||[];values.push(ctx.randomU32());ctx.setState(values);}};
        module.exports.second={onFixedUpdate(ctx){if(ctx.getState()!==null)throw Error('foreign state');}};
    "#;
    let mut a = seeded_host(code, 7);
    let mut b = seeded_host(code, 7);
    let mut c = seeded_host(code, 8);
    for tick in 0..24 {
        a.step(tick).unwrap();
        b.step(tick).unwrap();
        c.step(tick).unwrap();
    }
    assert_eq!(a.state_snapshot(), b.state_snapshot());
    assert_ne!(a.state_snapshot().random, c.state_snapshot().random);
    let mut expected = 7u32;
    for actual in a.state_snapshot().systems["fixture:first"]
        .as_array()
        .unwrap()
    {
        expected = expected.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        assert_eq!(
            actual.as_u64(),
            Some(u64::from(expected)),
            "actual={actual}"
        );
    }
}

#[test]
fn native_execution_failure_reverts_components_random_state_and_events_together() {
    let mut host = seeded_host(
        r#"
        module.exports.first={onFixedUpdate(ctx){
            ctx.writeField('fixture:object','fixture:counter','/n',ctx.tick+1);
            ctx.setState({tick:ctx.tick});ctx.randomU32();ctx.emit('fixture:event',{tick:ctx.tick});
        }};
        module.exports.second={onFixedUpdate(ctx){if(ctx.tick===1)throw Error('abort all state');}};
    "#,
        7,
    );
    host.step(0).unwrap();
    let components = host.snapshot();
    let state = host.state_snapshot();
    assert!(host.step(1).is_err());
    assert_eq!(host.tick(), 1);
    assert_eq!(host.snapshot(), components);
    assert_eq!(host.state_snapshot(), state);
}

#[test]
fn native_execution_event_overflow_has_explicit_rejection_and_atomicity() {
    for catch in [false, true] {
        let code = format!(
            r#"
            module.exports.first={{onFixedUpdate(ctx){{
                for(let i=0;i<256;i++)ctx.emit('fixture:event',{{n:i}});
                if({catch}){{try{{ctx.emit('fixture:event',{{n:256}})}}catch(e){{if(e.code!=='SDK_EVENT_LIMIT')throw e;}}}}
                else ctx.emit('fixture:event',{{n:256}});
            }}}};
            module.exports.second={{onFixedUpdate(){{}}}};
        "#
        );
        let mut host = seeded_host(&code, 7);
        if catch {
            host.step(0).unwrap();
            assert_eq!(host.state_snapshot().pending_events.len(), 256);
        } else {
            assert!(host.step(0).is_err());
            assert_eq!(host.tick(), 0);
            assert!(host.state_snapshot().pending_events.is_empty());
        }
    }
}

#[test]
fn native_execution_event_byte_budget_rejects_before_count_limit() {
    let mut host = seeded_host(
        r#"
        module.exports.first={onFixedUpdate(ctx){
            let count=0;
            try {for(;count<256;count++)ctx.emit('fixture:event',{text:'x'.repeat(1000)});}
            catch(e){if(e.code!=='SDK_EVENT_LIMIT')throw e;}
            if(count===0||count===256)throw Error('byte budget not enforced');
            ctx.setState(count);
        }};
        module.exports.second={onFixedUpdate(){}};
    "#,
        7,
    );
    host.step(0).unwrap();
    let state = host.state_snapshot();
    assert_eq!(
        state.systems["fixture:first"].as_u64(),
        Some(state.pending_events.len() as u64)
    );
    assert!(state.pending_events.len() < 256);
}

#[test]
fn native_execution_structure_is_visible_to_next_system_and_reverts_on_failure() {
    for fail in [false, true] {
        let code = format!(
            r#"
            let old;
            module.exports.first={{onFixedUpdate(ctx){{
                old=ctx.queryObjects();
                ctx.spawn('fixture:new',{{'fixture:counter':{{n:10}}}});
                ctx.spawn('fixture:empty',{{}});
                ctx.destroy('fixture:object');
                if(ctx.queryObjects().join(',')!==old.join(','))throw Error('early structural visibility');
            }}}};
            module.exports.second={{onFixedUpdate(ctx){{
                if(ctx.queryObjects().join(',')!=='fixture:empty,fixture:new')throw Error('missing safe point');
                if(old.join(',')!=='fixture:object')throw Error('query snapshot mutated');
                ctx.writeField('fixture:new','fixture:counter','/n',11);
                ctx.removeComponent('fixture:new','fixture:counter');
                ctx.addComponent('fixture:empty','fixture:counter',{{n:20}});
                if(ctx.readField('fixture:new','fixture:counter','/n')!==11)throw Error('early remove');
                if({fail}){{ctx.randomU32();ctx.setState(1);ctx.emit('fixture:event',{{}});throw Error('undo structure');}}
            }}}};
        "#
        );
        let mut host = seeded_host(&code, 7);
        for system in &mut host.control.definitions {
            system.object_namespace = Some("fixture".into());
        }
        let initial = host.snapshot();
        let objects = host.objects_snapshot();
        let state = host.state_snapshot();
        if fail {
            assert!(host.step(0).is_err());
            assert_eq!(host.snapshot(), initial);
            assert_eq!(host.objects_snapshot(), objects);
            assert_eq!(host.state_snapshot(), state);
            assert_eq!(host.tick(), 0);
        } else {
            host.step(0).unwrap();
            assert_eq!(
                host.objects_snapshot(),
                vec!["fixture:empty", "fixture:new"]
            );
            assert_eq!(
                host.snapshot(),
                vec![(
                    ComponentKey {
                        object: "fixture:empty".into(),
                        component: "fixture:counter".into()
                    },
                    json!({"n":20})
                )]
            );
        }
    }
}
