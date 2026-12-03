//! Owns rule definitions, compiled VM and callback work. Runtime lends scoped
//! state and command bindings; no world, solver or host ownership is transferred.
use crate::native_execution::{ExecutionError, NativeModule, NativeSystem, ExecutionWork, ExecutionCancellation, checkpoint, state};
use crate::native_components::{ComponentValidator, ResidentComponents};
use crate::execution::plan;
use crate::systems::{self, physics, navigation, navigation_binding, animation, audio, physics_character, physics_lifecycle, physics_motion, physics_prefab, physics_query};
use ai_game_core::execution::execution_failure as failure;
use std::{cell::RefCell, collections::BTreeSet, rc::Rc, sync::{Arc, atomic::{AtomicBool, Ordering}}, time::{Duration, Instant}};
mod calls;
mod binding;
pub mod lifecycle;
#[cfg(test)]
mod lifecycle_tests;
#[cfg(test)]
mod dynamic_tests;
pub use binding::{BehaviorSource, BehaviorBinding};
pub(crate) mod system_cost;
use system_cost::SystemCost;
use ai_game_script_quickjs::rquickjs::{FromJs, Object};
use ai_game_script_quickjs::{module_loader as modules, vm::GuestVm};

pub(crate) struct RuleExecutor {
    pub(crate) script_debug: Option<crate::script_debug::ScriptDebugger>,
    dynamic_revision: Option<(u64,usize)>,
    guest: GuestVm,
    pub(crate) schedule: Vec<lifecycle::Invocation>,
    pub(crate) instances: Option<Rc<BehaviorSource>>,
    pub(crate) restoring: bool,
    pub(crate) bindings: Rc<std::collections::BTreeMap<String,String>>,
    pub(crate) modules: Rc<Vec<NativeModule>>,
    pub(crate) definitions: Vec<NativeSystem>,
    pub(crate) work: ExecutionWork,
    pub(crate) system_cost: Option<SystemCost>,
}
impl RuleExecutor {
    pub(crate) fn install_debug_modules(&mut self,schema:&str,modules:Vec<NativeModule>,timeout:Duration)->Result<(),ExecutionError>{
        if modules.len()!=self.modules.len()||modules.iter().zip(self.modules.iter()).any(|(a,b)|a.id!=b.id||a.source!=b.source){return Err(failure("SCRIPT_DEBUG_WORLD_MODULES","Instrumentation must retain every admitted module identity."));}
        let (instrumented,_)=Self::open(schema,modules,self.definitions.clone(),timeout)?;
        self.guest=instrumented.guest;
        self.modules=instrumented.modules;
        self.work.module_compilations+=instrumented.work.module_compilations;
        Ok(())
    }
    pub(crate) fn from_definition(modules:Rc<Vec<NativeModule>>,definitions:Vec<NativeSystem>,bindings:Rc<std::collections::BTreeMap<String,String>>)->Result<Self,ExecutionError>{
        let module_compilations=modules.len();
        Ok(Self{script_debug:None,dynamic_revision:None,schedule:lifecycle::schedule(&definitions,None),instances:None,restoring:false,bindings,guest:GuestVm::open(&modules)?,modules,definitions,work:ExecutionWork{module_compilations,..Default::default()},system_cost:None})
    }

    pub(crate) fn open(
        schema_revision: &str,
        modules: Vec<NativeModule>,
        systems: Vec<NativeSystem>,
        timeout: Duration,
    ) -> Result<(Self, String), ExecutionError> {
        if modules.len() > 256
            || systems.len() > 256
            || timeout.is_zero()
            || timeout > Duration::from_secs(25)
            || modules.iter().map(|m| m.code.len()).sum::<usize>() > 8 * 1024 * 1024
        {
            return Err(failure(
                "SDK_EXECUTION_LIMIT",
                "module/system/source/timeout limit",
            ));
        }
        let ids: BTreeSet<_> = modules.iter().map(|m| m.id.as_str()).collect();
        let system_ids: BTreeSet<_> = systems.iter().map(|s| s.id.as_str()).collect();
        let source_paths: BTreeSet<_> = modules.iter().map(|m| m.source.as_str()).collect();
        if ids.len() != modules.len()
            || source_paths.len() != modules.len()
            || system_ids.len() != systems.len()
            || modules
                .iter()
                .any(|m| m.id.is_empty() || !modules::canonical_source(&m.source))
            || systems
                .iter()
                .any(|s| s.id.is_empty() || s.export.is_empty() || !ids.contains(s.module.as_str()))
        {
            return Err(failure(
                "SDK_SCHEDULE_INVALID",
                "duplicate, missing or empty identity",
            ));
        }

        let revision = checkpoint::execution_revision(schema_revision, &modules, &systems)?;
        let module_compilations = modules.len();
        Ok((
            Self {
                script_debug: None,
                dynamic_revision: None,
                schedule:lifecycle::schedule(&systems,None),instances:None,restoring:false,
                bindings: Rc::default(),
                guest: GuestVm::open(&modules)?,
                modules: Rc::new(modules),
                definitions: systems,
                work: ExecutionWork {
                    module_compilations,
                    ..Default::default()
                },
                system_cost: None,
            },
            revision,
        ))
    }
    pub(crate) fn run<V: ComponentValidator + 'static>(
        &mut self,
        permit: plan::Permit,
        world: &Rc<RefCell<ResidentComponents<V>>>,
        state: &Rc<RefCell<state::TickState>>,
        mut bindings: systems::Bindings<'_>,
        expected_tick: u64,
        deadline: Instant,
        cancellation: &ExecutionCancellation,
        observed: &mut dyn FnMut(&'static str),
    ) -> Result<(), ExecutionError> {
        permit.require(plan::Phase::Control)?;
        if state.borrow().gameplay_paused(){
            let charge=state.borrow().behavior.as_ref().map(|b|b.facts.charge().map(|bytes|(b.facts.pending.len(),bytes))).transpose().map_err(|e|failure(e.code,e.detail))?;
            if let Some((count,bytes))=charge {state.borrow_mut().charge_lifecycle(count,bytes).map_err(|e|failure(e.code,e.detail))?;}
        }
        if let Some(source)=self.instances.as_ref().filter(|s|s.dynamic()) {
            let world=world.borrow();let facts=world.object_lifetimes().expect("installed lifetimes");
            let revision=(facts.next_batch,facts.pending.len());
            if self.dynamic_revision!=Some(revision){
                self.schedule=lifecycle::dynamic_schedule(&self.definitions,source,facts);self.dynamic_revision=Some(revision);
            }
        }
        let expired = Arc::new(AtomicBool::new(false));
        let marker = Arc::clone(&expired);
        let interrupt_cancel = cancellation.clone();
        let debug_clock = self.script_debug.clone();
        self.guest.install_interrupt(move || {
            if interrupt_cancel.is_cancelled() {
                return true;
            }
            let stop = Instant::now() >= deadline + debug_clock.as_ref().map_or(Duration::ZERO, |d|d.paused_duration());
            if stop {
                marker.store(true, Ordering::Relaxed);
            }
            stop
        });
        let mut current_system = None;
        let mut current_source = None;
        let result = self.guest.with_tick(|ctx, loader| {
            if let Some(debug)=&self.script_debug {loader.install_debug_hook(debug.bind(&ctx).map_err(|e|failure("SCRIPT_DEBUG_BIND",e))?);}
            if !state.borrow().gameplay_paused(){lifecycle::run(&ctx,&loader,&self.guest,&self.schedule,self.instances.is_some(),self.restoring,world,state,&bindings,expected_tick,&mut self.work,&mut current_system,&mut current_source,observed,self.script_debug.as_ref())?;}
            if let Some(activity) = bindings.activity.as_deref_mut().filter(|a| a.dormant_prefabs().is_some()) {
                if activity.stage_residency(&mut world.borrow_mut(), &mut state.borrow_mut())? {
                    let world = world.borrow();
                    let facts = world.object_lifetimes().expect("admitted dynamic behavior");
                    self.schedule = lifecycle::dynamic_schedule(&self.definitions, self.instances.as_ref().unwrap(), facts);
                    self.dynamic_revision = Some((facts.next_batch, facts.pending.len()));
                }
            }
            let incoming = state.borrow().incoming();
            for phase in [
                calls::CallbackPhase::Events,
                calls::CallbackPhase::FixedUpdate,
            ] {
                let event_phase = phase == calls::CallbackPhase::Events;
                if event_phase && incoming.is_empty() {
                    continue;
                }
                for invocation in &self.schedule {
                    let system=invocation.instance_system.as_ref().unwrap_or(&self.definitions[invocation.definition]);
                    if !state.borrow().allows_system(&system.id){continue;}
                    if invocation.instance.as_ref().is_some_and(|b|!lifecycle::ready(&world.borrow(),&state.borrow(),b)
                        || invocation.generation.is_some_and(|g|world.borrow().object_lifetime(&b.object).is_none_or(|l|l.generation!=g))){continue;}
                    if !event_phase&&bindings.activity.as_deref().is_some_and(|a|!a.allows(&system.id)){
                        self.work.activity_fixed_skips+=1;
                        continue;
                    }
                    observed("+controlScope");
                    current_system = Some(system.id.clone());
                    current_source = self.guest.source(&system.module).cloned();
                    self.guest
                        .set_call_origin(current_system.clone(), current_source.clone());
                    let access = world
                        .borrow_mut()
                        .begin_system_access(
                            Rc::clone(&system.writable),
                            system.object_namespace.clone(),
                        )
                        .map_err(|e| failure(e.code, e.detail));
                    observed("-controlScope");
                    access?;
                    // Object eligibility precedes module instantiation. A later
                    // event can change it, so SystemCall checks each event again.
                    if self.bindings.get(&system.id).is_some_and(|id|
                        !world.borrow().read_object(id).is_ok_and(|o|o.effective.enabled)) {
                        observed("+controlEndSystem");
                        let ended=world.borrow_mut().end_system().map_err(|e|failure(e.code,e.detail));
                        observed("-controlEndSystem");
                        ended?;
                        continue;
                    }

                    if let Some(debug)=&self.script_debug {debug.origin(crate::script_debug::Origin {tick:expected_tick,system:system.id.clone(),module:system.module.clone(),object:invocation.instance.as_ref().map(|b|b.object.clone()).or_else(||self.bindings.get(&system.id).cloned()),generation:invocation.instance.as_ref().and_then(|b|world.borrow().object_lifetime(&b.object).map(|l|l.generation)),handler:if event_phase{"onEvent"}else{"onFixedUpdate"}.into()});}
                    let probe = self.system_cost.as_mut().and_then(|cost| {
                        cost.start(system, current_source.as_deref().unwrap_or(""))
                    });
                    let calls_before = self.work.system_calls;
                    let call = (|| {
                        observed("+controlModuleLookup");
                        let definition = (|| {
                            let exports = Object::from_js(&ctx, loader.load(&ctx, &system.module)?)?;
                            exports.get::<_, Object>(system.export.as_str())
                        })();
                        observed("-controlModuleLookup");
                        let definition = definition?;
                        let lifetime = invocation.instance.as_ref().and_then(|b|world.borrow().object_lifetime(&b.object).cloned());
                        calls::SystemCall {
                            world,
                            physics: bindings.physics,
                            navigation: bindings.navigation,
                            animation: bindings.animation,
                            audio: bindings.audio,
                            state,
                            system,
                            object: invocation.instance.as_ref().map(|b|b.object.as_str()).or_else(||self.bindings.get(&system.id).map(String::as_str)),
                            instance: invocation.instance.as_ref(),
                            lifetime,
                            events: &incoming,
                            phase,
                            tick: expected_tick,
                            calls: &mut self.work.system_calls,
                        }
                        .invoke(&ctx, &definition, self.guest.state_view(), observed)?;
                        Ok::<_, ai_game_script_quickjs::rquickjs::Error>(())
                    })();
                    if let (Some(cost), Some(probe)) = (&mut self.system_cost, probe) {
                        cost.finish(
                            probe,
                            system,
                            current_source.as_deref().unwrap_or(""),
                            expected_tick,
                            event_phase,
                            self.work.system_calls - calls_before,
                            call.is_ok(),
                        );
                    }
                    if let Err(error) = call {
                        self.work.module_instantiations += loader.instantiated.get();
                        let caught = ctx.catch();
                        let detail = caught
                            .as_object()
                            .and_then(|o| o.get::<_, String>("message").ok())
                            .unwrap_or_else(|| error.to_string());
                        return Err(failure("SDK_SYSTEM_FAILED", detail));
                    }
                    observed("+controlEndSystem");
                    let ended = world
                        .borrow_mut()
                        .end_system()
                        .map_err(|e| failure(e.code, e.detail));
                    observed("-controlEndSystem");
                    ended?;
                }
            }
            self.work.module_instantiations += loader.instantiated.get();
            Ok(())
        });
        if result.is_ok()&&!state.borrow().gameplay_paused(){self.restoring=false;}
        self.guest.clear_interrupt();
        let pending_job = self.guest.is_job_pending();
        let async_origin = self.guest.take_async_origin();
        let result = if cancellation.is_cancelled() {
            Err(failure("SDK_EXECUTION_CANCELLED", "execution cancelled"))
        } else if expired.load(Ordering::Relaxed) {
            Err(failure("SDK_EXECUTION_TIMEOUT", "fixed Tick deadline"))
        } else if pending_job {
            (current_system, current_source) = async_origin;
            Err(failure(
                "SDK_ASYNC_UNSUPPORTED",
                "pending job cannot cross Tick",
            ))
        } else {
            result
        };

        result.map_err(|mut error| {
            error.system = current_system;
            error.source = current_source;
            error
        })
    }
}
