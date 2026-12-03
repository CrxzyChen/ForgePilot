use super::*;

#[test]
fn physical_release_during_scene_handoff_seeds_zero_but_preserves_held_keys() {
    for release in [false, true] {
        let (mut app, root, _) = app();
        let (program, scene) = crate::application_scene_tests::tests::fixture();
        app.package.runtime.native = Some(program.clone());
        app.package.scene = scene.clone();
        app.interaction = ai_game_interaction::actions::Actions::new(
            app.package
                .input_actions
                .iter()
                .map(|a| (a.id.clone(), a.keys.clone()))
                .collect(),
            app.package
                .runtime
                .native
                .as_ref()
                .map(|p| p["program"]["input_actions"].clone()),
        );
        let mut worker = SimulationRunner::open_with_persistence(
            program,
            scene,
            None,
            None,
            Some(SaveConfiguration {
                root: root.clone(),
                game_id: "fixture:game".into(),
            }),
        )
        .unwrap();
        app.native_commit_identity = Some(worker.initial_identity().clone());
        app.view.snapshot = worker.take_initial().map(Into::into);
        let control = worker
            .activate_dispatch(0, app.interaction.audit.clone())
            .unwrap();
        app.native_worker = Some(worker);
        app.application.schedule.bind(control.clone());
        assert!(app.enqueue_player_input("input:move", 3.));
        app.interaction.hold("input:move", "input:move", 3.);
        control.step().unwrap();
        let deadline = Instant::now() + Duration::from_secs(5);
        while control.report()["awaitingRestore"] != true {
            assert!(Instant::now() < deadline);
            std::thread::sleep(Duration::from_millis(1));
        }
        if release {
            app.release_player_key("input:move");
            assert!(!app.interaction.held("input:move"));
            assert_eq!(
                app.interaction.last_receipt.as_ref().unwrap()["code"],
                "NATIVE_WORLD_TRANSITION"
            );
            assert!(app.interaction.pending_releases().contains("input:move"));
            let rejected = app.interaction.rejections;
            app.release_player_key("input:move");
            assert_eq!(
                app.interaction.rejections, rejected,
                "duplicate release must be inert"
            );
        }
        until(&mut app, |a| {
            a.native_commit_identity
                .as_ref()
                .is_some_and(|i| i.generation == 2)
        });
        assert!(app.interaction.pending_releases().is_empty());
        assert_eq!(control.report()["awaitingRestore"], false);
        control.step().unwrap();
        until(&mut app, |a| a.tick == 1);
        let snapshot = app.view.snapshot.as_ref().unwrap().observe();
        let actor = snapshot["payload"]["drawables"]
            .as_array()
            .unwrap()
            .iter()
            .find(|v| v["objectId"] == "fixture:actor")
            .unwrap();
        assert_eq!(
            actor["transform2d"]["position"][0],
            if release { 0. } else { 3. }
        );
        assert_eq!(
            app.application.persistence
                .receipts
                .iter()
                .filter(|r| r["status"] == "switched")
                .count(),
            1
        );
        identity_cleanup(app, root);
    }
}

#[test]
fn physical_release_queue_pressure_retries_before_new_input_and_after_save() {
    for pointer in [false, true] {
        let (mut app, root, _) = app_with_code(
            "exports.movement={onFixedUpdate(ctx){ctx.writeField('fixture:actor','instance:transform','/position/x',ctx.readInput('input:move')||0);}};",
        );
        app.native_commit_identity = Some(
            app.native_worker
                .as_ref()
                .unwrap()
                .initial_identity()
                .clone(),
        );
        let control = app
            .native_worker
            .as_mut()
            .unwrap()
            .activate_dispatch(0, app.interaction.audit.clone())
            .unwrap();
        app.application.schedule.bind(control.clone());
        for _ in 0..256 {
            assert!(app.enqueue_player_input("input:move", 1.));
        }
        if pointer {
            app.interaction.hold("Mouse0", "input:move", 1.);
            app.release_player_pointer();
        } else {
            app.interaction.hold("input:move", "input:move", 1.);
            app.release_player_key("input:move");
        }
        assert!(app.interaction.held_count() == 0 && !app.interaction.held("Mouse0"));
        assert!(app.interaction.pending_releases().contains("input:move"));
        assert_eq!(
            app.interaction.last_receipt.as_ref().unwrap()["code"],
            "NATIVE_INPUT_QUEUE_LIMIT"
        );
        assert!(
            !app.enqueue_player_input("input:move", 7.),
            "new press must not overtake the release"
        );
        assert_eq!(control.report()["ownedInputs"], 256);
        control.save("release:save", "release", false).unwrap();
        until(&mut app, |a| {
            a.application.persistence
                .receipts
                .iter()
                .any(|r| r["status"] == "saved")
        });
        assert!(
            app.interaction.pending_releases().contains("input:move"),
            "saving must retain the release fence"
        );
        control.step().unwrap();
        until(&mut app, |a| a.tick == 1);
        app.flush_focus_releases();
        assert!(app.interaction.pending_releases().is_empty());
        control.step().unwrap();
        until(&mut app, |a| a.tick == 2);
        let snapshot = app.view.snapshot.as_ref().unwrap().observe();
        let actor = snapshot["payload"]["drawables"]
            .as_array()
            .unwrap()
            .iter()
            .find(|v| v["objectId"] == "fixture:actor")
            .unwrap();
        assert_eq!(actor["transform2d"]["position"][0], 0.);
        let audit = app.interaction.audit.report();
        assert_eq!(audit["applied"], 257);
        app.release_player_focus();
        app.release_player_key("input:move");
        app.release_player_pointer();
        assert_eq!(app.interaction.audit.report()["accepted"], 257);
        identity_cleanup(app, root);
    }
}

#[test]
fn physical_release_terminal_session_does_not_create_retry_owners() {
    for failed in [false, true] {
        let (mut app, root, _) = app();
        let control = app
            .native_worker
            .as_mut()
            .unwrap()
            .activate_dispatch(0, app.interaction.audit.clone())
            .unwrap();
        app.interaction.hold("input:move", "input:move", 1.);
        app.interaction.hold("Mouse0", "input:move", 1.);
        if failed {
            app.application.replacement.stop("fixture:failed", false);
        } else {
            control.cancel();
        }
        app.release_player_key("input:move");
        app.release_player_pointer();
        assert!(app.interaction.held_count() == 0 && !app.interaction.held("Mouse0"));
        assert!(app.interaction.pending_releases().is_empty());
        assert_eq!(
            app.interaction.last_receipt.as_ref().unwrap()["code"],
            if failed {
                "SDK_SESSION_FAILED"
            } else {
                "NATIVE_WORKER_CLOSED"
            }
        );
        identity_cleanup(app, root);
    }
}
