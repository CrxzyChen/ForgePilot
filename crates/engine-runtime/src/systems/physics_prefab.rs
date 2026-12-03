//! Physical births join the structural journal; the solver changes only after guests succeed.
use super::{
    physics::{PhysicsSystem2, PhysicsSystem3, PhysicsSystem},
    *,
};
use crate::native_components::{
    PhysicsTransform, StorageError, StructuralChange, physics_write::pose_fields,
};
pub(crate) use crate::admission::physics::prefabs::CompiledPrefab;
use crate::admission::physics::prefabs::CompiledPrefabs;
use ai_game_physics::{BodyState, Command, MAX_COMMANDS};
use ai_game_script_quickjs::rquickjs::{Ctx, Object, Value as JsValue, function::Func};
use ai_game_script_quickjs::world_bindings::binding::{from_js, throw, to_js};
use serde::Deserialize;
use sha2::Digest;

fn invalid(code: &'static str) -> StorageError {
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
    prefab: String,
    instance: String,
    translation: Vec<f64>,
}

macro_rules! birth {
    ($driver:ident, $variant:ident, $n:literal, $dimension:ident) => {
        impl $driver {
            pub(crate) fn may_control(
                &self,
                id: &str,
                key: &ComponentKey,
                writable: &BTreeSet<ComponentKey>,
                namespace: Option<&str>,
            ) -> bool {
                writable.contains(key)
                    || (self.born.contains(id)
                        && namespace.is_some_and(|ns| {
                            key.object
                                .split_once(':')
                                .is_some_and(|(prefix, _)| prefix == ns)
                        }))
            }

            fn instantiate<V: ComponentValidator>(
                &mut self,
                store: &mut ResidentComponents<V>,
                request: Request,
            ) -> Result<BTreeMap<String, String>, StorageError> {
                if request.translation.len() != $n
                    || request
                        .translation
                        .iter()
                        .any(|v| !v.is_finite() || v.abs() > 10000.)
                {
                    return Err(invalid("SDK_PHYSICS_PREFAB_INVALID"));
                }
                let template = self
                    .prefabs
                    .as_ref()
                    .and_then(|p| p.get(&request.prefab))
                    .ok_or_else(|| invalid("SDK_PREFAB_MISSING"))?;
                let count = template.bodies.len();
                if self.pending.len()
                    + self.pending_characters.len()
                    + self.pending_removals.len()
                    + self.pending_births.len()
                    + count
                    > MAX_COMMANDS
                {
                    return Err(invalid("SDK_PHYSICS_COMMAND_LIMIT"));
                }
                // Pending removals deliberately do not provide speculative capacity credit.
                if self.bindings.len() + self.pending_births.len() + count > self.world.capacity() {
                    return Err(invalid("PHYSICS_CAPACITY"));
                }
                let mut plan = store.prepare_prefab(&request.prefab, &request.instance)?;
                let indices: BTreeMap<_, _> = plan
                    .changes
                    .iter()
                    .enumerate()
                    .map(|(index, change)| {
                        let StructuralChange::SpawnTyped { object, .. } = change else {
                            unreachable!("prefab plan")
                        };
                        (object.clone(), index)
                    })
                    .collect();
                let mut births = Vec::with_capacity(count);
                for (source, initial) in &template.bodies {
                    let key = ComponentKey {
                        object: plan.mapping[&source.object].clone(),
                        component: source.component.clone(),
                    };
                    let mut body = initial.clone();
                    body.body.id = key.object.clone();
                    if self.pending_birth_ids.contains(&body.body.id) {
                        return Err(invalid("SDK_PHYSICS_COMMAND_CONFLICT"));
                    }
                    for axis in 0..$n {
                        let translated =
                            f64::from(body.body.position[axis]) + request.translation[axis];
                        if translated.abs() > 10000. {
                            return Err(invalid("SDK_PHYSICS_PREFAB_INVALID"));
                        }
                        body.body.position[axis] = translated as f32;
                    }
                    let state = BodyState {
                        position: body.body.position,
                        velocity: body.velocity,
                        orientation: ai_game_physics::$dimension::canonical_orientation(
                            body.orientation,
                        )
                        .map_err(|e| invalid(e.code))?,
                    };
                    let (_, _, position, rotation) =
                        pose_fields(PhysicsTransform::$variant(key.clone(), state))?;
                    let index = indices[&key.object];
                    let StructuralChange::SpawnTyped { components, .. } = &mut plan.changes[index]
                    else {
                        unreachable!("prefab plan")
                    };
                    let (_, data) = components
                        .iter_mut()
                        .find(|(c, _)| *c == key.component)
                        .expect("compiled binding");
                    data.value["position"] = position;
                    data.value["rotation"] = rotation;
                    births.push((key, body));
                }
                let commands: Vec<_> = births
                    .iter()
                    .map(|(_, b)| Command::InsertConfigured(b.clone()))
                    .collect();
                self.world
                    .validate_commands(&commands)
                    .map_err(|e| invalid(e.code))?;
                let owned = template
                    .owned
                    .iter()
                    .map(|key| ComponentKey {
                        object: plan.mapping[&key.object].clone(),
                        component: key.component.clone(),
                    })
                    .collect();
                let mapping = store.queue_engine_prefab(plan, owned)?;
                self.commands_queued += count as u64;
                self.pending_birth_ids
                    .extend(births.iter().map(|(_, body)| body.body.id.clone()));
                self.pending_births.extend(births);
                Ok(mapping)
            }
        }
    };
}
birth!(PhysicsSystem2, Two, 2, two);
birth!(PhysicsSystem3, Three, 3, three);

impl<V: ComponentValidator + 'static> NativeExecution<V> {
    pub(crate) fn install_physics_prefabs(
        &mut self,
        prefabs: CompiledPrefabs,
        digest: [u8; 32],
    ) -> Result<(), ExecutionError> {
        let physics = self.systems.physics.as_ref().ok_or_else(|| {
            failure(
                "SDK_PHYSICS_UNAVAILABLE",
                "Physical prefab catalog requires physics",
            )
        })?;
        match (&mut *physics.borrow_mut(), prefabs) {
            (PhysicsSystem::Two(driver), CompiledPrefabs::Two(prefabs)) => {
                if driver.world.has_advanced_physics(){return Err(failure("SDK_PHYSICS_ASSEMBLY_PREFAB_UNSUPPORTED","Advanced physics does not select physical prefabs"));}
                driver.prefabs = Some(prefabs)
            }
            (PhysicsSystem::Three(driver), CompiledPrefabs::Three(prefabs)) => {
                if driver.world.has_advanced_physics(){return Err(failure("SDK_PHYSICS_ASSEMBLY_PREFAB_UNSUPPORTED","Advanced physics does not select physical prefabs"));}
                driver.prefabs = Some(prefabs)
            }
            _ => {
                return Err(failure(
                    "SDK_PHYSICS_PREFAB_INVALID",
                    "Prefab and world dimensions differ",
                ));
            }
        }
        self.revision = format!(
            "{:x}",
            sha2::Sha256::digest(
                serde_json::to_vec(&("native-physics-prefabs/1", &self.revision, digest))
                    .map_err(|e| failure("SDK_REVISION_ERROR", e))?
            )
        );
        Ok(())
    }
}
pub(crate) fn bind<'js, V: ComponentValidator + 'static>(
    ctx: &Ctx<'js>,
    sdk: &Object<'js>,
    world: &Rc<RefCell<ResidentComponents<V>>>,
    physics: &Rc<RefCell<PhysicsSystem>>,
) -> ai_game_script_quickjs::rquickjs::Result<()> {
    let selected = match &*physics.borrow() {
        PhysicsSystem::Two(d) => d.prefabs.is_some(),
        PhysicsSystem::Three(d) => d.prefabs.is_some(),
    };
    if !selected {
        return Ok(());
    }
    let scope = world.borrow().scope_token().map_err(|e| throw(ctx, e))?;
    let target = Rc::clone(world);
    let physics = Rc::clone(physics);
    sdk.prop(
        "instantiatePhysicsPrefab",
        Func::from(move |ctx: Ctx<'js>, input: JsValue<'js>| {
            target
                .borrow()
                .check_scope(scope)
                .map_err(|e| throw(&ctx, e))?;
            let request: Request = serde_json::from_value(from_js(&input, 0, &mut 0, &mut 0)?)
                .map_err(|_| throw(&ctx, invalid("SDK_PHYSICS_PREFAB_INVALID")))?;
            let mut store = target.borrow_mut();
            store.check_scope(scope).map_err(|e| throw(&ctx, e))?;
            let mapping = match &mut *physics.borrow_mut() {
                PhysicsSystem::Two(driver) => driver.instantiate(&mut store, request),
                PhysicsSystem::Three(driver) => driver.instantiate(&mut store, request),
            }
            .map_err(|e| throw(&ctx, e))?;
            to_js(&ctx, serde_json::to_value(mapping).expect("string mapping"))
        }),
    )?;
    Ok(())
}
