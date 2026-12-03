//! Test-only bridge between the pre-C04 counter origin and the actual moved
//! solver's canonical capture. Never installed into a runtime or used by hosts.
use super::*;
use crate::execution::BackendWork;

fn previous_count(actual: u64, stages: &[&str]) -> u64 {
    assert_eq!(actual, 1, "the canonical capture is real and must remain visible");
    for required in ["restore-solver-untrusted-decode", "restore-solver-prepared-transfer"] {
        assert_eq!(stages.iter().filter(|s| **s == required).count(), 1);
    }
    assert!(!stages.iter().any(|s| matches!(*s, "restore-solver-intermediate-encode" | "restore-solver-internal-decode")));
    actual - 1
}

pub(super) struct PriorCaptureOrigin<'a> {
    runtime: &'a WorldRuntime,
    stages: &'a [&'static str],
}
impl<'a> PriorCaptureOrigin<'a> {
    pub(super) fn verified(runtime: &'a WorldRuntime, stages: &'a [&'static str]) -> Self {
        previous_count(runtime.backend_work().physics.unwrap().cold_checkpoint_captures, stages);
        Self { runtime, stages }
    }
    pub(super) fn backend_work(&self) -> BackendWork {
        let mut work = self.runtime.backend_work();
        let physics = work.physics.as_mut().unwrap();
        physics.cold_checkpoint_captures = previous_count(physics.cold_checkpoint_captures, self.stages);
        work
    }
}

#[test]
fn prior_capture_origin_rejects_missing_extra_or_reencoded_work() {
    let valid = ["restore-solver-untrusted-decode", "restore-solver-prepared-transfer"];
    assert_eq!(previous_count(1, &valid), 0);
    for count in [0, 2, u64::MAX] {
        assert!(std::panic::catch_unwind(|| previous_count(count, &valid)).is_err());
    }
    for stages in [vec![], vec![valid[0]], vec![valid[1]], vec![valid[0],valid[0],valid[1]],
        vec![valid[0],valid[1],valid[1]], vec![valid[0],valid[1],"restore-solver-intermediate-encode"],
        vec![valid[0],valid[1],"restore-solver-internal-decode"]] {
        assert!(std::panic::catch_unwind(|| previous_count(1, &stages)).is_err());
    }
}
