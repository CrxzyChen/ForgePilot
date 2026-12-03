//! Runtime lifecycle stages. World owns identity facts and component state.
use super::*;
use crate::native_components::StorageError;
pub use ai_game_world::native_components::lifetimes::{Lifetime, LifetimeChange, LifetimeSnapshot};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Snapshot {
    pub source: BehaviorSource,
    pub facts: LifetimeSnapshot,
    pub initialized: BTreeMap<String, Lifetime>,
}
impl Snapshot {
    pub(crate) fn validate(&self, systems: &BTreeSet<&str>) -> Result<(), StorageError> {
        let invalid = || ai_game_core::error("SDK_BEHAVIOR_CHECKPOINT_INVALID");
        self.source.validate().map_err(|_| invalid())?;
        if !matches!(self.source.version.as_str(), "native-object-behavior/2"|"native-object-behavior/3")
            || self.initialized.len() > 256
            || self.source.systems().any(|s|!systems.contains(s))
            || (self.source.dynamic() && self.facts.version!="object-lifetimes/2")
            || (!self.source.dynamic() && self.facts.version!="object-lifetimes/1")
            || (!self.source.dynamic() && self.facts.targets
                != self
                    .source
                    .bindings
                    .iter()
                    .map(|b| (b.object.clone(), b.state.clone().unwrap()))
                    .collect())
        {
            return Err(invalid());
        }
        self.facts.charge()?;
        let mut prior = self.facts.live.clone();
        let mut batch = u64::MAX;
        for c in self.facts.pending.iter().rev() {
            if c.batch > batch || prior.get(&c.object) != c.after.as_ref() {
                return Err(invalid());
            }
            batch = c.batch;
            if let Some(before) = &c.before {
                prior.insert(c.object.clone(), before.clone());
            } else {
                prior.remove(&c.object);
            }
        }
        if prior != self.initialized {
            return Err(invalid());
        }
        Ok(())
    }
}
#[derive(Clone)]
pub(crate) struct Invocation {
    pub generation: Option<u64>,
    pub definition: usize,
    /// Derived narrowed permissions only. Ordinary systems use their single
    /// authoritative definition directly, including cold assembly changes.
    pub instance_system: Option<NativeSystem>,
    pub instance: Option<BehaviorBinding>,
}
pub(crate) fn schedule(
    definitions: &[NativeSystem],
    source: Option<&BehaviorSource>,
) -> Vec<Invocation> {
    definitions
        .iter()
        .enumerate()
        .flat_map(|(definition,system)| {
            let selected: Vec<_> = source
                .into_iter()
                .flat_map(|s| s.bindings.iter())
                .filter(|b| b.system == system.id)
                .collect();
            if selected.is_empty() {
                return vec![Invocation {
                    generation:None,
                    definition,
                    instance_system: None,
                    instance: None,
                }];
            }
            let mut selected = selected;
            selected.sort_by(|a, b| a.object.cmp(&b.object));
            selected
                .into_iter()
                .map(|b| {
                    let mut system = system.clone();
                    system.writable = Rc::new(
                        system
                            .writable
                            .iter()
                            .filter(|k| k.object == b.object)
                            .cloned()
                            .collect(),
                    );
                    system.object_namespace = None;
                    Invocation {
                        generation:None,
                        definition,
                        instance_system: Some(system),
                        instance: Some(b.clone()),
                    }
                })
                .collect::<Vec<_>>()
        })
        .collect()
}
pub(crate) fn install<V: ComponentValidator + 'static>(
    execution: &mut crate::native_execution::NativeExecution<V>,
    source: BehaviorSource,
) -> Result<(), ExecutionError> {
    let bindings = source.admit(&execution.control.definitions, &execution.world.borrow())?;
    if source.version == "native-object-behavior/1" {
        if execution.state.borrow().behavior.is_some() {
            return Err(failure(
                "SDK_BEHAVIOR_SOURCE_CONFLICT",
                "Saved lifecycle without selected version",
            ));
        }
        execution.control.bindings = bindings;
        return Ok(());
    }
    let targets = source
        .bindings
        .iter()
        .map(|b| (b.object.clone(), b.state.clone().unwrap()))
        .collect();
    let saved = execution.state.borrow().behavior.clone();
    if saved.as_ref().is_some_and(|v| v.source != source) {
        return Err(failure(
            "SDK_BEHAVIOR_SOURCE_CONFLICT",
            "Saved lifecycle differs from admitted source",
        ));
    }
    // A restored source may not invent initial stages for a missing snapshot.
    if execution.tick() != 0 && saved.is_none() {
        return Err(failure(
            "SDK_BEHAVIOR_SOURCE_CONFLICT",
            "Missing saved lifecycle",
        ));
    }
    if source.dynamic() {
        if let Some(saved)=&saved {
            for lifetime in saved.facts.live.values().chain(saved.facts.pending.iter().flat_map(|c|c.before.iter().chain(c.after.iter()))) {
                let origin=lifetime.origin.as_ref().ok_or_else(||failure("SDK_BEHAVIOR_PERMISSION","Missing prefab origin"))?;
                // Restored provenance must be possible under the original source's
                // creation authority. A well-formed origin alone is not a grant.
                let namespace=origin.instance.split_once(':').map(|(namespace,_)|namespace);
                if !execution.control.definitions.iter().any(|s|s.object_namespace.as_deref().is_some_and(|n|Some(n)==namespace)) {
                    return Err(failure("SDK_BEHAVIOR_PERMISSION","Saved prefab origin is outside source creation authority"));
                }
            }
        }
    }
    if let Some(templates)=&source.templates {
        execution.world.borrow_mut().install_prefab_lifetimes(templates.iter().map(|t|((t.prefab.clone(),t.object.clone()),t.state.clone())).collect(),saved.as_ref().map(|s|s.facts.clone()))
            .map_err(|e|failure(e.code,e.detail))?;
    } else {
        execution.world.borrow_mut().install_object_lifetimes(targets, saved.as_ref().map(|s| s.facts.clone())).map_err(|e| failure(e.code, e.detail))?;
    }
    if saved.is_none() {
        execution.state.borrow_mut().behavior = Some(Snapshot {
            source: source.clone(),
            facts: execution.world.borrow().object_lifetimes().unwrap().clone(),
            initialized: BTreeMap::new(),
        });
    }
    execution.control.schedule = if source.dynamic() {dynamic_schedule(&execution.control.definitions,&source,execution.world.borrow().object_lifetimes().unwrap())}else{schedule(&execution.control.definitions, Some(&source))};
    execution.control.dynamic_revision = None;
    execution.control.restoring = saved.is_some();
    execution.control.instances = Some(Rc::new(source));
    Ok(())
}
pub(crate) fn sync<V: ComponentValidator>(
    world: &ResidentComponents<V>,
    state: &mut state::TickState,
) -> Result<(), ExecutionError> {
    if world.object_lifetimes_changed() {
        let facts = world.object_lifetimes().unwrap();
        state
            .charge_lifecycle(
                facts.pending.len(),
                facts.charge().map_err(|e| failure(e.code, e.detail))?,
            )
            .map_err(|e| failure(e.code, e.detail))?;
        state
            .behavior_mut()
            .map_err(|e| failure(e.code, e.detail))?
            .facts = facts.clone();
    }
    Ok(())
}
pub(crate) fn ready<V: ComponentValidator>(
    world: &ResidentComponents<V>,
    state: &state::TickState,
    b: &BehaviorBinding,
) -> bool {
    let Some(active) = state
        .behavior
        .as_ref()
        .and_then(|s| s.initialized.get(&b.object))
    else {
        return false;
    };
    active.enabled
        && world
            .object_lifetime(&b.object)
            .is_some_and(|v| v.generation == active.generation && v.enabled)
        && !world.object_lifetime_pending(&b.object)
}

pub(super) struct Transition<'a> {
    pub invocation: &'a Invocation,
    pub lifetime: Lifetime,
    pub handler: &'static str,
    pub retired: Option<serde_json::Value>,
}
pub(super) fn transitions<'a>(
    schedule: &'a [Invocation],
    changes: &[LifetimeChange],
) -> Vec<Transition<'a>> {
    let mut out = Vec::new();
    let mut start = 0;
    while start < changes.len() {
        let end = (start + 1..changes.len())
            .find(|&i| changes[i].batch != changes[start].batch)
            .unwrap_or(changes.len());
        let batch = &changes[start..end];
        let locate = |c: &LifetimeChange, exiting:bool| {
            schedule
                .iter()
                .enumerate()
                .find(|(_, i)| i.instance.as_ref().is_some_and(|b| b.object == c.object) && i.generation.is_none_or(|g|Some(g)==if exiting{c.before.as_ref()}else{c.after.as_ref()}.map(|l|l.generation)))
                .expect("source-bound watched object")
        };
        let mut exits: Vec<_> = batch
            .iter()
            .filter(|c| {
                c.before.as_ref().is_some_and(|b| {
                    c.after.is_none() || (b.enabled && !c.after.as_ref().unwrap().enabled)
                })
            })
            .collect();
        exits.sort_by_key(|c| {
            (
                std::cmp::Reverse(c.before.as_ref().unwrap().depth),
                locate(c,true).0,
                c.object.as_str(),
            )
        });
        for c in exits {
            let (_, invocation) = locate(c,true);
            let old = c.before.clone().unwrap();
            if old.enabled {
                out.push(Transition {
                    invocation,
                    lifetime: old.clone(),
                    handler: "onDisable",
                    retired: c.retired_state.clone(),
                });
            }
            if c.after.is_none() {
                out.push(Transition {
                    invocation,
                    lifetime: old,
                    handler: "onDestroy",
                    retired: c.retired_state.clone(),
                });
            }
        }
        let mut entries: Vec<_> = batch.iter().filter(|c| c.after.is_some()).collect();
        entries.sort_by_key(|c| {
            (
                c.after.as_ref().unwrap().depth,
                locate(c,false).0,
                c.object.as_str(),
            )
        });
        for c in entries {
            let (_, invocation) = locate(c,false);
            let now = c.after.clone().unwrap();
            if c.before.is_none() {
                out.push(Transition {
                    invocation,
                    lifetime: now.clone(),
                    handler: "onInitialize",
                    retired: None,
                });
            } else if c.before.as_ref().unwrap().parent != now.parent {
                out.push(Transition {
                    invocation,
                    lifetime: now.clone(),
                    handler: "onParentChanged",
                    retired: None,
                });
            }
            if now.enabled && c.before.as_ref().is_none_or(|b| !b.enabled) {
                out.push(Transition {
                    invocation,
                    lifetime: now,
                    handler: "onEnable",
                    retired: None,
                });
            }
        }
        start = end;
    }
    out
}

pub(super) fn run<'js, V: ComponentValidator + 'static>(
    ctx: &ai_game_script_quickjs::rquickjs::Ctx<'js>,
    loader: &Rc<ai_game_script_quickjs::module_loader::TickModules<'js>>,
    guest: &GuestVm,
    schedule: &[Invocation],
    selected: bool,
    restoring: bool,
    world: &Rc<RefCell<ResidentComponents<V>>>,
    state: &Rc<RefCell<state::TickState>>,
    bindings: &systems::Bindings<'_>,
    tick: u64,
    work: &mut ExecutionWork,
    current_system: &mut Option<String>,
    current_source: &mut Option<String>,
    observed: &mut dyn FnMut(&'static str),
    debug: Option<&crate::script_debug::ScriptDebugger>,
) -> Result<(), ExecutionError> {
    if !selected {
        if state.borrow().behavior.is_some() {
            return Err(failure(
                "SDK_BEHAVIOR_SOURCE_CONFLICT",
                "Lifecycle snapshot requires admitted behavior source",
            ));
        }
        return Ok(());
    }
    let changes = world
        .borrow_mut()
        .take_object_lifetime_changes()
        .map_err(|e| failure(e.code, e.detail))?;
    let mut calls = transitions(schedule, &changes);
    if restoring {
        let state = state.borrow();
        let stages = &state.behavior.as_ref().unwrap().initialized;
        let mut restored: Vec<_> = schedule
            .iter()
            .filter_map(|i| {
                let b = i.instance.as_ref()?;
                let old = stages.get(&b.object)?;
                let current = world.borrow().object_lifetime(&b.object).cloned()?;
                (old.generation == current.generation && i.generation.is_none_or(|g|g==current.generation)).then_some(Transition {
                    invocation: i,
                    lifetime: current,
                    handler: "onRestore",
                    retired: None,
                })
            })
            .collect();
        // Stable sort retains the original schedule/object order at equal depth.
        restored.sort_by_key(|t| t.lifetime.depth);
        calls.extend(restored);
    }
    if changes.is_empty() && calls.is_empty() {
        return Ok(());
    }
    let restore_count = calls.iter().filter(|c| c.handler == "onRestore").count();
    let restore_bytes = calls.iter().filter(|c|c.handler=="onRestore").try_fold(0,|bytes,c|{
        serde_json::to_vec(&serde_json::json!({"version":"native-object-behavior/2","handler":c.handler,"binding":c.invocation.instance,"lifetime":c.lifetime}))
            .map(|value|bytes+value.len()).map_err(|e|failure("SDK_BEHAVIOR_CHECKPOINT_INVALID",e))
    })?;
    let bytes = serde_json::to_vec(&changes)
        .map_err(|e| failure("SDK_BEHAVIOR_CHECKPOINT_INVALID", e))?
        .len()
        + restore_bytes;
    state
        .borrow_mut()
        .charge_lifecycle(changes.len() + restore_count, bytes)
        .map_err(|e| failure(e.code, e.detail))?;
    let mut initialized: BTreeSet<_> = state
        .borrow()
        .behavior
        .as_ref()
        .unwrap()
        .initialized
        .iter()
        .map(|(id, l)| (id.clone(), l.generation))
        .collect();
    for transition in calls {
        let invocation = transition.invocation;
        let instance = invocation.instance.as_ref().unwrap();
        if transition.retired.is_none()
            && world
                .borrow()
                .object_lifetime(&instance.object)
                .is_none_or(|v| v.generation != transition.lifetime.generation)
        {
            continue;
        }
        let identity = (instance.object.clone(), transition.lifetime.generation);
        // Birth followed by retirement before first delivery is a cancelled
        // instance, never a disable/destroy callback on uninitialized state.
        if transition.retired.is_some() && !initialized.contains(&identity) {
            continue;
        }
        if transition.handler == "onInitialize" {
            initialized.insert(identity.clone());
        }
        if transition.handler == "onDestroy" {
            initialized.remove(&identity);
        }
        let system = invocation.instance_system.as_ref().expect("instance access plan");
        *current_system = Some(system.id.clone());
        *current_source = guest.source(&system.module).cloned();
        guest.set_call_origin(current_system.clone(), current_source.clone());
        if let Some(debug)=debug {debug.origin(crate::script_debug::Origin {tick,system:system.id.clone(),module:system.module.clone(),object:Some(instance.object.clone()),generation:Some(transition.lifetime.generation),handler:transition.handler.into()});}
        world
            .borrow_mut()
            .begin_system_access(
                if transition.retired.is_some() {
                    Rc::default()
                } else {
                    system.writable.clone()
                },
                None,
            )
            .map_err(|e| failure(e.code, e.detail))?;
        observed("+controlLifecycleCallback");
        let result = (|| {
            let exports = Object::from_js(ctx, loader.load(ctx, &system.module)?)?;
            let definition = exports.get::<_, Object>(system.export.as_str())?;
            calls::SystemCall {
                world,
                physics: bindings.physics,
                navigation: bindings.navigation,
                animation: bindings.animation,
                audio: bindings.audio,
                state,
                system,
                object: Some(&instance.object),
                instance: Some(instance),
                lifetime: Some(transition.lifetime),
                events: &[],
                phase: calls::CallbackPhase::FixedUpdate,
                tick,
                calls: &mut work.system_calls,
            }
            .invoke_named(
                ctx,
                &definition,
                guest.state_view(),
                transition.handler,
                transition.retired.as_ref(),
            )
        })();
        observed("-controlLifecycleCallback");
        if let Err(e) = result {
            work.module_instantiations += loader.instantiated.get();
            let caught = ctx.catch();
            return Err(failure(
                "SDK_SYSTEM_FAILED",
                caught
                    .as_object()
                    .and_then(|o| o.get::<_, String>("message").ok())
                    .unwrap_or_else(|| e.to_string()),
            ));
        }
        world
            .borrow_mut()
            .end_system()
            .map_err(|e| failure(e.code, e.detail))?;
    }
    let mut state = state.borrow_mut();
    let stages = &mut state
        .behavior_mut()
        .map_err(|e| failure(e.code, e.detail))?
        .initialized;
    for c in changes {
        if let Some(v) = c.after {
            stages.insert(c.object, v);
        } else {
            stages.remove(&c.object);
        }
    }
    Ok(())
}

/// Rebuilt only on World membership/pending revision changes. Live and retiring
/// generations may share a semantic ID but never an access plan or definition.
pub(crate) fn dynamic_schedule(definitions:&[NativeSystem],source:&BehaviorSource,facts:&LifetimeSnapshot)->Vec<Invocation>{
    let templates=source.templates.as_ref().expect("dynamic contract");
    let mut identities=BTreeMap::new();
    for (object,lifetime) in facts.live.iter().chain(facts.pending.iter().flat_map(|c|c.before.iter().chain(c.after.iter()).map(move |l|(&c.object,l)))) {
        identities.insert((object,lifetime.generation),lifetime);
    }
    let mut out=Vec::new();
    for (definition,system) in definitions.iter().enumerate(){
        if !templates.iter().any(|t|t.system==system.id){out.push(Invocation{generation:None,definition,instance_system:None,instance:None});continue;}
        for ((object,generation),lifetime) in &identities {
            let origin=lifetime.origin.as_ref().expect("admitted dynamic origin");
            if let Some(t)=templates.iter().find(|t|t.system==system.id&&t.prefab==origin.prefab&&t.object==origin.object){
                let mut derived=system.clone();
                derived.writable=Rc::new(t.writable.iter().map(|component|crate::native_components::ComponentKey{object:(*object).clone(),component:component.clone()}).collect());
                derived.object_namespace=None;
                out.push(Invocation{generation:Some(*generation),definition,instance_system:Some(derived),instance:Some(BehaviorBinding{system:t.system.clone(),object:(*object).clone(),state:Some(t.state.clone())})});
            }
        }
    }
    out
}
