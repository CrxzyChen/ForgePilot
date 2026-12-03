//! Audio clocks travel independently of render snapshots. Idle Ticks transmit
//! no voice rows; the consumer advances committed clocks using receipt.tick.
use crate::read_model::ReadModel;
use ai_game_core::{ComponentData, ComponentKey};
use ai_game_runtime::native_execution::TickReceipt;
use serde_json::{Value, json};
/// The image-capable Player envelope is admitted before this cold projection.
/// Audio owns only its resource subset; it does not widen the older audio-state
/// parser or decoder to accept visual assets. Never called per ordinary Tick.
#[cfg(not(target_os = "wasi"))]
pub fn image_envelope_audio_resources(resources: Vec<Value>) -> Result<Vec<Value>, String> {
    let catalog = ai_game_rendering::native_resources::catalog_selected(&resources, true, true, true, true)?;
    Ok(catalog
        .into_values()
        .filter(|r| r["kind"] == "audio")
        .collect())
}

#[cfg(all(test, not(target_os = "wasi")))]
mod image_resource_tests {
    use super::*;
    #[test]
    fn image_envelope_audio_view_is_cold_validated_and_excludes_visual_residency() {
        let entries = vec![
            json!({"id":"fixture:image","kind":"image","projectPath":"image.png","sourceHash":"a".repeat(64)}),
            json!({"id":"fixture:mesh","kind":"mesh","projectPath":"mesh.obj","sourceHash":"b".repeat(64)}),
            json!({"id":"fixture:audio","kind":"audio","projectPath":"audio.wav","sourceHash":"c".repeat(64)}),
        ];
        assert_eq!(
            image_envelope_audio_resources(entries.clone()).unwrap(),
            vec![entries[2].clone()]
        );
        assert!(
            image_envelope_audio_resources(entries[..2].to_vec())
                .unwrap()
                .is_empty()
        );
        let mut invalid = entries.clone();
        invalid[0]["kind"] = json!("shader");
        assert!(image_envelope_audio_resources(invalid).is_err());
        let mut invalid = entries.clone();
        invalid[0]["sourceHash"] = json!("bad");
        assert!(image_envelope_audio_resources(invalid).is_err());
        assert!(ai_game_rendering::native_resources::catalog_versioned(&entries, true).is_err());
    }
}
use std::collections::{BTreeMap, BTreeSet};

type Components = BTreeMap<String, BTreeMap<String, ComponentData>>;
pub struct AudioProjection {
    time: super::game_time::Mapping,
    failed: bool,
    v2: Option<crate::audio::projection_v2::Projection>,
    source: Option<Value>,
    bindings: BTreeMap<ComponentKey, String>,
    objects: BTreeMap<String, BTreeSet<ComponentKey>>,
    rows: BTreeMap<String, Value>,
    pending: BTreeMap<String, Value>,
    revision: u64,
}
impl AudioProjection {
    /// Source version selection and its empty-audio reset family belong to audio.
    pub fn open(admitted: &Value, model: &ReadModel) -> Result<Self, String> {
        let value = admitted;
        let mut result = (if value["version"] == "native-player/15" {
            Self::r16
        } else {
            Self::new
        })(
            value.pointer("/program/audio"),
            &model.components,
            &model.metadata,
        )?;
        result.time = super::game_time::Mapping::new(value.pointer("/program/audio"), model.game_pause)?;
        result.time.select_domains(value.pointer("/program/game_pause"))?;
        if model.game_pause.is_some() {
            let keys = result.objects.values().flatten().cloned().chain(result.v2.iter().flat_map(|p|p.objects.values().flatten().cloned())).collect();
            result.update(&keys, &model.components, &model.metadata)?;
            result.pending.clear();
            if let Some(v2) = &mut result.v2 { v2.clear_pending(); }
        }
        Ok(result)
    }
    pub fn invalidated(&self, commit: &TickReceipt) -> BTreeSet<ComponentKey> {
        let delta = &commit.world;
        let mut dirty: BTreeSet<_> = delta
            .components
            .iter()
            .filter(|(key, _)| self.key(key))
            .map(|(key, _)| key.clone())
            .collect();
        if commit.state.game_pause.map(|c|c.route_revision) != self.time.time.map(|(_,c)|c.route_revision) {
            dirty.extend(self.objects.values().flatten().cloned());
            if let Some(v2) = &self.v2 { dirty.extend(v2.objects.values().flatten().cloned()); }
        }
        for (id, _) in &delta.objects {
            dirty.extend(self.keys_for_object(id).cloned());
        }
        if let Some(states) = &delta.object_metadata {
            for (id, _) in states {
                dirty.extend(self.keys_for_object(id).cloned());
            }
        }
        dirty
    }
    pub fn ensure_ready(&self) -> Result<(), String> {
        if self.failed {
            Err("SDK_SESSION_FAILED: selected presentation requires rebuild".into())
        } else {
            Ok(())
        }
    }
    /// A failed projection follows an already committed authority Tick. Keep
    /// the first error and reject subsequent updates until a new owner is built.
    pub fn apply(
        &mut self,
        model: &ReadModel,
        dirty: &BTreeSet<ComponentKey>,
    ) -> Result<(), String> {
        self.ensure_ready()?;
        self.time.time = model.game_pause;
        if let Err(error) = self.update(dirty, &model.components, &model.metadata) {
            self.failed = true;
            return Err(error);
        }
        Ok(())
    }
    pub fn r16(
        source: Option<&Value>,
        components: &Components,
        metadata: &BTreeMap<String, Value>,
    ) -> Result<Self, String> {
        let mut result = Self::new(source, components, metadata)?;
        if source.is_none() {
            result.v2 = Some(crate::audio::projection_v2::Projection::empty());
        }
        Ok(result)
    }
    pub fn new(
        source: Option<&Value>,
        components: &Components,
        metadata: &BTreeMap<String, Value>,
    ) -> Result<Self, String> {
        let mut result = Self {
            time: Default::default(),
            failed: false,
            v2: None,
            source: source.cloned(),
            bindings: BTreeMap::new(),
            objects: BTreeMap::new(),
            rows: BTreeMap::new(),
            pending: BTreeMap::new(),
            revision: 0,
        };
        if source.is_some_and(|value| value["version"] == "native-audio-controls/2" || (value["version"] == "native-audio-controls/3" || value["version"] == "native-audio-controls/4")) {
            result.v2 = Some(crate::audio::projection_v2::Projection::new(
                source.unwrap(),
                components,
                metadata,
            )?);
            return Ok(result);
        }
        if let Some(source) = source {
            // NativeProgram already admitted this source and the bound world.
            for binding in source["voices"]
                .as_array()
                .ok_or("NATIVE_AUDIO_PROJECTION_SOURCE")?
            {
                let key: ComponentKey =
                    serde_json::from_value(binding["key"].clone()).map_err(|e| e.to_string())?;
                let id = binding["id"]
                    .as_str()
                    .ok_or("NATIVE_AUDIO_PROJECTION_SOURCE")?
                    .to_owned();
                result
                    .objects
                    .entry(key.object.clone())
                    .or_default()
                    .insert(key.clone());
                result.bindings.insert(key, id);
            }
            result.update(
                &result.bindings.keys().cloned().collect(),
                components,
                metadata,
            )?;
            result.pending.clear();
        }
        Ok(result)
    }
    fn key(&self, key: &ComponentKey) -> bool {
        if let Some(v2) = &self.v2 {
            return v2.key(key);
        }
        self.bindings.contains_key(key)
    }
    fn keys_for_object(&self, id: &str) -> impl Iterator<Item = &ComponentKey> {
        self.v2
            .as_ref()
            .map_or(&self.objects, |v2| &v2.objects)
            .get(id)
            .into_iter()
            .flatten()
    }
    fn update(
        &mut self,
        keys: &BTreeSet<ComponentKey>,
        components: &Components,
        metadata: &BTreeMap<String, Value>,
    ) -> Result<(), String> {
        if let Some(v2) = &mut self.v2 {
            return v2.update_at(keys, components, metadata, &self.time);
        }
        for key in keys {
            let Some(id) = self.bindings.get(key) else {
                continue;
            };
            let data = components
                .get(&key.object)
                .and_then(|c| c.get(&key.component));
            let active = metadata
                .get(&key.object)
                .is_some_and(|m| m["enabled"] != false)
                && data.is_some_and(|c| c.enabled);
            let mut value = json!({"id":id,"active":active,"state":data.map(|d| &d.value)});
            self.time.voice(&mut value)?;
            if self.rows.get(id) != Some(&value) {
                self.rows.insert(id.clone(), value.clone());
                self.pending.insert(id.clone(), value);
            }
        }
        Ok(())
    }
    pub fn reset(&self, session: &str, execution: &str, tick: u64) -> Option<Value> {
        if self.failed {
            return None;
        }
        if let Some(v2) = &self.v2 {
            return Some(v2.reset(session, execution, tick));
        }
        Some(
            json!({"version":"native-audio-presentation/1","session":session,"execution":execution,"revision":self.revision,"tick":tick,"reset":true,"source":self.source,"voices":self.rows.values().collect::<Vec<_>>()}),
        )
    }
    pub fn take(&mut self, session: &str, execution: &str, tick: u64) -> Option<Value> {
        if self.failed {
            return None;
        }
        if let Some(v2) = &mut self.v2 {
            return v2.take(session, execution, tick);
        }
        if self.pending.is_empty() {
            return None;
        }
        let base = self.revision;
        self.revision += 1;
        let voices: Vec<_> = std::mem::take(&mut self.pending).into_values().collect();
        Some(
            json!({"version":"native-audio-presentation/1","session":session,"execution":execution,"baseRevision":base,"revision":self.revision,"tick":tick,"reset":false,"voices":voices}),
        )
    }
}

#[cfg(test)]
mod ownership_tests {
    use super::*;

    #[test]
    fn failed_committed_audio_projection_rejects_output_until_new_owner() {
        let reference: Value = serde_json::from_str(include_str!(
            "../../../../fixtures/engine/runtime/audio2-player-reference.json"
        ))
        .unwrap();
        let mut components: Components = BTreeMap::new();
        for pair in reference["components"].as_array().unwrap() {
            let key: ComponentKey = serde_json::from_value(pair[0].clone()).unwrap();
            components.entry(key.object).or_default().insert(
                key.component,
                serde_json::from_value(pair[1].clone()).unwrap(),
            );
        }
        let metadata = components
            .keys()
            .map(|id| (id.clone(), json!({"enabled":true})))
            .collect();
        let mut model = ReadModel {
            game_pause: None,
            failed: false,
            components,
            metadata,
            transforms: None,
            transforms3d: None,
        };
        let mut projection = AudioProjection::r16(
            Some(&reference["source"]),
            &model.components,
            &model.metadata,
        )
        .unwrap();
        let before = projection.reset("session:audio", "revision", 0).unwrap();
        let first: ComponentKey =
            serde_json::from_value(reference["source"]["voices"][0]["key"].clone()).unwrap();
        let second: ComponentKey =
            serde_json::from_value(reference["source"]["voices"][1]["key"].clone()).unwrap();
        model
            .components
            .get_mut(&first.object)
            .unwrap()
            .get_mut(&first.component)
            .unwrap()
            .value["volume"] = json!(0.75);
        model
            .components
            .get_mut(&second.object)
            .unwrap()
            .get_mut(&second.component)
            .unwrap()
            .component_type = Some("render:mesh3d".into());
        let commit: TickReceipt = serde_json::from_value(json!({
            "world":{"tick":1,"components":[[first,{}],[second,{}]],"objects":[],"types":[]},
            "state":{"inputs":{},"input_events":[],"random":7,"systems":{},"pending_events":[]}
        }))
        .unwrap();
        let dirty = projection.invalidated(&commit);
        assert_eq!(dirty.len(), 2);
        assert_eq!(
            projection.apply(&model, &dirty).unwrap_err(),
            "NATIVE_AUDIO2_PRESENTATION_INVALID"
        );
        // The v2 staging failure did not install the valid first row either.
        assert_eq!(
            projection
                .v2
                .as_ref()
                .unwrap()
                .reset("session:audio", "revision", 0),
            before
        );
        assert!(projection.reset("session:audio", "revision", 1).is_none());
        assert!(projection.take("session:audio", "revision", 1).is_none());
        let terminal = "SDK_SESSION_FAILED: selected presentation requires rebuild";
        assert_eq!(projection.ensure_ready().unwrap_err(), terminal);
        assert_eq!(
            projection.apply(&model, &BTreeSet::new()).unwrap_err(),
            terminal
        );
        model
            .components
            .get_mut(&second.object)
            .unwrap()
            .get_mut(&second.component)
            .unwrap()
            .component_type = Some("audio:voice".into());
        let restored = AudioProjection::r16(
            Some(&reference["source"]),
            &model.components,
            &model.metadata,
        )
        .unwrap();
        assert!(restored.ensure_ready().is_ok());
        assert!(restored.reset("session:restored", "revision", 0).is_some());
    }
}
