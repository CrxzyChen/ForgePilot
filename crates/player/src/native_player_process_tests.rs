use super::*;
use std::collections::BTreeMap;

#[test]
fn player_process_disabled_paths_never_sample_and_failed_sample_stops_observation() {
    let (program, scene) = motion_fixture(false, true);
    for motion in [false, true] {
        let mut player = ExecutionOwner::open(&program, &scene).unwrap();
        let (_, process) = player
            .observe_ticks_with_process(121, &BTreeMap::new(), motion, false, |_| {
                panic!("disabled sampler called")
            })
            .unwrap();
        assert!(process.is_none());
        assert_eq!(player.tick(), 121);
    }
    let mut player = ExecutionOwner::open(&program, &scene).unwrap();
    let mut calls = Vec::new();
    assert_eq!(
        player
            .observe_ticks_with_process(121, &BTreeMap::new(), true, true, |step| {
                calls.push(step);
                Err("actual diagnostic failure".into())
            })
            .unwrap_err(),
        "actual diagnostic failure"
    );
    assert_eq!(calls, [120]);
    assert_eq!(player.tick(), 120);
}

#[test]
fn player_process_selection_is_strict_before_steps() {
    let (program, scene) = motion_fixture(false, true);
    for selection in [
        Value::Null,
        json!(false),
        json!(1),
        json!({}),
        json!([]),
        json!("unknown"),
    ] {
        assert_eq!(
            crate::diagnostics::execution::observe(
                &program,
                &scene,
                Some(&json!({"ticks":1,"observeProcessWork":selection}))
            )
            .unwrap_err(),
            "NATIVE_PLAYER_PROCESS_WORK_SELECTION"
        );
    }
    #[cfg(not(windows))]
    assert_eq!(
        crate::diagnostics::execution::observe(
            &program,
            &scene,
            Some(&json!({"ticks":1,"observeProcessWork":"native-player-process-work/1"}))
        )
        .unwrap_err(),
        "NATIVE_PLAYER_PROCESS_WORK_UNSUPPORTED"
    );
}

#[cfg(windows)]
fn check_snapshot(snapshot: &Value, steps: u64) {
    assert_eq!(snapshot.as_object().unwrap().len(), 4);
    assert_eq!(snapshot["completed_steps"], steps);
    let cpu = snapshot["cpu_ms"].as_f64().unwrap();
    assert!(cpu.is_finite() && cpu >= 0.);
    let rss = snapshot["rss_bytes"].as_u64().unwrap();
    let peak = snapshot["peak_rss_bytes"].as_u64().unwrap();
    assert!(rss > 0 && peak >= rss && peak <= 9_007_199_254_740_991);
}

#[cfg(windows)]
#[test]
fn player_process_actual_samples_preserve_complete_solver_script_world_save() {
    for three in [false, true] {
        let (program, scene) = motion_fixture(three, true);
        let mut plain = ExecutionOwner::open(&program, &scene).unwrap();
        let mut observed = ExecutionOwner::open(&program, &scene).unwrap();
        let frames = BTreeMap::new();
        plain.observe_ticks(121, &frames, false).unwrap();
        let (motion, process) = observed
            .observe_ticks_with_process(
                121,
                &frames,
                true,
                true,
                crate::diagnostics::execution::process_work::snapshot,
            )
            .unwrap();
        assert_eq!(motion.unwrap()["ticks"].as_array().unwrap().len(), 121);
        let process = process.unwrap();
        assert_eq!(process.as_object().unwrap().len(), 3);
        assert_eq!(process["version"], "native-player-process-work/1");
        check_snapshot(&process["warm"], 120);
        check_snapshot(&process["final"], 121);
        assert!(
            process["final"]["cpu_ms"].as_f64().unwrap()
                >= process["warm"]["cpu_ms"].as_f64().unwrap()
        );
        assert!(
            process["final"]["peak_rss_bytes"].as_u64().unwrap()
                >= process["warm"]["peak_rss_bytes"].as_u64().unwrap()
        );
        assert_eq!(complete(&observed), complete(&plain));
        for _ in 0..32 {
            plain.step(&[]).unwrap();
            observed.step(&[]).unwrap();
        }
        assert_eq!(complete(&observed), complete(&plain));
        let mut short = crate::diagnostics::execution::observe(
            &program,
            &scene,
            Some(&json!({"ticks":3,"observeProcessWork":"native-player-process-work/1"})),
        )
        .unwrap();
        assert!(short["process_work"]["warm"].is_null());
        check_snapshot(&short["process_work"]["final"], 3);
        assert!(short.get("motion_work").is_none());
        short.as_object_mut().unwrap().remove("process_work");
        let plain = crate::diagnostics::execution::observe(&program, &scene, Some(&json!({"ticks":3}))).unwrap();
        short["renderSnapshot"]["sessionId"] = plain["renderSnapshot"]["sessionId"].clone();
        assert_eq!(short, plain);
    }
}
