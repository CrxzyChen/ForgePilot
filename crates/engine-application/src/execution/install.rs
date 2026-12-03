//! Live session boundary: capture, validate origin and install an admitted candidate.
use super::*;
use crate::persistence::candidate::{Completion, Job, PreparedReplacement, Source};
impl<C: ai_game_storage::Context> ExecutionOwner<C> {
    pub fn capture_replacement(
        &self,
        origin: crate::persistence::jobs::Origin,
        root: Option<&ai_game_storage::Root<C>>,
        game: &str,
        scene: Option<String>,
    ) -> Job<C::OwnedRoot> {
        let game_flow=origin.sdk.then(||self.pending_persistence_requests().into_iter().find(|r|r.id==origin.id).and_then(|r|r.game_flow)).flatten();
        Job {
            game_flow,
            origin,
            source: self.replacement_source(),
            root: root.map(ToOwned::to_owned),
            game: game.into(),
            scene,
        }
    }
    pub fn accept_replacement(
        &mut self,
        completion: Completion,
        failed_tick: bool,
    ) -> Result<crate::operations::Outcome, String> {
        let Completion {
            origin,
            source,
            scene,
            result,
            ..
        } = completion;
        if self.session_identity() != origin.session
            || self.committed_revision() != origin.revision
            || self.tick() != origin.tick
            || self.admitted.revision() != source.source_revision
            || self.source_scene_key != source.source_scene_key
        {
            return Err("NATIVE_REPLACEMENT_ORIGIN_CONFLICT".into());
        }
        if origin.sdk {
            if failed_tick {
                return Err("SDK_SESSION_FAILED".into());
            }
            let pending = self
                .pending_persistence_requests()
                .into_iter()
                .find(|r| r.id == origin.id)
                .ok_or("NATIVE_SAVE_REQUEST_UNKNOWN")?;
            use ai_game_runtime::native_execution::PersistenceOperation;
            if let Ok(PreparedReplacement::Candidate{game_flow,..})=&result {
                if game_flow!=&pending.game_flow{return Err("NATIVE_REPLACEMENT_REQUEST_CONFLICT".into());}
            }
            if pending.scene != scene
                || pending.slot != origin.slot
                || pending.operation
                    != if scene.is_some() {
                        PersistenceOperation::Scene
                    } else {
                        PersistenceOperation::Load
                    }
            {
                return Err("NATIVE_REPLACEMENT_REQUEST_CONFLICT".into());
            }
        }
        let old = self.session.id().to_owned();
        let result = result.and_then(|prepared| {
            self.install_replacement(prepared, origin.sdk.then_some(origin.id.as_str()))
        });
        let receipt = if origin.sdk {
            self.finish_sdk_persistence(&origin.session, &origin.id, &origin.slot, scene, result)?
        } else {
            match result {
                Ok(receipt) => receipt,
                Err(error) => origin.result(Err(error)),
            }
        };
        let replaced = self.session.id() != old;
        Ok(crate::operations::Outcome {
            receipt,
            replaced,
            recovered: replaced && !origin.sdk,
        })
    }
    pub fn replacement_source(&self) -> Source {
        Source {
            admitted: self.admitted.clone(),
            source_revision: self.admitted.revision().to_owned(),
            source_scene_key: self.source_scene_key.clone(),
            tick: self.tick(),
        }
    }
    pub fn install_replacement(
        &mut self,
        prepared: PreparedReplacement,
        sdk_request: Option<&str>,
    ) -> Result<Value, String> {
        if self.selected_network() {return Err("NETWORK_ONLINE_PERSISTENCE".into());}
        let PreparedReplacement::Candidate {
            prepared,
            checkpoint,
            history,
            key,
            mut receipt,
            scene_switch,
            game_flow,
            progress_upgrade,
        } = prepared
        else {
            let PreparedReplacement::Receipt(receipt) = prepared else {
                unreachable!()
            };
            return Ok(receipt);
        };
        crate::observation::restore::mark("owner-origin-admission");
        if progress_upgrade.is_some() && (checkpoint.is_some() || game_flow.is_some() || history.is_some() || scene_switch) {
            return Err("NATIVE_SAVE_MIGRATION_TARGET".into());
        }
        let mut candidate = Self::open_prepared_from_session(prepared, checkpoint, Some(self))?;
        if let Some(upgrade)=progress_upgrade {
            receipt["saveEvolution"]=upgrade.install(&candidate.admitted,key.clone(),&mut candidate.session)?;
        }
        if let Some(transfer)=&game_flow {
            candidate.session.install_game_flow_transfer(transfer).map_err(diagnostic)?;
            receipt["gameFlow"]=json!({"version":transfer.version,"schema":transfer.schema,"mode":transfer.mode});
        }
        if self.cancellation_handle().is_cancelled() {
            return Err("SDK_EXECUTION_CANCELLED".into());
        }
        if let Some(history) = history {
            let tick = candidate.tick();
            candidate.visual.install_detached_history(history?, tick)?;
            if self.cancellation_handle().is_cancelled() {
                return Err("SDK_EXECUTION_CANCELLED".into());
            }
            crate::observation::restore::mark("owner-detached-history-install");
        }
        candidate.source_scene_key = key;
        let origin = self.session.id().to_owned();
        let cancelled: Vec<_> = self.pending_persistence_requests().into_iter().filter(|r| Some(r.id.as_str()) != sdk_request).map(|r| {
            let mut receipt = json!({"requestId":r.id,"originSession":origin,"status":"failed","code":"NATIVE_SAVE_SCENE_REPLACED"});
            if let Some(scene) = r.scene { receipt["scene"] = json!(scene); } else { receipt["slot"] = json!(r.slot); }
            receipt
        }).collect();
        candidate.persistence_receipts = std::mem::take(&mut self.persistence_receipts);
        for cancelled in &cancelled {
            candidate.persistence_receipts.record(&origin, cancelled);
        }
        crate::observation::restore::mark("owner-reliable-cancellation");
        *self = candidate;
        crate::observation::restore::mark("owner-old-session-retirement");
        if scene_switch || !cancelled.is_empty() {
            receipt["cancelled"] = json!(cancelled);
        }
        receipt
            .as_object_mut()
            .expect("store receipt object")
            .remove("data");
        receipt
            .as_object_mut()
            .expect("store receipt object")
            .remove("dataVersion");
        receipt["tick"] = json!(self.tick());
        Ok(receipt)
    }
}

impl<C: ai_game_storage::Context> ExecutionOwner<C> {
    pub fn active_source(&self) -> (std::sync::Arc<Value>, std::sync::Arc<Value>) {
        self.admitted.active_source()
    }
    pub fn input_declarations(&self) -> Value {
        json!(self.session.input_declarations())
    }
    pub fn replace_scene(&mut self, id: &str, request_id: &str) -> Result<Value, String> {
        let source = self.replacement_source();
        let transfer=self.pending_persistence_requests().into_iter().find(|r|r.id==request_id).and_then(|r|r.game_flow);
        let prepared = source.scene(id, request_id, transfer.as_ref())?;
        self.install_replacement(prepared, Some(request_id))
    }
}

impl<C: ai_game_storage::Context> ExecutionOwner<C> {
    pub fn source_address(&self) -> Result<Value, String> {
        self.source_address_bounded(usize::MAX)
    }
    pub fn source_address_bounded(&self, max_charge: usize) -> Result<Value, String> {
        self.admitted
            .index()
            .ok_or("NATIVE_SCENE_SOURCE_UNAVAILABLE")?
            .address(
                self.source_scene_key.as_deref(),
                &self.scene_id,
                self.admitted.revision(),
                max_charge,
            )
    }
}
