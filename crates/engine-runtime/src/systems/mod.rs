//! Resident authoritative systems. The transaction lends world/state only to
//! an admitted stage; guest bindings queue intents, never run a solver.
use crate::native_execution::{
    NativeExecution, NativeCheckpoint, ExecutionError, NativeSystem, StateSnapshot, PersistenceInput,
    state, restore_source, partitions,
};
#[cfg(test)]
use crate::native_execution::{ExecutionCancellation, NativeModule, UntrustedNativePhysicsCheckpoint};
use crate::native_components::{ComponentKey, ComponentValidator, ResidentComponents};
use ai_game_core::execution::execution_failure as failure;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{cell::RefCell, collections::{BTreeMap, BTreeSet}, rc::Rc};
#[cfg(test)]
use std::time::Duration;
pub(crate) mod activity;
pub(crate) mod physics;
pub(crate) mod navigation;
pub(crate) mod navigation_binding;
pub(crate) mod navigation_regions;
pub(crate) mod animation;
pub(crate) mod audio;
pub(crate) mod terrain;
pub(crate) mod physics_character;
pub(crate) mod physics_lifecycle;
pub(crate) mod physics_motion;
pub(crate) mod physics_joints;
pub(crate) mod physics_assemblies;
pub(crate) mod physics_prefab;
pub(crate) mod physics_query;
pub(crate) mod physics_root_motion;
pub(crate) mod physics_checkpoint;

use crate::execution::plan::{Permit, Phase};

#[derive(Default)]
pub(crate) struct SimulationSystems {
    pub(crate) activity: Option<activity::Activity>,
    pub(crate) terrain: Vec<terrain::Binding>,
    pub(crate) physics: Option<Rc<RefCell<physics::PhysicsSystem>>>,
    pub(crate) navigation: Option<Rc<RefCell<navigation::NavigationSystem>>>,
    pub(crate) animation: Option<Rc<RefCell<animation::AnimationSystem>>>,
    pub(crate) audio: Option<Rc<RefCell<audio::AudioSystem>>>,
}
pub(crate) struct WorldStage<'a, V: ComponentValidator> {
    pub(crate) world: &'a Rc<RefCell<ResidentComponents<V>>>,
    pub(crate) state: &'a Rc<RefCell<state::TickState>>,
}
pub(crate) struct Bindings<'a> {
    pub(crate) activity: Option<&'a mut activity::Activity>,
    pub(crate) physics: Option<&'a Rc<RefCell<physics::PhysicsSystem>>>,
    pub(crate) navigation: Option<&'a Rc<RefCell<navigation::NavigationSystem>>>,
    pub(crate) animation: Option<&'a Rc<RefCell<animation::AnimationSystem>>>,
    pub(crate) audio: Option<&'a Rc<RefCell<audio::AudioSystem>>>,
}
impl SimulationSystems {
    pub(crate) fn bindings(&mut self) -> Bindings<'_> {
        Bindings {
            activity:self.activity.as_mut(),
            physics: self.physics.as_ref(),
            navigation: self.navigation.as_ref(),
            animation: self.animation.as_ref(),
            audio: self.audio.as_ref(),
        }
    }
    pub(crate) fn active(&self, phase: Phase) -> bool {
        match phase {
            Phase::Audio | Phase::Validation => self.audio.is_some(),
            Phase::Animation => self.animation.is_some(),
            Phase::Terrain => !self.terrain.is_empty(),
            Phase::Navigation => self.navigation.is_some(),
            Phase::Physics => self.physics.is_some(),
            _ => false,
        }
    }
    pub(crate) fn advance<V: ComponentValidator + 'static>(
        &mut self,
        phase: Phase,
        permit: Permit,
        world: &Rc<RefCell<ResidentComponents<V>>>,
        state: &Rc<RefCell<state::TickState>>,
        tick: u64,
        observed: &mut dyn FnMut(&'static str),
    ) -> Result<(), ExecutionError> {
        permit.require(phase)?;
        let frame = WorldStage { world, state };
        match phase {
            Phase::Audio => self.step_audio_controls(&frame),
            Phase::Animation => self.step_animation_clocks(&frame, observed),
            Phase::Terrain => self.step_terrain(&frame, observed),
            Phase::Navigation => self.step_navigation(),
            Phase::Physics => self.step_physics(&frame, tick, observed),
            Phase::Validation => self.validate_audio_commit(&frame),
            _ => Err(failure(
                "SDK_STAGE_ACCESS",
                "Not an authoritative system stage",
            )),
        }
    }
    pub(crate) fn discard_commands(&mut self) {
        if let Some(audio) = &self.audio {
            let mut a = audio.borrow_mut();
            a.pending.clear();
            a.queued = 0;
        }
        if let Some(animation) = &self.animation {
            let mut a = animation.borrow_mut();
            a.pending.clear();
            a.queued = 0;
            a.discontinuities.clear();
            a.controller_controls.clear();
            a.action_controls.clear();
        }
        if let Some(navigation) = &self.navigation {
            let mut n = navigation.borrow_mut();
            n.pending.clear();
            n.pending_obstacles.clear();
            n.pending_regions=None;
        }
        if let Some(physics) = &self.physics {
            physics.borrow_mut().discard_commands();
        }
    }
}
