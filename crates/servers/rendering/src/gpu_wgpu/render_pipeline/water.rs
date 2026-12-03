//! Pipeline-owned planar scene captures. Reuses prepared meshes; never reads a world.
use super::MeshDraw;
use super::{bindings, frame, plan::Access};
use crate::gpu_wgpu::drawing::Scene3DUniform;
use glam::{Mat4, Vec3};
use wgpu::util::DeviceExt;
#[path = "water_spray.rs"]
mod spray;

const TARGET_ROLES: [&str; 8] = [
    "water-target-0",
    "water-target-1",
    "water-target-2",
    "water-target-3",
    "water-target-4",
    "water-target-5",
    "water-target-6",
    "water-target-7",
];

#[repr(C)]
#[derive(Clone, Copy, Default, bytemuck::Pod, bytemuck::Zeroable)]
struct Optics {
    inverse_view_projection: [[f32; 4]; 4],
    reflection_view_projection: [[f32; 4]; 4],
    // plane Y, capture enabled, reflection clip enabled, obstacle count
    plane: [f32; 4],
    obstacles: [crate::waterline::Obstacle; 12],
    surfaces: [spray::Surface; 12],
}
#[derive(Debug)]
pub(super) struct Targets {
    pub textures: [wgpu::Texture; 4],
    pub views: [wgpu::TextureView; 4],
}
impl Targets {
    fn new(device: &wgpu::Device, width: u32, height: u32, format: wgpu::TextureFormat) -> Self {
        let textures = std::array::from_fn(|i| {
            device.create_texture(&wgpu::TextureDescriptor {
                label: Some(
                    [
                        "water-scene-color",
                        "water-scene-depth",
                        "water-mirror-color",
                        "water-mirror-depth",
                    ][i],
                ),
                size: wgpu::Extent3d {
                    width,
                    height,
                    depth_or_array_layers: 1,
                },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format: if i % 2 == 0 {
                    format
                } else {
                    wgpu::TextureFormat::Depth32Float
                },
                usage: wgpu::TextureUsages::RENDER_ATTACHMENT
                    | wgpu::TextureUsages::TEXTURE_BINDING,
                view_formats: &[],
            })
        });
        let views = std::array::from_fn(|i| textures[i].create_view(&Default::default()));
        Self { textures, views }
    }
}
pub(super) fn layout_entries() -> impl Iterator<Item = wgpu::BindGroupLayoutEntry> {
    std::array::from_fn::<_, 5, _>(|i| wgpu::BindGroupLayoutEntry {
        binding: 4 + i as u32,
        visibility: if i == 0 {
            wgpu::ShaderStages::VERTEX_FRAGMENT
        } else {
            wgpu::ShaderStages::FRAGMENT
        },
        count: None,
        ty: match i {
            0 => wgpu::BindingType::Buffer {
                ty: wgpu::BufferBindingType::Uniform,
                has_dynamic_offset: false,
                min_binding_size: None,
            },
            4 => wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
            _ => wgpu::BindingType::Texture {
                sample_type: if i == 2 {
                    wgpu::TextureSampleType::Depth
                } else {
                    wgpu::TextureSampleType::Float { filterable: true }
                },
                view_dimension: wgpu::TextureViewDimension::D2,
                multisampled: false,
            },
        },
    })
    .into_iter()
    .chain([super::water_interaction::layout_entry()])
}
#[derive(Debug)]
pub(super) struct Captures {
    spray_pipeline: Option<wgpu::RenderPipeline>,
    spray_sections: u32,
    targets: Option<Targets>,
    interactions: super::water_interaction::Interactions,
    fallback: Targets,
    sampler: wgpu::Sampler,
    optics: wgpu::Buffer,
    refraction_optics: wgpu::Buffer,
    reflection_optics: wgpu::Buffer,
    reflection_scene: wgpu::Buffer,
    generation: u64,
    pub reflected_scene: Scene3DUniform,
}
fn buffer<T: bytemuck::Pod>(device: &wgpu::Device, label: &str, value: &T) -> wgpu::Buffer {
    device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
        label: Some(label),
        contents: bytemuck::bytes_of(value),
        usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
    })
}
impl Captures {
    pub fn prepare_frame(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        config: &wgpu::SurfaceConfiguration,
        scene: Scene3DUniform,
        meshes: &[MeshDraw<'_>],
        quality: crate::quality::Tier,
    ) -> Result<bool, String> {
        let mut plane: Option<f32> = None;
        let mut displaced = false;
        for &(mesh, index, imported, _) in meshes {
            if mesh.material.is_none()
                && let Some(water) = imported.and_then(|m| m.parts[index].water.as_ref())
                && let Some(y) = world_plane(water, Mat4::from_cols_array_2d(&mesh.gpu.model))?
            {
                if plane.is_some_and(|previous| (previous - y).abs() > 0.001) {
                    return Err("WATER_MULTIPLE_PLANES_UNSUPPORTED".into());
                }
                plane = Some(y);
                displaced |= water.version >= 3;
            }
        }
        self.interactions.validate_plane(plane)?;
        let mut optics = Optics::default();
        self.spray_sections = 0;
        if !displaced {
            self.spray_pipeline = None;
        }
        if let Some(y) = plane.filter(|_| displaced) {
            let mut distances = [f32::INFINITY; 12];
            let mut count = 0usize;
            for &(mesh, index, imported, _) in meshes {
                if mesh.animation.is_some() || mesh.sprite_surface.is_some() {
                    continue;
                }
                let Some(part) = imported.map(|m| &m.parts[index]) else {
                    continue;
                };
                if part.animated_bounds.is_some() {
                    continue;
                }
                let Some(section) = &part.waterline else {
                    continue;
                };
                let Some(row) = section.obstacle(Mat4::from_cols_array_2d(&mesh.gpu.model), y)
                else {
                    continue;
                };
                let distance = (row.center[0] - scene.camera_position[0]).powi(2)
                    + (row.center[1] - scene.camera_position[2]).powi(2);
                let slot = if count < distances.len() {
                    count += 1;
                    count - 1
                } else {
                    let far = (0..count)
                        .max_by(|&a, &b| distances[a].total_cmp(&distances[b]))
                        .unwrap();
                    if distance >= distances[far] {
                        continue;
                    }
                    far
                };
                distances[slot] = distance;
                optics.obstacles[slot] = row;
            }
            optics.plane[3] = count as f32;
            if count > 0 {
                for &(mesh, index, imported, _) in meshes {
                    let Some(part) = imported.map(|m| &m.parts[index]) else {
                        continue;
                    };
                    if mesh.material.is_some() {
                        continue;
                    }
                    let Some(water) = part.water.as_ref().filter(|w| {
                        w.version >= 3
                            && w.foam_strength > 0.
                            && w.wave_strength > 0.
                            && w.wave_speed > 0.
                    }) else {
                        continue;
                    };
                    let model = Mat4::from_cols_array_2d(&mesh.gpu.model);
                    if model.y_axis.y <= 0. {
                        continue;
                    }
                    let source = spray::Surface::new(water, model, y, part.static_bounds);
                    for i in 0..count {
                        if !optics.surfaces[i].active() && source.covers(optics.obstacles[i].center)
                        {
                            optics.surfaces[i] = source;
                            self.spray_sections = self.spray_sections.max(i as u32 + 1);
                        }
                    }
                }
            }
        }
        self.prepare_optics(device, queue, config, plane, scene, quality, optics)
    }
    pub fn select_draws<'a>(&self, meshes: &[MeshDraw<'a>]) -> Vec<MeshDraw<'a>> {
        if self.targets.is_none() {
            return Vec::new();
        }
        meshes
            .iter()
            .copied()
            .filter(|(mesh, index, imported, _)| {
                let part = imported.map(|m| &m.parts[*index]);
                !(mesh.material.is_none()
                    && part.is_some_and(|p| p.alpha_blend || p.water.is_some()))
            })
            .collect()
    }

    pub fn new(device: &wgpu::Device, format: wgpu::TextureFormat) -> Self {
        let fallback = Targets::new(device, 1, 1, format);
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("water-scene-clamp"),
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            ..Default::default()
        });
        let reflected_scene = crate::gpu_wgpu::drawing::default_scene3d_uniform();
        Self {
            spray_pipeline: None,
            spray_sections: 0,
            targets: None,
            interactions: super::water_interaction::Interactions::new(device),
            fallback,
            sampler,
            optics: buffer(device, "water-main-optics", &Optics::default()),
            refraction_optics: buffer(device, "water-refraction-optics", &Optics::default()),
            reflection_optics: buffer(device, "water-reflection-optics", &Optics::default()),
            reflection_scene: buffer(device, "water-reflection-scene", &reflected_scene),
            reflected_scene,
            generation: 0,
        }
    }
    #[cfg(test)]
    pub fn prepare(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        config: &wgpu::SurfaceConfiguration,
        plane: Option<f32>,
        scene: Scene3DUniform,
        quality: crate::quality::Tier,
    ) -> Result<bool, String> {
        self.prepare_optics(
            device,
            queue,
            config,
            plane,
            scene,
            quality,
            Optics::default(),
        )
    }
    fn prepare_optics(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        config: &wgpu::SurfaceConfiguration,
        plane: Option<f32>,
        scene: Scene3DUniform,
        quality: crate::quality::Tier,
        mut optics: Optics,
    ) -> Result<bool, String> {
        let desired = plane.map(|_| {
            (
                quality.capture_extent(config.width).max(1),
                quality.capture_extent(config.height).max(1),
            )
        });
        let current = self
            .targets
            .as_ref()
            .map(|t| (t.textures[0].width(), t.textures[0].height()));
        let changed = desired != current;
        if changed {
            self.generation += 1;
            self.targets = desired.map(|(w, h)| Targets::new(device, w, h, super::SCENE_FORMAT));
        }
        if let Some(y) = plane {
            let vp = Mat4::from_cols_array_2d(&scene.view_projection);
            let inverse = vp.inverse();
            if !inverse.is_finite() {
                return Err("WATER_CAMERA_MATRIX_INVALID".into());
            }
            let mirror = Mat4::from_translation(Vec3::new(0., 2. * y, 0.))
                * Mat4::from_scale(Vec3::new(1., -1., 1.));
            self.reflected_scene = scene;
            self.reflected_scene.view_projection = (vp * mirror).to_cols_array_2d();
            self.reflected_scene.camera_position[1] = 2. * y - scene.camera_position[1];
            optics = Optics {
                inverse_view_projection: inverse.to_cols_array_2d(),
                reflection_view_projection: self.reflected_scene.view_projection,
                plane: [y, 1., 0., optics.plane[3]],
                ..optics
            };
            queue.write_buffer(
                &self.reflection_scene,
                0,
                bytemuck::bytes_of(&self.reflected_scene),
            );
            let clip = Optics {
                plane: [y, 0., 1., 0.],
                ..optics
            };
            queue.write_buffer(&self.reflection_optics, 0, bytemuck::bytes_of(&clip));
        }
        if changed || plane.is_some() {
            queue.write_buffer(&self.optics, 0, bytemuck::bytes_of(&optics));
        }
        Ok(changed)
    }
}

pub(super) fn world_plane(
    water: &crate::material::water::Water,
    model: Mat4,
) -> Result<Option<f32>, String> {
    if water.version < 2 {
        return Ok(None);
    }
    let normal = model
        .inverse()
        .transpose()
        .transform_vector3(Vec3::Y)
        .normalize();
    if !normal.is_finite() || normal.y.abs() < 0.99999 {
        return Err("WATER_HORIZONTAL_PLANE_REQUIRED".into());
    }
    Ok(Some(
        model
            .transform_point3(Vec3::new(0., water.surface_y.unwrap(), 0.))
            .y,
    ))
}

#[cfg(test)]
mod tests {
    use super::world_plane;
    use glam::{Mat4, Vec3};
    #[test]
    fn plane_is_asset_root_transformed_and_tilts_reject() {
        let w=crate::material::water::Water::parse(&serde_json::json!({"version":2,"skyTexture":{"index":0},"waveScale":4,"waveSpeed":1,"waveStrength":0.2,"shoreNormal":[0,1],"shoreOffset":0,"foamWidth":4,"foamStrength":1,"deepColor":[0,0.1,0.2],"shallowColor":[0,0.2,0.3],"reflectionStrength":1,"surfaceY":2,"refractionStrength":1,"absorptionDistance":8,"sceneReflectionStrength":1})).unwrap();
        assert_eq!(
            world_plane(&w, Mat4::from_translation(Vec3::new(0., 3., 0.))).unwrap(),
            Some(5.)
        );
        assert!(world_plane(&w, Mat4::from_rotation_z(0.2)).is_err());
    }
}

impl bindings::Source for Captures {
    fn identity(&self) -> (&'static str, super::bindings::Revision) {
        ("water", super::bindings::Revision::Serial(self.generation))
    }
    fn views<'a>(&'a self, out: &mut Vec<bindings::View<'a>>) {
        out.extend([
            bindings::View {
                id: "water-refraction",
                camera: None,
            },
            bindings::View {
                id: "water-reflection",
                camera: Some(&self.reflection_scene),
            },
        ]);
    }
    fn entries<'a>(&'a self, view: &str, out: &mut Vec<wgpu::BindGroupEntry<'a>>) {
        let (optics, targets) = match view {
            "water-refraction" => (&self.refraction_optics, &self.fallback),
            "water-reflection" => (&self.reflection_optics, &self.fallback),
            "main" => (
                &self.optics,
                self.targets.as_ref().unwrap_or(&self.fallback),
            ),
            _ => (&self.refraction_optics, &self.fallback),
        };
        out.extend([
            wgpu::BindGroupEntry {
                binding: 4,
                resource: optics.as_entire_binding(),
            },
            wgpu::BindGroupEntry {
                binding: 5,
                resource: wgpu::BindingResource::TextureView(&targets.views[0]),
            },
            wgpu::BindGroupEntry {
                binding: 6,
                resource: wgpu::BindingResource::TextureView(&targets.views[1]),
            },
            wgpu::BindGroupEntry {
                binding: 7,
                resource: wgpu::BindingResource::TextureView(&targets.views[2]),
            },
            wgpu::BindGroupEntry {
                binding: 8,
                resource: wgpu::BindingResource::Sampler(&self.sampler),
            },
            wgpu::BindGroupEntry {
                binding: 14,
                resource: self.interactions.buffer.as_entire_binding(),
            },
        ]);
    }
    fn reads(&self, usage: bindings::Usage) -> &'static [&'static str] {
        if usage == bindings::Usage::Opaque && self.targets.is_some() {
            &[
                "water.refraction.color",
                "water.refraction.depth",
                "water.reflection.color",
            ]
        } else {
            &[]
        }
    }
}

impl super::owners::Owner for Captures {
    fn layouts<'a>(&'a self, out: &mut super::owners::Layouts<'a>) -> Result<(), String> {
        out.scene.extend(layout_entries());
        Ok(())
    }
    fn prepare<'a>(
        &'a mut self,
        input: &super::owners::Input<'_, 'a>,
        draft: &mut frame::Draft<'a>,
    ) -> Result<(), String> {
        self.prepare_frame(
            input.device,
            input.queue,
            input.config,
            input.scene,
            input.meshes,
            input.quality,
        )?;
        if self.spray_sections > 0 && self.spray_pipeline.is_none() {
            self.spray_pipeline = Some(spray::pipeline(input.device, input.scene_layout));
        }
        draft.source(self)?;
        if self.spray_sections > 0
            && let Some(pipeline) = &self.spray_pipeline
        {
            draft.transparent_instances.push(frame::SceneInstances {
                pipeline,
                instances: self.spray_sections * spray::SLOTS,
            });
        }
        if let Some(t) = &self.targets {
            let draws: std::rc::Rc<[MeshDraw<'a>]> = self.select_draws(input.meshes).into();
            for (index, (name, view, matrix, writes)) in [
                (
                    "water-refraction",
                    "water-refraction",
                    input.scene.view_projection,
                    vec!["water.refraction.color", "water.refraction.depth"],
                ),
                (
                    "water-planar-reflection",
                    "water-reflection",
                    self.reflected_scene.view_projection,
                    vec!["water.reflection.color", "water.reflection.depth"],
                ),
            ]
            .into_iter()
            .enumerate()
            {
                draft.nodes.push(frame::Node::Color(frame::Color {
                    label: name,
                    access: Access {
                        reads: vec![],
                        writes,
                    },
                    color: frame::Attachment::View(&t.views[index * 2]),
                    depth: frame::Attachment::View(&t.views[index * 2 + 1]),
                    resolve: None,
                    load: false,
                    read_only_depth: false,
                    clear: Some(wgpu::Color::TRANSPARENT),
                    samples: 1,
                    scene: frame::Scene::Request(view, Some(bindings::Usage::Capture)),
                    depth_binding: None,
                    matrix,
                    draws: frame::Draws::Meshes(draws.clone()),
                    fullscreen: None,
                    sample_boundary: None,
                }));
            }
        }
        Ok(())
    }
    fn configure(
        &mut self,
        queue: &wgpu::Queue,
        snapshot: Option<&dyn crate::draw_source::DrawSource>,
    ) -> Result<(), String> {
        self.interactions.configure(queue, snapshot)
    }
    fn retire(&mut self, queue: &wgpu::Queue, device_alive: bool) {
        self.interactions.retire(queue, device_alive);
        self.spray_pipeline = None;
        self.spray_sections = 0;
        self.targets = None;
        self.generation += 1;
    }
    fn inventory<'a>(&'a self, out: &mut super::owners::Inventory<'a>) -> Result<(), String> {
        for (i, texture) in self
            .fallback
            .textures
            .iter()
            .chain(self.targets.iter().flat_map(|t| t.textures.iter()))
            .enumerate()
        {
            out.texture(TARGET_ROLES[i], texture, i >= 4)?;
        }
        Ok(())
    }
}
#[cfg(test)]
impl Captures {
    pub(super) fn test_state(&self) -> (u64, usize, bool) {
        (
            self.interactions.uploads,
            self.interactions.active(),
            self.targets.is_some(),
        )
    }
}
