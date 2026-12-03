use super::{
    ComponentKey, ComponentValidator, ResidentComponents, StructuralChange, Value,
    binding::{from_js, throw, to_js},
    error,
};
use rquickjs::{Ctx, Object, Value as JsValue, function::Func};
use std::{cell::RefCell, rc::Rc};

pub(super) fn bind<'js, V: ComponentValidator + 'static>(
    ctx: &Ctx<'js>,
    sdk: &Object<'js>,
    world: &Rc<RefCell<ResidentComponents<V>>>,
) -> rquickjs::Result<()> {
    let scope = world.borrow().scope_token().map_err(|e| throw(ctx, e))?;
    bind_query(ctx, sdk, world, scope)?;
    bind_typed(ctx, sdk, world, scope)?;
    bind_prefab(sdk, world, scope)?;
    let target = Rc::clone(world);
    sdk.prop(
        "spawn",
        Func::from(
            move |ctx: Ctx<'js>, object: String, components: JsValue<'js>| {
                target
                    .borrow()
                    .check_scope(scope)
                    .map_err(|e| throw(&ctx, e))?;
                let value = from_js(&components, 0, &mut 0, &mut 0)?;
                let Value::Object(components) = value else {
                    return Err(throw(&ctx, error("SDK_VALUE_INVALID")));
                };
                target
                    .borrow()
                    .check_scope(scope)
                    .map_err(|e| throw(&ctx, e))?;
                target
                    .borrow_mut()
                    .queue_structure(vec![StructuralChange::Spawn {
                        object,
                        components: components.into_iter().collect(),
                    }])
                    .map_err(|e| throw(&ctx, e))
            },
        ),
    )?;
    let target = Rc::clone(world);
    sdk.prop(
        "destroy",
        Func::from(move |ctx: Ctx<'js>, object: String| {
            target
                .borrow()
                .check_scope(scope)
                .map_err(|e| throw(&ctx, e))?;
            target
                .borrow_mut()
                .queue_structure(vec![StructuralChange::Destroy { object }])
                .map_err(|e| throw(&ctx, e))
        }),
    )?;
    let target = Rc::clone(world);
    sdk.prop(
        "addComponent",
        Func::from(
            move |ctx: Ctx<'js>, object: String, component: String, value: JsValue<'js>| {
                target
                    .borrow()
                    .check_scope(scope)
                    .map_err(|e| throw(&ctx, e))?;
                let value = from_js(&value, 0, &mut 0, &mut 0)?;
                target
                    .borrow()
                    .check_scope(scope)
                    .map_err(|e| throw(&ctx, e))?;
                target
                    .borrow_mut()
                    .queue_structure(vec![StructuralChange::Add {
                        key: ComponentKey { object, component },
                        value,
                    }])
                    .map_err(|e| throw(&ctx, e))
            },
        ),
    )?;
    let target = Rc::clone(world);
    sdk.prop(
        "removeComponent",
        Func::from(move |ctx: Ctx<'js>, object: String, component: String| {
            target
                .borrow()
                .check_scope(scope)
                .map_err(|e| throw(&ctx, e))?;
            target
                .borrow_mut()
                .queue_structure(vec![StructuralChange::Remove {
                    key: ComponentKey { object, component },
                }])
                .map_err(|e| throw(&ctx, e))
        }),
    )?;
    Ok(())
}

fn bind_typed<'js, V: ComponentValidator + 'static>(
    _ctx: &Ctx<'js>,
    sdk: &Object<'js>,
    world: &Rc<RefCell<ResidentComponents<V>>>,
    scope: (u64, u64),
) -> rquickjs::Result<()> {
    let target = Rc::clone(world);
    sdk.prop(
        "spawnTyped",
        Func::from(
            move |ctx: Ctx<'js>, object: String, components: JsValue<'js>| {
                target
                    .borrow()
                    .check_scope(scope)
                    .map_err(|e| throw(&ctx, e))?;
                let value = from_js(&components, 0, &mut 0, &mut 0)?;
                let components: std::collections::BTreeMap<String, super::ComponentData> =
                    serde_json::from_value(value)
                        .map_err(|_| throw(&ctx, error("SDK_VALUE_INVALID")))?;
                target
                    .borrow()
                    .check_scope(scope)
                    .map_err(|e| throw(&ctx, e))?;
                target
                    .borrow_mut()
                    .queue_structure(vec![StructuralChange::SpawnTyped {
                        object,
                        components: components.into_iter().collect(),
                    }])
                    .map_err(|e| throw(&ctx, e))
            },
        ),
    )?;
    let target = Rc::clone(world);
    sdk.prop(
        "addTypedComponent",
        Func::from(
            move |ctx: Ctx<'js>,
                  object: String,
                  component: String,
                  kind: String,
                  value: JsValue<'js>| {
                target
                    .borrow()
                    .check_scope(scope)
                    .map_err(|e| throw(&ctx, e))?;
                let value = from_js(&value, 0, &mut 0, &mut 0)?;
                target
                    .borrow()
                    .check_scope(scope)
                    .map_err(|e| throw(&ctx, e))?;
                target
                    .borrow_mut()
                    .queue_structure(vec![StructuralChange::AddTyped {
                        key: ComponentKey { object, component },
                        data: super::ComponentData {
                            enabled: true,
                            component_type: Some(kind),
                            value,
                        },
                    }])
                    .map_err(|e| throw(&ctx, e))
            },
        ),
    )?;
    Ok(())
}

fn bind_query<'js, V: ComponentValidator + 'static>(
    _ctx: &Ctx<'js>,
    sdk: &Object<'js>,
    world: &Rc<RefCell<ResidentComponents<V>>>,
    scope: (u64, u64),
) -> rquickjs::Result<()> {
    let target = Rc::clone(world);
    sdk.prop(
        "queryObjects",
        Func::from(move |ctx: Ctx<'js>| {
            target
                .borrow()
                .check_scope(scope)
                .map_err(|e| throw(&ctx, e))?;
            to_js(
                &ctx,
                Value::Array(
                    target
                        .borrow()
                        .objects()
                        .into_iter()
                        .map(Value::String)
                        .collect(),
                ),
            )
        }),
    )?;
    Ok(())
}

fn bind_prefab<'js, V: ComponentValidator + 'static>(
    sdk: &Object<'js>,
    world: &Rc<RefCell<ResidentComponents<V>>>,
    scope: (u64, u64),
) -> rquickjs::Result<()> {
    let target = Rc::clone(world);
    sdk.prop(
        "instantiatePrefab",
        Func::from(move |ctx: Ctx<'js>, prefab: String, instance: String| {
            target
                .borrow()
                .check_scope(scope)
                .map_err(|e| throw(&ctx, e))?;
            let plan = target
                .borrow()
                .prepare_prefab(&prefab, &instance)
                .map_err(|e| throw(&ctx, e))?;
            // Allocate the independent return value before mutating the pending queue.
            let result = to_js(
                &ctx,
                Value::Object(
                    plan.mapping
                        .clone().into_iter()
                        .map(|(key, value)| (key, Value::String(value)))
                        .collect(),
                ),
            )?;
            target
                .borrow_mut()
                .queue_prefab(plan)
                .map_err(|e| throw(&ctx, e))?;
            Ok::<_, rquickjs::Error>(result)
        }),
    )?;
    Ok(())
}
