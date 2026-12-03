use super::input::InputAction;
use super::persistence::{PersistenceInput, PersistenceSnapshot};
use crate::native_components::{
    ComponentValidator, ResidentComponents, StorageError, semantic_id, value_charge,
};
use ai_game_script_quickjs::rquickjs::{Ctx, Object, Value as JsValue, function::Func};
use ai_game_script_quickjs::world_bindings::binding::{from_js, throw, to_js};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{cell::RefCell, collections::BTreeMap, rc::Rc};

#[cfg(test)]
#[test]
fn physics_state_restore_limits_engine_event_and_system_authority() {
    let systems = ["game:run"].into_iter().collect();
    let mut snapshot = TickState::new(42).snapshot();
    snapshot.pending_events.push(NativeEvent {
        kind: "core:physics-contact".into(),
        source_system: "engine:physics".into(),
        payload: serde_json::json!({}),
    });
    assert!(TickState::restore(snapshot.clone(), &systems).is_err());
    assert!(TickState::restore_physics(snapshot.clone(), &systems).is_ok());
    snapshot
        .systems
        .insert("engine:physics".into(), serde_json::json!({}));
    assert!(TickState::restore_physics(snapshot.clone(), &systems).is_err());
    snapshot.systems.clear();
    snapshot.pending_events[0].kind = "game:custom".into();
    assert!(TickState::restore_physics(snapshot.clone(), &systems).is_err());
    snapshot.pending_events[0].source_system = "engine:other".into();
    assert!(TickState::restore_physics(snapshot, &systems).is_err());
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct NativeEvent {
    pub kind: String,
    pub source_system: String,
    pub payload: Value,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct StateSnapshot {
    #[serde(default, skip_serializing_if="Option::is_none")]
    pub game_pause: Option<super::game_pause::Snapshot>,
    #[serde(default, skip_serializing_if="Option::is_none")]
    pub behavior: Option<crate::behavior::lifecycle::Snapshot>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub persistence: Option<PersistenceSnapshot>,
    pub inputs: BTreeMap<String, Value>,
    pub random: u32,
    pub systems: BTreeMap<String, Value>,
    pub pending_events: Vec<NativeEvent>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct StateDelta {
    #[serde(default, skip_serializing_if="Vec::is_empty")]
    pub game_input: Vec<super::game_pause::InputReceipt>,
    #[serde(default, skip_serializing_if="Option::is_none")]
    pub game_pause: Option<super::game_pause::Clock>,
    #[serde(default, skip_serializing_if="Option::is_none")]
    pub behavior: Option<crate::behavior::lifecycle::Snapshot>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub persistence_inputs: Vec<PersistenceInput>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub persistence: Option<PersistenceSnapshot>,
    pub inputs: BTreeMap<String, Value>,
    pub input_events: Vec<InputAction>,
    pub random: u32,
    pub systems: BTreeMap<String, Value>,
    pub pending_events: Vec<NativeEvent>,
}

struct Journal {
    game_input: Vec<super::game_pause::InputReceipt>,
    game_pause: Option<super::game_pause::Runtime>,
    behavior: Option<crate::behavior::lifecycle::Snapshot>,
    lifecycle_records: usize,
    lifecycle_bytes: usize,
    persistence_inputs: Vec<PersistenceInput>,
    persistence: Option<PersistenceSnapshot>,
    inputs: BTreeMap<String, Option<Value>>,
    input_events: Vec<InputAction>,
    random: u32,
    states: BTreeMap<String, Option<Value>>,
    events: Vec<NativeEvent>,
    event_bytes: usize,
}
pub(crate) struct TickState {
    pub(crate) game_pause: Option<super::game_pause::Runtime>,
    pub(crate) behavior: Option<crate::behavior::lifecycle::Snapshot>,
    pub(crate) network: Option<crate::network::State>,
    pub(crate) persistence: Option<PersistenceSnapshot>,
    pub(crate) inputs: BTreeMap<String, Value>,
    random: u32,
    states: BTreeMap<String, Value>,
    // Populated only by a repeated read of an unchanged state. Never serialized.
    detached_reads: BTreeMap<String, Option<String>>,
    incoming: Rc<Vec<NativeEvent>>,
    journal: Option<Journal>,
}
fn error(code: &'static str) -> StorageError {
    StorageError {
        code,
        operation: None,
        key: None,
        detail: code.into(),
    }
}
impl TickState {
    pub(crate) fn restore(
        snapshot: StateSnapshot,
        systems: &std::collections::BTreeSet<&str>,
    ) -> Result<Self, StorageError> {
        Self::restore_with_event_sources(snapshot, systems, systems)
    }

    pub(crate) fn restore_animation(
        snapshot: StateSnapshot,
        systems: &std::collections::BTreeSet<&str>,
    ) -> Result<Self, StorageError> {
        let mut sources = systems.clone();
        sources.insert("engine:animation");
        if snapshot
            .pending_events
            .iter()
            .any(|e| e.source_system == "engine:animation" && e.kind != "core:animation-marker")
        {
            return Err(error("SDK_EVENT_TYPE_INVALID"));
        }
        Self::restore_with_event_sources(snapshot, systems, &sources)
    }

    #[cfg(test)]
    pub(crate) fn restore_physics(
        snapshot: StateSnapshot,
        systems: &std::collections::BTreeSet<&str>,
    ) -> Result<Self, StorageError> {
        Self::restore_physics_contacts(snapshot, systems, false)
    }

    pub(crate) fn restore_physics_contacts(
        snapshot: StateSnapshot,
        systems: &std::collections::BTreeSet<&str>,
        continued: bool,
    ) -> Result<Self, StorageError> {
        Self::restore_physics_contacts_animation(snapshot, systems, continued, false)
    }
    pub(crate) fn restore_physics_contacts_animation(
        snapshot: StateSnapshot,
        systems: &std::collections::BTreeSet<&str>,
        continued: bool,
        animation: bool,
    ) -> Result<Self, StorageError> {
        if snapshot.pending_events.iter().any(|event| {
            event.source_system == "engine:physics"
                && event.kind != "core:physics-contact"
                && !(continued && event.kind == "core:physics-contact-stay")
        }) {
            return Err(error("SDK_EVENT_TYPE_INVALID"));
        }
        for event in &snapshot.pending_events {
            if event.source_system == "engine:physics" && event.kind == "core:physics-contact-stay"
            {
                let valid = event.payload.as_object().is_some_and(|payload| {
                    payload.len() == 3
                        && payload.get("sensor").is_some_and(Value::is_boolean)
                        && payload
                            .get("a")
                            .and_then(Value::as_str)
                            .zip(payload.get("b").and_then(Value::as_str))
                            .is_some_and(|(a, b)| semantic_id(a) && semantic_id(b) && a < b)
                });
                if !valid {
                    return Err(error("SDK_EVENT_TYPE_INVALID"));
                }
            }
        }
        let mut event_sources = systems.clone();
        event_sources.insert("engine:physics");
        if animation {
            if snapshot
                .pending_events
                .iter()
                .any(|e| e.source_system == "engine:animation" && e.kind != "core:animation-marker")
            {
                return Err(error("SDK_EVENT_TYPE_INVALID"));
            }
            event_sources.insert("engine:animation");
        }
        Self::restore_with_event_sources(snapshot, systems, &event_sources)
    }

    fn restore_with_event_sources(
        snapshot: StateSnapshot,
        systems: &std::collections::BTreeSet<&str>,
        event_sources: &std::collections::BTreeSet<&str>,
    ) -> Result<Self, StorageError> {
        if let Some(pause)=&snapshot.game_pause {pause.validate(systems)?;
            if snapshot.pending_events.iter().any(|e|pause.source.event_domain(e).is_none()){return Err(error("SDK_GAME_PAUSE_EVENT"));}
        }
        if let Some(behavior)=&snapshot.behavior {behavior.validate(systems)?;
            if behavior.source.dynamic() && behavior.source.systems().any(|id|snapshot.systems.contains_key(id)){return Err(error("SDK_BEHAVIOR_STATE_PERMISSION"));}}
        if let Some(mailbox) = &snapshot.persistence {
            mailbox.validate(systems)?;
        }
        if snapshot.inputs.len() > 256
            || snapshot
                .inputs
                .iter()
                .any(|(id, value)| !semantic_id(id) || !super::input::valid_value(value))
        {
            return Err(error("SDK_INPUT_INVALID"));
        }
        for (id, value) in &snapshot.systems {
            if !systems.contains(id.as_str()) {
                return Err(error("SDK_STATE_SYSTEM_INVALID"));
            }
            value_charge(value)?;
        }
        let lifecycle_count=snapshot.behavior.as_ref().map_or(0,|b|b.facts.pending.len());
        if snapshot.pending_events.len()+lifecycle_count > 256 {
            return Err(error("SDK_EVENT_LIMIT"));
        }
        let mut bytes = snapshot.behavior.as_ref().map(|b|b.facts.charge()).transpose()?.unwrap_or(0);
        for event in &snapshot.pending_events {
            if !event_sources.contains(event.source_system.as_str()) || !semantic_id(&event.kind) {
                return Err(error("SDK_EVENT_TYPE_INVALID"));
            }
            bytes += value_charge(&event.payload)? + event.kind.len() + event.source_system.len();
            if bytes > 1_048_576 {
                return Err(error("SDK_EVENT_LIMIT"));
            }
        }
        Ok(Self {
            game_pause:snapshot.game_pause.map(super::game_pause::Runtime::from_snapshot),
            persistence: snapshot.persistence,
            behavior: snapshot.behavior,
            inputs: snapshot.inputs,
            random: snapshot.random,
            states: snapshot.systems,
            detached_reads: BTreeMap::new(),
            incoming: Rc::new(snapshot.pending_events),
            journal: None,
            network: None,
        })
    }
    pub fn new(seed: u32) -> Self {
        Self {
            game_pause:None,
            behavior: None,
            persistence: None,
            inputs: BTreeMap::new(),
            random: seed,
            states: BTreeMap::new(),
            detached_reads: BTreeMap::new(),
            incoming: Rc::new(vec![]),
            journal: None,
            network: None,
        }
    }
    pub fn snapshot(&self) -> StateSnapshot {
        StateSnapshot {
            game_pause:self.game_pause.as_ref().map(super::game_pause::Runtime::snapshot),
            behavior: self.behavior.clone(),
            persistence: self.persistence.clone(),
            inputs: self.inputs.clone(),
            random: self.random,
            systems: self.states.clone(),
            pending_events: self.incoming.as_ref().clone(),
        }
    }
    pub fn incoming(&self) -> Rc<Vec<NativeEvent>> {
        Rc::clone(&self.incoming)
    }
    pub fn begin(&mut self, mut input_events: Vec<InputAction>) {
        assert!(self.journal.is_none(), "nested Tick state transaction");
        let pause_before=self.game_pause.clone();
        let mut game_input=Vec::new();
        if let Some(p)=&mut self.game_pause {
            let mut index=0;
            input_events.retain(|input|{
                let gameplay=p.source.actions.get(&input.action)==Some(&super::game_pause::Domain::Gameplay);
                let neutral=super::game_pause::neutral(&input.value);
                let code=if !p.source.actions.contains_key(&input.action){Some("SDK_GAME_PAUSE_ACTION")}
                    else if gameplay && !neutral && p.clock.paused {Some("NATIVE_GAME_PAUSED")}
                    else if gameplay && !neutral && p.blocked.contains(&input.action){Some("NATIVE_GAME_INPUT_NEUTRAL_REQUIRED")}
                    else {None};
                if gameplay {
                    if neutral {Rc::make_mut(&mut p.blocked).remove(&input.action);}
                    else if p.clock.paused {Rc::make_mut(&mut p.blocked).insert(input.action.clone());}
                }
                game_input.push(super::game_pause::InputReceipt{index,action:input.action.clone(),accepted:code.is_none(),code:code.map(str::to_owned),route_revision:p.clock.route_revision});index+=1;code.is_none()
            });
        }
        let mut inputs = BTreeMap::new();
        for input in &input_events {
            inputs
                .entry(input.action.clone())
                .or_insert_with(|| self.inputs.get(&input.action).cloned());
            self.inputs
                .insert(input.action.clone(), input.value.clone());
        }
        self.journal = Some(Journal {
            game_input,
            game_pause:pause_before,
            behavior: None, lifecycle_records:0, lifecycle_bytes:0,
            persistence_inputs: vec![],
            persistence: None,
            inputs,
            input_events,
            random: self.random,
            states: BTreeMap::new(),
            events: vec![],
            event_bytes: 0,
        });
        if let Some(pause)=&self.game_pause {
            if pause.clock.paused {
                let journal=self.journal.as_mut().unwrap();
                for event in self.incoming.iter().filter(|e|pause.source.event_domain(e)==Some(super::game_pause::Domain::Gameplay)) {
                    journal.event_bytes+=value_charge(&event.payload).expect("validated incoming event")+event.kind.len()+event.source_system.len();
                    journal.events.push(event.clone());
                }
            }
        }
    }
    pub fn commit(&mut self) -> StateDelta {
        let journal = self.journal.take().expect("active Tick state transaction");
        self.incoming = Rc::new(journal.events);
        StateDelta {
            game_input:journal.game_input,
            game_pause:self.game_pause.as_ref().map(|p|p.clock),
            behavior: journal.behavior.map(|_|self.behavior.as_ref().unwrap().clone()),
            persistence_inputs: journal.persistence_inputs,
            persistence: journal
                .persistence
                .map(|_| self.persistence.as_ref().expect("active mailbox").clone()),
            inputs: journal
                .inputs
                .into_keys()
                .map(|id| {
                    let value = self.inputs[&id].clone();
                    (id, value)
                })
                .collect(),
            input_events: journal.input_events,
            random: self.random,
            systems: journal
                .states
                .into_keys()
                .map(|id| {
                    let value = self.states[&id].clone();
                    (id, value)
                })
                .collect(),
            pending_events: self.incoming.as_ref().clone(),
        }
    }
    pub fn rollback(&mut self) {
        if let Some(network)=&mut self.network {network.rollback();}
        let journal = self.journal.take().expect("active Tick state transaction");
        self.game_pause=journal.game_pause;
        if let Some(old)=journal.behavior {self.behavior=Some(old);}
        if let Some(old) = journal.persistence {
            self.persistence = Some(old);
        }
        self.random = journal.random;
        for (id, old) in journal.inputs {
            if let Some(value) = old {
                self.inputs.insert(id, value);
            } else {
                self.inputs.remove(&id);
            }
        }
        for (system, old) in journal.states {
            self.detached_reads.remove(&system);
            if let Some(value) = old {
                self.states.insert(system, value);
            } else {
                self.states.remove(&system);
            }
        }
    }
    pub(crate) fn behavior_mut(&mut self)->Result<&mut crate::behavior::lifecycle::Snapshot,StorageError>{
        let value=self.behavior.as_mut().ok_or_else(||error("SDK_BEHAVIOR_SOURCE_CONFLICT"))?;
        let journal=self.journal.as_mut().ok_or_else(||error("SDK_LIFECYCLE_INVALID"))?;
        journal.behavior.get_or_insert_with(||value.clone());Ok(value)
    }
    pub(crate) fn finish_game_pause(&mut self)->Result<(),StorageError>{
        let Some(p)=&mut self.game_pause else{return Ok(());};
        if !p.clock.paused {p.clock.gameplay_tick=p.clock.gameplay_tick.checked_add(1).filter(|v|*v<=9_007_199_254_740_991).ok_or_else(||error("SDK_GAME_PAUSE_LIMIT"))?;}
        if let Some(paused)=p.request.take().filter(|v|*v!=p.clock.paused) {
            p.clock.route_revision=p.clock.route_revision.checked_add(1).filter(|v|*v<=9_007_199_254_740_991).ok_or_else(||error("SDK_GAME_PAUSE_LIMIT"))?;
            p.clock.paused=paused;
            for (id,value) in &mut self.inputs {
                if p.source.actions.get(id)!=Some(&super::game_pause::Domain::Gameplay){continue;}
                if !super::game_pause::neutral(value) {Rc::make_mut(&mut p.blocked).insert(id.clone());}
                self.journal.as_mut().unwrap().inputs.entry(id.clone()).or_insert_with(||Some(value.clone()));
                *value=if value.is_boolean(){Value::Bool(false)}else{serde_json::json!(0)};
            }
        }Ok(())
    }
    pub(crate) fn gameplay_tick(&self,global:u64)->u64 {self.game_pause.as_ref().map_or(global,|p|p.clock.gameplay_tick)}
    pub(crate) fn gameplay_paused(&self)->bool {self.game_pause.as_ref().is_some_and(|p|p.clock.paused)}
    pub(crate) fn control_system(&self,system:&str)->bool {self.game_pause.as_ref().is_some_and(|p|p.control(system))}
    pub(crate) fn allows_system(&self,system:&str)->bool {self.game_pause.as_ref().is_none_or(|p|p.allows(system))}
    pub(crate) fn allows_event(&self,system:&str,event:&NativeEvent)->bool {self.game_pause.as_ref().is_none_or(|p|p.source.systems.get(system).copied()==p.source.event_domain(event))}
    pub(crate) fn charge_lifecycle(&mut self,count:usize,bytes:usize)->Result<(),StorageError>{
        let j=self.journal.as_mut().ok_or_else(||error("SDK_LIFECYCLE_INVALID"))?;
        if j.lifecycle_records+count+j.events.len()>256 || j.lifecycle_bytes+bytes+j.event_bytes>1_048_576{return Err(error("SDK_EVENT_LIMIT"));}
        j.lifecycle_records+=count;j.lifecycle_bytes+=bytes;Ok(())
    }
    fn random(&mut self) -> Result<u32, StorageError> {
        if self.journal.is_none() {
            return Err(error("SDK_LIFECYCLE_INVALID"));
        }
        self.random = self
            .random
            .wrapping_mul(1_664_525)
            .wrapping_add(1_013_904_223);
        Ok(self.random)
    }
    pub(crate) fn persistence_mut(&mut self) -> Result<&mut PersistenceSnapshot, StorageError> {
        let mailbox = self
            .persistence
            .as_mut()
            .ok_or_else(|| error("SDK_PERSISTENCE_UNAVAILABLE"))?;
        let journal = self
            .journal
            .as_mut()
            .ok_or_else(|| error("SDK_LIFECYCLE_INVALID"))?;
        journal.persistence.get_or_insert_with(|| mailbox.clone());
        Ok(mailbox)
    }
    pub(crate) fn apply_persistence_inputs(&mut self, inputs: Vec<PersistenceInput>) {
        self.persistence_mut()
            .expect("validated mailbox")
            .apply_inputs(inputs.clone());
        self.journal
            .as_mut()
            .expect("active Tick")
            .persistence_inputs = inputs;
    }
    fn set_state(&mut self, system: &str, value: Value) -> Result<(), StorageError> {
        value_charge(&value)?;
        let journal = self
            .journal
            .as_mut()
            .ok_or_else(|| error("SDK_LIFECYCLE_INVALID"))?;
        journal
            .states
            .entry(system.into())
            .or_insert_with(|| self.states.get(system).cloned());
        self.detached_reads.remove(system);
        self.states.insert(system.into(), value);
        Ok(())
    }
    pub(crate) fn emit(
        &mut self,
        system: &str,
        kind: String,
        payload: Value,
    ) -> Result<(), StorageError> {
        if let Some(pause)=&self.game_pause {
            let domain=if matches!(system,"engine:physics"|"engine:animation"){Some(super::game_pause::Domain::Gameplay)}else{pause.source.events.get(&kind).copied()};
            if domain.is_none(){return Err(error("SDK_GAME_PAUSE_EVENT"));}
            if pause.clock.paused && domain==Some(super::game_pause::Domain::Gameplay){return Err(error("SDK_GAME_PAUSE_EVENT_BLOCKED"));}
        }
        if !semantic_id(&kind) {
            return Err(error("SDK_EVENT_TYPE_INVALID"));
        }
        let charge = value_charge(&payload)? + kind.len() + system.len();
        let journal = self
            .journal
            .as_mut()
            .ok_or_else(|| error("SDK_LIFECYCLE_INVALID"))?;
        if journal.events.len() + journal.lifecycle_records >= 256 || journal.event_bytes + journal.lifecycle_bytes + charge > 1_048_576 {
            return Err(error("SDK_EVENT_LIMIT"));
        }
        journal.events.push(NativeEvent {
            kind,
            source_system: system.into(),
            payload,
        });
        journal.event_bytes += charge;
        Ok(())
    }
}

fn test_safe_numbers(value: &Value) -> bool {
    match value {
        Value::Array(items) => items.iter().all(test_safe_numbers),
        Value::Object(items) => items.values().all(test_safe_numbers),
        Value::Number(n) if n.is_i64() || n.is_u64() => n.as_f64().is_some_and(|v| v.abs() <= 9_007_199_254_740_991.0),
        _ => true,
    }
}

type StateView = ai_game_script_quickjs::rquickjs::Persistent<ai_game_script_quickjs::rquickjs::Function<'static>>;

pub(crate) fn bind<'js, V: ComponentValidator + 'static>(
    ctx: &Ctx<'js>,
    sdk: &Object<'js>,
    world: &Rc<RefCell<ResidentComponents<V>>>,
    state: &Rc<RefCell<TickState>>,
    system: &str,
    state_view: &StateView,
) -> ai_game_script_quickjs::rquickjs::Result<()> {
    let scope = world.borrow().scope_token().map_err(|e| throw(ctx, e))?;
    let dynamic = state.borrow().behavior.as_ref().is_some_and(|b|b.source.dynamic() && b.source.systems().any(|id|id==system));
    bind_input(sdk, world, state, scope, system)?;
    let owner = Rc::clone(world);
    let data = Rc::clone(state);
    sdk.prop(
        "randomU32",
        Func::from(move |ctx: Ctx<'js>| {
            owner
                .borrow()
                .check_scope(scope)
                .map_err(|e| throw(&ctx, e))?;
            // rquickjs 0.12.2's u32 conversion can wrap through i32. All u32
            // values fit exactly in f64, so explicitly use the JS Number path.
            data.borrow_mut()
                .random()
                .map(f64::from)
                .map_err(|e| throw(&ctx, e))
        }),
    )?;
    let owner = Rc::clone(world);
    let data = Rc::clone(state);
    let id = system.to_owned();
    let view_factory = state_view.clone();
    sdk.prop(
        "getState",
        Func::from(move |ctx: Ctx<'js>| {
            owner
                .borrow()
                .check_scope(scope)
                .map_err(|e| throw(&ctx, e))?;
            if dynamic{return Err(throw(&ctx,error("SDK_BEHAVIOR_STATE_PERMISSION")));}
            let mut data = data.borrow_mut();
            let TickState { states, detached_reads, .. } = &mut *data;
            let Some(value) = states.get(&id) else { return Ok(JsValue::new_null(ctx)); };
            if let Some(fields) = value.as_object()
                && fields.len() <= 32 && fields.values().any(Value::is_boolean)
                && fields.values().any(|v| v.as_array().is_some_and(|a| a.len() >= 4))
            {
                use std::collections::btree_map::Entry;
                match detached_reads.entry(id.clone()) {
                    Entry::Vacant(entry) => { entry.insert(None); }
                    Entry::Occupied(mut entry) => {
                        if entry.get().is_none() && test_safe_numbers(value) {
                            entry.insert(Some(value.to_string()));
                        }
                        if let Some(encoded) = entry.get() {
                            let flags = Object::new_proto(ctx.clone(), None)?;
                            for (name, value) in fields {
                                if let Some(flag) = value.as_bool() { flags.set(name.as_str(), flag)?; }
                            }
                            return view_factory.clone().restore(&ctx)?.call((flags, encoded.as_str()));
                        }
                    }
                }
            }
            to_js(&ctx, value.clone())
        }),
    )?;
    let owner = Rc::clone(world);
    let data = Rc::clone(state);
    let id = system.to_owned();
    sdk.prop(
        "setState",
        Func::from(move |ctx: Ctx<'js>, value: JsValue<'js>| {
            owner
                .borrow()
                .check_scope(scope)
                .map_err(|e| throw(&ctx, e))?;
            if dynamic{return Err(throw(&ctx,error("SDK_BEHAVIOR_STATE_PERMISSION")));}
            let value = from_js(&value, 0, &mut 0, &mut 0)?;
            owner
                .borrow()
                .check_scope(scope)
                .map_err(|e| throw(&ctx, e))?;
            data.borrow_mut()
                .set_state(&id, value)
                .map_err(|e| throw(&ctx, e))
        }),
    )?;
    let owner = Rc::clone(world);
    let data = Rc::clone(state);
    let id = system.to_owned();
    sdk.prop(
        "emit",
        Func::from(move |ctx: Ctx<'js>, kind: String, payload: JsValue<'js>| {
            owner
                .borrow()
                .check_scope(scope)
                .map_err(|e| throw(&ctx, e))?;
            let payload = from_js(&payload, 0, &mut 0, &mut 0)?;
            owner
                .borrow()
                .check_scope(scope)
                .map_err(|e| throw(&ctx, e))?;
            data.borrow_mut()
                .emit(&id, kind, payload)
                .map_err(|e| throw(&ctx, e))
        }),
    )?;
    Ok(())
}

pub(crate) fn event_value<'js>(
    ctx: &Ctx<'js>,
    event: &NativeEvent,
) -> ai_game_script_quickjs::rquickjs::Result<JsValue<'js>> {
    to_js(
        ctx,
        serde_json::json!({"type":event.kind,"sourceSystem":event.source_system,"payload":event.payload}),
    )
}

fn bind_input<'js, V: ComponentValidator + 'static>(
    sdk: &Object<'js>,
    world: &Rc<RefCell<ResidentComponents<V>>>,
    state: &Rc<RefCell<TickState>>,
    scope: (u64, u64),
    system: &str,
) -> ai_game_script_quickjs::rquickjs::Result<()> {
    let owner = Rc::clone(world);
    let data = Rc::clone(state);
    let input_system=system.to_owned();
    sdk.prop(
        "readInput",
        Func::from(move |ctx: Ctx<'js>, id: String| {
            owner
                .borrow()
                .check_scope(scope)
                .map_err(|e| throw(&ctx, e))?;
            if data.borrow().game_pause.as_ref().is_some_and(|p|p.source.actions.get(&id)!=p.source.systems.get(&input_system)){return Err(throw(&ctx,error("SDK_GAME_PAUSE_INPUT_PERMISSION")));}
            to_js(
                &ctx,
                data.borrow()
                    .inputs
                    .get(&id)
                    .cloned()
                    .unwrap_or(Value::Null),
            )
        }),
    )?;
    let owner = Rc::clone(world);
    let data = Rc::clone(state);
    let event_system=system.to_owned();
    sdk.prop("inputEvents",Func::from(move |ctx:Ctx<'js>| {
        owner.borrow().check_scope(scope).map_err(|e|throw(&ctx,e))?;
        let data=data.borrow();
        let events=&data.journal.as_ref().expect("active input scope").input_events;
        to_js(&ctx,Value::Array(events.iter().filter(|e|data.game_pause.as_ref().is_none_or(|p|p.source.actions.get(&e.action)==p.source.systems.get(&event_system))).map(|e|serde_json::json!({"action":e.action,"phase":e.phase,"value":e.value})).collect()))
    }))?;
    Ok(())
}

pub(crate) fn sdk<'js, V: ComponentValidator + 'static>(
    ctx: &Ctx<'js>,
    world: &Rc<RefCell<ResidentComponents<V>>>,
    state: &Rc<RefCell<TickState>>,
    system: &str,
    tick: u64,
    state_view: &StateView,
) -> ai_game_script_quickjs::rquickjs::Result<Object<'js>> {
    let sdk = ai_game_script_quickjs::world_bindings::binding::component_sdk_scoped(
        ctx.clone(),
        Rc::clone(world),
        !state.borrow().control_system(system),
    )?;
    bind(ctx, &sdk, world, state, system, state_view)?;
    super::game_pause::binding::bind(ctx,&sdk,world,state,system)?;
    crate::network::bind(ctx,&sdk,world,state,system)?;
    let dynamic=state.borrow().behavior.as_ref().is_some_and(|b|b.source.dynamic() && b.source.systems().any(|id|id==system));
    if !dynamic && state.borrow().persistence.is_some() {
        super::persistence::bind(ctx, &sdk, world, state, system)?;
    }
    sdk.prop("tick", tick)?;
    Ok(sdk)
}
