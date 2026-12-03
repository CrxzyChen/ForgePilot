//! Explicit tool commands, separate from ordinary application assembly.
use crate::diagnostics::package::{observe_runtime, verify};
use crate::diagnostics::snapshot::render_project_snapshot_with_surface;
use crate::package::{load_package, package_path};
use crate::{
    audio_inspection, audio_master,
    entry::{argument_u32, argument_value},
    model_image_inspection, native_audio_device_v2_probe, native_controller_delivery_probe,
    native_controller_gpu_probe, native_controller_lifecycle_probe, native_controller_residency_probe,
    ui_bundle_v3, native_ui_window_v2_probe,
    resource_decode_cost, static_glb, ui_raster_v2_probe,
};
use serde_json::Value;
use serde_json::json;
use std::fs;
use std::path::Path;
use std::path::PathBuf;
pub(crate) fn run(
    arguments: &[std::ffi::OsString],
    quality: ai_game_rendering::quality::Tier,
) -> Result<(), String> {
    if arguments
        .iter()
        .any(|a| a == "--capture-reflection-probes-stdin")
    {
        use std::io::Read;
        let root = argument_value(arguments, "--asset-root")
            .ok_or("REFLECTION_CAPTURE_ASSET_ROOT_REQUIRED")?;
        let output =
            argument_value(arguments, "--output").ok_or("REFLECTION_CAPTURE_OUTPUT_REQUIRED")?;
        let maximum = super::scene_source::MAX_SOURCE + 64 * 1024;
        let mut bytes = Vec::new();
        std::io::stdin()
            .take(maximum + 1)
            .read_to_end(&mut bytes)
            .map_err(|e| e.to_string())?;
        if bytes.len() as u64 > maximum {
            return Err("REFLECTION_CAPTURE_REQUEST_BUDGET".into());
        }
        let request: Value = serde_json::from_slice(&bytes)
            .map_err(|e| format!("REFLECTION_CAPTURE_REQUEST_INVALID:{e}"))?;
        if request.as_object().is_none_or(|v| v.len() != 3)
            || request["version"] != "reflection-probes-capture-request/1"
            || !request["source"].is_object()
            || !request["settings"].is_object()
        {
            return Err("REFLECTION_CAPTURE_REQUEST_INVALID".into());
        }
        println!(
            "{}",
            super::reflection_probes::capture(
                &request["source"],
                &request["settings"],
                &root,
                &output,
                |bytes, root| super::scene_source::project_for_capture(bytes, root)
                    .map(|admitted| admitted.snapshot),
                super::light_probes::write_pair,
            )?
        );
        return Ok(());
    }
    if arguments.iter().any(|a| a == "--bake-light-probes-stdin") {
        use std::io::Read;
        let root =
            argument_value(arguments, "--asset-root").ok_or("LIGHT_PROBE_ASSET_ROOT_REQUIRED")?;
        let output = argument_value(arguments, "--output").ok_or("LIGHT_PROBE_OUTPUT_REQUIRED")?;
        let mut bytes = Vec::new();
        std::io::stdin()
            .take(8 * 1024 * 1024 + 1)
            .read_to_end(&mut bytes)
            .map_err(|e| e.to_string())?;
        if bytes.len() > 8 * 1024 * 1024 {
            return Err("LIGHT_PROBE_BAKE_REQUEST_BUDGET".into());
        }
        let request: Value = serde_json::from_slice(&bytes)
            .map_err(|e| format!("LIGHT_PROBE_BAKE_REQUEST_INVALID:{e}"))?;
        if request.as_object().is_none_or(|v| v.len() != 3)
            || request["version"] != "light-probes-bake-request/1"
            || !request["snapshot"].is_object()
            || !request["settings"].is_object()
        {
            return Err("LIGHT_PROBE_BAKE_REQUEST_INVALID".into());
        }
        println!(
            "{}",
            super::light_probes::bake_snapshot(
                &request["snapshot"],
                &request["settings"],
                &root,
                &output
            )?
        );
        return Ok(());
    }
    if let Some(source) = argument_value(arguments, "--scene-source-preview-stdio") {
        let root =
            argument_value(arguments, "--asset-root").ok_or("SCENE_PREVIEW_ASSET_ROOT_REQUIRED")?;
        let output =
            argument_value(arguments, "--output").ok_or("SCENE_PREVIEW_OUTPUT_REQUIRED")?;
        return super::scene_preview::run_source(&source, &root, &output);
    }
    if let Some(snapshot) = argument_value(arguments, "--scene-preview-stdio") {
        let root =
            argument_value(arguments, "--asset-root").ok_or("SCENE_PREVIEW_ASSET_ROOT_REQUIRED")?;
        let output =
            argument_value(arguments, "--output").ok_or("SCENE_PREVIEW_OUTPUT_REQUIRED")?;
        return super::scene_preview::run(&snapshot, &root, &output);
    }
    if arguments.iter().any(|a| a == "--preview-environment-stdin") {
        use std::io::Read;
        let mut bytes = Vec::new();
        std::io::stdin()
            .take(16385)
            .read_to_end(&mut bytes)
            .map_err(|e| e.to_string())?;
        if bytes.len() > 16384 {
            return Err("ENVIRONMENT_PRESET_BUDGET".into());
        }
        let preset: Value = serde_json::from_slice(&bytes).map_err(|e| e.to_string())?;
        let output =
            argument_value(arguments, "--output").ok_or("ENVIRONMENT_PREVIEW_OUTPUT_REQUIRED")?;
        println!("{}", super::environment::preview(&preset, &output)?);
        return Ok(());
    }
    if let Some(package) = argument_value(arguments, "--prepare-model-textures") {
        println!(
            "{}",
            crate::content::texture_delivery::prepare(&package, |p| crate::package::load_package(
                p
            )
            .map(|_| ()))?
        );
        return Ok(());
    }
    if arguments
        .iter()
        .any(|argument| argument == "--inspect-static-glb-stdin")
    {
        use std::io::Read;
        let mut bytes = Vec::new();
        std::io::stdin()
            .take((static_glb::MAX_BYTES + 1) as u64)
            .read_to_end(&mut bytes)
            .map_err(|e| e.to_string())?;
        return resource_decode_cost::inspect(&arguments, bytes, |bytes| {
            let model = static_glb::decode(&bytes)?;
            Ok(
                json!({"kind":"static-glb", "parts":model.parts.len(), "triangles":model.parts.iter().map(|part|part.vertices.len()/3).sum::<usize>(), "images":model.images.len(), "gpuRendered":false}),
            )
        });
    }
    if arguments
        .iter()
        .any(|argument| argument == "--inspect-model-image-stdin")
    {
        use std::io::Read;
        let mut bytes = Vec::new();
        std::io::stdin()
            .take((model_image_inspection::MAX_INPUT_BYTES + 1) as u64)
            .read_to_end(&mut bytes)
            .map_err(|_| "MODEL_IMAGE_INPUT_FAILED")?;
        return resource_decode_cost::inspect(&arguments, bytes, |bytes| {
            model_image_inspection::inspect_model_image(&bytes)
        });
    }
    if let Some(budget) = argument_value(&arguments, "--inspect-ui-image-v2-stdin") {
        use std::io::Read;
        let budget = budget
            .to_str()
            .and_then(|v| v.parse::<u64>().ok())
            .filter(|n| *n <= model_image_inspection::UI_V2_MAX_DECODED_BYTES)
            .ok_or("NATIVE_UI_IMAGE_BUDGET_INVALID")?;
        let mut bytes = Vec::new();
        std::io::stdin()
            .take((model_image_inspection::UI_V2_MAX_INPUT_BYTES + 1) as u64)
            .read_to_end(&mut bytes)
            .map_err(|_| "NATIVE_UI_IMAGE_INPUT_FAILED")?;
        return resource_decode_cost::inspect(&arguments, bytes, |bytes| {
            model_image_inspection::inspect_ui_image_v2(&bytes, budget)
        });
    }
    if let Some(root) = argument_value(&arguments, "--inspect-ui-bundle-v3-stdin") {
        use std::io::Read;
        let mut bytes = Vec::new();
        std::io::stdin()
            .take(128 * 1024 * 1024 + 1)
            .read_to_end(&mut bytes)
            .map_err(|error| error.to_string())?;
        if bytes.len() > 128 * 1024 * 1024 {
            return Err("NATIVE_UI_BUNDLE_REQUEST_LIMIT".into());
        }
        let result = ui_bundle_v3::inspect::<crate::ui_files::UiFiles>(&bytes, Path::new(&root))?;
        println!(
            "{}",
            serde_json::to_string(&result).map_err(|error| error.to_string())?
        );
        return Ok(());
    }
    if let Some(root) = argument_value(&arguments, "--inspect-ui-raster-v2-stdin") {
        use std::io::Read;
        let output = argument_value(&arguments, "--ui-raster-output")
            .ok_or("NATIVE_UI_RASTER_OUTPUT_REQUIRED")?;
        let mut bytes = Vec::new();
        std::io::stdin()
            .take(128 * 1024 * 1024 + 1)
            .read_to_end(&mut bytes)
            .map_err(|e| e.to_string())?;
        if bytes.len() > 128 * 1024 * 1024 {
            return Err("NATIVE_UI_RASTER_REQUEST_LIMIT".into());
        }
        let result = ui_raster_v2_probe::inspect(&bytes, Path::new(&root), Path::new(&output))?;
        println!(
            "{}",
            serde_json::to_string(&result).map_err(|e| e.to_string())?
        );
        return Ok(());
    }
    if let Some(root) = argument_value(&arguments, "--inspect-audio-device-v2-stdin") {
        use std::io::Read;
        let use_port = arguments.iter().any(|a| a == "--audio-device-port");
        let use_host = arguments.iter().any(|a| a == "--audio-app-host");
        let output = argument_value(&arguments, "--audio-device-output")
            .ok_or("NATIVE_AUDIO_DEVICE_OUTPUT_REQUIRED")?;
        let mut bytes = Vec::new();
        std::io::stdin()
            .take(4 * 1024 * 1024 + 1)
            .read_to_end(&mut bytes)
            .map_err(|e| e.to_string())?;
        if bytes.len() > 4 * 1024 * 1024 {
            return Err("NATIVE_AUDIO_DEVICE_REQUEST_LIMIT".into());
        }
        let result = std::thread::Builder::new()
            .name("native-audio-device-probe".into())
            .spawn(move || {
                native_audio_device_v2_probe::inspect(
                    &bytes,
                    Path::new(&root),
                    Path::new(&output),
                    use_port || use_host,
                    use_host,
                )
            })
            .map_err(|e| e.to_string())?
            .join()
            .map_err(|_| "NATIVE_AUDIO_DEVICE_PROBE_PANIC")??;
        println!(
            "{}",
            serde_json::to_string(&result).map_err(|e| e.to_string())?
        );
        return Ok(());
    }
    if let Some(root) = argument_value(&arguments, "--inspect-ui-window-v2-stdin") {
        use std::io::Read;
        let output = argument_value(&arguments, "--ui-window-output")
            .ok_or("NATIVE_UI_WINDOW_OUTPUT_REQUIRED")?;
        let mut bytes = Vec::new();
        std::io::stdin()
            .take(128 * 1024 * 1024 + 1)
            .read_to_end(&mut bytes)
            .map_err(|e| e.to_string())?;
        if bytes.len() > 128 * 1024 * 1024 {
            return Err("NATIVE_UI_WINDOW_REQUEST_LIMIT".into());
        }
        let result =
            native_ui_window_v2_probe::inspect(&bytes, Path::new(&root), Path::new(&output))?;
        println!(
            "{}",
            serde_json::to_string(&result).map_err(|e| e.to_string())?
        );
        return Ok(());
    }
    if let Some(spec) = argument_value(&arguments, "--master-audio-stdin") {
        use std::io::{Read, Write};
        let spec: audio_master::AudioMasterSpec =
            serde_json::from_str(spec.to_str().ok_or("AUDIO_MASTER_SPEC_INVALID")?)
                .map_err(|_| "AUDIO_MASTER_SPEC_INVALID")?;
        let mut bytes = Vec::new();
        std::io::stdin()
            .take((audio_inspection::MAX_INPUT_BYTES + 1) as u64)
            .read_to_end(&mut bytes)
            .map_err(|_| "AUDIO_INPUT_FAILED")?;
        let wav = audio_master::master_audio(bytes, &spec)?;
        std::io::stdout()
            .write_all(&wav)
            .map_err(|_| "AUDIO_OUTPUT_FAILED")?;
        return Ok(());
    }
    if arguments
        .iter()
        .any(|argument| argument == "--inspect-audio-stdin")
    {
        use std::io::Read;
        let mut bytes = Vec::new();
        std::io::stdin()
            .take((audio_inspection::MAX_INPUT_BYTES + 1) as u64)
            .read_to_end(&mut bytes)
            .map_err(|_| "AUDIO_INPUT_FAILED")?;
        return resource_decode_cost::inspect(&arguments, bytes, audio_inspection::inspect_audio);
    }
    if let Some(snapshot_path) = argument_value(&arguments, "--render-snapshot") {
        let asset_root = argument_value(&arguments, "--asset-root")
            .ok_or_else(|| "--render-snapshot requires --asset-root".to_owned())?;
        let output = argument_value(&arguments, "--output")
            .ok_or_else(|| "--render-snapshot requires --output".to_owned())?;
        let texture_package = argument_value(arguments, "--package")
            .map(|path| {
                if path
                    .parent()
                    .ok_or("TEXTURE_DELIVERY_ROOT")?
                    .canonicalize()
                    .map_err(|e| e.to_string())?
                    != asset_root.canonicalize().map_err(|e| e.to_string())?
                {
                    return Err("TEXTURE_DELIVERY_ROOT_MISMATCH".into());
                }
                load_package(&path)
            })
            .transpose()?;
        let _presentation_scope = texture_package.as_ref().map(|p| p.runtime.enter_presentation_budget());
        let _mesh_lod = crate::content::mesh_lod_delivery::enter(
            crate::content::mesh_lod_delivery::open(&asset_root,
                texture_package.as_ref().and_then(|p| p.mesh_lod_preparation.as_ref()))?);
        let _textures =
            crate::content::texture_delivery::enter(crate::content::texture_delivery::open(
                &asset_root,
                texture_package
                    .as_ref()
                    .and_then(|p| p.texture_preparation.as_ref()),
            )?);
        let snapshot: Value = serde_json::from_slice(
            &fs::read(&snapshot_path)
                .map_err(|error| format!("failed to read snapshot: {error}"))?,
        )
        .map_err(|error| format!("failed to parse snapshot: {error}"))?;
        let features=texture_package.as_ref().and_then(|p|p.runtime.native.as_ref()).map(ai_game_application::source::rendering_features::admit).transpose()?.flatten();
        if let Some(selection)=render_project_snapshot_with_surface(
            &snapshot,
            &asset_root,
            &output,
            argument_u32(&arguments, "--width", 1280),
            argument_u32(&arguments, "--height", 720),
            quality,
            features,
            texture_package.as_ref().and_then(|p|p.runtime.resource_budget.as_ref()),
            texture_package.as_ref().and_then(|p|p.shadow_focus.clone()),
            texture_package.as_ref().and_then(|p|p.camera_surface.clone()),
        )?{println!("{}",json!({"renderingFeatures":selection}));}
        return Ok(());
    }
    let verify_only = arguments.iter().any(|argument| argument == "--verify");
    let explicit = argument_value(&arguments, "--package");
    let path = package_path(explicit.as_deref())?;
    let package = load_package(&path)?;
    let _presentation_scope = package.runtime.enter_presentation_budget();
    if !verify_only && !arguments.iter().any(|a|a=="--observe-runtime") && package.runtime.native.as_ref().is_some_and(|n|n.get("rendering_features").is_some()) {return Err("RENDER_FEATURE_LEGACY_PROBE_UNAVAILABLE".into());}

    if let Some(output) = argument_value(&arguments, "--observe-controller-lifecycle") {
        let output = PathBuf::from(output);
        let root = path.parent().ok_or("player package has no asset root")?;
        let request = argument_value(&arguments, "--request")
            .ok_or("NATIVE_CONTROLLER_PLAYER_LIFECYCLE_REQUEST_REQUIRED")?;
        let request: Value = serde_json::from_slice(&fs::read(request).map_err(|e| e.to_string())?)
            .map_err(|e| e.to_string())?;
        let report = native_controller_lifecycle_probe::observe(package, root, &request, &output)?;
        fs::write(
            output,
            serde_json::to_vec(&report).map_err(|e| e.to_string())?,
        )
        .map_err(|e| e.to_string())?;
        return Ok(());
    }
    if let Some(output) = argument_value(&arguments, "--observe-controller-delivery") {
        let output = PathBuf::from(output);
        let program = package
            .runtime
            .native
            .as_ref()
            .ok_or("NATIVE_CONTROLLER_DELIVERY_SELECTION")?;
        let root = path.parent().ok_or("player package has no asset root")?;
        let request =
            argument_value(&arguments, "--request").ok_or("NATIVE_CONTROLLER_DELIVERY_REQUEST")?;
        let request: Value = serde_json::from_slice(&fs::read(request).map_err(|e| e.to_string())?)
            .map_err(|e| e.to_string())?;
        let report =
            native_controller_delivery_probe::observe(root, program, &package.scene, &request)?;
        fs::write(
            output,
            serde_json::to_vec(&report).map_err(|e| e.to_string())?,
        )
        .map_err(|e| e.to_string())?;
        return Ok(());
    }
    if let Some(output) = argument_value(&arguments, "--observe-controller-residency") {
        let output = PathBuf::from(output);
        let program = package
            .runtime
            .native
            .as_ref()
            .ok_or("NATIVE_CONTROLLER_PLAYER_RESIDENCY_SELECTION_REQUIRED")?;
        let root = path.parent().ok_or("player package has no asset root")?;
        let request = argument_value(&arguments, "--request")
            .ok_or("NATIVE_CONTROLLER_PLAYER_RESIDENCY_REQUEST_REQUIRED")?;
        let request: Value = serde_json::from_slice(&fs::read(request).map_err(|e| e.to_string())?)
            .map_err(|e| e.to_string())?;
        let report = native_controller_residency_probe::observe(
            root,
            program,
            &package.scene,
            &request,
            &output,
        )?;
        fs::write(
            output,
            serde_json::to_vec(&report).map_err(|e| e.to_string())?,
        )
        .map_err(|e| e.to_string())?;
        return Ok(());
    }
    if let Some(output) = argument_value(&arguments, "--observe-controller-gpu") {
        let output = PathBuf::from(output);
        let program = package
            .runtime
            .native
            .as_ref()
            .ok_or("NATIVE_CONTROLLER_PLAYER_GPU_SELECTION_REQUIRED")?;
        let root = path.parent().ok_or("player package has no asset root")?;
        let verified = ai_game_application::source::verify_controller_resources(
            root,
            program,
            || {
                ai_game_application::source::scenes::admit(program, &package.scene)
                    .map(|(active, _)| active)
            },
            package.runtime.resource_limits(),
        )?
        .ok_or("NATIVE_CONTROLLER_PLAYER_GPU_SELECTION_REQUIRED")?;
        let request = argument_value(&arguments, "--request")
            .ok_or("NATIVE_CONTROLLER_PLAYER_GPU_REQUEST_REQUIRED")?;
        let request: Value = serde_json::from_slice(&fs::read(request).map_err(|e| e.to_string())?)
            .map_err(|e| e.to_string())?;
        let result = crate::diagnostics::execution::observe(program, &package.scene, Some(&request))?;
        let (version, frame) = verified
            .owned_frame(
                &result["renderSnapshot"],
                result["revision"]
                    .as_str()
                    .ok_or("NATIVE_CONTROLLER_PLAYER_GPU_INVALID")?,
            )?
            .ok_or("NATIVE_CONTROLLER_PLAYER_GPU_SELECTION_REQUIRED")?;
        let (mut report, bytes) = native_controller_gpu_probe::probe(version, &frame)?;
        let binary = output.with_extension("vertices.bin");
        use sha2::{Digest, Sha256};
        report["tick"] = result["tick"].clone();
        report["vertexHash"] = json!(format!("{:x}", Sha256::digest(&bytes)));
        report["vertexBytes"] = json!(bytes.len());
        report["controllerResources"] = verified.report.clone();
        report["renderSnapshot"] = result["renderSnapshot"].clone();
        report["palette"] = version.palette.observation(&frame);
        if let Some(parent) = output.parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        fs::write(binary, bytes).map_err(|e| e.to_string())?;
        fs::write(
            output,
            serde_json::to_vec(&report).map_err(|e| e.to_string())?,
        )
        .map_err(|e| e.to_string())?;
        return Ok(());
    }
    if let Some(output) = argument_value(&arguments, "--observe-runtime") {
        let overrides = argument_value(&arguments, "--request")
            .map(|request_path| {
                serde_json::from_slice::<Value>(
                    &fs::read(request_path)
                        .map_err(|error| format!("failed to read observation request: {error}"))?,
                )
                .map_err(|error| format!("failed to parse observation request: {error}"))
            })
            .transpose()?;
        let result = observe_runtime(
            &package,
            path.parent().ok_or("player package has no asset root")?,
            overrides.as_ref(),
        )?;
        if let Some(parent) = output.parent() {
            fs::create_dir_all(parent)
                .map_err(|error| format!("failed to create observation output: {error}"))?;
        }
        fs::write(
            output,
            serde_json::to_vec_pretty(&result).map_err(|error| error.to_string())?,
        )
        .map_err(|error| format!("failed to write observation output: {error}"))?;
        return Ok(());
    }
    if verify_only {
        println!(
            "{}",
            serde_json::to_string(&verify(
                &package,
                path.parent()
                    .ok_or_else(|| "player package has no asset root".to_owned())?,
            )?)
            .map_err(|error| error.to_string())?
        );
        return Ok(());
    }
    Err("PLAYER_TOOL_SELECTION_REQUIRED".into())
}

pub(crate) fn selected(arguments: &[std::ffi::OsString]) -> bool {
    arguments.iter().filter_map(|a| a.to_str()).any(|a| {
        matches!(
            a,
            "--inspect-static-glb-stdin"
                | "--bake-light-probes-stdin"
                | "--capture-reflection-probes-stdin"
                | "--prepare-model-textures"
                | "--inspect-model-image-stdin"
                | "--inspect-ui-image-v2-stdin"
                | "--inspect-ui-bundle-v3-stdin"
                | "--inspect-ui-raster-v2-stdin"
                | "--inspect-audio-device-v2-stdin"
                | "--inspect-ui-window-v2-stdin"
                | "--master-audio-stdin"
                | "--inspect-audio-stdin"
                | "--render-snapshot"
                | "--scene-preview-stdio"
                | "--scene-source-preview-stdio"
                | "--preview-environment-stdin"
                | "--observe-controller-lifecycle"
                | "--observe-controller-delivery"
                | "--observe-controller-residency"
                | "--observe-controller-gpu"
                | "--observe-runtime"
                | "--verify"
        )
    })
}
