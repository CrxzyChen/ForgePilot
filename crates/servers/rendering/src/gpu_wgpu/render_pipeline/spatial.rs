//! Optional camera-local indirect lighting. All targets and work belong to this
//! owner; no world reads, history, readback, or per-game selection.
use super::{bindings, frame, owners, plan::Access};
use glam::Mat4;
use wgpu::util::DeviceExt;
#[cfg(test)]
#[path = "spatial_tests.rs"]
mod tests;

#[repr(C)]
#[derive(Clone, Copy, Debug, PartialEq, bytemuck::Pod, bytemuck::Zeroable)]
struct Parameters {
    vp: [[f32; 4]; 4],
    inverse: [[f32; 4]; 4],
    settings: [f32; 4],
    eye: [f32; 4],
}
#[derive(Debug)]
struct Targets {
    textures: [wgpu::Texture; 3],
    views: [wgpu::TextureView; 3],
}
fn dimensions(
    width: u32,
    height: u32,
    quality: crate::quality::Tier,
) -> Result<(u32, u32), String> {
    let (w, h) = (
        quality.capture_extent(width),
        quality.capture_extent(height),
    );
    if w == 0 || h == 0 || w > 1920 || h > 1080 {
        return Err("SPATIAL_LIGHTING_TARGET_BUDGET".into());
    }
    Ok((w, h))
}
impl Targets {
    fn new(device: &wgpu::Device, w: u32, h: u32) -> Self {
        let textures = std::array::from_fn(|i| {
            device.create_texture(&wgpu::TextureDescriptor {
                label: Some(["spatial-direct-color", "spatial-depth", "spatial-indirect"][i]),
                size: wgpu::Extent3d {
                    width: w,
                    height: h,
                    depth_or_array_layers: 1,
                },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format: if i == 1 {
                    wgpu::TextureFormat::Depth32Float
                } else {
                    super::SCENE_FORMAT
                },
                usage: wgpu::TextureUsages::TEXTURE_BINDING
                    | wgpu::TextureUsages::COPY_SRC
                    | if i == 2 {
                        wgpu::TextureUsages::STORAGE_BINDING
                    } else {
                        wgpu::TextureUsages::RENDER_ATTACHMENT
                    },
                view_formats: &[],
            })
        });
        let views = std::array::from_fn(|i| textures[i].create_view(&Default::default()));
        Self { textures, views }
    }
}
#[derive(Debug, Default, serde::Serialize)]
struct Work {
    allocations: u64,
    retirements: u64,
    parameter_updates: u64,
    submitted_frames: u64,
}
#[derive(Debug)]
pub(super) struct Spatial {
    feature_selection: Option<crate::features::Selection>,
    targets: Option<Targets>,
    fallback: Targets,
    settings: [f32; 4],
    uniform: wgpu::Buffer,
    disabled: wgpu::Buffer,
    capture: wgpu::Buffer,
    previous: Option<Parameters>,
    compute_layout: wgpu::BindGroupLayout,
    compute: wgpu::ComputePipeline,
    compute_binding: Option<wgpu::BindGroup>,
    generation: u64,
    work: Work,
}
fn uniform(device: &wgpu::Device, p: &Parameters) -> wgpu::Buffer {
    device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
        label: Some("spatial-settings"),
        contents: bytemuck::bytes_of(p),
        usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
    })
}
fn buffer_type() -> wgpu::BindingType {
    wgpu::BindingType::Buffer {
        ty: wgpu::BufferBindingType::Uniform,
        has_dynamic_offset: false,
        min_binding_size: wgpu::BufferSize::new(std::mem::size_of::<Parameters>() as u64),
    }
}
fn texture_type(depth: bool) -> wgpu::BindingType {
    wgpu::BindingType::Texture {
        sample_type: if depth {
            wgpu::TextureSampleType::Depth
        } else {
            wgpu::TextureSampleType::Float { filterable: false }
        },
        view_dimension: wgpu::TextureViewDimension::D2,
        multisampled: false,
    }
}
impl Spatial {
    pub fn new(device: &wgpu::Device) -> Self {
        let p = Parameters {
            vp: Mat4::IDENTITY.to_cols_array_2d(),
            inverse: Mat4::IDENTITY.to_cols_array_2d(),
            settings: [0.; 4],
            eye: [0.; 4],
        };
        let uniform = uniform(device, &p);
        let disabled = self::uniform(device, &p);
        let capture = self::uniform(
            device,
            &Parameters {
                settings: [0., 0., 0., -1.],
                ..p
            },
        );
        let compute_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("spatial-compute"),
            entries: &std::array::from_fn::<_, 4, _>(|i| wgpu::BindGroupLayoutEntry {
                binding: i as u32,
                visibility: wgpu::ShaderStages::COMPUTE,
                count: None,
                ty: match i {
                    0 => buffer_type(),
                    1 => texture_type(false),
                    2 => texture_type(true),
                    _ => wgpu::BindingType::StorageTexture {
                        access: wgpu::StorageTextureAccess::WriteOnly,
                        format: super::SCENE_FORMAT,
                        view_dimension: wgpu::TextureViewDimension::D2,
                    },
                },
            }),
        });
        let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("spatial-compute"),
            bind_group_layouts: &[Some(&compute_layout)],
            immediate_size: 0,
        });
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("spatial-compute"),
            source: wgpu::ShaderSource::Wgsl(include_str!("spatial-compute.wgsl").into()),
        });
        let compute = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("spatial-compute"),
            layout: Some(&layout),
            module: &shader,
            entry_point: Some("main"),
            compilation_options: Default::default(),
            cache: None,
        });
        Self {
            feature_selection:None,
            targets: None,
            fallback: Targets::new(device, 1, 1),
            settings: [0.; 4],
            uniform,
            disabled,
            capture,
            previous: None,
            compute_layout,
            compute,
            compute_binding: None,
            generation: 0,
            work: Work::default(),
        }
    }
    fn release(&mut self) {
        self.compute_binding = None;
        if self.targets.take().is_some() {
            self.work.retirements += 1;
            self.generation += 1;
        }
        self.previous = None;
    }
}
impl bindings::Source for Spatial {
    fn identity(&self) -> (&'static str, bindings::Revision) {
        ("spatial", bindings::Revision::Serial(self.generation))
    }
    fn views<'a>(&'a self, out: &mut Vec<bindings::View<'a>>) {
        out.push(bindings::View {
            id: "spatial-direct",
            camera: None,
        });
    }
    fn entries<'a>(&'a self, view: &str, out: &mut Vec<wgpu::BindGroupEntry<'a>>) {
        let active = view == "main" && self.targets.is_some();
        let uniform = if active {
            &self.uniform
        } else if view == "spatial-direct" {
            &self.capture
        } else {
            &self.disabled
        };
        let t = if active {
            self.targets.as_ref().unwrap()
        } else {
            &self.fallback
        };
        out.extend([
            wgpu::BindGroupEntry {
                binding: 15,
                resource: uniform.as_entire_binding(),
            },
            wgpu::BindGroupEntry {
                binding: 16,
                resource: wgpu::BindingResource::TextureView(&t.views[2]),
            },
            wgpu::BindGroupEntry {
                binding: 17,
                resource: wgpu::BindingResource::TextureView(&t.views[1]),
            },
        ]);
    }
    fn reads(&self, usage: bindings::Usage) -> &'static [&'static str] {
        if usage != bindings::Usage::Capture && self.targets.is_some() {
            &["spatial.indirect", "spatial.depth"]
        } else {
            &[]
        }
    }
}
struct Compute<'a>(&'a Spatial);
impl frame::Producer for Compute<'_> {
    fn encode(&self, c: &mut frame::Commands<'_>) -> Result<(), String> {
        let s = self.0;
        let t = s.targets.as_ref().ok_or("SPATIAL_LIGHTING_NOT_PREPARED")?;
        let mut pass = c.encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("spatial-indirect"),
            timestamp_writes: None,
        });
        pass.set_pipeline(&s.compute);
        pass.set_bind_group(
            0,
            s.compute_binding
                .as_ref()
                .ok_or("SPATIAL_LIGHTING_NOT_PREPARED")?,
            &[],
        );
        pass.dispatch_workgroups(
            t.textures[0].width().div_ceil(8),
            t.textures[0].height().div_ceil(8),
            1,
        );
        Ok(())
    }
}
impl owners::Owner for Spatial {
    fn select_features(&mut self, selected:Option<&crate::features::Selection>) {self.feature_selection=selected.cloned();}
    fn layouts<'a>(&'a self, out: &mut owners::Layouts<'a>) -> Result<(), String> {
        out.scene.extend((0..3).map(|i| wgpu::BindGroupLayoutEntry {
            binding: 15 + i,
            visibility: wgpu::ShaderStages::FRAGMENT,
            count: None,
            ty: if i == 0 {
                buffer_type()
            } else {
                texture_type(i == 2)
            },
        }));
        Ok(())
    }
    fn configure(
        &mut self,
        _: &wgpu::Queue,
        snapshot: Option<&dyn crate::draw_source::DrawSource>,
    ) -> Result<(), String> {
        self.settings = crate::native_spatial_lighting::snapshot(snapshot.map(|s| s.header()))?;
        if let Some(selection)=&self.feature_selection {if !selection.spatial(self.settings[3]!=0.)? {self.settings=[0.;4];}}
        if self.settings[3] == 0. {
            self.release();
        }
        Ok(())
    }
    fn prepare<'a>(
        &'a mut self,
        input: &owners::Input<'_, 'a>,
        draft: &mut frame::Draft<'a>,
    ) -> Result<(), String> {
        if self.settings[3] != 0. {
            let (w, h) = dimensions(input.config.width, input.config.height, input.quality)?;
            let inverse = Mat4::from_cols_array_2d(&input.scene.view_projection).inverse();
            if !inverse.is_finite() {
                return Err("SPATIAL_LIGHTING_CAMERA_INVALID".into());
            }
            if self
                .targets
                .as_ref()
                .is_none_or(|t| t.textures[0].width() != w || t.textures[0].height() != h)
            {
                self.release();
                let t = if self.feature_selection.is_some() {crate::gpu_wgpu::feature_guard::checked(input.device,||Ok(Targets::new(input.device,w,h)))?} else {Targets::new(input.device,w,h)};
                self.compute_binding =
                    Some(input.device.create_bind_group(&wgpu::BindGroupDescriptor {
                        label: Some("spatial-compute"),
                        layout: &self.compute_layout,
                        entries: &[
                            wgpu::BindGroupEntry {
                                binding: 0,
                                resource: self.uniform.as_entire_binding(),
                            },
                            wgpu::BindGroupEntry {
                                binding: 1,
                                resource: wgpu::BindingResource::TextureView(&t.views[0]),
                            },
                            wgpu::BindGroupEntry {
                                binding: 2,
                                resource: wgpu::BindingResource::TextureView(&t.views[1]),
                            },
                            wgpu::BindGroupEntry {
                                binding: 3,
                                resource: wgpu::BindingResource::TextureView(&t.views[2]),
                            },
                        ],
                    }));
                self.targets = Some(t);
                self.generation += 1;
                self.work.allocations += 1;
            }
            let p = Parameters {
                vp: input.scene.view_projection,
                inverse: inverse.to_cols_array_2d(),
                settings: self.settings,
                eye: input.scene.camera_position,
            };
            if self.previous != Some(p) {
                input
                    .queue
                    .write_buffer(&self.uniform, 0, bytemuck::bytes_of(&p));
                self.previous = Some(p);
                self.work.parameter_updates += 1;
            }
        }
        draft.source(self)?;
        if let Some(t) = &self.targets {
            let draws = input
                .meshes
                .iter()
                .copied()
                .filter(|(m, i, imported, _)| {
                    m.sprite_surface.is_none()
                        && !(m.material.is_none()
                            && imported.is_some_and(|m| {
                                m.parts[*i].alpha_blend || m.parts[*i].water.is_some()
                            }))
                })
                .collect::<Vec<_>>();
            draft.nodes.push(frame::Node::Color(frame::Color {
                label: "spatial-direct-capture",
                access: Access {
                    reads: vec![],
                    writes: vec!["spatial.direct", "spatial.depth"],
                },
                color: frame::Attachment::View(&t.views[0]),
                depth: frame::Attachment::View(&t.views[1]),
                resolve: None,
                load: false,
                read_only_depth: false,
                clear: Some(wgpu::Color::TRANSPARENT),
                samples: 1,
                scene: frame::Scene::Request("spatial-direct", Some(bindings::Usage::Capture)),
                depth_binding: None,
                matrix: input.scene.view_projection,
                draws: frame::Draws::Meshes(draws.into()),
                fullscreen: None,
                sample_boundary: None,
            }));
            draft.nodes.push(frame::Node::Producer {
                access: Access {
                    reads: vec!["spatial.direct", "spatial.depth"],
                    writes: vec!["spatial.indirect"],
                },
                commands: Box::new(Compute(self)),
            });
        }
        Ok(())
    }
    fn submitted(&mut self) {
        if self.targets.is_some() {
            self.work.submitted_frames += 1;
        }
    }
    fn retire(&mut self, _: &wgpu::Queue, _: bool) {
        self.release();
        self.settings = [0.; 4];
    }
    fn inventory<'a>(&'a self, out: &mut owners::Inventory<'a>) -> Result<(), String> {
        for (i, t) in self.fallback.textures.iter().enumerate() {
            out.texture(
                [
                    "spatial-fallback-color",
                    "spatial-fallback-depth",
                    "spatial-fallback-indirect",
                ][i],
                t,
                false,
            )?;
        }
        if let Some(t) = &self.targets {
            for (i, t) in t.textures.iter().enumerate() {
                out.texture(
                    ["spatial-direct-color", "spatial-depth", "spatial-indirect"][i],
                    t,
                    true,
                )?;
            }
        }
        out.counter("spatialLighting", &self.work)
    }
}
