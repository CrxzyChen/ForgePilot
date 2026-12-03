//! Cold clip metadata and committed clock projection, with no device ownership.
use ai_game_audio::state::{Clip, Voice};
use ai_game_runtime::native_execution::game_pause::Clock;
use serde_json::Value;
use std::collections::{BTreeMap,BTreeSet};
#[derive(Default)]
pub(super) struct Mapping {
    pub time: Option<(u64, Clock)>,
    control:BTreeSet<String>,
    clips: BTreeMap<String, Clip>,
}

#[cfg(test)]
mod composition_tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn pause_composition_audio_keeps_control_cursor_and_reanchors_only_gameplay() {
        let raw:Value=serde_json::from_str(include_str!("../../../../fixtures/engine/runtime/audio-control-source.json")).unwrap();
        let source=json!({"version":"native-game-pause/2","owner":"game:menu","systems":{"game:menu":"control","game:play":"gameplay"},"actions":{},"events":{},"outputs":{"animations":{},"audio":{"voice:a":"gameplay","voice:menu":"control"}}});
        let mut map=Mapping::new(Some(&raw["audio"]),Some((100,Clock{paused:true,gameplay_tick:2,route_revision:2,..Default::default()}))).unwrap();
        map.select_domains(Some(&source)).unwrap();
        let mut original=raw["components"][0][1]["value"].clone();original["playing"]=json!(true);original["loop"]=json!(true);
        let mut game=json!({"state":original});let mut menu=game.clone();menu["state"]["voiceId"]=json!("voice:menu");menu["state"]["anchorTick"]=json!(90);let before=menu.clone();
        map.voice(&mut game).unwrap();map.voice(&mut menu).unwrap();assert_eq!(menu,before);assert_eq!(game["state"]["anchorTick"],100);assert_eq!(game["state"]["positionUnits"],16000);assert_eq!(game["state"]["playing"],false);
        map.time=Some((101,Clock{paused:false,gameplay_tick:2,route_revision:3,..Default::default()}));let mut game=json!({"state":original});map.voice(&mut game).unwrap();assert_eq!(game["state"]["positionUnits"],16000);assert_eq!(game["state"]["playing"],true);
    }
}
impl Mapping {
    pub fn new(source: Option<&Value>, time: Option<(u64, Clock)>) -> Result<Self, String> {
        let mut result = Self { time, ..Self::default() };
        if time.is_some() {
            for raw in source.and_then(|s| s["clips"].as_array()).into_iter().flatten() {
                let clip = Clip { id: raw["id"].as_str().ok_or("NATIVE_GAME_PAUSE_AUDIO_SOURCE")?.into(),
                    sample_rate: raw["sample_rate"].as_u64().and_then(|v|u32::try_from(v).ok()).ok_or("NATIVE_GAME_PAUSE_AUDIO_SOURCE")?,
                    frames: raw["frames"].as_u64().ok_or("NATIVE_GAME_PAUSE_AUDIO_SOURCE")? };
                result.clips.insert(clip.id.clone(), clip);
            }
        }
        Ok(result)
    }
    pub fn select_domains(&mut self, source:Option<&Value>)->Result<(),String>{
        if let Some(value)=source {
            let source:ai_game_runtime::native_execution::game_pause::Source=serde_json::from_value(value.clone()).map_err(|e|e.to_string())?;
            self.control=source.outputs.into_iter().flat_map(|o|o.audio).filter_map(|(id,d)|(d==ai_game_runtime::native_execution::game_pause::Domain::Control).then_some(id)).collect();
        }Ok(())
    }
    pub fn voice(&self, row: &mut Value) -> Result<(), String> {
        if let Some((tick, clock)) = self.time {
            if !row["state"].is_null() {
                let voice: Voice = serde_json::from_value(row["state"].clone()).map_err(|e|e.to_string())?;
                if self.control.contains(&voice.voice_id){return Ok(());}
                let clip = self.clips.get(&voice.clip_id).ok_or("NATIVE_GAME_PAUSE_AUDIO_SOURCE")?;
                row["state"] = serde_json::to_value(voice.reanchor(clip, clock.gameplay_tick, tick, clock.paused)?).map_err(|e|e.to_string())?;
            }
        }
        Ok(())
    }
}
