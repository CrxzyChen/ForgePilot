//! Real GPU resource and full ordinary mesh-consumer checks. Synthetic constant
//! captures isolate spatial selection; offline bake is verified separately.
use super::*;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{path::Path, sync::Arc};

fn resource(source: Value, count: usize) -> crate::visual::reflection_probe_data::Resource {
    let rgba: Vec<u16> = [0x4400_u16, 0, 0, 0x3c00]
        .into_iter()
        .cycle()
        .take(131064)
        .collect();
    let probes: Vec<_> = (0..count)
        .map(|i| {
            json!({"id":format!("neutral:probe-{i}"),
        "capturePosition":[0,0,0],"boxMin":[-3,-3,-3],"boxMax":[3,3,3],
        "blendDistance":1,"intensity":1,"rgba16":rgba})
        })
        .collect();
    let raw = json!({"version":"native-reflection-probes-resource/1","bakerVersion":"reflection-capture-gpu/1",
        "source":source,"resolution":64,"mipCount":7,"layout":"mip-face-row-rgba16","probes":probes});
    crate::visual::reflection_probe_data::Resource::parse(&serde_json::to_vec(&raw).unwrap())
        .unwrap()
}
fn evidence(name: &str) -> std::path::PathBuf {
    let path = std::path::PathBuf::from(
        std::env::var_os("AIGAME_REFLECTION_EVIDENCE").expect("explicit evidence directory"),
    )
    .join(name);
    std::fs::create_dir_all(&path).unwrap();
    path
}
fn neutral_source() -> Value {
    json!({"contributors":[],"lightingHash":"a".repeat(64),"dependencies":[]})
}

#[test]
#[ignore = "real GPU; AIGAME_REFLECTION_EVIDENCE"]
fn bounded_upload_atomic_publication_warm_reuse_and_retirement() {
    let root = evidence("quota");
    let mut r = pollster::block_on(crate::Renderer::offscreen(64, 64)).unwrap();
    let data = Arc::new(resource(neutral_source(), 4));
    let mut p = PreparedProbes {
        key: "version:one".into(),
        data,
        intensity: 1.,
    };
    let owner = &mut r.scene_pipeline.environment.specular;
    assert_eq!(
        owner.additional_bytes(None, Some(&p)).unwrap(),
        5 * CUBE_BYTES
    );
    let mut blocked = crate::static_mesh_gpu::upload::Budget::default();
    blocked.work = 0;
    assert!(
        !owner
            .advance(
                &r.graphics.device,
                &r.graphics.queue,
                None,
                Some(&p),
                &mut blocked
            )
            .unwrap()
    );
    assert!(owner.active.is_none() && owner.pending.is_none());
    let mut first = crate::static_mesh_gpu::upload::Budget::default();
    assert!(
        !owner
            .advance(
                &r.graphics.device,
                &r.graphics.queue,
                None,
                Some(&p),
                &mut first
            )
            .unwrap()
    );
    assert!(owner.active.is_none() && owner.pending.is_some());
    assert_eq!(first.work, 0);
    let pending_inventory = r.scene_pipeline.quality_targets().unwrap();
    assert_eq!(
        effect_texture(&pending_inventory, "specular-pending")["payloadBytes"],
        5 * CUBE_BYTES
    );
    assert_eq!(
        effect_texture(&pending_inventory, "specular-pending")["resourceBudget"],
        true
    );
    assert!(!has_effect_texture(
        &pending_inventory,
        "environment-specular"
    ));
    let owner = &mut r.scene_pipeline.environment.specular;
    let mut second = crate::static_mesh_gpu::upload::Budget::default();
    assert!(
        owner
            .advance(
                &r.graphics.device,
                &r.graphics.queue,
                None,
                Some(&p),
                &mut second
            )
            .unwrap()
    );
    assert!(owner.pending.is_none());
    assert_eq!(owner.work.uploaded_bytes, 4 * CUBE_BYTES);
    assert_eq!(owner.work.uploads, 28);
    let active_inventory = r.scene_pipeline.quality_targets().unwrap();
    assert_eq!(
        effect_texture(&active_inventory, "environment-specular")["payloadBytes"],
        5 * CUBE_BYTES
    );
    assert!(!has_effect_texture(&active_inventory, "specular-pending"));
    let owner = &mut r.scene_pipeline.environment.specular;
    let uploads = owner.work.uploads;
    let generation = owner.generation();
    p.intensity = 0.5;
    for _ in 0..5 {
        assert!(
            owner
                .advance(
                    &r.graphics.device,
                    &r.graphics.queue,
                    None,
                    Some(&p),
                    &mut blocked
                )
                .unwrap()
        );
    }
    assert_eq!(owner.work.uploads, uploads);
    assert_eq!(owner.generation(), generation);
    assert_eq!(owner.parameters[2][3], 0.5);
    p.key = "version:two".into();
    let old = owner.payload_bytes();
    assert_eq!(owner.additional_bytes(None, Some(&p)).unwrap(), old);
    let mut tiny = crate::static_mesh_gpu::upload::Budget::default();
    tiny.bytes = 512;
    tiny.work = 2;
    assert!(
        !owner
            .advance(
                &r.graphics.device,
                &r.graphics.queue,
                None,
                Some(&p),
                &mut tiny
            )
            .unwrap()
    );
    assert_eq!(owner.payload_bytes(), 2 * old);
    assert_eq!(
        owner.active.as_ref().unwrap().key.1.as_deref(),
        Some("version:one")
    );
    assert_eq!(owner.additional_bytes(None, Some(&p)).unwrap(), 0);
    let replacement_inventory = r.scene_pipeline.quality_targets().unwrap();
    assert_eq!(
        effect_texture(&replacement_inventory, "environment-specular")["payloadBytes"],
        old
    );
    assert_eq!(
        effect_texture(&replacement_inventory, "specular-pending")["payloadBytes"],
        old
    );
    let owner = &mut r.scene_pipeline.environment.specular;
    owner.retire(&r.graphics.queue, true);
    assert_eq!(owner.payload_bytes(), 0);
    assert!(owner.active.is_none() && owner.pending.is_none());
    assert_eq!(owner.parameters, [[0.; 4]; 13]);
    let retired_inventory = r.scene_pipeline.quality_targets().unwrap();
    assert!(!has_effect_texture(
        &retired_inventory,
        "environment-specular"
    ));
    assert!(!has_effect_texture(&retired_inventory, "specular-pending"));
    assert_eq!(
        effect_texture(&retired_inventory, "specular-disabled")["payloadBytes"],
        48
    );
    assert_eq!(
        effect_texture(&retired_inventory, "specular-disabled")["resourceBudget"],
        false
    );
    let owner = &mut r.scene_pipeline.environment.specular;
    std::fs::write(root.join("result.json"),serde_json::to_vec_pretty(&json!({"status":"PASS","work":owner.work,"checks":["zero quota no allocation","shared quota deferral","no partial atlas publication","all mip bytes uploaded once","warm parameter-only update","old and new residency charged","narrow row resumption","retirement"]})).unwrap()).unwrap();
}

fn effect_texture<'a>(inventory: &'a Value, role: &str) -> &'a Value {
    inventory["effectTextures"]
        .as_array()
        .unwrap()
        .iter()
        .find(|row| row["role"] == role)
        .unwrap()
}
fn has_effect_texture(inventory: &Value, role: &str) -> bool {
    inventory["effectTextures"]
        .as_array()
        .unwrap()
        .iter()
        .any(|row| row["role"] == role)
}

fn scene(x: f32) -> Value {
    json!({"payload":{"resources":[],"drawables":[{"id":"neutral:receiver","space":"3d","primitive":"mesh3d",
        "tint":[1,1,1,1],"transform3d":{"position":[x,0,0],"rotation":[0,0,0,1],"scale":[1,1,1]},
        "materialBinding":{"mode":"pbr","alpha":"opaque","cutoff":0.5,"metallic":1,"roughness":0.2,"doubleSided":true}}],
        "cameras":[{"id":"neutral:camera","space":"3d","primary":true,"transform3d":{"position":[x,0,7],"rotation":[0,0,0,1]},"near":0.1,"far":50,"verticalFovRadians":1}],
        "lights":[{"id":"neutral:sun","kind":"directional","direction":[0,-1,0],"color":[1,1,1,1],"intensity":0,"ambientIntensity":0}]}})
}
fn attach(root: &Path, s: &mut Value) {
    let data = resource(
        json!({"contributors":[],"lightingHash":crate::native_reflection_probes::lighting_signature(s).unwrap(),"dependencies":[]}),
        1,
    );
    let bytes = serde_json::to_vec(&data).unwrap();
    let path = "neutral.reflection-probes.json";
    std::fs::write(root.join(path), &bytes).unwrap();
    let reference = json!({"id":"neutral:reflection","kind":"reflection-probes","projectPath":path,"sourceHash":format!("{:x}",Sha256::digest(&bytes))});
    s["payload"]["resources"] = json!([reference]);
    s["payload"]["lights"][0]["reflectionProbes"] =
        json!({"version":"native-reflection-probes/1","resource":reference,"intensity":1});
}
fn render(r: &mut crate::Renderer, s: &Value, root: &Path, name: &str) -> image::RgbaImage {
    use crate::visual::snapshot::{snapshot_camera, snapshot_render_items, snapshot_scene3d};
    r.configure_scene_output(Some(s)).unwrap();
    let path = root.join(format!("{name}.png"));
    for _ in 0..12 {
        if r.render(
            &snapshot_render_items(s).unwrap(),
            snapshot_camera(s, 64, 64),
            snapshot_scene3d(s, 64, 64).unwrap(),
            root,
            Some(&path),
        )
        .unwrap()
        {
            return image::open(path).unwrap().to_rgba8();
        }
    }
    panic!("bounded reflection upload failed to complete");
}
#[test]
#[ignore = "real GPU normal Renderer mesh consumer; AIGAME_REFLECTION_EVIDENCE"]
fn surface_position_hdr_and_local_retirement_in_normal_renderer() {
    let root = evidence("surface");
    let mut r = pollster::block_on(crate::Renderer::offscreen(64, 64)).unwrap();
    let mut s = scene(0.);
    attach(&root, &mut s);
    let inside = render(&mut r, &s, &root, "inside-camera-outside");
    let observed =
        crate::renderer_diagnostics::snapshot_with_frame_targets(&r, &[], 1, 1, None).unwrap();
    let targets = observed["frameTargets"].as_array().unwrap();
    let atlas = targets
        .iter()
        .find(|t| t["role"] == "environment-specular")
        .unwrap();
    let quality = r.scene_pipeline.quality_targets().unwrap();
    assert_eq!(effect_texture(&quality, "environment-specular"), atlas);
    assert_eq!(
        quality["effectCounters"]["localReflectionWork"],
        observed["localReflectionWork"]
    );
    assert_eq!(atlas["resourceBudget"], true);
    assert_eq!(
        atlas["payloadBytes"],
        r.scene_pipeline.reflection_payload_bytes()
    );
    let device_bytes: u64 = targets
        .iter()
        .chain(observed["effectBuffers"].as_array().unwrap())
        .filter(|row| row["resourceBudget"] == false)
        .map(|row| row["payloadBytes"].as_u64().unwrap())
        .sum();
    assert_eq!(
        observed["observedResourceAndTargetPayloadBytes"],
        r.scene.owned_resource_gpu_payload_bytes().unwrap() + device_bytes
    );
    let red = inside.get_pixel(32, 32).0;
    assert!(red[0] > 220 && red[1] < 35 && red[2] < 35, "inside {red:?}");
    let hdr = r.capture_hdr_linear().unwrap();
    assert!(
        hdr[(32 * 64 + 32) * 4] > 0x3c00,
        "linear HDR must exceed display white"
    );
    let reference = s["payload"]["resources"].clone();
    let binding = s["payload"]["lights"][0]["reflectionProbes"].clone();
    let mut outside = scene(5.);
    outside["payload"]["resources"] = reference;
    outside["payload"]["lights"][0]["reflectionProbes"] = binding;
    let black = render(&mut r, &outside, &root, "outside")
        .get_pixel(32, 32)
        .0;
    assert!(
        black[0] < 35 && black[1] < 35 && black[2] < 35,
        "outside {black:?}"
    );
    let before = r.scene_pipeline.environment.specular.work.uploads;
    assert_eq!(inside, render(&mut r, &s, &root, "return"));
    assert_eq!(before, r.scene_pipeline.environment.specular.work.uploads);
    let plain = scene(0.);
    let removed = render(&mut r, &plain, &root, "removed");
    assert!(removed.get_pixel(32, 32).0[0] < 35);
    assert_eq!(r.scene_pipeline.reflection_payload_bytes(), 0);
    r.release_presentation_resources();
    assert_eq!(r.scene.reflection_gpu_bytes, 0);
    let retired = r.scene_pipeline.quality_targets().unwrap();
    assert!(!has_effect_texture(&retired, "environment-specular"));
    assert!(!has_effect_texture(&retired, "specular-pending"));
    assert_eq!(
        effect_texture(&retired, "specular-disabled")["payloadBytes"],
        48
    );
    std::fs::write(root.join("result.json"),serde_json::to_vec_pretty(&json!({"status":"PASS","inside":red,"outside":black,"checks":["surface inside while camera outside","real linear HDR greater than one","surface outside uses global","return identical without upload","component removal and retirement"]})).unwrap()).unwrap();
}

// Synthetic, direction-encoded radiance is intentional here: it isolates the
// ordinary shader's spatial lookup. Real HDR scene capture has a separate case.
fn spatial_half_bits(value: f32) -> u16 {
    assert!((0.03125..=1.).contains(&value));
    let bits = value.to_bits();
    ((((bits >> 23) - 112) << 10) | ((bits >> 13) & 1023)) as u16
}
fn spatial_half_value(bits: u16) -> f32 {
    let sign = if bits & 0x8000 == 0 { 1. } else { -1. };
    let e = ((bits >> 10) & 31) as i32;
    let m = (bits & 1023) as f32;
    assert_ne!(e, 31, "HDR readback must be finite");
    sign * if e == 0 {
        m * 2f32.powi(-24)
    } else {
        (1. + m / 1024.) * 2f32.powi(e - 15)
    }
}
fn spatial_scene(x: f32) -> Value {
    let mut source = scene(x);
    source["payload"]["cameras"][0]["clearColor"] = json!([0, 0, 0, 1]);
    source["payload"]["cameras"][0]["imaging"] =
        json!({"version":"native-camera-imaging/1","toneMapping":"linear","exposureEV":0});
    source
}
fn spatial_attach(
    root: &Path,
    source: &mut Value,
    mut data: crate::visual::reflection_probe_data::Resource,
    name: &str,
) {
    data.source = serde_json::from_value(json!({"contributors":[],
        "lightingHash":crate::native_reflection_probes::lighting_signature(source).unwrap(),
        "dependencies":source["payload"]["resources"].clone()}))
    .unwrap();
    data.validate().unwrap();
    let bytes = serde_json::to_vec(&data).unwrap();
    let path = format!("{name}.reflection-probes.json");
    std::fs::write(root.join(&path), &bytes).unwrap();
    let reference = json!({"id":format!("neutral:{name}"),"kind":"reflection-probes",
        "projectPath":path,"sourceHash":format!("{:x}",Sha256::digest(&bytes))});
    source["payload"]["resources"]
        .as_array_mut()
        .unwrap()
        .push(reference.clone());
    source["payload"]["lights"][0]["reflectionProbes"] =
        json!({"version":"native-reflection-probes/1","resource":reference,"intensity":1});
}
fn spatial_shift(source: &Value, x: f32) -> Value {
    let mut shifted = source.clone();
    shifted["payload"]["drawables"][0]["transform3d"]["position"][0] = json!(x);
    shifted["payload"]["cameras"][0]["transform3d"]["position"][0] = json!(x);
    shifted
}
fn spatial_sample(
    r: &mut crate::Renderer,
    source: &Value,
    root: &Path,
    name: &str,
) -> ([f32; 3], image::RgbaImage) {
    r.clear_color = crate::visual::snapshot::snapshot_3d_clear(source);
    let image = render(r, source, root, name);
    let hdr = r.capture_hdr_linear().unwrap();
    assert_eq!(hdr.len(), 64 * 64 * 4);
    let mut rgb = [0.; 3];
    // The symmetric 2x2 central face patch avoids the half-pixel bias of an
    // even-sized viewport while keeping the same normal/view in every image.
    for y in 31..=32 {
        for x in 31..=32 {
            for channel in 0..3 {
                rgb[channel] += spatial_half_value(hdr[(y * 64 + x) * 4 + channel]) * 0.25;
            }
        }
    }
    (rgb, image)
}
#[test]
#[ignore = "real GPU spatial box projection; AIGAME_REFLECTION_EVIDENCE"]
fn directional_capture_requires_world_box_parallax_for_translated_receiver() {
    let root = evidence("directional-parallax");
    let mut r = pollster::block_on(crate::Renderer::offscreen(64, 64)).unwrap();
    let mut source = spatial_scene(0.);
    let mut data = resource(neutral_source(), 1);
    let probe = &mut data.probes[0];
    probe.rgba16.clear();
    for mip in 0..7 {
        let side = (64u32 >> mip).max(1);
        for face in 0..6 {
            for y in 0..side {
                for x in 0..side {
                    let px = (x as f32 + 0.5) / side as f32 * 2. - 1.;
                    let py = (y as f32 + 0.5) / side as f32 * 2. - 1.;
                    let direction = match face {
                        0 => glam::Vec3::new(1., -py, -px),
                        1 => glam::Vec3::new(-1., -py, px),
                        2 => glam::Vec3::new(px, 1., py),
                        3 => glam::Vec3::new(px, -1., -py),
                        4 => glam::Vec3::new(px, -py, 1.),
                        _ => glam::Vec3::new(-px, -py, -1.),
                    }
                    .normalize();
                    probe.rgba16.extend([
                        spatial_half_bits(0.5 + 0.45 * direction.x),
                        spatial_half_bits(0.125),
                        spatial_half_bits(0.5 - 0.45 * direction.x),
                        0x3c00,
                    ]);
                }
            }
        }
    }
    spatial_attach(&root, &mut source, data, "gradient");
    let mut samples = Vec::new();
    let mut uploads = None;
    for (index, x) in [-1.5, 0., 1.5].into_iter().enumerate() {
        let s = spatial_shift(&source, x);
        let (rgb, _) = spatial_sample(&mut r, &s, &root, &format!("position-{index}"));
        samples.push(rgb);
        let work = r.scene_pipeline.environment.specular.work.uploads;
        if let Some(expected) = uploads {
            assert_eq!(work, expected);
        } else {
            uploads = Some(work);
        }
    }
    // This gradient and +/-1.5m displacement in a 6m box predict about .20
    // per step before the fixed BRDF factor. .08 is well clear of half/texel
    // error; an uncorrected reflection ray gives identical colours and fails.
    for pair in samples.windows(2) {
        assert!(pair[1][0] - pair[0][0] > 0.08, "red parallax: {samples:?}");
        assert!(pair[0][2] - pair[1][2] > 0.08, "blue parallax: {samples:?}");
        assert!(
            (pair[0][1] - pair[1][1]).abs() < 0.01,
            "constant green: {samples:?}"
        );
    }
    let (returned, _) = spatial_sample(&mut r, &spatial_shift(&source, 0.), &root, "return");
    assert_eq!(returned, samples[1]);
    assert_eq!(
        r.scene_pipeline.environment.specular.work.uploads,
        uploads.unwrap()
    );
    std::fs::write(
        root.join("result.json"),
        serde_json::to_vec_pretty(&json!({
            "samples":samples,"x":[-1.5,0,1.5],"manualEV":0,
            "minimumLinearChannelDelta":0.08,"uploads":uploads,
            "sameRelativeViewAndNormal":true,"realHdrReadback":true,
            "sourceHash":crate::native_reflection_probes::signature(&source)
        }))
        .unwrap(),
    )
    .unwrap();
    r.release_presentation_resources();
    assert_eq!(r.scene.reflection_gpu_bytes, 0);
}
#[test]
#[ignore = "real GPU overlapping reflection volumes; AIGAME_REFLECTION_EVIDENCE"]
fn overlapping_red_blue_volumes_blend_continuously_and_restore_global_ibl() {
    let root = evidence("overlap-global");
    let mut r = pollster::block_on(crate::Renderer::offscreen(64, 64)).unwrap();
    let mut source = spatial_scene(0.);
    // Real global IBL is green; local red/blue must not be multiplied by it.
    let path = root.join("global-green.png");
    image::RgbaImage::from_pixel(16, 8, image::Rgba([0, 160, 0, 255]))
        .save(&path)
        .unwrap();
    let image = json!({"id":"neutral:global-green","kind":"image","projectPath":"global-green.png",
        "sourceHash":format!("{:x}",Sha256::digest(std::fs::read(&path).unwrap()))});
    source["payload"]["resources"] = json!([image]);
    source["payload"]["lights"][0]["environment"] = json!({"version":"native-environment/1",
        "image":image,"intensity":1,"rotationDegrees":0,"tint":[1,1,1]});
    let mut data = resource(neutral_source(), 2);
    for (index, probe) in data.probes.iter_mut().enumerate() {
        let red = index == 0;
        probe.box_min = [if red { -3. } else { -1. }, -3., -3.];
        probe.box_max = [if red { 1. } else { 3. }, 3., 3.];
        probe.capture_position = [if red { -1. } else { 1. }, 0., 0.];
        probe.rgba16 = if red {
            [0x3c00u16, 0, 0, 0x3c00]
        } else {
            [0, 0, 0x3c00, 0x3c00]
        }
        .repeat(crate::visual::reflection_probe_data::HALF_VALUES_PER_PROBE / 4);
    }
    spatial_attach(&root, &mut source, data, "overlap");
    let positions = [-4., -2., -0.75, -0.5, -0.25, 0., 0.25, 0.5, 0.75, 2., 4.];
    let mut samples = Vec::new();
    let mut outside_images = Vec::new();
    for (index, x) in positions.into_iter().enumerate() {
        let s = spatial_shift(&source, x);
        let (rgb, image) = spatial_sample(&mut r, &s, &root, &format!("position-{index:02}"));
        if x.abs() == 4. {
            outside_images.push(image);
        }
        samples.push(rgb);
    }
    assert!(
        samples[1][0] > 0.5 && samples[1][1] < 0.01 && samples[1][2] < 0.01,
        "red: {:?}",
        samples[1]
    );
    assert!(
        samples[9][2] > 0.5 && samples[9][1] < 0.01 && samples[9][0] < 0.01,
        "blue: {:?}",
        samples[9]
    );
    let ratios: Vec<_> = samples[2..=8]
        .iter()
        .map(|c| c[2] / (c[0] + c[2]))
        .collect();
    assert!(
        ratios[0] < 0.25 && ratios[6] > 0.75,
        "overlap endpoints: {ratios:?}"
    );
    assert!(
        (ratios[3] - 0.5).abs() < 0.02,
        "symmetric overlap: {ratios:?}"
    );
    for pair in ratios.windows(2) {
        let delta = pair[1] - pair[0];
        // Smoothstep weights at .25m spacing produce <=.20 ratio increments;
        // .23 allows interpolation error but rejects a hard nearest-volume step.
        assert!(
            delta > 0.01 && delta < 0.23,
            "overlap discontinuity: {ratios:?}"
        );
    }
    let mut global = source.clone();
    global["payload"]["resources"]
        .as_array_mut()
        .unwrap()
        .retain(|v| v["kind"] != "reflection-probes");
    global["payload"]["lights"][0]
        .as_object_mut()
        .unwrap()
        .remove("reflectionProbes");
    for (index, x) in [-4., 4.].into_iter().enumerate() {
        let (rgb, image) = spatial_sample(
            &mut r,
            &spatial_shift(&global, x),
            &root,
            &format!("global-{index}"),
        );
        assert!(
            rgb[1] > 0.1 && rgb[0] < 0.01 && rgb[2] < 0.01,
            "global: {rgb:?}"
        );
        assert_eq!(
            image, outside_images[index],
            "box exterior must equal the real global-only render"
        );
    }
    std::fs::write(
        root.join("result.json"),
        serde_json::to_vec_pretty(&json!({
            "x":positions,"samples":samples,"blueFraction":ratios,"manualEV":0,
            "maximumAdjacentRatioStep":0.23,"globalOnlyImagesExact":true,
            "sourceHash":crate::native_reflection_probes::signature(&source)
        }))
        .unwrap(),
    )
    .unwrap();
    r.release_presentation_resources();
    assert_eq!(r.scene.reflection_gpu_bytes, 0);
}
