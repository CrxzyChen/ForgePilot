//! Thin trusted Host adapter. Application owns migration; Platform supplies files.
use serde::Deserialize;
use serde_json::{Value, json};
use std::io::Read;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Request {version:String,native:Value,scene:Value,root:std::path::PathBuf,game:String,slot:String}
pub(super) fn run() -> Result<(), String> {
    let mut bytes=Vec::new();
    std::io::stdin().lock().take(256*1024*1024+1).read_to_end(&mut bytes).map_err(|e|e.to_string())?;
    let result=(||{
        if bytes.len()>256*1024*1024{return Err("SCRIPT_DEBUG_LOAD_CAPACITY".to_owned());}
        let r:Request=serde_json::from_slice(&bytes).map_err(|_|"SCRIPT_DEBUG_LOAD_REQUEST")?;
        ai_game_application::persistence::evolution::debug_progress::prepare_selected::<crate::persistence::Context>(&r.native,&r.scene,&r.root,&r.game,&r.slot,&r.version)
    })();
    let reply=match result{Ok(candidate)=>json!({"ok":true,"candidate":candidate}),Err(error)=>json!({"ok":false,"error":error})};
    println!("{}",serde_json::to_string(&reply).map_err(|e|e.to_string())?);
    Ok(())
}
