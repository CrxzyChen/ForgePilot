use super::*;
#[test]
#[ignore = "actual GPU; shared palette ranges, page/submit boundaries and abandoned uploads"]
fn palette_ranges_submit_lifetime_and_abandonment() {
    let r = pollster::block_on(crate::Renderer::offscreen(64, 64)).unwrap();
    let d = &r.graphics.device;
    let q = &r.graphics.queue;
    let shader=d.create_shader_module(wgpu::ShaderModuleDescriptor {label:None,source:wgpu::ShaderSource::Wgsl(r#"
      @group(0) @binding(0) var<storage,read> matrices:array<mat4x4<f32>>;
      @group(0) @binding(1) var<storage,read_write> output:array<vec4<f32>>;
      @compute @workgroup_size(1) fn main(){let n=arrayLength(&matrices);output[0]=vec4<f32>(f32(n),matrices[0][3].x,matrices[n-1][3].x,1.);}
    "#.into())});
    let pipeline = d.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
        label: None,
        layout: None,
        module: &shader,
        entry_point: Some("main"),
        compilation_options: Default::default(),
        cache: None,
    });
    let encode = |commands: &mut Batch, slice: &PaletteSlice| {
        let out = d.create_buffer(&wgpu::BufferDescriptor {
            label: None,
            size: 16,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_SRC,
            mapped_at_creation: false,
        });
        let group = d.create_bind_group(&wgpu::BindGroupDescriptor {
            label: None,
            layout: &pipeline.get_bind_group_layout(0),
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: slice.binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: out.as_entire_binding(),
                },
            ],
        });
        {
            let mut pass = commands.encoder(d).begin_compute_pass(&Default::default());
            pass.set_pipeline(&pipeline);
            pass.set_bind_group(0, &group, &[]);
            pass.dispatch_workgroups(1, 1, 1);
        }
        commands.encoded();
        out
    };
    let read = |out: &wgpu::Buffer| {
        let staging = d.create_buffer(&wgpu::BufferDescriptor {
            label: None,
            size: 16,
            usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
            mapped_at_creation: false,
        });
        let mut encoder = d.create_command_encoder(&Default::default());
        encoder.copy_buffer_to_buffer(out, 0, &staging, 0, 16);
        q.submit([encoder.finish()]);
        let (tx, rx) = std::sync::mpsc::channel();
        staging.slice(..).map_async(wgpu::MapMode::Read, move |v| {
            let _ = tx.send(v);
        });
        d.poll(wgpu::PollType::Wait {
            submission_index: None,
            timeout: Some(std::time::Duration::from_secs(10)),
        })
        .unwrap();
        rx.recv_timeout(std::time::Duration::from_secs(1))
            .unwrap()
            .unwrap();
        let bytes = staging.slice(..).get_mapped_range().unwrap().to_vec();
        staging.unmap();
        let value: [f32; 4] = std::array::from_fn(|i| {
            f32::from_le_bytes(bytes[i * 4..i * 4 + 4].try_into().unwrap())
        });
        value
    };
    let matrix = |x| glam::Mat4::from_translation(glam::vec3(x, 0., 0.)).to_cols_array();
    let mut batch = Batch::default();
    let (a, charge_a) = batch
        .palette(d, bytemuck::cast_slice(&[matrix(2.)]))
        .unwrap();
    let (b, charge_b) = batch
        .palette(
            d,
            bytemuck::cast_slice(&[matrix(3.), matrix(4.), matrix(5.)]),
        )
        .unwrap();
    assert_eq!((charge_a, charge_b), (65536, 0));
    assert_eq!(a.buffer, b.buffer);
    assert_eq!(
        b.offset % d.limits().min_storage_buffer_offset_alignment as u64,
        0
    );
    assert!(b.offset >= a.size.get());
    assert_eq!((a.size.get(), b.size.get()), (64, 192));
    let out_a = encode(&mut batch, &a);
    let out_b = encode(&mut batch, &b);
    let pages = batch.palettes.len();
    assert!(batch.palette(d, &[]).is_err());
    assert!(batch.palette(d, &[0; 65]).is_err());
    assert_eq!(batch.palettes.len(), pages);
    let large = vec![matrix(7.); 16384];
    let (c, charge_c) = batch.palette(d, bytemuck::cast_slice(&large)).unwrap();
    assert_eq!(charge_c, 1048576);
    assert_ne!(c.buffer, a.buffer);
    let out_c = encode(&mut batch, &c);
    batch.submit(q);
    assert!(batch.palettes.is_empty());
    assert_eq!(read(&out_a), [1., 2., 2., 1.]);
    assert_eq!(read(&out_b), [3., 3., 5., 1.]);
    assert_eq!(read(&out_c), [16384., 7., 7., 1.]);
    let (next, charge) = batch
        .palette(d, bytemuck::cast_slice(&[matrix(9.)]))
        .unwrap();
    assert_ne!(next.buffer, a.buffer);
    assert_eq!(charge, 65536);
    let out_next = encode(&mut batch, &next);
    BYTE_LIMIT.with(|v| v.set(65536));
    batch.part(q, charge);
    BYTE_LIMIT.with(|v| v.set(64 * 1024 * 1024));
    assert!(batch.palettes.is_empty());
    assert!(batch.encoder.is_none());
    assert_eq!(read(&out_next), [1., 9., 9., 1.]);
    // Re-read the old page after a fresh batch used the same numeric offset.
    let old = encode(&mut batch, &a);
    batch.submit(q);
    assert_eq!(read(&old), [1., 2., 2., 1.]);
    let (abandoned, _) = batch
        .palette(d, bytemuck::cast_slice(&[matrix(11.)]))
        .unwrap();
    drop(batch);
    let mut probe = Batch::default();
    let untouched = encode(&mut probe, &abandoned);
    probe.submit(q);
    assert_eq!(read(&untouched), [1., 0., 0., 1.]);
}
