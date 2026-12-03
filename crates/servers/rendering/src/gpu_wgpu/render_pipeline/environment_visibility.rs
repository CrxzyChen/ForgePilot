//! Camera-independent, bounded geometric visibility for environment lighting.
#[cfg(any(test, feature = "inspection"))]
#[path = "environment_visibility_tests.rs"]
pub(crate) mod tests;
use super::{
    bindings,
    depth_geometry::{Caster, DepthRaster, Projection},
    frame, owners,
    plan::Access,
};
use crate::native_environment_visibility::Settings;
use glam::{Mat4, Vec3};
use wgpu::util::DeviceExt;

#[derive(Clone, Copy, PartialEq, bytemuck::Pod, bytemuck::Zeroable)]
#[repr(C)]
struct Parameters {
    matrices: [[[f32; 4]; 4]; 6],
    center_radius: [f32; 4],
    settings: [f32; 4],
}
const AXES: [Vec3; 6] = [
    Vec3::X,
    Vec3::NEG_X,
    Vec3::Y,
    Vec3::NEG_Y,
    Vec3::Z,
    Vec3::NEG_Z,
];
fn parameters(s: Option<Settings>) -> Parameters {
    let Some(s) = s else {
        return bytemuck::Zeroable::zeroed();
    };
    let center = Vec3::from_array(s.center);
    let matrices = AXES.map(|axis| {
        let up = if axis.y.abs() > 0.5 { Vec3::Z } else { Vec3::Y };
        (Mat4::orthographic_rh(
            -s.radius,
            s.radius,
            -s.radius,
            s.radius,
            s.radius,
            3. * s.radius,
        ) * Mat4::look_at_rh(center + axis * (2. * s.radius), center, up))
        .to_cols_array_2d()
    });
    Parameters {
        matrices,
        center_radius: [s.center[0], s.center[1], s.center[2], s.radius],
        settings: [s.strength, 1. / s.resolution as f32, 0., 0.],
    }
}
fn texture(device: &wgpu::Device, size: u32) -> wgpu::Texture {
    device.create_texture(&wgpu::TextureDescriptor {
        label: Some("world-environment-visibility"),
        size: wgpu::Extent3d {
            width: size,
            height: size,
            depth_or_array_layers: 6,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::Depth32Float,
        usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::RENDER_ATTACHMENT,
        view_formats: &[],
    })
}
#[derive(Debug)]
struct Targets {
    texture: wgpu::Texture,
    view: wgpu::TextureView,
    layers: [wgpu::TextureView; 6],
    projection: Projection,
}
#[derive(Debug, Default, serde::Serialize)]
struct Work {
    allocations: u64,
    retirements: u64,
    parameter_updates: u64,
    frames: u64,
    depth_draws: u64,
}
pub(super) struct Visibility {
    settings: Option<Settings>,
    targets: Option<Targets>,
    raster: Option<DepthRaster>,
    fallback: wgpu::Texture,
    fallback_view: wgpu::TextureView,
    sampler: wgpu::Sampler,
    uniform: wgpu::Buffer,
    previous: Option<Parameters>,
    generation: u64,
    work: Work,
}
impl std::fmt::Debug for Visibility {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("WorldEnvironmentVisibility")
            .field("settings", &self.settings)
            .field("work", &self.work)
            .finish()
    }
}
impl Visibility {
    pub fn new(device: &wgpu::Device) -> Self {
        let fallback = texture(device, 1);
        let fallback_view = fallback.create_view(&wgpu::TextureViewDescriptor {
            dimension: Some(wgpu::TextureViewDimension::D2Array),
            ..Default::default()
        });
        let uniform = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("environment-visibility-settings"),
            contents: bytemuck::bytes_of(&parameters(None)),
            usage: wgpu::BufferUsages::UNIFORM
                | wgpu::BufferUsages::COPY_DST
                | wgpu::BufferUsages::COPY_SRC,
        });
        Self {
            settings: None,
            targets: None,
            raster: None,
            fallback,
            fallback_view,
            sampler: device.create_sampler(&wgpu::SamplerDescriptor {
                label: Some("environment-visibility-comparison"),
                compare: Some(wgpu::CompareFunction::LessEqual),
                mag_filter: wgpu::FilterMode::Linear,
                min_filter: wgpu::FilterMode::Linear,
                ..Default::default()
            }),
            uniform,
            previous: Some(parameters(None)),
            generation: 0,
            work: Default::default(),
        }
    }
    fn release(&mut self) {
        if self.targets.take().is_some() {
            self.work.retirements += 1;
            self.generation += 1;
        }
        self.raster = None;
    }
}
impl bindings::Source for Visibility {
    fn identity(&self) -> (&'static str, bindings::Revision) {
        (
            "environment-visibility",
            bindings::Revision::Serial(self.generation),
        )
    }
    fn entries<'a>(&'a self, _: &str, out: &mut Vec<wgpu::BindGroupEntry<'a>>) {
        out.extend([
            wgpu::BindGroupEntry {
                binding: 18,
                resource: self.uniform.as_entire_binding(),
            },
            wgpu::BindGroupEntry {
                binding: 19,
                resource: wgpu::BindingResource::TextureView(
                    self.targets
                        .as_ref()
                        .map_or(&self.fallback_view, |t| &t.view),
                ),
            },
            wgpu::BindGroupEntry {
                binding: 20,
                resource: wgpu::BindingResource::Sampler(&self.sampler),
            },
        ]);
    }
    fn reads(&self, _: bindings::Usage) -> &'static [&'static str] {
        if self.targets.is_some() {
            &["environment.visibility"]
        } else {
            &[]
        }
    }
}
struct Capture<'a> {
    owner: &'a Visibility,
    casters: Vec<Caster<'a>>,
}
impl frame::Producer for Capture<'_> {
    fn encode(&self, c: &mut frame::Commands<'_>) -> Result<(), String> {
        let owner = self.owner;
        let t = owner
            .targets
            .as_ref()
            .ok_or("ENVIRONMENT_VISIBILITY_NOT_PREPARED")?;
        let raster = owner
            .raster
            .as_ref()
            .ok_or("ENVIRONMENT_VISIBILITY_NOT_PREPARED")?;
        let record = crate::render_timeline::scope("environment.depth.record");
        let bundle = raster.record(
            c.device,
            &t.projection,
            &self.casters,
            c.trace.as_deref_mut(),
        )?;
        drop(record);
        let _views = crate::render_timeline::scope("environment.depth.views");
        for i in 0..6 {
            // Encoder-ordered copies keep each view's matrix distinct. Repeated
            // queue.write_buffer calls would all take effect before these passes.
            c.encoder.copy_buffer_to_buffer(
                &owner.uniform,
                i as u64 * 64,
                &t.projection.matrix,
                0,
                64,
            );
            DepthRaster::execute(c.encoder, &t.layers[i], &bundle, None);
        }
        Ok(())
    }
}
impl owners::Owner for Visibility {
    fn layouts<'a>(&'a self, out: &mut owners::Layouts<'a>) -> Result<(), String> {
        out.scene.extend([
            wgpu::BindGroupLayoutEntry {
                binding: 18,
                visibility: wgpu::ShaderStages::FRAGMENT,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: wgpu::BufferSize::new(
                        std::mem::size_of::<Parameters>() as u64
                    ),
                },
                count: None,
            },
            wgpu::BindGroupLayoutEntry {
                binding: 19,
                visibility: wgpu::ShaderStages::FRAGMENT,
                ty: wgpu::BindingType::Texture {
                    sample_type: wgpu::TextureSampleType::Depth,
                    view_dimension: wgpu::TextureViewDimension::D2Array,
                    multisampled: false,
                },
                count: None,
            },
            wgpu::BindGroupLayoutEntry {
                binding: 20,
                visibility: wgpu::ShaderStages::FRAGMENT,
                ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Comparison),
                count: None,
            },
        ]);
        Ok(())
    }
    fn configure(
        &mut self,
        _: &wgpu::Queue,
        snapshot: Option<&dyn crate::draw_source::DrawSource>,
    ) -> Result<(), String> {
        self.settings =
            crate::native_environment_visibility::snapshot(snapshot.map(|s| s.header()))?
                .filter(|s| s.strength > 0.);
        Ok(())
    }
    fn prepare<'a>(
        &'a mut self,
        input: &owners::Input<'_, 'a>,
        draft: &mut frame::Draft<'a>,
    ) -> Result<(), String> {
        let _prepare = crate::render_timeline::scope("environment.prepare");
        let p = parameters(self.settings);
        if p.matrices
            .iter()
            .flatten()
            .flatten()
            .any(|x| !x.is_finite())
        {
            return Err("ENVIRONMENT_VISIBILITY_MATRIX_INVALID".into());
        }
        if let Some(s) = self.settings {
            if self
                .targets
                .as_ref()
                .is_none_or(|t| t.texture.width() != s.resolution)
            {
                self.release();
                let raster = DepthRaster::new(input.device, input.texture_layout);
                let texture = texture(input.device, s.resolution);
                let view = texture.create_view(&wgpu::TextureViewDescriptor {
                    dimension: Some(wgpu::TextureViewDimension::D2Array),
                    ..Default::default()
                });
                let layers = std::array::from_fn(|i| {
                    texture.create_view(&wgpu::TextureViewDescriptor {
                        dimension: Some(wgpu::TextureViewDimension::D2),
                        base_array_layer: i as u32,
                        array_layer_count: Some(1),
                        ..Default::default()
                    })
                });
                let projection = raster.projection(input.device);
                self.targets = Some(Targets {
                    texture,
                    view,
                    layers,
                    projection,
                });
                self.raster = Some(raster);
                self.generation += 1;
                self.work.allocations += 1;
            }
        } else {
            self.release();
        }
        if self.previous != Some(p) {
            input
                .queue
                .write_buffer(&self.uniform, 0, bytemuck::bytes_of(&p));
            self.previous = Some(p);
            self.work.parameter_updates += 1;
        }
        let mut casters = Vec::new();
        if self.targets.is_some() {
            for &(mesh, index, imported, instance) in input.meshes {
                let part = imported.map(|m| &m.parts[index]);
                if mesh.sprite_surface.is_some()
                    || part.is_some_and(|p| p.water.is_some())
                    || mesh.gpu.alpha_cutoff < -1.5
                    || (mesh.material.is_none() && part.is_some_and(|p| p.alpha_blend))
                {
                    continue;
                }
                let bounds = if mesh.animation.is_some() {
                    part.and_then(|p| p.animated_bounds)
                } else {
                    Some(part.map_or([[-0.5; 3], [0.5; 3]], |p| p.static_bounds))
                };
                if let Some(bounds) = bounds {
                    if !crate::visibility::visible(
                        bounds,
                        Mat4::from_cols_array_2d(&p.matrices[2])
                            * Mat4::from_cols_array_2d(&mesh.gpu.model),
                        0.,
                    )? {
                        continue;
                    }
                }
                let texture = mesh
                    .texture_cache_key
                    .as_ref()
                    .and_then(|k| input.draw.resources.gpu.texture_cache.get(k))
                    .or_else(|| {
                        part.and_then(|p| p.texture)
                            .and_then(|i| imported.map(|m| &m.textures[i].texture))
                    })
                    .unwrap_or(input.draw.white_texture);
                casters.push(Caster {
                    first: 0,
                    indices: None,
                    skin: None,
                    prepared_instance: Some(&instance.buffer),
                    vertices: part.map_or_else(
                        || input.draw.mesh_vertex_buffer.slice(..),
                        |p| p.geometry.slice(),
                    ),
                    count: part.map_or(input.draw.mesh_vertex_count, |p| p.vertex_count),
                    material: &texture.bind_group,
                    instance: instance.gpu,
                    double_sided: mesh
                        .material
                        .as_ref()
                        .map_or_else(|| part.is_some_and(|p| p.double_sided), |m| m.double_sided),
                });
            }
            self.work.depth_draws += casters.len() as u64 * 6;
        }
        draft.source(self)?;
        if self.targets.is_some() {
            draft.nodes.push(frame::Node::Producer {
                access: Access {
                    reads: vec![],
                    writes: vec!["environment.visibility"],
                },
                commands: Box::new(Capture {
                    owner: self,
                    casters,
                }),
            });
        }
        Ok(())
    }
    fn submitted(&mut self) {
        if self.targets.is_some() {
            self.work.frames += 1;
        }
    }
    fn retire(&mut self, queue: &wgpu::Queue, alive: bool) {
        self.release();
        self.settings = None;
        if alive {
            let disabled = parameters(None);
            if self.previous != Some(disabled) {
                queue.write_buffer(&self.uniform, 0, bytemuck::bytes_of(&disabled));
                self.work.parameter_updates += 1;
            }
            self.previous = Some(disabled);
        } else {
            self.previous = None;
        }
    }
    fn inventory<'a>(&'a self, out: &mut owners::Inventory<'a>) -> Result<(), String> {
        out.texture("environment-visibility-fallback", &self.fallback, false)?;
        if let Some(t) = &self.targets {
            out.texture("environment-visibility-depth", &t.texture, true)?;
        }
        out.counter("environmentVisibility", &self.work)
    }
}
