//! Multisampled color target shared by mesh, sprite and UI pipelines.
//! Captures and presentation read the single-sample resolve destination.
pub const SAMPLE_COUNT: u32 = 4;

#[derive(Debug)]
pub struct MultisampleTarget {
    _texture: wgpu::Texture,
    pub view: wgpu::TextureView,
}

impl MultisampleTarget {
    pub fn texture(&self) -> &wgpu::Texture {
        &self._texture
    }
    pub fn new(device: &wgpu::Device, config: &wgpu::SurfaceConfiguration) -> Self {
        Self::for_pass(device, config, false)
    }
    pub(crate) fn for_pass(device: &wgpu::Device, config: &wgpu::SurfaceConfiguration, surface_only: bool) -> Self {
        let mut usage = wgpu::TextureUsages::RENDER_ATTACHMENT;
        if surface_only && cfg!(target_os = "android") && device.adapter_info().backend == wgpu::Backend::Vulkan {
            usage |= wgpu::TextureUsages::TRANSIENT_ATTACHMENT;
        }
        let texture = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("player-msaa-color"),
            size: wgpu::Extent3d {
                width: config.width.max(1),
                height: config.height.max(1),
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: SAMPLE_COUNT,
            dimension: wgpu::TextureDimension::D2,
            format: config.format,
            usage,
            view_formats: &[],
        });
        let view = texture.create_view(&wgpu::TextureViewDescriptor::default());
        Self {
            _texture: texture,
            view,
        }
    }
}
