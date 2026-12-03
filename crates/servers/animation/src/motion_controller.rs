//! Pause/speed-aware scalar graph composition. Runtime owns clip controls,
//! source-rate conversion, layers, poses, events and solver consumption.
use crate::{
    controller_time::{ControllerTime, TimeControl},
    locomotion_controller::ControllerProgram,
};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MotionState {
    pub version: String,
    pub definition_hash: String,
    pub state_id: String,
    pub parameters: BTreeMap<String, f64>,
    pub time: ControllerTime,
    pub clip_anchor_position: f64,
    #[serde(deserialize_with = "required_transition")]
    pub transition: Option<MotionTransition>,
}
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MotionTransition {
    pub id: String,
    pub from: String,
    pub to: String,
    pub start_position: f64,
    pub duration_ticks: u64,
    pub from_clip_anchor_position: f64,
}
#[derive(Debug, PartialEq)]
pub struct PoseStreams {
    pub target_clip: String,
    pub target_phase: f64,
    pub origin: Option<(String, f64, f64)>,
}
#[derive(Debug)]
pub struct MotionInput<'a> {
    pub state: &'a MotionState,
    pub updates: &'a BTreeMap<String, f64>,
    pub controls: &'a [TimeControl],
}
fn required_transition<'de, D: serde::Deserializer<'de>>(
    d: D,
) -> Result<Option<MotionTransition>, D::Error> {
    Option::<MotionTransition>::deserialize(d)
}
fn anchor(value: f64, current: f64) -> bool {
    value.is_finite() && value >= 0.0 && value <= current
}
impl MotionState {
    pub fn initial(program: &ControllerProgram, instance: &str) -> Result<Self, String> {
        let graph = program.initial_state(instance)?;
        Ok(Self {
            version: "native-animation-motion-controller/1".into(),
            definition_hash: graph.definition_hash,
            state_id: graph.state_id,
            parameters: graph.parameters,
            time: ControllerTime::initial(instance)?,
            clip_anchor_position: 0.0,
            transition: None,
        })
    }
    pub fn validate(&self, program: &ControllerProgram) -> Result<(), String> {
        self.time.validate()?;
        program.validate_parameters(&self.parameters)?;
        program.state_clip(&self.state_id)?;
        if self.version != "native-animation-motion-controller/1"
            || self.definition_hash != program.definition_hash()
            || !anchor(self.clip_anchor_position, self.time.position_tick)
        {
            return Err("Motion controller version/revision/clip anchor".into());
        }
        if let Some(t) = &self.transition {
            program.validate_transition(&t.id, &t.from, &t.to, t.duration_ticks)?;
            if t.to != self.state_id
                || t.duration_ticks == 0
                || !anchor(t.start_position, self.time.position_tick)
                || !anchor(t.from_clip_anchor_position, t.start_position)
                || self.clip_anchor_position != t.start_position
                || self.time.position_tick - t.start_position >= t.duration_ticks as f64
            {
                return Err("Motion controller saved fade/reference/active interval".into());
            }
        }
        Ok(())
    }
    pub fn prepare(
        &self,
        program: &ControllerProgram,
        updates: &BTreeMap<String, f64>,
        controls: &[TimeControl],
        next_tick: u64,
    ) -> Result<Self, String> {
        self.validate(program)?;
        if updates.len() > 8 {
            return Err("Motion controller parameter budget".into());
        }
        let mut next = self.clone();
        for (id, value) in updates {
            if !next.parameters.contains_key(id) {
                return Err("Motion controller unknown parameter".into());
            }
            next.parameters.insert(id.clone(), *value);
        }
        program.validate_parameters(&next.parameters)?;
        next.time = self.time.prepare(controls, next_tick)?;
        if let Some(t) = &next.transition {
            if next.time.fade_weight(t.start_position, t.duration_ticks)? == 1.0 {
                next.transition = None;
            }
            // A fade completing within this Tick publishes the target first.
            // The next callback can select a new transition without overlap.
        } else if let Some(choice) = program.choose_transition(&next.state_id, &next.parameters)? {
            let previous_anchor = next.clip_anchor_position;
            next.clip_anchor_position = self.time.position_tick;
            next.state_id = choice.to.clone();
            if choice.duration_ticks > 0
                && next
                    .time
                    .fade_weight(self.time.position_tick, choice.duration_ticks)?
                    < 1.0
            {
                next.transition = Some(MotionTransition {
                    id: choice.id,
                    from: choice.from,
                    to: choice.to,
                    start_position: self.time.position_tick,
                    duration_ticks: choice.duration_ticks,
                    from_clip_anchor_position: previous_anchor,
                });
            }
        }
        next.validate(program)?;
        Ok(next)
    }
    pub fn pose_streams(&self, program: &ControllerProgram) -> Result<PoseStreams, String> {
        self.validate(program)?;
        Ok(PoseStreams {
            target_clip: program.state_clip(&self.state_id)?.into(),
            target_phase: self.time.position_tick - self.clip_anchor_position,
            origin: self
                .transition
                .as_ref()
                .map(|t| -> Result<(String, f64, f64), String> {
                    Ok((
                        program.state_clip(&t.from)?.into(),
                        self.time.position_tick - t.from_clip_anchor_position,
                        self.time.fade_weight(t.start_position, t.duration_ticks)?,
                    ))
                })
                .transpose()?,
        })
    }
}
pub fn prepare_motion_batch(
    program: &ControllerProgram,
    actors: &[MotionInput<'_>],
    next_tick: u64,
) -> Result<Vec<MotionState>, String> {
    if actors.len() > 32
        || actors
            .iter()
            .try_fold(0usize, |total, input| {
                total.checked_add(input.controls.len())
            })
            .is_none_or(|n| n > 256)
    {
        return Err("Motion controller actor/shared control budget".into());
    }
    let mut ids = BTreeSet::new();
    actors
        .iter()
        .map(|input| {
            if !ids.insert(&input.state.time.instance_id) {
                return Err("Motion controller duplicate actor".into());
            }
            input
                .state
                .prepare(program, input.updates, input.controls, next_tick)
                .map_err(|e| format!("{}: {e}", input.state.time.instance_id))
        })
        .collect()
}
#[cfg(test)]
mod tests;
