use super::{GpuSkinner, SkinVertex, SkinnedVertex};
use std::time::{Duration, Instant};

fn mapped(device: &wgpu::Device, buffer: &wgpu::Buffer) -> Vec<u8> {
    let (tx, rx) = std::sync::mpsc::channel();
    buffer.slice(..).map_async(wgpu::MapMode::Read, move |r| {
        let _ = tx.send(r);
    });
    device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
    rx.recv_timeout(Duration::from_secs(10)).unwrap().unwrap();
    let bytes = buffer.slice(..).get_mapped_range().unwrap().to_vec();
    buffer.unmap();
    bytes
}
fn stats(mut values: Vec<f64>) -> serde_json::Value {
    values.sort_by(f64::total_cmp);
    serde_json::json!({"samples":values.len(),"medianMs":values[values.len()/2],
        "p95Ms":values[(values.len()*95).div_ceil(100)-1],"maxMs":values.last()})
}

#[test]
#[ignore = "requires hardware GPU with timestamp queries; writes performance evidence"]
fn measures_native_skinning_gpu_timestamps() {
    let output = std::path::PathBuf::from(
        std::env::var("AIGAME_P52_GPU_BENCHMARK").expect("evidence directory"),
    );
    std::fs::create_dir_all(&output).unwrap();
    let instance = wgpu::Instance::default();
    let adapter = pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions {
        power_preference: wgpu::PowerPreference::HighPerformance,
        ..Default::default()
    }))
    .unwrap();
    let info = adapter.get_info();
    assert_ne!(info.device_type, wgpu::DeviceType::Cpu);
    let required =
        wgpu::Features::TIMESTAMP_QUERY | wgpu::Features::TIMESTAMP_QUERY_INSIDE_ENCODERS;
    assert!(
        adapter.features().contains(required),
        "GPU timestamp support required: {}",
        info.name
    );
    let (device, queue) = pollster::block_on(adapter.request_device(&wgpu::DeviceDescriptor {
        required_features: required,
        ..Default::default()
    }))
    .unwrap();
    let skinner = GpuSkinner::new(&device);
    let queries = device.create_query_set(&wgpu::QuerySetDescriptor {
        label: Some("skin-benchmark"),
        ty: wgpu::QueryType::Timestamp,
        count: 2,
    });
    let resolved = device.create_buffer(&wgpu::BufferDescriptor {
        label: None,
        size: 16,
        usage: wgpu::BufferUsages::QUERY_RESOLVE | wgpu::BufferUsages::COPY_SRC,
        mapped_at_creation: false,
    });
    let timestamps = device.create_buffer(&wgpu::BufferDescriptor {
        label: None,
        size: 16,
        usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    });
    let check = device.create_buffer(&wgpu::BufferDescriptor {
        label: None,
        size: 128,
        usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    });
    let mut results = Vec::new();
    for count in [1024_usize, 16384, 65536] {
        let vertices = vec![
            SkinVertex {
                position: [1., 2., 3., 1.],
                normal: [0., 0., 1., 0.],
                tangent: [1., 0., 0., 1.],
                outline_normal: [0., 0., 1., 0.],
                joints0: [0, 1, 0, 0],
                weights0: [0.25, 0.75, 0., 0.],
                joints1: [0; 4],
                weights1: [0.; 4]
            };
            count
        ];
        let mut gpu = Vec::new();
        let mut cpu = Vec::new();
        let mut completion = Vec::new();
        for tick in 0..100 {
            let offset = tick as f32 / 60.;
            let palette = [
                glam::Mat4::IDENTITY.to_cols_array(),
                glam::Mat4::from_translation(glam::Vec3::new(offset, 0., 0.)).to_cols_array(),
            ];
            let began = Instant::now();
            let mut encoder = device.create_command_encoder(&Default::default());
            encoder.write_timestamp(&queries, 0);
            let result = skinner
                .encode(&device, &mut encoder, &vertices, &palette)
                .unwrap();
            encoder.write_timestamp(&queries, 1);
            encoder.resolve_query_set(&queries, 0..2, &resolved, 0);
            encoder.copy_buffer_to_buffer(&resolved, 0, &timestamps, 0, 16);
            encoder.copy_buffer_to_buffer(&result, 0, &check, 0, 64);
            encoder.copy_buffer_to_buffer(&result, ((count - 1) * 64) as u64, &check, 64, 64);
            let encoded = began.elapsed().as_secs_f64() * 1000.;
            queue.submit(Some(encoder.finish()));
            let time_bytes = mapped(&device, &timestamps);
            let done = began.elapsed().as_secs_f64() * 1000.;
            let start = u64::from_le_bytes(time_bytes[0..8].try_into().unwrap());
            let end = u64::from_le_bytes(time_bytes[8..16].try_into().unwrap());
            assert!(end >= start);
            let checked = mapped(&device, &check);
            for value in checked.chunks_exact(64) {
                let actual: SkinnedVertex = bytemuck::pod_read_unaligned(value);
                assert!((actual.position[0] - (1. + offset * 0.75)).abs() < 1e-5);
                assert!(
                    (actual.position[1] - 2.).abs() < 1e-5
                        && (actual.position[2] - 3.).abs() < 1e-5
                );
            }
            if tick >= 10 {
                gpu.push(
                    (end - start) as f64 * f64::from(queue.get_timestamp_period()) / 1_000_000.,
                );
                cpu.push(encoded);
                completion.push(done);
            }
        }
        results.push(serde_json::json!({"vertices":count,"bones":2,"warmup":10,"measured":90,
            "gpuDispatch":stats(gpu),"cpuValidateAllocateEncode":stats(cpu),"submitAndReadbackInclusive":stats(completion),
            "explicitBufferBytes":count*192+128+160,"analyticPositionChecks":200}));
    }
    let report = serde_json::json!({"passed":true,"adapter":{"name":info.name,"backend":format!("{:?}",info.backend),
        "deviceType":format!("{:?}",info.device_type),"driver":info.driver,"driverInfo":info.driver_info},
        "timestampPeriodNs":queue.get_timestamp_period(),"results":results,
        "limitations":["GPU timestamps bracket skinning dispatch only; no rendering, bounds or uploads.",
          "CPU duration includes production vertex validation and transient buffer allocation.",
          "Explicit buffer sizes are logical workload allocation, not driver VRAM peak.",
          "Single test process, serial dispatches; no hardware-wide throughput or frame-rate guarantee."]});
    std::fs::write(
        output.join("result.json"),
        serde_json::to_vec_pretty(&report).unwrap(),
    )
    .unwrap();
    println!("{}", report);
}
