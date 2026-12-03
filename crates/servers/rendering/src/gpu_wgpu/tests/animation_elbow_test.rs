//! Cross-language continuous mesh weight-edit acceptance, not production behavior.
#[test]
#[ignore = "requires continuous elbow fixture and hardware GPU"]
fn continuous_elbow() {
    let data: serde_json::Value = serde_json::from_slice(
        &std::fs::read(std::env::var("AIGAME_ELBOW_FIXTURE").unwrap()).unwrap(),
    )
    .unwrap();
    let output = std::path::Path::new(data["output"].as_str().unwrap());
    let instance = wgpu::Instance::default();
    let adapter = pollster::block_on(instance.request_adapter(&Default::default())).unwrap();
    assert_ne!(adapter.get_info().device_type, wgpu::DeviceType::Cpu);
    let (device, queue) = pollster::block_on(adapter.request_device(&Default::default())).unwrap();
    let skinner = crate::animation_skinning::GpuSkinner::new(&device);
    let mut final_images = Vec::new();
    for scenario in data["scenarios"].as_array().unwrap() {
        let root = std::path::Path::new(scenario["root"].as_str().unwrap());
        let kind = scenario["kind"].as_str().unwrap();
        let model = crate::static_glb::decode(
            &std::fs::read(root.join(scenario["meshPath"].as_str().unwrap())).unwrap(),
        )
        .unwrap();
        let part = model
            .parts
            .iter()
            .find(|p| {
                p.vertex_mapping
                    .as_ref()
                    .is_some_and(|m| m.source_part_id == scenario["partId"].as_str().unwrap())
            })
            .unwrap();
        let mut snapshot = scenario["snapshot"].clone();
        let state: crate::animation_instance::Instance = serde_json::from_value(
            snapshot["payload"]["drawables"][0]["animation"]["state"].clone(),
        )
        .unwrap();
        let mut images = Vec::new();
        for case in scenario["cases"].as_array().unwrap() {
            let resource = crate::animation_resource::AnimationResource::read(
                root,
                scenario["sourcePath"].as_str().unwrap(),
            )
            .unwrap();
            let tick = case["tick"].as_u64().unwrap();
            let bound = resource
                .evaluate(
                    &state,
                    scenario["skinId"].as_str().unwrap(),
                    scenario["meshId"].as_str().unwrap(),
                    part,
                    tick,
                )
                .unwrap();
            let mut encoder = device.create_command_encoder(&Default::default());
            let deformed = skinner
                .encode(&device, &mut encoder, &bound.vertices, &bound.palette)
                .unwrap();
            let packed = skinner
                .encode_render_vertices(&device, &mut encoder, &deformed, &part.vertices)
                .unwrap();
            let readback = device.create_buffer(&wgpu::BufferDescriptor {
                label: Some("elbow-weight-readback"),
                size: packed.size(),
                usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
                mapped_at_creation: false,
            });
            encoder.copy_buffer_to_buffer(&packed, 0, &readback, 0, packed.size());
            queue.submit(Some(encoder.finish()));
            let (sender, receiver) = std::sync::mpsc::channel();
            readback
                .slice(..)
                .map_async(wgpu::MapMode::Read, move |value| {
                    let _ = sender.send(value);
                });
            device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
            receiver
                .recv_timeout(std::time::Duration::from_secs(10))
                .unwrap()
                .unwrap();
            let mapped = readback.slice(..).get_mapped_range().unwrap();
            let vertices: &[crate::gpu_wgpu::drawing::Vertex3D] = bytemuck::cast_slice(&mapped);
            assert_eq!(vertices.len(), part.vertices.len());
            for (i, vertex) in vertices.iter().enumerate() {
                let id = &part.vertex_mapping.as_ref().unwrap().vertex_ids[i];
                for axis in 0..3 {
                    assert!(
                        (f64::from(vertex.position[axis])
                            - case["positions"][id][axis].as_f64().unwrap())
                        .abs()
                            < 1e-5,
                        "{kind} tick {tick} vertex {id} axis {axis}"
                    );
                }
            }
            snapshot["tick"] = tick.into();
            let path = output.join(format!("{kind}-{tick}.png"));
            crate::diagnostics::snapshot::render_snapshot_png(&snapshot, root, &path, 640, 480)
                .unwrap();
            let image = image::open(path).unwrap().to_rgba8();
            assert!(
                image
                    .pixels()
                    .filter(|p| *p != image.get_pixel(0, 0))
                    .count()
                    > 500
            );
            images.push(image);
        }
        assert!(
            images[0]
                .pixels()
                .zip(images[2].pixels())
                .filter(|(a, b)| a != b)
                .count()
                > 100
        );
        let reopened = output.join(format!("{kind}-reopened.png"));
        crate::diagnostics::snapshot::render_snapshot_png(&snapshot, root, &reopened, 640, 480)
            .unwrap();
        assert_eq!(images[2], image::open(reopened).unwrap().to_rgba8());
        final_images.push(images.pop().unwrap());
    }
    assert!(
        final_images[0]
            .pixels()
            .zip(final_images[1].pixels())
            .filter(|(a, b)| a != b)
            .count()
            > 20,
        "Weight edit must change rendered elbow"
    );
}
