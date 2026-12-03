use super::*;
use serde_json::{Value, json};
use std::{path::Path, time::Duration};
use wgpu::util::DeviceExt;
fn imaging() -> Value {
    json!({"version":"native-camera-imaging/2","toneMapping":"linear","autoExposure":{"version":"native-camera-exposure/1","minEV":-8,"maxEV":8,"compensationEV":0,"keyValue":0.18,"brightenHalfLifeSeconds":0.25,"darkenHalfLifeSeconds":0.25,"lowPercentile":0,"highPercentile":1},"zones":[]})
}
fn snapshot() -> Value {
    json!({"sessionId":"neutral:exposure","generation":1,"payload":{"cameras":[{"id":"camera:test","space":"3d","primary":true,"imaging":imaging()}]}})
}
#[test]
fn presentation_clock_consumes_only_submit_and_reanchors_pause_hide_and_epoch() {
    let t = Instant::now();
    let mut c = Clock::default();
    assert_eq!(c.step(), (0., false, true));
    c.set(t, false, 0);
    assert_eq!(c.step(), (0., false, false));
    c.submitted();
    c.set(t + Duration::from_secs(1), false, 0);
    assert_eq!(c.step().0, 0.25);
    // An abandoned frame never consumes its proposed time step.
    c.set(t + Duration::from_millis(100), false, 0);
    assert!((c.step().0 - 0.1).abs() < 1e-6);
    c.submitted();
    c.set(t + Duration::from_secs(2), true, 1);
    assert_eq!(c.step(), (0., true, false));
    c.submitted();
    c.set(t + Duration::from_secs(12), false, 2);
    assert_eq!(c.step().0, 0.);
    c.submitted();
    c.set(t + Duration::from_millis(12050), false, 2);
    assert!((c.step().0 - 0.05).abs() < 1e-6);
    c.submitted();
    // Visibility changes can freeze the same simulation-policy epoch.
    c.set(t + Duration::from_secs(14), true, 2);
    c.step();
    c.submitted();
    c.set(t + Duration::from_secs(40), false, 2);
    assert_eq!(c.step().0, 0.);
    c.reset();
    assert_eq!(c.step().0, 0.);
}

#[test]
fn unsubmitted_pause_policy_reanchor_preserves_real_dependency_without_consuming_a_frame() {
    let t = Instant::now();
    let mut c = Clock::default();
    c.set(t, false, 3);
    c.step();
    c.submitted();
    assert_eq!(c.committed, Some((t, 3)));
    c.set(t + Duration::from_millis(10), true, 3);
    c.set(t + Duration::from_millis(16), false, 3);
    assert_eq!(c.sample, Some((t + Duration::from_millis(16), false, 3)));
    assert_eq!(c.committed, None);
    assert_eq!(c.anchor_generation, 2);
    assert_eq!(c.reanchor_reason, "PAUSE_POLICY_CHANGED");
    assert_eq!(c.step(), (0., false, false));
    // A prepared but abandoned frame cannot install the proposed anchor.
    c.set(t + Duration::from_millis(32), false, 3);
    assert_eq!(c.committed, None);
    assert_eq!(c.step(), (0., false, false));
    c.submitted();
    assert_eq!(c.committed, Some((t + Duration::from_millis(32), 3)));
    c.set(t + Duration::from_millis(48), false, 3);
    assert!((c.step().0 - 0.016).abs() < 0.000001);
    assert_eq!(c.anchor_generation, 2);
    c.reset();
    assert_eq!(c.committed, None);
    assert_eq!(c.anchor_generation, 3);
    assert_eq!(c.reanchor_reason, "PIPELINE_RESET");
    assert_eq!(c.step(), (0., false, false));
    c.set(t + Duration::from_millis(64), false, 4);
    assert_eq!(c.reanchor_reason, "EPOCH_CHANGED");
    c.set(t + Duration::from_millis(80), true, 5);
    assert_eq!(c.reanchor_reason, "PAUSE_POLICY_AND_EPOCH_CHANGED");
}
fn read_state(device: &wgpu::Device, queue: &wgpu::Queue, state: &wgpu::Buffer) -> [f32; 4] {
    let read = device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("test-exposure-readback"),
        size: 16,
        usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    });
    let mut encoder = device.create_command_encoder(&Default::default());
    encoder.copy_buffer_to_buffer(state, 0, &read, 0, 16);
    queue.submit(Some(encoder.finish()));
    let (tx, rx) = std::sync::mpsc::channel();
    read.slice(..).map_async(wgpu::MapMode::Read, move |v| {
        let _ = tx.send(v);
    });
    device
        .poll(wgpu::PollType::Wait {
            submission_index: None,
            timeout: Some(Duration::from_secs(10)),
        })
        .unwrap();
    rx.recv_timeout(Duration::from_secs(10)).unwrap().unwrap();
    let map = read.slice(..).get_mapped_range().unwrap();
    let values = bytemuck::cast_slice::<u8, f32>(&map);
    let out = [values[0], values[1], values[2], values[3]];
    drop(map);
    read.unmap();
    out
}
fn render(
    r: &mut crate::Renderer,
    s: &Value,
    now: Instant,
    paused: bool,
    epoch: u64,
    light: f64,
    root: &Path,
    name: &str,
) -> ([f32; 4], image::RgbaImage) {
    r.clear_color = wgpu::Color {
        r: light,
        g: light,
        b: light,
        a: 1.,
    };
    r.configure_scene_output(Some(s)).unwrap();
    r.set_presentation_clock(now, paused, epoch);
    let ui = crate::visual::draw::RenderItem::UiPrimitive(crate::gpu_wgpu::drawing::GpuPrimitive {
        position: [160., 120.],
        size: [320., 240.],
        layer: 0.,
        color: [0.25, 0.5, 0.75, 1.],
        basis: [1., 0., 0., 1.],
    });
    let path = root.join(format!("{name}.png"));
    assert!(
        r.render(
            &[ui],
            crate::visual::snapshot::snapshot_camera(s, 64, 48),
            crate::visual::snapshot::snapshot_scene3d(s, 64, 48).unwrap(),
            root,
            Some(&path)
        )
        .unwrap()
    );
    let state = &r.scene_pipeline.imaging.exposure.as_ref().unwrap().state;
    (
        read_state(&r.graphics.device, &r.graphics.queue, state),
        image::open(path).unwrap().to_rgba8(),
    )
}
#[test]
#[ignore = "actual GPU; bounded HDR statistics, temporal adaptation and ordinary final pass"]
fn hdr_statistics_adapt_pause_reset_preserve_hud_and_retire() {
    let root = std::path::PathBuf::from(std::env::var_os("AIGAME_EXPOSURE_EVIDENCE").unwrap());
    std::fs::create_dir_all(&root).unwrap();
    let mut r = pollster::block_on(crate::Renderer::offscreen(64, 48)).unwrap();
    let mut s = snapshot();
    let t = Instant::now();
    let (a, pa) = render(&mut r, &s, t, false, 0, 4., &root, "bright-initial");
    assert!((a[0] - (0.18f32 / 4.).log2()).abs() < 0.06, "{a:?}");
    assert_eq!(a[2], 1.);
    assert_eq!(a[3], 9216.);
    let (b, pb) = render(
        &mut r,
        &s,
        t + Duration::from_millis(250),
        false,
        0,
        0.25,
        &root,
        "dark-adapting",
    );
    assert!((b[0] - (a[0] + b[1]) * 0.5).abs() < 0.001, "{a:?} {b:?}");
    assert!(b[0] > a[0] && b[0] < b[1]);
    let (paused, pp) = render(
        &mut r,
        &s,
        t + Duration::from_secs(10),
        true,
        1,
        4.,
        &root,
        "paused",
    );
    assert_eq!(paused[0], b[0]);
    let (resume, _) = render(
        &mut r,
        &s,
        t + Duration::from_secs(30),
        false,
        2,
        4.,
        &root,
        "resumed-anchor",
    );
    assert_eq!(resume[0], paused[0]);
    let (c, _) = render(
        &mut r,
        &s,
        t + Duration::from_millis(30250),
        false,
        2,
        4.,
        &root,
        "bright-adapting",
    );
    assert!((c[0] - (resume[0] + c[1]) * 0.5).abs() < 0.001);
    assert!(c[0] < resume[0]);
    for p in [&pb, &pp] {
        assert_eq!(pa.get_pixel(12, 32), p.get_pixel(12, 32));
    }
    assert_eq!(pa.get_pixel(12, 32).0, [137, 188, 225, 255]);
    s["generation"] = json!(2);
    let (reset, _) = render(
        &mut r,
        &s,
        t + Duration::from_secs(31),
        false,
        2,
        0.25,
        &root,
        "source-reset",
    );
    assert_eq!(reset[0], reset[1]);
    let inventory = r.scene_pipeline.quality_targets().unwrap();
    assert_eq!(inventory["effectCounters"]["cameraExposure"]["bytes"], 1088);
    r.scene_pipeline.retire(&r.graphics.queue, true);
    assert!(r.scene_pipeline.imaging.exposure.is_none());
    assert!(r.scene_pipeline.imaging.hdr_resolved().is_none());
    assert!(
        !r.scene_pipeline.quality_targets().unwrap()["effectBuffers"]
            .as_array()
            .unwrap()
            .iter()
            .any(|b| b["role"].as_str().unwrap().starts_with("exposure-"))
    );
    std::fs::write(root.join("temporal-result.json"),serde_json::to_vec_pretty(&json!({"initial":a,"darkAdaptation":b,"pause":paused,"resume":resume,"brightAdaptation":c,"sourceReset":reset,"gpuReadback":"test only; ordinary metering stays on GPU","scope":"ordinary HDR graph/final display plus explicit deterministic render clock; no physical input or device-loss claim"})).unwrap()).unwrap();
}
#[test]
#[ignore = "actual GPU; production histogram shader with controlled HDR samples"]
fn percentile_metering_rejects_nonfinite_samples_and_bounds_black_frames() {
    let root = std::path::PathBuf::from(std::env::var_os("AIGAME_EXPOSURE_EVIDENCE").unwrap());
    std::fs::create_dir_all(&root).unwrap();
    let r = pollster::block_on(crate::Renderer::offscreen(64, 48)).unwrap();
    let d = &r.graphics.device;
    let q = &r.graphics.queue;
    let texture = d.create_texture(&wgpu::TextureDescriptor {
        label: Some("neutral-hdr-metering"),
        size: wgpu::Extent3d {
            width: 128,
            height: 72,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::Rgba16Float,
        usage: wgpu::TextureUsages::COPY_DST | wgpu::TextureUsages::TEXTURE_BINDING,
        view_formats: &[],
    });
    let view = texture.create_view(&Default::default());
    let display = d.create_buffer_init(&wgpu::util::BufferInitDescriptor {
        label: None,
        contents: bytemuck::cast_slice(&[1f32, 0., 0., 0.]),
        usage: wgpu::BufferUsages::UNIFORM,
    });
    let mut e = Exposure::new(d, r.graphics.config.format);
    let mut clock = Clock::default();
    let mut settings = Imaging::parse(&imaging()).unwrap();
    let mut sample = |pixels: Vec<[u16; 4]>, settings: &Imaging| {
        q.write_texture(
            wgpu::TexelCopyTextureInfo {
                texture: &texture,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            bytemuck::cast_slice(&pixels),
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(128 * 8),
                rows_per_image: Some(72),
            },
            texture.size(),
        );
        e.prepare(
            d, q, &texture, &view, &display, settings, [0.; 3], &mut clock,
        );
        let mut enc = d.create_command_encoder(&Default::default());
        e.encode(&mut enc, None).unwrap();
        q.submit(Some(enc.finish()));
        e.submitted(&mut clock);
        read_state(d, q, &e.state)
    };
    let grey = [0x3400u16, 0x3400, 0x3400, 0x3c00];
    let bright = [0x4c00u16, 0x4c00, 0x4c00, 0x3c00];
    let base = sample(vec![grey; 9216], &settings);
    let mut mixed = vec![grey; 9216];
    mixed[..900].fill(bright);
    let full = sample(mixed.clone(), &settings);
    settings.auto_exposure.high_percentile = 0.9;
    let clipped = sample(mixed, &settings);
    assert!((clipped[0] - base[0]).abs() < 0.001);
    assert!(full[0] < clipped[0] - 0.4);
    let mut bad = vec![grey; 9216];
    bad[..16].fill([0x7e00, 0x7c00, 0x3400, 0x3c00]);
    let finite = sample(bad, &settings);
    assert_eq!(finite[3], 9200.);
    assert!((finite[0] - base[0]).abs() < 0.001);
    let black = sample(vec![[0, 0, 0, 0x3c00]; 9216], &settings);
    assert!(black.iter().all(|v| v.is_finite()));
    assert_eq!(black[0], 8.);
    std::fs::write(root.join("metering-result.json"),serde_json::to_vec_pretty(&json!({"base":base,"untrimmed":full,"trimmed":clipped,"finite":finite,"black":black,"scope":"production GPU histogram/adaptation, bounded 9216 samples, no ordinary CPU readback"})).unwrap()).unwrap();
}
