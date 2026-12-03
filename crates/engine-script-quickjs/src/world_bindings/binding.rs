//! Direct `QuickJS` values; JSON text is not part of this binding.
use super::{ComponentKey, ComponentValidator, FieldWrite, ResidentComponents, StorageError};
use rquickjs::{Array, Ctx, IntoJs, Object, Value, function::Func, object::Property};
use std::{cell::RefCell, rc::Rc};

pub fn throw(ctx: &Ctx<'_>, error: StorageError) -> rquickjs::Error {
    let result = (|| {
        // Error.prototype is frozen in the sandbox. Defining own properties on
        // a null-prototype diagnostic also avoids inherited message/code setters.
        let exception = Object::new_proto(ctx.clone(), None)?;
        exception.set("name", "Error")?;
        exception.set("message", &error.detail)?;
        exception.set("code", error.code)?;
        exception.set("operation", error.operation)?;
        if let Some(key) = error.key {
            exception.set("objectId", key.object)?;
            exception.set("componentId", key.component)?;
        }
        Ok::<_, rquickjs::Error>(ctx.throw(exception.into_value()))
    })();
    result.unwrap_or_else(|error| error)
}

#[allow(clippy::needless_pass_by_value)] // Existing callers hand off freshly assembled values.
pub fn to_js<'js>(ctx: &Ctx<'js>, value: serde_json::Value) -> rquickjs::Result<Value<'js>> {
    to_js_ref(ctx, &value)
}

pub(super) fn to_js_ref<'js>(
    ctx: &Ctx<'js>,
    value: &serde_json::Value,
) -> rquickjs::Result<Value<'js>> {
    convert(ctx, value, &mut |_, _| {})
}

pub(super) fn to_js_ref_metered<'js, V: ComponentValidator>(
    ctx: &Ctx<'js>,
    value: &serde_json::Value,
    world: &ResidentComponents<V>,
) -> rquickjs::Result<Value<'js>> {
    convert(ctx, value, &mut |nodes, charge| {
        world.note_sdk_value_conversion(nodes, charge)
    })
}

fn convert<'js>(
    ctx: &Ctx<'js>,
    value: &serde_json::Value,
    note: &mut impl FnMut(usize, usize),
) -> rquickjs::Result<Value<'js>> {
    use serde_json::Value as Json;
    note(
        1,
        match value {
            Json::Null | Json::Bool(_) => 5,
            Json::Number(_) => 32,
            Json::String(s) => s.len().saturating_mul(6).saturating_add(2),
            Json::Array(_) | Json::Object(_) => 2,
        },
    );
    match value {
        Json::Null => Ok(Value::new_null(ctx.clone())),
        Json::Bool(value) => (*value).into_js(ctx),
        Json::Number(value) => {
            let number = value
                .as_f64()
                .ok_or_else(|| throw(ctx, super::error("SDK_NUMBER_INVALID")))?;
            // JS Number cannot preserve integers outside its exact range.
            if (value.is_i64() || value.is_u64()) && number.abs() > 9_007_199_254_740_991.0 {
                return Err(throw(ctx, super::error("SDK_NUMBER_INVALID")));
            }
            number.into_js(ctx)
        }
        Json::String(value) => value.as_str().into_js(ctx),
        Json::Array(values) => {
            let array = Array::new(ctx.clone())?;
            for (index, value) in values.iter().enumerate() {
                note(0, 1);
                // Define own data properties without invoking inherited setters;
                // retain Array.prototype so ordinary SDK arrays support map/push.
                array.as_object().prop(
                    index.to_string(),
                    Property::from(convert(ctx, value, note)?)
                        .writable()
                        .enumerable()
                        .configurable(),
                )?;
            }
            Ok(array.into_value())
        }
        Json::Object(values) => {
            let object = Object::new_proto(ctx.clone(), None)?;
            for (key, value) in values {
                note(0, key.len().saturating_mul(6).saturating_add(4));
                object.set(key.as_str(), convert(ctx, value, note)?)?;
            }
            Ok(object.into_value())
        }
    }
}

fn charge(ctx: &Ctx<'_>, bytes: &mut usize, amount: usize) -> rquickjs::Result<()> {
    *bytes = bytes.saturating_add(amount);
    if *bytes > 65_536 {
        Err(throw(ctx, super::error("SDK_VALUE_LIMIT")))
    } else {
        Ok(())
    }
}

pub fn from_js(
    value: &Value<'_>,
    depth: usize,
    nodes: &mut usize,
    bytes: &mut usize,
) -> rquickjs::Result<serde_json::Value> {
    use serde_json::Value as Json;
    let ctx = value.ctx();
    *nodes += 1;
    charge(ctx, bytes, 32)?;
    if depth > 32 || *nodes > 4096 {
        return Err(throw(ctx, super::error("SDK_VALUE_LIMIT")));
    }
    if value.is_null() {
        return Ok(Json::Null);
    }
    if let Some(value) = value.as_bool() {
        return Ok(Json::Bool(value));
    }
    if let Some(number) = value.as_number() {
        if number.abs() > 9_007_199_254_740_991.0 && number.fract() == 0.0 {
            return Err(throw(ctx, super::error("SDK_NUMBER_INVALID")));
        }
        if number.is_finite() && number.fract() == 0.0 {
            // Safe-integer bound checked above; preserve integer schema types.
            #[allow(clippy::cast_possible_truncation)]
            return Ok(Json::Number((number as i64).into()));
        }
        return serde_json::Number::from_f64(number)
            .map(Json::Number)
            .ok_or_else(|| throw(ctx, super::error("SDK_NUMBER_INVALID")));
    }
    if let Some(string) = value.as_string() {
        let string = string.to_string()?;
        charge(ctx, bytes, string.len().saturating_mul(6))?;
        return Ok(Json::String(string));
    }
    if value.is_function() {
        return Err(throw(ctx, super::error("SDK_VALUE_INVALID")));
    }
    if let Some(array) = value.as_array() {
        if array.len() > 4096 {
            return Err(throw(ctx, super::error("SDK_VALUE_LIMIT")));
        }
        let mut values = Vec::with_capacity(array.len());
        for item in array.iter::<Value>() {
            values.push(from_js(&item?, depth + 1, nodes, bytes)?);
        }
        return Ok(Json::Array(values));
    }
    if let Some(object) = value.as_object() {
        let mut values = serde_json::Map::new();
        for entry in object.props::<String, Value>() {
            let (key, item) = entry?;
            charge(ctx, bytes, key.len().saturating_mul(6))?;
            values.insert(key, from_js(&item, depth + 1, nodes, bytes)?);
        }
        return Ok(Json::Object(values));
    }
    Err(throw(ctx, super::error("SDK_VALUE_INVALID")))
}

/// Creates the SDK's component surface. Lifecycle and authority remain in Rust.
/// # Errors
/// Returns a VM allocation error when creating the native functions.
#[allow(clippy::needless_pass_by_value)] // Match QuickJS's context-owning construction API.
pub fn component_sdk<'js, V: ComponentValidator + 'static>(
    ctx: Ctx<'js>,
    world: Rc<RefCell<ResidentComponents<V>>>,
) -> rquickjs::Result<Object<'js>> {
    component_sdk_scoped(ctx,world,true)
}
/// Invocation capability only; the VM does not interpret gameplay policy.
pub fn component_sdk_scoped<'js,V:ComponentValidator+'static>(ctx:Ctx<'js>,world:Rc<RefCell<ResidentComponents<V>>>,structure:bool)->rquickjs::Result<Object<'js>> {
    let sdk = Object::new_proto(ctx.clone(), None)?;
    if structure {super::structure_binding::bind(&ctx, &sdk, &world)?;}
    super::object_binding::bind(&ctx, &sdk, &world, structure)?;
    super::batch_binding::bind(&ctx, &sdk, &world)?;
    super::component_state::bind(&ctx, &sdk, &world)?;
    super::query::bind(&ctx, &sdk, &world)?;
    super::spatial_binding::bind(&ctx, &sdk, &world)?;
    let scope = world.borrow().scope_token().map_err(|e| throw(&ctx, e))?;
    let reader = Rc::clone(&world);
    sdk.set(
        "readField",
        Func::from(
            move |ctx: Ctx<'js>, object: String, component: String, pointer: String| {
                let world = reader.borrow();
                world.note_sdk_access(super::Access::ReadField);
                world.check_scope(scope).map_err(|e| throw(&ctx, e))?;
                let value = world
                    .read_field_ref(&ComponentKey { object, component }, &pointer)
                    .map_err(|error| throw(&ctx, error))?;
                to_js_ref_metered(&ctx, value, &world)
            },
        ),
    )?;
    let reader = Rc::clone(&world);
    sdk.set(
        "readView",
        Func::from(move |ctx: Ctx<'js>, object: String, component: String| {
            reader.borrow().note_sdk_access(super::Access::ReadView);
            reader
                .borrow()
                .check_scope(scope)
                .map_err(|e| throw(&ctx, e))?;
            let view = reader
                .borrow()
                .view(&ComponentKey { object, component })
                .map_err(|error| throw(&ctx, error))?;
            let target = Rc::clone(&reader);
            let result = Object::new_proto(ctx.clone(), None)?;
            result.set(
                "read",
                Func::from(move |ctx: Ctx<'js>, pointer: String| {
                    let world = target.borrow();
                    world.note_sdk_access(super::Access::ViewRead);
                    let value = world
                        .read_ref(&view, &pointer)
                        .map_err(|error| throw(&ctx, error))?;
                    to_js_ref_metered(&ctx, value, &world)
                }),
            )?;
            Ok::<_, rquickjs::Error>(result)
        }),
    )?;
    sdk.set(
        "writeField",
        Func::from(
            move |ctx: Ctx<'js>,
                  object: String,
                  component: String,
                  pointer: String,
                  value: Value<'js>| {
                world.borrow().note_sdk_access(super::Access::WriteField);
                // User getters may execute while copying values. Never hold a RefCell
                // borrow across that conversion, and revalidate the scope on submission.
                world
                    .borrow()
                    .check_scope(scope)
                    .map_err(|e| throw(&ctx, e))?;
                let value = from_js(&value, 0, &mut 0, &mut 0)?;
                world
                    .borrow()
                    .check_scope(scope)
                    .map_err(|e| throw(&ctx, e))?;
                world
                    .borrow_mut()
                    .write_single(FieldWrite {
                        key: ComponentKey { object, component },
                        pointer,
                        value,
                    })
                    .map_err(|error| throw(&ctx, error))
            },
        ),
    )?;
    Ok(sdk)
}
