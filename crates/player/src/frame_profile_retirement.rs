//! Ordered retirement after an explicit bounded frame window, never during play.
use std::time::{Duration, Instant};

pub(crate) const LIMIT: Duration = Duration::from_millis(1500);

pub(crate) fn selected(profile: bool, native: bool, reached: bool, interrupted: bool) -> bool {
    profile && native && reached && !interrupted
}

/// The receiver must consume normal validated deliveries and return whether the
/// paused owner still has work. Errors are preserved; callers still retire it.
pub(crate) fn drain(
    deadline: Instant,
    mut receive: impl FnMut() -> Result<bool, String>,
) -> Result<(), String> {
    loop {
        if Instant::now() >= deadline {
            return Err("PLAYER_FRAME_PROFILE_DRAIN_TIMEOUT".into());
        }
        let busy = receive()?;
        if Instant::now() >= deadline {
            return Err("PLAYER_FRAME_PROFILE_DRAIN_TIMEOUT".into());
        }
        if !busy {
            return Ok(());
        }
        std::thread::sleep(Duration::from_millis(1));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn default_early_close_and_failure_do_not_select_ordered_observation_retirement() {
        assert!(selected(true, true, true, false));
        assert!(!selected(false, true, true, false));
        assert!(!selected(true, false, true, false));
        assert!(!selected(true, true, false, false));
        assert!(!selected(true, true, true, true));
        assert_eq!(LIMIT, Duration::from_millis(1500));
    }
    #[test]
    fn timeout_and_receiver_failure_are_not_success() {
        assert_eq!(
            drain(Instant::now(), || panic!("expired receiver called")),
            Err("PLAYER_FRAME_PROFILE_DRAIN_TIMEOUT".into())
        );
        assert_eq!(
            drain(Instant::now() + LIMIT, || Err(
                "actual-delivery-failure".into()
            )),
            Err("actual-delivery-failure".into())
        );
        assert_eq!(
            drain(Instant::now() + Duration::from_millis(1), || {
                std::thread::sleep(Duration::from_millis(5));
                Ok(false)
            }),
            Err("PLAYER_FRAME_PROFILE_DRAIN_TIMEOUT".into())
        );
    }
    #[test]
    fn already_admitted_real_tick_commits_before_close_without_invalidating_ledger() {
        use std::sync::{
            Arc,
            atomic::{AtomicBool, Ordering},
        };
        let entered = Arc::new(AtomicBool::new(false));
        let released = Arc::new(AtomicBool::new(false));
        let (seen, release) = (entered.clone(), released.clone());
        let (program, scene) = crate::application_execution_tests::tests::fixture();
        let ledger = crate::commit_ledger::Shared::new();
        let mut worker = crate::execution_host::SimulationRunner::open_with_commit_ledger(
            program,
            scene,
            None,
            Some(Box::new(move |_, cancel| {
                seen.store(true, Ordering::SeqCst);
                let deadline = Instant::now() + Duration::from_secs(5);
                while !release.load(Ordering::SeqCst)
                    && !cancel.is_cancelled()
                    && Instant::now() < deadline
                {
                    std::thread::sleep(Duration::from_millis(1));
                }
            })),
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
        control.resume().unwrap();
        let deadline = Instant::now() + Duration::from_secs(5);
        while !entered.load(Ordering::SeqCst) {
            assert!(Instant::now() < deadline, "worker did not enter Tick");
            std::thread::sleep(Duration::from_millis(1));
        }
        control.pause();
        assert!(worker.tick_in_flight());
        assert_eq!(ledger.frontier(), 0);
        let releaser = std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(10));
            released.store(true, Ordering::SeqCst);
        });
        let mut ticks = Vec::new();
        drain(Instant::now() + LIMIT, || {
            while let Some(frame) = worker.poll()? {
                ticks.push(frame.identity.tick);
            }
            Ok(worker.in_flight())
        })
        .unwrap();
        releaser.join().unwrap();
        assert_eq!(ticks, [1]);
        assert!(control.paused());
        worker.close().unwrap();
        assert!(worker.is_finished());
        assert_eq!(ledger.report()["status"], "MEASURED");
        assert_eq!(ledger.report()["failure"], serde_json::Value::Null);
        assert_eq!(ledger.frontier(), 1);
    }
}
