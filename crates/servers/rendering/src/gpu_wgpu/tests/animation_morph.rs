
use super::*;
#[test]
#[ignore = "requires generated part-transform fixture"]
fn morph_part_transform_parity() {
    #[derive(Deserialize)]
    struct Sample {
        weights: BTreeMap<String, f64>,
        expected: Vec<[f64; 16]>,
    }
    #[derive(Deserialize)]
    struct Fixture {
        matrix: [f64; 16],
        targets: Vec<MorphTarget>,
        base: Vec<u8>,
        ids: Vec<String>,
        samples: Vec<Sample>,
    }
    let path = std::env::var("AIGAME_MORPH_PART_FIXTURE").unwrap();
    let fixture: Fixture = serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap();
    let base: Vec<SkinVertex> = fixture
        .base
        .chunks_exact(128)
        .map(bytemuck::pod_read_unaligned)
        .collect();
    for sample in &fixture.samples {
        let actual = deform_corners_transformed(
            &fixture.targets,
            &base,
            &fixture.ids,
            &sample.weights,
            Some(fixture.matrix),
        )
        .unwrap();
        for ((vertex, expected), original) in actual.iter().zip(&sample.expected).zip(&base) {
            for (a, b) in vertex
                .position
                .iter()
                .chain(&vertex.normal)
                .chain(&vertex.tangent)
                .chain(&vertex.outline_normal)
                .zip(expected)
            {
                assert!((*a as f64 - b).abs() < 2e-6, "{a} != {b}");
            }
            assert_eq!(
                &bytemuck::bytes_of(vertex)[64..],
                &bytemuck::bytes_of(original)[64..]
            );
        }
    }
    let mut invalid = fixture.matrix;
    invalid[15] = 0.0;
    assert!(
        deform_corners_transformed(
            &fixture.targets,
            &base,
            &fixture.ids,
            &fixture.samples[0].weights,
            Some(invalid)
        )
        .is_err()
    );
}
#[test]
#[ignore = "requires generated morph fixture and GPU"]
fn morph_corner_gpu_parity() {
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Sample {
        weights: BTreeMap<String, f64>,
        vertex_bytes: Vec<u8>,
        expected: Vec<[f32; 16]>,
    }
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Fixture {
        targets: Vec<MorphTarget>,
        base: Vec<u8>,
        vertex_ids: Vec<String>,
        palette: Vec<f32>,
        samples: Vec<Sample>,
    }
    let path = std::env::var("AIGAME_MORPH_GPU_FIXTURE").unwrap();
    let fixture: Fixture = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
    let base: Vec<SkinVertex> = fixture
        .base
        .chunks_exact(128)
        .map(bytemuck::pod_read_unaligned)
        .collect();
    let matrices: Vec<[f32; 16]> = fixture
        .palette
        .chunks_exact(16)
        .map(|v| v.try_into().unwrap())
        .collect();
    let instance = wgpu::Instance::default();
    let adapter = pollster::block_on(instance.request_adapter(&Default::default())).unwrap();
    assert_ne!(adapter.get_info().device_type, wgpu::DeviceType::Cpu);
    let (device, queue) = pollster::block_on(adapter.request_device(&Default::default())).unwrap();
    let skinner = crate::animation_skinning::GpuSkinner::new(&device);
    for sample in &fixture.samples {
        let vertices = deform_corners(
            &fixture.targets,
            &base,
            &fixture.vertex_ids,
            &sample.weights,
        )
        .unwrap();
        let expected_input: Vec<SkinVertex> = sample
            .vertex_bytes
            .chunks_exact(128)
            .map(bytemuck::pod_read_unaligned)
            .collect();
        for (a, b) in vertices.iter().zip(expected_input) {
            for (left, right) in a
                .position
                .iter()
                .chain(&a.normal)
                .chain(&a.tangent)
                .chain(&a.outline_normal)
                .zip(
                    b.position
                        .iter()
                        .chain(&b.normal)
                        .chain(&b.tangent)
                        .chain(&b.outline_normal),
                )
            {
                assert!((left - right).abs() < 1e-6);
            }
            assert_eq!(a.joints0, b.joints0);
            assert_eq!(a.weights0, b.weights0);
            assert_eq!(a.joints1, b.joints1);
            assert_eq!(a.weights1, b.weights1);
        }
        let mut encoder = device.create_command_encoder(&Default::default());
        let deformed = skinner
            .encode(&device, &mut encoder, &vertices, &matrices)
            .unwrap();
        let readback = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("morph-parity-readback"),
            size: deformed.size(),
            usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
            mapped_at_creation: false,
        });
        encoder.copy_buffer_to_buffer(&deformed, 0, &readback, 0, deformed.size());
        queue.submit(Some(encoder.finish()));
        let (sender, receiver) = std::sync::mpsc::channel();
        readback
            .slice(..)
            .map_async(wgpu::MapMode::Read, move |result| {
                sender.send(result).unwrap()
            });
        device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
        receiver.recv().unwrap().unwrap();
        let mapped = readback.slice(..).get_mapped_range().unwrap();
        let actual: &[[f32; 16]] = bytemuck::cast_slice(&mapped);
        for (a, b) in actual.iter().zip(&sample.expected) {
            for axis in 0..16 {
                assert!(
                    (a[axis] - b[axis]).abs() < 2e-5,
                    "Morph GPU field {axis}: {} != {}",
                    a[axis],
                    b[axis]
                );
            }
        }
        drop(mapped);
        readback.unmap();
    }
    assert!(
        deform_corners(
            &fixture.targets,
            &base,
            &fixture.vertex_ids,
            &BTreeMap::from([("morph-target:unknown".into(), 1.0)])
        )
        .is_err()
    );
    println!(
        "PASS native morph corner/GPU parity: {} samples",
        fixture.samples.len()
    );
}
