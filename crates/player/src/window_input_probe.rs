//! Explicit development trace; host timestamps never enter authoritative input.
use ai_game_runtime::native_execution::ExecutionCancellation;
use serde_json::{Value, json};
use std::{
    collections::BTreeMap,
    io::Write,
    sync::{Arc, Mutex},
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

// Bounded ordinary 30-cycle composition diagnostics exceed 16K events.
// Events stream through a bounded diagnostic writer, independently of Tick work.
const MAX_RECORDS: usize = 65_536;
#[path = "window_trace_writer.rs"]
mod writer;
/// A read-only trace can observe ordinary play. The older interactive probe
/// retains its paused debug-control contract; simulated holds never leak into
/// the ordinary trace selection.
pub fn ordinary_trace_allowed(
    native: bool,
    synthetic: bool,
    interactive: bool,
    hold: bool,
) -> Result<(), String> {
    if !native || synthetic || interactive || hold {
        return Err("--native-window-input-trace requires ordinary native play without interactive or synthetic probes".into());
    }
    Ok(())
}
pub struct WindowInputProbe {
    started: Instant,
    next: Mutex<usize>,
    output: Mutex<OutputCosts>,
    writer: writer::TraceWriter,
    emit_order: Mutex<()>,
}
#[derive(Default)]
struct OutputCost {
    count: u64,
    total: Duration,
    maximum: Duration,
    max_tick: u64,
}
#[derive(Default)]
struct OutputCosts {
    stages: BTreeMap<String, OutputCost>,
}
impl OutputCosts {
    fn record(&mut self, stage: &str, tick: u64, elapsed: Duration) {
        let key =
            if stage.len() <= 64 && (self.stages.contains_key(stage) || self.stages.len() < 31) {
                stage
            } else {
                "other"
            };
        let row = self.stages.entry(key.into()).or_default();
        row.count = row.count.saturating_add(1);
        row.total = row.total.saturating_add(elapsed);
        if elapsed > row.maximum {
            row.maximum = elapsed;
            row.max_tick = tick;
        }
    }
    fn report(&self) -> Value {
        json!({"kind":"native-window-trace-output/1","stages":self.stages.iter().map(|(stage,c)|json!({"stage":stage,"count":c.count,
            "totalMs":c.total.as_secs_f64()*1000.,"maxMs":c.maximum.as_secs_f64()*1000.,"maxTick":c.max_tick})).collect::<Vec<_>>(),
            "scope":"Explicit development trace synchronous formatting/write wall time only; excludes event construction and reports after trace owner retirement. Not authority, CPU time or performance qualification."})
    }
}
impl Drop for WindowInputProbe {
    fn drop(&mut self) {
        let mut report = self.writer.finish();
        if let Ok(output) = self.output.get_mut() {
            if !output.stages.is_empty() {
                report["producerStages"] = output.report()["stages"].take();
                if report["deliveryStatus"] != "COMPLETE" {
                    if let Some(mut event) = self.event(
                        "trace-truncated",
                        0,
                        json!({"reason":"trace-output-invalid", "delivery":report}),
                    ) {
                        event["stage"] = json!("trace-truncated");
                        let _ = writeln!(std::io::stderr().lock(), "{event}");
                    }
                }
                // A failed trace sink must not cause a second panic during unwind.
                let _ = writeln!(std::io::stderr().lock(), "{report}");
            }
        }
    }
}
impl WindowInputProbe {
    pub fn new() -> Arc<Self> {
        Arc::new(Self {
            started: Instant::now(),
            next: Mutex::new(0),
            output: Mutex::new(OutputCosts::default()),
            writer: writer::TraceWriter::new(),
            emit_order: Mutex::new(()),
        })
    }
    fn event(&self, stage: &str, tick: u64, details: Value) -> Option<Value> {
        let mut next = self.next.lock().expect("window probe trace lock");
        if *next > MAX_RECORDS {
            return None;
        }
        let sequence = *next;
        *next += 1;
        // Diagnostic clock bridge only. Bracket the monotonic timestamp rather
        // than assuming UTC and Instant share an epoch. Decimal strings preserve
        // nanoseconds in external JSON readers. The observer must reject clock
        // discontinuities; none of these values enter authoritative execution.
        let unix_before = SystemTime::now().duration_since(UNIX_EPOCH).ok()?;
        let at_micros = self.started.elapsed().as_micros() as u64;
        let unix_after = SystemTime::now().duration_since(UNIX_EPOCH).ok()?;
        Some(
            json!({"kind":"native-window-input-trace/1", "sequence":sequence,
            "atMicros":at_micros, "tick":tick,
            "clockBridge":{"version":"host-utc-bracket/1",
                "unixBeforeNs":unix_before.as_nanos().to_string(),
                "unixAfterNs":unix_after.as_nanos().to_string()},
            "stage":if sequence == MAX_RECORDS {"trace-truncated"} else {stage},
            "details":if sequence == MAX_RECORDS {json!({"limit":MAX_RECORDS})} else {details}}),
        )
    }
    pub fn emit(&self, stage: &str, tick: u64, details: Value) {
        let _ordered = self.emit_order.lock().expect("window probe event order");
        if let Some(event) = self.event(stage, tick, details) {
            let started = Instant::now();
            self.writer.enqueue(stage, tick, event.to_string());
            self.output
                .lock()
                .expect("window probe output costs")
                .record(stage, tick, started.elapsed());
        }
    }
    pub fn hold(self: Arc<Self>) -> impl FnMut(u64, &ExecutionCancellation) + Send {
        let mut held = false;
        move |committed_tick, cancellation| {
            // SimulationRunner calls this before advance(), passing player.tick().
            // Hold the transition 119 -> 120, not the transition 120 -> 121.
            if held || committed_tick < 119 {
                return;
            }
            let tick = committed_tick + 1;
            held = true;
            let start = Instant::now();
            self.emit("hold-started", tick, json!({"targetMs":500}));
            while start.elapsed() < Duration::from_millis(500) && !cancellation.is_cancelled() {
                std::thread::sleep(Duration::from_millis(1));
            }
            self.emit(
                "hold-finished",
                tick,
                json!({"elapsedMs":start.elapsed().as_secs_f64()*1000.,
                "cancelled":cancellation.is_cancelled()}),
            );
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn trace_output_costs_keep_stage_tail_identity_and_bounded_storage() {
        let mut costs = OutputCosts::default();
        costs.record("present-submitted", 7, Duration::from_millis(171));
        costs.record("present-submitted", 8, Duration::from_millis(1));
        let report = costs.report();
        let row = &report["stages"][0];
        assert_eq!(row["count"], 2);
        assert_eq!(row["maxTick"], 7);
        assert_eq!(row["maxMs"], 171.);
        assert_eq!(row["totalMs"], 172.);
        for i in 0..100 {
            costs.record(&format!("stage-{i}"), i, Duration::from_millis(1));
        }
        costs.record(&"x".repeat(10000), 100, Duration::ZERO);
        assert_eq!(costs.stages.len(), 32);
        assert!(costs.report().to_string().len() < 8192);
        assert_eq!(costs.stages.values().map(|v| v.count).sum::<u64>(), 103);
    }
    #[test]
    fn ordinary_window_trace_rejects_interactive_holds_and_other_backends() {
        assert!(ordinary_trace_allowed(true, false, false, false).is_ok());
        for (native, synthetic, interactive, hold) in [
            (false, false, false, false),
            (true, true, false, false),
            (true, false, true, false),
            (true, false, false, true),
        ] {
            assert!(ordinary_trace_allowed(native, synthetic, interactive, hold).is_err());
        }
    }
    #[test]
    fn window_input_trace_bounds_and_truncation_are_explicit() {
        let trace = WindowInputProbe::new();
        let first = trace
            .event("key-received", 7, json!({"key":"KeyD"}))
            .unwrap();
        assert_eq!(first["sequence"], 0);
        assert_eq!(first["tick"], 7);
        assert_eq!(first["details"]["key"], "KeyD");
        let before: u128 = first["clockBridge"]["unixBeforeNs"]
            .as_str()
            .unwrap()
            .parse()
            .unwrap();
        let after: u128 = first["clockBridge"]["unixAfterNs"]
            .as_str()
            .unwrap()
            .parse()
            .unwrap();
        assert!(after >= before);
        *trace.next.lock().unwrap() = MAX_RECORDS - 1;
        assert_eq!(
            trace.event("present-submitted", 8, Value::Null).unwrap()["stage"],
            "present-submitted"
        );
        let last = trace.event("present-submitted", 8, Value::Null).unwrap();
        assert_eq!(last["stage"], "trace-truncated");
        assert_eq!(last["details"]["limit"], MAX_RECORDS);
        assert!(trace.event("key-received", 9, Value::Null).is_none());
    }
    #[test]
    fn window_input_hold_is_once_at_tick_120_and_honors_cancellation() {
        let trace = WindowInputProbe::new();
        let mut hold = trace.clone().hold();
        let cancelled = ExecutionCancellation::default();
        cancelled.cancel();
        hold(118, &cancelled);
        assert_eq!(*trace.next.lock().unwrap(), 0);
        hold(119, &cancelled);
        assert_eq!(*trace.next.lock().unwrap(), 2);
        hold(120, &cancelled);
        assert_eq!(*trace.next.lock().unwrap(), 2);
        assert!(cancelled.is_cancelled());
    }
    #[test]
    fn r16_window_trace_capacity_preserves_thirty_composed_lifetimes() {
        let trace = WindowInputProbe::new();
        let mut sequence = 0;
        for _ in 0..30 {
            for tick in 0..600 {
                for stage in ["inputs-committed", "present-submitted"] {
                    let event = trace.event(stage, tick, Value::Null).unwrap();
                    assert_eq!(event["stage"], stage);
                    assert_eq!(event["sequence"], sequence);
                    sequence += 1;
                }
            }
            for stage in ["ui-retired", "persistence"] {
                let event = trace.event(stage, 0, Value::Null).unwrap();
                assert_eq!(event["stage"], stage);
                assert_eq!(event["sequence"], sequence);
                sequence += 1;
            }
        }
        assert_eq!(sequence, 36060);
    }
    #[test]
    fn window_input_hold_without_cancel_keeps_the_full_delay() {
        let trace = WindowInputProbe::new();
        let mut hold = trace.clone().hold();
        let start = Instant::now();
        hold(119, &ExecutionCancellation::default());
        assert!(start.elapsed() >= Duration::from_millis(500));
        assert_eq!(*trace.next.lock().unwrap(), 2);
    }
}
