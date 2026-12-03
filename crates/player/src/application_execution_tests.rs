use std::collections::BTreeMap;
use ai_game_application::execution::visual_version;
use crate::ExecutionOwner;
use ai_game_core::{ComponentData,ComponentKey};
use serde_json::{Value,json};
use std::time::Duration;
#[cfg(test)]
use crate::projection::{color, render_id};
#[cfg(test)]
#[path = "native_display_preparation_test.rs"]
mod display_preparation_tests;
#[cfg(test)]
#[path = "native_player_snapshot_test.rs"]
mod snapshot_tests;

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    #[test]
    fn native_player_colors_match_canonical_studio_precision() {
        assert_eq!(
            color(Some(&json!("#ff5555")), [0.; 4]),
            json!([1., 0.333333333333, 0.333333333333, 1.])
        );
        assert_eq!(
            color(Some(&json!("#101820")), [0.; 4]),
            json!([0.062745098039, 0.094117647059, 0.125490196078, 1.])
        );
        for byte in 0_u16..=255 {
            let channel = format!("{byte:02x}");
            let value = color(
                Some(&json!(format!("#{channel}{channel}{channel}{channel}"))),
                [0.; 4],
            );
            for actual in value.as_array().unwrap() {
                let actual = actual.as_f64().unwrap();
                assert!((actual - f64::from(byte) / 255.).abs() <= 0.5e-12);
                assert_eq!(
                    actual,
                    format!("{:.12}", f64::from(byte) / 255.)
                        .parse::<f64>()
                        .unwrap()
                );
            }
        }
        assert_eq!(
            color(Some(&json!("#invalid")), [0.1, 0.2, 0.3, 1.]),
            json!([0.1, 0.2, 0.3, 1.])
        );
    }
    #[test]
    fn native_player_affine_primitive_preserves_shear_and_reflection() {
        let snapshot = json!({"payload":{"drawables":[{"space":"2d","primitive":"shape2d","size":[2,4],"transform2d":{"matrix":[-2,1,0.5,3,5,6]},"tint":[1,0,0,1]}]}});
        let primitives = crate::projection::snapshot::snapshot_primitives(&snapshot);
        assert_eq!(primitives.len(), 1);
        let p = primitives[0];
        assert_eq!(p.basis, [-2., 1., 0.5, 3.]);
        assert_eq!(p.position, [6., -1.]);
        assert_eq!(p.size, [2., 4.]);
    }
    #[test]
    fn native_player_affine_camera_and_singular_rejection() {
        let (mut program, mut scene) = fixture();
        let component = json!({"id":"instance:camera-transform","type":"core:transform2d","enabled":true,"data":{"position":{"x":0,"y":0},"rotation":45,"scale":{"x":1,"y":1}}});
        scene["objects"][0]["components"]
            .as_array_mut()
            .unwrap()
            .push(component.clone());
        program["program"]["components"].as_array_mut().unwrap().push(json!([{"object":"fixture:camera","component":component["id"]},{"component_type":component["type"],"value":component["data"]}]));
        let states:serde_json::Map<String,Value>=scene["objects"].as_array().unwrap().iter().map(|o|(o["id"].as_str().unwrap().into(),json!({"name":o["name"],"parent":o["parentId"],"enabled":o["enabled"],"visible":true,"order":o["order"]}))).collect();
        program["program"]["object_states"] = json!(states);
        let player = ExecutionOwner::open(&program, &scene).unwrap();
        let snapshot = player.visual.snapshot(&player.source);
        let basis = snapshot["payload"]["cameras"][0]["viewBasis2d"]
            .as_array()
            .unwrap();
        let expected = [
            std::f64::consts::FRAC_1_SQRT_2,
            -std::f64::consts::FRAC_1_SQRT_2,
            std::f64::consts::FRAC_1_SQRT_2,
            std::f64::consts::FRAC_1_SQRT_2,
        ];
        for (value, expected) in basis.iter().zip(expected) {
            assert!((value.as_f64().unwrap() - expected).abs() < 1e-10);
        }
        scene["objects"][0]["components"]
            .as_array_mut()
            .unwrap()
            .last_mut()
            .unwrap()["data"]["scale"]["x"] = json!(0);
        program["program"]["components"]
            .as_array_mut()
            .unwrap()
            .last_mut()
            .unwrap()[1]["value"]["scale"]["x"] = json!(0);
        assert!(
            ExecutionOwner::open(&program, &scene)
                .err()
                .unwrap()
                .contains("NATIVE_CAMERA_MATRIX_INVALID")
        );
    }
    pub(crate) fn fixture() -> (Value, Value) {
        let scene: Value = serde_json::from_str(include_str!(
            "../../../fixtures/r10/native-render-2d/scenes/main.game.json"
        ))
        .unwrap();
        let registry: Value = serde_json::from_str(include_str!(
            "../../../fixtures/r10/native-render-2d/capabilities/native-components.json"
        ))
        .unwrap();
        let objects = scene["objects"].as_array().unwrap();
        let components=objects.iter().flat_map(|o|o["components"].as_array().unwrap().iter().map(move |c|json!([{"object":o["id"],"component":c["id"]},{"component_type":c["type"],"value":c["data"]}]))).collect::<Vec<_>>();
        let program = json!({"version":"native-player/2","program":{"op":"open","input_actions":{"input:move":"number"},"project_revision":"a".repeat(64),"registry":registry,"objects":objects.iter().map(|o|o["id"].clone()).collect::<Vec<_>>(),"components":components,"modules":[{"id":"fixture:movement","source":"scripts/movement.ts","code":"exports.movement={onFixedUpdate(ctx){const n=ctx.readInput('input:move')||0;if(n)ctx.writeField('fixture:actor','instance:transform','/position/x',ctx.readField('fixture:actor','instance:transform','/position/x')+n)}};"}],"systems":[{"id":"fixture:movement","module":"fixture:movement","export":"movement","writable":[{"object":"fixture:actor","component":"instance:transform"}],"object_namespace":"fixture"}],"seed":7}});
        (program, scene)
    }
    #[test]
    fn native_window_cancel_ack_does_not_wait_for_worker_and_preserves_inputs() {
        let (program, scene) = fixture();
        let package: crate::package::PlayerPackage = serde_json::from_value(json!({
            "schemaVersion":"3.0.0","sdkVersion":"game-sdk/2","kind":"ai-game-studio/player-package",
            "project":{"id":"fixture:game","name":"Fixture","version":"1"},"scene":scene,
            "runtime":{"tickRate":60,"manifest":{},"modules":[],"memoryBytes":67108864,
                "stackBytes":1048576,"native":program}
        })).unwrap();
        let mut app = crate::GameHost::new(package, std::path::PathBuf::new());
        let (entered, observed) = std::sync::mpsc::sync_channel(1);
        let (release, blocked) = std::sync::mpsc::sync_channel(1);
        let mut worker = crate::execution_host::SimulationRunner::open_with_probe(
            program,
            scene,
            None,
            Some(Box::new(move |_, _| {
                entered.send(()).unwrap();
                // Deliberately ignores cancellation until the test releases it.
                blocked.recv_timeout(Duration::from_secs(2)).unwrap();
            })),
        )
        .unwrap();
        app.view.snapshot = worker.take_initial().map(Into::into);
        let snapshot = app.view.snapshot.clone();
        app.native_worker = Some(worker);
        app.interaction.audit.enable_capture();
        assert!(app.enqueue_player_input("input:move", 1.));
        app.last_tick = std::time::Instant::now() - Duration::from_millis(20);
        app.poll_native_window(Duration::from_millis(16)).unwrap();
        observed.recv_timeout(Duration::from_secs(2)).unwrap();
        assert!(app.enqueue_player_input("input:move", 2.));
        let pending = app.interaction.pending.clone();
        app.request_native_cancel().unwrap();
        assert_eq!(
            app.application.cancel_receipt.as_ref().unwrap()["status"],
            "pending"
        );
        assert!(!app.poll_native_cancel().unwrap());
        assert!(!app.enqueue_player_input("input:move", 3.));
        assert_eq!(
            app.interaction.last_receipt.as_ref().unwrap()["code"],
            "NATIVE_WORKER_CLOSED"
        );
        app.request_native_cancel().unwrap();
        release.send(()).unwrap();
        let deadline = std::time::Instant::now() + Duration::from_secs(2);
        while !app.poll_native_cancel().unwrap() {
            assert!(std::time::Instant::now() < deadline);
            std::thread::yield_now();
        }
        assert_eq!(app.tick, 0);
        assert_eq!(app.view.snapshot, snapshot);
        assert_eq!(app.interaction.pending, pending);
        assert!(app.native_worker.is_none());
        assert!(app.application.is_closed());
        assert_eq!(
            app.application.cancel_receipt.as_ref().unwrap()["status"],
            "completed"
        );
        assert_eq!(
            app.application.cancel_receipt.as_ref().unwrap()["outcome"],
            "SDK_EXECUTION_CANCELLED"
        );
        assert_eq!(
            app.application.cancel_receipt.as_ref().unwrap()["cancelledInputs"],
            json!([{"action":"input:move","value":1.,"tick":0,"auditSequence":1}])
        );
        assert_eq!(
            app.application.cancel_receipt.as_ref().unwrap()["submittedInputCount"],
            1
        );
        assert!(app.native_submitted_inputs.is_empty());
        let audit = app.interaction.audit.report();
        assert_eq!(audit["accepted"], 2);
        assert_eq!(audit["submitted"], 1);
        assert_eq!(audit["applied"], 0);
        assert_eq!(audit["cancelled"], 1);
        assert_eq!(audit["rejected"], 1);
        assert_eq!(
            audit["accepted"].as_u64().unwrap(),
            audit["cancelled"].as_u64().unwrap() + app.interaction.pending.len() as u64
        );
        assert!(app.poll_native_cancel().unwrap());
        app.close_native_window().unwrap();
    }

    #[test]
    fn native_worker_cancel_preserves_committed_receipt_and_wakes_idle_worker() {
        let (program, scene) = fixture();
        let (send, received) = std::sync::mpsc::sync_channel(2);
        let mut worker = crate::execution_host::SimulationRunner::open_with_wake(
            program,
            scene,
            Some(Box::new(move || {
                let _ = send.try_send(());
            })),
        )
        .unwrap();
        worker
            .submit(&[json!({"action":"input:move","value":1})])
            .unwrap();
        received.recv_timeout(Duration::from_secs(2)).unwrap();
        worker.request_cancel();
        // Already committed authority remains visible despite later cancellation.
        assert_eq!(worker.poll().unwrap().unwrap().identity.tick, 1);
        assert_eq!(worker.submit(&[]).unwrap_err(), "NATIVE_WORKER_CLOSED");
        let deadline = std::time::Instant::now() + Duration::from_secs(2);
        while !worker.is_finished() {
            assert!(std::time::Instant::now() < deadline);
            std::thread::yield_now();
        }
        worker.close().unwrap();
        worker.close().unwrap();
    }

    #[test]
    fn native_worker_panic_disconnects_before_waking_owner() {
        let (program, scene) = fixture();
        let (send, received) = std::sync::mpsc::sync_channel(1);
        let mut worker = crate::execution_host::SimulationRunner::open_with_probe(
            program,
            scene,
            Some(Box::new(move || {
                let _ = send.try_send(());
            })),
            Some(Box::new(|_, _| panic!("injected worker panic"))),
        )
        .unwrap();
        worker.submit(&[]).unwrap();
        received.recv_timeout(Duration::from_secs(2)).unwrap();
        assert_eq!(worker.poll().err().as_deref(), Some("NATIVE_WORKER_EXIT"));
        assert_eq!(worker.close().unwrap_err(), "NATIVE_WORKER_PANIC");
        worker.close().unwrap();
    }
    #[test]
    fn native_worker_commits_ordered_ticks_and_closes_inflight_guest() {
        use crate::execution_host::SimulationRunner;
        use std::time::Instant;
        let (program, scene) = fixture();
        let mut reference = ExecutionOwner::open(&program, &scene).unwrap();
        let mut worker = SimulationRunner::open(program.clone(), scene.clone()).unwrap();
        let mut snapshot = worker.take_initial().unwrap();
        assert_eq!(
            snapshot["payload"],
            reference.visual.snapshot(&reference.source)["payload"]
        );
        for tick in 0..8 {
            let inputs = vec![json!({"action":"input:move","value":if tick < 4 {1} else {0}})];
            worker.submit(&inputs).unwrap();
            assert!(worker.in_flight());
            assert_eq!(worker.submit(&inputs).unwrap_err(), "NATIVE_WORKER_BUSY");
            reference.step(&inputs).unwrap();
            let deadline = Instant::now() + Duration::from_secs(2);
            let frame = loop {
                if let Some(frame) = worker.poll().unwrap() {
                    break frame;
                }
                assert!(Instant::now() < deadline);
                std::thread::yield_now();
            };
            assert_eq!(frame.identity.tick, reference.tick());
            if let Some(changed) = frame.snapshot {
                snapshot = changed;
            } else {
                assert!(tick >= 4);
            }
            assert_eq!(
                snapshot["payload"],
                reference.visual.snapshot(&reference.source)["payload"]
            );
        }
        assert_eq!(
            worker.submit(&vec![json!({}); 257]).unwrap_err(),
            "NATIVE_INPUT_QUEUE_LIMIT"
        );
        worker.close().unwrap();
        worker.close().unwrap();
        assert_eq!(worker.submit(&[]).unwrap_err(), "NATIVE_WORKER_CLOSED");
        let mut slow = program;
        slow["program"]["modules"][0]["code"] =
            json!("exports.movement={onFixedUpdate(){while(true){}}};");
        let mut worker = SimulationRunner::open(slow, scene).unwrap();
        worker.submit(&[]).unwrap();
        std::thread::sleep(Duration::from_millis(30));
        let started = Instant::now();
        worker.close().unwrap();
        assert!(started.elapsed() < Duration::from_millis(500));
    }
    #[test]
    fn native_window_poll_is_nonblocking_bounded_and_stops_at_capture_tick() {
        let (program, scene) = fixture();
        let package:crate::package::PlayerPackage=serde_json::from_value(json!({"schemaVersion":"3.0.0","sdkVersion":"game-sdk/2","kind":"ai-game-studio/player-package","project":{"id":"fixture:game","name":"Fixture","version":"1"},"scene":scene,"runtime":{"tickRate":60,"manifest":{},"modules":[],"memoryBytes":67108864,"stackBytes":1048576,"native":program}})).unwrap();
        let mut app = crate::GameHost::new(package, std::path::PathBuf::new());
        let mut worker =
            crate::execution_host::SimulationRunner::open(program.clone(), scene.clone())
                .unwrap();
        app.view.snapshot = worker.take_initial().map(Into::into);
        app.native_worker = Some(worker);
        app.interaction.audit.enable_capture();
        let interval = Duration::from_millis(16);
        // Shared schedule v1 protects debt above 100ms. This case exercises
        // ordinary bounded dispatch; the explicit overload case below retains
        // the former 320ms stimulus and verifies its new recovery contract.
        app.last_tick = std::time::Instant::now() - interval * 2;
        app.smoke_tick = Some(4);
        assert!(app.enqueue_player_input("input:move", 1.));
        let deadline = std::time::Instant::now() + Duration::from_secs(2);
        while app.tick < 4 {
            app.poll_native_window(interval).unwrap();
            assert!(std::time::Instant::now() < deadline);
            std::thread::yield_now();
        }
        for _ in 0..20 {
            app.poll_native_window(interval).unwrap();
        }
        assert_eq!(app.tick, 4);
        assert_eq!(
            app.view.snapshot.as_ref().unwrap().observe()["payload"]["drawables"][0]["transform2d"]
                ["position"],
            json!([4., 0.])
        );
        assert!(app.native_worker.is_some());
        // Focus loss is a control fence behind the already accepted full frame.
        app.smoke_tick = Some(6);
        app.interaction.hold("input:move", "input:move", 1.);
        app.interaction.hold("Mouse0", "input:move", 1.);
        for _ in 0..256 {
            assert!(app.enqueue_player_input("input:move", 1.));
        }
        let accepted = app.interaction.pending.clone();
        app.release_player_focus();
        app.release_player_focus();
        assert_eq!(app.interaction.pending, accepted);
        assert_eq!(app.interaction.pending_releases().len(), 1);
        assert!(app.interaction.held_count() == 0);
        assert!(!app.interaction.held("Mouse0"));
        let deadline = std::time::Instant::now() + Duration::from_secs(2);
        while app.tick < 6 {
            app.poll_native_window(interval).unwrap();
            assert!(std::time::Instant::now() < deadline);
            std::thread::yield_now();
        }
        assert!(app.interaction.pending_releases().is_empty());
        assert_eq!(
            app.view.snapshot.as_ref().unwrap().observe()["payload"]["drawables"][0]["transform2d"]
                ["position"],
            json!([5., 0.])
        );
        let audit = app.interaction.audit.report();
        assert_eq!(audit["accepted"], 258);
        assert_eq!(audit["submitted"], 258);
        assert_eq!(audit["applied"], 258);
        assert_eq!(audit["cancelled"], 0);
        assert_eq!(audit["queuePeak"], 256);
        assert_eq!(audit["truncatedEvents"], 0);
        let events = audit["events"].as_array().unwrap();
        let accepted_ids = events
            .iter()
            .filter(|e| e["stage"] == "accepted")
            .map(|e| e["sequence"].as_u64().unwrap())
            .collect::<Vec<_>>();
        let applied_ids = events
            .iter()
            .filter(|e| e["stage"] == "applied")
            .map(|e| e["sequence"].as_u64().unwrap())
            .collect::<Vec<_>>();
        assert_eq!(accepted_ids, (1..=258).collect::<Vec<_>>());
        assert_eq!(applied_ids, accepted_ids);
        assert!(
            events
                .windows(2)
                .all(|e| e[0]["atMicros"].as_u64() <= e[1]["atMicros"].as_u64())
        );
        assert_eq!(
            events
                .iter()
                .filter(|e| e["origin"] == "focus_release")
                .count(),
            1
        );
        app.smoke_tick = None;
        app.poll_native_window(interval).unwrap();
        let deadline = std::time::Instant::now() + Duration::from_secs(2);
        while !app.native_worker.as_ref().unwrap().in_flight() {
            app.poll_native_window(interval).unwrap();
            assert!(std::time::Instant::now() < deadline);
            std::thread::yield_now();
        }
        assert!(app.native_worker.as_ref().unwrap().in_flight());
        app.application.schedule.pause(std::time::Instant::now());
        assert_eq!(app.application.schedule.step(true), Err("NATIVE_CONTROL_BUSY"));
        let deadline = std::time::Instant::now() + Duration::from_secs(2);
        while app.native_worker.as_ref().unwrap().in_flight() {
            app.poll_native_window(interval).unwrap();
            assert!(std::time::Instant::now() < deadline);
            std::thread::yield_now();
        }
        assert_eq!(app.tick, 7);
        app.application.schedule.step(false).unwrap();
        assert_eq!(app.application.schedule.step(false), Err("NATIVE_CONTROL_BUSY"));
        let deadline = std::time::Instant::now() + Duration::from_secs(2);
        while app.tick < 8 {
            app.poll_native_window(interval).unwrap();
            assert!(std::time::Instant::now() < deadline);
            std::thread::yield_now();
        }
        for _ in 0..20 {
            app.poll_native_window(interval).unwrap();
        }
        assert_eq!(app.tick, 8);
        app.application.schedule
            .resume(std::time::Instant::now(), &mut app.last_tick)
            .unwrap();
        app.native_worker.take().unwrap().close().unwrap();
        let mut slow = program;
        slow["program"]["modules"][0]["code"] =
            json!("exports.movement={onFixedUpdate(){while(true){}}};");
        app.native_worker =
            Some(crate::execution_host::SimulationRunner::open(slow, scene).unwrap());
        app.tick = 0;
        app.smoke_tick = None;
        let deadline = std::time::Instant::now() + Duration::from_secs(2);
        while !app.native_worker.as_ref().unwrap().in_flight() {
            app.poll_native_window(interval).unwrap();
            assert!(std::time::Instant::now() < deadline);
            std::thread::yield_now();
        }
        let started = std::time::Instant::now();
        app.poll_native_window(interval).unwrap();
        app.poll_native_window(interval).unwrap();
        for _ in 0..256 {
            assert!(app.enqueue_player_input("input:move", 1.));
        }
        assert!(!app.enqueue_player_input("input:move", 2.));
        assert_eq!(app.interaction.pending.len(), 256);
        assert_eq!(app.interaction.rejections, 1);
        assert_eq!(
            app.interaction.last_receipt.as_ref().unwrap()["code"],
            "NATIVE_INPUT_QUEUE_LIMIT"
        );
        assert!(started.elapsed() < Duration::from_millis(100));
        app.native_worker.take().unwrap().close().unwrap();
    }
    #[test]
    fn native_window_overload_retains_input_until_explicit_step_recovery() {
        let (program, scene) = fixture();
        let package: crate::package::PlayerPackage = serde_json::from_value(json!({"schemaVersion":"3.0.0","sdkVersion":"game-sdk/2","kind":"ai-game-studio/player-package","project":{"id":"fixture:game","name":"Fixture","version":"1"},"scene":scene,"runtime":{"tickRate":60,"manifest":{},"modules":[],"memoryBytes":67108864,"stackBytes":1048576,"native":program}})).unwrap();
        let mut app = crate::GameHost::new(package, std::path::PathBuf::new());
        let mut worker =
            crate::execution_host::SimulationRunner::open(program, scene).unwrap();
        app.view.snapshot = worker.take_initial().map(Into::into);
        app.native_worker = Some(worker);
        app.interaction.audit.enable_capture();
        let interval = Duration::from_millis(16);
        app.last_tick = std::time::Instant::now() - interval * 20;
        assert!(app.enqueue_player_input("input:move", 1.));
        app.poll_native_window(interval).unwrap();
        assert!(app.application.schedule.overloaded());
        assert!(app.application.schedule.paused());
        assert_eq!(app.tick, 0);
        assert_eq!(app.interaction.pending.len(), 1);
        assert!(!app.native_worker.as_ref().unwrap().in_flight());
        assert_eq!(
            app.application.schedule
                .resume(std::time::Instant::now(), &mut app.last_tick),
            Err("HOST_SCHEDULE_OVERLOAD_DEBT")
        );
        for target in 1..=15 {
            app.application.schedule.step(false).unwrap();
            let deadline = std::time::Instant::now() + Duration::from_secs(2);
            while app.tick < target {
                app.poll_native_window(interval).unwrap();
                assert!(std::time::Instant::now() < deadline);
                std::thread::yield_now();
            }
        }
        assert!(app.interaction.pending.is_empty());
        assert_eq!(app.interaction.audit.report()["applied"], 1);
        app.application.schedule
            .resume(std::time::Instant::now(), &mut app.last_tick)
            .unwrap();
        assert!(!app.application.schedule.paused());
        assert!(!app.application.schedule.overloaded());
        app.native_worker.take().unwrap().close().unwrap();
    }
    #[test]
    fn native_player_live_steps_reuse_host_and_render_cache() {
        let (program, scene) = fixture();
        let package:crate::package::PlayerPackage=serde_json::from_value(json!({"schemaVersion":"3.0.0","sdkVersion":"game-sdk/2","kind":"ai-game-studio/player-package","project":{"id":"fixture:game","name":"Fixture","version":"1"},"scene":scene,"runtime":{"tickRate":60,"manifest":{},"modules":[],"memoryBytes":67108864,"stackBytes":1048576,"native":program}})).unwrap();
        let mut app = crate::GameHost::new(package, std::path::PathBuf::new());
        app.interaction
            .pending
            .push(json!({"action":"input:move","value":1}));
        let mut native = ExecutionOwner::open(
            app.package.runtime.native.as_ref().unwrap(),
            &app.package.scene,
        )
        .unwrap();
        for _ in 0..2 {
            native.step(&app.interaction.pending).unwrap();
            app.interaction.pending.clear();
        }
        assert_eq!(native.tick(), 2);
        assert_eq!(native.session.work().module_compilations, 1);
        assert_eq!(native.visual.scene.converted, 5);
        app.interaction
            .pending
            .push(json!({"action":"input:move","value":0}));
        for _ in 0..3 {
            native.step(&app.interaction.pending).unwrap();
            app.interaction.pending.clear();
        }
        assert_eq!(native.visual.scene.converted, 5);
        assert_eq!(native.session.work().module_compilations, 1);
        let frame = native.visual.snapshot(&native.source);
        assert_eq!(frame["tick"], 5);
        assert_eq!(
            frame["payload"]["drawables"][0]["transform2d"]["position"],
            json!([2., 0.])
        );
        assert!(app.action_for_key(&ai_game_platform_drivers::window::key_code(winit::keyboard::KeyCode::KeyA)).is_none());
        assert!(app.interaction.binding("Mouse0").is_none());
    }
    #[test]
    fn native_player_rejects_mismatched_scene_and_bad_input_before_tick() {
        let (mut old_program, source) = fixture();
        old_program["version"] = json!("native-player/1");
        assert!(ExecutionOwner::open(&old_program, &source).is_err());
        let (program, mut scene) = fixture();
        scene["objects"][1]["components"][0]["data"]["position"]["x"] = json!(9);
        assert!(
            ExecutionOwner::open(&program, &scene)
                .err()
                .unwrap()
                .contains("SCENE_PROGRAM_CONFLICT")
        );
        let (program, scene) = fixture();
        let mut player = ExecutionOwner::open(&program, &scene).unwrap();
        let before = player.session.diagnostic_checkpoint();
        assert!(
            player
                .step(&[json!({"action":"input:other","value":1})])
                .is_err()
        );
        assert_eq!(player.session.diagnostic_checkpoint(), before);
    }
}
