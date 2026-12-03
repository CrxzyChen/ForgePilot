//! Bounded script batches over the same checked resident storage.
use super::binding::{from_js, throw, to_js_ref_metered};
use super::{ComponentKey, ComponentValidator, FieldWrite, ResidentComponents, StorageError};
use rquickjs::{Array, Ctx, Object, Value, function::Func, object::Property};
use serde::{Deserialize, de::DeserializeOwned};
use std::{cell::RefCell, rc::Rc};

const MAX_RESULT_BYTES: usize = 1024 * 1024;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Read {
    object: String,
    component: String,
    pointer: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Write {
    object: String,
    component: String,
    pointer: String,
    value: serde_json::Value,
}

fn entries<T: DeserializeOwned>(value: &Value<'_>) -> rquickjs::Result<Vec<T>> {
    let ctx = value.ctx();
    let array = value
        .as_array()
        .ok_or_else(|| throw(ctx, super::error("SDK_BATCH_INVALID")))?;
    if array.len() > super::MAX_BATCH {
        return Err(throw(ctx, super::error("SDK_BATCH_LIMIT")));
    }
    let copied = from_js(value, 0, &mut 0, &mut 0)?;
    let serde_json::Value::Array(items) = copied else {
        unreachable!()
    };
    if items.len() > super::MAX_BATCH {
        return Err(throw(ctx, super::error("SDK_BATCH_LIMIT")));
    }
    items
        .into_iter()
        .enumerate()
        .map(|(index, item)| {
            serde_json::from_value(item).map_err(|_| {
                throw(
                    ctx,
                    StorageError {
                        operation: Some(index),
                        ..super::error("SDK_BATCH_INVALID")
                    },
                )
            })
        })
        .collect()
}

pub(super) fn bind<'js, V: ComponentValidator + 'static>(
    ctx: &Ctx<'js>,
    sdk: &Object<'js>,
    world: &Rc<RefCell<ResidentComponents<V>>>,
) -> rquickjs::Result<()> {
    let scope = world.borrow().scope_token().map_err(|e| throw(ctx, e))?;
    let reader = Rc::clone(world);
    sdk.set(
        "readBatch",
        Func::from(move |ctx: Ctx<'js>, request: Value<'js>| {
            reader.borrow().note_sdk_access(super::Access::ReadBatch);
            reader
                .borrow()
                .check_scope(scope)
                .map_err(|e| throw(&ctx, e))?;
            // Conversion may call user getters. Do not borrow the world until it finishes.
            let requests = entries::<Read>(&request)?;
            let world = reader.borrow();
            world.check_scope(scope).map_err(|e| throw(&ctx, e))?;
            let mut values = Vec::with_capacity(requests.len());
            let mut bytes = 0;
            for (index, request) in requests.into_iter().enumerate() {
                let key = ComponentKey {
                    object: request.object,
                    component: request.component,
                };
                let annotate = |mut error: StorageError| {
                    error.operation = Some(index);
                    error.key = Some(key.clone());
                    throw(&ctx, error)
                };
                let (value, charge) = world
                    .read_field_charged(&key, &request.pointer)
                    .map_err(&annotate)?;
                bytes += charge;
                if bytes > MAX_RESULT_BYTES {
                    return Err(annotate(super::error("SDK_BATCH_RESULT_LIMIT")));
                }
                values.push(value);
            }
            let array = Array::new(ctx.clone())?;
            for (index, value) in values.into_iter().enumerate() {
                array.as_object().prop(
                    index.to_string(),
                    Property::from(to_js_ref_metered(&ctx, value, &world)?)
                        .writable()
                        .enumerable()
                        .configurable(),
                )?;
            }
            Ok(array)
        }),
    )?;
    let writer = Rc::clone(world);
    sdk.set(
        "writeBatch",
        Func::from(move |ctx: Ctx<'js>, request: Value<'js>| {
            writer.borrow().note_sdk_access(super::Access::WriteBatch);
            writer
                .borrow()
                .check_scope(scope)
                .map_err(|e| throw(&ctx, e))?;
            let operations = entries::<Write>(&request)?
                .into_iter()
                .map(|entry| FieldWrite {
                    key: ComponentKey {
                        object: entry.object,
                        component: entry.component,
                    },
                    pointer: entry.pointer,
                    value: entry.value,
                })
                .collect();
            let mut world = writer.borrow_mut();
            world.check_scope(scope).map_err(|e| throw(&ctx, e))?;
            world.write_batch(operations).map_err(|e| throw(&ctx, e))
        }),
    )?;
    Ok(())
}
