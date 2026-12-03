//! Immutable source authority. No VM, solver, world, transaction or event queue.
use super::*;
pub(crate) mod work;
pub use work::RestoreSourceWork;
#[cfg(test)]
mod tests;
#[cfg(test)]
mod owned_tests;
use physics::checkpoint::{PhysicsRestore,PhysicsDefinition,definitions::ComponentDefinitions};
use std::borrow::Cow;

#[derive(Default,Clone)]
pub(crate) struct Policies {
    pub(crate) animation:Option<Rc<AnimationClockSource>>,
    pub(crate) audio:Option<Rc<AudioSource>>,
    pub(crate) activity:Option<Rc<ActivitySource>>,
}

/// One candidate's rule instance choice, never retained in a source definition.
pub(crate) enum VmAssembly { Independent(Duration), Admitted(ColdRules) }
pub(crate) struct ColdRules {
    control:control::RuleExecutor, revision:String, timeout:Duration,
    cancellation:ExecutionCancellation,
}
impl VmAssembly {
    fn timeout(&self)->Duration {match self{Self::Independent(t)=>*t,Self::Admitted(c)=>c.timeout}}
    fn validate<V:ComponentValidator>(&self,source:&Definition<V>)->Result<(),ExecutionError>{
        if let Self::Admitted(c)=self {
            if c.revision!=source.revision || !Rc::ptr_eq(&c.control.modules,&source.modules) {
                return Err(failure("SDK_REVISION_CONFLICT","Cold rule instance belongs to another admitted source"));
            }
            if c.cancellation.is_cancelled(){return Err(failure("SDK_EXECUTION_CANCELLED","Cold source was cancelled"));}
        }
        Ok(())
    }
    fn finish<V:ComponentValidator>(self,source:&Definition<V>,observed:&mut dyn FnMut(&'static str))->Result<(control::RuleExecutor,ExecutionCancellation),ExecutionError>{
        self.validate(source)?;
        match self {
            Self::Independent(_)=>{
                let control=control::RuleExecutor::from_definition(source.modules.clone(),source.systems.clone(),source.behaviors.clone())?;
                observed("restore-independent-vm");Ok((control,ExecutionCancellation::default()))
            },
            Self::Admitted(c)=>{observed("restore-admitted-cold-vm");Ok((c.control,c.cancellation))}
        }
    }
}

pub(crate) struct Definition<V:ComponentValidator> {
    world:crate::native_components::WorldRestoreDefinition<V>,
    physical_components:ComponentDefinitions,
    physics:PhysicsDefinition,
    navigation:Option<Rc<navigation::checkpoint::NavigationDefinition>>,
    modules:Rc<Vec<NativeModule>>,
    systems:Vec<NativeSystem>,
    behaviors:Rc<BTreeMap<String,String>>,
    behavior_instances:Option<Rc<crate::behavior::BehaviorSource>>,
    policies:Policies,
    revision:String,
    checkpoint_version:u32,
    object_model:bool,
    persistence_version:Option<String>,
    game_flow:Option<game_flow::Definition>,
    game_pause:Option<Rc<game_pause::Source>>,
    persistence_regions:Option<PersistenceRegions>,
    selection:crate::native_components::ComponentDeltaSelection,
}
impl<V:ComponentValidator> std::fmt::Debug for Definition<V> {
    fn fmt(&self,f:&mut std::fmt::Formatter<'_>)->std::fmt::Result{f.debug_struct("RestoreDefinition").field("revision",&self.revision).finish_non_exhaustive()}
}
impl<V:ComponentValidator+'static> Definition<V> {
    /// Capture authority and move the same newly admitted, never-run VM together.
    pub(crate) fn take_cold(source:NativeExecution<V>)->Result<(Rc<Self>,VmAssembly),ExecutionError>{
        let definition=Rc::new(Self::capture(&source)?);
        if source.control.work.module_instantiations!=0 || source.control.work.system_calls!=0 {
            return Err(failure("SDK_PHYSICS_LIFECYCLE_INVALID","Cold rule instance has executed guest code"));
        }
        let rules=ColdRules{control:source.control,revision:source.revision,timeout:source.timeout,cancellation:source.cancellation};
        Ok((definition,VmAssembly::Admitted(rules)))
    }
    pub(crate) fn selected(source:&NativeExecution<V>)->Result<Option<Rc<Self>>,ExecutionError>{
        if source.systems.physics.is_none()||!source.systems.terrain.is_empty(){return Ok(None);}
        Self::capture(source).map(|s|Some(Rc::new(s)))
    }

    pub(crate) fn capture(source:&NativeExecution<V>)->Result<Self,ExecutionError>{
        if !source.systems.terrain.is_empty(){return Err(failure("TERRAIN_SAVE_UNAVAILABLE","Surface solver persistence has no admitted external save contract"));}
        if source.tick()!=0||source.failed||source.cancellation.is_cancelled(){return Err(failure("SDK_PHYSICS_LIFECYCLE_INVALID","Restore definition requires a fresh physical source execution"));}
        let driver=source.systems.physics.as_ref().ok_or_else(||failure("SDK_PHYSICS_CHECKPOINT_INVALID","No source driver"))?.borrow();
        let world=source.world.borrow();
        Ok(Self{world:world.restore_definition(),physical_components:ComponentDefinitions::capture(&world,&driver.restored_engine_keys())?,
            physics:driver.restore_definition()?,navigation:source.systems.navigation.as_ref().map(|n|n.borrow().definition.clone()),
            modules:source.control.modules.clone(),systems:source.control.definitions.clone(),behaviors:source.control.bindings.clone(),behavior_instances:source.control.instances.clone(),policies:source.restore_policies.clone(),
            revision:source.revision.clone(),checkpoint_version:source.checkpoint_version(),object_model:world.has_object_graph(),
            game_pause:source.state.borrow().game_pause.as_ref().map(|p|p.source.clone()),
            game_flow:source.state.borrow().persistence.as_ref().and_then(|p|p.game_flow.as_ref()).map(|f|f.definition.clone()),
            persistence_version:source.state.borrow().persistence.as_ref().map(|p|p.version.clone()),persistence_regions:source.persistence_regions.clone(),selection:source.component_delta_selection})
    }
    pub(crate) fn restore_untrusted(&self,saved:UntrustedNativePhysicsCheckpoint,assembly:VmAssembly,observed:&mut dyn FnMut(&'static str))->Result<NativeExecution<V>,ExecutionError>{
        let (saved,cancel_pending)=saved.admit(&self.revision,observed)?;
        let candidate=self.restore_parts(Cow::Owned(saved.components),PhysicsRestore::Prepared(saved.physics),saved.navigation.as_ref(),assembly,observed)?;
        if cancel_pending && let Some(mailbox)=candidate.state.borrow_mut().persistence.as_mut(){
            for request in &mut mailbox.requests {if request.outcome.is_none(){request.outcome=Some(PersistenceOutcome::Failed{code:"NATIVE_SAVE_RESTORE_CANCELLED".into()});}}
        }
        Ok(candidate)
    }
    pub(crate) fn restore_checked(&self,saved:&NativePhysicsCheckpoint,assembly:VmAssembly,observed:&mut dyn FnMut(&'static str))->Result<NativeExecution<V>,ExecutionError>{
        self.restore_parts(Cow::Borrowed(&saved.components),PhysicsRestore::Checkpoint(&saved.physics),saved.navigation.as_ref(),assembly,observed)
    }
    fn restore_parts(&self,mut saved:Cow<'_,NativeCheckpoint>,saved_physics:PhysicsRestore<'_>,
        saved_navigation:Option<&navigation::NavigationCheckpoint>,assembly:VmAssembly,
        observed:&mut dyn FnMut(&'static str))->Result<NativeExecution<V>,ExecutionError>{
        assembly.validate(self)?;
        let timeout=assembly.timeout();
        if timeout.is_zero()||timeout>Duration::from_secs(25){return Err(failure("SDK_EXECUTION_LIMIT","module/system/source/timeout limit"));}
        if self.persistence_regions!=saved.persistence_regions||self.revision!=saved.execution_revision
            ||self.navigation.is_some()!=saved_navigation.is_some()||self.checkpoint_version!=saved.version
            ||self.object_model!=saved.object_metadata.is_some()||saved.tick>9_007_199_254_740_991
            ||self.persistence_version.as_deref()!=saved.state.persistence.as_ref().map(|p|p.version.as_str()){
            return Err(failure("SDK_REVISION_CONFLICT","Physics snapshot source or model differs"));
        }
        if self.game_flow.as_ref()!=saved.state.persistence.as_ref().and_then(|p|p.game_flow.as_ref()).map(|f|&f.definition){return Err(failure("SDK_GAME_FLOW_SOURCE_CONFLICT","Saved game-flow definition differs from source"));}
        if self.behavior_instances.as_deref()!=saved.state.behavior.as_ref().map(|s|&s.source){return Err(failure("SDK_BEHAVIOR_SOURCE_CONFLICT","Saved behavior definition differs from source"));}
        if self.game_pause.as_deref()!=saved.state.game_pause.as_ref().map(|s|&s.source){return Err(failure("SDK_GAME_PAUSE_SOURCE_CONFLICT","Saved pause source differs"));}
        activity::validate_archive(self.policies.activity.as_deref(),saved.dormant_prefabs.as_ref())?;
        observed("restore-source-model-validation");
        let mut physics=self.physics.restore_full_observed(saved_physics,&self.revision,&self.systems,observed)?;
        physics.validate_pending_contact_stay(&saved.state)?;
        physics.validate_definition_components(&saved,&self.world,&self.physical_components)?;
        observed("restore-component-definition-validation");
        let keys=physics.restored_engine_keys();
        let mut world=match &mut saved {
            Cow::Owned(saved)=>self.world.restore_owned_candidate_observed(crate::native_components::OwnedWorldRestore {
                objects:std::mem::take(&mut saved.objects),components:std::mem::take(&mut saved.components),
                object_metadata:saved.object_metadata.take(),tick:saved.tick,scene_instances:saved.scene_instances.take(),
            },&keys,observed),
            Cow::Borrowed(saved)=>self.world.restore_candidate_observed(*saved,&keys,observed),
        }.map_err(|e|failure(e.code,e.detail))?;
        observed("restore-world-components-and-indexes");
        let solver_tick = if let Some(pause) = &saved.state.game_pause {
            pause.clock.validate(saved.tick).map_err(|e|failure(e.code,e.detail))?;
            pause.clock.gameplay_tick
        } else { saved.tick };
        physics.validate_restored_components(&mut world,saved.tick,solver_tick)?;
        observed("restore-solver-component-validation");
        let navigation=match (&self.navigation,saved_navigation){(Some(source),Some(saved))=>Some(Rc::new(RefCell::new(source.restore_full(saved,&physics)?))),(None,None)=>None,_=>unreachable!("checked model")};
        observed("restore-navigation");
        let (control,cancellation)=assembly.finish(self,observed)?;
        let mut candidate=NativeExecution{persistence_regions:self.persistence_regions.clone(),restore_policies:Default::default(),control,
            systems:systems::SimulationSystems{physics:Some(Rc::new(RefCell::new(physics))),navigation,..Default::default()},
            plan:plan::Plan::installed()?,component_delta_selection:self.selection,world:Rc::new(RefCell::new(world)),
            state:Rc::new(RefCell::new(state::TickState::new(0))),timeout,failed:false,revision:self.revision.clone(),cancellation};
        // Seed only the already source-matched clock for cold driver validation; full TickState validation follows.
        candidate.state.borrow_mut().game_pause=saved.state.game_pause.clone().map(game_pause::Runtime::from_snapshot);
        if let Some(source)=&self.policies.animation{candidate.install_animation_clocks_observed(source.clone(),observed)?;}
        if let Some(source)=&self.policies.audio{candidate.install_audio_controls_observed(source.clone(),false,observed)?;}
        observed("restore-animation-audio-validation");
        let animation_events=candidate.systems.animation.as_ref().map(|a|a.borrow().validate_committed_event_mailbox(
            &candidate.world.borrow(),saved.tick,&saved.state)).transpose()?.unwrap_or(false);
        observed("restore-animation-mailbox-validation");
        let ids=self.systems.iter().map(|s|s.id.as_str()).collect();
        let (saved_state,dormant)=match saved {Cow::Owned(saved)=>(saved.state,saved.dormant_prefabs),Cow::Borrowed(saved)=>(saved.state.clone(),saved.dormant_prefabs.clone())};
        candidate.state=Rc::new(RefCell::new(state::TickState::restore_physics_contacts_animation(saved_state,&ids,candidate.systems.physics.as_ref().unwrap().borrow().contact_stay(),animation_events).map_err(|e|failure(e.code,e.detail))?));
        if let Some(source)=&self.behavior_instances{candidate.install_behaviors(source.as_ref().clone())?;}
        if let Some(source)=&self.game_pause{candidate.install_game_pause(source.as_ref().clone())?;}
        observed("restore-tick-state-validation");
        if let Some(source)=&self.policies.activity{candidate.install_activity(source.clone())?;}
        candidate.install_dormant_archive(dormant)?;
        candidate.restore_policies=self.policies.clone();
        observed("restore-install-and-activity");
        Ok(candidate)
    }
}
