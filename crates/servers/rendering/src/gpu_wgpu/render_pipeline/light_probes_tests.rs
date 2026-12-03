use super::*;
use crate::visual::{light_probe_bake as bake, light_probe_data as data};
use glam::Vec3;
use serde_json::json;
use std::{path::Path, time::Duration};
use wgpu::util::DeviceExt;

fn source() -> data::Source {
    data::Source {
        contributors: vec![data::Contributor {
            id: "neutral:room".into(),
            signature: "a".repeat(64),
        }],
        lighting_hash: "b".repeat(64),
        dependencies: vec![],
    }
}
fn uniform_data() -> data::Resource {
    let grid = data::Grid {
        origin: [-1.; 3],
        spacing: [2.; 3],
        counts: [2; 3],
    };
    let mut coefficient = [[0.; 3]; 9];
    coefficient[0] = [0.25 / 0.2820948, 0.5 / 0.2820948, 0.75 / 0.2820948];
    data::Resource {
        version: data::VERSION.into(),
        baker_version: data::BAKER_VERSION.into(),
        source: source(),
        grid,
        coefficients: vec![coefficient; 8],
        visibility: data::Visibility {
            resolution: 8,
            range: 100.,
            moments: vec![vec![[1., 1.]; 64]; 8],
        },
        valid: vec![true; 8],
    }
}

#[test]
fn padded_storage_layout_budget_and_invalid_admission() {
    let mut resource = uniform_data();
    let (header, bytes) = encode(&resource, 2.).unwrap();
    assert_eq!(std::mem::size_of::<Header>(), HEADER_BYTES);
    assert_eq!(bytes.len(), resource.gpu_bytes().unwrap());
    assert_eq!(bytes.len(), 64 + 672 * 8);
    assert_eq!(header.counts_intensity, [2., 2., 2., 2.]);
    assert_eq!(
        &bytes[HEADER_BYTES + 9 * 16..HEADER_BYTES + 9 * 16 + 8],
        bytemuck::cast_slice::<f32, u8>(&[1.0_f32, 1.])
    );
    assert_eq!(
        &bytes[HEADER_BYTES + RECORD_BYTES - 16..HEADER_BYTES + RECORD_BYTES],
        bytemuck::cast_slice::<f32, u8>(&[1.0_f32, 0., 0., 0.])
    );
    resource.valid.pop();
    assert!(encode(&resource, 1.).is_err());
    resource = uniform_data();
    resource.coefficients[0][0][0] = f32::NAN;
    assert!(encode(&resource, 1.).is_err());
    resource = uniform_data();
    resource.visibility.moments[0][0] = [0.8, 0.1];
    assert!(encode(&resource, 1.).is_err());
    assert!(encode(&uniform_data(), f32::NAN).is_err());
    assert!(encode(&uniform_data(), 4.01).is_err());
    let maximum = HEADER_BYTES + RECORD_BYTES * 512;
    assert!(2 * maximum + FALLBACK_BYTES <= GPU_BUDGET as usize);
}

// Independent dispatch runs the exact production WGSL sampler, not a CPU copy.
// Positions represent a receiver moving through the frozen baked scene.
fn sample(
    r: &crate::Renderer,
    probes: &Probes,
    positions: &[[f32; 3]],
    normal: [f32; 3],
) -> Vec<[f32; 4]> {
    let d = &r.graphics.device;
    let q = &r.graphics.queue;
    let queries: Vec<[f32; 4]> = positions
        .iter()
        .flat_map(|p| {
            [
                [p[0], p[1], p[2], 0.],
                [normal[0], normal[1], normal[2], 0.],
            ]
        })
        .collect();
    let input = d.create_buffer_init(&wgpu::util::BufferInitDescriptor {
        label: Some("probe-test-positions"),
        contents: bytemuck::cast_slice(&queries),
        usage: wgpu::BufferUsages::STORAGE,
    });
    let size = (positions.len() * 16) as u64;
    let output = d.create_buffer(&wgpu::BufferDescriptor {
        label: Some("probe-test-samples"),
        size,
        usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_SRC,
        mapped_at_creation: false,
    });
    let read = d.create_buffer(&wgpu::BufferDescriptor {
        label: Some("probe-test-readback"),
        size,
        usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
        mapped_at_creation: false,
    });
    let mut probe_entry = layout_entry();
    probe_entry.visibility = wgpu::ShaderStages::COMPUTE;
    let storage = |binding, read_only| wgpu::BindGroupLayoutEntry {
        binding,
        visibility: wgpu::ShaderStages::COMPUTE,
        ty: wgpu::BindingType::Buffer {
            ty: wgpu::BufferBindingType::Storage { read_only },
            has_dynamic_offset: false,
            min_binding_size: None,
        },
        count: None,
    };
    let layout = d.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
        label: Some("probe-test-layout"),
        entries: &[storage(0, true), storage(1, false), probe_entry],
    });
    let pipeline_layout = d.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
        label: None,
        bind_group_layouts: &[Some(&layout)],
        immediate_size: 0,
    });
    let shader = d.create_shader_module(wgpu::ShaderModuleDescriptor {
        label: Some("production-probe-sampling-test"),
        source: wgpu::ShaderSource::Wgsl(
            format!(
                "{}\n{}",
                include_str!("light-probes.wgsl"),
                r#"
struct Receiver {position:vec4<f32>, normal:vec4<f32>}
@group(0) @binding(0) var<storage,read> receivers:array<Receiver>;
@group(0) @binding(1) var<storage,read_write> results:array<vec4<f32>>;
@compute @workgroup_size(1) fn main(@builtin(global_invocation_id) id:vec3<u32>){
 results[id.x]=light_probe_sample(receivers[id.x].position.xyz,receivers[id.x].normal.xyz);
}"#
            )
            .into(),
        ),
    });
    let pipeline = d.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
        label: None,
        layout: Some(&pipeline_layout),
        module: &shader,
        entry_point: Some("main"),
        compilation_options: Default::default(),
        cache: None,
    });
    let mut entries = vec![
        wgpu::BindGroupEntry {
            binding: 0,
            resource: input.as_entire_binding(),
        },
        wgpu::BindGroupEntry {
            binding: 1,
            resource: output.as_entire_binding(),
        },
    ];
    bindings::Source::entries(probes, "main", &mut entries);
    let group = d.create_bind_group(&wgpu::BindGroupDescriptor {
        label: None,
        layout: &layout,
        entries: &entries,
    });
    let mut encoder = d.create_command_encoder(&Default::default());
    {
        let mut pass = encoder.begin_compute_pass(&Default::default());
        pass.set_pipeline(&pipeline);
        pass.set_bind_group(0, &group, &[]);
        pass.dispatch_workgroups(positions.len() as u32, 1, 1);
    }
    encoder.copy_buffer_to_buffer(&output, 0, &read, 0, size);
    q.submit(Some(encoder.finish()));
    let (tx, rx) = std::sync::mpsc::channel();
    read.slice(..).map_async(wgpu::MapMode::Read, move |v| {
        let _ = tx.send(v);
    });
    d.poll(wgpu::PollType::Wait {
        submission_index: None,
        timeout: Some(Duration::from_secs(20)),
    })
    .unwrap();
    rx.recv_timeout(Duration::from_secs(20)).unwrap().unwrap();
    let mapped = read.slice(..).get_mapped_range().unwrap();
    let values = bytemuck::cast_slice::<u8, [f32; 4]>(&mapped).to_vec();
    drop(mapped);
    read.unmap();
    values
}

fn sample_picture(root: &Path, name: &str, samples: &[[f32; 4]]) {
    // A labelled sample-strip artifact, not a claim of full scene rendering.
    let mut picture = image::RgbaImage::new(samples.len() as u32 * 32, 32);
    for (i, v) in samples.iter().enumerate() {
        let pixel = image::Rgba([
            ((v[0] * 0.5).clamp(0., 1.).sqrt() * 255.) as u8,
            ((v[1] * 0.5).clamp(0., 1.).sqrt() * 255.) as u8,
            ((v[2] * 0.5).clamp(0., 1.).sqrt() * 255.) as u8,
            255,
        ]);
        for y in 0..32 {
            for x in i as u32 * 32..(i as u32 + 1) * 32 {
                picture.put_pixel(x, y, pixel);
            }
        }
    }
    picture
        .save(root.join(format!("{name}-sample-strip.png")))
        .unwrap();
}

#[test]
#[ignore = "actual GPU: production SH/visibility interpolation, versioned upload and device retirement"]
fn probe_gpu_interpolation_visibility_versions_and_retirement() {
    let root = std::path::PathBuf::from(std::env::var_os("AIGAME_LIGHT_PROBES_EVIDENCE").unwrap());
    std::fs::create_dir_all(&root).unwrap();
    let r = pollster::block_on(crate::Renderer::offscreen(32, 32)).unwrap();
    let mut owner = Probes::new(&r.graphics.device);
    let mut data = uniform_data();
    owner
        .install(
            &r.graphics.device,
            &r.graphics.queue,
            "constant-1",
            &data,
            1.,
        )
        .unwrap();
    let positions = [
        [-0.8, 0., 0.],
        [0., 0., 0.],
        [0.8, 0., 0.],
        [1., 1., 1.],
        [1.01, 0., 0.],
        [-0.8, 0., 0.],
    ];
    let values = sample(&r, &owner, &positions, [0., 1., 0.]);
    for i in [0, 1, 2, 3, 5] {
        for c in 0..3 {
            assert!(
                (values[i][c] - [0.25, 0.5, 0.75][c]).abs() < 1e-5,
                "{values:?}"
            );
        }
        assert_eq!(values[i][3], 1.);
    }
    assert_eq!(values[4], [0.; 4]);
    assert_eq!(values[0], values[5]);
    let work = serde_json::to_value(&owner.work).unwrap();
    let revision = bindings::Source::identity(&owner);
    for _ in 0..3 {
        owner
            .install(
                &r.graphics.device,
                &r.graphics.queue,
                "constant-1",
                &data,
                1.,
            )
            .unwrap();
        assert_eq!(sample(&r, &owner, &positions, [0., 1., 0.]), values);
    }
    assert_eq!(serde_json::to_value(&owner.work).unwrap(), work);
    assert!(bindings::Source::identity(&owner) == revision);
    owner
        .install(
            &r.graphics.device,
            &r.graphics.queue,
            "constant-1",
            &data,
            2.,
        )
        .unwrap();
    assert_eq!(owner.work.uploads, 1);
    assert_eq!(owner.work.parameter_updates, 1);
    assert!(bindings::Source::identity(&owner) == revision);
    let doubled = sample(&r, &owner, &positions, [0., 1., 0.]);
    assert!((doubled[0][0] - 0.5).abs() < 1e-5);
    for (i, c) in data.coefficients.iter_mut().enumerate() {
        c[0] = if i % 2 == 0 {
            [0.8 / 0.2820948, 0., 0.]
        } else {
            [0., 0., 0.8 / 0.2820948]
        };
    }
    owner
        .install(
            &r.graphics.device,
            &r.graphics.queue,
            "two-colors",
            &data,
            1.,
        )
        .unwrap();
    let interpolation = sample(
        &r,
        &owner,
        &[[-0.8, 0., 0.], [0., 0., 0.], [0.8, 0., 0.]],
        [0., 1., 0.],
    );
    assert!(interpolation[0][0] > interpolation[1][0] && interpolation[1][0] > interpolation[2][0]);
    assert!(interpolation[0][2] < interpolation[1][2] && interpolation[1][2] < interpolation[2][2]);
    assert!((interpolation[1][0] - 0.4).abs() < 1e-5 && (interpolation[1][2] - 0.4).abs() < 1e-5);
    for (i, m) in data.visibility.moments.iter_mut().enumerate() {
        if i % 2 == 1 {
            m.fill([0., 0.]);
        }
    }
    owner
        .install(
            &r.graphics.device,
            &r.graphics.queue,
            "blue-behind-wall",
            &data,
            1.,
        )
        .unwrap();
    let blocked = sample(&r, &owner, &[[0.; 3]], [0., 1., 0.])[0];
    assert!(
        (blocked[0] - 0.8).abs() < 1e-5 && blocked[2].abs() < 1e-5,
        "{blocked:?}"
    );
    data.valid.fill(false);
    owner
        .install(
            &r.graphics.device,
            &r.graphics.queue,
            "invalid-region",
            &data,
            1.,
        )
        .unwrap();
    assert_eq!(
        sample(&r, &owner, &[[0.; 3]], [0., 1., 0.]),
        vec![[0., 0., 0., 1.]]
    );
    data = uniform_data();
    for m in data.visibility.moments.iter_mut().flatten() {
        *m = [0., 0.];
    }
    owner
        .install(
            &r.graphics.device,
            &r.graphics.queue,
            "fully-occluded",
            &data,
            1.,
        )
        .unwrap();
    assert_eq!(
        sample(&r, &owner, &[[0.; 3]], [0., 1., 0.]),
        vec![[0., 0., 0., 1.]]
    );
    data.valid.clear();
    assert!(
        owner
            .install(
                &r.graphics.device,
                &r.graphics.queue,
                "bad-version",
                &data,
                1.
            )
            .is_err()
    );
    assert!(owner.active.is_none());
    assert_eq!(sample(&r, &owner, &[[0.; 3]], [0., 1., 0.]), vec![[0.; 4]]);
    owner
        .install(
            &r.graphics.device,
            &r.graphics.queue,
            "reentry",
            &uniform_data(),
            1.,
        )
        .unwrap();
    let mut inventory = owners::Inventory::default();
    owners::Owner::inventory(&owner, &mut inventory).unwrap();
    owners::Owner::retire(&mut owner, &r.graphics.queue, true);
    assert_eq!(owner.payload_bytes(), FALLBACK_BYTES as u64);
    let replacement = pollster::block_on(crate::Renderer::offscreen(32, 32)).unwrap();
    let mut next = Probes::new(&replacement.graphics.device);
    next.install(
        &replacement.graphics.device,
        &replacement.graphics.queue,
        "reentry",
        &uniform_data(),
        1.,
    )
    .unwrap();
    assert_eq!(next.work.uploads, 1);
    assert_eq!(
        sample(&replacement, &next, &positions, [0., 1., 0.]),
        values
    );
    owners::Owner::retire(&mut next, &replacement.graphics.queue, false);
    assert!(next.active.is_none());
    sample_picture(&root, "constant", &values);
    std::fs::write(root.join("gpu-lifecycle.json"),serde_json::to_vec_pretty(&json!({"samples":values,"interpolation":interpolation,"wallBlockedSample":blocked,"work":owner.work,"replacementWork":next.work,"payloadAfterRetire":owner.payload_bytes(),"scope":"Exact production WGSL sampler dispatched on GPU; this strip is not a full Renderer scene image"})).unwrap()).unwrap();
}

fn room() -> (Vec<bake::Triangle>, Vec<bake::Material>) {
    let mut triangles = vec![];
    let mut quad = |p: [[f32; 3]; 4], material| {
        let n = (Vec3::from_array(p[1]) - Vec3::from_array(p[0]))
            .cross(Vec3::from_array(p[2]) - Vec3::from_array(p[0]))
            .normalize()
            .to_array();
        for ids in [[0, 1, 2], [0, 2, 3]] {
            triangles.push(bake::Triangle {
                positions: ids.map(|i| p[i]),
                normals: [n; 3],
                uvs: [[0., 0.], [1., 0.], [1., 1.]],
                material,
            });
        }
    };
    quad(
        [[-3., 0., -3.], [-3., 0., 3.], [3., 0., 3.], [3., 0., -3.]],
        0,
    );
    quad(
        [[-2., 3., -2.], [0., 3., -2.], [0., 3., 2.], [-2., 3., 2.]],
        0,
    );
    quad(
        [[-2., 0., -2.], [-2., 3., -2.], [-2., 3., 2.], [-2., 0., 2.]],
        1,
    );
    for z in [-2., 2.] {
        quad([[-2., 0., z], [0., 0., z], [0., 3., z], [-2., 3., z]], 0);
    }
    for (lo, hi) in [(-2., -0.55), (0.55, 2.)] {
        quad([[0., 0., lo], [0., 3., lo], [0., 3., hi], [0., 0., hi]], 0);
    }
    quad(
        [
            [0., 2.1, -0.55],
            [0., 3., -0.55],
            [0., 3., 0.55],
            [0., 2.1, 0.55],
        ],
        0,
    );
    let gray = bake::Material {
        base_color: [0.6, 0.6, 0.6, 1.],
        double_sided: true,
        ..Default::default()
    };
    let red = bake::Material {
        base_color: [0.8, 0.04, 0.03, 1.],
        double_sided: true,
        ..Default::default()
    };
    (triangles, vec![gray, red])
}

#[test]
#[ignore = "actual GPU: real deterministic room/doorway bake sampled by moving receiver"]
fn baked_room_moving_receiver_samples_static_light_without_reupload() {
    let root = std::path::PathBuf::from(std::env::var_os("AIGAME_LIGHT_PROBES_EVIDENCE").unwrap());
    std::fs::create_dir_all(&root).unwrap();
    let (triangles, materials) = room();
    let lighting = bake::Lighting {
        environment: bake::Environment::Constant([0.5; 3]),
        directional: vec![],
        points: vec![],
    };
    let source = source();
    let data = bake::bake(
        &bake::BakeInput {
            triangles: &triangles,
            materials: &materials,
            textures: &[],
            lighting: &lighting,
            source: &source,
            grid: data::Grid {
                origin: [-1.75, 0.6, -1.5],
                spacing: [0.75, 0.8, 0.75],
                counts: [5, 3, 5],
            },
            settings: Default::default(),
        },
        &|| false,
    )
    .unwrap();
    let bytes = serde_json::to_vec_pretty(&data).unwrap();
    std::fs::write(root.join("room.light-probes.json"), &bytes).unwrap();
    let admitted = data::Resource::parse(&bytes).unwrap();
    let r = pollster::block_on(crate::Renderer::offscreen(32, 32)).unwrap();
    let mut owner = Probes::new(&r.graphics.device);
    owner
        .install(
            &r.graphics.device,
            &r.graphics.queue,
            "baked-room",
            &admitted,
            1.,
        )
        .unwrap();
    let positions = [
        [-1., 1., 0.],
        [-0.05, 1., 0.],
        [0.05, 1., 0.],
        [1., 1., 0.],
        [-1., 1., 0.],
        [2., 1., 0.],
        [-0.25, 1., 1.2],
        [0.5, 1., 1.2],
    ];
    let values = sample(&r, &owner, &positions, [0., 1., 0.]);
    assert!(values.iter().flatten().all(|v| v.is_finite()));
    assert_eq!(values[0], values[4]);
    assert_eq!(values[5], [0.; 4]);
    for i in [0, 1, 2, 3, 4, 6, 7] {
        assert_eq!(values[i][3], 1.);
    }
    let luminance = |v: [f32; 4]| v[0] * 0.2126 + v[1] * 0.7152 + v[2] * 0.0722;
    sample_picture(&root, "room-moving-receiver", &values);
    std::fs::write(root.join("room-samples.json"),serde_json::to_vec_pretty(&json!({"positions":positions,"samples":values,"validProbes":admitted.valid.iter().filter(|v|**v).count(),"scope":"Actual baker room/doorway/color-wall data; GPU production sampler on gray-receiver sample positions, no full-scene screenshot claim"})).unwrap()).unwrap();
    assert!(
        luminance(values[3]) > luminance(values[0]) * 1.1,
        "interior/outside {values:?}"
    );
    assert!(
        luminance(values[7]) > luminance(values[6]),
        "opaque wall should separate indirect light {values:?}"
    );
    let uploads = owner.work.uploads;
    let allocations = owner.work.allocations;
    for p in positions {
        let _ = sample(&r, &owner, &[p], [0., 1., 0.]);
        owner
            .install(
                &r.graphics.device,
                &r.graphics.queue,
                "baked-room",
                &admitted,
                1.,
            )
            .unwrap();
    }
    assert_eq!(owner.work.uploads, uploads);
    assert_eq!(owner.work.allocations, allocations);
    owners::Owner::retire(&mut owner, &r.graphics.queue, true);
    assert_eq!(owner.payload_bytes(), FALLBACK_BYTES as u64);
}
