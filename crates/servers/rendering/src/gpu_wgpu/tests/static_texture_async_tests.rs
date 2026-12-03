use super::*;
use crate::visual::snapshot::{snapshot_camera, snapshot_render_items, snapshot_scene3d};
use sha2::Digest;

#[test]
#[ignore = "requires actual GPU and explicit artifact directory"]
fn static_resource_texture_background_budget_and_cancellation() {
    let root = PathBuf::from(std::env::var("AIGAME_STATIC_RESOURCE_ARTIFACTS").unwrap())
        .join("texture-async");
    std::fs::create_dir_all(&root).unwrap();
    image::RgbaImage::from_pixel(8, 4, image::Rgba([20, 180, 100, 255]))
        .save(root.join("image.png"))
        .unwrap();
    let digest = || {
        format!(
            "{:x}",
            sha2::Sha256::digest(std::fs::read(root.join("image.png")).unwrap())
        )
    };
    let hash = digest();
    let key = static_texture_source::key("image.png", &hash, wgpu::FilterMode::Nearest).unwrap();
    let mut renderer = pollster::block_on(Renderer::offscreen(256, 256)).unwrap();
    let (wake, ready) = std::sync::mpsc::channel();
    let mut lane = crate::content::ReadLane::default();
    lane.wake = Some(Arc::new(move || {
        let _ = wake.send(());
    }));
    renderer.scene.resources.content.texture_reads = Some(lane);
    let load = |renderer: &mut Renderer, key: &str, hash: &str| {
        renderer.preparation().load_texture(
            key,
            "image.png",
            wgpu::FilterMode::Nearest,
            &root,
            Some(hash),
        )
    };
    let wait = || ready.recv_timeout(Duration::from_secs(5)).unwrap();
    assert!(!load(&mut renderer, &key, &hash).unwrap());
    assert!(renderer.scene.resources.gpu.texture_cache.is_empty());
    wait();
    let draw = |id: &str, x: f64| json!({"id":id,"space":"2d","primitive":"sprite2d","visible":true,"filter":"nearest","tint":[1,1,1,1],"size":[2,1],"transform2d":{"position":[x,0]},"asset":{"id":"fixture:image","projectPath":"image.png","sourceHash":hash}});
    let value = json!({"payload":{"drawables":[draw("fixture:a",-1.5),draw("fixture:b",1.5)],"cameras":[{"space":"2d","primary":true,"orthographicHeight":6,"transform2d":{"position":[0,0]}}]}});
    let items = snapshot_render_items(&value).unwrap();
    let capture = root.join("sprites.png");
    for frame in 0..9 {
        assert!(
            renderer
                .render(
                    &items,
                    snapshot_camera(&value, 256, 256),
                    snapshot_scene3d(&value, 256, 256).unwrap(),
                    &root,
                    if frame == 0 { Some(&capture) } else { None }
                )
                .unwrap()
        );
    }
    assert_eq!(
        renderer
            .scene
            .resources
            .gpu
            .static_texture_work
            .read_attempts,
        1
    );
    let captured = image::open(&capture).unwrap().to_rgba8();
    assert_eq!(captured.get_pixel(64, 128).0, [20, 180, 100, 255]);
    assert_eq!(captured.get_pixel(192, 128).0, [20, 180, 100, 255]);
    assert_eq!(
        renderer
            .scene
            .resources
            .gpu
            .static_texture_work
            .decoded_images,
        1
    );
    assert_eq!(
        renderer.scene.resources.gpu.static_texture_work.gpu_uploads,
        1
    );
    assert_eq!(renderer.scene.static_gpu_payload_bytes().unwrap(), 128);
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
    assert_eq!(renderer.scene.static_gpu_payload_bytes().unwrap(), 128);
    renderer.scene.replace_native_scene_resources(&[]);
    assert_eq!(renderer.scene.static_gpu_payload_bytes().unwrap(), 0);

    // The decode fits at submission, but a mesh consumes the live budget before delivery.
    // Material uniforms now include the shared water layout. Preserve the
    // original 60-byte headroom: it must still reject the decoded 128-byte image.
    let mesh_bytes = 3 * std::mem::size_of::<crate::gpu_wgpu::drawing::Vertex3D>() as u64
        + crate::material_data_binding::SETTINGS_BYTES as u64;
    renderer.scene.resources.gpu.static_mesh_budget = mesh_bytes + 60;
    assert!(!load(&mut renderer, &key, &hash).unwrap());
    wait();
    std::fs::write(
        root.join("mesh.obj"),
        "v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n",
    )
    .unwrap();
    assert!(
        renderer
            .preparation()
            .load_mesh("mesh", "mesh.obj", &root, None)
            .unwrap()
    );
    assert_eq!(
        renderer.scene.static_gpu_payload_bytes().unwrap(),
        mesh_bytes
    );
    assert!(
        load(&mut renderer, &key, &hash)
            .unwrap_err()
            .contains("GPU_BUDGET_EXCEEDED")
    );
    assert!(renderer.scene.resources.gpu.texture_cache.is_empty());
    assert_eq!(
        renderer.scene.resources.gpu.static_texture_work.gpu_uploads,
        1
    );
    renderer.release_presentation_resources();
    renderer.scene.resources.gpu.static_mesh_budget = static_mesh_gpu::STATIC_MESH_GPU_BUDGET;

    // A completed but unconsumed old generation must be discarded after cancellation.
    assert!(!load(&mut renderer, &key, &hash).unwrap());
    wait();
    renderer.release_presentation_resources();
    image::RgbaImage::from_pixel(8, 4, image::Rgba([180, 30, 90, 255]))
        .save(root.join("image.png"))
        .unwrap();
    let replacement_hash = digest();
    let replacement_key =
        static_texture_source::key("image.png", &replacement_hash, wgpu::FilterMode::Nearest)
            .unwrap();
    assert!(!load(&mut renderer, &replacement_key, &replacement_hash).unwrap());
    wait();
    assert!(load(&mut renderer, &replacement_key, &replacement_hash).unwrap());
    assert!(
        !renderer
            .scene
            .resources
            .gpu
            .texture_cache
            .contains_key(&key)
    );
    assert_eq!(
        renderer
            .scene
            .resources
            .content
            .texture_reads
            .as_ref()
            .unwrap()
            .work
            .cancelled,
        1
    );
    assert_eq!(
        renderer
            .scene
            .resources
            .content
            .texture_reads
            .as_ref()
            .unwrap()
            .work
            .discarded,
        1
    );

    assert!(!load(&mut renderer, &key, &hash).unwrap());
    wait();
    assert!(
        load(&mut renderer, &key, &hash)
            .unwrap_err()
            .contains("HASH_MISMATCH")
    );
    assert_eq!(renderer.scene.resources.gpu.texture_cache.len(), 1);
    assert_eq!(
        renderer.scene.resources.gpu.static_texture_work.gpu_uploads,
        2
    );
    renderer.release_presentation_resources();
    assert_eq!(renderer.scene.static_gpu_payload_bytes().unwrap(), 0);
    std::fs::write(root.join("result.json"),serde_json::to_vec_pretty(&json!({"status":"PASS","qualification":"NOT_RUN","work":renderer.scene.resources.gpu.static_texture_work,"lane":renderer.scene.resources.content.texture_reads.as_ref().unwrap().work,"residentBytes":renderer.scene.static_gpu_payload_bytes().unwrap()})).unwrap()).unwrap();
}
