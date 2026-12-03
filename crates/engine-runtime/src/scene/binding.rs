use crate::native_components::{ComponentValidator, ResidentComponents, error};
use ai_game_script_quickjs::rquickjs::{self, Ctx, Object, Value, function::Func};
use ai_game_script_quickjs::world_bindings::binding::{from_js, throw, to_js};
use std::{cell::RefCell, rc::Rc};

pub(crate) fn bind<'js, V: ComponentValidator + 'static>(
    ctx: &Ctx<'js>,
    sdk: &Object<'js>,
    world: &Rc<RefCell<ResidentComponents<V>>>,
) -> rquickjs::Result<()> {
    if !world.borrow().has_scene_instances() {
        return Ok(());
    }
    let scope = world.borrow().scope_token().map_err(|e| throw(ctx, e))?;
    let api = Object::new(ctx.clone())?;
    api.prop("version", "native-scene-composition/1")?;
    let target = world.clone();
    api.prop(
        "instantiate",
        Func::from(move |ctx: Ctx<'js>, definition: String, id: String| {
            target
                .borrow()
                .check_scope(scope)
                .map_err(|e| throw(&ctx, e))?;
            let prepared = target
                .borrow()
                .prepare_scene_instance(&definition, &id)
                .map_err(|e| throw(&ctx, e))?;
            let result = to_js(
                &ctx,
                serde_json::to_value(prepared.instance())
                    .map_err(|_| throw(&ctx, error("SDK_SCENE_STATE_INVALID")))?,
            )?;
            target
                .borrow_mut()
                .queue_scene_instance(prepared)
                .map_err(|e| throw(&ctx, e))?;
            Ok::<_, rquickjs::Error>(result)
        }),
    )?;
    let target = world.clone();
    api.prop(
        "describe",
        Func::from(move |ctx: Ctx<'js>, id: String| {
            let world = target.borrow();
            world.check_scope(scope).map_err(|e| throw(&ctx, e))?;
            let instance = world.scene_instance(&id).map_err(|e| throw(&ctx, e))?;
            to_js(
                &ctx,
                serde_json::to_value(instance)
                    .map_err(|_| throw(&ctx, error("SDK_SCENE_STATE_INVALID")))?,
            )
        }),
    )?;
    let target = world.clone();
    api.prop(
        "reference",
        Func::from(move |ctx: Ctx<'js>, id: String, object: String| {
            let world = target.borrow();
            world.check_scope(scope).map_err(|e| throw(&ctx, e))?;
            let reference = world
                .scene_reference(&id, &object)
                .map_err(|e| throw(&ctx, e))?;
            to_js(
                &ctx,
                serde_json::to_value(reference)
                    .map_err(|_| throw(&ctx, error("SDK_SCENE_REFERENCE_INVALID")))?,
            )
        }),
    )?;
    let target = world.clone();
    api.prop(
        "resolve",
        Func::from(move |ctx: Ctx<'js>, value: Value<'js>| {
            let data = from_js(&value, 0, &mut 0, &mut 0)?;
            let reference = serde_json::from_value::<super::SceneReference>(data)
                .map_err(|_| throw(&ctx, error("SDK_SCENE_REFERENCE_INVALID")))?;
            let world = target.borrow();
            world.check_scope(scope).map_err(|e| throw(&ctx, e))?;
            let object = world
                .resolve_scene_reference(&reference)
                .map_err(|e| throw(&ctx, e))?;
            to_js(
                &ctx,
                object.map_or(serde_json::Value::Null, |id| {
                    serde_json::Value::String(id.into())
                }),
            )
        }),
    )?;
    let target = world.clone();
    api.prop(
        "unload",
        Func::from(move |ctx: Ctx<'js>, id: String| {
            let mut world = target.borrow_mut();
            world.check_scope(scope).map_err(|e| throw(&ctx, e))?;
            world.unload_scene_instance(&id).map_err(|e| throw(&ctx, e))
        }),
    )?;
    sdk.prop("scene", api)?;
    Ok(())
}
