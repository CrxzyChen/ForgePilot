//! Callback-scoped reads of the resident solver. Never captures a solver snapshot.
use super::physics::{PhysicsSystem2, PhysicsSystem3, PhysicsSystem};
use crate::native_components::{
    ComponentKey, ComponentValidator, ResidentComponents, StorageError,
};
use ai_game_physics::{QueryFilter, Shape};
use ai_game_script_quickjs::rquickjs::{
    Array, Ctx, Object, Value, function::Func, object::Property,
};
use ai_game_script_quickjs::world_bindings::binding::{from_js, throw};
use serde::Deserialize;
use std::{cell::RefCell, rc::Rc};

fn error(code: &'static str) -> StorageError {
    StorageError {
        code,
        operation: None,
        key: None,
        detail: code.into(),
    }
}
fn invalid() -> StorageError {
    error("SDK_PHYSICS_QUERY_INVALID")
}
fn backend(e: ai_game_physics::Error) -> StorageError {
    StorageError {
        detail: format!("{}: {:?}", e.code, e.id),
        ..error(e.code)
    }
}
fn all_layers() -> u32 {
    u32::MAX
}
#[derive(Default, Deserialize)]
#[serde(default, deny_unknown_fields, rename_all = "camelCase")]
struct Filter {
    #[serde(default = "all_layers")]
    memberships: u32,
    #[serde(default = "all_layers")]
    mask: u32,
    include_sensors: bool,
    exclude: Option<String>,
}
impl Filter {
    fn query(self, limit: usize) -> QueryFilter {
        QueryFilter {
            memberships: self.memberships,
            mask: self.mask,
            include_sensors: self.include_sensors,
            exclude: self.exclude,
            max_hits: limit,
        }
    }
}
// The omitted filter and an explicit {} must have identical defaults.
fn default_filter() -> Filter {
    Filter {
        memberships: u32::MAX,
        mask: u32::MAX,
        ..Filter::default()
    }
}
#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase", deny_unknown_fields)]
enum QueryShape {
    Ball {
        radius: f64,
    },
    Box {
        #[serde(rename = "halfExtents")]
        half_extents: Vec<f64>,
    },
}
#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase", deny_unknown_fields)]
enum Request {
    Ray {
        dimension: String,
        origin: Vec<f64>,
        direction: Vec<f64>,
        distance: f64,
        limit: usize,
        #[serde(default = "default_filter")]
        filter: Filter,
    },
    Overlap {
        dimension: String,
        position: Vec<f64>,
        shape: QueryShape,
        limit: usize,
        #[serde(default = "default_filter")]
        filter: Filter,
    },
}
fn scalar(value: f64, min: f64, max: f64) -> Result<f32, StorageError> {
    if !value.is_finite() || value < min || value > max {
        return Err(invalid());
    }
    Ok(value as f32)
}
fn vector<const N: usize>(values: Vec<f64>, min: f64, max: f64) -> Result<[f32; N], StorageError> {
    if values.len() != N {
        return Err(invalid());
    }
    let mut result = [0.; N];
    for (index, value) in values.into_iter().enumerate() {
        result[index] = scalar(value, min, max)?;
    }
    Ok(result)
}
struct Hit {
    body: String,
    transform: ComponentKey,
    ray: Option<(f32, Vec<f32>, Vec<f32>)>,
}
struct Output {
    tick: u64,
    hits: Vec<Hit>,
}
macro_rules! queries {
    ($driver:ident, $dimension:literal, $n:literal) => {
        impl $driver {
            fn binding(&self, body: &str) -> Result<ComponentKey, StorageError> {
                self.bindings
                    .get(body)
                    .cloned()
                    .ok_or_else(|| error("SDK_PHYSICS_QUERY_IDENTITY"))
            }
            fn available_filter(&self, filter:Filter,limit:usize)->Result<QueryFilter,StorageError>{
                if !(1..=ai_game_physics::MAX_QUERY_HITS).contains(&limit){return Err(error("PHYSICS_QUERY_LIMIT_INVALID"));}
                let mut filter=filter.query(limit);
                if let Some(id)=&filter.exclude {
                    if !self.bindings.contains_key(id){return Err(error("PHYSICS_BODY_UNKNOWN"));}
                    if self.is_parked(id){filter.exclude=None;}
                }
                Ok(filter)
            }
            fn query(&self, request: Request) -> Result<Output, StorageError> {
                let hits = match request {
                    Request::Ray {
                        dimension,
                        origin,
                        direction,
                        distance,
                        limit,
                        filter,
                    } => {
                        if dimension != $dimension {
                            return Err(invalid());
                        }
                        let origin=vector(origin,-10000.,10000.)?;
                        let direction=vector(direction,-10000.,10000.)?;
                        let distance=scalar(distance,0.,10000.)?;
                        let filter=self.available_filter(filter,limit)?;
                        let norm=direction.iter().map(|v|v*v).sum::<f32>().sqrt();
                        if norm<0.000001{return Err(error("PHYSICS_QUERY_INVALID"));}
                        let end:[f32;$n]=std::array::from_fn(|i|origin[i]+direction[i]/norm*distance);
                        self.require_query_region((std::array::from_fn(|i|origin[i].min(end[i])),std::array::from_fn(|i|origin[i].max(end[i]))))?;
                        let rows = self.world.ray_cast(origin,direction,distance,&filter)
                            .map_err(backend)?;
                        rows.into_iter()
                            .map(|hit| {
                                Ok(Hit {
                                    transform: self.binding(&hit.id)?,
                                    body: hit.id,
                                    ray: Some((
                                        hit.distance,
                                        hit.point.to_vec(),
                                        hit.normal.to_vec(),
                                    )),
                                })
                            })
                            .collect::<Result<Vec<_>, StorageError>>()?
                    }
                    Request::Overlap {
                        dimension,
                        position,
                        shape,
                        limit,
                        filter,
                    } => {
                        if dimension != $dimension {
                            return Err(invalid());
                        }
                        let shape = match shape {
                            QueryShape::Ball { radius } => Shape::Ball {
                                radius: scalar(radius, 0.001, 1000.)?,
                            },
                            QueryShape::Box { half_extents } => Shape::Box {
                                half_extents: vector(half_extents, 0.001, 1000.)?,
                            },
                        };
                        let position=vector(position,-10000.,10000.)?;
                        let extent=match &shape {Shape::Ball{radius}=>[ *radius; $n],Shape::Box{half_extents}=>*half_extents,_=>unreachable!()};
                        let filter=self.available_filter(filter,limit)?;
                        self.require_query_region((std::array::from_fn(|i|position[i]-extent[i]),std::array::from_fn(|i|position[i]+extent[i])))?;
                        let rows = self.world.overlap(position,shape,&filter)
                            .map_err(backend)?;
                        rows.into_iter()
                            .map(|body| {
                                Ok(Hit {
                                    transform: self.binding(&body)?,
                                    body,
                                    ray: None,
                                })
                            })
                            .collect::<Result<Vec<_>, StorageError>>()?
                    }
                };
                Ok(Output {
                    tick: self.world.tick(),
                    hits,
                })
            }
        }
    };
}
queries!(PhysicsSystem2, "2d", 2);
queries!(PhysicsSystem3, "3d", 3);

fn array<'js>(
    ctx: &Ctx<'js>,
    values: &[f32],
) -> ai_game_script_quickjs::rquickjs::Result<Array<'js>> {
    let result = Array::new(ctx.clone())?;
    for (index, value) in values.iter().enumerate() {
        result.as_object().prop(
            index.to_string(),
            Property::from(f64::from(*value))
                .writable()
                .enumerable()
                .configurable(),
        )?;
    }
    Ok(result)
}
impl Output {
    fn value<'js>(self, ctx: &Ctx<'js>) -> ai_game_script_quickjs::rquickjs::Result<Object<'js>> {
        let result = Object::new_proto(ctx.clone(), None)?;
        result.set("snapshotTick", self.tick)?;
        let hits = Array::new(ctx.clone())?;
        for (index, hit) in self.hits.into_iter().enumerate() {
            let value = Object::new_proto(ctx.clone(), None)?;
            value.set("body", hit.body)?;
            let key = Object::new_proto(ctx.clone(), None)?;
            key.set("object", hit.transform.object)?;
            key.set("component", hit.transform.component)?;
            value.set("transform", key)?;
            if let Some((distance, point, normal)) = hit.ray {
                value.set("distance", f64::from(distance))?;
                value.set("point", array(ctx, &point)?)?;
                value.set("normal", array(ctx, &normal)?)?;
            }
            hits.as_object().prop(
                index.to_string(),
                Property::from(value).writable().enumerable().configurable(),
            )?;
        }
        result.set("hits", hits)?;
        Ok(result)
    }
}
pub(crate) fn bind<'js, V: ComponentValidator + 'static>(
    ctx: &Ctx<'js>,
    sdk: &Object<'js>,
    world: &Rc<RefCell<ResidentComponents<V>>>,
    physics: &Rc<RefCell<PhysicsSystem>>,
) -> ai_game_script_quickjs::rquickjs::Result<()> {
    let scope = world.borrow().scope_token().map_err(|e| throw(ctx, e))?;
    let target = Rc::clone(world);
    let physics = Rc::clone(physics);
    sdk.prop(
        "queryPhysicsSnapshot",
        Func::from(move |ctx: Ctx<'js>, input: Value<'js>| {
            target
                .borrow()
                .check_scope(scope)
                .map_err(|e| throw(&ctx, e))?;
            let request: Request = serde_json::from_value(from_js(&input, 0, &mut 0, &mut 0)?)
                .map_err(|_| throw(&ctx, invalid()))?;
            target
                .borrow()
                .check_scope(scope)
                .map_err(|e| throw(&ctx, e))?;
            let output = match &*physics.borrow() {
                PhysicsSystem::Two(driver) => driver.query(request),
                PhysicsSystem::Three(driver) => driver.query(request),
            }
            .map_err(|e| throw(&ctx, e))?;
            output.value(&ctx)
        }),
    )?;
    Ok(())
}
