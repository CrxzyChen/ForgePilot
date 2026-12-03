//! Real offscreen capacity/overflow test, never a window presentation claim.
#[path = "../../crates/player/src/window_gpu_profile.rs"]
mod window_gpu_profile;
use serde_json::json;
use std::time::{Duration, Instant};

fn main() {
    let count: u32 = std::env::args().nth(1).unwrap().parse().unwrap();
    assert!([1, 2048, 3600].contains(&count));
    let instance = wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle());
    let adapter = pollster::block_on(instance.request_adapter(&Default::default())).unwrap();
    assert!(adapter.features().contains(wgpu::Features::TIMESTAMP_QUERY));
    let (device, queue) = pollster::block_on(adapter.request_device(&wgpu::DeviceDescriptor {
        required_features: wgpu::Features::TIMESTAMP_QUERY, ..Default::default()
    })).unwrap();
    let mut profile = window_gpu_profile::WindowGpuProfile::new(&device, count).unwrap();
    let texture = device.create_texture(&wgpu::TextureDescriptor {
        label: Some("offscreen-capacity-probe"), size: wgpu::Extent3d {width: 8, height: 8, depth_or_array_layers: 1},
        mip_level_count: 1, sample_count: 1, dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::Rgba8Unorm, usage: wgpu::TextureUsages::RENDER_ATTACHMENT, view_formats: &[],
    });
    let view = texture.create_view(&Default::default());
    for index in 0..=count {
        profile.observe(json!({"id":format!("offscreen-capacity:{count}:{index}"),"deviceGeneration":1,
            "scopeEpoch":1,"tick":index,"source":"explicit-offscreen-fixture","projectId":"gpu-capacity-probe"}));
        assert_eq!(profile.writes().is_some(), index < count);
        let mut encoder = device.create_command_encoder(&Default::default());
        {
            let _pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: &view, depth_slice: None, resolve_target: None,
                    ops: wgpu::Operations { load: wgpu::LoadOp::Clear(wgpu::Color::BLACK), store: wgpu::StoreOp::Store },
                })], timestamp_writes: profile.writes(), ..Default::default()
            });
        }
        queue.submit(Some(encoder.finish()));
        profile.submitted(1);
    }
    let result = profile.finish(&device, &queue, Instant::now() + Duration::from_millis(500));
    assert_eq!(result["status"], "INCOMPLETE");
    assert_eq!(result["queryPairs"], count);
    assert_eq!(result["omittedSubmissions"], 1);
    assert_eq!(result["scopeErrors"], json!([]));
    assert_eq!(result["samples"].as_array().unwrap().len(), count as usize);
    assert!(result["timestampPeriodNs"].as_f64().unwrap() > 0.);
    println!("{}", json!({"kind":"r16-gpu-capacity-probe/1","capacity":count,
        "submittedPasses":count+1,"adapter":format!("{:?}",adapter.get_info()),"report":result,
        "scope":"Real offscreen query capacity/overflow only. No window, CPU association, presentation or performance qualification."}));
}
