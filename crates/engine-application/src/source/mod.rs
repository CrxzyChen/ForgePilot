//! Detached source/program admission. No live world, VM, solver or window.
use ai_game_core::ComponentKey;
use ai_game_runtime::{admission::NativeProgram, persistence::RestorePoint};
use serde::Deserialize;
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};
use std::sync::{Arc, OnceLock};
use std::time::Duration;
#[path = "restore.rs"]
pub mod restored;
#[path = "catalog.rs"]
pub mod scenes;
#[path = "index.rs"]
pub mod source_index;
pub mod rendering_features;

/// Resource kinds shared by an entry scene and its corresponding catalog envelope.
pub fn supports_image_resources(version: &str) -> bool {
    matches!(
        version,
        "native-player/9" | "native-player/10" | "native-player/11" | "native-player/12"
            | "native-player/13" | "native-player/14" | "native-player/15" | "native-player/16"
    )
}

pub fn supports_audio_resources(version: &str) -> bool {
    matches!(
        version,
        "native-player/5" | "native-player/6" | "native-player/7" | "native-player/8"
    ) || supports_image_resources(version)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Bundle {
    #[serde(default, rename="save_evolution")]
    _save_evolution: Option<crate::persistence::evolution::Policy>,
    #[serde(default,rename="network")]
    _network: Option<ai_game_core::network::Definition>,
    #[serde(default,rename="rendering_features")]
    _rendering_features: Option<ai_game_rendering::features::Request>,
    version: String,
    program: NativeProgram,
    #[serde(default, deserialize_with = "present_capabilities")]
    capabilities: Option<ai_game_core::capabilities::Requirements>,
    #[serde(default)]
    resources: Vec<Value>,
    #[serde(default)]
    ui: Option<Value>,
    #[serde(default)]
    controller: Value,
    #[serde(
        default,
        deserialize_with = "ai_game_rendering::native_point_lights::present_selection"
    )]
    rendering: Option<ai_game_rendering::native_point_lights::Selection>,
}
fn present_capabilities<'de, D: serde::Deserializer<'de>>(de: D) -> Result<Option<ai_game_core::capabilities::Requirements>, D::Error> {
    ai_game_core::capabilities::Requirements::deserialize(de).map(Some)
}
pub fn scene_metadata(
    program: &NativeProgram,
    scene: &Value,
) -> Result<BTreeMap<String, Value>, String> {
    #[cfg(any(test, feature = "inspection"))]
    admission_work::metadata();
    let mut metadata = BTreeMap::new();
    let mut declared = BTreeMap::new();
    for object in scene
        .get("objects")
        .and_then(Value::as_array)
        .ok_or("NATIVE_PLAYER_SCENE_INVALID")?
    {
        let id = object
            .get("id")
            .and_then(Value::as_str)
            .ok_or("NATIVE_PLAYER_SCENE_INVALID")?;
        if object.get("visible").is_some_and(|v| !v.is_boolean())
            || object.get("locked").is_some_and(|v| !v.is_boolean())
            || object
                .get("order")
                .and_then(Value::as_u64)
                .is_none_or(|v| v > 9_007_199_254_740_991)
        {
            return Err("NATIVE_PLAYER_SCENE_INVALID: flags/order".into());
        }
        if (program.object_states.is_none()
            && (object.get("enabled") != Some(&Value::Bool(true))
                || object.get("parentId") != Some(&Value::Null)))
            || metadata
                .insert(
                    id.to_owned(),
                    Value::Object(
                        object
                            .as_object()
                            .ok_or("NATIVE_PLAYER_SCENE_INVALID")?
                            .iter()
                            .filter(|(key, _)| key.as_str() != "components")
                            .map(|(key, value)| (key.clone(), value.clone()))
                            .collect(),
                    ),
                )
                .is_some()
        {
            return Err(
                "NATIVE_PLAYER_SCENE_UNSUPPORTED: hierarchy, disabled or duplicate object".into(),
            );
        }
        if let Some(states) = &program.object_states {
            let source = json!({"name":object.get("name"),"parent":object.get("parentId"),"enabled":object.get("enabled"),"visible":object.get("visible").unwrap_or(&Value::Bool(true)),"order":object.get("order")});
            if serde_json::to_value(states.get(id)).map_err(|e| e.to_string())? != source {
                return Err("NATIVE_PLAYER_SCENE_PROGRAM_CONFLICT".into());
            }
        }
        for c in object
            .get("components")
            .and_then(Value::as_array)
            .ok_or("NATIVE_PLAYER_SCENE_INVALID")?
        {
            if !c.get("enabled").is_some_and(Value::is_boolean) {
                return Err("NATIVE_PLAYER_SCENE_INVALID: component enabled flag".into());
            }
            let key = ComponentKey {
                object: id.into(),
                component: c
                    .get("id")
                    .and_then(Value::as_str)
                    .ok_or("NATIVE_PLAYER_SCENE_INVALID")?
                    .into(),
            };
            // Compare borrowed source data, retaining only metadata above.
            // A second full component tree is not needed for equality admission.
            let data = (
                c.get("type")
                    .and_then(Value::as_str)
                    .ok_or("NATIVE_PLAYER_SCENE_INVALID")?,
                c["enabled"].as_bool().unwrap(),
                c.get("data").ok_or("NATIVE_PLAYER_SCENE_INVALID")?,
            );
            if declared.insert(key, data).is_some() {
                return Err("NATIVE_PLAYER_SCENE_INVALID: duplicate component".into());
            }
        }
    }
    crate::observation::restore::mark("program-metadata-capture");
    if metadata.keys().cloned().collect::<BTreeSet<_>>()
        != program.objects.iter().cloned().collect()
        || declared.len() != program.components.len()
        || program.components.iter().any(|(k, v)| {
            declared.get(k).is_none_or(|(kind, enabled, value)| {
                v.component_type.as_deref() != Some(*kind)
                    || v.enabled != *enabled
                    || &v.value != *value
            })
        })
    {
        return Err("NATIVE_PLAYER_SCENE_PROGRAM_CONFLICT".into());
    }
    crate::observation::restore::mark("program-metadata-compare");
    Ok(metadata)
}
pub struct PreparedSource {
    pub admitted: AdmittedSource,
    pub program: Option<NativeProgram>,
    pub version: String,
    pub resources: BTreeMap<String, Value>,
    pub controller: Option<ai_game_rendering::native_controller_projection::Projection>,
    pub selected_render: bool,
    pub scene_id: String,
    pub metadata: BTreeMap<String, Value>,
    pub mixed: bool,
}
/// Immutable source admission, shared only by its session and bounded jobs.
/// This does not establish Bundle, VM, solver or saved-checkpoint admission.
#[derive(Clone)]
#[cfg(not(feature = "inspection"))]
pub struct AdmittedSource(Arc<SourceDefinition>);
#[cfg(feature = "inspection")]
#[derive(Clone)]
pub struct AdmittedSource(pub Arc<SourceDefinition>);
pub struct SourceDefinition {
    tick_timeout: Duration,
    save_evolution: Option<crate::persistence::evolution::Admission>,
    value: Arc<Value>,
    scene: Arc<Value>,
    source_index: Option<Arc<source_index::Index>>,
    scene_catalog: Option<Arc<scenes::Catalog>>,
    source_revision: String,
    capability_profile: Option<Arc<crate::capabilities::Installed>>,
    capability_admission: Option<ai_game_core::capabilities::Admission>,
    #[cfg(not(feature = "inspection"))]
    restored: OnceLock<Option<restored::Definition>>,
    #[cfg(feature = "inspection")]
    pub restored: OnceLock<Option<restored::Definition>>,
}
impl AdmittedSource {
    pub(crate) fn tick_timeout(&self) -> Duration {
        self.0.tick_timeout
    }
    pub fn save_evolution(&self) -> Option<&crate::persistence::evolution::Admission> {
        self.0.save_evolution.as_ref()
    }
    pub fn capability_profile(&self) -> Option<&Arc<crate::capabilities::Installed>> {
        self.0.capability_profile.as_ref()
    }
    pub fn capability_admission(&self) -> Option<&ai_game_core::capabilities::Admission> {
        self.0.capability_admission.as_ref()
    }
    pub fn same_owner(&self, other: &Self) -> bool {
        Arc::ptr_eq(&self.0, &other.0)
    }
    pub fn revision(&self) -> &str {
        &self.0.source_revision
    }
    pub fn scene_id(&self) -> &Value {
        &self.0.scene["id"]
    }
    pub fn value(&self) -> &Value {
        &self.0.value
    }
    pub fn scene(&self) -> &Value {
        &self.0.scene
    }
    pub fn catalog(&self) -> Option<&Arc<scenes::Catalog>> {
        self.0.scene_catalog.as_ref()
    }
    pub fn index(&self) -> Option<&Arc<source_index::Index>> {
        self.0.source_index.as_ref()
    }
    pub fn active_source(&self) -> (Arc<Value>, Arc<Value>) {
        (self.0.value.clone(), self.0.scene.clone())
    }
}
#[cfg(any(test, feature = "inspection"))]
pub mod admission_work {
    use std::cell::Cell;
    thread_local! {static CALLS:Cell<usize>=const{Cell::new(0)};}
    pub fn note() {
        CALLS.with(|n| n.set(n.get() + 1));
    }
    pub fn reset() {
        CALLS.with(|n| n.set(0));
    }
    pub fn calls() -> usize {
        CALLS.with(Cell::get)
    }
    thread_local! {static PROGRAM:Cell<usize>=const{Cell::new(0)};static METADATA:Cell<usize>=const{Cell::new(0)};}
    pub fn program() {
        PROGRAM.with(|n| n.set(n.get() + 1));
    }
    pub fn metadata() {
        METADATA.with(|n| n.set(n.get() + 1));
    }
    pub fn reset_preparation() {
        PROGRAM.with(|n| n.set(0));
        METADATA.with(|n| n.set(0));
    }
    pub fn preparation() -> (usize, usize) {
        (PROGRAM.with(Cell::get), METADATA.with(Cell::get))
    }
}
pub fn admit_source(
    value: &Value,
    scene: &Value,
    retained_catalog: Option<std::sync::Arc<scenes::Catalog>>,
    retained_index: Option<std::sync::Arc<source_index::Index>>,
) -> Result<AdmittedSource, String> {
    admit_source_with_capabilities(value, scene, retained_catalog, retained_index, None)
}
pub fn admit_source_with_capabilities(
    value: &Value,
    scene: &Value,
    retained_catalog: Option<std::sync::Arc<scenes::Catalog>>,
    retained_index: Option<std::sync::Arc<source_index::Index>>,
    profile: Option<Arc<crate::capabilities::Installed>>,
) -> Result<AdmittedSource, String> {
    #[cfg(any(test, feature = "inspection"))]
    admission_work::note();
    rendering_features::admit(value)?;
    crate::network::admit(value)?;
    let tick_timeout = project_tick_timeout(value)?;
    if let Some(entries)=value.get("scene_catalog").and_then(Value::as_object) {
        for entry in entries.values() {
            if entry["native"].pointer("/program/tick_watchdog") != value.pointer("/program/tick_watchdog") {
                return Err("NATIVE_TICK_WATCHDOG_PROJECT_CONFLICT".into());
            }
            if entry["native"].pointer("/program/tick_watchdog").is_some() {
                project_tick_timeout(&entry["native"])?;
            }
            if entry["native"].get("save_evolution")!=value.get("save_evolution") {
                return Err("NATIVE_SAVE_EVOLUTION_PROJECT_CONFLICT".into());
            }
        }
    }
    let requested = value.get("capabilities").is_some() || value.get("scene_catalog")
        .and_then(Value::as_object).is_some_and(|c| c.values().any(|e| e["native"].get("capabilities").is_some()));
    let profile = if requested && profile.is_none() { Some(crate::capabilities::Installed::new(None)?) } else { profile };
    if let Some(profile) = &profile { crate::capabilities::validate_bundle(value, profile)?; }
    let (value, index) = source_index::admit(value, scene)?;
    crate::observation::restore::mark("program-source-index");
    let (value, catalog) = scenes::admit(&value, scene)?;
    crate::observation::restore::mark("program-source-normalization");
    let source_index = index.or(retained_index);
    let scene_catalog = catalog.or(retained_catalog);
    let source_revision = scenes::source_revision(
        &value,
        scene,
        scene_catalog.as_deref(),
        source_index.as_deref(),
    )?;
    crate::observation::restore::mark("program-source-revision");
    let capability_admission = value.get("capabilities").map(|v| {
        profile.as_ref().ok_or("ENGINE_CAPABILITY_PROFILE_REQUIRED")?
            .admit(&crate::capabilities::parse(v)?, &source_revision)
    }).transpose()?;
    Ok(AdmittedSource(Arc::new(SourceDefinition {
        tick_timeout,
        save_evolution: crate::persistence::evolution::admit(&value)?,
        value: Arc::new(value),
        scene: Arc::new(scene.clone()),
        source_index,
        scene_catalog,
        source_revision,
        capability_profile: profile,
        capability_admission,
        restored: OnceLock::new(),
    })))
}
fn project_tick_timeout(source: &Value) -> Result<Duration, String> {
    let Some(policy) = source.pointer("/program/tick_watchdog") else {
        return Ok(Duration::from_secs(1));
    };
    if !matches!(source["version"].as_str(), Some("native-player/15" | "native-player/16")) {
        return Err("NATIVE_TICK_WATCHDOG_VERSION".into());
    }
    ai_game_runtime::admission::TickWatchdog::deserialize(policy)
        .map(|watchdog| watchdog.duration())
        .map_err(|_| "NATIVE_TICK_WATCHDOG_INVALID".into())
}
pub fn prepare_open(value: &Value, scene: &Value) -> Result<PreparedSource, String> {
    prepare_admitted(admit_source(value, scene, None, None)?)
}
pub fn prepare_restore(
    admitted: AdmittedSource,
    physical: bool,
) -> Result<PreparedSource, String> {
    if physical && let Some(Some(definition)) = admitted.0.restored.get() {
        return definition.prepare(admitted.clone());
    }
    prepare_admitted(admitted)
}
/// Shared ordinary and diagnostic cold controller closure. Presentation owns
/// domain projection; Rendering owns immutable resources and their exact pins.
pub fn verify_controller_resources(
    root:&std::path::Path, bundle:&Value, active:impl FnOnce()->Result<Value,String>,
    limits:ai_game_rendering::resource_budget::Limits,
)->Result<Option<ai_game_rendering::native_controller_resources::Batch>,String>{
    ai_game_rendering::native_controller_resources::verify_projected_bundle(root,bundle,active,limits,|source|{
        ai_game_presentation::projection::animation::controller_source(
            source.pointer("/program/animation"),source.pointer("/program/game_pause"),
        )?.ok_or_else(||"NATIVE_CONTROLLER_PLAYER_INVALID".into())
    })
}
fn admit_controller(
    version: &str,
    value: &Value,
    selection: Option<&Value>,
    resources: &BTreeMap<String, Value>,
) -> Result<Option<ai_game_rendering::native_controller_projection::Projection>, String> {
    let animation = ai_game_presentation::projection::animation::controller_source(
        value.pointer("/program/animation"), value.pointer("/program/game_pause"),
    )?;
    let controller = ai_game_rendering::native_controller_projection::Projection::admit(
        version,
        selection,
        animation.as_deref(),
        resources,
    )?;
    if let Some(controller) = &controller {
        controller.validate_attachments(value)?;
    }
    Ok(controller)
}
pub fn prepare_admitted(admitted: AdmittedSource) -> Result<PreparedSource, String> {
    #[cfg(any(test, feature = "inspection"))]
    admission_work::program();
    let value = admitted.value();
    let scene = admitted.scene();
    rendering_features::admit(value)?;
    let light_probes = ai_game_rendering::native_light_probes::admit_source(value)?;
    ai_game_rendering::native_camera_exposure::admit_source(value)?;
    // Preserve the audio envelope's rejection class before typed program
    // decoding; retain this admitted source for the closure checks below.
    let audio_source = if value["version"] == "native-player/15" {
        Some(crate::source::audio::Admission::prepare(&value)?)
    } else {
        None
    };
    // One typed program serves all cold admission consumers. Borrowed
    // deserialization avoids an intermediate copy of the entire JSON tree.
    let bundle =
        Bundle::deserialize(value).map_err(|e| format!("NATIVE_PLAYER_PROGRAM_INVALID: {e}"))?;
    crate::observation::restore::mark("program-json-conversion");
    if let Some(audio_source) = &audio_source {
        crate::source::ui::admit(&value, &bundle.program, audio_source)?;
    }
    crate::observation::restore::mark("program-ui-admission");
    if bundle.version != "native-player/15"
        && value
            .pointer("/program/audio/version")
            .is_some_and(|v| v == "native-audio-controls/2" || (v == "native-audio-controls/3" || v == "native-audio-controls/4"))
    {
        // Controls2 never widens historical Player envelopes.
        return Err("NATIVE_AUDIO_V2_UNAVAILABLE".into());
    }
    if !matches!(
        bundle.version.as_str(),
        "native-player/2"
            | "native-player/3"
            | "native-player/5"
            | "native-player/7"
            | "native-player/9"
            | "native-player/11"
            | "native-player/13"
            | "native-player/15"
    ) || !matches!(
        scene.get("space").and_then(Value::as_str),
        Some("2d" | "3d" | "mixed")
    ) {
        return Err("NATIVE_PLAYER_UNSUPPORTED: version or Scene space".into());
    }
    if bundle.version == "native-player/2" && !bundle.resources.is_empty() {
        return Err("NATIVE_RESOURCE_VERSION".into());
    }
    if value.get("ui").is_some()
        && !matches!(
            bundle.version.as_str(),
            "native-player/7"
                | "native-player/9"
                | "native-player/11"
                | "native-player/13"
                | "native-player/15"
        )
    {
        return Err("NATIVE_UI_BUNDLE_VERSION".into());
    }
    if bundle.version != "native-player/15"
        && (bundle.version == "native-player/7" || value.get("ui").is_some())
    {
        ai_game_presentation::ui::bundle::validate_source(
            bundle.ui.as_ref().ok_or("NATIVE_UI_BUNDLE_MISSING")?,
            &bundle.program.input_actions,
            Some(&bundle.program.registry),
        )?;
    }
    let resources = ai_game_rendering::native_resources::catalog_selected(
        &bundle.resources,
        supports_audio_resources(&bundle.version),
        supports_image_resources(&bundle.version),
        light_probes,
        ai_game_rendering::native_reflection_probes::admit_source(value)?,
    )?;
    crate::observation::restore::mark("program-resources");
    let controller = admit_controller(
        &bundle.version,
        value,
        value.get("controller").map(|_| &bundle.controller),
        &resources,
    )?;
    crate::observation::restore::mark("program-controller");
    let selected_render = ai_game_rendering::native_point_lights::validate_selection(
        bundle.rendering.as_ref(),
        &bundle.version,
        &bundle.program.registry,
    )?;
    if selected_render {
        ai_game_presentation::projection::sprites::validate_descriptor(&bundle.program.registry, &resources)?;
    }
    if selected_render {
        ai_game_rendering::native_material_selected::validate_descriptor(&bundle.program.registry, &resources)?;
    }
    if selected_render {
        if matches!(value.pointer("/rendering_features/version").and_then(Value::as_str), Some("rendering-mobile3d/3" | "rendering-mobile3d/4" | "rendering-mobile3d/5" | "rendering-mobile3d/6")) {
            let mut far_resources = std::collections::BTreeMap::new();
            for pair in value.pointer("/program/components").and_then(Value::as_array).into_iter().flatten() {
                if pair[1]["component_type"] != "render:mesh-lod" { continue; }
                let id = pair[1]["value"]["farMesh"].as_str().ok_or("NATIVE_MESH_LOD_INVALID")?;
                let resource = resources.get(id).filter(|r| r["kind"] == "mesh").ok_or("NATIVE_MESH_LOD_INVALID")?;
                far_resources.entry(id.to_owned()).or_insert_with(|| resource.clone());
                if far_resources.len() > 64 { return Err("NATIVE_MESH_LOD_INVALID: distinct far meshes".into()); }
            }
            ai_game_rendering::native_mesh_lod::validate_descriptor(&bundle.program.registry, &far_resources)?;
        } else {
            ai_game_rendering::native_mesh_lod::validate_descriptor(&bundle.program.registry, &resources)?;
        }
    }
    if selected_render {
        ai_game_presentation::projection::stream_cells::validate_descriptor(&bundle.program.registry)?;
    }
    let scene_id = scene
        .get("id")
        .and_then(Value::as_str)
        .ok_or("NATIVE_PLAYER_SCENE_INVALID")?
        .to_owned();
    crate::observation::restore::mark("program-render-descriptors");
    let metadata = scene_metadata(&bundle.program, &scene)?;
    let mixed = scene.get("space").and_then(Value::as_str) == Some("mixed");
    if mixed
        && !matches!(
            bundle.program.spatial,
            Some(ai_game_runtime::admission::SpatialMode::Mixed)
        )
    {
        return Err("NATIVE_PLAYER_UNSUPPORTED: mixed requires explicit dual-space model".into());
    }
    crate::observation::restore::mark("program-descriptors-and-metadata");
    let prepared = PreparedSource {
        admitted,
        program: Some(bundle.program),
        version: bundle.version,
        resources,
        controller,
        selected_render,
        scene_id,
        metadata,
        mixed,
    };
    prepared
        .admitted
        .0
        .restored
        .get_or_init(|| restored::Definition::capture(&prepared).ok());
    crate::observation::restore::mark("program-retained-definition-capture");
    Ok(prepared)
}


pub mod audio;
pub mod ui;
// An explicitly present null is invalid native data, not permission to use legacy.
pub fn deserialize_native<'de, D: serde::Deserializer<'de>>(
    deserializer: D,
) -> Result<Option<Value>, D::Error> {
    Value::deserialize(deserializer).map(Some)
}

