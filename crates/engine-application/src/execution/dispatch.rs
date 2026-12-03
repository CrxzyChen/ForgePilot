//! Execute committed SDK intents on the Player owner thread, outside guest Tick.
use super::ExecutionOwner;
use crate::execution_error::diagnostic;
use ai_game_runtime::native_execution::{
    PersistenceInput, PersistenceOperation, PersistenceOutcome, PersistenceRequest,
};
use serde_json::{Value, json};

impl<C: ai_game_storage::Context> ExecutionOwner<C> {
    pub fn session_identity(&self) -> &str {
        self.session.id()
    }
    pub fn pending_persistence_requests(&self) -> Vec<PersistenceRequest> {
        self.session.pending_persistence_requests()
    }
    pub fn take_persistence_trace(&mut self) -> Vec<PersistenceInput> {
        self.session.take_persistence_trace()
    }
    pub fn dispatch_persistence(
        &mut self,
        root: Option<&ai_game_storage::Root<C>>,
        game: &str,
        session: &str,
        id: &str,
        program: &Value,
        scene: &Value,
    ) -> Result<Value, String> {
        if let Some(receipt) = self.persistence_receipts.find(session, id) {
            return Ok(receipt);
        }
        if session != self.session.id() {
            return Err("NATIVE_SAVE_SESSION_CONFLICT".into());
        }
        let request = self
            .pending_persistence_requests()
            .into_iter()
            .find(|r| r.id == id)
            .ok_or("NATIVE_SAVE_REQUEST_UNKNOWN")?;
        let success = PersistenceInput {
            id: id.into(),
            outcome: PersistenceOutcome::Saved { tick: self.tick() },
        };
        let result = if request.operation == PersistenceOperation::Scene {
            self.replace_scene(
                request
                    .scene
                    .as_deref()
                    .ok_or("NATIVE_SCENE_REQUEST_INVALID")?,
                id,
            )
        } else {
            root.ok_or_else(|| "NATIVE_SAVE_NOT_CONFIGURED".to_owned())
                .and_then(|root| match request.operation {
                    PersistenceOperation::Scene => Err("NATIVE_SCENE_DISPATCH_UNSUPPORTED".into()),
                    PersistenceOperation::Save => {
                        self.save_with_completion(root, game, &request.slot, id, Some(success))
                    }
                    PersistenceOperation::Load => self.load_with_origin(
                        root,
                        game,
                        &request.slot,
                        id,
                        program,
                        scene,
                        Some(id),
                    ),
                })
        };
        self.finish_sdk_persistence(session, id, &request.slot, request.scene, result)
    }
    pub fn finish_sdk_persistence(
        &mut self,
        session: &str,
        id: &str,
        slot: &str,
        scene: Option<String>,
        result: Result<Value, String>,
    ) -> Result<Value, String> {
        let mut receipt = result.unwrap_or_else(|message| {
            let parsed: Value = serde_json::from_str(&message).unwrap_or_else(|_|json!({"code":message}));
            json!({"requestId":id,"slot":slot,"status":"failed","code":parsed["code"].as_str().unwrap_or("NATIVE_SAVE_FAILED"),"message":message})
        });
        receipt["originSession"] = json!(session);
        if let Some(scene) = scene {
            receipt
                .as_object_mut()
                .expect("receipt object")
                .remove("slot");
            receipt["scene"] = json!(scene);
        }
        if receipt["status"] != "loaded" && receipt["status"] != "switched" {
            let outcome = match receipt["status"].as_str() {
                Some("saved") => PersistenceOutcome::Saved { tick: self.tick() },
                Some("missing") => PersistenceOutcome::Missing,
                _ => PersistenceOutcome::Failed {
                    code: receipt["code"]
                        .as_str()
                        .filter(|code| {
                            !code.is_empty()
                                && code.len() <= 64
                                && code.bytes().all(|c| {
                                    c.is_ascii_uppercase() || c.is_ascii_digit() || c == b'_'
                                })
                        })
                        .unwrap_or("NATIVE_SAVE_FAILED")
                        .into(),
                },
            };
            let input = PersistenceInput {
                id: id.into(),
                outcome,
            };
            self.session
                .accept_persistence_input(session, input)
                .map_err(diagnostic)?;
        }
        self.persistence_receipts.record(session, &receipt);
        Ok(receipt)
    }
}
