use super::{Binding, Environment};
#[test]
#[ignore = "real GPU; unsubmitted global diffuse across local-atlas replacement"]
fn abandoned_diffuse_job_survives_local_atlas_replacement() {
    use super::super::owners::Owner;
    use crate::visual::reflection_probe_data as data;
    let root = std::path::PathBuf::from(std::env::var_os("AIGAME_ENVIRONMENT_EVIDENCE").unwrap())
        .join("unsubmitted-diffuse");
    std::fs::create_dir_all(&root).unwrap();
    let mut r = pollster::block_on(crate::Renderer::offscreen(64, 48)).unwrap();
    let s = snapshot(&root, "constant", |_, _| [137, 188, 225, 255]);
    let binding = Binding::parse(&s["payload"]["lights"][0]["environment"]).unwrap();
    r.configure_scene_output(Some(&s)).unwrap();
    assert!(
        r.preparation()
            .prepare(
                &[],
                crate::visual::snapshot::snapshot_scene3d(&s, 64, 48).unwrap(),
                &root,
                true
            )
            .unwrap()
            .is_some()
    );
    assert!(
        r.scene_pipeline
            .prepare_reflections(
                &r.graphics.device,
                &r.graphics.queue,
                Some(&binding),
                None,
                r.scene.resources.gpu.upload_quota()
            )
            .unwrap()
    );
    r.scene_pipeline
        .environment
        .prepare(
            &r.graphics.device,
            &r.graphics.queue,
            Some(&binding),
            &r.scene.resources,
        )
        .unwrap();
    let original = r
        .scene_pipeline
        .environment
        .active
        .as_ref()
        .unwrap()
        .diffuse
        .texture
        .clone();
    assert!(
        !r.scene_pipeline
            .environment
            .active
            .as_ref()
            .unwrap()
            .diffuse_submitted
    );
    let mut discarded = r
        .graphics
        .device
        .create_command_encoder(&Default::default());
    r.scene_pipeline.environment.encode(&mut discarded);
    drop(discarded);
    let mut local = crate::content::reflection_probes::PreparedProbes {
        key: "local:first".into(),
        intensity: 1.,
        data: std::sync::Arc::new(data::Resource {
            version: data::VERSION.into(),
            baker_version: data::BAKER_VERSION.into(),
            source: data::Source {
                contributors: vec![],
                lighting_hash: "a".repeat(64),
                dependencies: vec![],
            },
            resolution: 64,
            mip_count: 7,
            layout: "mip-face-row-rgba16".into(),
            probes: vec![data::Probe {
                id: "neutral:local".into(),
                capture_position: [0.; 3],
                box_min: [-2.; 3],
                box_max: [2.; 3],
                blend_distance: 1.,
                intensity: 1.,
                rgba16: [0u16, 0, 0, 0x3c00]
                    .into_iter()
                    .cycle()
                    .take(data::HALF_VALUES_PER_PROBE)
                    .collect(),
            }],
        }),
    };
    assert!(
        r.scene_pipeline
            .environment
            .specular
            .advance(
                &r.graphics.device,
                &r.graphics.queue,
                Some(&binding.key()),
                Some(&local),
                &mut Default::default()
            )
            .unwrap()
    );
    r.scene_pipeline
        .environment
        .prepare(
            &r.graphics.device,
            &r.graphics.queue,
            Some(&binding),
            &r.scene.resources,
        )
        .unwrap();
    assert_eq!(
        r.scene_pipeline
            .environment
            .active
            .as_ref()
            .unwrap()
            .diffuse
            .texture,
        original
    );
    assert!(
        !r.scene_pipeline
            .environment
            .active
            .as_ref()
            .unwrap()
            .diffuse_submitted
    );
    let mut fresh = Environment::new(&r.graphics.device);
    assert!(
        fresh
            .specular
            .advance(
                &r.graphics.device,
                &r.graphics.queue,
                Some(&binding.key()),
                Some(&local),
                &mut Default::default()
            )
            .unwrap()
    );
    fresh
        .prepare(
            &r.graphics.device,
            &r.graphics.queue,
            Some(&binding),
            &r.scene.resources,
        )
        .unwrap();
    let mut encoder = r
        .graphics
        .device
        .create_command_encoder(&Default::default());
    r.scene_pipeline.environment.encode(&mut encoder);
    fresh.encode(&mut encoder);
    r.graphics.queue.submit(Some(encoder.finish()));
    r.scene_pipeline.environment.submitted();
    fresh.submitted();
    let actual = read(&r, &original, 0);
    let reference = read(&r, &fresh.active.as_ref().unwrap().diffuse.texture, 0);
    assert_eq!(actual, reference);
    assert!(
        actual
            .iter()
            .all(|pixel| (pixel[0] - 0.2501583).abs() < 0.006
                && (pixel[1] - 0.5028865).abs() < 0.006
                && (pixel[2] - 0.7529422).abs() < 0.006)
    );
    assert!(
        r.scene_pipeline
            .environment
            .active
            .as_ref()
            .unwrap()
            .diffuse_submitted
    );
    // Once submitted, another local version reuses diffuse without a duplicate bake.
    local.key = "local:second".into();
    assert!(
        r.scene_pipeline
            .environment
            .specular
            .advance(
                &r.graphics.device,
                &r.graphics.queue,
                Some(&binding.key()),
                Some(&local),
                &mut Default::default()
            )
            .unwrap()
    );
    r.scene_pipeline
        .environment
        .prepare(
            &r.graphics.device,
            &r.graphics.queue,
            Some(&binding),
            &r.scene.resources,
        )
        .unwrap();
    assert_eq!(
        r.scene_pipeline
            .environment
            .active
            .as_ref()
            .unwrap()
            .diffuse
            .texture,
        original
    );
    assert_eq!(
        r.scene_pipeline
            .environment
            .active
            .as_ref()
            .unwrap()
            .jobs
            .len(),
        7
    );
    std::fs::write(root.join("result.json"),serde_json::to_vec_pretty(&json!({"status":"PASS","texels":actual.len(),"first":actual[0],"scope":"actual GPU global diffuse; discarded encoder then local atlas replacement, submitted diffuse equals fresh; warm diffuse reused"})).unwrap()).unwrap();
}
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    path::Path,
    time::{Duration, Instant},
};
fn snapshot(root: &Path, name: &str, pixels: impl Fn(u32, u32) -> [u8; 4]) -> Value {
    let image = image::RgbaImage::from_fn(128, 64, |x, y| image::Rgba(pixels(x, y)));
    let path = root.join(format!("{name}.png"));
    image.save(&path).unwrap();
    let hash = format!("{:x}", Sha256::digest(std::fs::read(path).unwrap()));
    let resource = json!({"id":"neutral:sky","kind":"image","projectPath":format!("{name}.png"),"sourceHash":hash});
    json!({"payload":{"resources":[resource],"lights":[{"id":"neutral:light","objectId":"neutral:owner","kind":"directional","direction":[0,-1,0],"color":[1,1,1,1],"intensity":0,"ambientIntensity":0.5,"environment":{"version":"native-environment/1","image":resource,"intensity":1,"rotationDegrees":0,"tint":[1,1,1]}}]}})
}
fn half(v: u16) -> f32 {
    let sign = if v & 0x8000 != 0 { -1. } else { 1. };
    let e = ((v >> 10) & 31) as i32;
    let m = (v & 1023) as f32;
    sign * if e == 0 {
        m * 2f32.powi(-24)
    } else {
        (1. + m / 1024.) * 2f32.powi(e - 15)
    }
}
fn read(r: &crate::Renderer, t: &wgpu::Texture, mip: u32) -> Vec<[f32; 4]> {
    let w = (t.width() >> mip).max(1);
    let h = (t.height() >> mip).max(1);
    let layers = t.depth_or_array_layers();
    let pitch = (w * 8).div_ceil(256) * 256;
    let buffer = r.graphics.device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("environment-test-readback"),
        size: (pitch * h * layers) as u64,
        usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
        mapped_at_creation: false,
    });
    let mut encoder = r
        .graphics
        .device
        .create_command_encoder(&Default::default());
    encoder.copy_texture_to_buffer(
        wgpu::TexelCopyTextureInfo {
            texture: t,
            mip_level: mip,
            origin: wgpu::Origin3d::ZERO,
            aspect: wgpu::TextureAspect::All,
        },
        wgpu::TexelCopyBufferInfo {
            buffer: &buffer,
            layout: wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(pitch),
                rows_per_image: Some(h),
            },
        },
        wgpu::Extent3d {
            width: w,
            height: h,
            depth_or_array_layers: layers,
        },
    );
    r.graphics.queue.submit(Some(encoder.finish()));
    let (tx, rx) = std::sync::mpsc::channel();
    buffer
        .slice(..)
        .map_async(wgpu::MapMode::Read, move |v| tx.send(v).unwrap());
    r.graphics
        .device
        .poll(wgpu::PollType::Wait {
            submission_index: None,
            timeout: Some(Duration::from_secs(20)),
        })
        .unwrap();
    rx.recv_timeout(Duration::from_secs(20)).unwrap().unwrap();
    let bytes = buffer.slice(..).get_mapped_range().unwrap();
    let mut pixels = vec![];
    for layer in 0..layers {
        for y in 0..h {
            for x in 0..w {
                let at = ((layer * h + y) * pitch + x * 8) as usize;
                pixels.push(std::array::from_fn(|c| {
                    half(u16::from_le_bytes([
                        bytes[at + c * 2],
                        bytes[at + c * 2 + 1],
                    ]))
                }));
            }
        }
    }
    pixels
}
fn render(r: &mut crate::Renderer, s: &Value, root: &Path) {
    r.configure_scene_output(Some(s)).unwrap();
    assert!(
        r.render(
            &[],
            crate::visual::snapshot::snapshot_camera(s, 64, 48),
            crate::visual::snapshot::snapshot_scene3d(s, 64, 48).unwrap(),
            root,
            None
        )
        .unwrap()
    );
}
#[test]
#[ignore = "real GPU, bounded neutral environment fixtures"]
fn convolution_versions_lifecycle_and_reuse() {
    let root = std::path::PathBuf::from(std::env::var_os("AIGAME_ENVIRONMENT_EVIDENCE").unwrap());
    std::fs::create_dir_all(&root).unwrap();
    let mut r = pollster::block_on(crate::Renderer::offscreen(64, 48)).unwrap();
    let constant = snapshot(&root, "constant", |_, _| [137, 188, 225, 255]);
    let t = Instant::now();
    render(&mut r, &constant, &root);
    r.graphics
        .device
        .poll(wgpu::PollType::Wait {
            submission_index: None,
            timeout: Some(Duration::from_secs(20)),
        })
        .unwrap();
    let cold = t.elapsed().as_secs_f64() * 1000.;
    let env = &r.scene_pipeline.environment;
    assert_eq!(env.work.bakes, 1);
    assert_eq!(env.work.brdf_bakes, 1);
    let a = env.active.as_ref().unwrap();
    for (texture, mips) in [
        (&a.diffuse.texture, 1),
        (env.specular.texture().unwrap(), 7),
    ] {
        for mip in 0..mips {
            for color in read(&r, texture, mip) {
                for (i, want) in [0.2501583, 0.5028865, 0.7529422].iter().enumerate() {
                    assert!((color[i] - want).abs() < 0.006, "{mip}:{color:?}");
                }
            }
        }
    }
    assert!(
        read(&r, &env.brdf, 0)
            .iter()
            .all(|p| p.iter().all(|v| v.is_finite())
                && p[0] >= 0.
                && p[0] <= 1.05
                && p[1] >= 0.
                && p[1] <= 1.)
    );
    let work = serde_json::to_value(&r.scene.resources.gpu.static_texture_work).unwrap();
    for _ in 0..5 {
        render(&mut r, &constant, &root);
    }
    for key in ["read_attempts", "decoded_images", "gpu_uploads"] {
        assert_eq!(
            serde_json::to_value(&r.scene.resources.gpu.static_texture_work).unwrap()[key],
            work[key]
        );
    }
    assert_eq!(r.scene_pipeline.environment.work.bakes, 1);
    let mut rotated = constant.clone();
    rotated["payload"]["lights"][0]["environment"]["rotationDegrees"] = json!(90);
    rotated["payload"]["lights"][0]["environment"]["intensity"] = json!(0.5);
    render(&mut r, &rotated, &root);
    assert_eq!(r.scene_pipeline.environment.work.bakes, 1);
    assert!((r.scene_pipeline.environment.parameters[1][1] - 1.).abs() < 1e-6);
    let stripes = snapshot(&root, "stripes", |x, y| {
        let v = if (x / 2 + y / 2) % 2 == 0 { 255 } else { 0 };
        [v, v, v, 255]
    });
    render(&mut r, &stripes, &root);
    let env = &r.scene_pipeline.environment;
    assert_eq!(env.work.bakes, 2);
    assert_eq!(env.work.brdf_bakes, 1);
    let spec = env.specular.texture().unwrap();
    let variance = |p: Vec<[f32; 4]>| {
        let avg = p.iter().map(|v| v[0]).sum::<f32>() / p.len() as f32;
        p.iter().map(|v| (v[0] - avg).powi(2)).sum::<f32>() / p.len() as f32
    };
    let sharp = variance(read(&r, spec, 0));
    let rough = variance(read(&r, spec, 5));
    assert!(rough < sharp * 0.3, "variance {sharp} -> {rough}");
    let direction = snapshot(&root, "direction", |x, _| {
        if x >= 32 && x < 96 {
            [255, 0, 0, 255]
        } else {
            [0, 0, 255, 255]
        }
    });
    render(&mut r, &direction, &root);
    let faces = read(
        &r,
        r.scene_pipeline.environment.specular.texture().unwrap(),
        0,
    );
    assert!(faces[32 * 64 + 32][0] > 0.9);
    assert!(faces[64 * 64 + 32 * 64 + 32][2] > 0.9);
    // Preparing and encoding a replacement without submitting must not publish it.
    let binding = Binding::parse(&constant["payload"]["lights"][0]["environment"]).unwrap();
    r.configure_scene_output(Some(&constant)).unwrap();
    let uniform = crate::visual::snapshot::snapshot_scene3d(&constant, 64, 48).unwrap();
    assert!(
        r.preparation()
            .prepare(&[], uniform, &root, true)
            .unwrap()
            .is_some()
    );
    assert!(
        r.scene
            .resources
            .gpu
            .texture_cache
            .contains_key(&binding.key())
    );
    assert!(
        r.scene_pipeline
            .prepare_reflections(
                &r.graphics.device,
                &r.graphics.queue,
                Some(&binding),
                None,
                r.scene.resources.gpu.upload_quota(),
            )
            .unwrap()
    );
    r.scene_pipeline
        .environment
        .prepare(
            &r.graphics.device,
            &r.graphics.queue,
            Some(&binding),
            &r.scene.resources,
        )
        .unwrap();
    let mut dropped = r
        .graphics
        .device
        .create_command_encoder(&Default::default());
    r.scene_pipeline.environment.encode(&mut dropped);
    drop(dropped);
    assert!(
        !r.scene_pipeline
            .environment
            .active
            .as_ref()
            .unwrap()
            .jobs
            .is_empty()
    );
    let bakes = r.scene_pipeline.environment.work.bakes;
    render(&mut r, &constant, &root);
    assert_eq!(r.scene_pipeline.environment.work.bakes, bakes + 1);
    let work = serde_json::to_value(&r.scene_pipeline.environment.work).unwrap();
    render(&mut r, &json!({"payload":{}}), &root);
    assert!(r.scene_pipeline.environment.active.is_none());
    assert!(r.scene.resources.gpu.texture_cache.is_empty());
    // Content hash mismatch must fail; no stale environment is silently reused.
    let mut bad = constant.clone();
    bad["payload"]["resources"][0]["sourceHash"] = json!("f".repeat(64));
    bad["payload"]["lights"][0]["environment"]["image"] = bad["payload"]["resources"][0].clone();
    r.configure_scene_output(Some(&bad)).unwrap();
    assert!(
        r.render(
            &[],
            crate::visual::snapshot::snapshot_camera(&bad, 64, 48),
            crate::visual::snapshot::snapshot_scene3d(&bad, 64, 48).unwrap(),
            &root,
            None
        )
        .is_err()
    );
    let mut replacement = pollster::block_on(crate::Renderer::offscreen(64, 48)).unwrap();
    render(&mut replacement, &constant, &root);
    assert_eq!(replacement.scene_pipeline.environment.work.bakes, 1);
    assert_eq!(replacement.scene_pipeline.environment.work.brdf_bakes, 1);
    replacement
        .scene_pipeline
        .retire(&replacement.graphics.queue, true);
    assert!(replacement.scene_pipeline.environment.active.is_none());
    std::fs::write(root.join("result.json"),serde_json::to_vec_pretty(&json!({"status":"PASS","coldPrepareSubmitCompletionMs":cold,"variance":{"sharp":sharp,"rough":rough},"work":work,"checks":["constant irradiance and all reflection mips","finite integrated BRDF","no warm reads/decode/upload/bake","parameter-only update","source version change","directional faces","unsubmitted bake retried","component removal","hash failure","device owner rebuild","session retire"]})).unwrap()).unwrap();
}

#[test]
#[ignore = "real GPU mesh consumers; explicit artifact root"]
fn material_consumers_rotation_and_resize() {
    use crate::visual::snapshot::{snapshot_camera, snapshot_render_items, snapshot_scene3d};
    let root = std::path::PathBuf::from(std::env::var_os("AIGAME_ENVIRONMENT_EVIDENCE").unwrap());
    std::fs::create_dir_all(&root).unwrap();
    let mut s = snapshot(&root, "consumer-direction", |x, _| {
        if x >= 32 && x < 96 {
            [255, 0, 0, 255]
        } else {
            [0, 0, 255, 255]
        }
    });
    s["payload"]["cameras"] = json!([{"space":"3d","primary":true,"transform3d":{"position":[0,0,5],"rotation":[0,0,0,1]},"near":0.1,"far":100,"verticalFovRadians":1.0}]);
    s["payload"]["drawables"] = json!([{"id":"neutral:cube","space":"3d","primitive":"mesh3d","tint":[1,1,1,1],"metallic":1,"roughness":0.1,"transform3d":{"position":[0,0,0],"rotation":[0,0,0,1],"scale":[2,2,2]}}]);
    let mut r = pollster::block_on(crate::Renderer::offscreen(128, 128)).unwrap();
    let mut results = vec![];
    for (name, angle, metal, expected) in [
        ("metal-red", -90., 1., 0usize),
        ("metal-blue", 90., 1., 2),
        ("diffuse-red", -90., 0., 0),
        ("diffuse-blue", 90., 0., 2),
    ] {
        s["payload"]["lights"][0]["environment"]["rotationDegrees"] = json!(angle);
        s["payload"]["drawables"][0]["materialBinding"] = json!({"mode":"pbr","alpha":"opaque","cutoff":0.5,"metallic":metal,"roughness":0.1,"doubleSided":false});
        r.configure_scene_output(Some(&s)).unwrap();
        let path = root.join(format!("{name}.png"));
        assert!(
            r.render(
                &snapshot_render_items(&s).unwrap(),
                snapshot_camera(&s, 128, 128),
                snapshot_scene3d(&s, 128, 128).unwrap(),
                &root,
                Some(&path)
            )
            .unwrap()
        );
        let pixel = image::open(&path).unwrap().to_rgba8().get_pixel(64, 64).0;
        assert!(
            pixel[expected] > 150 && pixel[expected] > pixel[2 - expected].saturating_add(60),
            "{name}: {pixel:?}"
        );
        results.push(json!({"name":name,"center":pixel}));
    }
    assert_eq!(r.scene_pipeline.environment.work.bakes, 1);
    let work = serde_json::to_value(&r.scene.resources.gpu.static_texture_work).unwrap();
    r.resize(winit::dpi::PhysicalSize::new(160, 96));
    r.configure_scene_output(Some(&s)).unwrap();
    assert!(
        r.render(
            &snapshot_render_items(&s).unwrap(),
            snapshot_camera(&s, 160, 96),
            snapshot_scene3d(&s, 160, 96).unwrap(),
            &root,
            Some(&root.join("resized.png"))
        )
        .unwrap()
    );
    assert_eq!(r.scene_pipeline.environment.work.bakes, 1);
    for key in ["read_attempts", "decoded_images", "gpu_uploads"] {
        assert_eq!(
            serde_json::to_value(&r.scene.resources.gpu.static_texture_work).unwrap()[key],
            work[key]
        );
    }
    std::fs::write(
        root.join("consumers.json"),
        serde_json::to_vec_pretty(
            &json!({"status":"PASS","pixels":results,"resizeReusedEnvironment":true}),
        )
        .unwrap(),
    )
    .unwrap();
}
