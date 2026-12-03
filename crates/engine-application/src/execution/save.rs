//! Explicit embedded-Player persistence. Game SDK requests are routed separately.
use super::ExecutionOwner;
use crate::execution_error::diagnostic;
use crate::persistence::capture::CapturedSave;
use serde_json::{Value, json};
impl<C: ai_game_storage::Context> ExecutionOwner<C> {
    /// Root and game identity come from the owning application, never gameplay.
    #[allow(dead_code)] // Host API; game SDK/window routing is not yet installed.
    pub fn save_persistent(
        &self,
        root: &ai_game_storage::Root<C>,
        game: &str,
        slot: &str,
        request_id: &str,
    ) -> Result<Value, String> {
        self.save_with_completion(root, game, slot, request_id, None)
    }
    pub fn save_with_completion(
        &self,
        root: &ai_game_storage::Root<C>,
        game: &str,
        slot: &str,
        request_id: &str,
        completion: Option<ai_game_runtime::native_execution::PersistenceInput>,
    ) -> Result<Value, String> {
        let mut profile = crate::observation::save::Scope::start(request_id, self.tick());
        let saved = self.capture_save(completion)?;
        if saved.history.is_none() {
            return Err("NATIVE_SAVE_VISUAL_OWNER_REQUIRED".into());
        }
        let receipt = saved.write::<C>(root, game, slot, request_id)?;
        profile.complete(receipt["status"] == "saved");
        Ok(receipt)
    }
    pub fn capture_save(
        &self,
        completion: Option<ai_game_runtime::native_execution::PersistenceInput>,
    ) -> Result<CapturedSave, String> {
        if self.selected_network() {return Err("NETWORK_ONLINE_PERSISTENCE".into());}
        use crate::observation::save::{Stage, mark};
        mark(Stage::Capture);
        let checkpoint = self.session.capture_save(completion).map_err(diagnostic)?;
        let evolution=self.admitted.save_evolution().map(|admission| {
            admission.capture(admission.identity(self.admitted.revision(),&self.scene_id,self.source_scene_key.clone()),checkpoint.game_progress().ok_or("NATIVE_SAVE_EVOLUTION_SCHEMA")?)
        }).transpose()?;
        Ok(CapturedSave {
            evolution,
            tick: self.tick(),
            source_revision: self.admitted.revision().to_owned(),
            scene_id: self.scene_id.clone(),
            scene_key: self.source_scene_key.clone(),
            checkpoint,
            has_catalog: self.admitted.catalog().is_some(),
            history: self.visual.capture_local_detached_history(self.tick())?,
        })
    }

    /// Candidate VM and presentation are fully constructed before live state changes.
    #[allow(dead_code)] // Host API; game SDK/window routing is not yet installed.
    pub fn load_persistent(
        &mut self,
        root: &ai_game_storage::Root<C>,
        game: &str,
        slot: &str,
        request_id: &str,
        program: &Value,
        scene: &Value,
    ) -> Result<Value, String> {
        self.load_with_origin(root, game, slot, request_id, program, scene, None)
    }
    pub fn load_with_origin(
        &mut self,
        root: &ai_game_storage::Root<C>,
        game: &str,
        slot: &str,
        request_id: &str,
        program: &Value,
        scene: &Value,
        sdk_request: Option<&str>,
    ) -> Result<Value, String> {
        if self.selected_network() {return Err("NETWORK_ONLINE_PERSISTENCE".into());}
        let source = self.replacement_source();
        let prepared = source.load::<C>(root, game, slot, request_id, program, scene)?;
        self.install_replacement(prepared, sdk_request)
    }
}
