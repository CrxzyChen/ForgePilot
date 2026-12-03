use ai_game_runtime::persistence::{EncodedSave, SaveCapture};
use serde_json::{Value, json};
// Owned runtime DTOs only; consuming serialization drops the snapshot before IO.
pub struct CapturedSave {
    pub evolution: Option<super::evolution::Snapshot>,
    pub tick: u64,
    pub source_revision: String,
    pub scene_id: String,
    pub scene_key: Option<String>,
    pub checkpoint: SaveCapture,
    pub has_catalog: bool,
    // None means the ordered preparation owner must still attach its frontier.
    // Some(empty) is an actual capture, and retains the original save version.
    pub history: Option<ai_game_presentation::projection::detached_history::History>,
}
impl CapturedSave {
    pub fn write<C: ai_game_storage::Context>(
        self,
        root: &ai_game_storage::Root<C>,
        game: &str,
        slot: &str,
        id: &str,
    ) -> Result<Value, String> {
        let tick = self.tick;
        let request = self.into_request(slot, id)?;
        let mut receipt =
            ai_game_storage::container::execute::<C>(Some(root), game, &[request])?.remove(0);
        receipt["tick"] = json!(tick);
        Ok(receipt)
    }
    fn into_request(self, slot: &str, id: &str) -> Result<Value, String> {
        let history = self.history.ok_or("NATIVE_SAVE_VISUAL_OWNER_REQUIRED")?;
        history.validate()?;
        if history.capture_tick() != self.tick {
            return Err("NATIVE_SAVE_VISUAL_TICK_CONFLICT".into());
        }
        crate::observation::save::mark(crate::observation::save::Stage::CheckpointEncoding);
        let (version,data)=runtime_data(self.checkpoint.encode().map_err(super::diagnostic)?,self.source_revision,self.scene_id,self.scene_key,self.has_catalog)?;
        let (version, data) = if history.is_empty() {
            (version, data)
        } else {
            (
                6,
                json!({"version":"native-player-save/6", "runtimeSave":data, "visualEffects":history}),
            )
        };
        let (version,data)=if let Some(compatibility)=self.evolution {
            (7,serde_json::to_value(super::evolution::Envelope{version:"native-player-save/7".into(),runtime_version:version,runtime_save:data,compatibility}).map_err(|_|"NATIVE_SAVE_FORMAT")?)
        }else{(version,data)};
        let request = json!({"requestId":id,"operation":"write","slot":slot,"tick":self.tick,"dataVersion":version,"data":data});
        Ok(request)
    }
}

pub(super) fn runtime_data(encoded:EncodedSave,source_revision:String,scene_id:String,scene_key:Option<String>,has_catalog:bool)->Result<(u64,Value),String>{
        let (version, mut data) = match encoded {
            EncodedSave::Physics(transfer) => {
                let version = if transfer.is_partitioned() { 5 } else { 4 };
                (
                    version,
                    json!({"version":format!("native-player-save/{version}"),
                    "sourceRevision":source_revision,"sceneId":scene_id,"sceneKey":scene_key,
                    "physicsCheckpoint":transfer}),
                )
            }
            EncodedSave::Components {
                checkpoint_json: checkpoint,
                persistence,
            } => {
                let version = if has_catalog {
                    3
                } else if persistence {
                    2
                } else {
                    1
                };
                (
                    version,
                    json!({"version":format!("native-player-save/{version}"),"sourceRevision":source_revision,
                    "sceneId":scene_id,"checkpointJson":checkpoint}),
                )
            }
        };
        if version == 3 {
            data["sceneKey"] = json!(scene_key);
        }
    Ok((version,data))
}
