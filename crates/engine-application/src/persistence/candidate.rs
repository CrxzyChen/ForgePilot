//! Detached storage/source preparation. Live VM/world creation stays on its owner.
use crate::{execution_error::diagnostic, source as preparation};
use ai_game_runtime::persistence::RestorePoint;
use serde_json::{Value, json};
use std::path::PathBuf;
mod evolution;
#[derive(Default)]
pub struct Measurements {
    read: u128,
    source: u128,
    checkpoint: u128,
    program: u128,
    background: u128,
}
impl Measurements {
    fn report(&self) -> Value {
        json!({"readNs":self.read,"sourceAdmissionNs":self.source,"checkpointDecodeNs":self.checkpoint,
        "programAdmissionNs":self.program,"backgroundNs":self.background})
    }
}

#[derive(Clone)]
pub struct Source {
    pub admitted: preparation::AdmittedSource,
    pub source_revision: String,
    pub source_scene_key: Option<String>,
    pub tick: u64,
}
pub enum PreparedReplacement {
    Receipt(Value),
    Candidate {
        progress_upgrade: Option<super::evolution::Upgrade>,
        prepared: preparation::PreparedSource,
        checkpoint: Option<RestorePoint>,
        // Defer visual admission failures until the original Runtime restore
        // has succeeded, retaining its revision/schema/solver error ordering.
        history:
            Option<Result<ai_game_presentation::projection::detached_history::History, String>>,
        key: Option<String>,
        receipt: Value,
        scene_switch: bool,
        game_flow: Option<ai_game_runtime::native_execution::game_flow::Transfer>,
    },
}
pub struct Job<R = PathBuf> {
    pub game_flow: Option<ai_game_runtime::native_execution::game_flow::Transfer>,
    pub origin: crate::persistence::jobs::Origin,
    pub source: Source,
    pub root: Option<R>,
    pub game: String,
    pub scene: Option<String>,
}
pub struct Completion {
    pub origin: crate::persistence::jobs::Origin,
    pub source: Source,
    pub scene: Option<String>,
    pub result: Result<PreparedReplacement, String>,
    pub measurements: Measurements,
}
impl<R> Job<R> {
    pub fn run<C: ai_game_storage::Context<OwnedRoot = R>>(
        self,
        options: &crate::persistence::jobs::Options,
    ) -> Completion {
        #[cfg(any(test, feature = "inspection"))]
        if let Some(hook) = &options.hook {
            hook(&self.origin, crate::persistence::jobs::Point::BeforeRead);
        }
        let _ = options;
        let _profile = crate::observation::restore::Scope::start(
            &self.origin.id,
            self.source.tick,
            "background",
        );
        let started = std::time::Instant::now();
        let mut measurements = Measurements::default();
        let result = if let Some(scene) = &self.scene {
            let result = self.source.scene(scene, &self.origin.id, self.game_flow.as_ref());
            measurements.program = started.elapsed().as_nanos();
            result
        } else {
            self.root
                .as_ref()
                .ok_or_else(|| "NATIVE_SAVE_NOT_CONFIGURED".to_owned())
                .and_then(|root| {
                    self.source.load_measured::<C>(
                        ai_game_storage::as_root::<C>(root),
                        &self.game,
                        &self.origin.slot,
                        &self.origin.id,
                        None,
                        &mut measurements,
                    )
                })
        };
        measurements.background = started.elapsed().as_nanos();
        #[cfg(any(test, feature = "inspection"))]
        if let Some(hook) = &options.hook {
            hook(&self.origin, crate::persistence::jobs::Point::AfterRead);
        }
        Completion {
            origin: self.origin,
            source: self.source,
            scene: self.scene,
            result,
            measurements,
        }
    }
    pub fn failed(&self, error: String) -> Completion {
        Completion {
            origin: self.origin.clone(),
            source: self.source.clone(),
            scene: self.scene.clone(),
            result: Err(error),
            measurements: Measurements::default(),
        }
    }
}
impl Completion {
    pub fn measurements(&self) -> Value {
        self.measurements.report()
    }
    pub fn fail(&mut self, error: String) {
        self.result = Err(error);
    }
    pub fn outcome(&self) -> Value {
        let result = match &self.result {
            Ok(PreparedReplacement::Receipt(receipt)) => Ok(receipt.clone()),
            Ok(PreparedReplacement::Candidate { receipt, .. }) => {
                let mut receipt = receipt.clone();
                receipt["status"] = json!("prepared");
                Ok(receipt)
            }
            Err(error) => Err(error.clone()),
        };
        let mut receipt = self.origin.result(result);
        if let Some(scene) = &self.scene {
            receipt
                .as_object_mut()
                .expect("replacement receipt")
                .remove("slot");
            receipt["scene"] = json!(scene);
        }
        receipt
    }
}
impl Source {
    pub fn load<C: ai_game_storage::Context>(
        &self,
        root: &ai_game_storage::Root<C>,
        game: &str,
        slot: &str,
        request_id: &str,
        program: &Value,
        scene: &Value,
    ) -> Result<PreparedReplacement, String> {
        self.load_measured::<C>(
            root,
            game,
            slot,
            request_id,
            Some((program, scene)),
            &mut Measurements::default(),
        )
    }
    fn load_measured<C: ai_game_storage::Context>(
        &self,
        root: &ai_game_storage::Root<C>,
        game: &str,
        slot: &str,
        request_id: &str,
        external: Option<(&Value, &Value)>,
        measurements: &mut Measurements,
    ) -> Result<PreparedReplacement, String> {
        let phase = std::time::Instant::now();
        let request =
            json!({"requestId":request_id,"operation":"read","slot":slot,"tick":self.tick});
        let mut receipt =
            ai_game_storage::container::execute::<C>(Some(root), game, &[request])?.remove(0);
        crate::observation::restore::mark("read-and-validate-file");
        measurements.read = phase.elapsed().as_nanos();
        let phase = std::time::Instant::now();
        if receipt["status"] != "loaded" {
            return Ok(PreparedReplacement::Receipt(receipt));
        }
        if receipt["dataVersion"]==9 {return self.load_evolved(super::evolution::debug_world::unwrap(receipt)?,external,measurements);}
        if receipt["dataVersion"]==8 {return self.load_progress_saved(receipt,external);}
        if receipt["dataVersion"]==7 {
            return self.load_evolved(receipt,external,measurements);
        }
        self.load_runtime_receipt(receipt,external,measurements,phase)
    }
    fn load_runtime_receipt(&self, mut receipt:Value, external:Option<(&Value,&Value)>, measurements:&mut Measurements, phase:std::time::Instant)->Result<PreparedReplacement,String> {
        let (version, mut data, history) =
            unwrap_runtime_save(receipt["dataVersion"].as_u64(), receipt["data"].take())?;
        let fields = data.as_object().ok_or("NATIVE_SAVE_FORMAT")?;
        if fields.len() != if version >= 3 { 5 } else { 4 }
            || ![
                "version",
                "sourceRevision",
                "sceneId",
                if version >= 4 {
                    "physicsCheckpoint"
                } else {
                    "checkpointJson"
                },
            ]
            .iter()
            .all(|key| fields.contains_key(*key))
        {
            return Err("NATIVE_SAVE_FORMAT".into());
        }
        crate::observation::restore::mark("save-envelope");
        // Only the captured, non-serializable source token bypasses repeated source
        // normalization. Raw external source arguments always cross admission again.
        let admitted = match external {
            Some((program, scene)) => preparation::admit_source_with_capabilities(
                program,
                scene,
                self.admitted.catalog().cloned(),
                self.admitted.index().cloned(),
                self.admitted.capability_profile().cloned(),
            )?,
            None => {
                let admitted = self.admitted.clone();
                crate::observation::restore::mark("program-retained-source");
                admitted
            }
        };
        if admitted.revision() != self.source_revision {
            return Err("NATIVE_SAVE_REVISION_CONFLICT".into());
        }
        let scene_key = if version >= 3 {
            match fields.get("sceneKey") {
                Some(Value::Null) => None,
                Some(Value::String(id)) => Some(id.clone()),
                _ => return Err("NATIVE_SAVE_FORMAT".into()),
            }
        } else {
            self.source_scene_key.clone()
        };
        if version >= 4 && self.admitted.catalog().is_none() && scene_key != self.source_scene_key {
            return Err("NATIVE_SAVE_SCENE_UNAVAILABLE".into());
        }
        // Reuse the exact source just admitted when restoring the active scene.
        // A different saved scene is admitted against the retained catalog/index.
        let target = if (version == 3 || (version >= 4 && self.admitted.catalog().is_some()))
            && scene_key != self.source_scene_key
        {
            let target = self
                .admitted
                .catalog()
                .ok_or("NATIVE_SAVE_SCENE_UNAVAILABLE")?
                .saved_source(scene_key.as_deref())?;
            preparation::admit_source_with_capabilities(
                &target.native,
                &target.scene,
                self.admitted.catalog().cloned(),
                self.admitted.index().cloned(),
                self.admitted.capability_profile().cloned(),
            )?
        } else {
            // Version 3 always requires a scene catalog, even for the current scene.
            if version == 3 {
                self.admitted
                    .catalog()
                    .ok_or("NATIVE_SAVE_SCENE_UNAVAILABLE")?
                    .saved_source(scene_key.as_deref())?;
            }
            admitted
        };
        let target_revision = target.revision().to_owned();
        if data["sourceRevision"] != target_revision || data["sceneId"] != *target.scene_id() {
            return Err("NATIVE_SAVE_REVISION_CONFLICT".into());
        }
        if let Some(index) = self.admitted.index() {
            index.lookup(
                scene_key.as_deref(),
                target
                    .scene_id()
                    .as_str()
                    .ok_or("NATIVE_SCENE_SOURCE_STALE")?,
            )?;
        }
        crate::observation::restore::mark("target-source-selection");
        measurements.source = phase.elapsed().as_nanos();
        let phase = std::time::Instant::now();
        let checkpoint = RestorePoint::decode_save_observed(
            version,
            &mut data,
            crate::observation::restore::mark,
            crate::observation::restore::accumulate,
        )
        .map_err(super::diagnostic)?;

        crate::observation::restore::mark("checkpoint-decode");
        measurements.checkpoint = phase.elapsed().as_nanos();
        let phase = std::time::Instant::now();
        let prepared =
            preparation::prepare_restore(target, matches!(&checkpoint, RestorePoint::Physics(_)))?;
        measurements.program = phase.elapsed().as_nanos();
        crate::observation::restore::mark("program-remainder");
        let history = history.map(|value| {
            let history: ai_game_presentation::projection::detached_history::History =
                serde_json::from_value(value).map_err(|_| "NATIVE_SAVE_FORMAT".to_owned())?;
            history.validate()?;
            Ok(history)
        });
        if history.is_some() {
            crate::observation::restore::mark("detached-history-decode");
        }
        receipt
            .as_object_mut()
            .expect("store receipt object")
            .remove("data");
        receipt
            .as_object_mut()
            .expect("store receipt object")
            .remove("dataVersion");
        crate::observation::restore::mark("receipt-data-retirement");
        Ok(PreparedReplacement::Candidate {
            progress_upgrade: None,
            prepared,
            checkpoint: Some(checkpoint),
            history,
            key: scene_key,
            receipt,
            scene_switch: false,
            game_flow: None,
        })
    }
    pub fn scene(&self, id: &str, request_id: &str, game_flow: Option<&ai_game_runtime::native_execution::game_flow::Transfer>) -> Result<PreparedReplacement, String> {
        let catalog = self
            .admitted
            .catalog()
            .ok_or("NATIVE_SCENE_DISPATCH_UNSUPPORTED")?;
        let source = catalog.entries.get(id).ok_or("NATIVE_SCENE_UNKNOWN")?;
        let admitted = preparation::admit_source_with_capabilities(
            &source.native,
            &source.scene,
            Some(catalog.clone()),
            self.admitted.index().cloned(),
            self.admitted.capability_profile().cloned(),
        )?;
        let prepared = preparation::prepare_admitted(admitted)?;
        if let Some(transfer)=game_flow {
            prepared.program.as_ref().and_then(|p|p.game_flow.as_ref()).ok_or("SDK_GAME_FLOW_UNAVAILABLE")?
                .validate_transfer(transfer).map_err(|e|e.code.to_owned())?;
        }
        if let Some(index) = self.admitted.index() {
            index.lookup(Some(id), &prepared.scene_id)?;
        }
        Ok(PreparedReplacement::Candidate {
            progress_upgrade: None,
            prepared,
            checkpoint: None,
            history: None,
            key: Some(id.into()),
            receipt: json!({"requestId":request_id,"scene":id,"status":"switched","tick":0}),
            scene_switch: true,
            game_flow: game_flow.cloned(),
        })
    }
}

// The /6 supplement wraps exactly one original Runtime payload. Keep legacy
// 1..5 interpretation below unchanged; never recursively unwrap or synthesize
// a missing old-version field.
fn unwrap_runtime_save(
    data_version: Option<u64>,
    mut data: Value,
) -> Result<(u64, Value, Option<Value>), String> {
    let version_of = |data: &Value| match data["version"].as_str() {
        Some("native-player-save/1") => Some(1),
        Some("native-player-save/2") => Some(2),
        Some("native-player-save/3") => Some(3),
        Some("native-player-save/4") => Some(4),
        Some("native-player-save/5") => Some(5),
        _ => None,
    };
    if data_version == Some(6) {
        let fields = data.as_object().ok_or("NATIVE_SAVE_FORMAT")?;
        if fields.len() != 3
            || data["version"] != "native-player-save/6"
            || !fields.contains_key("runtimeSave")
            || !fields.contains_key("visualEffects")
        {
            return Err("NATIVE_SAVE_FORMAT".into());
        }
        let runtime = data["runtimeSave"].take();
        let version = version_of(&runtime).ok_or("NATIVE_SAVE_FORMAT")?;
        Ok((version, runtime, Some(data["visualEffects"].take())))
    } else {
        let version = version_of(&data).ok_or("NATIVE_SAVE_FORMAT")?;
        if data_version != Some(version) {
            return Err("NATIVE_SAVE_FORMAT".into());
        }
        Ok((version, data, None))
    }
}
