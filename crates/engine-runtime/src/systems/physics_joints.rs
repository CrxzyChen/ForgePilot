//! World semantic authority and bounded joint intents. Physics Server owns definitions, connection state and constraints.
use super::physics::{PhysicsSystem, PhysicsSystem2, PhysicsSystem3};
use crate::native_components::{
    ComponentKey, ComponentValidator, ResidentComponents, StorageError,
};
use ai_game_physics::{Command, MAX_COMMANDS};
use ai_game_script_quickjs::rquickjs::{Ctx, Object, Value, function::Func};
use ai_game_script_quickjs::world_bindings::binding::{from_js, throw};
use serde::Deserialize;
use std::{cell::RefCell, collections::BTreeSet, rc::Rc};

fn error(code: &'static str) -> StorageError {
    StorageError {
        code,
        operation: None,
        key: None,
        detail: code.into(),
    }
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Request {
    version: String,
    dimension: String,
    commands: Vec<Connection>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Connection {
    joint: String,
    connected: bool,
}
macro_rules! queue {
    ($driver:ident, $dimension:literal) => {
        impl $driver {
            fn queue_joints(
                &mut self,
                request: Request,
                writable: &BTreeSet<ComponentKey>,
                namespace: Option<&str>,
            ) -> Result<(), StorageError> {
                if request.version != "physics-joints/1"
                    || request.dimension != $dimension
                    || request.commands.is_empty()
                {
                    return Err(error("SDK_PHYSICS_COMMAND_INVALID"));
                }
                if request.commands.len()
                    > MAX_COMMANDS
                        - self.pending.len()
                        - self.pending_characters.len()
                        - self.pending_removals.len()
                        - self.pending_births.len()
                {
                    return Err(error("SDK_PHYSICS_COMMAND_LIMIT"));
                }
                if !self.world.has_compound_joints() {
                    return Err(error("SDK_PHYSICS_JOINT_SELECTION"));
                }
                let mut commands = Vec::with_capacity(request.commands.len());
                let mut endpoints = BTreeSet::new();
                for input in request.commands {
                    let (definition, _) =
                        self.world.joint(&input.joint).map_err(|e| error(e.code))?;
                    for id in [&definition.body1, &definition.body2] {
                        let key = self
                            .bindings
                            .get(id)
                            .ok_or_else(|| error("PHYSICS_BODY_UNKNOWN"))?;
                        if !self.may_control(id, key, writable, namespace) {
                            return Err(error("SDK_WRITE_DENIED"));
                        }
                        if self.pending_removals.contains(id)
                            || self.pending_character_ids.contains(id)
                            || self.is_parked(id)
                        {
                            return Err(error("SDK_PHYSICS_COMMAND_CONFLICT"));
                        }
                        endpoints.insert(id.clone());
                    }
                    commands.push(Command::JointConnected {
                        id: input.joint,
                        connected: input.connected,
                    });
                }
                self.world
                    .validate_commands(&commands)
                    .map_err(|e| StorageError {
                        detail: format!("{}: {:?}", e.code, e.id),
                        ..error(e.code)
                    })?;
                self.commands_queued += commands.len() as u64;
                self.pending_motion_ids.extend(endpoints);
                self.pending.extend(commands);
                Ok(())
            }
        }
    };
}
queue!(PhysicsSystem2, "2d");
queue!(PhysicsSystem3, "3d");

pub(crate) fn bind<'js, V: ComponentValidator + 'static>(
    ctx: &Ctx<'js>,
    sdk: &Object<'js>,
    world: &Rc<RefCell<ResidentComponents<V>>>,
    physics: &Rc<RefCell<PhysicsSystem>>,
    writable: &Rc<BTreeSet<ComponentKey>>,
    namespace: Option<&str>,
) -> ai_game_script_quickjs::rquickjs::Result<()> {
    bind_read(ctx, sdk, world, physics)?;
    let scope = world.borrow().scope_token().map_err(|e| throw(ctx, e))?;
    let target = Rc::clone(world);
    let physics = Rc::clone(physics);
    let writable = Rc::clone(writable);
    let namespace = namespace.map(str::to_owned);
    sdk.prop(
        "commandPhysicsJoints",
        Func::from(move |ctx: Ctx<'js>, input: Value<'js>| {
            target
                .borrow()
                .check_scope(scope)
                .map_err(|e| throw(&ctx, e))?;
            let request: Request = serde_json::from_value(from_js(&input, 0, &mut 0, &mut 0)?)
                .map_err(|_| throw(&ctx, error("SDK_PHYSICS_COMMAND_INVALID")))?;
            target
                .borrow()
                .check_scope(scope)
                .map_err(|e| throw(&ctx, e))?;
            match &mut *physics.borrow_mut() {
                PhysicsSystem::Two(driver) => {
                    driver.queue_joints(request, &writable, namespace.as_deref())
                }
                PhysicsSystem::Three(driver) => {
                    driver.queue_joints(request, &writable, namespace.as_deref())
                }
            }
            .map_err(|e| throw(&ctx, e))
        }),
    )?;
    Ok(())
}

fn bind_read<'js, V: ComponentValidator + 'static>(
    ctx: &Ctx<'js>,
    sdk: &Object<'js>,
    world: &Rc<RefCell<ResidentComponents<V>>>,
    physics: &Rc<RefCell<PhysicsSystem>>,
) -> ai_game_script_quickjs::rquickjs::Result<()> {
    let scope = world.borrow().scope_token().map_err(|e| throw(ctx, e))?;
    let target = Rc::clone(world);
    let physics = Rc::clone(physics);
    sdk.prop(
        "isPhysicsJointConnected",
        Func::from(move |ctx: Ctx<'js>, id: String| {
            target
                .borrow()
                .check_scope(scope)
                .map_err(|e| throw(&ctx, e))?;
            if !crate::native_components::semantic_id(&id) {
                return Err(throw(&ctx, error("SDK_PHYSICS_COMMAND_INVALID")));
            }
            let p = physics.borrow();
            let result = match &*p {
                PhysicsSystem::Two(d) => d.world.joint(&id).map(|(_, connected)| connected),
                PhysicsSystem::Three(d) => d.world.joint(&id).map(|(_, connected)| connected),
            };
            result.map_err(|e| throw(&ctx, error(e.code)))
        }),
    )?;
    Ok(())
}
