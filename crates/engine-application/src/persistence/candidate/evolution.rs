use super::*;
use crate::persistence::evolution::Envelope;

fn envelope_identity(envelope: &Envelope) -> Result<(), String> {
    if envelope.version != "native-player-save/7" || !(1..=6).contains(&envelope.runtime_version) {
        return Err("NATIVE_SAVE_FORMAT".into());
    }
    let runtime = if envelope.runtime_version == 6 {
        let fields = envelope
            .runtime_save
            .as_object()
            .ok_or("NATIVE_SAVE_FORMAT")?;
        if fields.len() != 3
            || envelope.runtime_save["version"] != "native-player-save/6"
            || !fields.contains_key("visualEffects")
        {
            return Err("NATIVE_SAVE_FORMAT".into());
        }
        &envelope.runtime_save["runtimeSave"]
    } else {
        &envelope.runtime_save
    };
    let version = runtime["version"]
        .as_str()
        .and_then(|v| v.strip_prefix("native-player-save/"))
        .and_then(|v| v.parse::<u64>().ok())
        .filter(|v| (1..=5).contains(v))
        .ok_or("NATIVE_SAVE_FORMAT")?;
    if envelope.runtime_version != 6 && version != envelope.runtime_version {
        return Err("NATIVE_SAVE_FORMAT".into());
    }
    let fields = runtime.as_object().ok_or("NATIVE_SAVE_FORMAT")?;
    if fields.len() != if version >= 3 { 5 } else { 4 }
        || !fields.contains_key(if version >= 4 {
            "physicsCheckpoint"
        } else {
            "checkpointJson"
        })
        || runtime["sourceRevision"] != envelope.compatibility.identity.source_revision
        || runtime["sceneId"] != envelope.compatibility.identity.scene_id
        || (version >= 3
            && runtime.get("sceneKey") != Some(&json!(envelope.compatibility.identity.scene_key)))
        || (version < 3 && envelope.compatibility.identity.scene_key.is_some())
    {
        return Err("NATIVE_SAVE_PROGRESS_CONFLICT".into());
    }
    envelope.compatibility.validate()
}
impl Source {
    pub(in crate::persistence) fn load_evolved(
        &self,
        mut receipt: Value,
        external: Option<(&Value, &Value)>,
        measurements: &mut Measurements,
    ) -> Result<PreparedReplacement, String> {
        let envelope: Envelope =
            serde_json::from_value(receipt["data"].take()).map_err(|_| "NATIVE_SAVE_FORMAT")?;
        envelope_identity(&envelope)?;
        let admitted = match external {
            Some((program, scene)) => preparation::admit_source_with_capabilities(
                program,
                scene,
                self.admitted.catalog().cloned(),
                self.admitted.index().cloned(),
                self.admitted.capability_profile().cloned(),
            )?,
            None => self.admitted.clone(),
        };
        if admitted.revision() != self.source_revision {
            return Err("NATIVE_SAVE_REVISION_CONFLICT".into());
        }
        let selection = admitted
            .save_evolution()
            .ok_or("NATIVE_SAVE_EVOLUTION_REQUIRED")?;
        if selection.policy.release == envelope.compatibility.identity.release {
            receipt["data"] = envelope.runtime_save;
            receipt["dataVersion"] = envelope.runtime_version.into();
            let result = self.load_runtime_receipt(
                receipt,
                external,
                measurements,
                std::time::Instant::now(),
            )?;
            let PreparedReplacement::Candidate {
                prepared,
                checkpoint: Some(checkpoint),
                key,
                ..
            } = &result
            else {
                return Err("NATIVE_SAVE_FORMAT".into());
            };
            let target = prepared
                .admitted
                .save_evolution()
                .ok_or("NATIVE_SAVE_EVOLUTION_REQUIRED")?;
            if target.identity(
                prepared.admitted.revision(),
                &prepared.scene_id,
                key.clone(),
            ) != envelope.compatibility.identity
            {
                return Err("NATIVE_SAVE_EVOLUTION_IDENTITY".into());
            }
            envelope.compatibility.verify_checkpoint(checkpoint)?;
            return Ok(result);
        }
        let rule = selection.rule(&envelope.compatibility.identity)?;
        let target = if let Some(catalog) = admitted.catalog() {
            let source = catalog.saved_source(rule.target_scene.as_deref())?;
            preparation::admit_source_with_capabilities(
                &source.native,
                &source.scene,
                admitted.catalog().cloned(),
                admitted.index().cloned(),
                admitted.capability_profile().cloned(),
            )?
        } else {
            if rule.target_scene != self.source_scene_key {
                return Err("NATIVE_SAVE_SCENE_UNAVAILABLE".into());
            }
            admitted.clone()
        };
        let target_selection = target
            .save_evolution()
            .ok_or("NATIVE_SAVE_EVOLUTION_REQUIRED")?;
        if target_selection.policy.release != selection.policy.release {
            return Err("NATIVE_SAVE_EVOLUTION_PROJECT_CONFLICT".into());
        }
        let identity = target_selection.identity(
            target.revision(),
            target.scene_id().as_str().ok_or("NATIVE_SAVE_FORMAT")?,
            rule.target_scene.clone(),
        );
        let (version, mut data, history) =
            unwrap_runtime_save(Some(envelope.runtime_version), envelope.runtime_save)?;
        let checkpoint = RestorePoint::decode_save_observed(
            version,
            &mut data,
            crate::observation::restore::mark,
            crate::observation::restore::accumulate,
        )
        .map_err(super::super::diagnostic)?;
        envelope.compatibility.verify_checkpoint(&checkpoint)?;
        if let Some(history) = history {
            let history: ai_game_presentation::projection::detached_history::History =
                serde_json::from_value(history).map_err(|_| "NATIVE_SAVE_FORMAT")?;
            history.validate()?;
        }
        drop(checkpoint);
        let upgrade = target_selection.upgrade(&envelope.compatibility, rule, identity)?;
        if let Some(index) = admitted.index() {
            index.lookup(
                rule.target_scene.as_deref(),
                target
                    .scene_id()
                    .as_str()
                    .ok_or("NATIVE_SCENE_SOURCE_STALE")?,
            )?;
        }
        let key = rule.target_scene.clone();
        let prepared = preparation::prepare_admitted(target)?;
        receipt
            .as_object_mut()
            .ok_or("NATIVE_SAVE_FORMAT")?
            .remove("data");
        receipt.as_object_mut().unwrap().remove("dataVersion");
        Ok(PreparedReplacement::Candidate {
            prepared,
            checkpoint: None,
            history: None,
            key,
            receipt,
            scene_switch: false,
            game_flow: None,
            progress_upgrade: Some(upgrade),
        })
    }
}
