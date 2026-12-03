//! Whole-assembly authority and deferred intents; all live modes belong to Physics Server.
use super::physics::{PhysicsSystem, PhysicsSystem2, PhysicsSystem3};
use crate::native_components::{
    ComponentKey, ComponentValidator, ResidentComponents, StorageError, StructuralChange,
};
use ai_game_physics::{AssemblyMode, AssemblyPose, Command, MAX_COMMANDS};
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
    commands: Vec<Intent>,
}
#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
enum Intent {
    Mode {
        assembly: String,
        mode: AssemblyMode,
    },
    Drive {
        assembly: String,
        poses: Vec<AssemblyPose>,
    },
}
macro_rules! assembly_driver {
    ($driver:ident) => {
        impl $driver {
            pub(crate) fn pending_assembly_body(&self, id: &str) -> bool {
                let Some(group) = self.world.assembly_for_body(id) else {
                    return false;
                };
                self.pending.iter().any(|c| match c {
                    Command::AssemblyMode { id, .. } | Command::AssemblyDrive { id, .. } => {
                        id == group
                    }
                    _ => false,
                })
            }
            fn assembly_members(
                &self,
                id: &str,
                writable: &BTreeSet<ComponentKey>,
                namespace: Option<&str>,
            ) -> Result<Vec<String>, StorageError> {
                let (d, _) = self.world.assembly(id).map_err(|e| error(e.code))?;
                for id in &d.bodies {
                    let key = self
                        .bindings
                        .get(id)
                        .ok_or_else(|| error("PHYSICS_BODY_UNKNOWN"))?;
                    if !self.may_control(id, key, writable, namespace) {
                        return Err(error("SDK_WRITE_DENIED"));
                    }
                    if self.pending_motion_ids.contains(id)
                        || self.pending_character_ids.contains(id)
                        || self.pending_removals.contains(id)
                        || self.is_parked(id)
                    {
                        return Err(error("SDK_PHYSICS_COMMAND_CONFLICT"));
                    }
                }
                Ok(d.bodies.clone())
            }
            fn queue_assemblies(
                &mut self,
                request: Request,
                writable: &BTreeSet<ComponentKey>,
                namespace: Option<&str>,
            ) -> Result<(), StorageError> {
                if request.version != "physics-assemblies/1"
                    || request.dimension != "3d"
                    || request.commands.is_empty()
                {
                    return Err(error("SDK_PHYSICS_COMMAND_INVALID"));
                }
                if !self.world.has_advanced_physics() {
                    return Err(error("SDK_PHYSICS_ASSEMBLY_SELECTION"));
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
                let mut members = BTreeSet::new();
                for c in request.commands {
                    let id = match &c {
                        Intent::Mode { assembly, .. } | Intent::Drive { assembly, .. } => assembly,
                    };
                    for id in self.assembly_members(id, writable, namespace)? {
                        if !members.insert(id) {
                            return Err(error("SDK_PHYSICS_COMMAND_CONFLICT"));
                        }
                    }
                    commands.push(match c {
                        Intent::Mode { assembly, mode } => {
                            Command::AssemblyMode { id: assembly, mode }
                        }
                        Intent::Drive { assembly, poses } => Command::AssemblyDrive {
                            id: assembly,
                            poses,
                        },
                    });
                }
                self.world
                    .validate_commands(&commands)
                    .map_err(|e| error(e.code))?;
                self.commands_queued += commands.len() as u64;
                self.pending_motion_ids.extend(members);
                self.pending.extend(commands);
                Ok(())
            }
            fn destroy_assembly<V: ComponentValidator>(
                &mut self,
                store: &mut ResidentComponents<V>,
                id: String,
                writable: &BTreeSet<ComponentKey>,
                namespace: Option<&str>,
            ) -> Result<(), StorageError> {
                let members = self.assembly_members(&id, writable, namespace)?;
                if members.len()
                    > MAX_COMMANDS
                        - self.pending.len()
                        - self.pending_characters.len()
                        - self.pending_removals.len()
                        - self.pending_births.len()
                {
                    return Err(error("SDK_PHYSICS_COMMAND_LIMIT"));
                }
                let mut objects = BTreeSet::new();
                for id in &members {
                    let object = &self.bindings[id].object;
                    if store.engine_structure_subtree(object)? != vec![object.clone()] {
                        return Err(error("SDK_PHYSICS_ASSEMBLY_CHILDREN_UNSUPPORTED"));
                    }
                    objects.insert(object.clone());
                }
                let commands = members
                    .iter()
                    .map(|id| Command::Remove { id: id.clone() })
                    .collect::<Vec<_>>();
                self.world
                    .validate_commands(&commands)
                    .map_err(|e| error(e.code))?;
                store.queue_engine_structure(
                    objects
                        .into_iter()
                        .map(|object| StructuralChange::Destroy { object })
                        .collect(),
                    Vec::new(),
                    BTreeSet::new(),
                )?;
                self.commands_queued += members.len() as u64;
                self.pending_removals.extend(members);
                Ok(())
            }
        }
    };
}
assembly_driver!(PhysicsSystem2);
assembly_driver!(PhysicsSystem3);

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
    let solver = Rc::clone(physics);
    let writes = Rc::clone(writable);
    let ns = namespace.map(str::to_owned);
    sdk.prop(
        "commandPhysicsAssemblies",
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
            match &mut *solver.borrow_mut() {
                PhysicsSystem::Two(d) => d.queue_assemblies(request, &writes, ns.as_deref()),
                PhysicsSystem::Three(d) => d.queue_assemblies(request, &writes, ns.as_deref()),
            }
            .map_err(|e| throw(&ctx, e))
        }),
    )?;
    let target = Rc::clone(world);
    let solver = Rc::clone(physics);
    sdk.prop(
        "getPhysicsAssemblyMode",
        Func::from(move |ctx: Ctx<'js>, input: Value<'js>| {
            target
                .borrow()
                .check_scope(scope)
                .map_err(|e| throw(&ctx, e))?;
            let id: String = serde_json::from_value(from_js(&input, 0, &mut 0, &mut 0)?)
                .map_err(|_| throw(&ctx, error("SDK_PHYSICS_COMMAND_INVALID")))?;
            target
                .borrow()
                .check_scope(scope)
                .map_err(|e| throw(&ctx, e))?;
            if !crate::native_components::semantic_id(&id) {
                return Err(throw(&ctx, error("SDK_PHYSICS_COMMAND_INVALID")));
            }
            let value = match &*solver.borrow() {
                PhysicsSystem::Two(d) => d.world.assembly(&id).map(|(_, m)| m),
                PhysicsSystem::Three(d) => d.world.assembly(&id).map(|(_, m)| m),
            }
            .map_err(|e| throw(&ctx, error(e.code)))?;
            Ok(match value {
                AssemblyMode::Driven => "driven",
                AssemblyMode::Simulated => "simulated",
            }
            .to_owned())
        }),
    )?;
    let target = Rc::clone(world);
    let solver = Rc::clone(physics);
    let writes = Rc::clone(writable);
    let ns = namespace.map(str::to_owned);
    sdk.prop(
        "destroyPhysicsAssembly",
        Func::from(move |ctx: Ctx<'js>, input: Value<'js>| {
            target
                .borrow()
                .check_scope(scope)
                .map_err(|e| throw(&ctx, e))?;
            let id: String = serde_json::from_value(from_js(&input, 0, &mut 0, &mut 0)?)
                .map_err(|_| throw(&ctx, error("SDK_PHYSICS_COMMAND_INVALID")))?;
            let mut store = target.borrow_mut();
            store.check_scope(scope).map_err(|e| throw(&ctx, e))?;
            match &mut *solver.borrow_mut() {
                PhysicsSystem::Two(d) => {
                    d.destroy_assembly(&mut *store, id, &writes, ns.as_deref())
                }
                PhysicsSystem::Three(d) => {
                    d.destroy_assembly(&mut *store, id, &writes, ns.as_deref())
                }
            }
            .map_err(|e| throw(&ctx, e))
        }),
    )?;
    Ok(())
}
