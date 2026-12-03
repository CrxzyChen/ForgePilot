//! Whole-object destruction joins the component journal and deferred solver phase.
use super::physics::{PhysicsSystem2, PhysicsSystem3, PhysicsSystem};
use crate::native_components::{
    ComponentValidator, ResidentComponents, StorageError, StructuralChange,
};
use ai_game_physics::{Command, MAX_COMMANDS};
use ai_game_script_quickjs::rquickjs::{Ctx, Object, Value, function::Func};
use ai_game_script_quickjs::world_bindings::binding::{from_js, throw};
use std::{cell::RefCell, collections::BTreeSet, rc::Rc};

fn error(code: &'static str) -> StorageError {
    StorageError {
        code,
        operation: None,
        key: None,
        detail: code.into(),
    }
}
macro_rules! lifecycle {
    ($driver:ident) => {
        impl $driver {
            fn destroy_object<V: ComponentValidator>(
                &mut self,
                store: &mut ResidentComponents<V>,
                object: String,
            ) -> Result<(), StorageError> {
                let objects = store.engine_structure_subtree(&object)?;
                if !self.bodies_by_object.contains_key(&object) {
                    return Err(error("PHYSICS_BODY_UNKNOWN"));
                }
                let remaining = MAX_COMMANDS
                    - self.pending.len()
                    - self.pending_characters.len()
                    - self.pending_removals.len()
                    - self.pending_births.len();
                let mut bodies = BTreeSet::new();
                for object in objects {
                    for body in self.bodies_by_object.get(&object).into_iter().flatten() {
                        if self.pending_motion_ids.contains(body)
                            || self.pending_character_ids.contains(body)
                            || self.pending_removals.contains(body)
                        {
                            return Err(error("SDK_PHYSICS_COMMAND_CONFLICT"));
                        }
                        if bodies.len() == remaining {
                            return Err(error("SDK_PHYSICS_COMMAND_LIMIT"));
                        }
                        if self.protects_reference(body){return Err(error("SDK_PHYSICS_RESIDENCY_REFERENCE"));}
                        bodies.insert(body.clone());
                    }
                }
                let commands: Vec<_> = bodies
                    .iter()
                    .filter(|id|!self.is_parked(id))
                    .map(|id| Command::Remove { id: id.clone() })
                    .collect();
                self.world
                    .validate_commands(&commands)
                    .map_err(|e| error(e.code))?;
                // The last fallible operation commits only the callback's pending
                // structure. No solver or binding mutation occurs in guest code.
                store.queue_engine_structure(
                    vec![StructuralChange::Destroy { object }],
                    Vec::new(),
                    BTreeSet::new(),
                )?;
                self.commands_queued += bodies.len() as u64;
                self.pending_removals.extend(bodies);
                Ok(())
            }
        }
    };
}
lifecycle!(PhysicsSystem2);
lifecycle!(PhysicsSystem3);

pub(crate) fn bind<'js, V: ComponentValidator + 'static>(
    ctx: &Ctx<'js>,
    sdk: &Object<'js>,
    world: &Rc<RefCell<ResidentComponents<V>>>,
    physics: &Rc<RefCell<PhysicsSystem>>,
) -> ai_game_script_quickjs::rquickjs::Result<()> {
    let scope = world.borrow().scope_token().map_err(|e| throw(ctx, e))?;
    let target = Rc::clone(world);
    let physics = Rc::clone(physics);
    sdk.prop(
        "destroyPhysicsObject",
        Func::from(move |ctx: Ctx<'js>, input: Value<'js>| {
            target
                .borrow()
                .check_scope(scope)
                .map_err(|e| throw(&ctx, e))?;
            let object: String = serde_json::from_value(from_js(&input, 0, &mut 0, &mut 0)?)
                .map_err(|_| throw(&ctx, error("SDK_PHYSICS_COMMAND_INVALID")))?;
            let mut store = target.borrow_mut();
            store.check_scope(scope).map_err(|e| throw(&ctx, e))?;
            match &mut *physics.borrow_mut() {
                PhysicsSystem::Two(driver) => driver.destroy_object(&mut store, object),
                PhysicsSystem::Three(driver) => driver.destroy_object(&mut store, object),
            }
            .map_err(|e| throw(&ctx, e))
        }),
    )?;
    Ok(())
}
