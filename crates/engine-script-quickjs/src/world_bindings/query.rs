use ai_game_world::native_components::query::page_limit;
use ai_game_world::native_components::{
    ComponentKey, ComponentValidator, ResidentComponents, error,
};
pub(super) fn bind<'js, V: ComponentValidator + 'static>(
    ctx: &rquickjs::Ctx<'js>,
    sdk: &rquickjs::Object<'js>,
    world: &std::rc::Rc<std::cell::RefCell<ResidentComponents<V>>>,
) -> rquickjs::Result<()> {
    use super::binding::{from_js, throw, to_js};
    use rquickjs::{
        Ctx, Value,
        function::{Func, Opt},
    };
    let scope = world.borrow().scope_token().map_err(|e| throw(ctx, e))?;
    let target = std::rc::Rc::clone(world);
    sdk.prop(
        "queryComponents",
        Func::from(
            move |ctx: Ctx<'js>, kind: String, after: Opt<Value<'js>>, limit: Opt<Value<'js>>| {
                target
                    .borrow()
                    .check_scope(scope)
                    .map_err(|e| throw(&ctx, e))?;
                let after: Option<ComponentKey> = match after.0 {
                    Some(value) if !value.is_null() && !value.is_undefined() => Some(
                        serde_json::from_value(from_js(&value, 0, &mut 0, &mut 0)?)
                            .map_err(|_| throw(&ctx, error("SDK_QUERY_CURSOR_INVALID")))?,
                    ),
                    _ => None,
                };
                let limit = match limit.0 {
                    Some(value) if !value.is_undefined() => value
                        .as_number()
                        .and_then(page_limit)
                        .ok_or_else(|| throw(&ctx, error("SDK_QUERY_LIMIT")))?,
                    _ => 256,
                };
                let world = target.borrow();
                world.check_scope(scope).map_err(|e| throw(&ctx, e))?;
                let page = world
                    .query_components(&kind, after.as_ref(), limit)
                    .map_err(|e| throw(&ctx, e))?;
                let value = serde_json::to_value(page)
                    .map_err(|_| throw(&ctx, error("SDK_QUERY_RESULT_INVALID")))?;
                to_js(&ctx, value)
            },
        ),
    )?;
    Ok(())
}
