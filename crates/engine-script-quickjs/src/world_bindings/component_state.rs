use ai_game_world::native_components::{
    ComponentKey, ComponentValidator, ResidentComponents, error,
};
pub(super) fn bind<'js, V: ComponentValidator + 'static>(
    ctx: &rquickjs::Ctx<'js>,
    sdk: &rquickjs::Object<'js>,
    world: &std::rc::Rc<std::cell::RefCell<ResidentComponents<V>>>,
) -> rquickjs::Result<()> {
    use super::binding::throw;
    use rquickjs::{Ctx, Value, function::Func};
    let scope = world.borrow().scope_token().map_err(|e| throw(ctx, e))?;
    let target = std::rc::Rc::clone(world);
    sdk.prop(
        "readComponentEnabled",
        Func::from(move |ctx: Ctx<'js>, object: String, component: String| {
            let world = target.borrow();
            world.check_scope(scope).map_err(|e| throw(&ctx, e))?;
            world
                .component_enabled(&ComponentKey { object, component })
                .map_err(|e| throw(&ctx, e))
        }),
    )?;
    let target = std::rc::Rc::clone(world);
    sdk.prop(
        "setComponentEnabled",
        Func::from(
            move |ctx: Ctx<'js>, object: String, component: String, enabled: Value<'js>| {
                let mut world = target.borrow_mut();
                world.check_scope(scope).map_err(|e| throw(&ctx, e))?;
                let enabled = enabled
                    .as_bool()
                    .ok_or_else(|| throw(&ctx, error("SDK_COMPONENT_STATE_INVALID")))?;
                world
                    .set_component_enabled(&ComponentKey { object, component }, enabled)
                    .map_err(|e| throw(&ctx, e))
            },
        ),
    )?;
    Ok(())
}
