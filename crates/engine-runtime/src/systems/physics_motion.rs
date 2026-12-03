//! Bounded, callback-ordered commands; the solver changes only after guest success.
use super::physics::{PhysicsSystem2, PhysicsSystem3, PhysicsSystem};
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
    dimension: String,
    commands: Vec<MotionCommand>,
}
#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase", deny_unknown_fields)]
enum MotionCommand {
    Velocity { body: String, value: Vec<f64> },
    Impulse { body: String, value: Vec<f64> },
}
fn convert<const N: usize>(input: MotionCommand) -> Result<Command<N>, StorageError> {
    let (id, values, impulse) = match input {
        MotionCommand::Velocity { body, value } => (body, value, false),
        MotionCommand::Impulse { body, value } => (body, value, true),
    };
    if values.len() != N || values.iter().any(|v| !v.is_finite() || v.abs() > 1000.) {
        return Err(error("SDK_PHYSICS_COMMAND_INVALID"));
    }
    let mut value = [0.; N];
    for (i, v) in values.into_iter().enumerate() {
        value[i] = v as f32;
    }
    Ok(if impulse {
        Command::Impulse { id, value }
    } else {
        Command::Velocity { id, value }
    })
}
macro_rules! queue {
    ($driver:ident, $dimension:literal) => {
        impl $driver {
            fn queue(
                &mut self,
                request: Request,
                writable: &BTreeSet<ComponentKey>,
                namespace: Option<&str>,
            ) -> Result<(), StorageError> {
                if request.dimension != $dimension || request.commands.is_empty() {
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
                let mut commands = Vec::with_capacity(request.commands.len());
                for input in request.commands {
                    let command = convert(input)?;
                    let id = match &command {
                        Command::Velocity { id, .. } | Command::Impulse { id, .. } => id,
                        _ => unreachable!("motion-only conversion"),
                    };
                    let key = self
                        .bindings
                        .get(id)
                        .ok_or_else(|| error("PHYSICS_BODY_UNKNOWN"))?;
                    if !self.may_control(id, key, writable, namespace) {
                        return Err(error("SDK_WRITE_DENIED"));
                    }
                    if self.pending_character_ids.contains(id) || self.pending_removals.contains(id) || self.pending_assembly_body(id)
                    {
                        return Err(error("SDK_PHYSICS_COMMAND_CONFLICT"));
                    }
                    if self.is_parked(id) {return Err(error("PHYSICS_MOTION_INVALID"));}
                    commands.push(command);
                }
                self.world
                    .validate_commands(&commands)
                    .map_err(|e| StorageError {
                        detail: format!("{}: {:?}", e.code, e.id),
                        ..error(e.code)
                    })?;
                self.commands_queued += commands.len() as u64;
                for command in &commands {
                    if let Command::Velocity { id, .. } | Command::Impulse { id, .. } = command {
                        self.pending_motion_ids.insert(id.clone());
                    }
                }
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
    let scope = world.borrow().scope_token().map_err(|e| throw(ctx, e))?;
    let target = Rc::clone(world);
    let physics = Rc::clone(physics);
    let writable = Rc::clone(writable);
    let namespace = namespace.map(str::to_owned);
    sdk.prop(
        "commandPhysics",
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
                    driver.queue(request, &writable, namespace.as_deref())
                }
                PhysicsSystem::Three(driver) => {
                    driver.queue(request, &writable, namespace.as_deref())
                }
            }
            .map_err(|e| throw(&ctx, e))
        }),
    )?;
    Ok(())
}
