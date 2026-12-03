//! Opt-in commit history, independent of presentation and the legacy cost trace.
use serde_json::{Value, json};
use std::{
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

pub(crate) const LIMIT: usize = 180 * 240;

struct Commit {
    tick: u64,
    elapsed: Duration,
    completed_at: Option<Duration>,
}
struct Ledger {
    identity: Option<(String, String, u64)>,
    bound_at: Option<Duration>,
    last_at: Option<Duration>,
    after: u64,
    rows: Vec<Commit>,
    limit: usize,
    omitted: u64,
    failure: Option<&'static str>,
}

#[derive(Clone)]
pub(crate) struct Shared(Arc<Mutex<Ledger>>, Instant);
impl Shared {
    pub(crate) fn new() -> Self {
        Self::with_limit(LIMIT)
    }
    fn with_limit(limit: usize) -> Self {
        Self(
            Arc::new(Mutex::new(Ledger {
                identity: None,
                bound_at: None,
                last_at: None,
                after: 0,
                rows: Vec::with_capacity(limit),
                limit,
                omitted: 0,
                failure: None,
            })),
            Instant::now(),
        )
    }
    pub(crate) fn bind(&self, session: &str, revision: &str, tick: u64) {
        self.bind_at(
            session,
            revision,
            tick,
            Instant::now().checked_duration_since(self.1),
        );
    }
    fn bind_at(&self, session: &str, revision: &str, tick: u64, at: Option<Duration>) {
        let mut l = self.0.lock().expect("commit ledger lock");
        if l.identity.is_some() {
            l.failure.get_or_insert("REBIND");
            return;
        }
        l.identity = Some((session.into(), revision.into(), tick));
        l.bound_at = at;
        l.last_at = at;
        if at.is_none() {
            l.failure.get_or_insert("CLOCK_UNAVAILABLE");
        }
        l.after = tick;
    }
    pub(crate) fn commit(&self, session: &str, revision: &str, tick: u64, elapsed: Duration) {
        // Observe the successful-step hook before contending with render/report readers.
        let completed_at = Instant::now().checked_duration_since(self.1);
        crate::render_timeline::point("simulation.committed", tick);
        self.commit_at(session, revision, tick, elapsed, completed_at);
    }
    fn commit_at(
        &self,
        session: &str,
        revision: &str,
        tick: u64,
        elapsed: Duration,
        completed_at: Option<Duration>,
    ) {
        let mut l = self.0.lock().expect("commit ledger lock");
        if l.identity
            .as_ref()
            .is_none_or(|(s, r, _)| s != session || r != revision)
        {
            l.failure.get_or_insert("IDENTITY_CHANGED");
        }
        if l.after.checked_add(1) != Some(tick) {
            l.failure.get_or_insert("NONCONSECUTIVE_COMMIT");
        }
        match (completed_at, l.last_at) {
            (None, _) | (_, None) => {
                l.failure.get_or_insert("CLOCK_UNAVAILABLE");
            }
            (Some(at), Some(previous)) if at < previous => {
                l.failure.get_or_insert("CLOCK_REVERSED");
            }
            (Some(at), Some(_)) => {
                l.last_at = Some(at);
            }
        }
        l.after = tick;
        if l.rows.len() < l.limit {
            l.rows.push(Commit {
                tick,
                elapsed,
                completed_at,
            });
        } else {
            l.omitted += 1;
        }
    }
    pub(crate) fn fail(&self, reason: &'static str) {
        self.0
            .lock()
            .expect("commit ledger lock")
            .failure
            .get_or_insert(reason);
    }
    pub(crate) fn check_identity(&self, session: &str, revision: &str, tick: u64) {
        let mut l = self.0.lock().expect("commit ledger lock");
        if l.identity
            .as_ref()
            .is_none_or(|(s, r, _)| s != session || r != revision)
            || l.after != tick
        {
            l.failure.get_or_insert("STATE_REPLACED");
        }
    }
    /// O(1) cut of commits already recorded before rendering begins.
    pub(crate) fn frontier(&self) -> u64 {
        self.0.lock().expect("commit ledger lock").after
    }
    pub(crate) fn report(&self) -> Value {
        let l = self.0.lock().expect("commit ledger lock");
        json!({"version":"native-player-commit-ledger/1",
            "status":if l.failure.is_some() || l.identity.is_none() {"INVALID"} else if l.omitted > 0 {"TRUNCATED"} else {"MEASURED"},
            "session":l.identity.as_ref().map(|i|&i.0),"revision":l.identity.as_ref().map(|i|&i.1),
            "beforeTick":l.identity.as_ref().map(|i|i.2),"afterTick":l.after,
            "clock":{"version":"native-player-commit-clock/1","origin":"LEDGER_CREATION",
                "boundAtNs":l.bound_at.map(|t|t.as_nanos().to_string()),
                "scope":"Monotonic successful-step hook before ledger lock, projection and reply; not GPU or visibility."},
            "commits":l.rows.iter().map(|c|json!({"tick":c.tick,"simulationMs":c.elapsed.as_secs_f64()*1000.,
                "completedAtNs":c.completed_at.map(|t|t.as_nanos().to_string())})).collect::<Vec<_>>(),
            "rowStorageBytes":l.rows.capacity()*std::mem::size_of::<Commit>(),
            "capacity":l.limit,"omitted":l.omitted,"failure":l.failure,
            "scope":"Successful ExecutionOwner.step elapsed wall time before projection/reply. Frontier cut before render; not CPU, fullframe or performance qualification."})
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn completion_clock_rejects_missing_and_reversed_even_after_capacity() {
        for (at, reason) in [
            (None, "CLOCK_UNAVAILABLE"),
            (Some(Duration::from_nanos(9)), "CLOCK_REVERSED"),
        ] {
            let l = Shared::with_limit(1);
            l.bind_at("s", "r", 0, Some(Duration::from_nanos(10)));
            l.commit_at("s", "r", 1, Duration::ZERO, Some(Duration::from_nanos(10)));
            assert_eq!(l.report()["status"], "MEASURED"); // Equal adjacent readings are legal.
            l.commit_at("s", "r", 2, Duration::ZERO, at);
            let r = l.report();
            assert_eq!(r["status"], "INVALID");
            assert_eq!(r["failure"], reason);
            assert_eq!(r["omitted"], 1);
            assert_eq!(r["commits"][0]["completedAtNs"], "10");
            assert_eq!(l.frontier(), 2);
            assert_eq!(r["rowStorageBytes"], std::mem::size_of::<Commit>());
        }
        let l = Shared::with_limit(1);
        l.bind_at("s", "r", 0, None);
        l.commit_at("s", "r", 1, Duration::ZERO, Some(Duration::from_nanos(10)));
        assert_eq!(l.report()["failure"], "CLOCK_UNAVAILABLE");
        let l = Shared::with_limit(1);
        l.bind_at("s", "r", 0, Some(Duration::from_nanos(10)));
        l.commit_at("s", "r", 1, Duration::ZERO, Some(Duration::from_nanos(9)));
        assert_eq!(l.report()["failure"], "CLOCK_REVERSED");
    }
    #[test]
    fn capacity_preserves_prefix_and_reports_omission() {
        let l = Shared::new();
        l.bind("s", "r", 7);
        for tick in 8..=7 + LIMIT as u64 {
            l.commit("s", "r", tick, Duration::from_micros(125));
        }
        let r = l.report();
        assert_eq!(r["status"], "MEASURED");
        assert_eq!(r["commits"].as_array().unwrap().len(), LIMIT);
        assert_eq!(r["beforeTick"], 7);
        assert_eq!(r["commits"][0]["simulationMs"], 0.125);
        l.commit("s", "r", 8 + LIMIT as u64, Duration::ZERO);
        let r = l.report();
        assert_eq!(r["status"], "TRUNCATED");
        assert_eq!(r["omitted"], 1);
        assert_eq!(r["commits"].as_array().unwrap().len(), LIMIT);
        assert_eq!(l.frontier(), 8 + LIMIT as u64);
    }
    #[test]
    fn failure_gap_replacement_and_unbound_are_invalid() {
        assert_eq!(Shared::with_limit(2).report()["status"], "INVALID");
        for kind in 0..4 {
            let l = Shared::with_limit(2);
            l.bind("s", "r", 0);
            match kind {
                0 => l.fail("STEP_FAILED"),
                1 => l.commit("s", "r", 2, Duration::ZERO),
                2 => l.commit("other", "r", 1, Duration::ZERO),
                _ => l.check_identity("s", "r", 9),
            }
            assert_eq!(l.report()["status"], "INVALID");
        }
    }
    #[test]
    fn render_cuts_never_weight_commits_and_shared_thread_is_ordered() {
        let l = Shared::with_limit(500);
        l.bind("s", "r", 0);
        assert_eq!((l.frontier(), l.frontier()), (0, 0));
        let worker = l.clone();
        let join = std::thread::spawn(move || {
            for tick in 1..=500 {
                worker.commit("s", "r", tick, Duration::from_micros(tick));
            }
        });
        let mut previous = 0;
        while !join.is_finished() {
            let cut = l.frontier();
            assert!(cut >= previous && cut <= 500);
            previous = cut;
        }
        join.join().unwrap();
        assert_eq!((l.frontier(), l.frontier()), (500, 500));
        let r = l.report();
        assert_eq!(r["status"], "MEASURED");
        for (i, row) in r["commits"].as_array().unwrap().iter().enumerate() {
            assert_eq!(row["tick"], i + 1);
        }
    }
}
