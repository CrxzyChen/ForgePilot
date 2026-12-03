//! R16 cold audio delivery admission. Player consumes source DTOs and the
//! runtime admission port; temporary world storage never crosses that port.
use ai_game_audio::source::Source;
use serde_json::Value;
use std::collections::BTreeMap;

pub fn source(value: &Value) -> Result<Option<Source>, String> {
    value
        .pointer("/program/audio")
        .map(|raw| {
            Source::admit(raw.clone())
                .map_err(|error| format!("NATIVE_AUDIO_V2_UNAVAILABLE: {error}"))
        })
        .transpose()
}

pub fn resources(
    value: &Value,
    source: Option<&Source>,
) -> Result<BTreeMap<String, Value>, String> {
    let entries = match value.get("resources") {
        None => &[][..],
        Some(raw) => raw.as_array().ok_or("NATIVE_RESOURCE_CATALOG")?,
    };
    let probes = ai_game_rendering::native_light_probes::admit_source(value)?;
    let catalog: BTreeMap<_, _> = ai_game_rendering::native_resources::catalog_selected(
        entries,
        true,
        true,
        probes,
        ai_game_rendering::native_reflection_probes::admit_source(value)?,
    )?
    .into_iter()
    .filter(|(_, entry)| entry["kind"] == "audio")
    .collect();
    let Some(source) = source else {
        if !catalog.is_empty() {
            return Err("NATIVE_AUDIO2_RESOURCE_CLOSURE".into());
        }
        return Ok(catalog);
    };
    if catalog.len() != source.clips.len() {
        return Err("NATIVE_AUDIO2_RESOURCE_CLOSURE".into());
    }
    let mut paths = BTreeMap::new();
    for clip in &source.clips {
        let resource = catalog
            .get(&clip.id)
            .ok_or("NATIVE_AUDIO2_RESOURCE_CLOSURE")?;
        if ai_game_rendering::data::asset::artifact_hash(Some(resource))?.as_deref() != Some(&clip.sha256) {
            return Err("NATIVE_AUDIO2_RESOURCE_CLOSURE".into());
        }
        let path = resource["projectPath"]
            .as_str()
            .ok_or("NATIVE_RESOURCE_PATH")?;
        if paths
            .insert(path, &clip.sha256)
            .is_some_and(|hash| hash != &clip.sha256)
        {
            return Err("NATIVE_AUDIO_RESOURCE_CONFLICT".into());
        }
    }
    Ok(catalog)
}

/// Own the cold source preflight without exposing audio's internal bindings.
/// It is consumed with the same envelope's typed program, never a live world.
pub struct Admission {
    source: Option<Source>,
}
impl Admission {
    pub fn prepare(value: &Value) -> Result<Self, String> {
        Ok(Self {
            source: source(value)?,
        })
    }
    pub fn validate(
        &self,
        value: &Value,
        program: &ai_game_runtime::admission::NativeProgram,
    ) -> Result<bool, String> {
        resources(value, self.source.as_ref())?;
        crate::observation::restore::mark("program-audio-source-and-resources");
        if self.source.is_some() {
            program
                .validate_audio_admission()
                .map_err(|e| format!("{}: {}", e.code, e.detail))?;
        } else if program.components.iter().any(|(_, component)| {
            matches!(
                component.component_type.as_deref(),
                Some("audio:voice" | "audio:bus" | "audio:listener" | "audio:emitter")
            )
        }) {
            return Err("NATIVE_AUDIO2_SELECTION_REQUIRED".into());
        }
        crate::observation::restore::mark("program-audio-world-validation");
        Ok(self.source.is_some())
    }
}

