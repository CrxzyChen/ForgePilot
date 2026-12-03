//! Host delivery selection, before opening devices or constructing the Runtime.
use serde_json::Value;
pub(crate) fn admit(native:&Value,mobile:bool)->Result<(),String>{
    if mobile && (native["program"].get("game_pause").is_some()
        || native["scene_catalog"].as_object().is_some_and(|entries|entries.values().any(|entry|entry["native"]["program"].get("game_pause").is_some()))) {
        return Err("MOBILE_GAME_PAUSE_UNSUPPORTED".into());
    }
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn mobile_game_pause_rejects_entry_and_inactive_scene_before_devices(){
        for native in [json!({"program":{"game_pause":{"version":"native-game-pause/1"}}}),json!({"program":{},"scene_catalog":{"scene:other":{"native":{"program":{"game_pause":{}}}}}})] {
            assert_eq!(admit(&native,true).unwrap_err(),"MOBILE_GAME_PAUSE_UNSUPPORTED");
            assert!(admit(&native,false).is_ok());
        }
        assert!(admit(&json!({"program":{},"scene_catalog":{}}),true).is_ok());
    }
}
