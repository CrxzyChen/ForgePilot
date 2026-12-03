use serde::Serialize;
use std::time::{Duration, Instant};

/// Bounded host diagnostics. Elapsed wall time includes OS descheduling;
/// it must not be reported as CPU time or full frame time.
#[derive(Debug, Clone, Serialize)]
pub struct TickTiming {
    pub format: &'static str,
    pub records: Vec<TickDuration>,
    pub clock: TickClock,
}

#[derive(Debug, Clone, Serialize)]
pub struct TickClock {
    pub version: &'static str,
    pub origin: &'static str,
    pub status: &'static str,
    pub failure: Option<&'static str>,
}

/// Session-local observation only; never used to advance the world.
#[derive(Debug)]
pub(super) struct CompletionClock {
    origin: Instant,
    last_ns: u64,
    failure: Option<&'static str>,
}

impl CompletionClock {
    pub(super) fn new() -> Self {
        Self { origin: Instant::now(), last_ns: 0, failure: None }
    }
    pub(super) fn sample(&mut self) -> Option<String> {
        self.sample_ns(Instant::now().checked_duration_since(self.origin).map(|d| d.as_nanos()))
    }
    fn sample_ns(&mut self, value: Option<u128>) -> Option<String> {
        if self.failure.is_some() { return None; }
        let Some(value) = value else { self.failure = Some("CLOCK_UNAVAILABLE"); return None; };
        let Ok(value) = u64::try_from(value) else { self.failure = Some("CLOCK_OVERFLOW"); return None; };
        if value < self.last_ns { self.failure = Some("CLOCK_REVERSED"); return None; }
        self.last_ns = value;
        Some(value.to_string())
    }
    pub(super) fn report(&self) -> TickClock {
        TickClock { version: "native-session-timing-clock/1", origin: "NATIVE_SESSION_TIMING_ENABLED",
            status: if self.failure.is_some() { "INVALID" } else { "MEASURED" }, failure: self.failure }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct TickDuration {
    pub tick: u64,
    pub elapsed_ms: f64,
    pub committed: bool,
    pub completed_at_ns: Option<String>,
}

impl TickTiming {
    pub(super) fn new(ticks: u8, clock: TickClock) -> Self {
        Self {
            format: "native-tick-timing/1",
            records: Vec::with_capacity(usize::from(ticks)),
            clock,
        }
    }

    pub(super) fn push(&mut self, tick: u64, elapsed: Duration, committed: bool, completed_at_ns: Option<String>) {
        self.records.push(TickDuration {
            tick,
            elapsed_ms: elapsed.as_secs_f64() * 1000.0,
            committed,
            completed_at_ns,
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn completion_clock_preserves_equal_samples_and_rejects_corruption_stickily() {
        for (value, failure) in [(None, "CLOCK_UNAVAILABLE"), (Some(9), "CLOCK_REVERSED"),
            (Some(u128::from(u64::MAX) + 1), "CLOCK_OVERFLOW")] {
            let mut clock = CompletionClock::new();
            assert_eq!(clock.sample_ns(Some(10)).as_deref(), Some("10"));
            assert_eq!(clock.sample_ns(Some(10)).as_deref(), Some("10"));
            assert_eq!(clock.report().status, "MEASURED");
            assert_eq!(clock.sample_ns(value), None);
            assert_eq!(clock.report().failure, Some(failure));
            assert_eq!(clock.sample_ns(Some(20)), None);
            assert_eq!(clock.report().status, "INVALID");
        }
        let mut clock = CompletionClock::new();
        assert_eq!(clock.sample_ns(Some(u128::from(u64::MAX))).unwrap(), u64::MAX.to_string());
    }
}
