//! Opt-in native commit collection, independent of presentation sampling.
use serde_json::Value;
use std::{
    ffi::OsString,
    time::{Duration, Instant},
};

pub(crate) const TIMEOUT: Duration = Duration::from_secs(180);

pub(crate) fn selected(arguments: &[OsString], native: bool) -> Result<Option<u64>, String> {
    let positions: Vec<_> = arguments
        .iter()
        .enumerate()
        .filter(|(_, a)| *a == "--profile-commits")
        .map(|(i, _)| i)
        .collect();
    if positions.is_empty() {
        return Ok(None);
    }
    if !native
        || positions.len() != 1
        || !arguments.iter().any(|a| a == "--native-window-input-trace")
        || arguments.iter().any(|a| {
            a.to_str().is_some_and(|s| s.starts_with("--smoke"))
                || [
                    "--profile-frames",
                    "--native-debug-controls",
                    "--native-window-input-probe",
                    "--native-window-input-hold",
                    "--player-control-stdio",
                    "--player-diagnostics-stdio",
                    "--audio-device-stdio",
                ]
                .iter()
                .any(|s| a == s)
        })
    {
        return Err("PLAYER_COMMIT_PROFILE_SELECTION".into());
    }
    let limit = arguments
        .get(positions[0] + 1)
        .and_then(|a| a.to_str()?.parse::<u64>().ok())
        .filter(|n| (1..=4200).contains(n))
        .ok_or("--profile-commits requires 1..4200 native commits")?;
    Ok(Some(limit))
}

pub(crate) fn deadline(start: Instant) -> Instant {
    start + TIMEOUT
}

pub(crate) fn with_deadline(
    flow: winit::event_loop::ControlFlow,
    start: Instant,
) -> winit::event_loop::ControlFlow {
    use winit::event_loop::ControlFlow;
    match flow {
        ControlFlow::WaitUntil(at) => ControlFlow::WaitUntil(at.min(deadline(start))),
        ControlFlow::Wait => ControlFlow::WaitUntil(deadline(start)),
        other => other,
    }
}

pub(crate) fn complete(
    ledger: Option<&Value>,
    target: u64,
    worker_closed: bool,
    target_reached: bool,
) -> Result<(), String> {
    let r = ledger.ok_or("PLAYER_COMMIT_PROFILE_LEDGER_MISSING")?;
    if !worker_closed
        || !target_reached
        || r["status"] != "MEASURED"
        || r["failure"] != Value::Null
        || r["omitted"] != 0
        || r["beforeTick"] != 0
        || r["afterTick"].as_u64().is_none_or(|tick| tick < target)
    {
        return Err("PLAYER_COMMIT_PROFILE_INCOMPLETE".into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn args(flags: &[&str]) -> Vec<OsString> {
        flags.iter().map(OsString::from).collect()
    }
    #[test]
    fn selection_is_opt_in_and_rejects_conflicting_modes() {
        assert_eq!(selected(&args(&["player"]), false).unwrap(), None);
        for extra in [
            "--smoke",
            "--smoke-tick",
            "--smoke-scheduling-probe",
            "--profile-frames",
            "--native-debug-controls",
            "--native-window-input-probe",
            "--native-window-input-hold",
            "--player-control-stdio",
            "--player-diagnostics-stdio",
            "--audio-device-stdio",
            "--profile-commits",
        ] {
            assert!(
                selected(
                    &args(&[
                        "--native-window-input-trace",
                        "--profile-commits",
                        "4200",
                        extra
                    ]),
                    true
                )
                .is_err(),
                "{extra}"
            );
        }
        assert!(selected(&args(&["--profile-commits", "4200"]), true).is_err());
        assert!(
            selected(
                &args(&["--native-window-input-trace", "--profile-commits", "4200"]),
                false
            )
            .is_err()
        );
    }
    #[test]
    fn target_and_watchdog_are_bounded() {
        for n in ["1", "4200"] {
            assert_eq!(
                selected(
                    &args(&["--native-window-input-trace", "--profile-commits", n]),
                    true
                )
                .unwrap(),
                Some(n.parse().unwrap())
            );
        }
        for n in ["0", "4201", "-1", "1.5", "18446744073709551616", "no"] {
            assert!(
                selected(
                    &args(&["--native-window-input-trace", "--profile-commits", n]),
                    true
                )
                .is_err()
            );
        }
        assert!(
            selected(
                &args(&["--native-window-input-trace", "--profile-commits"]),
                true
            )
            .is_err()
        );
        let start = Instant::now();
        assert_eq!(
            deadline(start).duration_since(start),
            Duration::from_secs(180)
        );
        use winit::event_loop::ControlFlow;
        assert_eq!(
            with_deadline(ControlFlow::Wait, start),
            ControlFlow::WaitUntil(deadline(start))
        );
        assert_eq!(with_deadline(ControlFlow::Poll, start), ControlFlow::Poll);
        for seconds in [1, 179, 180, 181] {
            assert_eq!(
                with_deadline(
                    ControlFlow::WaitUntil(start + Duration::from_secs(seconds)),
                    start
                ),
                ControlFlow::WaitUntil(start + Duration::from_secs(seconds.min(180)))
            );
        }
        // Exercise the actual scheduled worker, including delayed window delivery.
        // The owner must stop admitting work before the window begins teardown.
        let (program, scene) = crate::application_execution_tests::tests::fixture();
        let ledger = crate::commit_ledger::Shared::new();
        let mut worker = crate::execution_host::SimulationRunner::open_with_commit_ledger(
            program,
            scene,
            None,
            None,
            None,
            None,
            false,
            false,
            false,
            Some(ledger.clone()),
        )
        .unwrap();
        let control = worker
            .activate_dispatch(0, ai_game_interaction::audit::NativeInputAudit::default())
            .unwrap();
        control.stop_at(Some(2));
        control.resume().unwrap();
        let end = Instant::now() + Duration::from_secs(5);
        while control.report()["tick"] != 2 {
            assert!(Instant::now() < end, "target dispatch timeout");
            std::thread::sleep(Duration::from_millis(1));
        }
        std::thread::sleep(Duration::from_millis(50));
        assert!(control.paused());
        assert_eq!(ledger.frontier(), 2);
        assert_eq!(worker.poll().unwrap().unwrap().identity.tick, 1);
        assert_eq!(worker.poll().unwrap().unwrap().identity.tick, 2);
        assert!(worker.poll().unwrap().is_none());
        assert!(!worker.tick_in_flight());
        worker.close().unwrap();
        assert!(worker.is_finished());
        assert!(complete(Some(&ledger.report()), 2, true, true).is_ok());
        assert_eq!(ledger.report()["afterTick"], 2);
    }
    #[test]
    fn premature_close_failure_and_worker_ownership_cannot_report_success() {
        let ledger = crate::commit_ledger::Shared::new();
        ledger.bind("s", "r", 0);
        ledger.commit("s", "r", 1, Duration::ZERO);
        assert!(complete(Some(&ledger.report()), 2, true, true).is_err());
        assert!(complete(Some(&ledger.report()), 1, false, true).is_err());
        assert!(complete(None, 1, true, true).is_err());
        assert!(complete(Some(&ledger.report()), 1, true, true).is_ok());
        // Worker completion during manual close cannot substitute for target-driven exit.
        assert!(complete(Some(&ledger.report()), 1, true, false).is_err());
        for (key, value) in [
            ("status", serde_json::json!("TRUNCATED")),
            ("omitted", serde_json::json!(1)),
            ("beforeTick", serde_json::json!(1)),
            ("failure", serde_json::json!("STEP_FAILED")),
        ] {
            let mut r = ledger.report();
            r[key] = value;
            assert!(complete(Some(&r), 1, true, true).is_err());
        }
        ledger.fail("STATE_REPLACED");
        assert!(complete(Some(&ledger.report()), 1, true, true).is_err());
    }
}
