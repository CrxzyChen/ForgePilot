//! Owns shadow state, projection, caster selection and the produced depth input.
use super::{
    DrawResources, MeshDraw,
    shadow_depth::{Caster, ShadowDepth},
};
use crate::shadow::ShadowSettings;

#[derive(Debug)]
struct Detail {
    size: u32,
    view: wgpu::TextureView,
    projection: super::depth_geometry::Projection,
}
const DETAIL_RESOLUTION: u32 = 1024;
#[derive(Debug)]
pub struct Shadows {
    detail: Option<Detail>,
    // The full desktop surface layout has a single sampled shadow slot.
    array_view: Option<wgpu::TextureView>,
    pub settings: Option<ShadowSettings>,
    pub(crate) range: Option<crate::shadow::ShadowRange>,
    contact_detail: bool,
    pub depth: ShadowDepth,
}
pub(super) struct Frame<'a> {
    projection: Option<([f32; 16], f32)>,
    casters: Vec<Caster<'a>>,
    detail_matrix: Option<[f32;16]>,
    detail_casters: Vec<Caster<'a>>,
    pub visibility: crate::visibility::Work,
    pub controller_submissions: u64,
}
impl Shadows {
    pub fn projection(
        &self,
        direction: [f32; 3],
        quality: crate::quality::Tier,
    ) -> Result<Option<([f32; 16], f32)>, String> {
        self.settings
            .map(|mut s| {
                if let Some(range) = self.range { s.radius = range.radius; }
                s.derive_at(direction, quality.shadow_limit())
            })
            .transpose()
    }
    pub fn new(device: &wgpu::Device, textures: &wgpu::BindGroupLayout, layered:bool) -> Result<Self, String> {
        let depth=ShadowDepth::new(device,textures,512)?;
        Ok(Self {
            detail: None,
            array_view:layered.then(||Self::array_view(&depth.texture)),
            settings: None,
            range: None,
            contact_detail: false,
            depth,
        })
    }
    pub(super) fn enable_detail(&mut self,device:&wgpu::Device)->Result<(),String>{
        self.contact_detail = true;
        self.prepare_detail(device, Some(DETAIL_RESOLUTION))
    }
    fn prepare_detail(&mut self, device: &wgpu::Device, resolution: Option<u32>) -> Result<(),String> {
        if self.detail.as_ref().map(|d| d.size) == resolution { return Ok(()); }
        self.detail = if let Some(size) = resolution {
            let view=if self.array_view.is_some() {ShadowDepth::layer_view(&self.depth.texture,1)}
                else {ShadowDepth::target(device,size)?.1};
            Some(Detail { size, view, projection: self.depth.raster.projection(device) })
        } else { None };
        Ok(())
    }
    pub(super) fn detail_view(&self) -> Option<&wgpu::TextureView> { self.detail.as_ref().map(|d| &d.view) }
    fn array_view(texture:&wgpu::Texture)->wgpu::TextureView {
        texture.create_view(&wgpu::TextureViewDescriptor {dimension:Some(wgpu::TextureViewDimension::D2Array),..Default::default()})
    }
    fn detail_matrix(&self,direction:[f32;3],wide:[f32;16],size:Option<u32>)->Result<Option<[f32;16]>,String>{
        let Some(size) = size else {return Ok(None)};
        let mut settings=self.settings.ok_or("SHADOW_DETAIL_MISSING_SETTINGS")?;
        // Preserve the near map's texel pitch. Share the wide depth interval
        // so tall or distant casters can shade nearby ground.
        if self.contact_detail { settings.radius=settings.radius.min(8.); }
        settings.resolution=size;
        let (mut matrix,_)=settings.derive_at(direction,size)?;
        for z in [2,6,10,14]{matrix[z]=wide[z];}
        Ok(Some(matrix))
    }
    pub(super) fn wide_entries<'a>(&'a self,out:&mut Vec<wgpu::BindGroupEntry<'a>>) {
        out.extend([
            wgpu::BindGroupEntry {binding:1,resource:self.depth.projection.matrix.as_entire_binding()},
            wgpu::BindGroupEntry {binding:2,resource:wgpu::BindingResource::TextureView(self.array_view.as_ref().unwrap_or(&self.depth.view))},
        ]);
    }
    pub(super) fn detail_entries<'a>(&'a self,binding:u32,out:&mut Vec<wgpu::BindGroupEntry<'a>>){
        let (projection,view)=self.detail.as_ref().map(|d|(&d.projection,&d.view))
            .unwrap_or((&self.depth.projection,&self.depth.view));
        out.extend([wgpu::BindGroupEntry{binding,resource:projection.matrix.as_entire_binding()},
                    wgpu::BindGroupEntry{binding:binding+1,resource:wgpu::BindingResource::TextureView(view)}]);
    }
    pub(super) fn prepare_casters<'a>(
        &mut self,
        device: &wgpu::Device,
        scene: crate::gpu_wgpu::drawing::Scene3DUniform,
        meshes: &[MeshDraw<'a>],
        draw: &DrawResources<'a>,
        quality: crate::quality::Tier,
        static_only: bool,
    ) -> Result<Frame<'a>, String> {
        let direction = [
            scene.light_direction[0],
            scene.light_direction[1],
            scene.light_direction[2],
        ];
        let projection = self.projection(direction, quality)?;
        let detail_size=if self.contact_detail {Some(DETAIL_RESOLUTION)} else {
            self.range.and(self.settings).map(|s|s.resolution.min(quality.shadow_limit()))
        };
        let mut frame = Frame {
            projection,
            casters: Vec::new(),
            detail_matrix: match projection { Some((matrix,_))=>self.detail_matrix(direction,matrix,detail_size)?,None=>None },
            detail_casters: Vec::new(),
            visibility: Default::default(),
            controller_submissions: 0,
        };
        if let Some((matrix, _)) = projection {
            // Each map sees a different light-space volume. Keep every triangle
            // crossing its planes, including off-camera casters.
            let cluster_view = |m: [f32; 16]| crate::gpu_wgpu::cluster_visibility::View::from_matrix(
                glam::Mat4::from_cols_array(&m), glam::Vec3::ZERO);
            let wide = static_only.then(|| cluster_view(matrix));
            let near = frame.detail_matrix.filter(|_| static_only).map(cluster_view);
            for &(mesh, index, imported, instance) in meshes {
                let part = imported.map(|model| &model.parts[index]);
                // Animated mobile casters use the same instance palette as the colour pass.
                let skin=part.and_then(|p|p.mobile_skin.as_deref()).filter(|_|self.depth.raster.supports_mobile_skin());
                if static_only && ((mesh.animation.is_some() && !self.depth.raster.supports_mobile_skin()) || instance.gpu.material_factors[0] < 0.
                    || part.is_some_and(|p| p.water.is_some())
                    || (instance.gpu.outline[0] < 0. && instance.gpu.outline[1] != 0.)) {
                    continue;
                }
                if mesh.sprite_surface.is_some()
                    || (mesh.material.is_none() && part.is_some_and(|p| p.alpha_blend))
                {
                    continue;
                }
                frame.visibility.shadow_candidates += 1;
                let cost = crate::render_timeline::sum_scope("shadow.visibility");
                let (visible, reused) = instance.visibility.mesh(
                    true,
                    mesh,
                    part,
                    glam::Mat4::from_cols_array(&matrix),
                    0.,
                )?;
                drop(cost);
                frame.visibility.shadow_cache_hits += u64::from(reused);
                if !visible {
                    frame.visibility.shadow_culled += 1;
                    continue;
                }
                let _binding = crate::render_timeline::sum_scope("shadow.binding");
                let texture = mesh
                    .texture_cache_key
                    .as_ref()
                    .and_then(|key| draw.resources.gpu.texture_cache.get(key))
                    .or_else(|| {
                        part.and_then(|p| p.texture)
                            .and_then(|index| imported.map(|m| &m.textures[index].texture))
                    })
                    .unwrap_or(draw.white_texture);
                let caster=Caster {
                    first: 0,
                    indices: part.filter(|_| mesh.animation.is_none()).and_then(|p| p.geometry.index_slice()),
                    skin: skin,
                    prepared_instance: Some(&instance.buffer),
                    vertices: part
                        .map_or_else(|| draw.mesh_vertex_buffer.slice(..), |p| p.geometry.slice()),
                    count: part.map_or(draw.mesh_vertex_count, |p| p.vertex_count),
                    material: &texture.bind_group,
                    instance: instance.gpu,
                    double_sided: mesh
                        .material
                        .as_ref()
                        .map_or_else(|| part.is_some_and(|p| p.double_sided), |m| m.double_sided),
                };
                let clusters = part.filter(|_| static_only && mesh.animation.is_none())
                    .and_then(|p| p.geometry.clusters.as_deref());
                let append = |rows: &mut Vec<Caster<'a>>, view: Option<&crate::gpu_wgpu::cluster_visibility::View>| {
                    if let (Some(view),Some(clusters)) = (view,clusters)
                        && view.ranges(clusters, instance.gpu, 0., |r| rows.push(Caster {
                            first: r.start, count: r.end-r.start, ..caster.clone()
                        })) { return; }
                    rows.push(caster.clone());
                };
                if let Some(matrix)=frame.detail_matrix {
                    frame.visibility.shadow_candidates+=1;
                    if crate::visibility::mesh_visible(mesh,part,glam::Mat4::from_cols_array(&matrix),0.)? {
                        append(&mut frame.detail_casters,near.as_ref());
                    } else { frame.visibility.shadow_culled+=1; }
                }
                append(&mut frame.casters,wide.as_ref());
                if mesh.animation.as_ref().is_some_and(|a| {
                    a.binding.schema_version()
                        == Some(crate::native_controller_presentation::BINDING)
                }) {
                    frame.controller_submissions += 1;
                }
            }
            // Validate all caster demand before replacing the resource identity.
            let resolution = self
                .settings
                .unwrap()
                .resolution
                .min(quality.shadow_limit());
            let layers=if self.array_view.is_some() && detail_size.is_some(){2}else{1};
            let old=self.depth.texture.clone();
            self.depth.resize_layers(device,resolution,layers)?;
            if self.array_view.is_some() && old!=self.depth.texture {
                self.array_view=Some(Self::array_view(&self.depth.texture));
                self.detail=None;
            }
            self.prepare_detail(device, detail_size)?;
        }
        frame.visibility.shadow_submissions = (frame.casters.len()+frame.detail_casters.len()) as u64;
        Ok(frame)
    }
    pub(super) fn encode(
        &self,
        frame: &Frame<'_>,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        sample: Option<&crate::renderer_gpu_diagnostics::Sample>,
        mut trace: Option<&mut crate::frame_upload_events::Capture>,
    ) -> Result<(), String> {
        let _scope = crate::render_timeline::scope("shadow.encode-upload");
        let settings = if let Some((matrix, bias)) = frame.projection {
            self.depth.render_upload_observed(
                device,
                queue,
                encoder,
                matrix,
                &frame.casters,
                sample.and_then(|s| s.shadow_writes()),
                trace.as_deref_mut(),
            )?;
            let fade = self.range.map_or(0., |r| (r.fade / r.radius) as f32);
            [1., bias, 1. / self.depth.texture.width() as f32, fade]
        } else {
            [0f32; 4]
        };
        if let Some(detail)=&self.detail {
            if let Some(matrix)=frame.detail_matrix {
                self.depth.raster.encode(device,queue,encoder,&detail.projection,&detail.view,matrix,&frame.detail_casters,None,trace.as_deref_mut())?;
            }
            let detail_settings=[settings[0],settings[1],1./detail.size as f32,0.];
            queue.write_buffer(&detail.projection.matrix,64,bytemuck::cast_slice(&detail_settings));
        }
        queue.write_buffer(
            &self.depth.projection.matrix,
            64,
            bytemuck::cast_slice(&settings),
        );
        if let Some(trace) = trace {
            trace.buffer("shadow-settings", 16, false);
        }
        Ok(())
    }
}

pub(super) fn layout_entries() -> [wgpu::BindGroupLayoutEntry; 2] {
    [
        wgpu::BindGroupLayoutEntry {
            binding: 1,
            visibility: wgpu::ShaderStages::FRAGMENT,
            ty: wgpu::BindingType::Buffer {
                ty: wgpu::BufferBindingType::Uniform,
                has_dynamic_offset: false,
                min_binding_size: None,
            },
            count: None,
        },
        wgpu::BindGroupLayoutEntry {
            binding: 2,
            visibility: wgpu::ShaderStages::FRAGMENT,
            ty: wgpu::BindingType::Texture {
                sample_type: wgpu::TextureSampleType::Depth,
                view_dimension: wgpu::TextureViewDimension::D2,
                multisampled: false,
            },
            count: None,
        },
    ]
}
pub(super) fn detail_layout_entries(binding:u32) -> [wgpu::BindGroupLayoutEntry;2] {
    let mut entries=layout_entries();
    entries[0].binding=binding;
    entries[1].binding=binding+1;
    entries
}
pub(super) const DESKTOP_RECEIVER: &str = concat!(
    "alias ShadowTexture=texture_depth_2d_array;\nfn shadow_texel(m:ShadowTexture, p:vec2<i32>, layer:i32)->f32{return textureLoad(m,p,layer,0);}\n",
    include_str!("../../shadow-edge.wgsl"), "\n", include_str!("../../shadow-receiver.wgsl"),
    "\n@group(0) @binding(23) var<uniform> detail_shadow:ShadowReceiver;\n",
    "fn near_shadow_visibility(w:vec3<f32>)->f32{return sample_shadow_layer(detail_shadow,shadow_depth,w,1);}\n",
    include_str!("shadow-cascade.wgsl"));
impl super::bindings::Source for Shadows {
    fn identity(&self) -> (&'static str, super::bindings::Revision) {
        (
            "shadow",
            super::bindings::Revision::ShadowMaps(self.depth.texture.clone(),self.detail_view().cloned()),
        )
    }
    fn entries<'a>(&'a self, _: &str, out: &mut Vec<wgpu::BindGroupEntry<'a>>) {
        self.wide_entries(out);
        let near=self.detail.as_ref().map_or(&self.depth.projection,|d|&d.projection);
        out.push(wgpu::BindGroupEntry{binding:23,resource:near.matrix.as_entire_binding()});
    }
    fn reads(&self, _: super::bindings::Usage) -> &'static [&'static str] {
        &["shadow"]
    }
}
struct Commands<'a> {
    owner: &'a Shadows,
    frame: Frame<'a>,
}
impl super::frame::Producer for Commands<'_> {
    fn encode(&self, c: &mut super::frame::Commands<'_>) -> Result<(), String> {
        self.owner.encode(
            &self.frame,
            c.device,
            c.queue,
            c.encoder,
            c.sample,
            c.trace.as_deref_mut(),
        )?;
        c.visibility.shadow_candidates += self.frame.visibility.shadow_candidates;
        c.visibility.shadow_cache_hits += self.frame.visibility.shadow_cache_hits;
        c.visibility.shadow_culled += self.frame.visibility.shadow_culled;
        c.visibility.shadow_submissions += self.frame.visibility.shadow_submissions;
        c.controllers.shadow_submissions += self.frame.controller_submissions;
        Ok(())
    }
}
impl super::owners::Owner for Shadows {
    fn layouts<'a>(&'a self, out: &mut super::owners::Layouts<'a>) -> Result<(), String> {
        let mut entries=layout_entries();
        if let wgpu::BindingType::Texture{view_dimension,..}=&mut entries[1].ty {*view_dimension=wgpu::TextureViewDimension::D2Array;}
        out.scene.extend(entries);
        out.scene.push(detail_layout_entries(23)[0]);
        Ok(())
    }
    fn prepare<'a>(
        &'a mut self,
        input: &super::owners::Input<'_, 'a>,
        draft: &mut super::frame::Draft<'a>,
    ) -> Result<(), String> {
        let frame = self.prepare_casters(
            input.device,
            input.scene,
            input.meshes,
            input.draw,
            input.quality,
            false,
        )?;
        draft.source(self)?;
        draft.nodes.push(super::frame::Node::Producer {
            access: super::plan::Access {
                reads: vec![],
                writes: vec!["shadow"],
            },
            commands: Box::new(Commands { owner: self, frame }),
        });
        Ok(())
    }
    fn retire(&mut self, queue: &wgpu::Queue, device_alive: bool) {
        self.settings = None;
        self.range = None;
        self.detail = None;
        if device_alive {
            queue.write_buffer(
                &self.depth.projection.matrix,
                64,
                bytemuck::cast_slice(&[0f32; 4]),
            );
        }
    }
    fn inventory<'a>(&'a self, out: &mut super::owners::Inventory<'a>) -> Result<(), String> {
        out.texture("shadow-depth", &self.depth.texture, false)
    }
}
