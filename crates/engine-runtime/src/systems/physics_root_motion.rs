//! Trusted prepared root deltas enter the same deferred character command path.
//! Source-selected adapters prepare deltas after guest/controller success.
use super::physics::{CharacterCommand, PhysicsSystem3};
use crate::native_components::StorageError;
use ai_game_physics::{CharacterSettings, MAX_COMMANDS};
use std::collections::BTreeSet;
#[derive(Debug)]
pub(crate) struct RootIntent {
    pub body: String,
    pub translation: [f64; 3],
}
fn error(code: &'static str) -> StorageError {
    StorageError {
        code,
        operation: None,
        key: None,
        detail: code.into(),
    }
}
impl PhysicsSystem3 {
    pub(crate) fn queue_animation_root_batch(
        &mut self,
        intents: &[RootIntent],
        next_tick: u64,
    ) -> Result<(), StorageError> {
        if self.world.tick().checked_add(1) != Some(next_tick) || next_tick > 9_007_199_254_740_991
        {
            return Err(error("SDK_ANIMATION_ROOT_TICK_INVALID"));
        }
        if intents.len() > 32 {
            return Err(error("SDK_ANIMATION_ROOT_ACTOR_LIMIT"));
        }
        if self.pending.len()
            + self.pending_characters.len()
            + self.pending_removals.len()
            + self.pending_births.len()
            + intents.len()
            > MAX_COMMANDS
        {
            return Err(error("SDK_PHYSICS_COMMAND_LIMIT"));
        }
        let mut ids = BTreeSet::new();
        let mut prepared = Vec::with_capacity(intents.len());
        for intent in intents {
            if !self.bindings.contains_key(&intent.body) {
                return Err(error("PHYSICS_BODY_UNKNOWN"));
            }
            if !ids.insert(&intent.body)
                || self.pending_motion_ids.contains(&intent.body)
                || self.pending_character_ids.contains(&intent.body)
                || self.pending_removals.contains(&intent.body)
            {
                return Err(error("SDK_PHYSICS_COMMAND_CONFLICT"));
            }
            if intent.translation[1] != 0.0
                || intent
                    .translation
                    .iter()
                    .any(|v| !v.is_finite() || v.abs() > 10.0)
            {
                return Err(error("SDK_ANIMATION_ROOT_INVALID"));
            }
            let translation = intent.translation.map(|v| v as f32);
            let settings = CharacterSettings {
                offset: 0.01,
                max_slope_angle: std::f32::consts::FRAC_PI_4,
                snap_to_ground: 0.15,
            };
            self.world
                .validate_character_body_motion(&intent.body, translation, settings)
                .map_err(|e| error(e.code))?;
            prepared.push(CharacterCommand {
                body: intent.body.clone(),
                translation,
                settings,
            });
        }
        prepared.sort_by(|a, b| a.body.cmp(&b.body));
        self.pending_character_ids
            .extend(prepared.iter().map(|c| c.body.clone()));
        self.commands_queued += prepared.len() as u64;
        self.pending_characters.extend(prepared);
        Ok(())
    }
}
