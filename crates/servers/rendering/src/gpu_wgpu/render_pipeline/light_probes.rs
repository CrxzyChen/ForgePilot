//! Device-owned probe coefficients. No world, filesystem, baker or per-frame copy.
use super::{bindings, frame, owners};
use wgpu::util::DeviceExt;

#[cfg(test)]
#[path = "light_probes_renderer_tests.rs"]
mod renderer_tests;
#[cfg(test)]
#[path = "light_probes_tests.rs"]
mod tests;

pub const GPU_BUDGET: u64 = 1024 * 1024;
const HEADER_BYTES: usize = 64;
const RECORD_BYTES: usize = 672;
const FALLBACK_BYTES: usize = HEADER_BYTES + RECORD_BYTES;

fn encode(
    data: &crate::visual::light_probe_data::Resource,
    intensity: f32,
) -> Result<(Header, Vec<u8>), String> {
    data.validate()?;
    if !intensity.is_finite() || !(0.0..=4.0).contains(&intensity) {
        return Err("LIGHT_PROBES_INTENSITY_INVALID".into());
    }
    let size = HEADER_BYTES
        .checked_add(
            RECORD_BYTES
                .checked_mul(data.valid.len())
                .ok_or("LIGHT_PROBES_GPU_BUDGET")?,
        )
        .ok_or("LIGHT_PROBES_GPU_BUDGET")?;
    if size as u64 + FALLBACK_BYTES as u64 > GPU_BUDGET {
        return Err("LIGHT_PROBES_GPU_BUDGET".into());
    }
    let header = Header {
        origin_enabled: [
            data.grid.origin[0],
            data.grid.origin[1],
            data.grid.origin[2],
            1.,
        ],
        inverse_spacing_range: [
            1. / data.grid.spacing[0],
            1. / data.grid.spacing[1],
            1. / data.grid.spacing[2],
            data.visibility.range,
        ],
        counts_intensity: [
            data.grid.counts[0] as f32,
            data.grid.counts[1] as f32,
            data.grid.counts[2] as f32,
            intensity,
        ],
        reserved: [0.; 4],
    };
    let mut bytes = Vec::with_capacity(size);
    bytes.extend_from_slice(bytemuck::bytes_of(&header));
    for i in 0..data.valid.len() {
        for c in data.coefficients[i] {
            bytes.extend_from_slice(bytemuck::cast_slice(&[c[0], c[1], c[2], 0.]));
        }
        bytes.extend_from_slice(bytemuck::cast_slice(&data.visibility.moments[i]));
        bytes.extend_from_slice(bytemuck::cast_slice(&[
            if data.valid[i] { 1.0_f32 } else { 0. },
            0.,
            0.,
            0.,
        ]));
    }
    debug_assert_eq!(bytes.len(), size);
    Ok((header, bytes))
}

#[repr(C)]
#[derive(Clone, Copy, Debug, PartialEq, bytemuck::Pod, bytemuck::Zeroable)]
struct Header {
    origin_enabled: [f32; 4],
    inverse_spacing_range: [f32; 4],
    counts_intensity: [f32; 4],
    reserved: [f32; 4],
}

#[derive(Debug, Default, serde::Serialize)]
pub struct Work {
    allocations: u64,
    retirements: u64,
    uploads: u64,
    uploaded_bytes: u64,
    parameter_updates: u64,
    submitted_frames: u64,
    peak_resident_bytes: u64,
}

#[derive(Debug)]
struct Active {
    key: String,
    buffer: wgpu::Buffer,
    header: Header,
}

#[derive(Debug)]
pub struct Probes {
    active: Option<Active>,
    disabled: wgpu::Buffer,
    generation: u64,
    work: Work,
}

pub(super) fn layout_entry() -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding: 21,
        visibility: wgpu::ShaderStages::FRAGMENT,
        ty: wgpu::BindingType::Buffer {
            ty: wgpu::BufferBindingType::Storage { read_only: true },
            has_dynamic_offset: false,
            min_binding_size: wgpu::BufferSize::new(FALLBACK_BYTES as u64),
        },
        count: None,
    }
}

impl Probes {
    pub fn new(device: &wgpu::Device) -> Self {
        let disabled = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("light-probes-disabled"),
            contents: &[0; FALLBACK_BYTES],
            usage: wgpu::BufferUsages::STORAGE,
        });
        Self {
            active: None,
            disabled,
            generation: 0,
            work: Work {
                peak_resident_bytes: FALLBACK_BYTES as u64,
                ..Default::default()
            },
        }
    }

    pub fn payload_bytes(&self) -> u64 {
        self.disabled.size() + self.active_payload_bytes()
    }

    pub fn active_payload_bytes(&self) -> u64 {
        self.active.as_ref().map_or(0, |v| v.buffer.size())
    }
    pub fn additional_bytes(
        &self,
        candidate: Option<&crate::content::light_probes::PreparedProbes>,
    ) -> Result<u64, String> {
        candidate
            .filter(|p| self.active.as_ref().is_none_or(|a| a.key != p.key))
            .map_or(Ok(0), |p| p.data.gpu_bytes().map(|v| v as u64))
    }

    /// `key` is the admitted immutable content/version identity. The resource
    /// service owns validation against source dependencies before this call.
    pub fn install(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        key: &str,
        data: &crate::visual::light_probe_data::Resource,
        intensity: f32,
    ) -> Result<(), String> {
        if key.is_empty() || !intensity.is_finite() || !(0.0..=4.0).contains(&intensity) {
            self.release();
            return Err("LIGHT_PROBES_INSTALL_INVALID".into());
        }
        if let Some(active) = self.active.as_mut().filter(|v| v.key == key) {
            if active.header.counts_intensity[3] != intensity {
                active.header.counts_intensity[3] = intensity;
                queue.write_buffer(&active.buffer, 0, bytemuck::bytes_of(&active.header));
                self.work.parameter_updates += 1;
                self.work.uploaded_bytes += HEADER_BYTES as u64;
            }
            return Ok(());
        }
        let (header, bytes) = match encode(data, intensity) {
            Ok(v) => v,
            Err(e) => {
                self.release();
                return Err(e);
            }
        };
        // Account for both versions until scene bind groups retire the old one.
        let simultaneous = self
            .payload_bytes()
            .checked_add(bytes.len() as u64)
            .ok_or("LIGHT_PROBES_GPU_BUDGET")?;
        if simultaneous > GPU_BUDGET {
            self.release();
            return Err("LIGHT_PROBES_GPU_BUDGET".into());
        }
        let buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("light-probes-coefficients"),
            contents: &bytes,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
        });
        self.work.peak_resident_bytes = self.work.peak_resident_bytes.max(simultaneous);
        if self.active.is_some() {
            self.work.retirements += 1;
        }
        self.active = Some(Active {
            key: key.to_owned(),
            buffer,
            header,
        });
        self.generation += 1;
        self.work.allocations += 1;
        self.work.uploads += 1;
        self.work.uploaded_bytes += bytes.len() as u64;
        Ok(())
    }

    pub fn release(&mut self) {
        if self.active.take().is_some() {
            self.generation += 1;
            self.work.retirements += 1;
        }
    }
}

impl bindings::Source for Probes {
    fn identity(&self) -> (&'static str, bindings::Revision) {
        ("light-probes", bindings::Revision::Serial(self.generation))
    }
    fn entries<'a>(&'a self, view: &str, out: &mut Vec<wgpu::BindGroupEntry<'a>>) {
        // The screen-space direct capture must not bounce probe lighting again.
        let buffer = if view == "spatial-direct" {
            &self.disabled
        } else {
            self.active.as_ref().map_or(&self.disabled, |v| &v.buffer)
        };
        out.push(wgpu::BindGroupEntry {
            binding: 21,
            resource: buffer.as_entire_binding(),
        });
    }
    fn reads(&self, _: bindings::Usage) -> &'static [&'static str] {
        &[]
    }
}

impl owners::Owner for Probes {
    fn layouts<'a>(&'a self, out: &mut owners::Layouts<'a>) -> Result<(), String> {
        out.scene.push(layout_entry());
        Ok(())
    }
    fn prepare<'a>(
        &'a mut self,
        input: &owners::Input<'_, 'a>,
        draft: &mut frame::Draft<'a>,
    ) -> Result<(), String> {
        if let Some(prepared) = input.draw.light_probes {
            self.install(
                input.device,
                input.queue,
                &prepared.key,
                &prepared.data,
                prepared.intensity,
            )?;
        } else {
            self.release();
        }
        draft.source(self)
    }
    fn submitted(&mut self) {
        if self.active.is_some() {
            self.work.submitted_frames += 1;
        }
    }
    fn retire(&mut self, _: &wgpu::Queue, _: bool) {
        self.release();
    }
    fn inventory<'a>(&'a self, out: &mut owners::Inventory<'a>) -> Result<(), String> {
        out.buffer("light-probes-disabled", &self.disabled, false)?;
        if let Some(active) = &self.active {
            out.buffer("light-probes-coefficients", &active.buffer, true)?;
        }
        out.counter(
            "lightProbes",
            &serde_json::json!({
                "work": self.work, "payloadBytes": self.payload_bytes(),
                "active": self.active.is_some(), "generation": self.generation,
            }),
        )
    }
}
