//! Opaque forward lighting into the same multisampled color/depth surface as the HUD.
use super::{DrawResources, OrderedDraw, mobile_skin, pass_bindings::Bindings};
use crate::{
    draw_types::{GpuMesh3D, Vertex3D},
    visual::draw::RenderItem,
};
use glam::Mat4;
use std::mem::{offset_of, size_of};

#[derive(Debug)]
pub(crate) struct Pipeline {
    cluster_view: super::super::cluster_visibility::View,
    variants: [[wgpu::RenderPipeline; 2]; 2],
    solid_variants: [[wgpu::RenderPipeline; 2]; 2],
    projected_variants: [[wgpu::RenderPipeline; 2]; 2],
    covered_variants: [[wgpu::RenderPipeline; 2]; 2],
    covered_projected_variants: [[wgpu::RenderPipeline; 2]; 2],
    skin_variants: Option<[[wgpu::RenderPipeline; 2]; 2]>,
    pub(crate) skin_layout: Option<wgpu::BindGroupLayout>,
    shadow_sampler: Option<wgpu::Sampler>,
    pub(in crate::gpu_wgpu) environment: Option<super::mobile_environment::Environment>,
    scene: wgpu::BindGroup,
    scene_layout: wgpu::BindGroupLayout,
    camera_buffer: wgpu::Buffer,
    pub(crate) shadows: Option<super::shadow::Shadows>,
    pub(crate) quality: crate::quality::Tier,
    sky_buffer: wgpu::Buffer,
    sky_cells: Option<wgpu::TextureView>,
    trail_buffer: wgpu::Buffer,
    clock: super::surface_clock::SurfaceClock,
    trail: super::foliage_trail::Trail,
    last_trail: super::foliage_trail::Rows,
    climate: Option<super::mobile_climate::Climate>,
    pub(crate) ray_scene: Option<super::super::ray_scene::Scene>,
    ray_sea: Option<[[wgpu::RenderPipeline; 2]; 2]>,
    sea_variants: Option<[[wgpu::RenderPipeline; 2]; 2]>,
}

impl Pipeline {
    pub fn new(
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        format: wgpu::TextureFormat,
        scene_buffer: &wgpu::Buffer,
        texture_layout: &wgpu::BindGroupLayout,
        skinning: bool,
        weather: bool,
        static_shadows: bool,
        animated_shadows: bool,
        environment_fallback: Option<&wgpu::TextureView>,
        material_layout: &wgpu::BindGroupLayout,
    ) -> Result<Self,String> {
        let sky_buffer = super::mobile_climate::uniform(device, "mobile sky and wind");
        use wgpu::util::DeviceExt;
        let last_trail = [[0f32;4];18];
        let trail_buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label:Some("meadow leg sweeps"), contents:bytemuck::cast_slice(&last_trail), usage:wgpu::BufferUsages::UNIFORM|wgpu::BufferUsages::COPY_DST
        });
        let uniform_entry = |binding| wgpu::BindGroupLayoutEntry {
            binding, visibility: wgpu::ShaderStages::VERTEX_FRAGMENT,
            ty: wgpu::BindingType::Buffer { ty: wgpu::BufferBindingType::Uniform, has_dynamic_offset: false, min_binding_size: None },
            count: None,
        };
        let mut entries=vec![uniform_entry(0),uniform_entry(3),uniform_entry(4)];
        let environment=environment_fallback.map(|view|super::mobile_environment::Environment::new(device,view));
        if environment.is_some(){entries.extend(super::mobile_environment::Environment::layout());}
        let sky_cells=weather.then(|| super::mobile_climate::sky_cells(device,queue));
        if sky_cells.is_some() {
            entries.push(wgpu::BindGroupLayoutEntry {binding:8,visibility:wgpu::ShaderStages::FRAGMENT,
                ty:wgpu::BindingType::Texture {sample_type:wgpu::TextureSampleType::Float {filterable:false},
                    view_dimension:wgpu::TextureViewDimension::D2,multisampled:false},count:None});
        }
        let mut shadows=static_shadows.then(||super::shadow::Shadows::new(device,texture_layout,false)).transpose()?;
        if static_shadows {
            entries.extend(super::shadow::layout_entries());
            entries.extend(super::shadow::detail_layout_entries(6));
        }
        let gles = device.adapter_info().backend == wgpu::Backend::Gl;
        let shadow_sampler=(static_shadows && (gles || animated_shadows)).then(|| {
            entries.push(wgpu::BindGroupLayoutEntry{binding:5,visibility:wgpu::ShaderStages::FRAGMENT,
                ty:wgpu::BindingType::Sampler(if gles {wgpu::SamplerBindingType::Comparison} else {wgpu::SamplerBindingType::NonFiltering}),count:None});
            device.create_sampler(&wgpu::SamplerDescriptor{label:Some("mobile shadow depth"),
                compare:gles.then_some(wgpu::CompareFunction::LessEqual),min_filter:wgpu::FilterMode::Nearest,
                mag_filter:wgpu::FilterMode::Nearest,..Default::default()})
        });
        if animated_shadows {
            let sun=shadows.as_mut().ok_or("RENDER_MOBILE3D_SHADOW_UNSUPPORTED")?;
            sun.enable_detail(device)?;
        }
        let layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("mobile forward camera and sunlight"),
            entries: &entries,
        });
        let scene=Self::scene_group(device,&layout,scene_buffer,&sky_buffer,&trail_buffer,shadows.as_ref(),shadow_sampler.as_ref(),sky_cells.as_ref(),environment.as_ref());
        let receiver=if static_shadows && gles {include_str!("mobile-shadow-gles.wgsl")} else if static_shadows {
            concat!("alias ShadowTexture=texture_depth_2d;\nfn shadow_texel(m:ShadowTexture, p:vec2<i32>, layer:i32)->f32{return textureLoad(m,p,0);}\n",include_str!("../../shadow-receiver.wgsl"))
        } else {"fn shadow_visibility(world:vec3<f32>)->f32{return 1.;}"};
        let surface_shadow=if animated_shadows && !gles { include_str!("mobile-shadow-detail-vulkan.wgsl") } else if animated_shadows {include_str!("mobile-shadow-detail.wgsl")} else if static_shadows {
            concat!("@group(0) @binding(6) var<uniform> detail_shadow:ShadowReceiver;\n",
                "@group(0) @binding(7) var detail_depth:texture_depth_2d;\n",
                "fn near_shadow_visibility(w:vec3<f32>)->f32{return filtered_shadow(detail_shadow,detail_depth,w);}\n",
                include_str!("shadow-cascade.wgsl"),"\nfn surface_shadow_visibility(w:vec3<f32>, receives:bool)->f32{return layered_shadow_visibility(w);}")
        } else {
            "fn surface_shadow_visibility(w:vec3<f32>, receives:bool)->f32{return shadow_visibility(w);}"
        };
        let foliage=if static_shadows {"const FILTER_MEADOW=true;"} else {"const FILTER_MEADOW=false;"};
        let skin_layout = skinning.then(|| mobile_skin::bind_layout(device));
        if animated_shadows {
            let sun=shadows.as_mut().ok_or("RENDER_MOBILE3D_SHADOW_UNSUPPORTED")?;
            let layout=skin_layout.as_ref().ok_or("RENDER_MOBILE3D_SKIN_BINDING_MISSING")?;
            sun.depth.raster.enable_mobile_skin(device,texture_layout,layout);
        }
        let environment_source=if environment.is_some(){concat!("const MOBILE_ENVIRONMENT=true;\n",include_str!("mobile-environment.wgsl"))} else {
            "const MOBILE_ENVIRONMENT=false; fn mobile_environment_light(b:vec3<f32>,n:vec3<f32>,v:vec3<f32>,m:f32,r:f32)->vec3<f32>{return vec3<f32>(0.);}"
        };
        let mesh_source = [environment_source,super::mobile_climate::MESH_SKY,include_str!("../../shadow-edge.wgsl"),receiver,surface_shadow,foliage,concat!(
                    include_str!("../../scene-uniform.wgsl"),
                    "\n",
                    include_str!("../../mesh-distance.wgsl"),
                    include_str!("../../blade-wind.wgsl"),
                    "\n",
                    include_str!("../../direct-pbr.wgsl"),
                    "\n",
                    include_str!("mobile-skin-pose.wgsl"),
                    include_str!("mobile-forward.wgsl")
                )].join("\n");
        let mesh_modules=std::array::from_fn::<_,4,_>(|i|{
            let projected=i&1!=0; let covered=i&2!=0;
            let defines=format!("const PROJECTED_ALBEDO_UNUSED:bool={projected};\nconst FULL_COVERAGE:bool={covered};\n");
            device.create_shader_module(wgpu::ShaderModuleDescriptor{
                label:Some("mobile forward mesh"),
                source:wgpu::ShaderSource::Wgsl((defines+&mesh_source).into()),
            })
        });
        let mut instance = wgpu::vertex_attr_array![3=>Float32x4,4=>Float32x4,5=>Float32x4,6=>Float32x4,7=>Float32x4,8=>Float32x3,13=>Float32x4,14=>Float32x3];
        instance[7].offset = offset_of!(GpuMesh3D, emissive) as u64;
        instance[6].offset = offset_of!(GpuMesh3D, outline) as u64;
        instance[5].offset = offset_of!(GpuMesh3D, material_factors) as u64;
        let base_buffers = [
            Some(wgpu::VertexBufferLayout {
                array_stride: size_of::<Vertex3D>() as u64,
                step_mode: wgpu::VertexStepMode::Vertex,
                attributes: &wgpu::vertex_attr_array![0=>Float32x3,1=>Float32x3,2=>Float32x2],
            }),
            Some(wgpu::VertexBufferLayout {
                array_stride: size_of::<GpuMesh3D>() as u64,
                step_mode: wgpu::VertexStepMode::Instance,
                attributes: &instance,
            }),
        ];
        let sea_shader = weather.then(|| device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("mobile wind sea"), source: wgpu::ShaderSource::Wgsl(super::mobile_climate::SEA.into()),
        }));
        let ray_scene = (weather && device.features().contains(wgpu::Features::EXPERIMENTAL_RAY_QUERY))
            .then(||super::super::ray_scene::Scene::new(device));
        let ray_shader=ray_scene.as_ref().map(|_|device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("single bounce hardware water reflection"),
            source:wgpu::ShaderSource::Wgsl(format!("enable wgpu_ray_query;\n{}\n{}",super::mobile_climate::SEA_COMMON,include_str!("ray-reflection.wgsl")).into())
        }));
        let make = |skin: Option<&wgpu::BindGroupLayout>, sea: bool, ray: bool, projected: bool, solid: bool, covered: bool| {
            let shader = if ray {ray_shader.as_ref().unwrap()} else if sea { sea_shader.as_ref().unwrap() } else { &mesh_modules[usize::from(projected)+2*usize::from(solid || covered)] };
            let mut groups = vec![Some(&layout), Some(if sea {material_layout} else {texture_layout})];
            if ray {groups.push(Some(&ray_scene.as_ref().unwrap().layout));}
            let mut buffers = base_buffers.to_vec();
            if let Some(skin) = skin {
                groups.push(Some(skin));
                buffers.push(Some(mobile_skin::vertex_layout()));
            }
            let pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
                label: Some("mobile forward mesh"),
                bind_group_layouts: &groups,
                immediate_size: 0,
            });
            std::array::from_fn(|mirrored| {
                std::array::from_fn(|double_sided| {
                    device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                        label: Some("mobile forward opaque"),
                        layout: Some(&pipeline_layout),
                        vertex: wgpu::VertexState {
                            module: &shader,
                            entry_point: Some(if sea {"sea_vertex"} else if skin.is_some() {
                                "skin_vertex"
                            } else if solid {
                                "solid_vertex"
                            } else {
                                "vertex"
                            }),
                            buffers: &buffers,
                            compilation_options: Default::default(),
                        },
                        fragment: Some(wgpu::FragmentState {
                            module: &shader,
                            entry_point: Some(if sea {"sea_fragment"} else {"fragment"}),
                            compilation_options: Default::default(),
                            targets: &[Some(wgpu::ColorTargetState {
                                format,
                                blend: None,
                                write_mask: wgpu::ColorWrites::ALL,
                            })],
                        }),
                        primitive: wgpu::PrimitiveState {
                            front_face: if mirrored == 1 {
                                wgpu::FrontFace::Cw
                            } else {
                                wgpu::FrontFace::Ccw
                            },
                            cull_mode: (double_sided == 0).then_some(wgpu::Face::Back),
                            ..Default::default()
                        },
                        depth_stencil: Some(wgpu::DepthStencilState {
                            format: wgpu::TextureFormat::Depth32Float,
                            depth_write_enabled: Some(true),
                            depth_compare: Some(wgpu::CompareFunction::Less),
                            stencil: Default::default(),
                            bias: Default::default(),
                        }),
                        multisample: wgpu::MultisampleState {
                            count: crate::SAMPLE_COUNT,
                            ..Default::default()
                        },
                        multiview_mask: None,
                        cache: None,
                    })
                })
            })
        };
        let variants = make(None,false,false,false,false,false);
        let solid_variants = make(None,false,false,false,true,false);
        let projected_variants = make(None,false,false,true,false,false);
        let covered_variants=make(None,false,false,false,false,true);
        let covered_projected_variants=make(None,false,false,true,false,true);
        let sea_variants = weather.then(|| make(None,true,false,false,false,false));
        let climate = weather.then(|| super::mobile_climate::Climate::new(device,format,&layout));
        let skin_variants = skin_layout.as_ref().map(|layout| make(Some(layout),false,false,false,false,false));
        let ray_sea = ray_scene.as_ref().map(|_| make(None,true,true,false,false,false));
        Ok(Self {covered_variants,covered_projected_variants,cluster_view: Default::default(),ray_sea,ray_scene,projected_variants,solid_variants,
            scene, environment, sky_buffer, sky_cells, trail_buffer, clock:Default::default(), trail:Default::default(), last_trail, climate, sea_variants,
            variants,
            skin_layout,
            skin_variants,
            shadow_sampler, scene_layout:layout, camera_buffer:scene_buffer.clone(),shadows,quality:Default::default(),
        })
    }

    fn scene_group(device:&wgpu::Device,layout:&wgpu::BindGroupLayout,camera:&wgpu::Buffer,
        sky:&wgpu::Buffer,trail:&wgpu::Buffer,shadows:Option<&super::shadow::Shadows>,comparison:Option<&wgpu::Sampler>,sky_cells:Option<&wgpu::TextureView>,environment:Option<&super::mobile_environment::Environment>) -> wgpu::BindGroup {
        let mut entries=vec![wgpu::BindGroupEntry{binding:0,resource:camera.as_entire_binding()},
            wgpu::BindGroupEntry{binding:3,resource:sky.as_entire_binding()},
            wgpu::BindGroupEntry{binding:4,resource:trail.as_entire_binding()}];
        if let Some(sun)=shadows {sun.wide_entries(&mut entries);sun.detail_entries(6,&mut entries);}
        if let Some(sampler)=comparison {entries.push(wgpu::BindGroupEntry{binding:5,resource:wgpu::BindingResource::Sampler(sampler)});}
        if let Some(cells)=sky_cells {entries.push(wgpu::BindGroupEntry{binding:8,resource:wgpu::BindingResource::TextureView(cells)});}
        if let Some(env)=environment {entries.extend(env.entries());}
        device.create_bind_group(&wgpu::BindGroupDescriptor{label:Some("mobile forward scene"),layout,entries:&entries})
    }

    pub(crate) fn cast_shadows(&mut self,device:&wgpu::Device,queue:&wgpu::Queue,encoder:&mut wgpu::CommandEncoder,
        scene:crate::gpu_wgpu::drawing::Scene3DUniform,meshes:&[super::MeshDraw<'_>],draw:&DrawResources<'_>,
        work:&mut crate::visibility::Work) -> Result<(),String> {
        let Some(sun)=self.shadows.as_mut() else {return Ok(())};
        let previous=sun.depth.texture.clone();
        let previous_detail=sun.detail_view().cloned();
        let frame=sun.prepare_casters(device,scene,meshes,draw,self.quality,true)?;
        if previous!=sun.depth.texture || previous_detail.as_ref()!=sun.detail_view() {
            self.scene=Self::scene_group(device,&self.scene_layout,&self.camera_buffer,&self.sky_buffer,&self.trail_buffer,Some(sun),self.shadow_sampler.as_ref(),self.sky_cells.as_ref(),self.environment.as_ref());
        }
        sun.encode(&frame,device,queue,encoder,None,None)?;
        work.shadow_candidates+=frame.visibility.shadow_candidates;
        work.shadow_culled+=frame.visibility.shadow_culled;
        work.shadow_cache_hits+=frame.visibility.shadow_cache_hits;
        work.shadow_submissions+=frame.visibility.shadow_submissions;
        Ok(())
    }

    pub(crate) fn set_clock(&mut self, now:std::time::Instant, paused:bool, epoch:u64) {self.clock.set(now,paused,epoch);}
    pub(crate) fn rebind_environment(&mut self,device:&wgpu::Device) {
        self.scene=Self::scene_group(device,&self.scene_layout,&self.camera_buffer,&self.sky_buffer,&self.trail_buffer,
            self.shadows.as_ref(),self.shadow_sampler.as_ref(),self.sky_cells.as_ref(),self.environment.as_ref());
    }
    pub(crate) fn needs_temporal_frame(&self)->bool {self.clock.active() && self.climate.as_ref().is_some_and(|c|c.sky.as_ref().is_some_and(|s|s.weather.is_some()))}
    pub(crate) fn configure(&mut self, snapshot: Option<&serde_json::Value>) -> Result<(),String> {
        if let Some(climate) = &mut self.climate { climate.sky = crate::native_day_night::snapshot(snapshot)?; }
        Ok(())
    }
    pub(crate) fn prepare(&mut self, queue:&wgpu::Queue, scene:crate::gpu_wgpu::drawing::Scene3DUniform, items:&[RenderItem], meshes:&crate::gpu_wgpu::mesh_resources::MeshBindings) -> Result<(),String> {
        self.cluster_view = super::super::cluster_visibility::View::new(scene);
        let seconds=self.clock.seconds(scene.ambient_and_intensity[2]);
        if let Some(climate) = &mut self.climate { climate.prepare(queue,&self.sky_buffer,scene,seconds)?; }
        {
            let rows=self.trail.sample(items,meshes,scene.camera_position,scene.ambient_and_intensity[2]);
            if rows!=self.last_trail {queue.write_buffer(&self.trail_buffer,0,bytemuck::cast_slice(&rows)); self.last_trail=rows;}
        }
        Ok(())
    }
    pub(super) fn sky(&self, pass:&mut wgpu::RenderPass<'_>) {
        if let Some(climate) = &self.climate { climate.background(pass,&self.scene); }
    }
    pub(super) fn rain(&self, pass:&mut wgpu::RenderPass<'_>) {
        if let Some(climate) = &self.climate { climate.precipitation(pass); }
    }
    pub(super) fn encode(
        &self,
        pass: &mut wgpu::RenderPass<'_>,
        draw: &DrawResources<'_>,
        row: &OrderedDraw<'_>,
        camera_mirrored: bool,
        bindings: &mut Bindings,
    ) -> Result<(), String> {
        let (RenderItem::Mesh3D(mesh), part_index, _, _, _, Some((instance, imported))) = *row
        else {
            return Err("NATIVE_MESH_INSTANCE_MISSING".into());
        };
        let part = imported.map(|model| &model.parts[part_index]);
        let skin = part.and_then(|p| p.mobile_skin.as_deref());
        if mesh.animation.is_none() && skin.is_some()
            || mesh.animation.is_some()
                && !imported
                    .is_some_and(|model| model.parts.iter().any(|p| p.mobile_skin.is_some()))
        {
            return Err("RENDER_MOBILE3D_SKIN_BINDING_MISSING".into());
        }
        if mesh.terrain.is_some()
            || mesh.sprite_surface.is_some()
            || mesh.material.as_ref().is_some_and(|m| {
                m.mode != "pbr"
                    || m.alpha != "opaque"
                    || m.normal_texture.is_some()
                    || m.metallic_roughness_texture.is_some()
            })
            || part.is_some_and(|p| {
                p.water.as_ref().is_some_and(|w| self.climate.as_ref().is_none_or(|c| c.sky.is_none()) || w.version < 3
                    || w.refraction_strength != Some(0.) || w.scene_reflection_strength != Some(0.) || skin.is_some())
                    || p.graph.is_some()
                    || p.alpha_blend
                    || p.alpha_cutoff >= 0.
                    || p.toon[0] >= 0.
                    || p.emissive_texture.is_some()
                    || p.material_data_sources.normal.is_some()
                    || p.material_data_sources.pbr.is_some()
                    || p.material_data_sources.occlusion.is_some()
            })
        {
            return Err("RENDER_MOBILE3D_MATERIAL_UNSUPPORTED".into());
        }
        let mirrored =
            (Mat4::from_cols_array_2d(&instance.gpu.model).determinant() < 0.) != camera_mirrored;
        let double_sided = mesh
            .material
            .as_ref()
            .map_or_else(|| part.is_some_and(|p| p.double_sided), |m| m.double_sided);
        let texture = mesh
            .texture_cache_key
            .as_ref()
            .and_then(|key| draw.resources.gpu.texture_cache.get(key))
            .or_else(|| {
                part.and_then(|p| p.texture)
                    .and_then(|i| imported.map(|model| &model.textures[i].texture))
            })
            .unwrap_or(draw.white_texture);
        let water = part.filter(|p| p.water.is_some());
        let ray_group=water.and_then(|_| self.ray_scene.as_ref()?.group.as_ref());
        let pipelines = if ray_group.is_some() {self.ray_sea.as_ref().unwrap()} else if water.is_some() { self.sea_variants.as_ref().ok_or("RENDER_MOBILE3D_MATERIAL_UNSUPPORTED")? } else if skin.is_some() {
            self.skin_variants
                .as_ref()
                .ok_or("RENDER_MOBILE3D_SKIN_BINDING_MISSING")?
        } else if instance.gpu.outline[0] < 0. && instance.gpu.outline[1] < 0. {
            &self.projected_variants
        } else if mesh.lod_coverage == 0 && instance.gpu.outline[0] >= 0. && instance.gpu.material_factors[0] >= 0. {
            &self.solid_variants
        } else {
            &self.variants
        };
        pass.set_vertex_buffer(
            0,
            part.map_or_else(|| draw.mesh_vertex_buffer.slice(..), |p| p.geometry.slice()),
        );
        pass.set_vertex_buffer(1, instance.buffer.slice(..));
        if let Some(skin) = skin {
            pass.set_vertex_buffer(2, skin.weights.slice(..));
        }
        let count = part.map_or(draw.mesh_vertex_count, |p| p.vertex_count);
        let rigid = part.filter(|_| mesh.animation.is_none());
        let indices = rigid.and_then(|p| p.geometry.index_slice());
        if let Some(slice) = indices { pass.set_index_buffer(slice, wgpu::IndexFormat::Uint32); }
        let mut emit = |range,covered| {
            let selected=if covered && mesh.lod_coverage == 0 && water.is_none() && skin.is_none() {
                if instance.gpu.outline[1]<0. {&self.covered_projected_variants} else {&self.covered_variants}
            } else { pipelines };
            bindings.pipeline(pass, &selected[mirrored as usize][double_sided as usize]);
            bindings.group(pass, 0, &self.scene);
            bindings.group(pass, 1, water.map_or(&texture.bind_group, |w| &w.data_bind_group));
            if let Some(group)=ray_group {bindings.group(pass,2,group);}
            if let Some(skin)=skin {bindings.group(pass,2,&skin.group);}
            if indices.is_some() { pass.draw_indexed(range,0,0..1); }
            else { pass.draw(range,0..1); }
        };
        if let Some(part) = rigid && let Some(clusters) = part.geometry.clusters.as_deref() {
            // Ocean wave bounds are in world metres. Both authored wave packets
            // together reach <1.2m vertically and <0.25m horizontally at full wind.
            let water_pad = part.water.as_ref().map_or(0.,|w| 2.*w.wave_strength);
            if self.cluster_view.classify(clusters,instance.gpu,part.max_blade_height,water_pad,water.is_none(),&mut emit) {
                return Ok(());
            }
        }
        emit(0..count,false);
        Ok(())
    }
}
