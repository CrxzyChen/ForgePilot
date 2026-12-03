
use super::*;
use serde_json::Value;
#[test]
#[ignore = "requires published mesh layer fixture and GPU"]
fn binds_published_layer_mesh() {
    let data: Value = serde_json::from_slice(
        &std::fs::read(std::env::var("AIGAME_LAYER_MESH_FIXTURE").unwrap()).unwrap(),
    )
    .unwrap();
    let root = Path::new(data["root"].as_str().unwrap());
    let model = crate::static_glb::decode(
        &std::fs::read(root.join(data["meshPath"].as_str().unwrap())).unwrap(),
    )
    .unwrap();
    let part = model
        .parts
        .iter()
        .find(|part| {
            part.vertex_mapping
                .as_ref()
                .is_some_and(|m| m.source_part_id == data["partId"].as_str().unwrap())
        })
        .unwrap();
    let instance = wgpu::Instance::default();
    let adapter = pollster::block_on(instance.request_adapter(&Default::default())).unwrap();
    assert_ne!(adapter.get_info().device_type, wgpu::DeviceType::Cpu);
    let (device, queue) = pollster::block_on(adapter.request_device(&Default::default())).unwrap();
    let skinner = crate::animation_skinning::GpuSkinner::new(&device);
    for case in data["cases"].as_array().unwrap() {
        let resource = LayerResource::read(
            root,
            data["sourcePath"].as_str().unwrap(),
            data["sourceHash"].as_str().unwrap(),
            case["stackPath"].as_str().unwrap(),
            case["stackHash"].as_str().unwrap(),
        )
        .unwrap();
        let tick = case["tick"].as_u64().unwrap();
        let parameters = serde_json::from_value(case["parameters"].clone()).unwrap();
        let bound = resource
            .evaluate(
                tick,
                &parameters,
                data["skinId"].as_str().unwrap(),
                data["meshId"].as_str().unwrap(),
                part,
            )
            .unwrap();
        let restored = resource
            .evaluate_instance(
                &serde_json::to_vec(&case["state"]).unwrap(),
                data["skinId"].as_str().unwrap(),
                data["meshId"].as_str().unwrap(),
                part,
            )
            .unwrap();
        assert_eq!(restored.palette, bound.palette);
        assert_eq!(
            bytemuck::cast_slice::<crate::animation_skinning::SkinVertex, u8>(&restored.vertices),
            bytemuck::cast_slice::<crate::animation_skinning::SkinVertex, u8>(&bound.vertices)
        );
        let bound = restored;
        assert_eq!(bound.vertices.len(), part.vertices.len());
        for (id, matrix) in bound.bone_ids.iter().zip(&bound.palette) {
            for (i, value) in matrix.iter().enumerate() {
                assert!(
                    (f64::from(*value) - case["palette"][id][i].as_f64().unwrap()).abs() < 2e-6
                );
            }
        }
        assert!(
            resource
                .evaluate(
                    tick,
                    &parameters,
                    data["skinId"].as_str().unwrap(),
                    "mesh:wrong",
                    part
                )
                .is_err()
        );
        let mut encoder = device.create_command_encoder(&Default::default());
        let deformed = skinner
            .encode(&device, &mut encoder, &bound.vertices, &bound.palette)
            .unwrap();
        let packed = skinner
            .encode_render_vertices(&device, &mut encoder, &deformed, &part.vertices)
            .unwrap();
        let readback = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("layer-mesh-readback"),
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
        assert_eq!(output.len(), part.vertices.len());
        for (i, vertex) in output.iter().enumerate() {
            let id = &part.vertex_mapping.as_ref().unwrap().vertex_ids[i];
            let weights = data["skin"]["vertices"]
                .as_array()
                .unwrap()
                .iter()
                .find(|v| v["vertexId"] == *id)
                .unwrap();
            let p = part.vertices[i].position.map(f64::from);
            let mut expected = [0.0; 3];
            for influence in weights["influences"].as_array().unwrap() {
                let matrix = &case["palette"][influence["boneId"].as_str().unwrap()];
                let weight = influence["weight"].as_f64().unwrap();
                for axis in 0..3 {
                    expected[axis] += weight
                        * (matrix[axis].as_f64().unwrap() * p[0]
                            + matrix[4 + axis].as_f64().unwrap() * p[1]
                            + matrix[8 + axis].as_f64().unwrap() * p[2]
                            + matrix[12 + axis].as_f64().unwrap());
                }
            }
            for (actual, expected) in vertex.position.iter().zip(expected) {
                assert!((f64::from(*actual) - expected).abs() < 1e-5);
            }
        }
    }
}
