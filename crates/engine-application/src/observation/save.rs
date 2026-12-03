//! Opt-in, bounded wall-time observation. Never participates in authoritative state.
use serde_json::json;
use std::{cell::RefCell, time::Instant};

pub use ai_game_storage::context::Stage;
const NAMES: [&str; 10] = [
    "validation",
    "checkpoint-capture",
    "checkpoint-encoding",
    "path-validation",
    "envelope-encoding",
    "file-open",
    "file-write",
    "file-sync",
    "file-rename",
    "receipt",
];
struct Observation {
    last: Instant,
    stage: Stage,
    nanos: [u128; 10],
}
impl Observation {
    fn advance(&mut self, stage: Stage, now: Instant) {
        self.nanos[self.stage as usize] += now.duration_since(self.last).as_nanos();
        self.last = now;
        self.stage = stage;
    }
}
thread_local! { static ACTIVE: RefCell<Option<Observation>> = const { RefCell::new(None) }; }

pub struct Scope {
    role: &'static str,
    id: Option<String>,
    tick: u64,
    status: &'static str,
}
impl Scope {
    pub fn start(id: &str, tick: u64) -> Self {
        Self::start_role(id, tick, "synchronous")
    }
    pub fn start_role(id: &str, tick: u64, role: &'static str) -> Self {
        let enabled =
            (super::ports().save_enabled)();
        if enabled {
            ACTIVE.with_borrow_mut(|active| {
                assert!(active.is_none(), "save observation must not nest");
                *active = Some(Observation {
                    last: Instant::now(),
                    stage: Stage::Validation,
                    nanos: [0; 10],
                });
            });
        }
        Self {
            role,
            id: enabled.then(|| id.to_owned()),
            tick,
            status: "error",
        }
    }
    pub fn complete(&mut self, saved: bool) {
        self.status = if saved { "saved" } else { "failed" };
    }
    pub fn captured(&mut self) {
        self.status = "captured";
    }
}
pub fn mark(stage: Stage) {
    ACTIVE.with_borrow_mut(|active| {
        if let Some(active) = active {
            active.advance(stage, Instant::now());
        }
    });
}
impl Drop for Scope {
    fn drop(&mut self) {
        let Some(id) = &self.id else { return };
        let mut observation = ACTIVE
            .with_borrow_mut(Option::take)
            .expect("active save observation");
        observation.advance(Stage::Receipt, Instant::now());
        let stages: Vec<_> = NAMES
            .iter()
            .zip(observation.nanos)
            .map(|(name, nanos)| json!({"stage": name, "elapsedNs": nanos as u64}))
            .collect();
        eprintln!(
            "{}",
            json!({"type":"native-save-phases", "version":1, "requestId":id,
            "captureTick":self.tick, "role":self.role, "status":self.status, "totalNs":observation.nanos.iter().sum::<u128>() as u64, "stages":stages})
        );
    }
}

#[cfg(any(test, feature = "inspection"))]
pub mod tests {
    use super::*;
    use std::time::Duration;
    #[cfg_attr(test, test)]
    pub fn stages_are_exclusive_and_repeated_stages_accumulate() {
        let start = Instant::now();
        let mut observation = Observation {
            last: start,
            stage: Stage::Validation,
            nanos: [0; 10],
        };
        observation.advance(Stage::Capture, start + Duration::from_millis(2));
        observation.advance(Stage::Validation, start + Duration::from_millis(7));
        observation.advance(Stage::Receipt, start + Duration::from_millis(10));
        assert_eq!(observation.nanos[Stage::Validation as usize], 5_000_000);
        assert_eq!(observation.nanos[Stage::Capture as usize], 5_000_000);
        assert_eq!(observation.nanos.iter().sum::<u128>(), 10_000_000);
    }
}
