//! Anchored scalar controller time. Clip epochs, world commit and poses belong
//! to the runtime; this evaluator does not install a selected capability.
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;
const MAX_SAFE: u64 = 9_007_199_254_740_991;
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ControllerTime {
    pub version: String,
    pub instance_id: String,
    pub tick: u64,
    pub anchor_tick: u64,
    pub anchor_position_tick: f64,
    pub position_tick: f64,
    pub speed_numerator: u64,
    pub speed_denominator: u64,
    pub playing: bool,
}
#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case", deny_unknown_fields)]
pub enum TimeControl {
    Pause,
    Resume,
    Speed { numerator: u64, denominator: u64 },
}
#[derive(Debug)]
pub struct ActorTimeInput<'a> {
    pub state: &'a ControllerTime,
    pub controls: &'a [TimeControl],
}
fn semantic(s: &str) -> bool {
    s.len() <= 160
        && s.strip_prefix("animation-instance:").is_some_and(|tail| {
            tail.as_bytes()
                .first()
                .is_some_and(u8::is_ascii_alphanumeric)
                && tail
                    .bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b"_./-".contains(&b))
        })
}
fn position(x: f64) -> bool {
    x.is_finite() && (0.0..=MAX_SAFE as f64).contains(&x)
}
impl ControllerTime {
    pub fn initial(instance: &str) -> Result<Self, String> {
        if !semantic(instance) {
            return Err("Controller time actor identity".into());
        }
        Ok(Self {
            version: "native-animation-controller-time/1".into(),
            instance_id: instance.into(),
            tick: 0,
            anchor_tick: 0,
            anchor_position_tick: 0.0,
            position_tick: 0.0,
            speed_numerator: 1,
            speed_denominator: 1,
            playing: true,
        })
    }
    fn at(&self, tick: u64) -> Result<f64, String> {
        if tick > MAX_SAFE || tick < self.anchor_tick {
            return Err("Controller time Tick interval".into());
        }
        let delta = if self.playing {
            let numerator = (tick - self.anchor_tick)
                .checked_mul(self.speed_numerator)
                .filter(|v| *v <= MAX_SAFE)
                .ok_or("Controller time numerator precision")?;
            numerator as f64 / self.speed_denominator as f64
        } else {
            0.0
        };
        let value = self.anchor_position_tick + delta;
        if !position(value) {
            return Err("Controller time position overflow".into());
        }
        Ok(value)
    }
    pub fn validate(&self) -> Result<(), String> {
        if self.version != "native-animation-controller-time/1"
            || !semantic(&self.instance_id)
            || self.tick > MAX_SAFE
            || self.anchor_tick > self.tick
            || !position(self.position_tick)
            || !position(self.anchor_position_tick)
            || !(1..=1000).contains(&self.speed_denominator)
            || self.speed_numerator > 16000
            || self.speed_numerator > 16 * self.speed_denominator
        {
            return Err("Controller time identity/anchor/speed".into());
        }
        if self.at(self.tick)? != self.position_tick {
            return Err("Controller time saved position differs from anchor".into());
        }
        Ok(())
    }
    /// Intents apply at the committed callback Tick. Reads of the supplied
    /// state remain unchanged until the caller publishes the prepared result.
    pub fn prepare(&self, controls: &[TimeControl], next_tick: u64) -> Result<Self, String> {
        self.validate()?;
        if controls.len() > 256
            || next_tick > MAX_SAFE
            || self.tick.checked_add(1) != Some(next_tick)
        {
            return Err("Controller time next Tick/control budget".into());
        }
        let mut next = self.clone();
        for control in controls {
            next.anchor_tick = self.tick;
            next.anchor_position_tick = self.position_tick;
            match control {
                TimeControl::Pause => next.playing = false,
                TimeControl::Resume => next.playing = true,
                TimeControl::Speed {
                    numerator,
                    denominator,
                } => {
                    next.speed_numerator = *numerator;
                    next.speed_denominator = *denominator;
                }
            }
            // Validate every intent, including an invalid speed later replaced
            // by a valid command in the same callback.
            next.validate()?;
        }
        next.tick = next_tick;
        next.position_tick = next.at(next_tick)?;
        if next.playing && next.speed_numerator != 0 && next.position_tick <= self.position_tick {
            return Err("Controller time positive-speed precision loss".into());
        }
        next.validate()?;
        Ok(next)
    }
    pub fn fade_weight(&self, start_position: f64, duration_ticks: u64) -> Result<f64, String> {
        self.validate()?;
        if !position(start_position) || start_position > self.position_tick || duration_ticks > 120
        {
            return Err("Controller time fade anchor/duration".into());
        }
        Ok(if duration_ticks == 0 {
            1.0
        } else {
            ((self.position_tick - start_position) / duration_ticks as f64).min(1.0)
        })
    }
    /// Reconstruct a committed anchor using the same rational expression.
    /// Runtime compares clock anchors rather than subtracting two independently
    /// rounded elapsed positions when verifying a fractional clip phase.
    pub fn position_at(&self, tick: u64) -> Result<f64, String> {
        self.validate()?;
        if tick > self.tick {
            return Err("Controller anchor is not committed".into());
        }
        self.at(tick)
    }
}
pub fn prepare_actor_times(
    actors: &[ActorTimeInput<'_>],
    next_tick: u64,
) -> Result<Vec<ControllerTime>, String> {
    if actors.len() > 32
        || actors
            .iter()
            .try_fold(0usize, |total, input| {
                total.checked_add(input.controls.len())
            })
            .is_none_or(|total| total > 256)
    {
        return Err("Controller time actor/shared control budget".into());
    }
    let mut ids = BTreeSet::new();
    actors
        .iter()
        .map(|input| {
            if !ids.insert(&input.state.instance_id) {
                return Err("Controller time duplicate actor".into());
            }
            input
                .state
                .prepare(input.controls, next_tick)
                .map_err(|e| format!("{}: {e}", input.state.instance_id))
        })
        .collect()
}
#[cfg(test)]
mod tests;
