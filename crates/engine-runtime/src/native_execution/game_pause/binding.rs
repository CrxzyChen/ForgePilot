use super::*;
use crate::native_components::ResidentComponents;
use super::super::state::TickState;
use ai_game_script_quickjs::rquickjs::{Ctx,Object,function::Func};
use ai_game_script_quickjs::world_bindings::binding::{throw,to_js};
use std::cell::RefCell;

pub(in crate::native_execution) fn bind<'js,V:ComponentValidator+'static>(ctx:&Ctx<'js>,sdk:&Object<'js>,world:&Rc<RefCell<ResidentComponents<V>>>,state:&Rc<RefCell<TickState>>,system:&str)->ai_game_script_quickjs::rquickjs::Result<()> {
    if state.borrow().game_pause.is_none(){return Ok(());}
    let scope=world.borrow().scope_token().map_err(|e|throw(ctx,e))?;
    let owner=world.clone();let data=state.clone();
    sdk.prop("getGamePause",Func::from(move |ctx:Ctx<'js>|{
        owner.borrow().check_scope(scope).map_err(|e|throw(&ctx,e))?;
        let clock=data.borrow().game_pause.as_ref().unwrap().clock;
        to_js(&ctx,serde_json::json!({"version":clock.version,"paused":clock.paused,"gameplayTick":clock.gameplay_tick,"routeRevision":clock.route_revision}))
    }))?;
    let owner=world.clone();let data=state.clone();let system=system.to_owned();
    sdk.prop("setGamePaused",Func::from(move |ctx:Ctx<'js>,paused:bool|{
        owner.borrow().check_scope(scope).map_err(|e|throw(&ctx,e))?;
        let mut state=data.borrow_mut();let p=state.game_pause.as_mut().unwrap();
        if p.source.owner!=system{return Err(throw(&ctx,error("SDK_GAME_PAUSE_PERMISSION")));}
        if p.request.is_some_and(|old|old!=paused){return Err(throw(&ctx,error("SDK_GAME_PAUSE_BUSY")));}
        p.request=Some(paused);Ok(())
    }))?;
    Ok(())
}
