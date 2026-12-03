use super::{
    ComponentValidator, ResidentComponents,
    binding::{from_js, throw, to_js},
    error,
};
use ai_game_world::native_object_graph::ObjectState;
use rquickjs::{Ctx, Object, Value, function::Func};
use std::{cell::RefCell, rc::Rc};

pub(super) fn bind<'js, V: ComponentValidator + 'static>(
    ctx: &Ctx<'js>,
    sdk: &Object<'js>,
    world: &Rc<RefCell<ResidentComponents<V>>>,
    mutation: bool,
) -> rquickjs::Result<()> {
    if world.borrow().has_object_graph() == false {
        return Ok(());
    }
    let scope = world.borrow().scope_token().map_err(|e| throw(ctx, e))?;
    let target = Rc::clone(world);
    sdk.prop(
        "readObject",
        Func::from(move |ctx: Ctx<'js>, id: String| {
            target
                .borrow()
                .check_scope(scope)
                .map_err(|e| throw(&ctx, e))?;
            let record = target
                .borrow()
                .read_object(&id)
                .map_err(|e| throw(&ctx, e))?;
            let value = serde_json::to_value(record)
                .map_err(|_| throw(&ctx, error("SDK_OBJECT_METADATA_INVALID")))?;
            to_js(&ctx, value)
        }),
    )?;
    if !mutation {return Ok(());}
    let target = Rc::clone(world);
    sdk.prop(
        "writeObjectState",
        Func::from(move |ctx: Ctx<'js>, id: String, value: Value<'js>| {
            target
                .borrow()
                .check_scope(scope)
                .map_err(|e| throw(&ctx, e))?;
            let copied = from_js(&value, 0, &mut 0, &mut 0)?;
            let state: ObjectState = serde_json::from_value(copied)
                .map_err(|_| throw(&ctx, error("SDK_OBJECT_METADATA_INVALID")))?;
            target
                .borrow()
                .check_scope(scope)
                .map_err(|e| throw(&ctx, e))?;
            target
                .borrow_mut()
                .queue_object_state(id, state)
                .map_err(|e| throw(&ctx, e))
        }),
    )?;
    Ok(())
}
