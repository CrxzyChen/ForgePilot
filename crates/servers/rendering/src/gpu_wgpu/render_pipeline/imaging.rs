//! Linear HDR ownership and final display transform; no world or window access.
use super::SCENE_FORMAT as FORMAT;
use wgpu::util::DeviceExt;
#[path = "exposure.rs"]
mod exposure;
#[path = "post_processing.rs"]
mod post_processing;
#[derive(Debug)]
pub(super) struct Targets {
    pub textures: [wgpu::Texture; 2],
    pub views: [wgpu::TextureView; 2],
    pub binding: wgpu::BindGroup,
}
#[derive(Debug)]
pub(super) struct Imaging {
    feature_selection: Option<crate::features::Selection>,
    targets: Option<Targets>,
    pipeline: wgpu::RenderPipeline,
    layout: wgpu::BindGroupLayout,
    uniform: wgpu::Buffer,
    settings: [f32; 4],
    output_format: wgpu::TextureFormat,
    automatic: Option<(String, crate::native_camera_exposure::Imaging)>,
    exposure: Option<exposure::Exposure>,
    clock: exposure::Clock,
    post: Option<post_processing::Post>,
}
impl Imaging {
    pub fn new(device: &wgpu::Device, format: wgpu::TextureFormat) -> Self {
        let layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("imaging-layout"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: false },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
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
            ],
        });
        let settings = [1., 0., 0., 0.];
        let uniform = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("imaging-settings"),
            contents: bytemuck::cast_slice(&settings),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("imaging"),
            source: wgpu::ShaderSource::Wgsl(include_str!("imaging.wgsl").into()),
        });
        let pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("imaging"),
            bind_group_layouts: &[Some(&layout)],
            immediate_size: 0,
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("imaging"),
            layout: Some(&pl),
            vertex: wgpu::VertexState {
                module: &shader,
                entry_point: Some("vs_main"),
                buffers: &[],
                compilation_options: Default::default(),
            },
            fragment: Some(wgpu::FragmentState {
                module: &shader,
                entry_point: Some("fs_main"),
                targets: &[Some(wgpu::ColorTargetState {
                    format,
                    blend: None,
                    write_mask: wgpu::ColorWrites::ALL,
                })],
                compilation_options: Default::default(),
            }),
            primitive: Default::default(),
            depth_stencil: Some(crate::gpu_wgpu::drawing::painter_depth_state()),
            multisample: wgpu::MultisampleState {
                count: crate::SAMPLE_COUNT,
                ..Default::default()
            },
            multiview_mask: None,
            cache: None,
        });
        Self {
            feature_selection:None,
            targets: None,
            pipeline,
            layout,
            uniform,
            settings,
            output_format: format,
            automatic: None,
            exposure: None,
            clock: Default::default(),
            post: None,
        }
    }

    pub fn hdr_resolved(&self) -> Option<&wgpu::Texture> {
        self.targets.as_ref().map(|t| &t.textures[1])
    }
    pub fn set_presentation_clock(&mut self, now: std::time::Instant, paused: bool, epoch: u64) {
        self.clock.set(now, paused, epoch);
    }
    pub fn needs_temporal_frame(&self) -> bool {
        self.automatic.is_some() && self.clock.active()
    }
    pub(super) fn exposure_observation(
        &self,
    ) -> Option<(
        &wgpu::Buffer,
        &str,
        crate::window_gpu_profile::ExposureInputs,
    )> {
        let (identity, _) = self.automatic.as_ref()?;
        let (state, inputs) = self.exposure.as_ref()?.observation();
        Some((state, identity, inputs))
    }
    pub fn prepare(&mut self, device: &wgpu::Device, config: &wgpu::SurfaceConfiguration) {
        if self.targets.as_ref().is_some_and(|t| {
            t.textures[0].width() == config.width && t.textures[0].height() == config.height
        }) {
            return;
        }
        let textures = std::array::from_fn(|i| {
            device.create_texture(&wgpu::TextureDescriptor {
                label: Some(if i == 0 {
                    "scene-hdr-msaa"
                } else {
                    "scene-hdr-resolved"
                }),
                size: wgpu::Extent3d {
                    width: config.width,
                    height: config.height,
                    depth_or_array_layers: 1,
                },
                mip_level_count: 1,
                sample_count: if i == 0 { crate::SAMPLE_COUNT } else { 1 },
                dimension: wgpu::TextureDimension::D2,
                format: FORMAT,
                usage: wgpu::TextureUsages::RENDER_ATTACHMENT
                    | if i == 1 {
                        wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_SRC
                    } else {
                        wgpu::TextureUsages::empty()
                    },
                view_formats: &[],
            })
        });
        let views = std::array::from_fn(|i| textures[i].create_view(&Default::default()));
        let binding = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("imaging-input"),
            layout: &self.layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(&views[1]),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: self.uniform.as_entire_binding(),
                },
            ],
        });
        self.targets = Some(Targets {
            textures,
            views,
            binding,
        });
    }
}

#[cfg(test)]
mod tests {

    use serde_json::json;
    #[test]
    #[ignore = "actual GPU; explicit artifact root"]
    fn hdr_range_exposure_ui_resize_and_retirement() {
        let root = std::path::PathBuf::from(std::env::var_os("AIGAME_IMAGING_EVIDENCE").unwrap());
        std::fs::create_dir_all(&root).unwrap();
        let mut r = pollster::block_on(crate::Renderer::offscreen(64, 48)).unwrap();
        r.clear_color = wgpu::Color {
            r: 4.,
            g: 2.,
            b: 1.,
            a: 1.,
        };
        let ui =
            crate::visual::draw::RenderItem::UiPrimitive(crate::gpu_wgpu::drawing::GpuPrimitive {
                position: [160., 120.],
                size: [320., 240.],
                layer: 0.,
                color: [0.25, 0.5, 0.75, 1.],
                basis: [1., 0., 0., 1.],
            });
        let mut pixels = vec![];
        for (name, ev, mode) in [
            ("linear", 0., "linear"),
            ("tone", 0., "reinhard"),
            ("exposed", 1., "reinhard"),
        ] {
            let s = json!({"payload":{"cameras":[{"space":"3d","primary":true,"imaging":{"version":"native-camera-imaging/1","exposureEV":ev,"toneMapping":mode}}]}});
            r.configure_scene_output(Some(&s)).unwrap();
            let path = root.join(format!("{name}.png"));
            assert!(
                r.render(
                    &[ui.clone()],
                    crate::visual::snapshot::snapshot_camera(&s, 64, 48),
                    crate::visual::snapshot::snapshot_scene3d(&s, 64, 48).unwrap(),
                    &root,
                    Some(&path)
                )
                .unwrap()
            );
            pixels.push(image::open(path).unwrap().into_rgba8());
        }
        assert_eq!(pixels[0].get_pixel(50, 30).0, [255, 255, 255, 255]);
        let tone = pixels[1].get_pixel(50, 30).0;
        assert!(
            (230..=232).contains(&tone[0])
                && (169..=171).contains(&tone[1])
                && (123..=125).contains(&tone[2]),
            "{tone:?}"
        );
        assert!(pixels[2].get_pixel(50, 30)[0] > tone[0]);
        assert_eq!(pixels[0].get_pixel(12, 32).0, [137, 188, 225, 255]);
        assert_eq!(pixels[0].get_pixel(12, 32), pixels[1].get_pixel(12, 32));
        assert_eq!(pixels[1].get_pixel(12, 32), pixels[2].get_pixel(12, 32));
        assert_ne!(pixels[1].get_pixel(12, 32), pixels[1].get_pixel(50, 30));
        let first = r.scene_pipeline.imaging.targets.as_ref().unwrap().textures[0].clone();
        r.resize(winit::dpi::PhysicalSize::new(80, 60));
        let s = json!({"payload":{}});
        r.configure_scene_output(Some(&s)).unwrap();
        assert!(
            r.render(
                &[],
                crate::visual::snapshot::snapshot_camera(&s, 80, 60),
                crate::visual::snapshot::snapshot_scene3d(&s, 80, 60).unwrap(),
                &root,
                None
            )
            .unwrap()
        );
        assert_ne!(
            first,
            r.scene_pipeline.imaging.targets.as_ref().unwrap().textures[0]
        );
        assert_eq!(
            r.scene_pipeline.imaging.targets.as_ref().unwrap().textures[0].width(),
            80
        );
        r.scene_pipeline.retire(&r.graphics.queue, true);
        assert!(r.scene_pipeline.imaging.targets.is_none());
        std::fs::write(root.join("neutral-result.json"),serde_json::to_vec_pretty(&json!({"status":"PASS","cases":["HDR values above one reach tone mapping","exposure","UI identical","resize replaces targets","retirement releases targets"],"tonePixel":tone})).unwrap()).unwrap();
    }
}

impl super::owners::Owner for Imaging {
    fn select_features(&mut self, selected:Option<&crate::features::Selection>) {self.feature_selection=selected.cloned();}
    fn prepare<'a>(
        &'a mut self,
        input: &super::owners::Input<'_, 'a>,
        draft: &mut super::frame::Draft<'a>,
    ) -> Result<(), String> {
        if self.feature_selection.is_some() && self.targets.as_ref().is_none_or(|t|t.textures[0].width()!=input.config.width || t.textures[0].height()!=input.config.height) {
            crate::gpu_wgpu::feature_guard::checked(input.device,|| {self.prepare(input.device,input.config);Ok(())})?;
        } else {self.prepare(input.device, input.config);}
        use super::{
            frame::{Attachment, Color, Draws, Node},
            plan::Access,
        };
        let targets = self.targets.as_ref().ok_or("IMAGING_TARGET_MISSING")?;
        if let Some(selected)=self.feature_selection.as_ref().filter(|s|s.reflections||s.bloom) {
            if self.post.is_none() {
                self.post=Some(crate::gpu_wgpu::feature_guard::checked(input.device,||Ok(post_processing::Post::new(input.device,selected)))?);
            }
            self.post.as_mut().unwrap().prepare(input,selected,&targets.textures[1],&targets.views[1],&self.layout,&self.uniform)?;
        } else {self.post=None;}
        if let Some(post)=&self.post {post.contribute(draft)?;}
        let (display_texture,display_view,display_binding)=self.post.as_ref().and_then(|p|p.output()).unwrap_or((&targets.textures[1],&targets.views[1],&targets.binding));
        let color_resource=if self.post.as_ref().is_some_and(|p|p.output().is_some()) {"post.color"}else{"scene.color"};
        if let Some((_, settings)) = &self.automatic {
            if self.exposure.is_none() {
                let create=||Ok(exposure::Exposure::new(input.device,self.output_format));
                self.exposure=Some(if self.feature_selection.is_some() {crate::gpu_wgpu::feature_guard::checked(input.device,create)?} else {create()?});
            }
            let exposure=self.exposure.as_mut().unwrap();
            exposure.prepare(
                input.device,
                input.queue,
                display_texture,
                display_view,
                &self.uniform,
                settings,
                [
                    input.scene.camera_position[0],
                    input.scene.camera_position[1],
                    input.scene.camera_position[2],
                ],
                &mut self.clock,
            );
        }
        if let Some(exposure) = &self.exposure {
            exposure.contribute(draft,color_resource);
        }
        draft.targets.export("hdr.msaa", &targets.views[0])?;
        draft.targets.export("hdr.resolved", &targets.views[1])?;
        draft.nodes.push(Node::Color(Color {
            label: "display-imaging-overlay",
            access: Access {
                reads: if self.exposure.is_some() {
                    vec![color_resource, "exposure.current"]
                } else {
                    vec![color_resource]
                },
                writes: vec!["display.color"],
            },
            color: Attachment::External,
            depth: Attachment::Named("scene.depth"),
            resolve: Some(Attachment::External),
            load: false,
            read_only_depth: false,
            clear: None,
            samples: crate::SAMPLE_COUNT,
            scene: super::frame::Scene::Request("main", None),
            depth_binding: None,
            matrix: input.scene.view_projection,
            draws: Draws::Ordered(2),
            fullscreen: Some(if let Some(e) = &self.exposure {
                (
                    &e.pipeline,
                    e.binding.as_ref().ok_or("NATIVE_EXPOSURE_TARGET_MISSING")?,
                )
            } else {
                (&self.pipeline, display_binding)
            }),
            sample_boundary: Some(false),
        }));
        Ok(())
    }
    fn configure(
        &mut self,
        queue: &wgpu::Queue,
        snapshot: Option<&dyn crate::draw_source::DrawSource>,
    ) -> Result<(), String> {
        let settings = crate::native_camera_imaging::snapshot(snapshot.map(|s| s.header()))?;
        let mut automatic = crate::native_camera_exposure::snapshot(snapshot.map(|s| s.header()))?;
        if let Some(selection)=&self.feature_selection {if !selection.exposure(automatic.is_some())? {automatic=None;}}
        if self.automatic.as_ref().map(|a| &a.0) != automatic.as_ref().map(|a| &a.0) {
            if let Some(e) = &mut self.exposure {
                e.reset = true;
            }
            self.clock.reset();
        }
        if automatic.is_none() {
            self.exposure = None;
        }
        self.automatic = automatic;
        if self.settings != settings {
            queue.write_buffer(&self.uniform, 0, bytemuck::cast_slice(&settings));
            self.settings = settings;
        }
        Ok(())
    }
    fn submitted(&mut self) {
        if let Some(e) = &mut self.exposure {
            e.submitted(&mut self.clock);
        }
    }
    fn retire(&mut self, _queue: &wgpu::Queue, _device_alive: bool) {
        self.exposure = None;
        self.automatic = None;
        self.clock.reset();
        self.targets = None;
        self.post = None;
    }
    fn inventory<'a>(&'a self, out: &mut super::owners::Inventory<'a>) -> Result<(), String> {
        if let Some(p)=&self.post {p.inventory(out)?;}
        if let Some(e) = &self.exposure {
            e.inventory(out)?;
        }
        if let Some(t) = &self.targets {
            out.texture("scene-hdr-msaa", &t.textures[0], false)?;
            out.texture("scene-hdr-resolved", &t.textures[1], false)?;
        }
        Ok(())
    }
}
