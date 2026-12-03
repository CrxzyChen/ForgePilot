//! Explicit real-device capacity command; no window/performance qualification.
pub async fn run() -> Result<serde_json::Value, String> {
    use crate::window_gpu_profile::WindowGpuProfile;
    use serde_json::json;
    use std::time::{Duration, Instant};
    let instance = wgpu::Instance::default();
    let adapter = instance
        .request_adapter(&wgpu::RequestAdapterOptions::default())
        .await
        .map_err(|e| format!("GPU_PROFILE_DEVICE_UNAVAILABLE: {e}"))?;
    if !adapter.features().contains(wgpu::Features::TIMESTAMP_QUERY) {
        return Err("GPU_PROFILE_TIMESTAMP_UNAVAILABLE".into());
    }
    let (device, queue) = adapter
        .request_device(&wgpu::DeviceDescriptor {
            required_features: wgpu::Features::TIMESTAMP_QUERY,
            ..Default::default()
        })
        .await
        .map_err(|e| e.to_string())?;
    let target = device.create_texture(&wgpu::TextureDescriptor {
        label: Some("timestamp-capacity-probe-target"),
        size: wgpu::Extent3d {
            width: 1,
            height: 1,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::Rgba8Unorm,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
        view_formats: &[],
    });
    let view = target.create_view(&Default::default());
    for invalid in [0, 32769] {
        if WindowGpuProfile::new(&device, invalid).err().as_deref()
            != Some("GPU_PROFILE_CAPACITY: expected 1..32768 frames")
        {
            return Err("GPU_PROFILE_INVALID_CAPACITY_ACCEPTED".into());
        }
    }
    let empty = WindowGpuProfile::new(&device, 1)?;
    if empty.finish(&device, &queue, Instant::now() + Duration::from_millis(500))["reason"]
        != "GPU_PROFILE_EMPTY"
    {
        return Err("GPU_PROFILE_EMPTY_ACCEPTED".into());
    }
    let mut reports = Vec::new();
    for (limit, submitted) in [
        (1, 1),
        (2048, 2048),
        (2049, 2049),
        (2400, 2400),
        (3600, 3600),
        (3600, 2049),
        (3601, 3601),
        (4200, 4200),
        (32768, 32768),
    ] {
        let mut profile = WindowGpuProfile::new(&device, limit)?;
        let mut encoder = device.create_command_encoder(&Default::default());
        for sequence in 1..=submitted {
            profile.observe(json!({"id":format!("capacity:{limit}:{submitted}:{sequence}"),"scopeEpoch":1,"deviceGeneration":1,"tick":sequence,"sequence":sequence,"source":null}));
            {
                let _pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                    label: Some("actual-capacity-probe-render-pass"),
                    color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                        view: &view,
                        depth_slice: None,
                        resolve_target: None,
                        ops: wgpu::Operations {
                            load: wgpu::LoadOp::Clear(wgpu::Color::BLACK),
                            store: wgpu::StoreOp::Store,
                        },
                    })],
                    depth_stencil_attachment: None,
                    timestamp_writes: profile.writes(),
                    occlusion_query_set: None,
                    multiview_mask: None,
                });
            }
            profile.submitted(1);
        }
        queue.submit(Some(encoder.finish()));
        let measured = profile.finish(&device, &queue, Instant::now() + Duration::from_millis(500));
        if measured["status"] != "INCOMPLETE"
            || measured["reason"] != "CAPACITY_OR_UNPRESENTED_SUBMISSION"
            || measured["queryPairs"] != submitted
            || measured["omittedSubmissions"] != 0
            || measured["scopeErrors"]
                .as_array()
                .is_none_or(|rows| !rows.is_empty())
        {
            return Err(format!("GPU_PROFILE_OFFSCREEN_SCOPE: {measured}"));
        }
        let samples = measured["samples"]
            .as_array()
            .ok_or("GPU_PROFILE_SAMPLES")?;
        if samples.len() != submitted as usize
            || samples.iter().enumerate().any(|(i, s)| {
                s["observation"]["sequence"].as_u64() != Some(i as u64 + 1)
                    || s["deviceGeneration"] != 1
                    || s["presentSubmitted"] != false
                    || s["rawStart"].is_null()
                    || s["rawEnd"].is_null()
                    || s["renderPassMs"]
                        .as_f64()
                        .is_none_or(|v| !v.is_finite() || v < 0.0)
            })
        {
            return Err("GPU_PROFILE_SAMPLE_LOSS_OR_ORDER".into());
        }
        let writes_before_extra = profile.writes().is_some();
        if writes_before_extra != (submitted < limit) {
            return Err("GPU_PROFILE_SATURATED_WRITES".into());
        }
        if submitted == limit {
            profile.submitted(1);
            if profile.finish(&device, &queue, Instant::now() + Duration::from_millis(500))["omittedSubmissions"]
                != 1
            {
                return Err("GPU_PROFILE_OMITTED_SUBMISSION_LOST".into());
            }
            if profile.writes().is_some() {
                return Err("GPU_PROFILE_EXTRA_SUBMIT_REOPENS".into());
            }
        }
        reports.push(json!({"limit":limit,"submitted":submitted,"writesBeforeExtra":writes_before_extra,"measured":measured}));
    }
    Ok(
        json!({"version":"player-gpu-query-capacity/2","status":"PASS","adapter":format!("{:?}",adapter.get_info()),
        "scope":"Real installed timestamp-query device and original WindowGpuProfile methods, offscreen render passes; not game geometry/window/input/performance qualification.",
        "invalidCapacitiesRejected":[0,4201],"emptyRejected":true,"reports":reports}),
    )
}
