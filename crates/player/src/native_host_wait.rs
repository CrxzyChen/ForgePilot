//! Bounded inclusive dispatch-to-receipt observation. Never drives scheduling.
use serde_json::{Value, json};

#[derive(Clone, Copy)]
pub(crate) enum Kind {
    Tick,
    Persistence,
    ProjectionRefresh,
}
impl Kind {
    fn name(self) -> &'static str {
        match self {
            Self::Tick => "tick",
            Self::Persistence => "persistence",
            Self::ProjectionRefresh => "projection-refresh",
        }
    }
}
#[derive(Default, Clone, Copy)]
struct Sample {
    count: u64,
    total: u128,
    max: u128,
}
#[derive(Default)]
pub(crate) struct Observation {
    active: Option<(Kind, i128)>,
    samples: [Sample; 3],
}
impl Observation {
    pub(crate) fn begin(&mut self, kind: Kind, now: i128) {
        assert!(self.active.is_none(), "single host flight");
        self.active = Some((kind, now));
    }
    pub(crate) fn finish(&mut self, now: i128) {
        if let Some((kind, start)) = self.active.take() {
            let elapsed = now.saturating_sub(start).max(0) as u128;
            let sample = &mut self.samples[kind as usize];
            sample.count = sample.count.saturating_add(1);
            sample.total = sample.total.saturating_add(elapsed);
            sample.max = sample.max.max(elapsed);
        }
    }
    pub(crate) fn report(&self, now: i128, boundary: &str) -> Value {
        let rows = [Kind::Tick, Kind::Persistence, Kind::ProjectionRefresh].map(|kind| {
            let s = self.samples[kind as usize];
            json!({"kind":kind.name(),"count":s.count,"totalMs":s.total as f64/1e6,"maxMs":s.max as f64/1e6})
        });
        json!({"version":"native-host-wait/2","boundary":boundary,
            "active":self.active.map(|(kind,start)|json!({"kind":kind.name(),"elapsedMs":now.saturating_sub(start).max(0) as f64/1e6})),
            "dispatchToReceipt":rows})
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn host_wait_keeps_exclusive_spans_and_on_demand_active_age() {
        let mut o = Observation::default();
        o.begin(Kind::Tick, 10);
        o.finish(110);
        o.begin(Kind::Persistence, 110);
        let live = o.report(1_000_110, "worker");
        assert_eq!(live["active"]["elapsedMs"], 1.0);
        assert_eq!(live["dispatchToReceipt"][1]["count"], 0);
        o.finish(2_000_110);
        o.finish(3_000_110);
        o.begin(Kind::ProjectionRefresh, 4_000_110);
        o.finish(5_000_110);
        let r = o.report(9_000_000, "fixed-period");
        assert!(r["active"].is_null());
        assert_eq!(r["dispatchToReceipt"][0]["count"], 1);
        assert_eq!(r["dispatchToReceipt"][1]["totalMs"], 2.0);
        assert_eq!(r["dispatchToReceipt"][2]["maxMs"], 1.0);
        assert!(r.to_string().len() < 1024);
    }
    #[test]
    #[should_panic(expected = "single host flight")]
    fn host_wait_rejects_overlapping_owners() {
        let mut o = Observation::default();
        o.begin(Kind::Tick, 0);
        o.begin(Kind::Persistence, 1);
    }
}
