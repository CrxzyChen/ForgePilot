//! Optional, bounded elapsed-wall-time attribution; never execution authority.
use super::NativeSystem;
use serde::Serialize;
use std::{io, time::Instant};

pub const MAX_RECORDS: usize = 256;
pub const MAX_BYTES: usize = 512 * 1024;

#[derive(Debug, Clone, Serialize)]
pub struct SystemCost {
    pub format: &'static str,
    pub complete: bool,
    pub dropped_records: u64,
    pub max_records: usize,
    pub max_returned_bytes: usize,
    pub records: Vec<SystemCostRecord>,
    #[serde(skip)]
    charged_bytes: usize,
}

#[derive(Debug, Clone, Serialize)]
pub struct SystemCostRecord {
    pub tick: u64,
    pub system_id: String,
    pub module_id: String,
    pub source: String,
    pub phase: &'static str,
    pub elapsed_ms: f64,
    pub callback_calls: usize,
    pub call_succeeded: bool,
}

impl Default for SystemCost {
    fn default() -> Self {
        Self {
            format: "native-system-cost/1",
            complete: true,
            dropped_records: 0,
            max_records: MAX_RECORDS,
            max_returned_bytes: MAX_BYTES,
            records: Vec::new(),
            // Full envelope, maximum count/limit representations and brackets.
            charged_bytes: 256,
        }
    }
}

pub(super) struct Probe(Instant);

struct Count {
    bytes: usize,
    remaining: usize,
}
impl io::Write for Count {
    fn write(&mut self, value: &[u8]) -> io::Result<usize> {
        if value.len() > self.remaining.saturating_sub(self.bytes) {
            return Err(io::Error::other("system cost metadata budget"));
        }
        self.bytes += value.len();
        Ok(value.len())
    }
    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

impl SystemCost {
    pub(super) fn start(&mut self, system: &NativeSystem, source: &str) -> Option<Probe> {
        if self.records.len() >= MAX_RECORDS || self.charged_bytes >= MAX_BYTES {
            self.omit();
            return None;
        }
        #[derive(Serialize)]
        struct Metadata<'a> {
            system_id: &'a str,
            module_id: &'a str,
            source: &'a str,
        }
        let mut count = Count {
            bytes: 0,
            remaining: MAX_BYTES.saturating_sub(self.charged_bytes + 256),
        };
        if serde_json::to_writer(
            &mut count,
            &Metadata {
                system_id: &system.id,
                module_id: &system.module,
                source,
            },
        )
        .is_err()
        {
            // Once the byte budget cannot admit a row, stop scanning metadata
            // for the rest of this request too, not just allocating records.
            self.charged_bytes = MAX_BYTES;
            self.omit();
            return None;
        }
        // Remaining keys, maximum numeric encodings, phase, booleans and comma.
        // Charge before cloning strings, creating a row or reading the clock.
        self.charged_bytes += count.bytes + 256;
        Some(Probe(Instant::now()))
    }

    fn omit(&mut self) {
        self.complete = false;
        self.dropped_records += 1;
    }

    pub(super) fn finish(
        &mut self,
        probe: Probe,
        system: &NativeSystem,
        source: &str,
        tick: u64,
        event_phase: bool,
        callback_calls: usize,
        call_succeeded: bool,
    ) {
        let elapsed_ms = probe.0.elapsed().as_secs_f64() * 1000.0;
        self.records.push(SystemCostRecord {
            tick,
            system_id: system.id.clone(),
            module_id: system.module.clone(),
            source: source.to_owned(),
            phase: if event_phase { "event" } else { "update" },
            elapsed_ms,
            callback_calls,
            call_succeeded,
        });
    }
}
