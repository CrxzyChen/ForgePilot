//! Targeted real-device fault probe. Offscreen diagnostic only, not a window,
//! application retirement, presentation, or performance qualification.
#[path = "../../crates/player/src/window_gpu_profile.rs"]
mod window_gpu_profile;
use serde_json::json;
use std::time::{Duration, Instant};

fn main() {
    let mode = std::env::args().nth(1).expect("empty|deadline|device-lost");
    assert!(["empty", "deadline", "device-lost"].contains(&mode.as_str()));
    let instance = wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle());
    let adapter = pollster::block_on(instance.request_adapter(&Default::default())).unwrap();
    assert!(adapter.features().contains(wgpu::Features::TIMESTAMP_QUERY));
    let (device, queue) = pollster::block_on(adapter.request_device(&wgpu::DeviceDescriptor {
        required_features: wgpu::Features::TIMESTAMP_QUERY, ..Default::default()
    })).unwrap();
    let mut profile = window_gpu_profile::WindowGpuProfile::new(&device, 1).unwrap();
    let texture = device.create_texture(&wgpu::TextureDescriptor {
        label: Some("owned-fault-probe"), size: wgpu::Extent3d {width: 8, height: 8, depth_or_array_layers: 1},
        mip_level_count: 1, sample_count: 1, dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::Rgba8Unorm, usage: wgpu::TextureUsages::RENDER_ATTACHMENT, view_formats: &[],
    });
    if mode != "empty" {
        profile.observe(json!({"id":"offscreen-probe:1","deviceGeneration":1,"scopeEpoch":1,
            "tick":0,"source":"explicit-test-fixture","projectId":"gpu-readback-fault-probe"}));
        let view = texture.create_view(&Default::default());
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
        // Intentionally do NOT call presented(): there is no window here.
    }
    if mode == "device-lost" { device.destroy(); }
    let started = Instant::now();
    let deadline = if mode == "deadline" { started - Duration::from_millis(1) }
        else { started + Duration::from_millis(500) };
    let outcome = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| profile.finish(&device, &queue, deadline)));
    let elapsed = started.elapsed().as_secs_f64() * 1000.;
    let panicked = outcome.is_err();
    let report = outcome.unwrap_or_else(|_| json!({"status":"PANIC"}));
    drop(profile);
    drop(texture);
    drop(queue);
    drop(device);
    println!("{}", json!({"kind":"r16-gpu-readback-owned-fault-probe/1","mode":mode,
        "report":report,"callElapsedMs":elapsed,"droppedProbeOwners":true,
        "scope":"Real GPU readback error boundary only; no application/audio/UI/window retirement claim."}));
    if panicked || report["status"] != "FAIL" || elapsed > 500. { std::process::exit(1); }
}
