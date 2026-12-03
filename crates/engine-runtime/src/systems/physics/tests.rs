use super::*;
use crate::native_components::ComponentData;
use crate::native_object_graph::ObjectState;
use ai_game_physics::{Body, Command, Shape, three, two};
use serde_json::json;

#[path = "contact_stay_tests.rs"]
mod contact_stay_tests;
#[path = "root_motion_tests.rs"]
mod root_motion_tests;

#[derive(Debug)]
struct Schema {
    min_y: f64,
    cancellation: Option<Rc<RefCell<Option<ExecutionCancellation>>>>,
}
impl ComponentValidator for Schema {
    fn schema_revision(&self) -> &str {
        "fixture:physics-tick/1"
    }
    fn validate(&self, _: &ComponentKey, value: &Value) -> Result<(), String> {
        if value["position"]["y"].as_f64().is_some_and(|y| y < 2.) {
            if let Some(signal) = &self.cancellation {
                if let Some(handle) = signal.borrow().as_ref() {
                    handle.cancel();
                }
            }
        }
        if value.get("n").is_some()
            || value["position"]["y"]
                .as_f64()
                .is_some_and(|y| y >= self.min_y)
        {
            Ok(())
        } else {
            Err("fixture y bound".into())
        }
    }
    fn validate_typed(
        &self,
        key: &ComponentKey,
        _: Option<&str>,
        value: &Value,
    ) -> Result<(), String> {
        self.validate(key, value)
    }
}
fn key(i: usize) -> ComponentKey {
    ComponentKey {
        object: format!("fixture:body{i}"),
        component: "fixture:transform".into(),
    }
}
fn bindings(count: usize) -> PhysicsBindings {
    (0..count)
        .map(|i| (key(i).object.clone(), key(i)))
        .collect()
}
fn body<const N: usize>(i: usize, motion: Motion, position: [f32; N]) -> Body<N> {
    Body {
        id: key(i).object,
        motion,
        position,
        shape: Shape::Ball { radius: 0.5 },
        density: 1.,
        restitution: 0.,
        friction: 0.5,
        sensor: false,
        memberships: u32::MAX,
        filter: u32::MAX,
    }
}
fn solver2(positions: &[(Motion, [f32; 3])]) -> two::World {
    let mut world = two::World::new([0., -9.81], positions.len()).unwrap();
    let bodies: Vec<_> = positions
        .iter()
        .enumerate()
        .map(|(i, (m, p))| Command::Insert(body(i, *m, [p[0], p[1]])))
        .collect();
    for batch in bodies.chunks(256) {
        world.apply(batch).unwrap();
    }
    world
}
fn solver3(positions: &[(Motion, [f32; 3])]) -> three::World {
    let mut world = three::World::new([0., -9.81, 0.], positions.len()).unwrap();
    let bodies: Vec<_> = positions
        .iter()
        .enumerate()
        .map(|(i, (m, p))| Command::Insert(body(i, *m, *p)))
        .collect();
    for batch in bodies.chunks(256) {
        world.apply(batch).unwrap();
    }
    world
}
fn execution(
    three: bool,
    positions: &[(Motion, [f32; 3])],
    owned: bool,
    min_y: f64,
    code: &str,
) -> NativeExecution<Schema> {
    execution_with_cancellation(three, positions, owned, min_y, code, None)
}
fn execution_with_cancellation(
    three: bool,
    positions: &[(Motion, [f32; 3])],
    owned: bool,
    min_y: f64,
    code: &str,
    cancellation: Option<Rc<RefCell<Option<ExecutionCancellation>>>>,
) -> NativeExecution<Schema> {
    let mut records:Vec<_>=positions.iter().enumerate().map(|(i,(_,p))|(key(i),ComponentData {
        enabled:true, component_type:Some(if three {"core:transform3d"}else{"core:transform2d"}.into()),
        value:if three {json!({"position":{"x":p[0],"y":p[1],"z":p[2]},"rotation":{"x":0,"y":0,"z":0},"scale":{"x":1,"y":1,"z":1}})}
            else {json!({"position":{"x":p[0],"y":p[1]},"rotation":0,"scale":{"x":1,"y":1}})},
    })).collect();
    records.push((
        ComponentKey {
            object: "fixture:free".into(),
            component: "fixture:value".into(),
        },
        ComponentData {
            enabled: true,
            component_type: None,
            value: json!({"n":0}),
        },
    ));
    let objects: Vec<_> = records.iter().map(|(k, _)| k.object.clone()).collect();
    let metadata = objects
        .iter()
        .map(|id| {
            (
                id.clone(),
                ObjectState {
                    name: id.clone(),
                    parent: None,
                    enabled: true,
                    visible: true,
                    order: 0,
                },
            )
        })
        .collect();
    let mut world = ResidentComponents::open_typed(
        objects,
        records,
        Schema {
            min_y,
            cancellation,
        },
    )
    .unwrap()
    .with_object_states(metadata)
    .unwrap();
    if three {
        world = world.with_transforms3d().unwrap();
    }
    if owned {
        world = world
            .with_engine_owned((0..positions.len()).map(key).collect())
            .unwrap();
    }
    NativeExecution::open_seeded(
        world,
        vec![NativeModule {
            id: "fixture:module".into(),
            source: "scripts/main.ts".into(),
            code: code.into(),
        }],
        vec![NativeSystem {
            id: "fixture:run".into(),
            module: "fixture:module".into(),
            export: "run".into(),
            writable: Rc::new((0..positions.len()).map(key).collect()),
            object_namespace: Some("fixture".into()),
        }],
        Duration::from_secs(2),
        42,
    )
    .unwrap()
}
const OBSERVE: &str = "exports.run={onFixedUpdate(ctx){ctx.setState({y:ctx.readField('fixture:body0','fixture:transform','/position/y')});}};";
const WRITE: &str = "exports.run={onFixedUpdate(ctx){ctx.writeField('fixture:free','fixture:value','/n',ctx.tick+1);ctx.setState({r:ctx.randomU32()});ctx.emit('fixture:tick',{});}};";

#[test]
fn physics_execution_checkpoint_restores_script_components_and_full_solver() {
    let positions = [
        (Motion::Dynamic, [0., 2., 0.]),
        (Motion::Fixed, [0., 0., 0.]),
    ];
    for three in [false, true] {
        let open = |code: &str| {
            let source = execution(three, &positions, true, -100., code);
            if three {
                source
                    .with_physics3d(solver3(&positions), bindings(2))
                    .unwrap()
            } else {
                source
                    .with_physics2d(solver2(&positions), bindings(2))
                    .unwrap()
            }
        };
        let mut original = open(WRITE);
        for tick in 0..120 {
            original.step(tick).unwrap();
            if original
                .state_snapshot()
                .pending_events
                .iter()
                .any(|event| event.kind == "core:physics-contact")
            {
                break;
            }
        }
        assert!(
            original
                .state_snapshot()
                .pending_events
                .iter()
                .any(|event| event.kind == "core:physics-contact")
        );
        let resume = original.tick();
        let saved = original.capture_physics_checkpoint().unwrap();
        let unchanged = original.checkpoint();
        assert_eq!(
            open(OBSERVE)
                .restore_physics_checkpoint(&saved)
                .unwrap_err()
                .code,
            "SDK_REVISION_CONFLICT"
        );
        assert_eq!(original.checkpoint(), unchanged);
        let mut restored = open(WRITE).restore_physics_checkpoint(&saved).unwrap();
        assert_eq!(restored.checkpoint(), unchanged);
        for tick in resume..resume + 32 {
            let a = original.step(tick).unwrap();
            let b = restored.step(tick).unwrap();
            assert_eq!(
                serde_json::to_value(a).unwrap(),
                serde_json::to_value(b).unwrap()
            );
            assert_eq!(original.checkpoint(), restored.checkpoint());
        }
        assert_eq!(
            original.try_checkpoint().unwrap_err().code,
            "SDK_PHYSICS_SAVE_UNAVAILABLE"
        );
        assert_eq!(
            restored
                .restore_physics_checkpoint(&saved)
                .unwrap_err()
                .code,
            "SDK_PHYSICS_LIFECYCLE_INVALID"
        );
    }
}

#[test]
fn physics_execution_checkpoint_preserves_engine_authority_and_failed_session_rules() {
    let positions = [(Motion::Dynamic, [0., 2., 0.])];
    let code = "exports.run={onFixedUpdate(ctx){if(ctx.tick>=2)ctx.writeField('fixture:body0','fixture:transform','/position/y',50);ctx.setState({r:ctx.randomU32()});}};";
    let open = || {
        execution(false, &positions, true, -100., code)
            .with_physics2d(solver2(&positions), bindings(1))
            .unwrap()
    };
    let mut original = open();
    original.step(0).unwrap();
    original.step(1).unwrap();
    let saved = original.capture_physics_checkpoint().unwrap();
    let mut restored = open().restore_physics_checkpoint(&saved).unwrap();
    let denied = restored.step(2).unwrap_err();
    assert_eq!(denied.code, "SDK_SYSTEM_FAILED");
    assert!(denied.detail.contains("SDK_ENGINE_WRITE_DENIED"));
    assert_eq!(
        restored.capture_physics_checkpoint().unwrap_err().code,
        "SDK_SESSION_FAILED"
    );
    assert_eq!(restored.checkpoint(), original.checkpoint());
    let cancelled = open();
    cancelled.cancellation_handle().cancel();
    assert_eq!(
        cancelled.capture_physics_checkpoint().unwrap_err().code,
        "SDK_SESSION_FAILED"
    );
    assert_eq!(
        cancelled
            .restore_physics_checkpoint(&saved)
            .unwrap_err()
            .code,
        "SDK_PHYSICS_LIFECYCLE_INVALID"
    );
}
fn height(host: &NativeExecution<Schema>) -> f64 {
    host.snapshot()
        .into_iter()
        .find(|(k, _)| k == &key(0))
        .unwrap()
        .1["position"]["y"]
        .as_f64()
        .unwrap()
}

#[test]
fn physics_tick_two_and_three_match_resident_solver_and_previous_pose_visibility() {
    let positions = [
        (Motion::Dynamic, [0., 2., 0.]),
        (Motion::Fixed, [100., 2., 0.]),
    ];
    for three in [false, true] {
        let source = execution(three, &positions, true, -100., OBSERVE);
        let mut host = if three {
            source
                .with_physics3d(solver3(&positions), bindings(2))
                .unwrap()
        } else {
            source
                .with_physics2d(solver2(&positions), bindings(2))
                .unwrap()
        };
        let mut two = solver2(&positions);
        let mut three_solver = solver3(&positions);
        for tick in 0..120 {
            let previous = height(&host);
            let receipt = host.step(tick).unwrap();
            assert_eq!(
                receipt.state.systems["fixture:run"]["y"].as_f64().unwrap(),
                previous
            );
            let expected = if three {
                three_solver.step(tick).unwrap();
                three_solver.read("fixture:body0").unwrap().position[1]
            } else {
                two.step(tick).unwrap();
                two.read("fixture:body0").unwrap().position[1]
            };
            assert_eq!(height(&host), f64::from(expected));
            assert!(receipt.world.components.iter().all(|(k, _)| k != &key(1)));
        }
        let work = host.physics_work().unwrap();
        assert_eq!(work.steps, 120);
        assert_eq!(work.insertions, 2);
        assert_eq!(work.pose_reads, 120);
        assert_eq!(work.transform_writes, 120);
        assert_eq!(work.cold_checkpoint_captures, 1);
        assert_eq!(host.work().module_compilations, 1);
    }
}

#[test]
fn physics_tick_failures_rollback_and_refuse_incomplete_saves() {
    let positions = [(Motion::Dynamic, [0., 2., 0.])];
    for guest_failure in [true, false] {
        let code = if guest_failure {
            "exports.run={onFixedUpdate(ctx){ctx.writeField('fixture:free','fixture:value','/n',1);ctx.setState({r:ctx.randomU32()});throw Error('guest failure');}};"
        } else {
            WRITE
        };
        let mut host = execution(
            false,
            &positions,
            true,
            if guest_failure { -100. } else { 2. },
            code,
        )
        .with_physics2d(solver2(&positions), bindings(1))
        .unwrap();
        let before = host.checkpoint();
        assert_eq!(
            host.try_checkpoint().unwrap_err().code,
            "SDK_PHYSICS_SAVE_UNAVAILABLE"
        );
        let failure = host.step(0).unwrap_err();
        assert_eq!(
            failure.code,
            if guest_failure {
                "SDK_SYSTEM_FAILED"
            } else {
                "SDK_SCHEMA_INVALID"
            }
        );
        assert_eq!(host.checkpoint(), before);
        assert_eq!(host.tick(), 0);
        assert_eq!(
            host.physics_work().unwrap().steps,
            if guest_failure { 0 } else { 1 }
        );
        assert_eq!(host.step(0).unwrap_err().code, "SDK_SESSION_FAILED");
        assert_eq!(
            host.try_checkpoint().unwrap_err().code,
            "SDK_SESSION_FAILED"
        );
    }
}

#[test]
fn physics_tick_admission_binds_source_and_rejects_invalid_attachment() {
    let positions = [
        (Motion::Dynamic, [0., 2., 0.]),
        (Motion::Fixed, [100., 2., 0.]),
    ];
    let open = || execution(false, &positions, true, -100., OBSERVE);
    assert_eq!(
        execution(false, &positions, false, -100., OBSERVE)
            .with_physics2d(solver2(&positions), bindings(2))
            .unwrap_err()
            .code,
        "SDK_ENGINE_WRITE_DENIED"
    );
    assert_eq!(
        open()
            .with_physics2d(
                solver2(&positions),
                vec![(key(0).object, key(0)), (key(0).object, key(1))]
            )
            .unwrap_err()
            .code,
        "SDK_PHYSICS_BINDING_INVALID"
    );
    let changed = [(Motion::Dynamic, [0., 3., 0.]), positions[1]];
    assert_eq!(
        open()
            .with_physics2d(solver2(&changed), bindings(2))
            .unwrap_err()
            .code,
        "SDK_PHYSICS_SOURCE_CONFLICT"
    );
    let mut selected = open()
        .with_physics2d(solver2(&positions), bindings(2))
        .unwrap();
    let mut reversed = bindings(2);
    reversed.reverse();
    assert_eq!(
        selected.revision(),
        open()
            .with_physics2d(solver2(&positions), reversed)
            .unwrap()
            .revision()
    );
    assert_ne!(selected.revision(), open().revision());
    let session = crate::native_session::NativeSession::new(
        "session:physics".into(),
        open()
            .with_physics2d(solver2(&positions), bindings(2))
            .unwrap(),
    )
    .unwrap();
    assert_eq!(
        session.checkpoint().unwrap_err().code,
        "SDK_PHYSICS_SAVE_UNAVAILABLE"
    );
    let restore = |saved| {
        NativeExecution::open_checkpoint_with_engine_owned(
            saved,
            Schema {
                min_y: -100.,
                cancellation: None,
            },
            vec![NativeModule {
                id: "fixture:module".into(),
                source: "scripts/main.ts".into(),
                code: OBSERVE.into(),
            }],
            open().control.definitions,
            Duration::from_secs(2),
            (0..2).map(key).collect(),
        )
    };
    assert!(restore(open().try_checkpoint().unwrap()).is_ok());
    assert_eq!(
        restore(selected.checkpoint()).unwrap_err().code,
        "SDK_REVISION_CONFLICT"
    );
    selected.enable_persistence_mailbox().unwrap();
    let before = selected.physics_work().unwrap();
    assert!(selected.step(1).is_err());
    assert_eq!(selected.physics_work().unwrap(), before);
    selected.step(0).unwrap();
    assert_eq!(
        selected
            .with_physics2d(solver2(&positions), bindings(2))
            .unwrap_err()
            .code,
        "SDK_PHYSICS_LIFECYCLE_INVALID"
    );
    let mut mailbox = open();
    mailbox.enable_persistence_mailbox().unwrap();
    assert_eq!(
        mailbox
            .with_physics2d(solver2(&positions), bindings(2))
            .unwrap_err()
            .code,
        "SDK_PHYSICS_LIFECYCLE_INVALID"
    );
    let cancelled = open();
    cancelled.cancellation_handle().cancel();
    assert_eq!(cancelled.try_checkpoint().unwrap(), cancelled.checkpoint());
}

#[test]
fn physics_tick_contact_events_arrive_next_tick_and_overflow_rolls_back() {
    let positions = [
        (Motion::Dynamic, [0., 2., 0.]),
        (Motion::Fixed, [0., 2., 0.]),
    ];
    let code = "exports.run={onEvent(e,ctx){if(e.type!=='core:physics-contact'||e.sourceSystem!=='engine:physics')throw Error('event');ctx.setState({received:true,a:e.payload.a,b:e.payload.b});}};";
    let mut host = execution(false, &positions, true, -100., code)
        .with_physics2d(solver2(&positions), bindings(2))
        .unwrap();
    let first = host.step(0).unwrap();
    assert_eq!(first.state.pending_events.len(), 1);
    assert!(first.state.systems.is_empty());
    let next = host.step(1).unwrap();
    assert_eq!(next.state.systems["fixture:run"]["received"], true);
    assert_eq!(next.state.systems["fixture:run"]["a"], "fixture:body0");
    assert_eq!(next.state.systems["fixture:run"]["b"], "fixture:body1");
    let crowded = vec![(Motion::Dynamic, [0., 2., 0.]); 24];
    let mut host = execution(false, &crowded, true, -100., WRITE)
        .with_physics2d(solver2(&crowded), bindings(24))
        .unwrap();
    let before = host.checkpoint();
    assert_eq!(host.step(0).unwrap_err().code, "SDK_EVENT_LIMIT");
    assert_eq!(host.checkpoint(), before);
    assert_eq!(
        host.try_checkpoint().unwrap_err().code,
        "SDK_SESSION_FAILED"
    );
}

#[test]
fn physics_tick_batches_more_than_256_outputs_without_reinsertion() {
    let positions: Vec<_> = (0..257)
        .map(|i| (Motion::Dynamic, [i as f32 * 3., 2., 0.]))
        .collect();
    let mut host = execution(false, &positions, true, -100., OBSERVE)
        .with_physics2d(solver2(&positions), bindings(257))
        .unwrap();
    host.step(0).unwrap();
    let work = host.physics_work().unwrap();
    assert_eq!(work.pose_reads, 257);
    assert_eq!(work.transform_writes, 257);
    assert_eq!(work.insertions, 257);
    assert_eq!(work.steps, 1);
    assert_eq!(work.cold_checkpoint_captures, 1);
}

#[test]
fn physics_tick_cancellation_before_and_during_engine_phase_never_commits() {
    let positions = [(Motion::Dynamic, [0., 2., 0.])];
    for before in [true, false] {
        let signal = Rc::new(RefCell::new(None));
        let mut host = execution_with_cancellation(
            false,
            &positions,
            true,
            -100.,
            WRITE,
            Some(Rc::clone(&signal)),
        )
        .with_physics2d(solver2(&positions), bindings(1))
        .unwrap();
        let checkpoint = host.checkpoint();
        let handle = host.cancellation_handle();
        if before {
            handle.cancel();
        } else {
            *signal.borrow_mut() = Some(handle);
        }
        assert_eq!(host.step(0).unwrap_err().code, "SDK_EXECUTION_CANCELLED");
        assert_eq!(host.checkpoint(), checkpoint);
        assert_eq!(
            host.physics_work().unwrap().steps,
            if before { 0 } else { 1 }
        );
        assert_eq!(
            host.try_checkpoint().unwrap_err().code,
            "SDK_SESSION_FAILED"
        );
        assert_eq!(host.step(0).unwrap_err().code, "SDK_SESSION_FAILED");
    }
}
