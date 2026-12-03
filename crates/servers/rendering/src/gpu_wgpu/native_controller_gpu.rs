//! Actual-device diagnostic stage. Does not install a normal Player window consumer.
use crate::{native_controller_palette::Frame, native_controller_resources::Verified};
use serde_json::{Value, json};
use std::collections::BTreeMap;
use wgpu::util::DeviceExt;
#[repr(C)]
#[derive(Clone, Copy, bytemuck::Pod, bytemuck::Zeroable)]
struct Delta {
    position: [f32; 4],
    normal: [f32; 4],
    tangent: [f32; 4],
}
#[repr(C)]
#[derive(Clone, Copy, bytemuck::Pod, bytemuck::Zeroable)]
struct Transform {
    part: [f32; 16],
    inverse: [f32; 16],
    enabled: [u32; 4],
}
pub struct MorphInput {
    deltas: Vec<[Delta; 2]>,
    transform: Transform,
}
fn invalid() -> String {
    "NATIVE_CONTROLLER_PLAYER_GPU_INVALID".into()
}
fn vector(v: &Value) -> Result<[f32; 4], String> {
    if v.is_null() {
        return Ok([0.; 4]);
    }
    let values: [f64; 3] = serde_json::from_value(v.clone()).map_err(|_| invalid())?;
    let result = [values[0] as f32, values[1] as f32, values[2] as f32, 0.];
    if result.iter().any(|v| !v.is_finite()) {
        return Err(invalid());
    }
    Ok(result)
}
impl MorphInput {
    /// Cold conservative displacement for the complete admitted[-1,1] target domain.
    pub fn position_radius(&self, part: usize, corner: usize) -> Result<[f64; 3], String> {
        if part >= 4 || corner >= 384 || self.deltas.len() != 1536 {
            return Err(invalid());
        }
        self.position_radius_range(part * 384, 384, corner)
    }
    pub fn position_radius_range(
        &self,
        first: usize,
        count: usize,
        corner: usize,
    ) -> Result<[f64; 3], String> {
        if !matches!(count, 384 | 1536)
            || first.checked_add(count).is_none_or(|end| end > 1536)
            || corner >= count
            || self.deltas.len() != 1536
        {
            return Err(invalid());
        }
        let d = &self.deltas[first + corner];
        let mut radius = [0.; 3];
        for target in d {
            for row in 0..3 {
                let offset = if self.transform.enabled[0] != 0 {
                    (0..3)
                        .map(|column| {
                            (f64::from(self.transform.part[column * 4 + row])
                                * f64::from(target.position[column]))
                            .abs()
                        })
                        .sum::<f64>()
                } else {
                    f64::from(target.position[row])
                };
                radius[row] += offset.abs();
            }
        }
        if radius.iter().any(|v| !v.is_finite()) {
            return Err(invalid());
        }
        Ok(radius)
    }
    pub fn part_bytes(&self, part: usize) -> Result<&[u8], String> {
        if part >= 4 || self.deltas.len() != 1536 {
            return Err(invalid());
        }
        Ok(bytemuck::cast_slice(
            &self.deltas[part * 384..(part + 1) * 384],
        ))
    }
    pub fn range_bytes(&self, first: usize, count: usize) -> Result<&[u8], String> {
        if !matches!(count, 384 | 1536)
            || first.checked_add(count).is_none_or(|end| end > 1536)
            || self.deltas.len() != 1536
        {
            return Err(invalid());
        }
        Ok(bytemuck::cast_slice(&self.deltas[first..first + count]))
    }
    pub fn transform_bytes(&self) -> &[u8] {
        bytemuck::bytes_of(&self.transform)
    }
    /// Called only after the actual profile bytes and MorphProgram were admitted.
    pub fn from_admitted(profile: &Value) -> Result<Self, String> {
        let corners = profile["cornerIds"]
            .as_array()
            .filter(|v| v.len() == 1536)
            .ok_or_else(invalid)?;
        let targets = profile["targets"]
            .as_array()
            .filter(|v| v.len() == 2)
            .ok_or_else(invalid)?;
        let mut targets = targets.iter().collect::<Vec<_>>();
        targets.sort_by(|a, b| a["id"].as_str().cmp(&b["id"].as_str()));
        let mut sparse = Vec::new();
        for target in targets {
            let mut rows = BTreeMap::new();
            for delta in target["deltas"].as_array().ok_or_else(invalid)? {
                let id = delta["vertexId"].as_str().ok_or_else(invalid)?;
                if rows
                    .insert(
                        id,
                        Delta {
                            position: vector(&delta["position"])?,
                            normal: vector(&delta["normal"])?,
                            tangent: vector(&delta["tangent"])?,
                        },
                    )
                    .is_some()
                {
                    return Err(invalid());
                }
            }
            sparse.push(rows);
        }
        let zero = Delta {
            position: [0.; 4],
            normal: [0.; 4],
            tangent: [0.; 4],
        };
        let mut deltas = Vec::with_capacity(1536);
        for corner in corners {
            let id = corner.as_str().ok_or_else(invalid)?;
            deltas.push([
                *sparse[0].get(id).unwrap_or(&zero),
                *sparse[1].get(id).unwrap_or(&zero),
            ]);
        }
        let matrix = if profile["partTransform"].is_null() {
            glam::DMat4::IDENTITY
        } else {
            crate::animation_hierarchy::affine(
                &serde_json::from_value::<[f64; 16]>(profile["partTransform"].clone())
                    .map_err(|_| invalid())?,
            )?
        };
        let part = matrix.to_cols_array().map(|v| v as f32);
        let inverse = matrix.inverse().to_cols_array().map(|v| v as f32);
        if part.iter().chain(&inverse).any(|v| !v.is_finite()) {
            return Err(invalid());
        }
        Ok(Self {
            deltas,
            transform: Transform {
                part,
                inverse,
                enabled: [u32::from(!profile["partTransform"].is_null()), 0, 0, 0],
            },
        })
    }
}
/// Bounded compute/readback proof. No buffers escape on any failure.
pub fn probe(version: &Verified, frame: &Frame) -> Result<(Value, Vec<u8>), String> {
    let actors = frame.actors(&version.palette)?;
    let parts = version.palette.part_count();
    if !matches!(parts, 1 | 4) {
        return Err(invalid());
    }
    let corners = 1536 / parts;
    if actors == 0
        || actors > 32
        || version.skinned_inputs.len() != parts
        || version.skinned_inputs.iter().any(|v| v.len() != corners)
        || version.gpu_morph.deltas.len() != 1536
    {
        return Err(invalid());
    }
    // Validate every private frame accessor before device work.
    for actor in 0..actors {
        for part in 0..parts {
            if frame.palette(&version.palette, actor, part)?.len() != 16 {
                return Err(invalid());
            }
        }
        frame.weights(&version.palette, actor)?;
    }
    let output_bytes = actors * 1536 * 64;
    let host_staging_bytes = output_bytes * 2;
    if host_staging_bytes > 16 * 1024 * 1024 {
        return Err("NATIVE_CONTROLLER_PLAYER_GPU_STAGING_BUDGET".into());
    }
    // Include the GPU readback allocation conservatively; while copying, both
    // mapped bytes and the detached CPU result are live in the host staging budget.
    let palette_uploads = actors * version.palette_groups;
    let gpu_bytes =
        1536 * (128 + 96) + 144 + palette_uploads * 1024 + actors * 16 + output_bytes * 2;
    if gpu_bytes > 256 * 1024 * 1024 {
        return Err("NATIVE_CONTROLLER_PLAYER_GPU_BYTE_BUDGET".into());
    }
    let instance = wgpu::Instance::default();
    let adapter = pollster::block_on(instance.request_adapter(&Default::default()))
        .map_err(|e| format!("NATIVE_CONTROLLER_PLAYER_GPU_ADAPTER:{e}"))?;
    let info = adapter.get_info();
    if info.device_type == wgpu::DeviceType::Cpu {
        return Err("NATIVE_CONTROLLER_PLAYER_GPU_HARDWARE_REQUIRED".into());
    }
    let (device, queue) = pollster::block_on(adapter.request_device(&Default::default()))
        .map_err(|e| format!("NATIVE_CONTROLLER_PLAYER_GPU_DEVICE:{e}"))?;
    let oom_scope = device.push_error_scope(wgpu::ErrorFilter::OutOfMemory);
    let validation_scope = device.push_error_scope(wgpu::ErrorFilter::Validation);
    let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
        label: Some("controller-morph-skin"),
        source: wgpu::ShaderSource::Wgsl(
            include_str!("../native-controller-morph-skin.wgsl").into(),
        ),
    });
    let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
        label: Some("controller-morph-skin"),
        layout: None,
        module: &shader,
        entry_point: Some("main"),
        compilation_options: Default::default(),
        cache: None,
    });
    let buffer = |name, bytes: &[u8], usage| {
        device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some(name),
            contents: bytes,
            usage,
        })
    };
    let transform = buffer(
        "controller-cold-transform",
        bytemuck::bytes_of(&version.gpu_morph.transform),
        wgpu::BufferUsages::UNIFORM,
    );
    let sources = version
        .skinned_inputs
        .iter()
        .map(|v| {
            buffer(
                "controller-cold-vertices",
                bytemuck::cast_slice(v),
                wgpu::BufferUsages::STORAGE,
            )
        })
        .collect::<Vec<_>>();
    let deltas = (0..parts)
        .map(|part| {
            buffer(
                "controller-cold-deltas",
                bytemuck::cast_slice(
                    &version.gpu_morph.deltas[part * corners..(part + 1) * corners],
                ),
                wgpu::BufferUsages::STORAGE,
            )
        })
        .collect::<Vec<_>>();
    let mut palettes = Vec::new();
    let mut weights = Vec::new();
    for actor in 0..actors {
        let mut groups: Vec<wgpu::Buffer> = Vec::new();
        for part in 0..parts {
            let palette = frame.palette(&version.palette, actor, part)?;
            if let Some(index) = (0..part).find(|&i| {
                frame
                    .palette(&version.palette, actor, i)
                    .is_ok_and(|previous| std::ptr::eq(previous.as_ptr(), palette.as_ptr()))
            }) {
                groups.push(groups[index].clone());
            } else {
                groups.push(buffer(
                    "controller-hot-palette",
                    bytemuck::cast_slice(palette),
                    wgpu::BufferUsages::STORAGE,
                ));
            }
        }
        palettes.push(groups);
        let w = frame.weights(&version.palette, actor)?;
        weights.push(buffer(
            "controller-hot-weights",
            bytemuck::cast_slice(&[w[0], w[1], 0., 0.]),
            wgpu::BufferUsages::UNIFORM,
        ));
    }
    let mut outputs = Vec::new();
    let mut bind_groups = Vec::new();
    for actor in 0..actors {
        for part in 0..parts {
            let output = device.create_buffer(&wgpu::BufferDescriptor {
                label: Some("controller-candidate-output"),
                size: (corners * 64) as u64,
                usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_SRC,
                mapped_at_creation: false,
            });
            let group = device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("controller-candidate-part"),
                layout: &pipeline.get_bind_group_layout(0),
                entries: &[
                    wgpu::BindGroupEntry {
                        binding: 0,
                        resource: sources[part].as_entire_binding(),
                    },
                    wgpu::BindGroupEntry {
                        binding: 1,
                        resource: deltas[part].as_entire_binding(),
                    },
                    wgpu::BindGroupEntry {
                        binding: 2,
                        resource: palettes[actor][part].as_entire_binding(),
                    },
                    wgpu::BindGroupEntry {
                        binding: 3,
                        resource: output.as_entire_binding(),
                    },
                    wgpu::BindGroupEntry {
                        binding: 4,
                        resource: transform.as_entire_binding(),
                    },
                    wgpu::BindGroupEntry {
                        binding: 5,
                        resource: weights[actor].as_entire_binding(),
                    },
                ],
            });
            outputs.push(output);
            bind_groups.push(group);
        }
    }
    let readback = device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("controller-diagnostic-readback"),
        size: output_bytes as u64,
        usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
        mapped_at_creation: false,
    });
    let mut encoder = device.create_command_encoder(&Default::default());
    {
        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("controller-whole-candidate"),
            timestamp_writes: None,
        });
        pass.set_pipeline(&pipeline);
        for group in &bind_groups {
            pass.set_bind_group(0, group, &[]);
            pass.dispatch_workgroups(corners.div_ceil(64) as u32, 1, 1);
        }
    }
    for (i, output) in outputs.iter().enumerate() {
        encoder.copy_buffer_to_buffer(
            output,
            0,
            &readback,
            (i * corners * 64) as u64,
            (corners * 64) as u64,
        );
    }
    queue.submit(Some(encoder.finish()));
    let (tx, rx) = std::sync::mpsc::channel();
    readback.slice(..).map_async(wgpu::MapMode::Read, move |r| {
        let _ = tx.send(r);
    });
    device
        .poll(wgpu::PollType::wait_indefinitely())
        .map_err(|e| format!("NATIVE_CONTROLLER_PLAYER_GPU_POLL:{e}"))?;
    rx.recv()
        .map_err(|_| invalid())?
        .map_err(|e| format!("NATIVE_CONTROLLER_PLAYER_GPU_READ:{e}"))?;
    for error in [
        pollster::block_on(validation_scope.pop()),
        pollster::block_on(oom_scope.pop()),
    ] {
        if let Some(error) = error {
            return Err(format!("NATIVE_CONTROLLER_PLAYER_GPU_ERROR:{error}"));
        }
    }
    let bytes = {
        let mapped = readback
            .slice(..)
            .get_mapped_range()
            .map_err(|_| invalid())?;
        let bytes = mapped.to_vec();
        for row in bytes.chunks_exact(64) {
            let fields: [f32; 16] = bytemuck::pod_read_unaligned(row);
            if fields.iter().any(|v| !v.is_finite())
                || fields[3] != 1.
                || fields[7] != 1.
                || fields[15] != 0.
                || !matches!(fields[11], -1. | 1.)
            {
                return Err("NATIVE_CONTROLLER_PLAYER_GPU_INVALID_OUTPUT".into());
            }
        }
        bytes
    };
    readback.unmap();
    Ok((
        json!({"version":"native-controller-player-gpu/1","actors":actors,"parts":parts,"cornersPerActor":1536,"vertexFields":actors*1536*16,
        "adapter":{"name":info.name,"backend":format!("{:?}",info.backend),"deviceType":format!("{:?}",info.device_type)},
        "coldVertexUploads":parts,"coldDeltaUploads":parts,"paletteUploads":palette_uploads,"weightUploads":actors,"hotVertexUploads":0,"gpuPayloadBytes":gpu_bytes,"stagingBytes":host_staging_bytes,"deviceReadbackBytes":output_bytes,
        "scope":"Actual private compute and complete diagnostic readback; normal residency/window/performance not installed"}),
        bytes,
    ))
}
