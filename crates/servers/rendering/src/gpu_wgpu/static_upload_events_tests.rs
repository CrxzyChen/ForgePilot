use super::*;
use crate::gpu_wgpu::drawing::Vertex3D;
use crate::visual::snapshot::{snapshot_camera, snapshot_render_items, snapshot_scene3d};
use crate::*;
use sha2::{Digest, Sha256};

#[test]
fn static_upload_caps_identity_and_error_bound() {
    let hash = "a".repeat(64);
    let r = Resource {
        path: "assets/mesh.obj",
        hash: Some(&hash),
    };
    let mut trace = Capture::new(None, 3, 7, None);
    for _ in 0..300 {
        trace.vertices(r, 96);
    }
    let value = trace.finish(&Ok(false)).unwrap();
    assert_eq!(value["events"].as_array().unwrap().len(), 256);
    assert_eq!(value["droppedEvents"], 44);
    assert_eq!(value["complete"], false);
    assert_eq!(value["unavailableResourceEvents"], 0);
    assert_eq!(value["outcome"], "DEFERRED");
    let escaped = "\"".repeat(4096);
    let mut trace = Capture::new(None, 3, 8, None);
    for _ in 0..256 {
        trace.texture(
            Resource {
                path: &escaped,
                hash: Some(&hash),
            },
            false,
            16,
            [2, 2, 0],
            true,
        );
    }
    let value = trace.finish(&Err("\u{1}".repeat(200000))).unwrap();
    assert!(value["droppedEvents"].as_u64().unwrap() > 0);
    assert_eq!(value["error"].as_str().unwrap().chars().count(), 1024);
    assert_eq!(value["errorTruncated"], true);
    assert!(serde_json::to_vec(&value).unwrap().len() <= MAX_BYTES);
    let mut trace = Capture::new(None, 4, 9, None);
    for path in [
        "../outside.obj",
        "/absolute.obj",
        "a\\b.obj",
        "a:stream",
        "a/./b",
        "a\u{1}",
        "a. ",
        "",
    ] {
        trace.vertices(
            Resource {
                path,
                hash: Some(&hash),
            },
            96,
        );
    }
    trace.vertices(
        Resource {
            path: "unversioned.obj",
            hash: None,
        },
        96,
    );
    let value = trace.finish(&Ok(true)).unwrap();
    assert_eq!(value["unavailableResourceEvents"], 9);
    assert!(
        value["events"].as_array().unwrap()[..8]
            .iter()
            .all(|e| e["resource"]["path"].is_null() && e["resource"]["contentSha256"].is_null())
    );
    assert_eq!(
        value["events"][8]["resource"]["unavailable"],
        "RESOURCE_CONTENT_HASH_UNAVAILABLE"
    );
}

fn sha(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}

// Real GLB with two shared-material parts, one embedded image used as both
// base-color and emission: one sRGB mip chain, never four inferred uploads.
pub fn glb() -> Vec<u8> {
    use image::ImageEncoder;
    let mut binary =
        bytemuck::cast_slice(&[-0.7f32, -0.7, 0., 0.7, -0.7, 0., 0., 0.7, 0.]).to_vec();
    binary.extend(bytemuck::cast_slice(&[0f32, 0., 1., 0., 0.5, 1.]));
    let mut png = Vec::new();
    image::codecs::png::PngEncoder::new(&mut png)
        .write_image(
            &[40, 220, 80, 255].repeat(16),
            4,
            4,
            image::ExtendedColorType::Rgba8,
        )
        .unwrap();
    binary.extend(bytemuck::cast_slice(&[
        0f32, 0., 1., 0., 0., 1., 0., 0., 1.,
    ]));
    binary.extend(&png);
    let primitive = json!({"attributes":{"POSITION":0,"TEXCOORD_0":1,"NORMAL":2},"material":0});
    let doc = json!({"asset":{"version":"2.0"},"buffers":[{"byteLength":binary.len()}],
        "bufferViews":[{"buffer":0,"byteOffset":0,"byteLength":36},{"buffer":0,"byteOffset":36,"byteLength":24},{"buffer":0,"byteOffset":60,"byteLength":36},{"buffer":0,"byteOffset":96,"byteLength":png.len()}],
        "accessors":[{"bufferView":0,"componentType":5126,"count":3,"type":"VEC3","min":[-0.7,-0.7,0],"max":[0.7,0.7,0]},{"bufferView":1,"componentType":5126,"count":3,"type":"VEC2"},{"bufferView":2,"componentType":5126,"count":3,"type":"VEC3"}],
        "images":[{"bufferView":3,"mimeType":"image/png"}],"samplers":[{"minFilter":9987}],"textures":[{"source":0,"sampler":0}],
        "materials":[{"doubleSided":true,"pbrMetallicRoughness":{"metallicFactor":0,"roughnessFactor":1,"baseColorTexture":{"index":0}},"emissiveTexture":{"index":0},"emissiveFactor":[0.2,0.2,0.2]}],
        "meshes":[{"primitives":[primitive.clone(),primitive]}],"nodes":[{"mesh":0}],"scenes":[{"nodes":[0]}],"scene":0});
    let mut text = serde_json::to_vec(&doc).unwrap();
    while text.len() % 4 != 0 {
        text.push(b' ');
    }
    while binary.len() % 4 != 0 {
        binary.push(0);
    }
    let mut bytes = b"glTF".to_vec();
    bytes.extend(2u32.to_le_bytes());
    bytes.extend(((28 + text.len() + binary.len()) as u32).to_le_bytes());
    bytes.extend((text.len() as u32).to_le_bytes());
    bytes.extend(b"JSON");
    bytes.extend(text);
    bytes.extend((binary.len() as u32).to_le_bytes());
    bytes.extend(b"BIN\0");
    bytes.extend(binary);
    bytes
}

#[test]
#[ignore = "actual GPU; explicit static upload call and pixel evidence"]
fn static_upload_actual_gpu_cold_warm_shared_revision_failure_and_device() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../../artifacts/engine-functional/r17-static-upload-events")
        .join(format!(
            "gpu-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
    fs::create_dir_all(&root).unwrap();
    fs::create_dir(root.join("inputs")).unwrap();
    let bytes = glb();
    fs::write(root.join("mesh.glb"), &bytes).unwrap();
    let hash = sha(&bytes);
    fs::write(
        root.join("mesh.obj"),
        b"v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n",
    )
    .unwrap();
    image::RgbaImage::from_pixel(4, 4, image::Rgba([40, 220, 80, 255]))
        .save(root.join("image.png"))
        .unwrap();
    let image_hash = sha(&fs::read(root.join("image.png")).unwrap());
    fs::copy(root.join("image.png"), root.join("inputs/image-v1.png")).unwrap();
    fs::copy(root.join("mesh.obj"), root.join("inputs/mesh-v1.obj")).unwrap();
    let snapshot = json!({"tick":7,"sessionId":"static:fixture","generation":3,
        "uploadProvenance":{"source":{"unavailable":"CONTROLLED_RENDERER_FIXTURE_NOT_COMPILER_INDEXED"}},
        "payload":{"drawables":[{"id":"fixture:mesh","objectId":"fixture:mesh","space":"3d","primitive":"mesh3d","visible":true,"layer":0,
        "transform3d":{"position":[0,0,0],"rotation":[0,0,0,1],"scale":[1,1,1]},"tint":[1,1,1,1],
        "asset":{"id":"fixture:mesh","kind":"mesh","projectPath":"mesh.glb","sourceHash":hash,"derivedHash":hash}}],"lights":[],"resources":[],
        "cameras":[{"space":"3d","primary":true,"transform3d":{"position":[0,0,4],"rotation":[0,0,0,1],"scale":[1,1,1]},"verticalFovRadians":1.0,"near":0.1,"far":100}]}});
    let render = |r: &mut Renderer, capture: Option<&Path>| {
        r.render(
            &snapshot_render_items(&snapshot).unwrap(),
            snapshot_camera(&snapshot, 128, 128),
            snapshot_scene3d(&snapshot, 128, 128).unwrap(),
            &root,
            capture,
        )
    };
    let mut normal = pollster::block_on(Renderer::offscreen(128, 128)).unwrap();
    assert_eq!(
        render(&mut normal, Some(&root.join("default.png"))),
        Ok(true)
    );
    assert!(normal.scene.static_upload_observation.is_none());
    let mut renderer = pollster::block_on(Renderer::offscreen(128, 128)).unwrap();
    let arm = |r: &mut Renderer, n| {
        r.scene.static_upload_observation = Some(Capture::new(
            Some(&snapshot),
            r.graphics.device_generation,
            n,
            None,
        ))
    };
    let finish = |r: &mut Renderer, outcome: &Result<bool, String>| {
        r.scene
            .static_upload_observation
            .take()
            .unwrap()
            .finish(outcome)
            .unwrap()
    };
    let mut records = Vec::new();
    arm(&mut renderer, 1);
    let outcome = render(&mut renderer, Some(&root.join("observed.png")));
    assert_eq!(outcome, Ok(true));
    let cold = finish(&mut renderer, &outcome);
    let events = cold["events"].as_array().unwrap();
    assert_eq!(events.len(), 5); // three mip writes, one model vertex buffer, one material buffer
    let vertex_bytes = 3 * std::mem::size_of::<Vertex3D>();
    assert_eq!(
        events
            .iter()
            .map(|e| e["payloadBytes"].as_u64().unwrap())
            .sum::<u64>(),
        84 + 2 * vertex_bytes as u64 + crate::material_data_binding::SETTINGS_BYTES as u64
    );
    assert_eq!(
        events
            .iter()
            .filter(|e| e["category"] == "static-mesh-texture")
            .map(|e| e["payloadBytes"].as_u64().unwrap())
            .collect::<Vec<_>>(),
        vec![64, 16, 4]
    );
    assert!(
        events
            .iter()
            .all(|e| e["resource"]["path"] == "mesh.glb" && e["resource"]["contentSha256"] == hash)
    );
    assert_eq!(
        fs::read(root.join("default.png")).unwrap(),
        fs::read(root.join("observed.png")).unwrap()
    );
    assert_eq!(
        serde_json::to_value(normal.scene.resources.gpu.static_resource_work).unwrap(),
        serde_json::to_value(renderer.scene.resources.gpu.static_resource_work).unwrap()
    );
    let visible = image::open(root.join("observed.png"))
        .unwrap()
        .to_rgba8()
        .pixels()
        .filter(|p| p[1] > p[0].saturating_add(30))
        .count();
    assert!(visible > 100);
    records.push(cold);
    arm(&mut renderer, 2);
    let outcome = render(&mut renderer, None);
    let warm = finish(&mut renderer, &outcome);
    assert_eq!(warm["events"], json!([]));
    records.push(warm);
    // Cache hit under another caller contributes no synthetic event.
    arm(&mut renderer, 3);
    let key = static_mesh_gpu::versioned_key("mesh.glb", &hash).unwrap();
    assert!(
        renderer
            .preparation()
            .load_mesh(&key, "mesh.glb", &root, Some(&hash))
            .unwrap()
    );
    let shared = finish(&mut renderer, &Ok(true));
    assert_eq!(shared["events"], json!([]));
    records.push(shared);
    // Both standalone color spaces use the actual ordinary static loader.
    arm(&mut renderer, 4);
    let key =
        static_texture_source::key("image.png", &image_hash, wgpu::FilterMode::Nearest).unwrap();
    assert!(
        renderer
            .preparation()
            .load_texture(
                &key,
                "image.png",
                wgpu::FilterMode::Nearest,
                &root,
                Some(&image_hash)
            )
            .unwrap()
    );
    let linear = native_material_images::image_key("image.png", &image_hash);
    assert!(
        renderer
            .preparation()
            .load_texture_in_space(
                &linear,
                "image.png",
                wgpu::FilterMode::Nearest,
                &root,
                Some(&image_hash),
                true
            )
            .unwrap()
    );
    let colors = finish(&mut renderer, &Ok(true));
    assert_eq!(colors["events"].as_array().unwrap().len(), 2);
    assert_eq!(colors["events"][0]["payloadBytes"], 64);
    assert_eq!(colors["events"][1]["texture"]["colorSpace"], "linear");
    records.push(colors);
    let objhash = sha(&fs::read(root.join("mesh.obj")).unwrap());
    arm(&mut renderer, 5);
    let key = static_mesh_gpu::versioned_key("mesh.obj", &objhash).unwrap();
    assert!(
        renderer
            .preparation()
            .load_mesh(&key, "mesh.obj", &root, Some(&objhash))
            .unwrap()
    );
    let obj = finish(&mut renderer, &Ok(true));
    assert_eq!(obj["events"].as_array().unwrap().len(), 2);
    assert_eq!(obj["events"][0]["payloadBytes"], vertex_bytes);
    records.push(obj);
    fs::write(
        root.join("mesh.obj"),
        b"v 0 0 0\nv 2 0 0\nv 0 1 0\nf 1 2 3\n",
    )
    .unwrap();
    let revised = sha(&fs::read(root.join("mesh.obj")).unwrap());
    fs::copy(root.join("mesh.obj"), root.join("inputs/mesh-v2.obj")).unwrap();
    arm(&mut renderer, 6);
    let key = static_mesh_gpu::versioned_key("mesh.obj", &revised).unwrap();
    assert!(
        renderer
            .preparation()
            .load_mesh(&key, "mesh.obj", &root, Some(&revised))
            .unwrap()
    );
    let revision = finish(&mut renderer, &Ok(true));
    assert_eq!(revision["events"][0]["resource"]["contentSha256"], revised);
    records.push(revision);
    renderer.release_presentation_resources();
    arm(&mut renderer, 7);
    let outcome = render(&mut renderer, Some(&root.join("missing/capture.png")));
    assert!(outcome.is_err());
    let failed = finish(&mut renderer, &outcome);
    assert_eq!(failed["outcome"], "FAILED");
    assert_eq!(failed["events"].as_array().unwrap().len(), 5);
    records.push(failed);
    arm(&mut renderer, 8);
    let key = static_mesh_gpu::versioned_key("missing.obj", &hash).unwrap();
    let outcome = renderer
        .preparation()
        .load_mesh(&key, "missing.obj", &root, Some(&hash));
    assert!(outcome.is_err());
    let failure = finish(&mut renderer, &outcome);
    assert_eq!(failure["events"], json!([]));
    records.push(failure);
    let mut replacement = pollster::block_on(Renderer::offscreen(128, 128)).unwrap();
    replacement.graphics.device_generation = renderer.graphics.device_generation + 1;
    arm(&mut replacement, 9);
    let outcome = render(&mut replacement, None);
    assert_eq!(outcome, Ok(true));
    let recreated = finish(&mut replacement, &outcome);
    assert_eq!(recreated["events"].as_array().unwrap().len(), 5);
    assert_eq!(
        recreated["context"]["deviceGeneration"],
        replacement.graphics.device_generation
    );
    records.push(recreated);
    arm(&mut replacement, 10);
    assert!(
        replacement
            .preparation()
            .load_texture(
                "unversioned",
                "image.png",
                wgpu::FilterMode::Nearest,
                &root,
                None
            )
            .unwrap()
    );
    let unversioned = finish(&mut replacement, &Ok(true));
    assert_eq!(unversioned["unavailableResourceEvents"], 1);
    records.push(unversioned);
    arm(&mut replacement, 11);
    let original_key =
        static_texture_source::key("image.png", &image_hash, wgpu::FilterMode::Nearest).unwrap();
    assert!(
        replacement
            .preparation()
            .load_texture(
                &original_key,
                "image.png",
                wgpu::FilterMode::Nearest,
                &root,
                Some(&image_hash)
            )
            .unwrap()
    );
    assert!(
        replacement
            .preparation()
            .load_texture(
                &original_key,
                "image.png",
                wgpu::FilterMode::Nearest,
                &root,
                Some(&image_hash)
            )
            .unwrap()
    );
    let texture_shared = finish(&mut replacement, &Ok(true));
    assert_eq!(texture_shared["events"].as_array().unwrap().len(), 1);
    records.push(texture_shared);
    image::RgbaImage::from_pixel(4, 4, image::Rgba([220, 40, 80, 255]))
        .save(root.join("image.png"))
        .unwrap();
    fs::copy(root.join("image.png"), root.join("inputs/image-v2.png")).unwrap();
    let next_hash = sha(&fs::read(root.join("image.png")).unwrap());
    assert_ne!(next_hash, image_hash);
    let next_key =
        static_texture_source::key("image.png", &next_hash, wgpu::FilterMode::Nearest).unwrap();
    arm(&mut replacement, 12);
    assert!(
        replacement
            .preparation()
            .load_texture(
                &next_key,
                "image.png",
                wgpu::FilterMode::Nearest,
                &root,
                Some(&next_hash)
            )
            .unwrap()
    );
    let changed = finish(&mut replacement, &Ok(true));
    assert_eq!(changed["events"][0]["resource"]["contentSha256"], next_hash);
    records.push(changed);
    replacement.release_presentation_resources();
    arm(&mut replacement, 13);
    let mismatch = replacement.preparation().load_texture(
        &original_key,
        "image.png",
        wgpu::FilterMode::Nearest,
        &root,
        Some(&image_hash),
    );
    assert!(
        mismatch
            .as_ref()
            .unwrap_err()
            .contains("RESOURCE_CONTENT_HASH_MISMATCH")
    );
    let rejected = finish(&mut replacement, &mismatch);
    assert_eq!(rejected["events"], json!([]));
    records.push(rejected);
    // The controller material adapter borrows geometry; it is explicitly outside
    // the ordinary static-load trace and must not fabricate vertex events.
    let model = static_mesh_gpu::read_model("mesh.glb", &root, Some(&hash)).unwrap();
    let binding = static_mesh_gpu::upload(
        &replacement.graphics.device,
        &replacement.graphics.queue,
        &replacement.sprite_bind_group_layout,
        &replacement.material_data_layout,
        &replacement.white_texture,
        &model,
    )
    .unwrap();
    let geometry = binding
        .parts
        .iter()
        .map(|p| p.geometry.clone())
        .collect::<Vec<_>>();
    arm(&mut replacement, 14);
    let borrowed = static_mesh_gpu::upload_with_geometry(
        &replacement.graphics.device,
        &replacement.graphics.queue,
        &replacement.sprite_bind_group_layout,
        &replacement.material_data_layout,
        &replacement.white_texture,
        &model,
        &geometry,
    )
    .unwrap();
    assert!(
        borrowed
            .parts
            .iter()
            .zip(&geometry)
            .all(|(p, b)| p.geometry.buffer == b.buffer && p.geometry.bytes == b.bytes)
    );
    let excluded = finish(&mut replacement, &Ok(true));
    assert_eq!(excluded["events"], json!([]));
    records.push(excluded);
    fs::write(root.join("result.json"),serde_json::to_vec_pretty(&json!({"status":"PASS","records":records,"visiblePixels":visible,"adapter":format!("{:?}",renderer.graphics.adapter_info),"scope":"Actual GPU call sites and offscreen renderer; source context is controlled; no ordinary window or numeric performance qualification","qualification":"NOT_RUN"})).unwrap()).unwrap();
    println!(
        "STATIC_UPLOAD_ARTIFACT={}",
        root.join("result.json").display()
    );
}
