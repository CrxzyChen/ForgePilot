//! Default-off, bounded observations of cold replacement work. No clock enters a world.
use serde_json::{Value, json};
use std::{cell::RefCell, time::Instant};
const LIMIT: usize = 96;
struct Clock {
    wall: Instant,
    cpu: Option<u64>,
    cycles: Option<u64>,
}
impl Clock {
    fn now() -> Self {
        Self {
            wall: Instant::now(),
            cpu: (super::ports().cpu)(),
            cycles: (super::ports().cycles)(),
        }
    }
}
struct Observation {
    last: Clock,
    rows: Vec<Value>,
    omitted: usize,
    visual: Option<Value>,
    source: Option<Value>,
}
impl Observation {
    fn mark(&mut self, name: &'static str) {
        self.record(name, false);
    }
    fn accumulate(&mut self, name: &'static str) {
        self.record(name, true);
    }
    fn record(&mut self, name: &'static str, accumulate: bool) {
        let next = Clock::now();
        let row = json!({"stage":name,"wallNs":next.wall.duration_since(self.last.wall).as_nanos(),
            "cpuNs":self.last.cpu.zip(next.cpu).and_then(|(a,b)|b.checked_sub(a)),
            "cycles":self.last.cycles.zip(next.cycles).and_then(|(a,b)|b.checked_sub(a)),"samples":1});
        if let Some(existing) = self
            .rows
            .iter_mut()
            .find(|r| accumulate && r["stage"] == name)
        {
            for field in ["wallNs", "cpuNs", "cycles", "samples"] {
                existing[field] = json!(
                    existing[field]
                        .as_u64()
                        .zip(row[field].as_u64())
                        .and_then(|(a, b)| a.checked_add(b))
                );
            }
        } else if self.rows.len() < LIMIT {
            self.rows.push(row);
        } else {
            self.omitted += 1;
        }
        self.last = next;
    }
}
thread_local! {static ACTIVE:RefCell<Option<Observation>>=const{RefCell::new(None)};}
pub struct Scope {
    identity: Option<(String, u64, &'static str)>,
}
impl Scope {
    pub fn start(id: &str, tick: u64, role: &'static str) -> Self {
        let enabled =
            (super::ports().restore_enabled)();
        let started = enabled
            && ACTIVE.with_borrow_mut(|active| {
                if active.is_some() {
                    return false;
                }
                *active = Some(Observation {
                    last: Clock::now(),
                    rows: Vec::with_capacity(LIMIT),
                    omitted: 0,
                    visual: None,
                    source: None,
                });
                true
            });
        Self {
            identity: started.then(|| (id.to_owned(), tick, role)),
        }
    }
}
pub fn active() -> bool {
    ACTIVE.with_borrow(|a| a.is_some())
}
pub fn source_details(details: Value) {
    ACTIVE.with_borrow_mut(|a| {
        if let Some(a) = a {
            a.source = Some(details);
        }
    });
}
pub fn visual_details(details: Value) {
    ACTIVE.with_borrow_mut(|a| {
        if let Some(a) = a {
            a.visual = Some(details);
        }
    });
}
pub fn mark(name: &'static str) {
    ACTIVE.with_borrow_mut(|a| {
        if let Some(a) = a {
            a.mark(name);
        }
    });
}
pub fn accumulate(name: &'static str) {
    ACTIVE.with_borrow_mut(|a| {
        if let Some(a) = a {
            a.accumulate(name);
        }
    });
}
impl Drop for Scope {
    fn drop(&mut self) {
        let Some((id, tick, role)) = &self.identity else {
            return;
        };
        let Some(mut trace) = ACTIVE.with_borrow_mut(Option::take) else {
            return;
        };
        trace.mark("remainder");
        eprintln!(
            "{}",
            json!({"version":"native-restore-cost/1","requestId":id,"captureTick":tick,"role":role,
            "stages":trace.rows,"omitted":trace.omitted,"visualDetails":trace.visual,"sourceDetails":trace.source,"clock":"wall includes descheduling; thread CPU is OS-resolution limited; cycles are not time"})
        );
    }
}
#[cfg(any(test, feature = "inspection"))]
pub mod tests {
    use super::*;
    #[cfg_attr(test, test)]
    pub fn cold_observation_is_bounded_and_exclusive() {
        let mut trace = Observation {
            last: Clock::now(),
            rows: vec![],
            omitted: 0,
            visual: None,
            source: None,
        };
        for _ in 0..LIMIT + 3 {
            trace.mark("part");
        }
        assert_eq!(trace.rows.len(), LIMIT);
        assert_eq!(trace.omitted, 3);
        assert!(trace.rows.iter().all(|r| r["wallNs"].is_u64()));
        assert!(ACTIVE.with_borrow(|a| a.is_none()));
    }
    #[cfg_attr(test, test)]
    pub fn repeated_partition_stages_accumulate_exclusive_slices_in_bounded_rows() {
        let mut trace = Observation {
            last: Clock::now(),
            rows: vec![],
            omitted: 0,
            visual: None,
            source: None,
        };
        let start = trace.last.wall;
        for _ in 0..256 {
            trace.accumulate("decode");
            trace.accumulate("validate");
        }
        assert_eq!(trace.rows.len(), 2);
        assert_eq!(trace.omitted, 0);
        assert!(trace.rows.iter().all(|r| r["samples"] == 256));
        assert_eq!(
            trace
                .rows
                .iter()
                .map(|r| r["wallNs"].as_u64().unwrap() as u128)
                .sum::<u128>(),
            trace.last.wall.duration_since(start).as_nanos()
        );
        for _ in 0..LIMIT {
            trace.mark("other");
        }
        let omitted = trace.omitted;
        trace.accumulate("decode");
        assert_eq!(trace.rows.len(), LIMIT);
        assert_eq!(trace.omitted, omitted);
        assert_eq!(trace.rows[0]["samples"], 257);
    }
}
