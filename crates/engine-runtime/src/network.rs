//! Tick-boundary authority and transactional SDK state; never performs I/O.
use crate::native_components::{ComponentValidator, ResidentComponents};
use crate::native_execution::state::TickState;
use ai_game_core::network::{Definition, Incoming, Intent, MAX_FIELDS, Outgoing, Role, Values};
use ai_game_script_quickjs::rquickjs::{Ctx, Object, Value as JsValue, function::Func};
use ai_game_script_quickjs::world_bindings::binding::{from_js, throw, to_js};
use serde_json::{Value, json};
use std::{cell::RefCell, rc::Rc};

#[derive(Debug)]
pub(crate) struct State {
    definition: Definition,
    role: Role,
    values: Values,
    generation: u64,
    connected: bool,
    sequence: u64,
    remote_tick: u64,
    incoming: Vec<Intent>,
    pending: Values,
    intents: Vec<Intent>,
    force: bool,
    output: Option<Outgoing>,
}
impl State {
    pub(crate) fn new(definition: Definition, role: Role) -> Self {
        Self {
            values: definition.initial(),
            definition,
            role,
            generation: 0,
            connected: false,
            sequence: 0,
            remote_tick: 0,
            incoming: vec![],
            pending: Values::new(),
            intents: vec![],
            force: false,
            output: None,
        }
    }
    pub(crate) fn take_output(&mut self) -> Option<Outgoing> {
        self.output.take()
    }
    pub(crate) fn commit(&mut self, tick: u64) {
        let changed = self
            .pending
            .iter()
            .any(|(k, v)| self.values.get(k) != Some(v));
        self.values.append(&mut self.pending);
        self.output = if self.connected && self.role == Role::Authority && (changed || self.force) {
            Some(Outgoing::Snapshot {
                tick,
                values: self.values.clone(),
            })
        } else if self.connected && !self.intents.is_empty() {
            Some(Outgoing::Intents {
                tick,
                values: std::mem::take(&mut self.intents),
            })
        } else {
            None
        };
        self.force = false;
        self.incoming.clear();
        self.intents.clear();
    }
    pub(crate) fn rollback(&mut self) {
        self.pending.clear();
        self.intents.clear();
        self.output = None;
    }
    pub(crate) fn admit(&mut self, events: Vec<Incoming>) -> Result<(), &'static str> {
        if events.len() > 64 {
            return Err("NETWORK_INPUT_LIMIT");
        }
        for event in events {
            match event {
                Incoming::Connected { generation } => {
                    if generation <= self.generation
                        || generation > ai_game_core::network::MAX_SEQUENCE
                    {
                        return Err("NETWORK_GENERATION");
                    }
                    self.generation = generation;
                    self.connected = true;
                    self.sequence = 0;
                    self.remote_tick = 0;
                    self.incoming.clear();
                    self.output = None;
                    self.force = self.role == Role::Authority;
                    if self.role == Role::Client {
                        self.values = self.definition.initial();
                    }
                }
                Incoming::Disconnected { generation } => {
                    if generation != self.generation {
                        return Err("NETWORK_GENERATION");
                    }
                    self.connected = false;
                    self.incoming.clear();
                    self.output = None;
                }
                Incoming::Snapshot {
                    generation,
                    sequence,
                    tick,
                    values,
                } => {
                    self.check(generation, sequence, tick, Role::Client)?;
                    self.definition.validate_values(&values)?;
                    self.values = values;
                    self.sequence = sequence;
                    self.remote_tick = tick;
                }
                Incoming::Intents {
                    generation,
                    sequence,
                    tick,
                    values,
                } => {
                    self.check(generation, sequence, tick, Role::Authority)?;
                    self.definition.validate_intents(&values)?;
                    if self.incoming.len() + values.len() > MAX_FIELDS {
                        return Err("NETWORK_INPUT_LIMIT");
                    }
                    self.incoming.extend(values);
                    self.sequence = sequence;
                    self.remote_tick = tick;
                }
            }
        }
        Ok(())
    }
    fn check(&self, g: u64, s: u64, t: u64, role: Role) -> Result<(), &'static str> {
        if self.role != role
            || !self.connected
            || g != self.generation
            || s != self.sequence + 1
            || s > ai_game_core::network::MAX_SEQUENCE
            || t < self.remote_tick
            || t > ai_game_core::network::MAX_SEQUENCE
        {
            return Err("NETWORK_AUTHORITY_OR_SEQUENCE");
        }
        Ok(())
    }
}
pub(crate) fn bind<'js, V: ComponentValidator + 'static>(
    ctx: &Ctx<'js>,
    sdk: &Object<'js>,
    world: &Rc<RefCell<ResidentComponents<V>>>,
    state: &Rc<RefCell<TickState>>,
    system: &str,
) -> ai_game_script_quickjs::rquickjs::Result<()> {
    if state.borrow().network.is_none() {
        return Ok(());
    }
    let scope = world.borrow().scope_token().map_err(|e| throw(ctx, e))?;
    let network = Object::new(ctx.clone())?;
    let target = Rc::clone(world);
    let s = Rc::clone(state);
    network.prop("status",Func::from(move|ctx:Ctx<'js>|{
        target.borrow().check_scope(scope).map_err(|e|throw(&ctx,e))?;
        let s=s.borrow();let n=s.network.as_ref().unwrap();
        to_js(&ctx,json!({"version":ai_game_core::network::VERSION,"role":n.role,"connected":n.connected,"generation":n.generation,"remoteTick":n.remote_tick}))
    }))?;
    let target = Rc::clone(world);
    let s = Rc::clone(state);
    network.prop(
        "read",
        Func::from(move |ctx: Ctx<'js>, id: String| {
            target
                .borrow()
                .check_scope(scope)
                .map_err(|e| throw(&ctx, e))?;
            let s = s.borrow();
            let n = s.network.as_ref().unwrap();
            to_js(
                &ctx,
                n.pending
                    .get(&id)
                    .or_else(|| n.values.get(&id))
                    .ok_or_else(|| throw(&ctx, ai_game_core::error("NETWORK_FIELD_UNKNOWN")))?
                    .clone(),
            )
        }),
    )?;
    let target = Rc::clone(world);
    let s = Rc::clone(state);
    let writer = system.to_owned();
    network.prop(
        "messages",
        Func::from(move |ctx: Ctx<'js>| {
            target
                .borrow()
                .check_scope(scope)
                .map_err(|e| throw(&ctx, e))?;
            let s = s.borrow();
            let n = s.network.as_ref().unwrap();
            if n.role != Role::Authority || writer != n.definition.authority_system {
                return Err(throw(&ctx, ai_game_core::error("NETWORK_WRITE_DENIED")));
            }
            to_js(&ctx, json!(n.incoming))
        }),
    )?;
    for publish in [true, false] {
        let target = Rc::clone(world);
        let s = Rc::clone(state);
        let writer = system.to_owned();
        network.prop(
            if publish { "publish" } else { "send" },
            Func::from(move |ctx: Ctx<'js>, id: String, value: JsValue<'js>| {
                target
                    .borrow()
                    .check_scope(scope)
                    .map_err(|e| throw(&ctx, e))?;
                let value = from_js(&value, 0, &mut 0, &mut 0)?;
                let mut s = s.borrow_mut();
                let n = s.network.as_mut().unwrap();
                let permitted = if publish {
                    n.role == Role::Authority && writer == n.definition.authority_system
                } else {
                    n.role == Role::Client && writer == n.definition.client_system
                };
                if !permitted {
                    return Err(throw(&ctx, ai_game_core::error("NETWORK_WRITE_DENIED")));
                }
                let fields = if publish {
                    &n.definition.fields
                } else {
                    &n.definition.intents
                };
                if !fields.iter().any(|f| f.id == id && f.accepts(&value)) {
                    return Err(throw(&ctx, ai_game_core::error("NETWORK_FIELD_INVALID")));
                }
                if publish {
                    n.pending.insert(id, value);
                } else {
                    if !n.connected {
                        return Err(throw(&ctx, ai_game_core::error("NETWORK_NOT_CONNECTED")));
                    }
                    if n.intents.len() >= MAX_FIELDS {
                        return Err(throw(&ctx, ai_game_core::error("NETWORK_OUTPUT_LIMIT")));
                    }
                    n.intents.push(Intent { id, value });
                }
                Ok(())
            }),
        )?;
    }
    sdk.prop("network", network)?;
    Ok(())
}
