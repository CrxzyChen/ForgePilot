//! Explicit bounded diagnostic input source. No OS injection, gameplay clock,
//! worker, or alternate simulation/render path. The window owns its deadlines.
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    collections::{BTreeMap, VecDeque},
    time::{Duration, Instant},
};
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(crate) struct Step {
    pub at_ms: u64,
    pub action: String,
    pub value: f64,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Tape {
    version: String,
    events: Vec<Step>,
}
pub(crate) struct Replay {
    events: VecDeque<Step>,
    started: Option<Instant>,
    total: usize,
    receipts: Vec<Value>,
}
impl Replay {
    pub(crate) fn selected(
        text: Option<&str>,
        actions: &Value,
        bounded: bool,
    ) -> Result<Option<Self>, String> {
        let Some(text) = text else { return Ok(None) };
        if !bounded || text.len() > 65536 {
            return Err("NATIVE_INPUT_REPLAY_SELECTION".into());
        }
        let tape: Tape =
            serde_json::from_str(text).map_err(|_| "NATIVE_INPUT_REPLAY_CONFIGURATION")?;
        if tape.version != "native-input-replay/1"
            || tape.events.is_empty()
            || tape.events.len() > 256
        {
            return Err("NATIVE_INPUT_REPLAY_CONFIGURATION".into());
        }
        let mut previous = None;
        let mut final_values = BTreeMap::new();
        for e in &tape.events {
            if e.at_ms > 60000
                || previous.is_some_and(|p| p >= e.at_ms)
                || !e.value.is_finite()
                || e.action.len() > 240
                || actions[&e.action] != "number"
            {
                return Err("NATIVE_INPUT_REPLAY_EVENT".into());
            }
            previous = Some(e.at_ms);
            final_values.insert(e.action.clone(), e.value);
        }
        if final_values.values().any(|v| *v != 0.) {
            return Err("NATIVE_INPUT_REPLAY_RELEASE_REQUIRED".into());
        }
        Ok(Some(Self {
            total: tape.events.len(),
            events: tape.events.into(),
            started: None,
            receipts: Vec::new(),
        }))
    }
    pub(crate) fn due(&mut self, now: Instant) -> Option<Step> {
        let start = *self.started.get_or_insert(now);
        if self
            .events
            .front()
            .is_some_and(|e| now >= start + Duration::from_millis(e.at_ms))
        {
            self.events.pop_front()
        } else {
            None
        }
    }
    pub(crate) fn deadline(&self) -> Option<Instant> {
        self.started
            .zip(self.events.front())
            .map(|(s, e)| s + Duration::from_millis(e.at_ms))
    }
    pub(crate) fn record(&mut self, step: Step, now: Instant, accepted: bool, tick: u64) {
        self.receipts.push(json!({"action":step.action,"value":step.value,"plannedMs":step.at_ms,
            "actualMs":now.saturating_duration_since(self.started.unwrap()).as_secs_f64()*1000.,"accepted":accepted,"tick":tick}));
    }
    pub(crate) fn report(&self) -> Value {
        json!({"version":"native-input-replay/1","total":self.total,
        "remaining":self.events.len(),"receipts":self.receipts,"scope":"Synthetic semantic input through ordinary checked window dispatch. Not OS input latency or input-to-photon measurement."})
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    fn tape() -> Value {
        json!({"version":"native-input-replay/1","events":[{"atMs":10,"action":"input:test","value":1.},{"atMs":20,"action":"input:test","value":0.}]})
    }
    #[test]
    fn replay_admission_bounds_release_and_default_off() {
        let actions = json!({"input:test":"number"});
        assert!(Replay::selected(None, &actions, false).unwrap().is_none());
        assert!(Replay::selected(Some(&tape().to_string()), &actions, false).is_err());
        for change in 0..6 {
            let mut t = tape();
            match change {
                0 => t["events"][0]["action"] = json!("input:unknown"),
                1 => t["events"][1]["atMs"] = json!(10),
                2 => t["events"][1]["atMs"] = json!(60001),
                3 => t["events"][1]["value"] = json!(1),
                4 => t["extra"] = json!(true),
                _ => t["version"] = json!("old"),
            };
            assert!(Replay::selected(Some(&t.to_string()), &actions, true).is_err());
        }
    }
    #[test]
    fn replay_deadlines_are_nonblocking_ordered_and_audited() {
        let mut r = Replay::selected(
            Some(&tape().to_string()),
            &json!({"input:test":"number"}),
            true,
        )
        .unwrap()
        .unwrap();
        let now = Instant::now();
        assert!(r.due(now).is_none());
        assert_eq!(r.deadline(), Some(now + Duration::from_millis(10)));
        let first = r.due(now + Duration::from_millis(12)).unwrap();
        assert_eq!(first.value, 1.);
        r.record(first, now + Duration::from_millis(12), true, 3);
        assert!(r.due(now + Duration::from_millis(12)).is_none());
        let last = r.due(now + Duration::from_millis(21)).unwrap();
        r.record(last, now + Duration::from_millis(21), false, 4);
        assert!(r.deadline().is_none());
        assert!(r.due(now + Duration::from_secs(60)).is_none());
        let report = r.report();
        assert_eq!(report["remaining"], 0);
        assert_eq!(report["receipts"][1]["accepted"], false);
    }
}
