//! Bounded, scope-checked queries against the last committed spatial snapshot.
use super::{
    ComponentValidator, ResidentComponents, SpatialSpace,
    binding::{from_js, throw},
    error,
};
use ai_game_world::native_spatial::{
    Aabb, SpatialFilter, SpatialIndex, SpatialQuery, SpatialResult,
};
use rquickjs::{Array, Ctx, Object, Value, function::Func, object::Property};
use serde::Deserialize;
use std::{cell::RefCell, rc::Rc};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Filter {
    layers: u32,
    #[serde(default)]
    include_disabled: bool,
    #[serde(default = "include_hidden")]
    include_hidden: bool,
}
fn include_hidden() -> bool {
    true
}
impl Default for Filter {
    fn default() -> Self {
        Self {
            layers: u32::MAX,
            include_disabled: false,
            include_hidden: true,
        }
    }
}
impl From<Filter> for SpatialFilter {
    fn from(f: Filter) -> Self {
        Self {
            layers: f.layers,
            include_disabled: f.include_disabled,
            include_hidden: f.include_hidden,
        }
    }
}
#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase", deny_unknown_fields)]
enum Request {
    Region {
        min: [f64; 3],
        max: [f64; 3],
        limit: usize,
        #[serde(default)]
        filter: Filter,
    },
    Nearest {
        point: [f64; 3],
        radius: f64,
        limit: usize,
        #[serde(default)]
        filter: Filter,
    },
    Ray {
        origin: [f64; 3],
        direction: [f64; 3],
        length: f64,
        limit: usize,
        #[serde(default)]
        filter: Filter,
    },
}
impl Request {
    fn query(self, index: &SpatialIndex) -> SpatialResult<SpatialQuery> {
        match self {
            Self::Region {
                min,
                max,
                limit,
                filter,
            } => index.region(Aabb { min, max }, filter.into(), limit),
            Self::Nearest {
                point,
                radius,
                limit,
                filter,
            } => index.nearest(point, radius, filter.into(), limit),
            Self::Ray {
                origin,
                direction,
                length,
                limit,
                filter,
            } => index.ray(origin, direction, length, filter.into(), limit),
        }
    }
}

pub(super) fn bind<'js, V: ComponentValidator + 'static>(
    ctx: &Ctx<'js>,
    sdk: &Object<'js>,
    world: &Rc<RefCell<ResidentComponents<V>>>,
) -> rquickjs::Result<()> {
    if !world.borrow().has_spatial_index2d() && !world.borrow().has_spatial_index3d() {
        return Ok(());
    }
    let scope = world.borrow().scope_token().map_err(|e| throw(ctx, e))?;
    let mixed = world.borrow().has_spatial_index2d() && world.borrow().has_spatial_index3d();
    let target = Rc::clone(world);
    sdk.prop(
        "querySpatialSnapshot",
        Func::from(move |ctx: Ctx<'js>, input: Value<'js>| {
            target.borrow().note_spatial_query();
            target
                .borrow()
                .check_scope(scope)
                .map_err(|e| throw(&ctx, e))?;
            let mut value = from_js(&input, 0, &mut 0, &mut 0)?;
            let space: Option<SpatialSpace> = if mixed {
                let value = value
                    .as_object_mut()
                    .and_then(|v| v.remove("space"))
                    .ok_or_else(|| throw(&ctx, error("SDK_SPATIAL_SPACE_REQUIRED")))?;
                Some(
                    serde_json::from_value(value)
                        .map_err(|_| throw(&ctx, error("SDK_SPATIAL_REQUEST_INVALID")))?,
                )
            } else {
                None
            };
            let request: Request = serde_json::from_value(value)
                .map_err(|_| throw(&ctx, error("SDK_SPATIAL_REQUEST_INVALID")))?;
            let (tick, result) = {
                let world = target.borrow();
                world.check_scope(scope).map_err(|e| throw(&ctx, e))?;
                let index = world
                    .committed_spatial_index(space)
                    .ok_or_else(|| throw(&ctx, error("SDK_SPATIAL_UNAVAILABLE")))?;
                let result = request
                    .query(index)
                    .map_err(|code| throw(&ctx, error(code)))?;
                world.note_spatial_traversal(result.work);
                (world.tick(), result)
            };
            let output = Object::new_proto(ctx.clone(), None)?;
            output.set("snapshotTick", tick)?;
            if let Some(space) = space {
                output.set("space", space.name())?;
            }
            let hits = Array::new(ctx.clone())?;
            for (i, hit) in result.hits.into_iter().enumerate() {
                let item = Object::new_proto(ctx.clone(), None)?;
                item.set("object", hit.object)?;
                item.set("distance", hit.distance)?;
                hits.as_object().prop(
                    i.to_string(),
                    Property::from(item).writable().enumerable().configurable(),
                )?;
            }
            output.set("hits", hits)?;
            Ok::<_, rquickjs::Error>(output)
        }),
    )?;
    Ok(())
}
