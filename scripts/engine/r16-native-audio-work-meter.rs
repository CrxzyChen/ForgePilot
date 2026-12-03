//! Artifact-only measurement; never registered in the product player.
use serde_json::{Value, json};
use std::sync::{
    Mutex, OnceLock,
    atomic::{AtomicBool, AtomicU64, Ordering},
};
use std::time::{Instant, SystemTime, UNIX_EPOCH};
const MAX_RECORDS: u64 = 8192;
const MAX_BYTES: u64 = 2 * 1024 * 1024;
const QUANTUM: u64 = 1024;
static ENABLED: AtomicBool = AtomicBool::new(false);
static SAMPLES: AtomicU64 = AtomicU64::new(0);
static CREATED: AtomicU64 = AtomicU64::new(0);
static DROPPED: AtomicU64 = AtomicU64::new(0);
static LIVE: AtomicU64 = AtomicU64::new(0);
static BATCHES: AtomicU64 = AtomicU64::new(0);
static MEMBERS: AtomicU64 = AtomicU64::new(0);
#[derive(Default)]
struct Ledger {
    records: u64,
    bytes: u64,
    overflow: bool,
    elapsed_micros: u128,
}
static LEDGER: OnceLock<Mutex<Ledger>> = OnceLock::new();
pub fn initialize(arguments: &[std::ffi::OsString]) {
    ENABLED.store(
        arguments.iter().any(|a| a == "--r16-audio-work-trace"),
        Ordering::Relaxed,
    );
}
pub fn enabled() -> bool {
    ENABLED.load(Ordering::Relaxed)
}
pub struct SampleMeter {
    active: bool,
    pending: u64,
}
pub fn sample_meter() -> SampleMeter {
    let active = enabled();
    if active {
        CREATED.fetch_add(1, Ordering::Relaxed);
        LIVE.fetch_add(1, Ordering::Relaxed);
    }
    SampleMeter { active, pending: 0 }
}
impl SampleMeter {
    pub fn sample(&mut self) {
        if !self.active {
            return;
        }
        self.pending += 1;
        if self.pending == QUANTUM {
            SAMPLES.fetch_add(self.pending, Ordering::Relaxed);
            self.pending = 0;
        }
    }
}
impl Drop for SampleMeter {
    fn drop(&mut self) {
        if self.active {
            SAMPLES.fetch_add(self.pending, Ordering::Relaxed);
            DROPPED.fetch_add(1, Ordering::Relaxed);
            LIVE.fetch_sub(1, Ordering::Relaxed);
        }
    }
}
pub fn batch(members: usize) {
    if enabled() {
        assert!(members > 0);
        BATCHES.fetch_add(1, Ordering::Relaxed);
        MEMBERS.fetch_add(members as u64, Ordering::Relaxed);
    }
}
pub fn meter_snapshot() -> Value {
    let live = LIVE.load(Ordering::Relaxed);
    json!({"successfulSamplesLowerBound":SAMPLES.load(Ordering::Relaxed),"unflushedSampleUpperBound":live*(QUANTUM-1),
        "measuredVoicesCreated":CREATED.load(Ordering::Relaxed),"measuredVoicesDropped":DROPPED.load(Ordering::Relaxed),
        "livingMeasuredVoices":live,"nonemptyMixerBatches":BATCHES.load(Ordering::Relaxed),"mixerBatchMembers":MEMBERS.load(Ordering::Relaxed),
        "scope":"Successful mixed Voice iterator contributions before original gain multiplication; not final device frames or callback CPU"})
}
fn admit(ledger: &mut Ledger, row: &Value) -> Option<String> {
    if ledger.overflow {
        return None;
    }
    let bytes = serde_json::to_string(row).expect("measurement JSON");
    if ledger.records >= MAX_RECORDS || ledger.bytes + bytes.len() as u64 + 1 > MAX_BYTES {
        ledger.overflow = true;
        return None;
    }
    ledger.records += 1;
    ledger.bytes += bytes.len() as u64 + 1;
    Some(bytes)
}
pub fn observe(tick: u64, stage: &str, work: impl FnOnce() -> Option<Value>) {
    if !enabled() {
        return;
    }
    let started = Instant::now();
    let before = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .expect("measurement clock")
        .as_nanos();
    let work = work();
    let mixer = meter_snapshot();
    let after = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .expect("measurement clock")
        .as_nanos();
    let mut ledger = LEDGER
        .get_or_init(|| Mutex::new(Ledger::default()))
        .lock()
        .unwrap();
    let row = json!({"kind":"r16-native-audio-work/1","sequence":ledger.records,"tick":tick,"stage":stage,
        "unixBeforeNs":before.to_string(),"unixAfterNs":after.to_string(),"audio":work,"mixer":mixer});
    if let Some(line) = admit(&mut ledger, &row) {
        eprintln!("{line}");
    }
    ledger.elapsed_micros += started.elapsed().as_micros();
}
pub fn finish(tick: u64, retired: bool) {
    if !enabled() {
        return;
    }
    let ledger = LEDGER
        .get_or_init(|| Mutex::new(Ledger::default()))
        .lock()
        .unwrap();
    println!(
        "{}",
        json!({"kind":"r16-native-audio-work-summary/1","tick":tick,"retired":retired,
        "records":ledger.records,"bytes":ledger.bytes,"recordLimit":MAX_RECORDS,"byteLimit":MAX_BYTES,
        "overflow":ledger.overflow,"observerMicros":ledger.elapsed_micros.to_string(),"mixer":meter_snapshot()})
    );
}
#[cfg(test)]
pub fn set_test_enabled(value: bool) {
    ENABLED.store(value, Ordering::Relaxed);
    for counter in [&SAMPLES, &CREATED, &DROPPED, &LIVE, &BATCHES, &MEMBERS] {
        counter.store(0, Ordering::Relaxed);
    }
    *LEDGER
        .get_or_init(|| Mutex::new(Ledger::default()))
        .lock()
        .unwrap() = Ledger::default();
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn disabled_does_not_read_work_or_count_sources() {
        set_test_enabled(false);
        let mut meter = sample_meter();
        for _ in 0..2500 {
            meter.sample();
        }
        drop(meter);
        batch(32);
        observe(1, "disabled", || panic!("disabled work getter invoked"));
        assert_eq!(meter_snapshot()["successfulSamplesLowerBound"], 0);
        assert_eq!(meter_snapshot()["measuredVoicesCreated"], 0);
        assert_eq!(meter_snapshot()["nonemptyMixerBatches"], 0);
    }
    #[test]
    fn quantum_and_drop_flush_actual_count_exactly() {
        set_test_enabled(true);
        let mut meter = sample_meter();
        for _ in 0..2500 {
            meter.sample();
        }
        assert_eq!(meter_snapshot()["successfulSamplesLowerBound"], 2048);
        assert_eq!(meter_snapshot()["unflushedSampleUpperBound"], 1023);
        drop(meter);
        let result = meter_snapshot();
        assert_eq!(result["successfulSamplesLowerBound"], 2500);
        assert_eq!(result["unflushedSampleUpperBound"], 0);
        assert_eq!(
            result["measuredVoicesCreated"],
            result["measuredVoicesDropped"]
        );
    }
    #[test]
    fn independent_sources_and_batches_aggregate_without_aliases() {
        set_test_enabled(true);
        let mut a = sample_meter();
        let mut b = sample_meter();
        batch(2);
        for _ in 0..17 {
            a.sample();
        }
        for _ in 0..1030 {
            b.sample();
        }
        drop(a);
        drop(b);
        assert_eq!(meter_snapshot()["successfulSamplesLowerBound"], 1047);
        assert_eq!(meter_snapshot()["mixerBatchMembers"], 2);
        assert_eq!(meter_snapshot()["nonemptyMixerBatches"], 1);
        assert_eq!(meter_snapshot()["livingMeasuredVoices"], 0);
    }
    #[test]
    fn record_limit_is_explicit_and_never_admits_extra_events() {
        let mut ledger = Ledger {
            records: MAX_RECORDS,
            ..Ledger::default()
        };
        assert!(admit(&mut ledger, &json!({"tick":1})).is_none());
        assert!(ledger.overflow);
        assert_eq!(ledger.records, MAX_RECORDS);
    }
    #[test]
    fn byte_limit_is_explicit_and_whole_row_is_preserved() {
        let mut ledger = Ledger {
            bytes: MAX_BYTES,
            ..Ledger::default()
        };
        assert!(admit(&mut ledger, &json!({"tick":1})).is_none());
        assert!(ledger.overflow);
        assert_eq!(ledger.records, 0);
        let mut ledger = Ledger::default();
        let row = json!({"tick":1,"nested":{"samples":1024}});
        let line = admit(&mut ledger, &row).unwrap();
        assert_eq!(serde_json::from_str::<Value>(&line).unwrap(), row);
        assert_eq!(ledger.records, 1);
        assert_eq!(ledger.bytes, line.len() as u64 + 1);
    }
}
