//! Offline capture of an admitted ordinary compiled source. Scene rendering,
//! resources and HDR shading are the same Player implementation; only the
//! explicitly selected static geometry is drawn into six temporary cameras.
use crate::visual::{
    draw::RenderItem,
    snapshot::{snapshot_camera, snapshot_scene3d},
};
use crate::{native_reflection_probes as binding, visual::reflection_probe_data as data};
use glam::{Mat4, Vec3};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, BTreeSet},
    path::{Path, PathBuf},
    time::{Duration, Instant},
};

#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct ProbeSettings {
    id: String,
    capture_position: [f32; 3],
    box_min: [f32; 3],
    box_max: [f32; 3],
    blend_distance: f32,
    intensity: f32,
}
impl ProbeSettings {
    fn empty(&self) -> data::Probe {
        data::Probe {
            id: self.id.clone(),
            capture_position: self.capture_position,
            box_min: self.box_min,
            box_max: self.box_max,
            blend_distance: self.blend_distance,
            intensity: self.intensity,
            rgba16: Vec::new(),
        }
    }
}
#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Settings {
    version: String,
    contributors: Vec<String>,
    probes: Vec<ProbeSettings>,
    near: f32,
    far: f32,
}
impl Settings {
    fn parse(value: &Value) -> Result<Self, String> {
        if crate::input_charge::value_bytes(value, 64 * 1024).is_err() {
            return Err("REFLECTION_CAPTURE_SETTINGS_BUDGET".into());
        }
        let out: Self = serde_json::from_value(value.clone())
            .map_err(|_| "REFLECTION_CAPTURE_SETTINGS_INVALID")?;
        let mut ids = BTreeSet::new();
        if out.version != "reflection-probes-capture/1"
            || out.contributors.is_empty()
            || out.contributors.len() > 1024
            || out.probes.is_empty()
            || out.probes.len() > data::MAX_PROBES
            || out
                .contributors
                .iter()
                .any(|id| id.len() > 256 || !ai_game_core::semantic_id(id) || !ids.insert(id))
            || !out.near.is_finite()
            || out.near < 0.001
            || !out.far.is_finite()
            || out.near >= out.far
            || out.far > 100_000.
        {
            return Err("REFLECTION_CAPTURE_SETTINGS_INVALID".into());
        }
        let mut ids = BTreeSet::new();
        for p in &out.probes {
            if !ids.insert(&p.id) {
                return Err("REFLECTION_CAPTURE_SETTINGS_INVALID".into());
            }
            p.empty().validate_settings()?;
        }
        Ok(out)
    }
}

fn face_axes(face: usize) -> (Vec3, Vec3) {
    match face {
        0 => (Vec3::X, Vec3::Y),
        1 => (Vec3::NEG_X, Vec3::Y),
        2 => (Vec3::Y, Vec3::NEG_Z),
        3 => (Vec3::NEG_Y, Vec3::Z),
        4 => (Vec3::Z, Vec3::Y),
        _ => (Vec3::NEG_Z, Vec3::Y),
    }
}
fn camera(probe: &ProbeSettings, settings: &Settings, face: usize) -> Value {
    let (forward, up) = face_axes(face);
    let matrix =
        glam::camera::rh::view::look_to_mat4(Vec3::from_array(probe.capture_position), forward, up)
            .inverse();
    json!({"id":"capture:reflection-camera","space":"3d","primary":true,"worldMatrix":matrix.to_cols_array(),"verticalFovRadians":std::f32::consts::FRAC_PI_2,"near":settings.near,"far":settings.far,
        "imaging":{"version":"native-camera-imaging/1","toneMapping":"linear","exposureEV":0}})
}
fn cube_face(mut pixels: Vec<u16>) -> Result<Vec<u16>, String> {
    let side = data::RESOLUTION as usize;
    if pixels.len() != side * side * 4 {
        return Err("REFLECTION_CAPTURE_FACE_SIZE".into());
    }
    // Ordinary RH cameras preserve winding. Cube sampling uses the opposite
    // horizontal face convention, so transpose that convention after readback;
    // never mirror the render view and accidentally change face culling.
    for y in 0..side {
        for x in 0..side / 2 {
            for c in 0..4 {
                pixels.swap((y * side + x) * 4 + c, (y * side + side - 1 - x) * 4 + c);
            }
        }
    }
    Ok(pixels)
}

fn dependency(
    used: &mut BTreeMap<String, Value>,
    reference: &Value,
    catalog: &[Value],
) -> Result<(), String> {
    data::validate_dependency(reference)?;
    let id = reference["id"]
        .as_str()
        .ok_or("REFLECTION_PROBE_DEPENDENCY_INVALID")?;
    let mut matches = catalog.iter().filter(|r| r["id"].as_str() == Some(id));
    if matches.next() != Some(reference) || matches.next().is_some() {
        return Err("REFLECTION_PROBE_DEPENDENCY_VERSION_MISMATCH".into());
    }
    if used
        .insert(id.into(), reference.clone())
        .is_some_and(|old| old != *reference)
        || used.len() > 128
    {
        return Err("REFLECTION_PROBE_DEPENDENCY_CLOSURE_MISMATCH".into());
    }
    Ok(())
}
fn static_source(
    source: &Value,
    full: &Value,
    settings: &Settings,
) -> Result<(Value, data::Source), String> {
    let rows = full["payload"]["drawables"]
        .as_array()
        .ok_or("REFLECTION_CAPTURE_DRAWABLES")?;
    let catalog = full["payload"]["resources"]
        .as_array()
        .ok_or("REFLECTION_CAPTURE_RESOURCES")?;
    let components = source
        .pointer("/native/program/components")
        .and_then(Value::as_array);
    let mut dynamic = BTreeSet::new();
    for row in components.into_iter().flatten() {
        let kind = row[1]["component_type"].as_str().unwrap_or("");
        if kind.starts_with("animation:")
            || (matches!(kind, "physics:rigidbody3d" | "physics:rigidbody2d")
                && row[1]["value"]["bodyType"] != "static")
        {
            if let Some(id) = row[0]["object"].as_str() {
                dynamic.insert(id);
            }
        }
    }
    for row in source
        .pointer("/native/controller/attachments/bindings")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
    {
        if let Some(id) = row["object"].as_str() {
            dynamic.insert(id);
        }
    }
    let mut selected = Vec::new();
    let mut contributors = Vec::new();
    let mut used = BTreeMap::new();
    for id in &settings.contributors {
        let mut found = rows.iter().filter(|row| row["id"].as_str() == Some(id));
        let row = found
            .next()
            .ok_or("REFLECTION_CAPTURE_CONTRIBUTOR_MISSING")?;
        if found.next().is_some() {
            return Err("REFLECTION_CAPTURE_CONTRIBUTOR_DUPLICATE".into());
        }
        binding::static_contributor(row)?;
        let states = source
            .pointer("/native/program/object_states")
            .and_then(Value::as_object);
        let mut ancestor = row["objectId"].as_str();
        let mut seen = BTreeSet::new();
        while let Some(object) = ancestor {
            if dynamic.contains(object) || !seen.insert(object) {
                return Err("REFLECTION_PROBE_CONTRIBUTOR_UNSUPPORTED".into());
            }
            ancestor = states
                .and_then(|states| states.get(object))
                .and_then(|state| state["parent"].as_str());
        }
        for field in ["asset", "texture"] {
            if let Some(r) = row.get(field) {
                dependency(&mut used, r, catalog)?;
            }
        }
        for field in ["normalTexture", "metallicRoughnessTexture"] {
            if let Some(r) = row["materialBinding"].get(field) {
                dependency(&mut used, r, catalog)?;
            }
        }
        contributors.push(data::Contributor {
            id: id.clone(),
            signature: binding::signature(row),
        });
        selected.push(row.clone());
    }
    for light in full["payload"]["lights"].as_array().into_iter().flatten() {
        if let Some(env) = light.get("environment") {
            dependency(&mut used, &env["image"], catalog)?;
        }
        if let Some(probes) = light.get("lightProbes") {
            crate::native_light_probes::Binding::parse(probes)?;
            dependency(&mut used, &probes["resource"], catalog)?;
        }
    }
    let source = data::Source {
        contributors,
        lighting_hash: binding::lighting_signature(full)?,
        dependencies: used.into_values().collect(),
    };
    source.validate()?;
    let mut selected_snapshot = full.clone();
    selected_snapshot["payload"]["drawables"] = json!(selected);
    selected_snapshot["payload"]
        .as_object_mut()
        .ok_or("REFLECTION_CAPTURE_PAYLOAD")?
        .remove("controller");
    Ok((selected_snapshot, source))
}
fn paths(root: &Path, output: &Path) -> Result<(PathBuf, PathBuf), String> {
    let name = output
        .file_name()
        .and_then(|s| s.to_str())
        .filter(|s| s.ends_with(".reflection-probes.json"))
        .ok_or("REFLECTION_CAPTURE_OUTPUT_PATH")?;
    let parent = output
        .parent()
        .ok_or("REFLECTION_CAPTURE_OUTPUT_PATH")?
        .canonicalize()
        .map_err(|e| e.to_string())?;
    if parent.starts_with(root) {
        return Err("REFLECTION_CAPTURE_OUTPUT_MUST_BE_OUTSIDE_PROJECT".into());
    }
    let out = parent.join(name);
    let sidecar = parent.join(format!("{name}.source.json"));
    if out.exists() || sidecar.exists() {
        return Err("REFLECTION_CAPTURE_OUTPUT_EXISTS".into());
    }
    Ok((out, sidecar))
}
pub fn capture(
    source: &Value,
    settings: &Value,
    root: &Path,
    output: &Path,
    admit: impl FnOnce(&[u8], &Path) -> Result<Value, String>,
    write_pair: impl FnOnce(&Path, &Path, &[u8], &[u8]) -> Result<(), String>,
) -> Result<Value, String> {
    let settings = Settings::parse(settings)?;
    let root = root.canonicalize().map_err(|e| e.to_string())?;
    let (output, sidecar) = paths(&root, output)?;
    let bytes = serde_json::to_vec(source).map_err(|e| e.to_string())?;
    let admitted = admit(&bytes, &root)?;
    let snapshot_hash = binding::signature(&admitted);
    let mut full = admitted;
    let ordinary_clear = crate::visual::snapshot::snapshot_3d_clear(&full);
    let (mut selected, bake_source) = static_source(source, &full, &settings)?;
    // This explicit capture consumes no controller palette or dynamic actors.
    // Keep full detached static rows for A1 source validation, while only the
    // declared selection enters the geometry/visibility/render passes.
    for snapshot in [&mut full, &mut selected] {
        snapshot["payload"]
            .as_object_mut()
            .ok_or("REFLECTION_CAPTURE_PAYLOAD")?
            .remove("controller");
        for light in snapshot["payload"]["lights"]
            .as_array_mut()
            .into_iter()
            .flatten()
        {
            light
                .as_object_mut()
                .ok_or("REFLECTION_CAPTURE_LIGHTS")?
                .remove("reflectionProbes");
        }
    }
    crate::visual::validation::validate_snapshot_resource_references(&selected)?;
    crate::visual::validation::validate_snapshot_images(&selected, &root)?;
    crate::visual::validation::validate_snapshot_meshes(&selected, &root)?;
    let items = crate::visual::snapshot::snapshot_render_items(&selected)?;
    if items.len()!=settings.contributors.len() || items.iter().any(|i|!matches!(i,RenderItem::Mesh3D(m) if m.animation.is_none() && m.terrain.is_none() && m.sprite_surface.is_none() && m.variant_meshes.is_empty() && m.lod_mesh_keys.is_empty())) {return Err("REFLECTION_PROBE_CONTRIBUTOR_UNSUPPORTED".into());}
    let mut renderer = pollster::block_on(crate::Renderer::offscreen(
        data::RESOLUTION,
        data::RESOLUTION,
    ))?;
    renderer.scene_pipeline.required_mut()?.quality = crate::quality::Tier::High;
    renderer.scene_pipeline.required_mut()?.shadow.settings = crate::shadow::ShadowSettings::from_snapshot(&full)?;
    let mut probes = Vec::with_capacity(settings.probes.len());
    let mut faces_report = Vec::new();
    for p in &settings.probes {
        let mut faces = Vec::with_capacity((data::RESOLUTION * data::RESOLUTION * 6 * 4) as usize);
        for face in 0..6 {
            full["payload"]["cameras"] = json!([camera(p, &settings, face)]);
            renderer.clear_color = ordinary_clear;
            renderer.configure_scene_output(Some(&full))?;
            let deadline = Instant::now() + Duration::from_secs(30);
            let mut complete = false;
            for _ in 0..30_000 {
                if renderer.render(
                    &items,
                    snapshot_camera(&full, data::RESOLUTION, data::RESOLUTION),
                    snapshot_scene3d(&full, data::RESOLUTION, data::RESOLUTION)?,
                    &root,
                    None,
                )? {
                    complete = true;
                    break;
                }
                if Instant::now() > deadline {
                    break;
                }
                std::thread::sleep(Duration::from_millis(1));
            }
            if !complete {
                return Err("REFLECTION_CAPTURE_FRAME_INCOMPLETE".into());
            }
            for item in &items {
                if let RenderItem::Mesh3D(mesh) = item {
                    if renderer
                        .scene
                        .resources
                        .gpu
                        .mesh_cache
                        .get(&mesh.cache_key)
                        .is_some_and(|binding| {
                            binding.parts.iter().any(|p| {
                                p.water.is_some()
                                    || p.animated_bounds.is_some()
                                    || p.graph.as_ref().is_some_and(|g| g.uses_time)
                            })
                        })
                    {
                        return Err("REFLECTION_PROBE_CONTRIBUTOR_UNSUPPORTED".into());
                    }
                }
            }
            let pixels = cube_face(renderer.capture_hdr_linear()?)?;
            faces_report.push(json!({"probe":p.id,"face":face,"rgba16Sha256":format!("{:x}",Sha256::digest(bytemuck::cast_slice(&pixels))),"halfValues":pixels.len()}));
            faces.extend(pixels);
        }
        let mut probe = p.empty();
        probe.rgba16 = super::reflection_prefilter::filter(&renderer, &faces)?;
        probes.push(probe);
    }
    let data = data::Resource {
        version: data::VERSION.into(),
        baker_version: data::BAKER_VERSION.into(),
        source: bake_source,
        resolution: data::RESOLUTION,
        mip_count: data::MIP_COUNT,
        layout: "mip-face-row-rgba16".into(),
        probes,
    };
    data.validate()?;
    let data_bytes = serde_json::to_vec(&data).map_err(|e| e.to_string())?;
    let report = json!({"version":"reflection-probes-capture-report/1","bakerVersion":data::BAKER_VERSION,"resourceHash":format!("{:x}",Sha256::digest(&data_bytes)),"resourceBytes":data_bytes.len(),"gpuBytes":data.gpu_bytes()?,"cpuBytes":data.cpu_bytes()?,"sourceHash":format!("{:x}",Sha256::digest(&bytes)),"snapshotHash":snapshot_hash,"faces":faces_report,"linearHdr":true,"ggxSamples":128,"quality":"high","linearClearColor":[ordinary_clear.r,ordinary_clear.g,ordinary_clear.b,ordinary_clear.a],"clearSource":"snapshot_3d_clear(original authored source camera); existing helper fallback if absent","skyBackground":"ordinary scene clear; static environment image is lighting only","source":data.source,"settings":settings});
    let sidecar_bytes=serde_json::to_vec(&json!({"version":"reflection-probes-capture-source/1","source":source,"settings":settings,"report":report})).map_err(|e|e.to_string())?;
    write_pair(&output, &sidecar, &data_bytes, &sidecar_bytes)?;
    Ok(report)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn static_capture_selection_rejects_dynamic_ancestors_without_erasing_source() {
        let settings = Settings::parse(&json!({"version":"reflection-probes-capture/1",
            "contributors":["render:wall"],"near":0.05,"far":80,
            "probes":[{"id":"probe:room","capturePosition":[0,1,0],
                "boxMin":[-2,-1,-2],"boxMax":[2,3,2],"blendDistance":1,"intensity":1}]}))
        .unwrap();
        let mut source = json!({"native":{"program":{"components":[
            [{"object":"object:actor","component":"component:clock"},{"component_type":"animation:clock","value":{}}],
            [{"object":"object:door","component":"component:body"},{"component_type":"physics:rigidbody3d","value":{"bodyType":"kinematic"}}]
        ],"object_states":{"object:wall":{"parent":null},"object:handle":{"parent":"object:door"}}}}});
        let full = json!({"payload":{"resources":[],"lights":[],"controller":{"version":"retained"},
            "drawables":[{"id":"render:wall","objectId":"object:wall","primitive":"mesh3d"},
                {"id":"render:actor","objectId":"object:actor","primitive":"mesh3d","animation":{}}]}});
        let original_source = source.clone();
        let original_full = full.clone();
        let (selected, admitted) = static_source(&source, &full, &settings).unwrap();
        assert_eq!(
            selected["payload"]["drawables"].as_array().unwrap().len(),
            1
        );
        assert!(selected["payload"].get("controller").is_none());
        assert_eq!(
            admitted.contributors[0].signature,
            binding::signature(&full["payload"]["drawables"][0])
        );
        assert_eq!(source, original_source);
        assert_eq!(full, original_full);
        for parent in ["object:actor", "object:handle"] {
            source["native"]["program"]["object_states"]["object:wall"]["parent"] = json!(parent);
            assert_eq!(
                static_source(&source, &full, &settings).unwrap_err(),
                "REFLECTION_PROBE_CONTRIBUTOR_UNSUPPORTED"
            );
        }
        source = original_source;
        source["native"]["controller"] =
            json!({"attachments":{"bindings":[{"object":"object:wall"}]}});
        assert_eq!(
            static_source(&source, &full, &settings).unwrap_err(),
            "REFLECTION_PROBE_CONTRIBUTOR_UNSUPPORTED"
        );
    }
    #[test]
    fn six_rh_capture_views_match_cube_face_orientation_after_pixel_flip() {
        let settings = Settings {
            version: "reflection-probes-capture/1".into(),
            contributors: vec!["render:wall".into()],
            probes: vec![],
            near: 0.05,
            far: 100.,
        };
        let probe = ProbeSettings {
            id: "probe:room".into(),
            capture_position: [0.; 3],
            box_min: [-2.; 3],
            box_max: [2.; 3],
            blend_distance: 1.,
            intensity: 1.,
        };
        for face in 0..6 {
            let c = camera(&probe, &settings, face);
            let header = json!({"payload":{"cameras":[c]}});
            let view = snapshot_scene3d(&header, 64, 64).unwrap();
            let inv = Mat4::from_cols_array_2d(&view.view_projection).inverse();
            for [x, y] in [[0., 0.], [-0.75, 0.5], [0.5, -0.75]] {
                let ray = inv.project_point3(Vec3::new(-x, -y, 0.5)).normalize();
                let expected = match face {
                    0 => Vec3::new(1., -y, -x),
                    1 => Vec3::new(-1., -y, x),
                    2 => Vec3::new(x, 1., y),
                    3 => Vec3::new(x, -1., -y),
                    4 => Vec3::new(x, -y, 1.),
                    _ => Vec3::new(-x, -y, -1.),
                }
                .normalize();
                assert!(
                    ray.dot(expected) > 0.99999,
                    "face={face}, uv={x}/{y}, {ray:?}/{expected:?}"
                );
            }
        }
    }
}
