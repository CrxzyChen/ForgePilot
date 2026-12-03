//! Event intervals share the exact playback clock with native pose sampling.
#![allow(dead_code)]
use crate::animation_instance::{Clip, Instance, instance_position};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};
const MAX_SAFE: f64 = 9_007_199_254_740_991.0;
#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Marker {
    id: String,
    clip_id: String,
    tick: f64,
    payload: BTreeMap<String, Value>,
}
#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct EventSet {
    schema_version: String,
    id: String,
    markers: Vec<Marker>,
}
#[derive(Deserialize, Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Occurrence {
    event_id: String,
    instance_id: String,
    clip_id: String,
    cycle: u64,
    clip_tick: f64,
    simulation_tick: u64,
    payload: BTreeMap<String, Value>,
}
fn event_id(id: &str, prefix: &str) -> bool {
    let Some(tail) = id.strip_prefix(prefix) else {
        return false;
    };
    id.len() <= 160
        && !tail.is_empty()
        && (tail.as_bytes()[0].is_ascii_lowercase() || tail.as_bytes()[0].is_ascii_digit())
        && tail
            .bytes()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || b"_./-".contains(&c))
}
impl EventSet {
    pub fn parse(bytes: &[u8], clips: &[Clip]) -> Result<Self, String> {
        if bytes.len() > 256 * 1024 {
            return Err("Event resource byte budget".into());
        }
        let set: Self = serde_json::from_slice(bytes).map_err(|e| e.to_string())?;
        if set.schema_version != "1.0.0"
            || !event_id(&set.id, "animation-event-set:")
            || set.markers.len() > 256
        {
            return Err("Invalid event set".into());
        }
        let mut ids = BTreeSet::new();
        for marker in &set.markers {
            if !event_id(&marker.id, "animation-event:") || !ids.insert(&marker.id) {
                return Err("Invalid or duplicate event ID".into());
            }
            let clip = clips
                .iter()
                .find(|c| c.id == marker.clip_id)
                .ok_or("Missing event clip")?;
            if !marker.tick.is_finite() || marker.tick < 0.0 || marker.tick > clip.duration_ticks {
                return Err("Event outside clip".into());
            }
            if marker.payload.len() > 32
                || marker.payload.iter().any(|(k, v)| {
                    k.encode_utf16().count() > 80
                        || match v {
                            Value::Null | Value::Bool(_) => false,
                            Value::Number(n) => !n.as_f64().is_some_and(|n| n.is_finite()),
                            Value::String(s) => s.encode_utf16().count() > 1024,
                            _ => true,
                        }
                })
            {
                return Err("Invalid event payload".into());
            }
        }
        Ok(set)
    }
    pub fn collect(
        &self,
        animation_id: &str,
        ticks_per_second: u64,
        state: &Instance,
        clips: &[Clip],
        from: u64,
        to: u64,
    ) -> Result<Vec<Occurrence>, String> {
        if from < state.anchor_tick || to < from || to > MAX_SAFE as u64 {
            return Err("Invalid event interval".into());
        }
        let clip = clips
            .iter()
            .find(|c| c.id == state.clip_id)
            .ok_or("Missing instance clip")?;
        let start = instance_position(animation_id, ticks_per_second, state, clip, from)?;
        let end = instance_position(animation_id, ticks_per_second, state, clip, to)?;
        if start == end {
            return Ok(vec![]);
        }
        if end < start {
            return Err("Reverse event interval".into());
        }
        let looping = state.looping && clip.duration_ticks > 0.0;
        let mut pending = vec![];
        for marker in self.markers.iter().filter(|m| m.clip_id == state.clip_id) {
            let first = if looping {
                ((start - marker.tick) / clip.duration_ticks)
                    .floor()
                    .max(-1.0)
                    + 1.0
            } else {
                0.0
            };
            let last = if looping {
                ((end - marker.tick) / clip.duration_ticks).floor()
            } else {
                0.0
            };
            if !first.is_finite()
                || !last.is_finite()
                || first > MAX_SAFE
                || last > MAX_SAFE
                || last < -MAX_SAFE
            {
                return Err("Event cycle precision".into());
            }
            if last - first + 1.0 > (4096 - pending.len()) as f64 {
                return Err("Event occurrence budget".into());
            }
            if last < first {
                continue;
            }
            for cycle in first as u64..=last as u64 {
                let position = marker.tick
                    + if looping {
                        cycle as f64 * clip.duration_ticks
                    } else {
                        0.0
                    };
                if position > start && position <= end {
                    pending.push((marker, cycle, position));
                }
            }
        }
        pending.sort_by(|a, b| a.2.total_cmp(&b.2).then(a.0.id.cmp(&b.0.id)));
        pending
            .into_iter()
            .map(|(marker, cycle, position)| {
                let (mut low, mut high) = (from + 1, to);
                while low < high {
                    let mid = low + (high - low) / 2;
                    if instance_position(animation_id, ticks_per_second, state, clip, mid)?
                        >= position
                    {
                        high = mid
                    } else {
                        low = mid + 1
                    }
                }
                Ok(Occurrence {
                    event_id: marker.id.clone(),
                    instance_id: state.instance_id.clone(),
                    clip_id: state.clip_id.clone(),
                    cycle,
                    clip_tick: marker.tick,
                    simulation_tick: low,
                    payload: marker.payload.clone(),
                })
            })
            .collect()
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    #[ignore]
    fn matches_typescript() {
        let path = std::env::var("AIGAME_EVENTS_FIXTURE").unwrap();
        let fixture: Value = serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap();
        let clips: Vec<Clip> = serde_json::from_value(fixture["source"]["clips"].clone()).unwrap();
        let set =
            EventSet::parse(&serde_json::to_vec(&fixture["definition"]).unwrap(), &clips).unwrap();
        for case in fixture["cases"].as_array().unwrap() {
            let state: Instance = serde_json::from_value(case["state"].clone()).unwrap();
            let result = set.collect(
                fixture["source"]["animationId"].as_str().unwrap(),
                fixture["source"]["ticksPerSecond"].as_u64().unwrap(),
                &state,
                &clips,
                case["from"].as_u64().unwrap(),
                case["to"].as_u64().unwrap(),
            );
            if case["error"] == true {
                assert!(result.is_err());
            } else {
                let expected: Vec<Occurrence> =
                    serde_json::from_value(case["expected"].clone()).unwrap();
                assert_eq!(result.unwrap(), expected);
            }
        }
        for invalid in fixture["invalid"].as_array().unwrap() {
            assert!(EventSet::parse(&serde_json::to_vec(invalid).unwrap(), &clips).is_err());
        }
    }
}
