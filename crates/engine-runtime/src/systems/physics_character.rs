//! Deferred character intent; resident solver owns shape, groups and correction.
use super::physics::{CharacterCommand, PhysicsSystem3, PhysicsSystem};
use crate::native_components::{
    ComponentKey, ComponentValidator, ResidentComponents, StorageError,
};
use ai_game_physics::{CharacterSettings, MAX_COMMANDS};
use ai_game_script_quickjs::rquickjs::{Ctx, Object, Value, function::Func};
use ai_game_script_quickjs::world_bindings::binding::{from_js, throw, to_js};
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
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(crate) struct Request {
    body: String,
    translation: [f64; 3],
    offset: Option<f64>,
    max_slope_angle_degrees: Option<f64>,
    snap_to_ground: Option<f64>,
}
impl PhysicsSystem3 {
    pub(crate) fn queue_character(
        &mut self,
        request: Request,
        writable: &BTreeSet<ComponentKey>,
        namespace: Option<&str>,
    ) -> Result<(), StorageError> {
        if self.pending.len()
            + self.pending_characters.len()
            + self.pending_removals.len()
            + self.pending_births.len()
            >= MAX_COMMANDS
        {
            return Err(error("SDK_PHYSICS_COMMAND_LIMIT"));
        }
        let key = self
            .bindings
            .get(&request.body)
            .ok_or_else(|| error("PHYSICS_BODY_UNKNOWN"))?;
        if !self.may_control(&request.body, key, writable, namespace) {
            return Err(error("SDK_WRITE_DENIED"));
        }
        if self.pending_motion_ids.contains(&request.body)
            || self.pending_character_ids.contains(&request.body)
            || self.pending_removals.contains(&request.body)
        {
            return Err(error("SDK_PHYSICS_COMMAND_CONFLICT"));
        }
        let offset = request.offset.unwrap_or(0.01);
        let slope = request.max_slope_angle_degrees.unwrap_or(45.);
        let snap = request.snap_to_ground.unwrap_or(0.15);
        if request
            .translation
            .iter()
            .any(|v| !v.is_finite() || v.abs() > 10.)
            || !offset.is_finite()
            || !(0.001..=500.).contains(&offset)
            || !slope.is_finite()
            || !(0.0..90.).contains(&slope)
            || !snap.is_finite()
            || !(0.0..=1.).contains(&snap)
        {
            return Err(error("SDK_CHARACTER_COMMAND_INVALID"));
        }
        let translation = request.translation.map(|v| v as f32);
        let settings = CharacterSettings {
            offset: offset as f32,
            max_slope_angle: slope.to_radians() as f32,
            snap_to_ground: snap as f32,
        };
        if self.is_parked(&request.body) {return Err(error("PHYSICS_CHARACTER_BODY_UNSUPPORTED"));}
        self.world
            .validate_character_body_motion(&request.body, translation, settings)
            .map_err(|e| error(e.code))?;
        self.pending_character_ids.insert(request.body.clone());
        self.pending_characters.push(CharacterCommand {
            body: request.body,
            translation,
            settings,
        });
        self.commands_queued += 1;
        Ok(())
    }
}

pub(crate) fn bind<'js, V: ComponentValidator + 'static>(
    ctx: &Ctx<'js>,
    sdk: &Object<'js>,
    world: &Rc<RefCell<ResidentComponents<V>>>,
    physics: &Rc<RefCell<PhysicsSystem>>,
    writable: &Rc<BTreeSet<ComponentKey>>,
    namespace: Option<&str>,
) -> ai_game_script_quickjs::rquickjs::Result<()> {
    if !matches!(&*physics.borrow(), PhysicsSystem::Three(_)) {
        return Ok(());
    }
    let scope = world.borrow().scope_token().map_err(|e| throw(ctx, e))?;
    let target = Rc::clone(world);
    let commands = Rc::clone(physics);
    let writable = Rc::clone(writable);
    let namespace = namespace.map(str::to_owned);
    sdk.prop(
        "moveCharacter",
        Func::from(move |ctx: Ctx<'js>, input: Value<'js>| {
            target
                .borrow()
                .check_scope(scope)
                .map_err(|e| throw(&ctx, e))?;
            let request: Request = serde_json::from_value(from_js(&input, 0, &mut 0, &mut 0)?)
                .map_err(|_| throw(&ctx, error("SDK_CHARACTER_COMMAND_INVALID")))?;
            target
                .borrow()
                .check_scope(scope)
                .map_err(|e| throw(&ctx, e))?;
            let PhysicsSystem::Three(driver) = &mut *commands.borrow_mut() else {
                unreachable!()
            };
            driver
                .queue_character(request, &writable, namespace.as_deref())
                .map_err(|e| throw(&ctx, e))
        }),
    )?;
    let target = Rc::clone(world);
    let physics = Rc::clone(physics);
    sdk.prop("readCharacterMovement", Func::from(move |ctx: Ctx<'js>, input: Value<'js>| {
        target.borrow().check_scope(scope).map_err(|e| throw(&ctx, e))?;
        let body: String = serde_json::from_value(from_js(&input, 0, &mut 0, &mut 0)?)
            .map_err(|_| throw(&ctx, error("SDK_CHARACTER_COMMAND_INVALID")))?;
        target.borrow().check_scope(scope).map_err(|e| throw(&ctx, e))?;
        let borrowed = physics.borrow();
        let PhysicsSystem::Three(driver) = &*borrowed else { unreachable!() };
        if !driver.bindings.contains_key(&body) {
            return Err(throw(&ctx, error("PHYSICS_BODY_UNKNOWN")));
        }
        let result = driver.character_results.get(&body).map_or(serde_json::Value::Null, |m| serde_json::json!({
            "snapshotTick": driver.world.tick(), "translation": m.translation,
            "grounded": m.grounded, "slidingDownSlope": m.sliding_down_slope, "collisions": m.collisions,
        }));
        to_js(&ctx, result)
    }))?;
    Ok(())
}
