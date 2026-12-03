use super::*;
use crate::systems::physics_root_motion::RootIntent;
use ai_game_animation::{controller_pose::PoseProgram, motion_controller::PoseStreams};
fn root_program() -> PoseProgram {
    let d = json!({"version":"native-controller-pose/1","nodes":[],
        "bones":(0..16).map(|i|json!({"id":format!("bone:joint{i}"),"parentId":if i==0{Value::Null}else{json!("bone:joint0")},"pose":{"translation":[0,0,0],"rotation":[0,0,0,1],"scale":[1,1,1]}})).collect::<Vec<_>>(),
        "clips":[{"id":"clip:idle","durationTicks":60,"tracks":[]},{"id":"clip:attack","durationTicks":60,"tracks":[]},
        {"id":"clip:walk","durationTicks":60,"tracks":[{"id":"track:root","target":{"kind":"bone","id":"bone:joint0"},"path":"translation","interpolation":"LINEAR","keys":[{"id":"key:root-a","tick":0,"value":[0,0,0]},{"id":"key:root-b","tick":60,"value":[1,0,0]}]}]}],
        "rootBoneId":"bone:joint0","mask":(0..16).map(|i|json!({"boneId":format!("bone:joint{i}"),"weight":if i==0{0}else{1}})).collect::<Vec<_>>(),"layerWeight":0.5,
        "socket":{"id":"socket:hand","boneId":"bone:joint15","offset":[1,0,0,0,0,1,0,0,0,0,1,0,0,0.25,0,1]}});
    let bytes = serde_json::to_vec(&d).unwrap();
    let hash = format!("{:x}", Sha256::digest(&bytes));
    PoseProgram::parse(&bytes, &hash).unwrap()
}
fn root_driver<R>(execution: &NativeExecution<Schema>, run: impl FnOnce(&mut PhysicsSystem3) -> R) -> R {
    let mut physics = execution.systems.physics.as_ref().unwrap().borrow_mut();
    let PhysicsSystem::Three(driver) = &mut *physics else {
        panic!("Expected3D solver")
    };
    run(driver)
}
fn open(positions: &[(Motion, [f32; 3])], code: &str) -> NativeExecution<Schema> {
    let mut solver = three::World::new([0.0; 3], positions.len()).unwrap();
    let bodies: Vec<_> = positions
        .iter()
        .enumerate()
        .map(|(i, (motion, position))| {
            let mut b = body(i, *motion, *position);
            b.shape = if *motion == Motion::Kinematic {
                Shape::Capsule {
                    half_height: 0.5,
                    radius: 0.25,
                }
            } else {
                Shape::Box {
                    half_extents: [0.25, 2.0, 0.5],
                }
            };
            Command::Insert(b)
        })
        .collect();
    solver.apply(&bodies).unwrap();
    execution(true, positions, true, -100.0, code)
        .with_physics3d(solver, bindings(positions.len()))
        .unwrap()
}

#[test]
fn thirty_two_root_channel_deltas_reach_solver_once_and_obstruction_stops_only_one_actor() {
    let mut positions: Vec<_> = (0..32)
        .map(|i| (Motion::Kinematic, [0.0, 0.0, i as f32 * 3.0]))
        .collect();
    positions.push((Motion::Fixed, [1.5, 0.0, 0.0]));
    let mut execution = open(&positions, "exports.run={onFixedUpdate(ctx){}};");
    let root = root_program();
    for tick in 0..180 {
        let delta = root
            .sample_root_delta(
                &PoseStreams {
                    target_clip: "clip:walk".into(),
                    target_phase: (tick + 1) as f64,
                    origin: None,
                },
                1.0,
            )
            .unwrap();
        let intents: Vec<_> = (0..32)
            .map(|i| RootIntent {
                body: key(i).object,
                translation: delta,
            })
            .collect();
        root_driver(&execution, |d| {
            d.queue_animation_root_batch(&intents, tick + 1)
        })
        .unwrap();
        execution.step(tick).unwrap();
        root_driver(&execution, |d| assert_eq!(d.world.tick(), tick + 1));
    }
    let snapshot = execution.snapshot();
    let x = |i| {
        snapshot.iter().find(|(k, _)| *k == key(i)).unwrap().1["position"]["x"]
            .as_f64()
            .unwrap()
    };
    assert!(
        x(0) > 0.5 && x(0) < 1.1,
        "Solver must block actor0, got {}",
        x(0)
    );
    for i in 1..32 {
        assert!((x(i) - 3.0).abs() < 1e-4, "actor{i}: {}", x(i));
    }
    root_driver(&execution, |d| {
        assert!(d.character_results[&key(0).object]
            .collisions
            .contains(&key(32).object))
    });
    let work = execution.physics_work().unwrap();
    assert_eq!(work.steps, 180);
    assert_eq!(work.commands_queued, 32 * 180);
    assert_eq!(work.commands_applied, 32 * 180);
    assert_eq!(work.query_requests, 32 * 180);
}

#[test]
fn ordinary_character_writer_and_duplicate_root_consumer_conflict_before_motion() {
    let mut execution = open(
        &[(Motion::Kinematic, [0.0; 3])],
        r#"exports.run={onFixedUpdate(ctx){let denied=false;try{ctx.moveCharacter({body:'fixture:body0',translation:[1,0,0]});}catch(e){if(e.code!=='SDK_PHYSICS_COMMAND_CONFLICT')throw e;denied=true;}if(!denied)throw Error('double writer');}};"#,
    );
    let intents = [RootIntent {
        body: key(0).object,
        translation: [0.1, 0.0, 0.0],
    }];
    root_driver(&execution, |d| d.queue_animation_root_batch(&intents, 1)).unwrap();
    assert_eq!(
        root_driver(&execution, |d| d.queue_animation_root_batch(&intents, 1))
            .unwrap_err()
            .code,
        "SDK_PHYSICS_COMMAND_CONFLICT"
    );
    root_driver(&execution, |d| assert_eq!(d.world.tick(), 0));
    execution.step(0).unwrap();
    assert_eq!(execution.physics_work().unwrap().commands_applied, 1);
    let position = execution
        .snapshot()
        .into_iter()
        .find(|(k, _)| *k == key(0))
        .unwrap()
        .1["position"]["x"]
        .as_f64()
        .unwrap();
    assert!((position - 0.1).abs() < 1e-6);
    // Reverse preflight order also rejects an already admitted ordinary writer.
    root_driver(&execution, |d| {
        let request =
            serde_json::from_value::<crate::systems::physics_character::Request>(
                json!({"body":key(0).object,"translation":[1,0,0]}),
            )
            .unwrap();
        d.queue_character(request, &[key(0)].into_iter().collect(), Some("fixture"))
            .unwrap();
    });
    assert_eq!(
        root_driver(&execution, |d| d.queue_animation_root_batch(&intents, 2))
            .unwrap_err()
            .code,
        "SDK_PHYSICS_COMMAND_CONFLICT"
    );
    execution.step(1).unwrap();
    assert_eq!(execution.physics_work().unwrap().commands_applied, 2);
}

#[test]
fn invalid_late_root_actor_tick_and_command_budgets_preserve_staged_state() {
    let execution = open(
        &[
            (Motion::Kinematic, [0.0; 3]),
            (Motion::Kinematic, [0.0, 0.0, 3.0]),
        ],
        "exports.run={onFixedUpdate(ctx){}};",
    );
    let before = execution.snapshot();
    assert_eq!(
        root_driver(&execution, |d| d.queue_animation_root_batch(
            &[RootIntent {
                body: "fixture:missing".into(),
                translation: [0.0; 3]
            }],
            1
        ))
        .unwrap_err()
        .code,
        "PHYSICS_BODY_UNKNOWN"
    );
    for motion in [Motion::Dynamic, Motion::Fixed] {
        let unsupported = open(&[(motion, [0.0; 3])], "exports.run={onFixedUpdate(ctx){}};");
        assert_eq!(
            root_driver(&unsupported, |d| d.queue_animation_root_batch(
                &[RootIntent {
                    body: key(0).object,
                    translation: [0.0; 3]
                }],
                1
            ))
            .unwrap_err()
            .code,
            "PHYSICS_CHARACTER_BODY_UNSUPPORTED"
        );
    }
    for translation in [[f64::NAN, 0.0, 0.0], [0.0, 1.0, 0.0], [11.0, 0.0, 0.0]] {
        let intents = [
            RootIntent {
                body: key(0).object,
                translation: [0.1, 0.0, 0.0],
            },
            RootIntent {
                body: key(1).object,
                translation,
            },
        ];
        assert!(root_driver(&execution, |d| d.queue_animation_root_batch(&intents, 1)).is_err());
        root_driver(&execution, |d| {
            assert!(d.pending_characters.is_empty());
            assert!(d.pending_character_ids.is_empty());
            assert_eq!(d.commands_queued, 0);
            assert_eq!(d.world.tick(), 0);
        });
        assert_eq!(execution.snapshot(), before);
    }
    let intent = [RootIntent {
        body: key(0).object,
        translation: [0.1, 0.0, 0.0],
    }];
    for tick in [0, 2] {
        assert_eq!(
            root_driver(&execution, |d| d.queue_animation_root_batch(&intent, tick))
                .unwrap_err()
                .code,
            "SDK_ANIMATION_ROOT_TICK_INVALID"
        );
    }
    let many: Vec<_> = (0..33)
        .map(|_| RootIntent {
            body: key(0).object,
            translation: [0.0; 3],
        })
        .collect();
    assert_eq!(
        root_driver(&execution, |d| d.queue_animation_root_batch(&many, 1))
            .unwrap_err()
            .code,
        "SDK_ANIMATION_ROOT_ACTOR_LIMIT"
    );
    root_driver(&execution, |d| {
        d.pending = (0..256)
            .map(|_| Command::Velocity {
                id: key(1).object,
                value: [0.0; 3],
            })
            .collect();
    });
    assert_eq!(
        root_driver(&execution, |d| d.queue_animation_root_batch(&intent, 1))
            .unwrap_err()
            .code,
        "SDK_PHYSICS_COMMAND_LIMIT"
    );
    root_driver(&execution, |d| assert!(d.pending_characters.is_empty()));
}

#[test]
fn failed_guest_discards_root_intents_without_solver_step() {
    let mut execution = open(
        &[(Motion::Kinematic, [0.0; 3])],
        "exports.run={onFixedUpdate(ctx){throw Error('injected before solver');}};",
    );
    let before = execution.snapshot();
    root_driver(&execution, |d| {
        d.queue_animation_root_batch(
            &[RootIntent {
                body: key(0).object,
                translation: [1.0, 0.0, 0.0],
            }],
            1,
        )
    })
    .unwrap();
    assert!(execution.step(0).is_err());
    assert_eq!(execution.snapshot(), before);
    root_driver(&execution, |d| {
        assert_eq!(d.world.tick(), 0);
        assert!(d.pending_characters.is_empty());
        assert!(d.pending_character_ids.is_empty());
    });
    assert_eq!(execution.physics_work().unwrap().commands_applied, 0);
    assert_eq!(execution.physics_work().unwrap().commands_discarded, 1);
    assert_eq!(execution.step(0).unwrap_err().code, "SDK_SESSION_FAILED");
}
