
use super::*;
#[test]
fn packed_influences_keep_sorted_slots_and_reject_invalid_inputs() {
    let (doc, bin) = crate::static_glb::tests::fixture();
    let mut model = crate::static_glb::decode(&crate::static_glb::tests::glb(&doc, &bin)).unwrap();
    let part = &mut model.parts[0];
    part.vertex_mapping = Some(crate::static_glb::VertexMapping {
        part_id: "part:test".into(),
        source_part_id: "part:test".into(),
        vertex_ids: vec!["v:0".into(), "v:0".into(), "v:0".into()],
    });
    let matrix = glam::DMat4::IDENTITY.to_cols_array();
    let matrices = (0..8)
        .map(|i| (format!("bone:{i}"), matrix))
        .collect::<BTreeMap<_, _>>();
    let weights = |count: usize| {
        vec![VertexWeights {
            vertex_id: "v:0".into(),
            influences: (0..count)
                .rev()
                .map(|i| Influence {
                    bone_id: format!("bone:{i}"),
                    weight: 1. / count as f64,
                })
                .collect(),
        }]
    };
    for count in [1, 2, 4, 8] {
        let packed = pack_mesh(part, "part:test", &weights(count), &matrices).unwrap();
        let v = &packed.vertices[0];
        let slots = v.joints0.into_iter().chain(v.joints1).collect::<Vec<_>>();
        let values = v.weights0.into_iter().chain(v.weights1).collect::<Vec<_>>();
        assert_eq!(&slots[..count], &(0..count as u32).collect::<Vec<_>>());
        assert_eq!(&values[..count], &vec![1. / count as f32; count]);
        assert!(values[count..].iter().all(|w| *w == 0.));
        assert_eq!(
            packed.bone_ids.as_ref(),
            &matrices.keys().cloned().collect::<Vec<_>>()
        );
    }
    for mode in 0..8 {
        let mut w = weights(2);
        match mode {
            0 => w[0].influences[1].bone_id = w[0].influences[0].bone_id.clone(),
            1 => w[0].influences[0].weight = -0.5,
            2 => w[0].influences[0].weight = f64::NAN,
            3 => w[0].influences[0].weight = 0.,
            4 => w[0].influences[0].bone_id = "bone:missing".into(),
            5 => w[0].influences.clear(),
            6 => w[0].influences.extend(weights(8).pop().unwrap().influences),
            _ => w.extend(weights(2)),
        }
        assert!(pack_mesh(part, "part:test", &w, &matrices).is_err());
    }
    let mut invalid = matrices.clone();
    invalid.get_mut("bone:0").unwrap()[0] = f64::NAN;
    assert!(pack_mesh(part, "part:test", &weights(1), &invalid).is_err());
    part.vertex_mapping.as_mut().unwrap().vertex_ids[1] = "v:missing".into();
    assert!(pack_mesh(part, "part:test", &weights(1), &matrices).is_err());
}
#[test]
#[ignore = "requires exported mapped GLB and cross-language weights"]
fn binds_current_model_weights() {
    let instance = wgpu::Instance::default();
    let adapter = pollster::block_on(instance.request_adapter(&Default::default())).unwrap();
    assert_ne!(adapter.get_info().device_type, wgpu::DeviceType::Cpu);
    let (device, queue) = pollster::block_on(adapter.request_device(&Default::default())).unwrap();
    let skinner = crate::animation_skinning::GpuSkinner::new(&device);
    let model = crate::static_glb::decode(
        &std::fs::read(std::env::var("AIGAME_MAPPED_GLB").unwrap()).unwrap(),
    )
    .unwrap();
    let cases: serde_json::Value = serde_json::from_slice(
        &std::fs::read(std::env::var("AIGAME_BOUND_MESH_FIXTURE").unwrap()).unwrap(),
    )
    .unwrap();
    for case in cases.as_array().unwrap() {
        let weights: Vec<VertexWeights> = serde_json::from_value(case["weights"].clone()).unwrap();
        let palette = serde_json::from_value(case["palette"].clone()).unwrap();
        let result = bind_mesh(
            &model.parts[0],
            case["partId"].as_str().unwrap(),
            &weights,
            &palette,
        );
        if case["reject"] == true {
            assert!(result.is_err());
            continue;
        }
        let result = result.unwrap();
        let root = std::path::PathBuf::from(std::env::var("AIGAME_ANIMATION_ROOT").unwrap());
        let resource = crate::animation_resource::AnimationResource::read(
            &root,
            "animations/source.animation.json",
        )
        .unwrap();
        assert!(
            crate::animation_resource::AnimationResource::read(
                &root,
                "animations/../source.animation.json"
            )
            .is_err()
        );
        let state = serde_json::from_value(case["state"].clone()).unwrap();
        let evaluated = resource
            .evaluate(
                &state,
                case["skinId"].as_str().unwrap(),
                case["meshId"].as_str().unwrap(),
                &model.parts[0],
                case["tick"].as_u64().unwrap(),
            )
            .unwrap();
        assert_eq!(
            bytemuck::cast_slice::<SkinVertex, u8>(&result.vertices),
            bytemuck::cast_slice::<SkinVertex, u8>(&evaluated.vertices)
        );
        assert_eq!(result.palette.len(), evaluated.palette.len());
        for (reference, native) in result
            .palette
            .iter()
            .flatten()
            .zip(evaluated.palette.iter().flatten())
        {
            assert!((reference - native).abs() < 1e-6);
        }
        let result = evaluated;
        let mut encoder = device.create_command_encoder(&Default::default());
        let deformed = skinner
            .encode(&device, &mut encoder, &result.vertices, &result.palette)
            .unwrap();
        let packed = skinner
            .encode_render_vertices(&device, &mut encoder, &deformed, &model.parts[0].vertices)
            .unwrap();
        let readback = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("native-bound-mesh"),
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
        let output: &[crate::gpu_wgpu::drawing::Vertex3D] = bytemuck::cast_slice(&mapped);
        for (vertex, expected) in output.iter().zip(case["expected"].as_array().unwrap()) {
            for (a, b) in vertex.position.iter().zip(expected.as_array().unwrap()) {
                assert!((*a as f64 - b.as_f64().unwrap()).abs() < 1e-5);
            }
        }
        let bytes: Vec<u8> = serde_json::from_value(case["vertexBytes"].clone()).unwrap();
        assert_eq!(bytes.len(), result.vertices.len() * 128);
        for (i, vertex) in result.vertices.iter().enumerate() {
            // Position and influences must match TS exactly; native shading frames are independently prepared.
            let native = bytemuck::bytes_of(vertex);
            let reference = &bytes[i * 128..(i + 1) * 128];
            assert_eq!(&native[..16], &reference[..16]);
            assert_eq!(&native[64..], &reference[64..]);
        }
        let bytes: Vec<u8> = serde_json::from_value(case["paletteBytes"].clone()).unwrap();
        let reference: &[[f32; 16]] = bytemuck::try_cast_slice(&bytes).unwrap();
        assert_eq!(result.palette.len(), reference.len());
        for (a, b) in result
            .palette
            .iter()
            .flatten()
            .zip(reference.iter().flatten())
        {
            assert!((a - b).abs() < 1e-6);
        }
    }
}
