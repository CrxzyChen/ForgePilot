use super::{navigation::NavigationSystem, physics::PhysicsSystem};
use crate::native_components::{
    ComponentKey, ComponentValidator, ResidentComponents, StorageError,
};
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
#[serde(deny_unknown_fields)]
struct Request {
    agent: String,
    target: Vec<f64>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct ObstacleRequest {
    expected_revision: u64,
    changes: Vec<ObstacleChange>,
}
#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "snake_case", deny_unknown_fields)]
enum ObstacleChange {
    Upsert { obstacle: Obstacle },
    Remove { id: String },
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Obstacle {
    id: String,
    min: Vec<f64>,
    max: Vec<f64>,
}
pub(crate) fn bind<'js, V: ComponentValidator + 'static>(
    ctx: &Ctx<'js>,
    sdk: &Object<'js>,
    world: &Rc<RefCell<ResidentComponents<V>>>,
    navigation: &Rc<RefCell<NavigationSystem>>,
    physics: &Rc<RefCell<PhysicsSystem>>,
    writable: &Rc<BTreeSet<ComponentKey>>,
    namespace: Option<&str>,
    system: &str,
) -> ai_game_script_quickjs::rquickjs::Result<()> {
    super::navigation_regions::bind(ctx,sdk,world,navigation,physics,writable,namespace)?;
    let scope = world.borrow().scope_token().map_err(|e| throw(ctx, e))?;
    let planar=navigation.borrow().world.is_2d();
    for cancel in [false, true] {
        let target = Rc::clone(world);
        let nav = Rc::clone(navigation);
        let physics = Rc::clone(physics);
        let writable = Rc::clone(writable);
        let namespace = namespace.map(str::to_owned);
        sdk.prop(
            if cancel {
                if planar{"cancelNavigation2d"}else{"cancelNavigation"}
            } else {
                if planar{"navigate2d"}else{"navigate"}
            },
            Func::from(move |ctx: Ctx<'js>, value: Value<'js>| {
                target
                    .borrow()
                    .check_scope(scope)
                    .map_err(|e| throw(&ctx, e))?;
                let value = from_js(&value, 0, &mut 0, &mut 0)?;
                let (agent, destination) = if cancel {
                    let agent: String = serde_json::from_value(value)
                        .map_err(|_| throw(&ctx, error("SDK_NAVIGATION_COMMAND_INVALID")))?;
                    (agent, None)
                } else {
                    let request: Request = serde_json::from_value(value)
                        .map_err(|_| throw(&ctx, error("SDK_NAVIGATION_COMMAND_INVALID")))?;
                    if request.target.len()!=if planar{2}else{3} || request
                        .target
                        .iter()
                        .any(|v| !v.is_finite() || v.abs() > 100000.)
                    {
                        return Err(throw(&ctx, error("SDK_NAVIGATION_COMMAND_INVALID")));
                    }
                    (request.agent, Some(if planar{[request.target[0] as f32,0.,request.target[1] as f32]}else{[request.target[0] as f32,request.target[1] as f32,request.target[2] as f32]}))
                };
                target
                    .borrow()
                    .check_scope(scope)
                    .map_err(|e| throw(&ctx, e))?;
                let mut nav = nav.borrow_mut();
                let body = &nav
                    .definition.agents
                    .get(&agent)
                    .ok_or_else(|| throw(&ctx, error("NAV_AGENT_UNKNOWN")))?
                    .body;
                let physics = physics.borrow();
                macro_rules! allowed {($p:expr)=>{{let p=$p;let key=p.bindings.get(body).ok_or_else(||throw(&ctx,error("PHYSICS_BODY_UNKNOWN")))?;p.may_control(body,key,&writable,namespace.as_deref())}};}
                let allowed=match &*physics{PhysicsSystem::Two(p)=>allowed!(p),PhysicsSystem::Three(p)=>allowed!(p)};
                if !allowed{return Err(throw(&ctx,error("SDK_WRITE_DENIED")));}
                if nav.pending.contains_key(&agent) {
                    return Err(throw(&ctx, error("SDK_NAVIGATION_COMMAND_CONFLICT")));
                }
                if nav.pending.len() >= ai_game_navigation::MAX_AGENTS {
                    return Err(throw(&ctx, error("SDK_NAVIGATION_COMMAND_LIMIT")));
                }
                nav.pending.insert(agent, destination);
                Ok(())
            }),
        )?;
    }
    let target = Rc::clone(world);
    let nav = Rc::clone(navigation);
    sdk.prop(
        if planar{"readNavigation2d"}else{"readNavigation"},
        Func::from(move |ctx: Ctx<'js>, value: Value<'js>| {
            target
                .borrow()
                .check_scope(scope)
                .map_err(|e| throw(&ctx, e))?;
            let agent: String = serde_json::from_value(from_js(&value, 0, &mut 0, &mut 0)?)
                .map_err(|_| throw(&ctx, error("SDK_NAVIGATION_COMMAND_INVALID")))?;
            target
                .borrow()
                .check_scope(scope)
                .map_err(|e| throw(&ctx, e))?;
            let nav = nav.borrow();
            if !nav.definition.agents.contains_key(&agent) {
                return Err(throw(&ctx, error("NAV_AGENT_UNKNOWN")));
            }
            to_js(
                &ctx,
                nav.snapshots
                    .get(&agent)
                    .cloned()
                    .unwrap_or(serde_json::Value::Null),
            )
        }),
    )?;
    let target = Rc::clone(world);
    let nav = Rc::clone(navigation);
    let allowed = nav.borrow().definition.obstacle_writers.contains(system);
    sdk.prop(
        if planar{"updateNavigationObstacles2d"}else{"updateNavigationObstacles"},
        Func::from(move |ctx: Ctx<'js>, value: Value<'js>| {
            target
                .borrow()
                .check_scope(scope)
                .map_err(|e| throw(&ctx, e))?;
            if !allowed {
                return Err(throw(&ctx, error("SDK_WRITE_DENIED")));
            }
            let request: ObstacleRequest =
                serde_json::from_value(from_js(&value, 0, &mut 0, &mut 0)?)
                    .map_err(|_| throw(&ctx, error("SDK_NAVIGATION_COMMAND_INVALID")))?;
            target
                .borrow()
                .check_scope(scope)
                .map_err(|e| throw(&ctx, e))?;
            if request.expected_revision > 9_007_199_254_740_991 {
                return Err(throw(&ctx, error("SDK_NAVIGATION_COMMAND_INVALID")));
            }
            let mut nav = nav.borrow_mut();
            if request.changes.len() + nav.pending_obstacles.len() > 16 {
                return Err(throw(&ctx, error("NAV_OBSTACLE_BUDGET")));
            }
            let mut combined = nav.pending_obstacles.clone();
            for change in request.changes {
                combined.push(match change {
                    ObstacleChange::Remove { id } => {
                        ai_game_navigation::ObstacleChange::Remove { id }
                    }
                    ObstacleChange::Upsert { obstacle } => {
                        if obstacle.min.len()!=if planar{2}else{3} || obstacle.max.len()!=if planar{2}else{3} || obstacle
                            .min
                            .iter()
                            .chain(obstacle.max.iter())
                            .any(|v| !v.is_finite() || v.abs() > 100000.)
                        {
                            return Err(throw(&ctx, error("NAV_OBSTACLE_INVALID")));
                        }
                        ai_game_navigation::ObstacleChange::Upsert {
                            obstacle: ai_game_navigation::Obstacle {
                                id: obstacle.id,
                                min: if planar{[obstacle.min[0] as f32,-1.,obstacle.min[1] as f32]}else{std::array::from_fn(|i|obstacle.min[i] as f32)},
                                max: if planar{[obstacle.max[0] as f32,1.,obstacle.max[1] as f32]}else{std::array::from_fn(|i|obstacle.max[i] as f32)},
                            },
                        }
                    }
                });
            }
            nav.world
                .validate_obstacle_changes(request.expected_revision, &combined)
                .map_err(|e| throw(&ctx, error(e.code)))?;
            nav.pending_obstacles = combined;
            Ok(())
        }),
    )?;
    let target = Rc::clone(world);
    let nav = Rc::clone(navigation);
    sdk.prop(if planar{"readNavigationMap2d"}else{"readNavigationMesh"}, Func::from(move |ctx: Ctx<'js>| {
        target.borrow().check_scope(scope).map_err(|e| throw(&ctx, e))?;
        let nav = nav.borrow();
        let obstacles=if planar{serde_json::to_value(nav.world.obstacles().into_iter().map(|o|serde_json::json!({"id":o.id,"min":[o.min[0],o.min[2]],"max":[o.max[0],o.max[2]]})).collect::<Vec<_>>()).expect("obstacles")}else{serde_json::to_value(nav.world.obstacles()).expect("obstacles")};
        to_js(&ctx, serde_json::json!({"revision":nav.world.revision(), "obstacles":obstacles}))
    }))?;
    if navigation.borrow().definition.selected {
        let target=Rc::clone(world);let nav=Rc::clone(navigation);
        sdk.prop("readNavigationAvoidance",Func::from(move |ctx:Ctx<'js>,value:Value<'js>|{
            target.borrow().check_scope(scope).map_err(|e|throw(&ctx,e))?;
            let agent:String=serde_json::from_value(from_js(&value,0,&mut 0,&mut 0)?).map_err(|_|throw(&ctx,error("SDK_NAVIGATION_COMMAND_INVALID")))?;
            target.borrow().check_scope(scope).map_err(|e|throw(&ctx,e))?;
            let nav=nav.borrow();if !nav.definition.agents.contains_key(&agent){return Err(throw(&ctx,error("NAV_AGENT_UNKNOWN")));}
            to_js(&ctx,nav.snapshots.get(&agent).and_then(|v|v.get("avoidance")).cloned().unwrap_or(serde_json::Value::Null))
        }))?;
    }
    Ok(())
}
