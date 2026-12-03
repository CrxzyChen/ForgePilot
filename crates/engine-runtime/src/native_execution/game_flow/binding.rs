use super::*;
use crate::native_components::ResidentComponents;
use ai_game_script_quickjs::rquickjs::{Ctx, Object, Value as JsValue, function::Func};
use ai_game_script_quickjs::world_bindings::binding::{from_js, throw, to_js};
use std::{cell::RefCell, rc::Rc};

pub(in crate::native_execution) fn bind<'js, V: ComponentValidator + 'static>(
    ctx: &Ctx<'js>,
    sdk: &Object<'js>,
    world: &Rc<RefCell<ResidentComponents<V>>>,
    state: &Rc<RefCell<super::super::state::TickState>>,
    system: &str,
) -> ai_game_script_quickjs::rquickjs::Result<()> {
    if state
        .borrow()
        .persistence
        .as_ref()
        .is_none_or(|p| p.game_flow.is_none())
    {
        return Ok(());
    }
    let scope = world.borrow().scope_token().map_err(|e| throw(ctx, e))?;
    let owner = world.clone();
    let data = state.clone();
    let id = system.to_owned();
    sdk.prop(
        "getGameState",
        Func::from(move |ctx: Ctx<'js>| {
            owner
                .borrow()
                .check_scope(scope)
                .map_err(|e| throw(&ctx, e))?;
            let state = data.borrow();
            let flow = state
                .persistence
                .as_ref()
                .unwrap()
                .game_flow
                .as_ref()
                .unwrap();
            if flow.definition.system != id {
                return Err(throw(&ctx, error("SDK_GAME_FLOW_PERMISSION")));
            }
            to_js(
                &ctx,
                serde_json::to_value(&flow.values).expect("bounded progress"),
            )
        }),
    )?;
    let owner = world.clone();
    let data = state.clone();
    let id = system.to_owned();
    sdk.prop(
        "setGameState",
        Func::from(move |ctx: Ctx<'js>, value: JsValue<'js>| {
            owner
                .borrow()
                .check_scope(scope)
                .map_err(|e| throw(&ctx, e))?;
            let structured = data
                .borrow()
                .persistence
                .as_ref()
                .unwrap()
                .game_flow
                .as_ref()
                .unwrap()
                .definition
                .version
                == Version::V2;
            let converted = if structured {
                super::convert::from_js(&value)?
            } else {
                from_js(&value, 0, &mut 0, &mut 0)?
            };
            let values: BTreeMap<String, Value> = serde_json::from_value(converted)
                .map_err(|_| throw(&ctx, error("SDK_GAME_FLOW_SCHEMA")))?;
            owner
                .borrow()
                .check_scope(scope)
                .map_err(|e| throw(&ctx, e))?;
            let mut state = data.borrow_mut();
            let flow = state
                .persistence
                .as_ref()
                .unwrap()
                .game_flow
                .as_ref()
                .unwrap();
            if flow.definition.system != id {
                return Err(throw(&ctx, error("SDK_GAME_FLOW_PERMISSION")));
            }
            flow.definition
                .validate_values(&values)
                .map_err(|e| throw(&ctx, e))?;
            state
                .persistence_mut()
                .map_err(|e| throw(&ctx, e))?
                .game_flow
                .as_mut()
                .unwrap()
                .values = values;
            Ok(())
        }),
    )?;
    let owner = world.clone();
    let data = state.clone();
    let id = system.to_owned();
    sdk.prop(
        "requestGameFlow",
        Func::from(move |ctx: Ctx<'js>, scene: String, mode: String| {
            owner
                .borrow()
                .check_scope(scope)
                .map_err(|e| throw(&ctx, e))?;
            let mode: Mode = serde_json::from_value(Value::String(mode))
                .map_err(|_| throw(&ctx, error("SDK_GAME_FLOW_MODE")))?;
            let mut state = data.borrow_mut();
            if state.network.is_some() {
                return Err(throw(&ctx, error("NETWORK_ONLINE_PERSISTENCE")));
            }
            let mailbox = state.persistence.as_ref().unwrap();
            let flow = mailbox.game_flow.as_ref().unwrap();
            if flow.definition.system != id {
                return Err(throw(&ctx, error("SDK_GAME_FLOW_PERMISSION")));
            }
            let transfer = flow.transfer(mode).map_err(|e| throw(&ctx, e))?;
            mailbox
                .validate_request(&scene, super::super::PersistenceOperation::Scene)
                .map_err(|e| throw(&ctx, e))?;
            let mailbox = state.persistence_mut().map_err(|e| throw(&ctx, e))?;
            let request = mailbox
                .request(&id, scene, super::super::PersistenceOperation::Scene)
                .map_err(|e| throw(&ctx, e))?;
            mailbox.requests.last_mut().unwrap().game_flow = Some(transfer);
            Ok(request)
        }),
    )?;
    Ok(())
}
