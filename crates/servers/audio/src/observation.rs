//! Explicit, bounded diagnostics. No serialization or pipe I/O during playback.
use crate::state::{Row, State, Voice};
use serde::Serialize;
use serde_json::{Value, json};
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

// Thirty mixed lifetimes require 3900 records (32 voices, two admissions,
// start/stop, two batch commits). Keep explicit overflow rejection bounded.
const MAX_RECORDS: usize = 4096;
pub type Observation = Option<Arc<Recorder>>;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct VoiceClock {
    id: String,
    active: bool,
    clip: Option<String>,
    anchor_tick: Option<u64>,
    position_units: Option<u64>,
    play_sequence: Option<u64>,
    playing: Option<bool>,
    looping: Option<bool>,
}
impl VoiceClock {
    fn new(id: &str, active: bool, voice: Option<&Voice>) -> Self {
        Self {
            id: id.into(),
            active,
            clip: voice.map(|v| v.clip_id.clone()),
            anchor_tick: voice.map(|v| v.anchor_tick),
            position_units: voice.map(|v| v.position_units),
            play_sequence: voice.map(|v| v.play_sequence),
            playing: voice.map(|v| v.playing),
            looping: voice.map(|v| v.looping),
        }
    }
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Record {
    sequence: usize,
    stage: &'static str,
    session: String,
    execution: String,
    revision: u64,
    tick: u64,
    voice: Option<VoiceClock>,
    source_frame: Option<u64>,
    live_voices: Option<usize>,
    reason: Option<&'static str>,
    unix_before_ns: String,
    unix_after_ns: String,
}
#[derive(Default)]
struct Data {
    records: Vec<Record>,
    truncated: bool,
    clock_failed: bool,
}
#[derive(Default)]
pub struct Recorder {
    data: Mutex<Data>,
}
impl Recorder {
    pub fn new() -> Arc<Self> {
        Arc::new(Self::default())
    }
    fn append(
        &self,
        state: &State,
        tick: u64,
        stage: &'static str,
        build: impl FnOnce() -> (
            Option<VoiceClock>,
            Option<u64>,
            Option<usize>,
            Option<&'static str>,
        ),
    ) {
        let mut data = self.data.lock().expect("audio cursor observation lock");
        if data.records.len() == MAX_RECORDS {
            data.truncated = true;
            return;
        }
        let Ok(before) = SystemTime::now().duration_since(UNIX_EPOCH) else {
            data.clock_failed = true;
            return;
        };
        let (voice, source_frame, live_voices, reason) = build();
        let Ok(after) = SystemTime::now().duration_since(UNIX_EPOCH) else {
            data.clock_failed = true;
            return;
        };
        let sequence = data.records.len();
        data.records.push(Record {
            sequence,
            stage,
            session: state.session.clone(),
            execution: state.execution.clone(),
            revision: state.revision,
            tick,
            voice,
            source_frame,
            live_voices,
            reason,
            unix_before_ns: before.as_nanos().to_string(),
            unix_after_ns: after.as_nanos().to_string(),
        });
    }
    pub fn admitted(&self, state: &State, tick: u64, row: &Row) {
        self.append(state, tick, "voice-admitted", || {
            (
                Some(VoiceClock::new(&row.id, row.active, row.state.as_ref())),
                None,
                None,
                None,
            )
        });
    }
    pub fn started(&self, state: &State, tick: u64, id: &str, voice: &Voice, frame: u64) {
        self.append(state, tick, "device-start-accepted", || {
            (
                Some(VoiceClock::new(id, true, Some(voice))),
                Some(frame),
                None,
                None,
            )
        });
    }
    pub fn stopped(&self, state: &State, tick: u64, id: &str, voice: &Voice, reason: &'static str) {
        self.append(state, tick, "device-stop-issued", || {
            (
                Some(VoiceClock::new(id, true, Some(voice))),
                None,
                None,
                Some(reason),
            )
        });
    }
    pub fn committed(&self, state: &State, tick: u64, live: usize) {
        self.append(state, tick, "device-batch-committed", || {
            (None, None, Some(live), None)
        });
    }
    /// Called only after the window loop; unfinished retirement is never success.
    pub fn report(&self, retired: bool, failure: Option<&str>) -> Value {
        let data = self.data.lock().expect("audio cursor observation lock");
        json!({"kind":"native-audio-cursor-trace/1", "limit":MAX_RECORDS,
            "status":if retired && failure.is_none() && !data.truncated && !data.clock_failed {"complete"} else {"incomplete"},
            "retired":retired,"failure":failure,"truncated":data.truncated,"clockFailed":data.clock_failed,
            "records":data.records,"scope":"semantic admission and real output owner calls; not callback consumption or acoustic phase"})
    }
}

#[cfg(test)]
#[path = "observation_tests.rs"]
mod output_tests;
