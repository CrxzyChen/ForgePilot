//! Whole-map writer admission and deferred topology intents; no mesh ownership.
use super::{navigation::NavigationSystem, physics::PhysicsSystem};
use crate::native_components::{
    ComponentKey, ComponentValidator, ResidentComponents, StorageError,
};
use ai_game_script_quickjs::rquickjs::{Ctx, Object, Value, function::Func};
use ai_game_script_quickjs::world_bindings::binding::{from_js, throw, to_js};
use serde::Deserialize;
use std::{cell::RefCell, collections::BTreeSet, rc::Rc};
#[derive(Clone, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(crate) struct RegionRequest {
    version: String,
    pub(crate) expected_revision: u64,
    pub(crate) changes: Vec<ai_game_navigation::RegionChange>,
}
fn error(code: &'static str) -> StorageError {
    StorageError {
        code,
        operation: None,
        key: None,
        detail: code.into(),
    }
}
pub(crate) fn bind<'js, V: ComponentValidator + 'static>(
    ctx: &Ctx<'js>,
    sdk: &Object<'js>,
    world: &Rc<RefCell<ResidentComponents<V>>>,
    navigation: &Rc<RefCell<NavigationSystem>>,
    physics: &Rc<RefCell<PhysicsSystem>>,
    writable: &Rc<BTreeSet<ComponentKey>>,
    namespace: Option<&str>,
) -> ai_game_script_quickjs::rquickjs::Result<()> {
    if !navigation.borrow().world.has_region_graph() {
        return Ok(());
    }
    let scope = world.borrow().scope_token().map_err(|e| throw(ctx, e))?;
    let target = Rc::clone(world);
    let nav = Rc::clone(navigation);
    let solver = Rc::clone(physics);
    let writes = Rc::clone(writable);
    let namespace = namespace.map(str::to_owned);
    sdk.prop(
        "updateNavigationRegions",
        Func::from(move |ctx: Ctx<'js>, input: Value<'js>| {
            target
                .borrow()
                .check_scope(scope)
                .map_err(|e| throw(&ctx, e))?;
            let value = from_js(&input, 0, &mut 0, &mut 0)?;
            if value
                .get("changes")
                .and_then(|v| v.as_array())
                .is_some_and(|changes| {
                    changes.iter().any(|c| {
                        c.get("position")
                            .and_then(|v| v.as_array())
                            .is_some_and(|p| {
                                p.iter().any(|x| {
                                    x.as_f64()
                                        .is_none_or(|n| !n.is_finite() || n.abs() > 100000.)
                                })
                            })
                    })
                })
            {
                return Err(throw(&ctx, error("SDK_NAVIGATION_REGION_REQUEST")));
            }
            let request: RegionRequest = serde_json::from_value(value)
                .map_err(|_| throw(&ctx, error("SDK_NAVIGATION_REGION_REQUEST")))?;
            target
                .borrow()
                .check_scope(scope)
                .map_err(|e| throw(&ctx, e))?;
            let mut nav = nav.borrow_mut();
            if request.version != "navigation-region-update/1"
                || request.expected_revision > 9_007_199_254_740_991
            {
                return Err(throw(&ctx, error("SDK_NAVIGATION_REGION_REQUEST")));
            }
            if request.changes.is_empty()
                || request.changes.len() > ai_game_navigation::MAX_REGION_CHANGES
            {
                return Err(throw(&ctx, error("NAV_REGION_CHANGE_LIMIT")));
            }
            if !nav.definition.agents.values().all(|a| {
                solver
                    .borrow()
                    .nav_authorized(&a.body, &writes, namespace.as_deref())
            }) {
                return Err(throw(&ctx, error("SDK_WRITE_DENIED")));
            }
            let mut combined = request.clone();
            if let Some(prior) = &nav.pending_regions {
                if prior.expected_revision != request.expected_revision {
                    return Err(throw(&ctx, error("NAV_REGION_REVISION")));
                }
                combined.changes = prior
                    .changes
                    .iter()
                    .cloned()
                    .chain(request.changes)
                    .collect();
            }
            nav.world
                .validate_region_changes(combined.expected_revision, &combined.changes)
                .map_err(|e| throw(&ctx, error(e.code)))?;
            nav.pending_regions = Some(combined);
            Ok(())
        }),
    )?;
    let target = Rc::clone(world);
    let nav = Rc::clone(navigation);
    sdk.prop(
        "readNavigationRegions",
        Func::from(move |ctx: Ctx<'js>| {
            target
                .borrow()
                .check_scope(scope)
                .map_err(|e| throw(&ctx, e))?;
            let value = nav
                .borrow()
                .world
                .read_regions()
                .map_err(|e| throw(&ctx, error(e.code)))?;
            to_js(&ctx, serde_json::to_value(value).expect("bounded summary"))
        }),
    )?;
    Ok(())
}
