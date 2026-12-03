use super::*;

fn descriptor(i: usize) -> Value {
    json!({"kind":"producer","label":null,"reads":[],"writes":[format!("r{i}")]})
}
fn finish(l: &mut Ledger, node: usize) {
    let slot = l.begin(4200 * NODES, node, descriptor(node)).unwrap();
    assert!(l.end(slot, [0; 3]));
}
#[test]
fn admission_is_strict_and_off_preserves_original_features() {
    let base = wgpu::Features::TIMESTAMP_QUERY;
    let both = base | wgpu::Features::TIMESTAMP_QUERY_INSIDE_ENCODERS;
    for value in [None, Some(OsStr::new("off"))] {
        assert_eq!(
            required_features(both, false, None, value).unwrap(),
            wgpu::Features::empty()
        );
        assert_eq!(required_features(both, true, None, value).unwrap(), base);
        assert_eq!(
            required_features(wgpu::Features::empty(), true, None, value).unwrap(),
            wgpu::Features::empty()
        );
    }
    let on = Some(OsStr::new("on"));
    assert_eq!(required_features(both, true, Some(4200), on).unwrap(), both);
    assert!(
        required_features(both, true, None, on)
            .unwrap_err()
            .contains("REQUIRES_BOUNDED_PROFILE")
    );
    assert!(
        required_features(base, true, Some(1), on)
            .unwrap_err()
            .contains("UNSUPPORTED")
    );
    for n in [0, 4201, u32::MAX] {
        assert!(
            required_features(both, true, Some(n), on)
                .unwrap_err()
                .contains("CAPACITY")
        );
    }
    for value in ["", "ON", " on", "off ", "true"] {
        assert!(
            enabled(Some(OsStr::new(value)))
                .unwrap_err()
                .contains("INVALID")
        );
    }
    #[cfg(windows)]
    {
        use std::os::windows::ffi::OsStringExt;
        assert!(enabled(Some(&std::ffi::OsString::from_wide(&[0xd800]))).is_err());
    }
}

#[test]
fn dense_commits_discarded_frames_and_all_capacities_are_explicit() {
    let mut l = Ledger::default();
    finish(&mut l, 0);
    l.discard(); // Before acquire/submit: the encoder was dropped, no query is resolved.
    assert_eq!(
        (l.committed, l.discarded_frames, l.discarded_nodes),
        (0, 1, 1)
    );
    for node in 0..NODES as usize {
        finish(&mut l, node);
    }
    assert!(
        l.begin(4200 * NODES, NODES as usize, descriptor(33))
            .is_none()
    );
    let mut row = json!({"observation":{"tick":9}});
    l.submitted(&mut row);
    assert_eq!(l.committed, NODES);
    assert_eq!(row["renderNodes"]["nodes"][0]["slot"], 0);
    assert_eq!(row["renderNodes"]["nodes"][31]["slot"], 31);
    assert_eq!(row["renderNodes"]["omitted"], 1);
    assert_eq!(row["renderNodes"]["status"], "INCOMPLETE");
    assert_eq!(row["observation"]["tick"], 9);
    assert!(l.begin(NODES, 0, descriptor(0)).is_none());
    assert!(
        l.error.is_none(),
        "capacity cannot become an execution failure"
    );
    l.submitted(&mut row);
    assert_eq!(l.committed, NODES);

    let mut catalog = Ledger::default();
    for i in 0..CATALOG {
        let slot = catalog.begin(4200 * NODES, 0, descriptor(i)).unwrap();
        assert!(catalog.end(slot, [0; 3]));
        catalog.submitted(&mut row);
    }
    assert_eq!(catalog.catalog.len(), CATALOG);
    assert!(
        catalog
            .begin(4200 * NODES, 0, descriptor(CATALOG))
            .is_none()
    );
    assert!(catalog.error.is_none());
    catalog.discard();
    let slot = catalog.begin(4200 * NODES, 0, descriptor(0)).unwrap();
    assert_eq!(slot, CATALOG as u32);
    assert!(
        catalog.end(slot, [0; 3]),
        "existing descriptors remain usable at catalog capacity"
    );
    catalog.submitted(&mut row);
    assert_eq!(catalog.committed, CATALOG as u32 + 1);

    let mut incomplete = Ledger::default();
    incomplete.begin(32, 0, descriptor(0)).unwrap();
    incomplete.submitted(&mut row);
    assert_eq!(incomplete.committed, 0);
    assert_eq!(
        row["renderNodes"]["reason"],
        "GPU_PASS_PROFILE_NODE_INCOMPLETE"
    );
}

#[test]
fn raw_timestamps_dense_identity_and_invalid_readback_are_checked() {
    let mut l = Ledger::default();
    finish(&mut l, 0);
    let mut row = json!({"observation":{"id":"frame:1","tick":17}});
    l.submitted(&mut row);
    let start = u64::MAX - 100;
    let bytes = [start.to_le_bytes(), (start + 50).to_le_bytes()].concat();
    let mut decoded = vec![row.clone()];
    decode(Some(&bytes), 2., &mut decoded, 1, 1).unwrap();
    assert_eq!(
        decoded[0]["renderNodes"]["nodes"][0]["rawStart"],
        start.to_string()
    );
    assert_eq!(
        decoded[0]["renderNodes"]["nodes"][0]["elapsedSpanMs"],
        0.0001
    );
    assert_eq!(decoded[0]["renderNodes"]["status"], "MEASURED");
    assert_eq!(decoded[0]["observation"], row["observation"]);
    for period in [0., -1., f64::NAN, f64::INFINITY] {
        assert!(decode(Some(&bytes), period, &mut [row.clone()], 1, 1).is_err());
    }
    assert!(decode(None, 1., &mut [row.clone()], 1, 1).is_err());
    assert!(decode(Some(&bytes[..15]), 1., &mut [row.clone()], 1, 1).is_err());
    for field in ["slot", "descriptor", "planNode"] {
        let mut bad = row.clone();
        bad["renderNodes"]["nodes"][0][field] = json!(u64::MAX);
        assert!(
            decode(Some(&bytes), 1., &mut [bad], 1, 1).is_err(),
            "{field}"
        );
    }
    let reversed = [20u64.to_le_bytes(), 10u64.to_le_bytes()].concat();
    assert!(decode(Some(&reversed), 1., &mut [row], 1, 1).is_err());
    for slot in 0..4200 * NODES {
        let (chunk, index) = timestamp_slot(slot);
        assert!(index + 1 < wgpu::QUERY_SET_MAX_QUERIES);
        assert_eq!(chunk as u32 * FRAMES_PER_SET + index / 2, slot);
        assert_eq!(
            (chunk as u64 * u64::from(FRAMES_PER_SET) * 16) % wgpu::QUERY_RESOLVE_BUFFER_ALIGNMENT,
            0
        );
    }
    assert_eq!(4200u64 * u64::from(NODES) * 16, 2_150_400);
}

#[test]
#[ignore = "actual GPU encoder timestamps and readback; root executes explicitly"]
fn actual_gpu_node_queries_abort_capacity_deadline_and_feature_rejection() {
    let instance = wgpu::Instance::default();
    let adapter = pollster::block_on(instance.request_adapter(&Default::default())).unwrap();
    let features =
        required_features(adapter.features(), true, Some(2), Some(OsStr::new("on"))).unwrap();
    let (limited, _) = pollster::block_on(adapter.request_device(&wgpu::DeviceDescriptor {
        required_features: wgpu::Features::TIMESTAMP_QUERY,
        ..Default::default()
    }))
    .unwrap();
    assert!(
        Capture::new(&limited, 2)
            .unwrap_err()
            .contains("UNSUPPORTED")
    );
    let (device, queue) = pollster::block_on(adapter.request_device(&wgpu::DeviceDescriptor {
        required_features: features,
        ..Default::default()
    }))
    .unwrap();
    let mut profile = super::super::WindowGpuProfile::new(&device, 2).unwrap();
    profile.nodes = Some(Capture::new(&device, 2).unwrap());
    let texture = device.create_texture(&wgpu::TextureDescriptor {
        label: Some("node-profile-real-gpu"),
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
    let view = texture.create_view(&Default::default());
    let buffer = device.create_buffer(&wgpu::BufferDescriptor {
        label: None,
        size: 4,
        usage: wgpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    });
    // Drop a partial pre-acquire encoder. Its slot must be reused, never resolved.
    profile.observe(json!({"id":"discarded","tick":0,"scopeEpoch":1,"deviceGeneration":1}));
    let mut discarded = device.create_command_encoder(&Default::default());
    let token = profile
        .begin_node(&mut discarded, 0, || descriptor(0))
        .unwrap();
    discarded.clear_buffer(&buffer, 0, None);
    profile.end_node(&mut discarded, token, [0; 3]);
    drop(discarded);
    profile.discard_nodes();
    let mut rendered = 0;
    for frame in 0..3 {
        profile.observe(
            json!({"id":format!("frame:{frame}"),"tick":frame,"scopeEpoch":1,"deviceGeneration":1}),
        );
        let mut encoder = device.create_command_encoder(&Default::default());
        let begin = profile.begin_node(&mut encoder, 0, || descriptor(0));
        encoder.clear_buffer(&buffer, 0, None);
        if let Some(t) = begin {
            profile.end_node(&mut encoder, t, [0; 3]);
        }
        let begin = profile.begin_node(
            &mut encoder,
            1,
            || json!({"kind":"color","label":"fixture","reads":["r0"],"writes":["color"]}),
        );
        {
            let _pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: None,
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
        if let Some(t) = begin {
            profile.end_node(&mut encoder, t, [0; 3]);
        }
        queue.submit(Some(encoder.finish()));
        rendered += 1;
        profile.submitted(1);
        profile.presented();
    }
    assert_eq!(
        rendered, 3,
        "diagnostic capacity must not suppress rendering"
    );
    assert_eq!(profile.nodes.as_ref().unwrap().ledger.borrow().committed, 4);
    let timeout = profile.finish(&device, &queue, Instant::now());
    assert_eq!(timeout["status"], "FAIL");
    assert!(timeout["reason"].as_str().unwrap().contains("DEADLINE"));
    let report = profile.finish(
        &device,
        &queue,
        Instant::now() + std::time::Duration::from_secs(10),
    );
    assert_eq!(
        report["status"], "INCOMPLETE",
        "third submission remains explicitly omitted"
    );
    assert_eq!(report["omittedSubmissions"], 1);
    assert_eq!(report["renderNodes"]["queryPairs"], 4);
    assert_eq!(report["renderNodes"]["discardedFrames"], 1);
    assert_eq!(report["renderNodes"]["resolveBytes"], 64);
    for (i, row) in report["samples"].as_array().unwrap().iter().enumerate() {
        assert_eq!(row["observation"]["id"], format!("frame:{i}"));
        assert_eq!(row["renderNodes"]["status"], "MEASURED");
        let nodes = row["renderNodes"]["nodes"].as_array().unwrap();
        assert_eq!(nodes.len(), 2);
        assert_eq!(nodes[0]["slot"], i * 2);
        assert_eq!(nodes[1]["slot"], i * 2 + 1);
        assert!(
            nodes
                .iter()
                .all(|n| n["elapsedSpanMs"].as_f64().unwrap().is_finite())
        );
    }
    // A successful readback of committed slots does not qualify an unfinished
    // next encoder. It is not submitted and cannot extend the resolve range.
    let nodes = profile.nodes.as_ref().unwrap();
    let samples = report["samples"].as_array().unwrap();
    assert_eq!(nodes.report(samples, 64, 0)["status"], "MEASURED");
    let mut unfinished = device.create_command_encoder(&Default::default());
    let token = nodes.begin(&mut unfinished, 0, descriptor(0)).unwrap();
    unfinished.clear_buffer(&buffer, 0, None);
    nodes.end(&mut unfinished, token, [3, 2, 1]);
    let pending = nodes.report(samples, 64, 0);
    assert_eq!(pending["status"], "INCOMPLETE");
    assert_eq!(pending["pendingUnsubmittedNodes"], 1);
    assert_eq!(pending["queryPairs"], 4);
    assert_eq!(
        nodes.readback(&device, &mut unfinished).unwrap().bytes(),
        64
    );
    drop(unfinished);
    nodes.discard();
    assert_eq!(nodes.report(samples, 64, 0)["status"], "MEASURED");
    let mut cancelled = device.create_command_encoder(&Default::default());
    let readback = nodes.readback(&device, &mut cancelled).unwrap();
    let receive = readback.map();
    drop(readback);
    assert!(
        receive
            .recv_timeout(std::time::Duration::from_secs(10))
            .unwrap()
            .is_err(),
        "dropping the one-shot owner cancels its pending map"
    );
    drop(cancelled);
}
