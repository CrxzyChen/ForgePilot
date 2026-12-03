//! Domain-owned implementation extracted from the former application root.
use crate::package::PlayerPackage;
use crate::{
    native_audio_validation, 
    native_resource_validation, ui_validation,
};
use serde::Serialize;
use serde_json::Value;
use std::path::Path;
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct VerifyReport {
    pub(crate) ok: bool,
    pub(crate) kind: &'static str,
    pub(crate) project_id: String,
    pub(crate) project_name: String,
    pub(crate) package_version: String,
    pub(crate) scene_space: String,
    pub(crate) object_count: usize,
    pub(crate) module_count: usize,
    pub(crate) ticks_executed: u64,
    pub(crate) script_status: String,
    pub(crate) projection_protocol: String,
    pub(crate) projected_drawable_count: usize,
    pub(crate) validated_image_count: usize,
    pub(crate) validated_mesh_count: usize,
    pub(crate) validated_audio_count: usize,
    pub(crate) renderer: &'static str,
    pub(crate) external_dependencies: Vec<&'static str>,
}

pub(crate) fn verify(package: &PlayerPackage, asset_root: &Path) -> Result<VerifyReport, String> {
    let _mesh_lod=crate::content::mesh_lod_delivery::enter(crate::content::mesh_lod_delivery::open(asset_root,package.mesh_lod_preparation.as_ref())?);
    let _textures = crate::content::texture_delivery::enter(
        crate::content::texture_delivery::open(asset_root, package.texture_preparation.as_ref())?,
    );
    if let Some(program) = &package.runtime.native {
        let verified = ai_game_application::source::verify_controller_resources(
            asset_root,
            program,
            || {
                ai_game_application::source::scenes::admit(program, &package.scene)
                    .map(|(active, _)| active)
            },
            package.runtime.resource_limits(),
        )?;
        let result = crate::diagnostics::execution::observe(program, &package.scene, None)?;
        let validated_audio_count = native_audio_validation::validate(program, asset_root)?;
        let checked_ui_paths = ui_validation::verify_image_paths(program, asset_root)?;
        let resources = native_resource_validation::validate_static_resources(
            program, asset_root, &checked_ui_paths, verified.as_ref(),
            package.runtime.resource_limits().catalog_source_bytes,
        )?;
        return Ok(VerifyReport {
            ok: true,
            kind: "ai-game-player/verify",
            project_id: package.project.id.clone(),
            project_name: package.project.name.clone(),
            package_version: package.project.version.clone(),
            scene_space: package.scene["space"]
                .as_str()
                .ok_or("NATIVE_PLAYER_SCENE_INVALID")?
                .into(),
            object_count: package.scene["objects"].as_array().map_or(0, Vec::len),
            module_count: program["program"]["modules"].as_array().map_or(0, Vec::len),
            ticks_executed: result["tick"]
                .as_u64()
                .ok_or("native Player tick missing")?,
            script_status: "completed".into(),
            projection_protocol: "3.0.0-preview.1".into(),
            projected_drawable_count: result["renderSnapshot"]["payload"]["drawables"]
                .as_array()
                .map_or(0, Vec::len),
            validated_image_count: resources.images,
            validated_mesh_count: resources.meshes
                + verified.as_ref().map_or(0, |v| {
                    v.report["actualMeshDecodes"].as_u64().unwrap_or(0) as usize
                }),
            validated_audio_count,
            renderer: if verified.is_some() {
                "wgpu-controller-resident"
            } else {
                "wgpu-game-runtime"
            },
            external_dependencies: Vec::new(),
        });
    }
    Err("GAME_SDK_REQUIRED: historical player packages are unsupported".into())
}

pub(crate) fn observe_runtime(
    package: &PlayerPackage,
    asset_root: &Path,
    overrides: Option<&Value>,
) -> Result<Value, String> {
    if let Some(program) = &package.runtime.native {
        let verified = ai_game_application::source::verify_controller_resources(
            asset_root,
            program,
            || {
                ai_game_application::source::scenes::admit(program, &package.scene)
                    .map(|(active, _)| active)
            },
            package.runtime.resource_limits(),
        )?;
        let mut result = crate::diagnostics::execution::observe(program, &package.scene, overrides)?;
        if let Some(verified) = &verified {
            result["controller_resources"] = verified.report.clone();
            if let Some(palette) = verified.palette_observation(
                &result["renderSnapshot"],
                result["revision"]
                    .as_str()
                    .ok_or("NATIVE_CONTROLLER_PLAYER_RESOURCE_INVALID")?,
            )? {
                result["controller_palette"] = palette;
            }
        }
        return Ok(result);
    }
    let _ = asset_root;
    Err("GAME_SDK_REQUIRED: historical player packages are unsupported".into())
}
