use super::*;
use crate::content::image::decode_sprite_image_with_budget;
use crate::gpu_wgpu::drawing::Vertex3D;
use crate::visual::draw::RenderItem;
use crate::visual::snapshot::{snapshot_camera, snapshot_render_items, snapshot_scene3d};
use crate::visual::validation::{validate_snapshot_images, validate_snapshot_meshes};
use sha2::Digest;

const OBJ: &str = "v -0.5 -0.5 0\nv 0.5 -0.5 0\nv 0 0.5 0\nf 1 2 3\n";

#[test]
#[ignore = "actual GPU; terrain graph pixels, shared material identity and retirement"]
fn terrain_material_graph_pixels_revision_sharing_and_retirement() {
    let root = PathBuf::from(std::env::var("AIGAME_STATIC_RESOURCE_ARTIFACTS").unwrap())
        .join("terrain-graph");
    std::fs::create_dir_all(&root).unwrap();
    let mut r = pollster::block_on(Renderer::offscreen(128, 128)).unwrap();
    let mut model = static_glb::decode(&crate::static_upload_events::tests::glb()).unwrap();
    model.parts.truncate(1);
    model.parts[0].texture = None;
    model.parts[0].emissive_texture = None;
    model.parts[0].color = [1.; 4];
    model.parts[0].pbr_factors = [0., 1.];
    let mut geometry = static_glb::decode(&crate::static_upload_events::tests::glb()).unwrap();
    geometry.parts.truncate(1);
    geometry.parts[0].color = [1.; 4];
    let mut value = snapshot(&"a".repeat(64));
    value["payload"]["drawables"]
        .as_array_mut()
        .unwrap()
        .truncate(1);
    let draw = &mut value["payload"]["drawables"][0];
    draw["transform3d"]["position"] = json!([0, 0, 0]);
    draw["tint"] = json!([1, 1, 1, 1]);
    draw["asset"]["projectPath"] = "fixture.glb".into();
    draw["texture"] = Value::Null;
    let items = snapshot_render_items(&value).unwrap();
    let key = if let RenderItem::Mesh3D(m) = &items[0] {
        m.cache_key.clone()
    } else {
        panic!("mesh")
    };
    let frame = |r: &mut Renderer, path: Option<&std::path::Path>| {
        assert!(
            r.render(
                &items,
                snapshot_camera(&value, 128, 128),
                snapshot_scene3d(&value, 128, 128).unwrap(),
                &root,
                path
            )
            .unwrap()
        );
    };
    for (revision, color) in [(1, [1., 0.01, 0.01]), (2, [0.01, 1., 0.01])] {
        let program=Arc::new(crate::material::graph::compile(&json!({"version":1,
            "nodes":[{"id":"color","op":"constant","value":color}],"outputs":{"baseColor":"color"}})).unwrap());
        model.parts[0].graph = Some(program.clone());
        let template = static_mesh_gpu::upload(
            &r.graphics.device,
            &r.graphics.queue,
            &r.sprite_bind_group_layout,
            &r.material_data_layout,
            &r.white_texture,
            &model,
        )
        .unwrap();
        for mode in 0..4 {
            let mut invalid = template.clone();
            match mode {
                0=>invalid.parts[0].alpha_blend=true,
                1=>invalid.parts[0].alpha_cutoff=0.5,
                2=>invalid.parts.push(invalid.parts[0].clone()),
                _=>invalid.parts[0].water=Some(crate::material::water::Water::parse(&json!({"version":1,"skyTexture":{"index":0},"waveScale":3.,"waveSpeed":0.2,"waveStrength":0.1,"shoreNormal":[1.,0.],"shoreOffset":0.,"foamWidth":1.,"foamStrength":0.5,"deepColor":[0.1,0.2,0.3],"shallowColor":[0.3,0.4,0.5],"reflectionStrength":0.4})).unwrap()),
            }
            assert_eq!(
                static_mesh_gpu::upload_surface(
                    &r.graphics.device,
                    &r.graphics.queue,
                    &invalid,
                    &geometry
                )
                .unwrap_err(),
                "TERRAIN_MATERIAL_UNSUPPORTED"
            );
        }
        let surface = static_mesh_gpu::upload_surface(
            &r.graphics.device,
            &r.graphics.queue,
            &template,
            &geometry,
        )
        .unwrap();
        assert!(Arc::ptr_eq(
            surface.parts[0].graph.as_ref().unwrap(),
            &program
        ));
        assert_eq!(
            surface.parts[0].data_bind_group,
            template.parts[0].data_bind_group
        );
        assert_ne!(
            surface.parts[0].geometry.buffer,
            template.parts[0].geometry.buffer
        );
        assert_eq!(
            surface.gpu_bytes,
            static_mesh_gpu::surface_gpu_bytes(&geometry).unwrap()
        );
        assert!(Arc::ptr_eq(
            &surface.shared_allocations[0].0,
            &template.static_allocation
        ));
        assert_eq!(surface.shared_allocations[0].1, template.gpu_bytes);
        let weak = Arc::downgrade(&template.static_allocation);
        drop(template);
        assert!(
            weak.upgrade().is_some(),
            "surface keeps the admitted material payload alive"
        );
        r.scene
            .resources
            .gpu
            .mesh_cache
            .insert(key.clone(), surface);
        let path = root.join(format!("revision-{revision}.png"));
        frame(&mut r, Some(&path));
        assert_eq!(r.scene_pipeline.graph_work(), (1, revision));
        let channel = (revision - 1) as usize;
        let pixels = image::open(path).unwrap().to_rgba8();
        assert!(
            pixels
                .pixels()
                .filter(|p| p[channel] > p[1 - channel].saturating_add(30))
                .count()
                > 40,
            "selected graph must affect actual pixels"
        );
        let bytes = r.scene.static_gpu_payload_bytes().unwrap();
        let work = (
            r.scene.resources.gpu.static_resource_work.read_attempts,
            r.scene.resources.gpu.static_resource_work.gpu_uploads,
        );
        for _ in 0..8 {
            frame(&mut r, None);
        }
        assert_eq!(r.scene_pipeline.graph_work(), (1, revision));
        assert_eq!(r.scene.static_gpu_payload_bytes().unwrap(), bytes);
        assert_eq!(
            work,
            (
                r.scene.resources.gpu.static_resource_work.read_attempts,
                r.scene.resources.gpu.static_resource_work.gpu_uploads
            )
        );
    }
    r.release_presentation_resources();
    assert_eq!(r.scene_pipeline.graph_work(), (0, 2));
    assert_eq!(r.scene.static_gpu_payload_bytes().unwrap(), 0);
}

#[test]
#[ignore = "actual GPU; complete material identity, allocation accounting and ownership"]
fn static_resource_material_binding_sharing_identity_and_bytes() {
    let r = pollster::block_on(Renderer::offscreen(64, 64)).unwrap();
    let raw = crate::static_upload_events::tests::glb();
    let water=crate::material::water::Water::parse(&json!({"version":1,"skyTexture":{"index":0},
        "waveScale":3.,"waveSpeed":0.2,"waveStrength":0.1,"shoreNormal":[1.,0.],"shoreOffset":0.,
        "foamWidth":1.,"foamStrength":0.5,"deepColor":[0.1,0.2,0.3],"shallowColor":[0.3,0.4,0.5],"reflectionStrength":0.4})).unwrap();
    for (mode, shared) in [
        ("same", true),
        ("color", true),
        ("ao", false),
        ("direction", false),
        ("sampler", false),
        ("water", true),
        ("water-speed", false),
        ("water-sky", false),
    ] {
        let mut model = static_glb::decode(&raw).unwrap();
        assert_eq!(model.parts.len(), 2);
        if mode.starts_with("water") {
            for part in &mut model.parts {
                part.water = Some(water.clone());
                part.auxiliary_texture = part.texture.clone();
            }
        }
        match mode {
            "color" => model.parts[1].color[0] = 0.2,
            "ao" => model.parts[1].occlusion_strength = 0.5,
            "direction" => model.parts[1].toon_direction = [0., 1., 0.],
            "sampler" => {
                for part in &mut model.parts {
                    part.normal_texture = part.texture.clone();
                }
                model.parts[1].normal_texture.as_mut().unwrap().wrap_s =
                    gltf::texture::WrappingMode::ClampToEdge;
            }
            "water-speed" => model.parts[1].water.as_mut().unwrap().wave_speed = 0.3,
            "water-sky" => {
                model.parts[1]
                    .auxiliary_texture
                    .as_mut()
                    .unwrap()
                    .mag_filter = Some(gltf::texture::MagFilter::Nearest)
            }
            _ => {}
        }
        let mut trace = crate::static_upload_events::Capture::new(None, 1, 1, None);
        let binding = static_mesh_gpu::upload_observed(
            &r.graphics.device,
            &r.graphics.queue,
            &r.sprite_bind_group_layout,
            &r.material_data_layout,
            &r.white_texture,
            &model,
            Some((
                &mut trace,
                crate::static_upload_events::Resource {
                    path: "fixture.glb",
                    hash: None,
                },
            )),
        )
        .unwrap();
        assert_eq!(
            binding.parts[0].data_bind_group == binding.parts[1].data_bind_group,
            shared,
            "{mode}"
        );
        assert_eq!(
            binding.parts[0].geometry.buffer, binding.parts[1].geometry.buffer,
            "one model allocation"
        );
        assert!(
            binding.parts[0].geometry.bytes.end <= binding.parts[1].geometry.bytes.start,
            "part ranges remain disjoint"
        );
        for (part, source) in binding.parts.iter().zip(&model.parts) {
            assert_eq!(part.color, source.color);
        }
        let evidence = trace.finish(&Ok(true)).unwrap();
        let events = evidence["events"].as_array().unwrap();
        assert_eq!(
            events
                .iter()
                .filter(|v| v["category"] == "static-mesh-material-settings")
                .count(),
            if shared { 1 } else { 2 },
            "{mode}"
        );
        assert_eq!(
            binding.gpu_bytes,
            events
                .iter()
                .map(|v| v["payloadBytes"].as_u64().unwrap())
                .sum::<u64>(),
            "{mode}"
        );
        assert_eq!(
            binding.gpu_bytes,
            static_mesh_gpu::estimated_gpu_bytes(&model).unwrap()
        );
        let other = static_mesh_gpu::upload(
            &r.graphics.device,
            &r.graphics.queue,
            &r.sprite_bind_group_layout,
            &r.material_data_layout,
            &r.white_texture,
            &model,
        )
        .unwrap();
        assert_ne!(
            binding.parts[0].data_bind_group, other.parts[0].data_bind_group,
            "no cross-resource binding cache"
        );
    }
}

#[test]
fn static_resource_upload_mapping_is_validated_then_released() {
    let root = PathBuf::from(std::env::var("AIGAME_STATIC_RESOURCE_ARTIFACTS").unwrap())
        .join("mapping-release");
    std::fs::create_dir_all(&root).unwrap();
    let raw = crate::static_upload_events::tests::glb();
    let n = u32::from_le_bytes(raw[12..16].try_into().unwrap()) as usize;
    let mut doc: Value = serde_json::from_slice(&raw[20..20 + n]).unwrap();
    let repack = |doc: &Value| {
        let mut text = serde_json::to_vec(doc).unwrap();
        while text.len() % 4 != 0 {
            text.push(b' ');
        }
        let mut bytes = b"glTF".to_vec();
        bytes.extend(2u32.to_le_bytes());
        bytes.extend(((20 + text.len() + raw.len() - 20 - n) as u32).to_le_bytes());
        bytes.extend((text.len() as u32).to_le_bytes());
        bytes.extend(b"JSON");
        bytes.extend(text);
        bytes.extend(&raw[20 + n..]);
        bytes
    };
    for primitive in doc["meshes"][0]["primitives"].as_array_mut().unwrap() {
        primitive["extras"] = json!({"forgepilotVertexMapping":{"version":1,"partId":"fixture:part","sourcePartId":"fixture:source","vertexIds":["fixture:a","fixture:b","fixture:c"]}});
    }
    let bytes = repack(&doc);
    std::fs::write(root.join("mesh.glb"), &bytes).unwrap();
    let hash = digest(&bytes);
    let full = static_mesh_gpu::read_model("mesh.glb", &root, Some(&hash)).unwrap();
    assert!(full.parts.iter().all(|p| p.vertex_mapping.is_some()));
    let uploaded = static_mesh_gpu::read_upload_model("mesh.glb", &root, Some(&hash)).unwrap();
    assert!(uploaded.parts.iter().all(|p| p.vertex_mapping.is_none()));
    for (a, b) in full.parts.iter().zip(&uploaded.parts) {
        assert_eq!(
            bytemuck::cast_slice::<_, u8>(&a.vertices),
            bytemuck::cast_slice::<_, u8>(&b.vertices)
        );
    }
    doc["meshes"][0]["primitives"][0]["extras"]["forgepilotVertexMapping"]["vertexIds"][0] =
        "INVALID".into();
    let bad = repack(&doc);
    std::fs::write(root.join("bad.glb"), &bad).unwrap();
    assert!(
        static_mesh_gpu::read_upload_model("bad.glb", &root, Some(&digest(&bad)))
            .unwrap_err()
            .contains("vertex mapping semantic ID")
    );
    assert!(
        static_mesh_gpu::read_upload_model("mesh.glb", &root, Some(&"0".repeat(64)))
            .unwrap_err()
            .contains("RESOURCE_CONTENT_HASH_MISMATCH")
    );
}

#[test]
#[ignore = "actual GPU; packed part ranges, borrowed validation and pixel parity"]
fn static_resource_shared_geometry_ranges_pixels_and_replacement() {
    use crate::gpu_wgpu::drawing::MeshGeometry;
    use wgpu::util::DeviceExt;
    let root = PathBuf::from(std::env::var("AIGAME_STATIC_RESOURCE_ARTIFACTS").unwrap())
        .join("geometry-ranges");
    std::fs::create_dir_all(&root).unwrap();
    let mut model = static_glb::decode(&crate::static_upload_events::tests::glb()).unwrap();
    for (index, part) in model.parts.iter_mut().enumerate() {
        for vertex in &mut part.vertices {
            vertex.position[0] = vertex.position[0] * 0.45 + if index == 0 { -0.5 } else { 0.5 };
        }
        part.texture = None;
        part.emissive_texture = None;
        part.color = if index == 0 {
            [1., 0.05, 0.05, 1.]
        } else {
            [0.05, 1., 0.05, 1.]
        };
    }
    let mut r = pollster::block_on(Renderer::offscreen(128, 128)).unwrap();
    let mut capture = crate::static_upload_events::Capture::new(None, 1, 1, None);
    let packed = static_mesh_gpu::upload_observed(
        &r.graphics.device,
        &r.graphics.queue,
        &r.sprite_bind_group_layout,
        &r.material_data_layout,
        &r.white_texture,
        &model,
        Some((
            &mut capture,
            crate::static_upload_events::Resource {
                path: "fixture.glb",
                hash: None,
            },
        )),
    )
    .unwrap();
    let events = capture.finish(&Ok(true)).unwrap();
    assert_eq!(
        events["events"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|e| e["category"] == "static-mesh-vertices")
            .count(),
        1
    );
    let size = std::mem::size_of_val(model.parts[0].vertices.as_slice()) as u64;
    assert_eq!(packed.parts[0].geometry.bytes, 0..size);
    assert_eq!(packed.parts[1].geometry.bytes, size..size * 2);
    assert_eq!(
        packed.parts[0].geometry.buffer,
        packed.parts[1].geometry.buffer
    );
    let discrete = model
        .parts
        .iter()
        .map(|p| {
            MeshGeometry::whole(r.graphics.device.create_buffer_init(
                &wgpu::util::BufferInitDescriptor {
                    label: Some("discrete-geometry-reference"),
                    contents: bytemuck::cast_slice(&p.vertices),
                    usage: wgpu::BufferUsages::VERTEX,
                },
            ))
        })
        .collect::<Vec<_>>();
    let borrow = |g: &[MeshGeometry]| {
        static_mesh_gpu::upload_with_geometry(
            &r.graphics.device,
            &r.graphics.queue,
            &r.sprite_bind_group_layout,
            &r.material_data_layout,
            &r.white_texture,
            &model,
            g,
        )
    };
    let reference = borrow(&discrete).unwrap();
    let views = packed
        .parts
        .iter()
        .map(|p| p.geometry.clone())
        .collect::<Vec<_>>();
    let borrowed = borrow(&views).unwrap();
    assert_eq!(
        borrowed.parts[1].geometry.bytes,
        packed.parts[1].geometry.bytes
    );
    for mode in 0..4 {
        let mut invalid = views.clone();
        match mode {
            0 => invalid[1].bytes.start += 4,
            1 => invalid[1].bytes.start += 1,
            2 => {
                invalid[1].bytes.start += size;
                invalid[1].bytes.end += size;
            }
            _ => invalid[1].bytes = 20..0,
        }
        assert_eq!(
            borrow(&invalid).unwrap_err(),
            "NATIVE_CONTROLLER_PLAYER_MATERIAL_GEOMETRY_INVALID"
        );
    }
    let mut value = snapshot(&"a".repeat(64));
    value["payload"]["drawables"]
        .as_array_mut()
        .unwrap()
        .truncate(1);
    value["payload"]["drawables"][0]["transform3d"]["position"] = json!([0, 0, 0]);
    value["payload"]["drawables"][0]["tint"] = json!([1, 1, 1, 1]);
    value["payload"]["drawables"][0]["asset"]["projectPath"] = "fixture.glb".into();
    value["payload"]["drawables"][0]["texture"] = Value::Null;
    let items = crate::visual::snapshot::snapshot_render_items(&value).unwrap();
    let key = if let crate::visual::draw::RenderItem::Mesh3D(m) = &items[0] {
        m.cache_key.clone()
    } else {
        panic!("mesh")
    };
    let render = |r: &mut Renderer, name: &str| {
        r.render(
            &items,
            snapshot_camera(&value, 128, 128),
            snapshot_scene3d(&value, 128, 128).unwrap(),
            &root,
            Some(&root.join(name)),
        )
        .unwrap()
    };
    r.scene
        .resources
        .gpu
        .mesh_cache
        .insert(key.clone(), packed.clone());
    assert!(render(&mut r, "packed.png"));
    r.scene
        .resources
        .gpu
        .mesh_cache
        .insert(key.clone(), reference);
    assert!(render(&mut r, "reference.png"));
    assert_eq!(
        std::fs::read(root.join("packed.png")).unwrap(),
        std::fs::read(root.join("reference.png")).unwrap()
    );
    let pixels = image::open(root.join("packed.png")).unwrap().to_rgba8();
    for channel in [0, 1] {
        assert!(
            pixels
                .pixels()
                .filter(|p| p[channel] > p[1 - channel].saturating_add(30))
                .count()
                > 40,
            "each separated colored part must remain visible"
        );
    }
    // A dynamic replacement of the second part resets its range, never retaining
    // the static model offset; the other part continues to reference the arena.
    let mut replaced = packed;
    replaced.parts[1].geometry = discrete[1].clone();
    assert_eq!(replaced.parts[1].geometry.bytes.start, 0);
    r.scene.resources.gpu.mesh_cache.insert(key, replaced);
    assert!(render(&mut r, "replaced.png"));
    assert_eq!(
        std::fs::read(root.join("packed.png")).unwrap(),
        std::fs::read(root.join("replaced.png")).unwrap()
    );
    r.scene.replace_native_scene_resources(&[]);
    assert!(r.scene.resources.gpu.mesh_cache.is_empty());
    assert_eq!(r.scene.owned_resource_gpu_payload_bytes().unwrap(), 0);
}
#[test]
#[ignore = "local GPU; invisible immutable reads complete without re-submission"]
fn static_resource_invisible_inflight_completion() {
    let root = PathBuf::from(std::env::var("AIGAME_STATIC_RESOURCE_ARTIFACTS").unwrap())
        .join("invisible-inflight");
    std::fs::create_dir_all(&root).unwrap();
    std::fs::write(root.join("mesh.obj"), OBJ).unwrap();
    image::RgbaImage::from_pixel(2, 2, image::Rgba([30, 80, 140, 255]))
        .save(root.join("image.png"))
        .unwrap();
    let hash = digest(OBJ.as_bytes());
    let image_hash = digest(&std::fs::read(root.join("image.png")).unwrap());
    let key = static_mesh_gpu::versioned_key("mesh.obj", &hash).unwrap();
    let image_key =
        static_texture_source::key("image.png", &image_hash, wgpu::FilterMode::Nearest).unwrap();
    let mut r = pollster::block_on(Renderer::offscreen(64, 64)).unwrap();
    let (sent, ready) = std::sync::mpsc::channel();
    let mut mesh = crate::content::ReadLane::default();
    let mut texture = crate::content::ReadLane::default();
    let wake: Arc<dyn Fn() + Send + Sync> = Arc::new(move || {
        let _ = sent.send(());
    });
    mesh.wake = Some(wake.clone());
    texture.wake = Some(wake);
    r.scene.resources.content.mesh_reads = Some(mesh);
    r.scene.resources.content.texture_reads = Some(texture);
    assert!(
        !r.preparation()
            .load_mesh(&key, "mesh.obj", &root, Some(&hash))
            .unwrap()
    );
    assert!(
        !r.preparation()
            .load_texture(
                &image_key,
                "image.png",
                wgpu::FilterMode::Nearest,
                &root,
                Some(&image_hash)
            )
            .unwrap()
    );
    r.scene.retain_static_resources(&[]); // Visibility changes are not cancellation.
    ready.recv_timeout(Duration::from_secs(5)).unwrap();
    ready.recv_timeout(Duration::from_secs(5)).unwrap();
    let empty = json!({"payload":{"drawables":[],"cameras":[],"lights":[]}});
    assert!(
        r.render(
            &[],
            snapshot_camera(&empty, 64, 64),
            snapshot_scene3d(&empty, 64, 64).unwrap(),
            &root,
            None
        )
        .unwrap()
    );
    assert!(r.scene.resources.gpu.mesh_cache.contains_key(&key));
    assert!(r.scene.resources.gpu.texture_cache.contains_key(&image_key));
    assert!(
        r.preparation()
            .load_mesh(&key, "mesh.obj", &root, Some(&hash))
            .unwrap()
    );
    assert!(
        r.preparation()
            .load_texture(
                &image_key,
                "image.png",
                wgpu::FilterMode::Nearest,
                &root,
                Some(&image_hash)
            )
            .unwrap()
    );
    for work in [
        &r.scene.resources.content.mesh_reads.as_ref().unwrap().work,
        &r.scene
            .resources
            .content
            .texture_reads
            .as_ref()
            .unwrap()
            .work,
    ] {
        assert_eq!(
            (
                work.submitted,
                work.delivered,
                work.cancelled,
                work.discarded
            ),
            (1, 1, 0, 0)
        );
    }
    r.scene.replace_native_scene_resources(&[]);
    assert!(r.scene.resources.gpu.mesh_cache.is_empty());
    assert!(r.scene.resources.gpu.texture_cache.is_empty());
    assert_eq!(r.scene.owned_resource_gpu_payload_bytes().unwrap(), 0);
}
#[test]
#[ignore = "requires actual GPU and explicit artifact directory"]
fn static_resource_background_read_and_presentation() {
    let root = PathBuf::from(std::env::var("AIGAME_STATIC_RESOURCE_ARTIFACTS").unwrap())
        .join("async-read");
    std::fs::create_dir_all(&root).unwrap();
    std::fs::write(root.join("mesh.obj"), OBJ).unwrap();
    let mut renderer = pollster::block_on(Renderer::offscreen(256, 256)).unwrap();
    // Exercise the ordinary window CPU lane with deterministic offscreen GPU output.
    let (wake, ready) = std::sync::mpsc::channel();
    let mut lane = crate::content::ReadLane::default();
    lane.wake = Some(Arc::new(move || {
        let _ = wake.send(());
    }));
    renderer.scene.resources.content.mesh_reads = Some(lane);
    let hash = digest(OBJ.as_bytes());
    let key = static_mesh_gpu::versioned_key("mesh.obj", &hash).unwrap();
    assert!(
        !renderer
            .preparation()
            .load_mesh(&key, "mesh.obj", &root, Some(&hash))
            .unwrap()
    );
    assert!(renderer.scene.resources.gpu.mesh_cache.is_empty());
    ready.recv_timeout(Duration::from_secs(5)).unwrap();
    let value = snapshot(&hash);
    let items = snapshot_render_items(&value).unwrap();
    assert!(
        renderer
            .render(
                &items,
                snapshot_camera(&value, 256, 256),
                snapshot_scene3d(&value, 256, 256).unwrap(),
                &root,
                Some(&root.join("loaded.png"))
            )
            .unwrap()
    );
    for _ in 0..8 {
        assert!(
            renderer
                .render(
                    &items,
                    snapshot_camera(&value, 256, 256),
                    snapshot_scene3d(&value, 256, 256).unwrap(),
                    &root,
                    None
                )
                .unwrap()
        );
    }
    assert_eq!(
        renderer
            .scene
            .resources
            .gpu
            .static_resource_work
            .read_attempts,
        1
    );
    assert_eq!(
        renderer
            .scene
            .resources
            .gpu
            .static_resource_work
            .decoded_models,
        1
    );
    assert_eq!(
        renderer
            .scene
            .resources
            .gpu
            .static_resource_work
            .gpu_uploads,
        1
    );
    assert_eq!(
        renderer
            .scene
            .resources
            .content
            .mesh_reads
            .as_ref()
            .unwrap()
            .work
            .submitted,
        1
    );
    assert_eq!(
        renderer
            .scene
            .resources
            .content
            .mesh_reads
            .as_ref()
            .unwrap()
            .work
            .delivered,
        1
    );
    assert!(
        renderer
            .render(
                &[],
                snapshot_camera(&value, 256, 256),
                snapshot_scene3d(&value, 256, 256).unwrap(),
                &root,
                None
            )
            .unwrap()
    );
    // A hidden draw does not retire its content version. Reappearing must not
    // reread/decode/upload; explicit scene replacement still retires unused data.
    assert!(renderer.scene.resources.gpu.mesh_cache.contains_key(&key));
    assert!(
        renderer
            .render(
                &items,
                snapshot_camera(&value, 256, 256),
                snapshot_scene3d(&value, 256, 256).unwrap(),
                &root,
                None
            )
            .unwrap()
    );
    assert_eq!(
        renderer
            .scene
            .resources
            .gpu
            .static_resource_work
            .read_attempts,
        1
    );
    renderer.scene.replace_native_scene_resources(&[]);
    assert!(renderer.scene.resources.gpu.mesh_cache.is_empty());
    assert_eq!(renderer.scene.static_gpu_payload_bytes().unwrap(), 0);
    std::fs::write(root.join("result.json"),serde_json::to_vec_pretty(&json!({"status":"PASS","qualification":"NOT_RUN","work":renderer.scene.resources.gpu.static_resource_work,"lane":renderer.scene.resources.content.mesh_reads.as_ref().unwrap().work,"residentBytes":renderer.scene.static_gpu_payload_bytes().unwrap(),"scope":"Actual offscreen GPU using window CPU read lane; OS input latency not measured"})).unwrap()).unwrap();
    // Active A finishes after the draw order becomes [B, A]. A's completion
    // was already consumed; the earlier B miss must schedule another redraw.
    while ready.try_recv().is_ok() {}
    assert!(
        !renderer
            .preparation()
            .load_mesh(&key, "mesh.obj", &root, Some(&hash))
            .unwrap()
    );
    ready.recv_timeout(Duration::from_secs(5)).unwrap();
    let second = format!("{OBJ}# distinct content\n");
    std::fs::write(root.join("second.obj"), &second).unwrap();
    let second_hash = digest(second.as_bytes());
    let mut reordered = value.clone();
    reordered["payload"]["drawables"][0]["asset"] = json!({"id":"fixture:second","kind":"mesh","projectPath":"second.obj","sourceHash":second_hash});
    let reordered_items = snapshot_render_items(&reordered).unwrap();
    let render = |renderer: &mut Renderer| {
        renderer
            .render(
                &reordered_items,
                snapshot_camera(&reordered, 256, 256),
                snapshot_scene3d(&reordered, 256, 256).unwrap(),
                &root,
                None,
            )
            .unwrap()
    };
    assert!(!render(&mut renderer));
    ready.recv_timeout(Duration::from_secs(5)).unwrap();
    // Completed immutable results are installed before traversing reordered draws.
    assert!(render(&mut renderer));
    assert_eq!(renderer.scene.resources.gpu.mesh_cache.len(), 2);
    assert_eq!(
        renderer
            .scene
            .resources
            .content
            .mesh_reads
            .as_ref()
            .unwrap()
            .work
            .discarded,
        0
    );
    assert_eq!(
        renderer
            .scene
            .resources
            .gpu
            .static_resource_work
            .read_attempts,
        3
    );
    renderer.release_presentation_resources();
    assert_eq!(renderer.scene.static_gpu_payload_bytes().unwrap(), 0);
    std::fs::write(root.join("reordered.json"),serde_json::to_vec_pretty(&json!({"status":"PASS","work":renderer.scene.resources.gpu.static_resource_work,"lane":renderer.scene.resources.content.mesh_reads.as_ref().unwrap().work,"residentBytes":renderer.scene.static_gpu_payload_bytes().unwrap()})).unwrap()).unwrap();
}
fn digest(bytes: &[u8]) -> String {
    format!("{:x}", sha2::Sha256::digest(bytes))
}

#[test]
#[ignore = "requires actual GPU and explicit artifact directory"]
fn static_resource_invisible_reuse_pressure_and_version_fence() {
    let root =
        PathBuf::from(std::env::var("AIGAME_STATIC_RESOURCE_ARTIFACTS").unwrap()).join("residency");
    std::fs::create_dir_all(&root).unwrap();
    std::fs::write(root.join("one.obj"), OBJ).unwrap();
    let second = format!("{OBJ}# new version\n");
    std::fs::write(root.join("two.obj"), &second).unwrap();
    let first_hash = digest(OBJ.as_bytes());
    let second_hash = digest(second.as_bytes());
    let first = static_mesh_gpu::versioned_key("one.obj", &first_hash).unwrap();
    let second = static_mesh_gpu::versioned_key("two.obj", &second_hash).unwrap();
    let mut renderer = pollster::block_on(Renderer::offscreen(32, 32)).unwrap();
    assert!(
        renderer
            .preparation()
            .load_mesh(&first, "one.obj", &root, Some(&first_hash))
            .unwrap()
    );
    let payload = renderer.scene.static_gpu_payload_bytes().unwrap();
    renderer.scene.retain_static_resources(&[]);
    assert!(
        renderer
            .preparation()
            .load_mesh(&first, "one.obj", &root, Some(&first_hash))
            .unwrap()
    );
    assert_eq!(
        renderer
            .scene
            .resources
            .gpu
            .static_resource_work
            .read_attempts,
        1
    );
    assert!(
        renderer
            .preparation()
            .load_mesh(&first, "one.obj", &root, Some(&second_hash))
            .unwrap_err()
            .contains("IDENTITY")
    );
    renderer.scene.resources.gpu.static_mesh_budget = payload;
    renderer.scene.retain_static_resources(&[]);
    assert!(
        renderer
            .preparation()
            .load_mesh(&second, "two.obj", &root, Some(&second_hash))
            .unwrap()
    );
    assert!(!renderer.scene.resources.gpu.mesh_cache.contains_key(&first));
    assert!(
        renderer
            .scene
            .resources
            .gpu
            .mesh_cache
            .contains_key(&second)
    );
    assert!(renderer.scene.static_gpu_payload_bytes().unwrap() <= payload);
    let items = snapshot_render_items(&snapshot(&first_hash)).unwrap();
    renderer.scene.retain_static_resources(&[]);
    assert!(
        renderer
            .preparation()
            .load_mesh(&first, "one.obj", &root, Some(&first_hash))
            .unwrap()
    );
    renderer.scene.retain_static_resources(&items);
    assert!(
        renderer
            .preparation()
            .load_mesh(&second, "two.obj", &root, Some(&second_hash))
            .unwrap_err()
            .contains("BUDGET")
    );
    assert!(renderer.scene.resources.gpu.mesh_cache.contains_key(&first));
    renderer.scene.replace_native_scene_resources(&[]);
    assert_eq!(renderer.scene.static_gpu_payload_bytes().unwrap(), 0);
}

#[test]
fn static_resource_texture_snapshot_identity() {
    let root = std::env::temp_dir().join(format!("r10-texture-identity-{}", std::process::id()));
    std::fs::create_dir_all(&root).unwrap();
    image::RgbaImage::new(2, 2)
        .save(root.join("image.png"))
        .unwrap();
    let hash = digest(&std::fs::read(root.join("image.png")).unwrap());
    let asset = json!({"id":"fixture:image","projectPath":"image.png","sourceHash":hash});
    let value = json!({"payload":{"drawables":[{"id":"fixture:sprite","objectId":"fixture:sprite","space":"2d","primitive":"sprite2d","visible":true,"filter":"nearest","asset":asset}]}});
    let items = snapshot_render_items(&value).unwrap();
    let RenderItem::Sprite(sprite) = &items[0] else {
        panic!("sprite missing")
    };
    assert_eq!(sprite.expected_hash.as_deref(), Some(hash.as_str()));
    assert_eq!(
        sprite.cache_key,
        static_texture_source::key("image.png", &hash, wgpu::FilterMode::Nearest).unwrap()
    );
    assert_ne!(
        sprite.cache_key,
        static_texture_source::key("image.png", &hash, wgpu::FilterMode::Linear).unwrap()
    );
    assert_ne!(
        sprite.cache_key,
        static_texture_source::key("image.svg", &hash, wgpu::FilterMode::Nearest).unwrap()
    );
    assert_eq!(validate_snapshot_images(&value, &root).unwrap(), 1);
    let mut bad = value.clone();
    bad["payload"]["drawables"][0]["asset"]["derivedHash"] = json!("bad");
    assert!(snapshot_render_items(&bad).is_err());
    let mut conflicting = value.clone();
    let mut duplicate = value["payload"]["drawables"][0].clone();
    duplicate["asset"]["derivedHash"] = json!("0".repeat(64));
    conflicting["payload"]["drawables"]
        .as_array_mut()
        .unwrap()
        .push(duplicate);
    assert!(
        validate_snapshot_images(&conflicting, &root)
            .unwrap_err()
            .contains("HASH_MISMATCH")
    );
    std::fs::write(root.join("image.png"), "not a PNG").unwrap();
    assert!(
        validate_snapshot_images(&value, &root)
            .unwrap_err()
            .contains("HASH_MISMATCH")
    );
}

#[test]
#[ignore = "requires actual GPU and explicit artifact directory"]
fn static_resource_texture_hash_before_gpu_publication() {
    let root = std::path::PathBuf::from(std::env::var("AIGAME_STATIC_RESOURCE_ARTIFACTS").unwrap())
        .join("texture-identity");
    std::fs::create_dir_all(&root).unwrap();
    image::RgbaImage::new(2, 2)
        .save(root.join("image.png"))
        .unwrap();
    let bytes = std::fs::read(root.join("image.png")).unwrap();
    let hash = digest(&bytes);
    let linear = static_texture_source::key("image.png", &hash, wgpu::FilterMode::Linear).unwrap();
    let nearest =
        static_texture_source::key("image.png", &hash, wgpu::FilterMode::Nearest).unwrap();
    let mut renderer = pollster::block_on(Renderer::offscreen(64, 64)).unwrap();
    assert!(
        renderer
            .preparation()
            .load_texture(
                "wrong-key",
                "image.png",
                wgpu::FilterMode::Linear,
                &root,
                Some(&hash)
            )
            .unwrap_err()
            .contains("IDENTITY_MISMATCH")
    );
    assert!(renderer.scene.resources.gpu.texture_cache.is_empty());
    renderer
        .preparation()
        .load_texture(
            &linear,
            "image.png",
            wgpu::FilterMode::Linear,
            &root,
            Some(&hash),
        )
        .unwrap();
    std::fs::write(root.join("image.png"), "changed bytes").unwrap();
    renderer
        .preparation()
        .load_texture(
            &linear,
            "image.png",
            wgpu::FilterMode::Linear,
            &root,
            Some(&hash),
        )
        .unwrap();
    assert!(
        renderer
            .preparation()
            .load_texture(
                &nearest,
                "image.png",
                wgpu::FilterMode::Nearest,
                &root,
                Some(&hash)
            )
            .unwrap_err()
            .contains("HASH_MISMATCH")
    );
    assert_eq!(renderer.scene.resources.gpu.texture_cache.len(), 1);
    std::fs::write(root.join("image.png"), bytes).unwrap();
    renderer
        .preparation()
        .load_texture(
            &nearest,
            "image.png",
            wgpu::FilterMode::Nearest,
            &root,
            Some(&hash),
        )
        .unwrap();
    assert_eq!(renderer.scene.resources.gpu.texture_cache.len(), 2);
    assert_eq!(renderer.scene.static_gpu_payload_bytes().unwrap(), 32);
    renderer.release_presentation_resources();
    assert_eq!(renderer.scene.static_gpu_payload_bytes().unwrap(), 0);
    std::fs::write(root.join("result.json"),serde_json::to_vec_pretty(&json!({"status":"PASS","qualification":"NOT_RUN",
        "wrongKeyRejected":true,"residentVersionReused":true,"changedBytesRejectedBeforePublication":true,
        "filterBindings":2,"payloadBytesBeforeRelease":32,"payloadBytesAfterRelease":0})).unwrap()).unwrap();
}

#[test]
fn static_resource_gpu_payload_estimate() {
    let root = std::env::temp_dir().join(format!("r10-resource-estimate-{}", std::process::id()));
    std::fs::create_dir_all(&root).unwrap();
    std::fs::write(root.join("mesh.obj"), OBJ).unwrap();
    let mut model = static_mesh_gpu::read_model("mesh.obj", &root, None).unwrap();
    // The shared material layout now owns water/PBR fields as well as base color.
    let base = 3 * std::mem::size_of::<Vertex3D>() as u64
        + crate::material_data_binding::SETTINGS_BYTES as u64;
    assert_eq!(static_mesh_gpu::estimated_gpu_bytes(&model).unwrap(), base);
    model.images.push(image::RgbaImage::new(3, 5));
    let texture = static_glb::StaticTexture {
        image: 0,
        wrap_s: gltf::texture::WrappingMode::Repeat,
        wrap_t: gltf::texture::WrappingMode::Repeat,
        min_filter: None,
        mag_filter: None,
    };
    model.parts[0].texture = Some(texture.clone());
    model.parts[0].emissive_texture = Some(texture.clone());
    // Same sampler and color space share one allocation, including 3x5, 1x2, 1x1 mips.
    assert_eq!(
        static_mesh_gpu::estimated_gpu_bytes(&model).unwrap(),
        base + 72
    );
    model.parts[0].normal_texture = Some(texture);
    assert_eq!(
        static_mesh_gpu::estimated_gpu_bytes(&model).unwrap(),
        base + 144
    );
    model.parts[0].normal_texture.as_mut().unwrap().min_filter =
        Some(gltf::texture::MinFilter::Nearest);
    assert_eq!(
        static_mesh_gpu::estimated_gpu_bytes(&model).unwrap(),
        base + 72 + 60
    );
}

#[test]
fn static_resource_texture_decode_budget() {
    let svg = br#"<svg xmlns="http://www.w3.org/2000/svg" width="8" height="4"><rect width="8" height="4" fill="red"/></svg>"#;
    assert!(
        decode_sprite_image_with_budget(svg, Path::new("texture.svg"), 127, 8192)
            .unwrap_err()
            .contains("BUDGET_EXCEEDED")
    );
    assert_eq!(
        decode_sprite_image_with_budget(svg, Path::new("texture.svg"), 128, 8192)
            .unwrap()
            .0
            .len(),
        128
    );
    assert!(decode_sprite_image_with_budget(svg, Path::new("texture.svg"), 128, 7).is_err());
    let mut encoded = std::io::Cursor::new(Vec::new());
    image::RgbaImage::new(8, 4)
        .write_to(&mut encoded, image::ImageFormat::Png)
        .unwrap();
    assert!(
        decode_sprite_image_with_budget(encoded.get_ref(), Path::new("texture.png"), 127, 8192)
            .is_err()
    );
    assert_eq!(
        decode_sprite_image_with_budget(encoded.get_ref(), Path::new("texture.png"), 128, 8192)
            .unwrap()
            .1,
        [8, 4]
    );
}

#[test]
#[ignore = "requires actual GPU and explicit artifact directory"]
fn static_resource_gpu_mesh_and_texture_budget() {
    let root = std::path::PathBuf::from(std::env::var("AIGAME_STATIC_RESOURCE_ARTIFACTS").unwrap())
        .join("mixed-budget");
    std::fs::create_dir_all(&root).unwrap();
    std::fs::write(root.join("mesh.obj"), OBJ).unwrap();
    image::RgbaImage::new(8, 4)
        .save(root.join("texture.png"))
        .unwrap();
    let hash = digest(OBJ.as_bytes());
    let key = static_mesh_gpu::versioned_key("mesh.obj", &hash).unwrap();
    let mut renderer = pollster::block_on(Renderer::offscreen(64, 64)).unwrap();
    renderer
        .preparation()
        .load_mesh(&key, "mesh.obj", &root, Some(&hash))
        .unwrap();
    let mesh_bytes = renderer.scene.static_gpu_payload_bytes().unwrap();
    renderer.scene.resources.gpu.static_mesh_budget = mesh_bytes + 127;
    assert!(
        renderer
            .preparation()
            .load_texture(
                "texture",
                "texture.png",
                wgpu::FilterMode::Linear,
                &root,
                None
            )
            .unwrap_err()
            .contains("BUDGET_EXCEEDED")
    );
    assert!(renderer.scene.resources.gpu.texture_cache.is_empty());
    assert_eq!(
        renderer.scene.static_gpu_payload_bytes().unwrap(),
        mesh_bytes
    );
    renderer.scene.resources.gpu.static_mesh_budget += 1;
    renderer
        .preparation()
        .load_texture(
            "texture",
            "texture.png",
            wgpu::FilterMode::Linear,
            &root,
            None,
        )
        .unwrap();
    assert_eq!(
        renderer.scene.static_gpu_payload_bytes().unwrap(),
        mesh_bytes + 128
    );
    renderer
        .preparation()
        .load_texture(
            "texture",
            "texture.png",
            wgpu::FilterMode::Linear,
            &root,
            None,
        )
        .unwrap();
    assert_eq!(renderer.scene.resources.gpu.texture_cache.len(), 1);
    renderer.release_presentation_resources();
    assert_eq!(renderer.scene.static_gpu_payload_bytes().unwrap(), 0);
    renderer
        .preparation()
        .load_texture(
            "texture",
            "texture.png",
            wgpu::FilterMode::Linear,
            &root,
            None,
        )
        .unwrap();
    renderer.scene.resources.gpu.static_mesh_budget = mesh_bytes + 127;
    assert!(
        renderer
            .preparation()
            .load_mesh(&key, "mesh.obj", &root, Some(&hash))
            .unwrap_err()
            .contains("BUDGET_EXCEEDED")
    );
    assert!(renderer.scene.resources.gpu.mesh_cache.is_empty());
    assert_eq!(renderer.scene.static_gpu_payload_bytes().unwrap(), 128);
    renderer.scene.resources.gpu.static_mesh_budget += 1;
    renderer
        .preparation()
        .load_mesh(&key, "mesh.obj", &root, Some(&hash))
        .unwrap();
    std::fs::write(root.join("result.json"), serde_json::to_vec_pretty(&json!({"status":"PASS","qualification":"NOT_RUN",
        "meshBytes":mesh_bytes,"textureBytes":128,"combinedBytes":renderer.scene.static_gpu_payload_bytes().unwrap(),
        "bothLoadOrders":true,"rejectedBeforePublication":true,"releaseToZero":true})).unwrap()).unwrap();
}

#[test]
#[ignore = "requires actual GPU and explicit artifact directory"]
fn static_resource_gpu_aggregate_budget() {
    let root = std::path::PathBuf::from(std::env::var("AIGAME_STATIC_RESOURCE_ARTIFACTS").unwrap())
        .join("budget");
    std::fs::create_dir_all(&root).unwrap();
    std::fs::write(root.join("a.obj"), OBJ).unwrap();
    let other = OBJ.replace("0.5", "0.4");
    std::fs::write(root.join("b.obj"), &other).unwrap();
    let a_hash = digest(OBJ.as_bytes());
    let b_hash = digest(other.as_bytes());
    let a = static_mesh_gpu::versioned_key("a.obj", &a_hash).unwrap();
    let b = static_mesh_gpu::versioned_key("b.obj", &b_hash).unwrap();
    let mut renderer = pollster::block_on(Renderer::offscreen(64, 64)).unwrap();
    renderer
        .preparation()
        .load_mesh(&a, "a.obj", &root, Some(&a_hash))
        .unwrap();
    let bytes = renderer.scene.resources.gpu.mesh_cache[&a].gpu_bytes;
    renderer.scene.resources.gpu.static_mesh_budget = bytes * 2 - 1;
    assert!(
        renderer
            .preparation()
            .load_mesh(&b, "b.obj", &root, Some(&b_hash))
            .unwrap_err()
            .contains("STATIC_RESOURCE_GPU_BUDGET_EXCEEDED")
    );
    assert_eq!(renderer.scene.resources.gpu.mesh_cache.len(), 1);
    assert_eq!(
        renderer
            .scene
            .resources
            .gpu
            .static_resource_work
            .gpu_uploads,
        1
    );
    renderer
        .preparation()
        .load_mesh(&a, "a.obj", &root, Some(&a_hash))
        .unwrap();
    renderer.scene.resources.gpu.static_mesh_budget = bytes * 2;
    renderer
        .preparation()
        .load_mesh(&b, "b.obj", &root, Some(&b_hash))
        .unwrap();
    assert_eq!(
        renderer
            .scene
            .resources
            .gpu
            .mesh_cache
            .values()
            .map(|m| m.gpu_bytes)
            .sum::<u64>(),
        bytes * 2
    );
    renderer.release_presentation_resources();
    assert!(renderer.scene.resources.gpu.mesh_cache.is_empty());
    renderer
        .preparation()
        .load_mesh(&a, "a.obj", &root, Some(&a_hash))
        .unwrap();
    std::fs::write(root.join("result.json"),serde_json::to_vec_pretty(&json!({"status":"PASS","qualification":"NOT_RUN","singleModelBytes":bytes,
        "rejectedAt":bytes*2-1,"acceptedAt":bytes*2,"work":renderer.scene.resources.gpu.static_resource_work,
        "scope":"Injected budget on actual GPU upload path, not full default-budget memory qualification"})).unwrap()).unwrap();
}
fn snapshot(hash: &str) -> Value {
    let draw = |id: &str, x: f64| {
        json!({"id":id,"objectId":id,"space":"3d","primitive":"mesh3d","visible":true,"layer":0,
        "transform3d":{"position":[x,0,0],"rotation":[0,0,0,1],"scale":[1,1,1]},"tint":[0.3,0.8,0.6,1],
        "asset":{"id":"fixture:mesh","kind":"mesh","projectPath":"mesh.obj","sourceHash":hash,"derivedHash":hash}})
    };
    json!({"payload":{"drawables":[draw("fixture:a",-0.6),draw("fixture:b",0.6)],"lights":[],"resources":[],
        "cameras":[{"space":"3d","primary":true,"transform3d":{"position":[0,0,4],"rotation":[0,0,0,1],"scale":[1,1,1]},
            "verticalFovRadians":1.0,"near":0.1,"far":100.0}]}})
}

#[test]
#[ignore = "requires actual GPU and explicit artifact directory"]
fn device_recovery_recreates_gpu_and_rejects_old_generation() {
    use std::{
        sync::mpsc,
        time::{Duration, Instant},
    };
    let root = PathBuf::from(std::env::var("AIGAME_STATIC_RESOURCE_ARTIFACTS").unwrap())
        .join("device-recovery");
    std::fs::create_dir_all(&root).unwrap();
    std::fs::write(root.join("mesh.obj"), OBJ).unwrap();
    let hash = digest(OBJ.as_bytes());
    let value = snapshot(&hash);
    let items = snapshot_render_items(&value).unwrap();
    let mut renderer = pollster::block_on(Renderer::offscreen(256, 256)).unwrap();
    let wakes = Arc::new(std::sync::atomic::AtomicUsize::new(0));
    let wake_count = wakes.clone();
    renderer.set_wake(ai_game_platform_api::wait::Wake(Arc::new(move || {
        wake_count.fetch_add(1, std::sync::atomic::Ordering::AcqRel);
    })));
    renderer.scene.resources.gpu.static_mesh_budget = 1024 * 1024;
    let mut recovery = device_recovery::Recovery::default();
    let mut baseline = None;
    let mut reports = Vec::new();
    for generation in 1..=4 {
        assert!(
            renderer.graphics.wake.is_some(),
            "device generation must retain the direct render notification"
        );
        assert_eq!(renderer.graphics.device_generation, generation);
        assert_eq!(renderer.scene.resources.gpu.static_mesh_budget, 1024 * 1024);
        assert_eq!(
            (
                renderer.graphics.config.width,
                renderer.graphics.config.height
            ),
            (256, 256)
        );
        let capture = root.join(format!("generation-{generation}.png"));
        renderer
            .render(
                &items,
                snapshot_camera(&value, 256, 256),
                snapshot_scene3d(&value, 256, 256).unwrap(),
                &root,
                Some(&capture),
            )
            .unwrap();
        let pixels = image::open(&capture).unwrap().to_rgba8();
        assert!(
            pixels.pixels().any(|p| p[1] > p[0].saturating_add(30)),
            "resource mesh must be visible"
        );
        if let Some(expected) = &baseline {
            assert_eq!(&pixels, expected);
        } else {
            baseline = Some(pixels);
        }
        for _ in 0..8 {
            renderer
                .render(
                    &items,
                    snapshot_camera(&value, 256, 256),
                    snapshot_scene3d(&value, 256, 256).unwrap(),
                    &root,
                    None,
                )
                .unwrap();
        }
        let work = renderer.scene.resources.gpu.static_resource_work;
        assert_eq!(
            (work.read_attempts, work.decoded_models, work.gpu_uploads),
            (1, 1, 1)
        );
        reports.push(json!({"generation":generation,"reads":work.read_attempts,"decodes":work.decoded_models,"uploads":work.gpu_uploads,"capture":capture}));
        // Keep an old CPU load active through reconstruction. It must not publish
        // to the replacement device even when its completion arrives later.
        let (started, ready) = mpsc::channel();
        let (release, held) = mpsc::channel();
        let (finished, done) = mpsc::channel();
        let mut old_lane = crate::content::ReadLane::default();
        old_lane.wake = Some(Arc::new(move || {
            let _ = finished.send(());
        }));
        let old_root = root.clone();
        let old_hash = hash.clone();
        old_lane
            .poll("old-generation", move || {
                started.send(()).unwrap();
                held.recv().unwrap();
                static_mesh_gpu::read_model("mesh.obj", &old_root, Some(&old_hash))
            })
            .unwrap();
        ready.recv_timeout(Duration::from_secs(5)).unwrap();
        renderer.scene.resources.content.mesh_reads = Some(old_lane);
        renderer.graphics.device.destroy();
        let deadline = Instant::now() + Duration::from_secs(10);
        while !renderer.graphics.health.lost() {
            let _ = renderer.graphics.device.poll(wgpu::PollType::Poll);
            assert!(Instant::now() < deadline);
            std::thread::yield_now();
        }
        assert!(
            wakes.load(std::sync::atomic::Ordering::Acquire) >= generation as usize,
            "actual device callback must reach the owner without a window"
        );
        assert_eq!(
            renderer
                .render(
                    &items,
                    snapshot_camera(&value, 256, 256),
                    snapshot_scene3d(&value, 256, 256).unwrap(),
                    &root,
                    None
                )
                .unwrap_err(),
            "RENDER_DEVICE_LOST"
        );
        if generation == 4 {
            assert_eq!(
                recovery.begin(renderer).unwrap_err(),
                "RENDER_DEVICE_RECOVERY_LIMIT"
            );
            release.send(()).unwrap();
            done.recv_timeout(Duration::from_secs(5)).unwrap();
            break;
        }
        recovery.begin(renderer).unwrap();
        assert!(recovery.pending());
        renderer = loop {
            if let Some(next) = recovery.poll().unwrap() {
                break next;
            }
            assert!(Instant::now() < deadline);
            std::thread::sleep(Duration::from_millis(1));
        };
        assert!(!recovery.pending());
        assert!(renderer.scene.resources.gpu.mesh_cache.is_empty());
        assert!(renderer.scene.resources.gpu.texture_cache.is_empty());
        release.send(()).unwrap();
        done.recv_timeout(Duration::from_secs(5)).unwrap();
        assert!(
            renderer.scene.resources.gpu.mesh_cache.is_empty(),
            "obsolete CPU completion reached replacement"
        );
    }
    std::fs::write(root.join("result.json"),serde_json::to_vec_pretty(&json!({"correctness":"PASS","qualification":"NOT_RUN","loss":"explicit device.destroy on real GPU","generations":reports})).unwrap()).unwrap();
}

#[test]
fn static_resource_hash_identity_and_decode_admission() {
    let root = std::env::temp_dir().join(format!("r10-static-resource-{}", std::process::id()));
    std::fs::create_dir_all(&root).unwrap();
    std::fs::write(root.join("mesh.obj"), OBJ).unwrap();
    let hash = digest(OBJ.as_bytes());
    assert!(static_mesh_gpu::read_model("mesh.obj", &root, Some(&hash)).is_ok());
    assert!(
        static_mesh_gpu::read_model("mesh.obj", &root, Some(&"0".repeat(64)))
            .unwrap_err()
            .contains("RESOURCE_CONTENT_HASH_MISMATCH")
    );
    assert!(
        static_mesh_gpu::read_model("mesh.obj", &root, Some("bad"))
            .unwrap_err()
            .contains("RESOURCE_HASH_INVALID")
    );
    let key = static_mesh_gpu::versioned_key("mesh.obj", &hash).unwrap();
    assert_ne!(
        key,
        static_mesh_gpu::versioned_key("mesh.glb", &hash).unwrap()
    );
    let value = snapshot(&hash);
    let items = snapshot_render_items(&value).unwrap();
    let RenderItem::Mesh3D(mesh) = &items[0] else {
        panic!("mesh missing")
    };
    assert_eq!(mesh.expected_hash.as_deref(), Some(hash.as_str()));
    assert_eq!(mesh.cache_key, key);
    assert_eq!(validate_snapshot_meshes(&value, &root).unwrap(), 1);
    let mut bad = value.clone();
    bad["payload"]["drawables"][0]["asset"]["derivedHash"] = json!("bad");
    assert!(snapshot_render_items(&bad).is_err());
    assert!(validate_snapshot_meshes(&bad, &root).is_err());
    std::fs::write(root.join("mesh.obj"), "not a model").unwrap();
    assert!(
        validate_snapshot_meshes(&value, &root)
            .unwrap_err()
            .contains("RESOURCE_CONTENT_HASH_MISMATCH")
    );
}

#[test]
#[ignore = "requires actual GPU and explicit artifact directory"]
fn static_resource_gpu_residency_invalidation_and_release() {
    let root = std::path::PathBuf::from(std::env::var("AIGAME_STATIC_RESOURCE_ARTIFACTS").unwrap());
    std::fs::create_dir_all(&root).unwrap();
    std::fs::write(root.join("mesh.obj"), OBJ).unwrap();
    let first_hash = digest(OBJ.as_bytes());
    let mut value = snapshot(&first_hash);
    let mut renderer = pollster::block_on(Renderer::offscreen(256, 256)).unwrap();
    let render = |renderer: &mut Renderer, value: &Value, capture: Option<&Path>| {
        let items = snapshot_render_items(value)?;
        renderer.render(
            &items,
            snapshot_camera(value, 256, 256),
            snapshot_scene3d(value, 256, 256)?,
            &root,
            capture,
        )
    };
    render(&mut renderer, &value, Some(&root.join("cold.png"))).unwrap();
    let cold = renderer.scene.resources.gpu.static_resource_work;
    assert_eq!(
        (cold.read_attempts, cold.decoded_models, cold.gpu_uploads),
        (1, 1, 1)
    );
    assert_eq!(renderer.scene.resources.gpu.mesh_cache.len(), 1);
    // Resident content is immutable for the selected revision; no per-frame filesystem polling.
    std::fs::write(root.join("mesh.obj"), "changed external bytes").unwrap();
    for _ in 0..8 {
        render(&mut renderer, &value, None).unwrap();
    }
    let warm = renderer.scene.resources.gpu.static_resource_work;
    assert_eq!(
        (warm.read_attempts, warm.decoded_models, warm.gpu_uploads),
        (1, 1, 1)
    );
    assert_eq!(warm.cache_hits - cold.cache_hits, 16);
    let other = OBJ.replace("0.5", "0.25");
    let other_hash = digest(other.as_bytes());
    std::fs::write(root.join("other.obj"), &other).unwrap();
    let mut other_draw = value["payload"]["drawables"][0].clone();
    other_draw["id"] = json!("fixture:other");
    other_draw["objectId"] = json!("fixture:other");
    other_draw["asset"]["projectPath"] = json!("other.obj");
    other_draw["asset"]["sourceHash"] = json!(other_hash);
    other_draw["asset"]["derivedHash"] = json!(other_hash);
    value["payload"]["drawables"]
        .as_array_mut()
        .unwrap()
        .push(other_draw);
    render(&mut renderer, &value, None).unwrap();
    assert_eq!(
        renderer
            .scene
            .resources
            .gpu
            .static_resource_work
            .gpu_uploads,
        2
    );
    let changed = OBJ.replace("0.5 0", "0.8 0");
    let next_hash = digest(changed.as_bytes());
    std::fs::write(root.join("mesh.obj"), &changed).unwrap();
    for drawable in value["payload"]["drawables"]
        .as_array_mut()
        .unwrap()
        .iter_mut()
        .take(2)
    {
        drawable["asset"]["sourceHash"] = json!(next_hash);
        drawable["asset"]["derivedHash"] = json!(next_hash);
    }
    render(&mut renderer, &value, Some(&root.join("changed.png"))).unwrap();
    let changed_work = renderer.scene.resources.gpu.static_resource_work;
    assert_eq!(
        (
            changed_work.read_attempts,
            changed_work.decoded_models,
            changed_work.gpu_uploads
        ),
        (3, 3, 3)
    );
    assert_eq!(renderer.scene.resources.gpu.mesh_cache.len(), 3);
    renderer
        .scene
        .replace_native_scene_resources(&snapshot_render_items(&value).unwrap());
    assert_eq!(renderer.scene.resources.gpu.mesh_cache.len(), 2);
    renderer.release_presentation_resources();
    assert!(renderer.scene.resources.gpu.mesh_cache.is_empty());
    render(&mut renderer, &value, None).unwrap();
    let reset = renderer.scene.resources.gpu.static_resource_work;
    assert_eq!(
        (reset.read_attempts, reset.decoded_models, reset.gpu_uploads),
        (5, 5, 5)
    );
    let mut invalid = value.clone();
    for drawable in invalid["payload"]["drawables"]
        .as_array_mut()
        .unwrap()
        .iter_mut()
        .take(2)
    {
        drawable["asset"]["derivedHash"] = json!("0".repeat(64));
    }
    assert!(
        render(&mut renderer, &invalid, None)
            .unwrap_err()
            .contains("RESOURCE_CONTENT_HASH_MISMATCH")
    );
    // Failed admission did not turn the previous valid version into new bytes.
    assert_eq!(renderer.scene.resources.gpu.mesh_cache.len(), 2);
    renderer
        .scene
        .replace_native_scene_resources(&snapshot_render_items(&invalid).unwrap());
    assert_eq!(renderer.scene.resources.gpu.mesh_cache.len(), 1);
    assert_eq!(
        renderer
            .scene
            .resources
            .gpu
            .static_resource_work
            .gpu_uploads,
        5
    );
    render(&mut renderer, &value, None).unwrap();
    let mut empty = value.clone();
    empty["payload"]["drawables"] = json!([]);
    render(&mut renderer, &empty, None).unwrap();
    assert_eq!(renderer.scene.resources.gpu.mesh_cache.len(), 2);
    renderer.scene.replace_native_scene_resources(&[]);
    assert!(renderer.scene.resources.gpu.mesh_cache.is_empty());
    std::fs::write(root.join("result.json"),serde_json::to_vec_pretty(&json!({"status":"PASS","qualification":"NOT_RUN",
        "scope":"actual Player static renderer counters; no async/native catalog or full lifecycle qualification",
        "cold":cold,"warm":warm,"changed":changed_work,"reset":reset,"final":renderer.scene.resources.gpu.static_resource_work,
        "remainingMeshes":renderer.scene.resources.gpu.mesh_cache.len()})).unwrap()).unwrap();
}
