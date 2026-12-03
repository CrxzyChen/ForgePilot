//! Bounded, transaction-free marker preparation over admitted scalar clocks.
//! The runtime owns resource hashes, commit, checkpoint and next-Tick dispatch.
//! This module alone does not install a project/guest capability.
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

pub const MAX_ACTORS: usize = 32;
pub const MAX_EVENTS: usize = 256;
const MAX_SAFE: u64 = 9_007_199_254_740_991;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Definition {
    version: String,
    clips: Vec<Clip>,
}
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Clip {
    id: String,
    duration_ticks: f64,
    markers: Vec<Marker>,
    #[serde(skip)]
    loop_order: Vec<usize>,
}
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Marker {
    id: String,
    tick: f64,
}
#[derive(Debug)]
pub struct EventProgram {
    resource_hash: String,
    clips: BTreeMap<String, Clip>,
}
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Cursor {
    pub version: String,
    pub resource_hash: String,
    pub instance_id: String,
    pub clip_id: String,
    pub epoch: u64,
    pub absolute_tick: f64,
    pub simulation_tick: u64,
}
#[derive(Debug, Clone, Copy)]
pub struct ClockSample {
    pub absolute_tick: f64,
    pub simulation_tick: u64,
    pub looping: bool,
}
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Occurrence {
    pub instance_id: String,
    pub event_id: String,
    pub clip_id: String,
    pub epoch: u64,
    pub cycle: u64,
    pub clip_tick: f64,
    pub simulation_tick: u64,
}
#[derive(Debug, PartialEq)]
pub struct PreparedEvents {
    pub cursors: Vec<Cursor>,
    pub events: Vec<Occurrence>,
}
fn named(value: &str, prefix: &str) -> bool {
    value.len() <= 160
        && value.strip_prefix(prefix).is_some_and(|tail| {
            tail.as_bytes()
                .first()
                .is_some_and(u8::is_ascii_alphanumeric)
                && tail
                    .bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b"_./-".contains(&b))
        })
}
fn hash(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}
fn time(value: f64) -> bool {
    value.is_finite() && (0.0..=MAX_SAFE as f64).contains(&value)
}

impl EventProgram {
    /// Validate persisted scalar state against this already admitted definition.
    pub fn validate_saved_cursor(&self, cursor: &Cursor) -> Result<(), String> {
        self.validate_cursor(cursor).map(|_| ())
    }
    /// `resource_hash` must already be verified against the bytes by admission.
    pub fn parse(bytes: &[u8], resource_hash: &str) -> Result<Self, String> {
        if bytes.len() > 262_144 || !hash(resource_hash) {
            return Err("Animation event resource budget/hash".into());
        }
        let definition: Definition =
            serde_json::from_slice(bytes).map_err(|e| format!("Animation event schema: {e}"))?;
        if definition.version != "native-animation-events/1"
            || definition.clips.is_empty()
            || definition.clips.len() > 256
        {
            return Err("Animation event version/clip budget".into());
        }
        let mut clips = BTreeMap::new();
        let mut marker_ids = BTreeSet::new();
        for mut clip in definition.clips {
            if !named(&clip.id, "clip:") || !time(clip.duration_ticks) || clip.duration_ticks == 0.0
            {
                return Err("Animation event clip identity/duration".into());
            }
            for marker in &clip.markers {
                if !named(&marker.id, "animation-event:")
                    || !time(marker.tick)
                    || marker.tick > clip.duration_ticks
                    || !marker_ids.insert(marker.id.clone())
                    || marker_ids.len() > MAX_EVENTS
                {
                    return Err("Animation event marker identity/time/budget".into());
                }
            }
            clip.markers
                .sort_by(|a, b| a.tick.total_cmp(&b.tick).then(a.id.cmp(&b.id)));
            clip.loop_order = (0..clip.markers.len()).collect();
            let phase = |m: &Marker| {
                if m.tick == clip.duration_ticks {
                    0.0
                } else {
                    m.tick
                }
            };
            clip.loop_order.sort_by(|a, b| {
                phase(&clip.markers[*a])
                    .total_cmp(&phase(&clip.markers[*b]))
                    .then(clip.markers[*a].id.cmp(&clip.markers[*b].id))
            });
            if clips.insert(clip.id.clone(), clip).is_some() {
                return Err("Animation event duplicate clip".into());
            }
        }
        Ok(Self {
            resource_hash: resource_hash.into(),
            clips,
        })
    }
    fn validate_cursor(&self, cursor: &Cursor) -> Result<&Clip, String> {
        if cursor.version != "native-animation-event-cursor/1"
            || cursor.resource_hash != self.resource_hash
            || !named(&cursor.instance_id, "animation-instance:")
            || cursor.epoch > MAX_SAFE
            || cursor.simulation_tick > MAX_SAFE
            || !time(cursor.absolute_tick)
        {
            return Err("Animation event cursor identity/revision/time".into());
        }
        self.clips
            .get(&cursor.clip_id)
            .ok_or_else(|| "Animation event unknown clip".into())
    }
    /// Start a new epoch without replaying markers crossed by play/seek.
    /// The caller publishes this result only as part of a successful Tick.
    pub fn reset(
        &self,
        cursor: &Cursor,
        clip_id: &str,
        absolute_tick: f64,
        simulation_tick: u64,
    ) -> Result<Cursor, String> {
        self.validate_cursor(cursor)?;
        if !self.clips.contains_key(clip_id)
            || !time(absolute_tick)
            || simulation_tick < cursor.simulation_tick
            || simulation_tick > MAX_SAFE
            || cursor.epoch == MAX_SAFE
        {
            return Err("Animation event discontinuity identity/time/epoch".into());
        }
        Ok(Cursor {
            clip_id: clip_id.into(),
            epoch: cursor.epoch + 1,
            absolute_tick,
            simulation_tick,
            ..cursor.clone()
        })
    }
    /// All actors represent the same single authoritative Tick. Material parts
    /// are deliberately absent: they consume a pose, never duplicate a cursor.
    /// No supplied cursor is mutated, even when the final actor exceeds budget.
    pub fn prepare_tick(
        &self,
        actors: &[(&Cursor, ClockSample)],
    ) -> Result<PreparedEvents, String> {
        if actors.len() > MAX_ACTORS {
            return Err("Animation event actor budget".into());
        }
        let mut ordered = BTreeMap::new();
        let mut tick = None;
        for (cursor, sample) in actors {
            self.validate_cursor(cursor)?;
            if !time(sample.absolute_tick)
                || sample.absolute_tick < cursor.absolute_tick
                || sample.simulation_tick > MAX_SAFE
                || cursor.simulation_tick.checked_add(1) != Some(sample.simulation_tick)
                || tick.is_some_and(|t| t != sample.simulation_tick)
                || ordered
                    .insert(&cursor.instance_id, (*cursor, *sample))
                    .is_some()
            {
                return Err("Animation event actor identity/clock interval".into());
            }
            tick = Some(sample.simulation_tick);
        }
        let mut output = PreparedEvents {
            cursors: vec![],
            events: vec![],
        };
        for (cursor, sample) in ordered.values() {
            let clip = &self.clips[&cursor.clip_id];
            let start = if sample.looping {
                cursor.absolute_tick
            } else {
                cursor.absolute_tick.min(clip.duration_ticks)
            };
            let end = if sample.looping {
                sample.absolute_tick
            } else {
                sample.absolute_tick.min(clip.duration_ticks)
            };
            let mut pending = vec![];
            if start != end && !clip.markers.is_empty() {
                if sample.looping {
                    let first = (start / clip.duration_ticks).floor();
                    let last = (end / clip.duration_ticks).floor();
                    if !first.is_finite()
                        || !last.is_finite()
                        || first > MAX_SAFE as f64
                        || last > MAX_SAFE as f64
                    {
                        return Err("Animation event cycle precision".into());
                    }
                    // Every complete interior cycle crosses every marker.
                    // Bound work before enumerating even a very large time jump.
                    if (last - first - 1.0).max(0.0) * clip.markers.len() as f64
                        > (MAX_EVENTS - output.events.len()) as f64
                    {
                        return Err("Animation event occurrence budget".into());
                    }
                    for base_cycle in first as u64..=last as u64 {
                        let base = base_cycle as f64 * clip.duration_ticks;
                        let position = |i: &usize| {
                            base + if clip.markers[*i].tick == clip.duration_ticks {
                                0.0
                            } else {
                                clip.markers[*i].tick
                            }
                        };
                        let lower = clip.loop_order.partition_point(|i| position(i) <= start);
                        let upper = clip.loop_order.partition_point(|i| position(i) <= end);
                        for index in &clip.loop_order[lower..upper] {
                            let marker = &clip.markers[*index];
                            let cycle = if marker.tick == clip.duration_ticks {
                                let Some(cycle) = base_cycle.checked_sub(1) else {
                                    continue;
                                };
                                cycle
                            } else {
                                base_cycle
                            };
                            if output.events.len() + pending.len() == MAX_EVENTS {
                                return Err("Animation event occurrence budget".into());
                            }
                            pending.push((position(index), marker, cycle));
                        }
                    }
                } else {
                    let lower = clip.markers.partition_point(|m| m.tick <= start);
                    let upper = clip.markers.partition_point(|m| m.tick <= end);
                    if output.events.len() + upper - lower > MAX_EVENTS {
                        return Err("Animation event occurrence budget".into());
                    }
                    pending.extend(clip.markers[lower..upper].iter().map(|m| (m.tick, m, 0)));
                }
            }
            pending.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.id.cmp(&b.1.id)));
            output
                .events
                .extend(pending.into_iter().map(|(_, marker, cycle)| Occurrence {
                    instance_id: cursor.instance_id.clone(),
                    event_id: marker.id.clone(),
                    clip_id: cursor.clip_id.clone(),
                    epoch: cursor.epoch,
                    cycle,
                    clip_tick: marker.tick,
                    simulation_tick: sample.simulation_tick,
                }));
            output.cursors.push(Cursor {
                absolute_tick: sample.absolute_tick,
                simulation_tick: sample.simulation_tick,
                ..(*cursor).clone()
            });
        }
        Ok(output)
    }
}

#[cfg(test)]
mod tests;
