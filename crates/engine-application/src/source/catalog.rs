//! Cold-path compiled scene catalog. Shared across replacements; never copied per Tick.
#[cfg(any(test, feature = "inspection"))]
use crate::execution::ExecutionOwner;
pub use ai_game_core::canonical_semantic_id as semantic_id;
use serde::Deserialize;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{collections::BTreeMap, io::Write, sync::Arc};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SceneSource {
    pub native: Value,
    pub scene: Value,
}
pub struct Catalog {
    pub entries: BTreeMap<String, SceneSource>,
    revision: String,
    entry: SceneSource,
}
impl Catalog {
    pub fn saved_source(&self, key: Option<&str>) -> Result<&SceneSource, String> {
        match key {
            None => Ok(&self.entry),
            Some(id) => self
                .entries
                .get(id)
                .ok_or_else(|| "NATIVE_SAVE_SCENE_UNKNOWN".into()),
        }
    }
}
struct Budget(usize);
impl Write for Budget {
    fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
        self.0 = self
            .0
            .checked_sub(bytes.len())
            .ok_or_else(|| std::io::Error::other("catalog budget"))?;
        Ok(bytes.len())
    }
    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

pub fn admit(value: &Value, scene: &Value) -> Result<(Value, Option<Arc<Catalog>>), String> {
    let ui2_catalog = value["version"] == "native-player/16";
    let controller_catalog = value["version"] == "native-player/14" || ui2_catalog;
    let render_catalog = value["version"] == "native-player/12" || controller_catalog;
    let image_catalog = value["version"] == "native-player/10" || render_catalog;
    let ui_catalog = value["version"] == "native-player/8" || image_catalog;
    let audio_catalog = value["version"] == "native-player/6" || ui_catalog;
    if value["version"] != "native-player/4" && !audio_catalog {
        if value.get("scene_catalog").is_some() {
            return Err("NATIVE_SCENE_CATALOG_VERSION".into());
        }
        return Ok((value.clone(), None));
    }
    let entries = value
        .get("scene_catalog")
        .and_then(Value::as_object)
        .ok_or("NATIVE_SCENE_CATALOG_INVALID")?;
    if entries.is_empty() || entries.len() > 256 {
        return Err("NATIVE_SCENE_CATALOG_LIMIT".into());
    }
    serde_json::to_writer(&mut Budget(64 * 1024 * 1024), value)
        .map_err(|_| "NATIVE_SCENE_CATALOG_LIMIT")?;
    let mut result = BTreeMap::new();
    for (id, entry) in entries {
        if !semantic_id(id) {
            return Err("NATIVE_SCENE_CATALOG_INVALID".into());
        }
        let source: SceneSource =
            serde_json::from_value(entry.clone()).map_err(|_| "NATIVE_SCENE_CATALOG_INVALID")?;
        if (ui2_catalog && source.native["version"] != "native-player/15")
            || (render_catalog
                && !((ui2_catalog && source.native["version"] == "native-player/15")
                    || source.native["version"] == "native-player/11"
                    || (controller_catalog && source.native["version"] == "native-player/13")))
            || (!(matches!(
                source.native["version"].as_str(),
                Some("native-player/2" | "native-player/3")
            ) || (audio_catalog && source.native["version"] == "native-player/5")
                || (ui_catalog && source.native["version"] == "native-player/7")
                || (image_catalog && source.native["version"] == "native-player/9")
                || (render_catalog && source.native["version"] == "native-player/11")
                || (controller_catalog && source.native["version"] == "native-player/13")
                || (ui2_catalog && source.native["version"] == "native-player/15")))
            || source.native.get("scene_catalog").is_some()
        {
            return Err("NATIVE_SCENE_CATALOG_VERSION".into());
        }
        if render_catalog {
            let selection = serde_json::from_value::<ai_game_rendering::native_point_lights::Selection>(
                source.native["rendering"].clone(),
            )
            .map_err(|_| "NATIVE_RENDER_SELECTION_INVALID")?;
            ai_game_rendering::native_point_lights::validate_selection(
                Some(&selection),
                source.native["version"]
                    .as_str()
                    .ok_or("NATIVE_SCENE_CATALOG_VERSION")?,
                &source.native["program"]["registry"],
            )?;
            if controller_catalog {
                let entries = match source.native.get("resources") {
                    None => &[][..],
                    Some(value) => value.as_array().ok_or("NATIVE_RESOURCE_CATALOG")?,
                };
                let probes = ai_game_rendering::native_light_probes::admit_source(&source.native)?;
                let resources = ai_game_rendering::native_resources::catalog_selected(
                    entries,
                    true,
                    true,
                    probes,
                    ai_game_rendering::native_reflection_probes::admit_source(&source.native)?,
                )?;
                super::admit_controller(
                    source.native["version"].as_str().ok_or("NATIVE_SCENE_CATALOG_VERSION")?,
                    &source.native, source.native.get("controller"), &resources,
                )?;
            }
        }
        if ui2_catalog {
            let audio_source = crate::source::audio::Admission::prepare(&source.native)?;
            let program = ai_game_runtime::admission::NativeProgram::deserialize(
                &source.native["program"],
            )
            .map_err(|e| format!("NATIVE_PLAYER_PROGRAM_INVALID: {e}"))?;
            crate::source::ui::admit(&source.native, &program, &audio_source)?;
        } else if source.native["version"] == "native-player/7"
            || ((source.native["version"] == "native-player/9"
                || source.native["version"] == "native-player/11"
                || source.native["version"] == "native-player/13")
                && source.native.get("ui").is_some())
        {
            let actions = serde_json::from_value(source.native["program"]["input_actions"].clone())
                .map_err(|_| "NATIVE_UI_BUNDLE_BINDING")?;
            ai_game_presentation::ui::bundle::validate_source(
                source.native.get("ui").ok_or("NATIVE_UI_BUNDLE_MISSING")?,
                &actions,
                source.native.pointer("/program/registry"),
            )?;
        } else if source.native.get("ui").is_some() {
            return Err("NATIVE_UI_BUNDLE_VERSION".into());
        }
        result.insert(id.clone(), source);
    }
    let revision = format!(
        "{:x}",
        Sha256::digest(
            serde_json::to_vec(&("native-player-scene-sources/2", value, scene))
                .map_err(|e| e.to_string())?
        )
    );
    let mut base = value.clone();
    base.as_object_mut()
        .ok_or("NATIVE_SCENE_CATALOG_INVALID")?
        .remove("scene_catalog");
    base["version"] = json!(if ui2_catalog {
        "native-player/15"
    } else if controller_catalog && base.get("controller").is_some() {
        "native-player/13"
    } else if render_catalog {
        "native-player/11"
    } else if image_catalog {
        "native-player/9"
    } else if ui_catalog && base.get("ui").is_some() {
        "native-player/7"
    } else if audio_catalog {
        "native-player/5"
    } else if base["resources"].as_array().is_some_and(|r| !r.is_empty()) {
        "native-player/3"
    } else {
        "native-player/2"
    });
    Ok((
        base.clone(),
        Some(Arc::new(Catalog {
            entries: result,
            revision,
            entry: SceneSource {
                native: base,
                scene: scene.clone(),
            },
        })),
    ))
}
pub fn source_revision(
    program: &Value,
    scene: &Value,
    catalog: Option<&Catalog>,
    source_index: Option<&super::source_index::Index>,
) -> Result<String, String> {
    let base = base_revision(program, scene)?;
    let base = catalog.map_or(base.clone(), |catalog| {
        format!(
            "{:x}",
            Sha256::digest(format!(
                "native-player-scenes/1:{base}:{}",
                catalog.revision
            ))
        )
    });
    Ok(super::source_index::bind_revision(base, source_index))
}


pub fn base_revision(program: &Value, scene: &Value) -> Result<String, String> {
    Ok(format!(
        "{:x}",
        Sha256::digest(
            serde_json::to_vec(&("native-player-save-source/1", program, scene))
                .map_err(|e| e.to_string())?
        )
    ))
}
