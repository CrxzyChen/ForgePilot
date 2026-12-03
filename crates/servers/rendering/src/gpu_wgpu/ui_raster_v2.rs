//! Scene-owned UI2 texture uploads from admitted CPU resources. No file read
//! or image decode is permitted here. Weak ownership releases GPU cache entries
//! after the CPU cache/frame owner retires them; active frame leases stay alive.
use crate::gpu_wgpu::drawing::TextureBinding;
use ai_game_core::text::Glyph;
#[cfg(any(test, feature = "inspection"))]
use std::borrow::Cow;
use std::{
    sync::{Arc, Weak},
};

pub const GPU_LIMIT: u64 = 256 * 1024 * 1024;
#[derive(Debug, Clone)]
pub struct Source {
    key: String,
    pixels: Pixels,
    image_id: Option<String>,
}
#[derive(Debug, Clone)]
enum Pixels {
    Alpha(Arc<Glyph>),
    Image(Arc<image::RgbaImage>),
}
#[derive(Debug)]
pub enum WeakSource {
    Alpha(Weak<Glyph>),
    Image(Weak<image::RgbaImage>),
}
impl WeakSource {
    pub fn alive(&self) -> bool {
        match self {
            Self::Alpha(p) => p.strong_count() > 0,
            Self::Image(p) => p.strong_count() > 0,
        }
    }
}
#[derive(Default, Debug, Clone, Copy, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Work {
    pub uploads: u64,
    pub uploaded_bytes: u64,
    pub cache_hits: u64,
}
impl Source {
    pub fn admitted_image(key: String, pixels: Arc<image::RgbaImage>, image_id: String) -> Self {
        Self {
            key,
            pixels: Pixels::Image(pixels),
            image_id: Some(image_id),
        }
    }
    pub fn glyph(glyph: Arc<Glyph>) -> Self {
        Self {
            key: glyph.texture_key.clone(),
            pixels: Pixels::Alpha(glyph),
            image_id: None,
        }
    }

    pub fn key(&self) -> &str {
        &self.key
    }
    pub fn dimensions(&self) -> [u32; 2] {
        match &self.pixels {
            Pixels::Alpha(p) => [p.width, p.height],
            Pixels::Image(p) => [p.width(), p.height()],
        }
    }
    pub(crate) fn alpha(&self) -> Option<&Arc<Glyph>> {
        match &self.pixels {Pixels::Alpha(glyph)=>Some(glyph),Pixels::Image(_)=>None}
    }
    pub fn matches_weak(&self, source: &WeakSource) -> bool {
        match (&self.pixels, source) {
            (Pixels::Alpha(p), WeakSource::Alpha(w)) => std::ptr::eq(Arc::as_ptr(p), w.as_ptr()),
            (Pixels::Image(p), WeakSource::Image(w)) => std::ptr::eq(Arc::as_ptr(p), w.as_ptr()),
            _ => false,
        }
    }
    pub fn weak(&self) -> WeakSource {
        match &self.pixels {
            Pixels::Alpha(p) => WeakSource::Alpha(Arc::downgrade(p)),
            Pixels::Image(p) => WeakSource::Image(Arc::downgrade(p)),
        }
    }
    /// Inspection compatibility for the original alpha-to-RGBA byte contract.
    /// Production glyph uploads write directly into atlas staging memory.
    #[cfg(any(test, feature = "inspection"))]
    pub(crate) fn rgba(&self) -> Cow<'_, [u8]> {
        match &self.pixels {
            Pixels::Image(p) => Cow::Borrowed(p.as_raw()),
            Pixels::Alpha(p) => {
                Cow::Owned(p.alpha.iter().flat_map(|&a| [255, 255, 255, a]).collect())
            }
        }
    }
}

pub fn payload(dimensions: [u32; 2], max_dimension: u32, used: u64) -> Result<u64, String> {
    let [width, height] = dimensions;
    if width == 0 || height == 0 || width > max_dimension || height > max_dimension {
        return Err("NATIVE_UI_TEXTURE_DIMENSIONS".into());
    }
    let bytes = u64::from(width)
        .checked_mul(u64::from(height))
        .and_then(|n| n.checked_mul(4))
        .ok_or("NATIVE_UI_TEXTURE_CAPACITY")?;
    if used.checked_add(bytes).is_none_or(|n| n > GPU_LIMIT) {
        return Err("NATIVE_UI_TEXTURE_CAPACITY".into());
    }
    Ok(bytes)
}

pub fn load(
    renderer: &mut crate::gpu_wgpu::render_pipeline::preparation::Access<'_>,
    source: &Source,
    key: &str,
    filter: wgpu::FilterMode,
) -> Result<(), String> {
    if key != source.key() || filter != wgpu::FilterMode::Linear {
        return Err("NATIVE_UI_TEXTURE_IDENTITY".into());
    }
    if let Some(glyph)=source.alpha() {
        return crate::glyph_atlas::load(renderer,source,glyph);
    }
    if renderer.state.resources.gpu.texture_cache.contains_key(key) {
        if !renderer
            .state
            .resources
            .content
            .ui_texture_sources
            .contains_key(key)
        {
            return Err("NATIVE_UI_TEXTURE_IDENTITY".into());
        }
        // A new CPU owner can reproduce an identical immutable glyph/image
        // while the old weak owner has expired. Transfer lifetime tracking.
        renderer
            .state
            .resources
            .content
            .ui_texture_sources
            .insert(key.into(), source.weak());
        renderer.state.resources.gpu.ui_texture_work.cache_hits += 1;
        return Ok(());
    }
    let used = crate::glyph_atlas::ui_bytes(&renderer.state.resources);
    let dimensions = source.dimensions();
    let required = payload(
        dimensions,
        renderer.gpu.device.limits().max_texture_dimension_2d,
        used,
    )?;
    renderer.reserve_static_gpu_payload(required)?;
    let Pixels::Image(image)=&source.pixels else {return Err("NATIVE_UI_TEXTURE_IDENTITY".into())};
    let pixels=image.as_raw();
    if pixels.len() as u64 != required {
        return Err("NATIVE_UI_TEXTURE_PAYLOAD".into());
    }
    let size = wgpu::Extent3d {
        width: dimensions[0],
        height: dimensions[1],
        depth_or_array_layers: 1,
    };
    let texture = renderer
        .gpu
        .device
        .create_texture(&wgpu::TextureDescriptor {
            label: Some(key),
            size,
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba8UnormSrgb,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
            view_formats: &[],
        });
    renderer.gpu.queue.write_texture(
        texture.as_image_copy(),
        &pixels,
        wgpu::TexelCopyBufferLayout {
            offset: 0,
            bytes_per_row: Some(4 * dimensions[0]),
            rows_per_image: Some(dimensions[1]),
        },
        size,
    );
    if let Some(trace) = &mut renderer.state.frame_upload_observation {
        trace.texture(
            source
                .image_id
                .as_deref()
                .map(|id| (id, source.key.strip_prefix("ui2:image:").unwrap_or(""))),
            source
                .key
                .strip_prefix("ui2:glyph:")
                .and_then(|s| s.split(':').next())
                .unwrap_or(""),
            pixels.len(),
            dimensions,
        );
    }
    let view = texture.create_view(&wgpu::TextureViewDescriptor::default());
    let sampler = renderer
        .gpu
        .device
        .create_sampler(&wgpu::SamplerDescriptor {
            label: Some(key),
            mag_filter: filter,
            min_filter: filter,
            mipmap_filter: wgpu::MipmapFilterMode::Linear,
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            ..Default::default()
        });
    let bind_group = renderer
        .gpu
        .device
        .create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some(key),
            layout: &renderer.gpu.sprite_bind_group_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(&view),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::Sampler(&sampler),
                },
            ],
        });
    renderer.state.resources.gpu.texture_cache.insert(
        key.into(),
        TextureBinding {
            view,
            sampler,
            _texture: texture,
            bind_group,
            dimensions,
        },
    );
    renderer
        .state
        .resources
        .content
        .ui_texture_sources
        .insert(key.into(), source.weak());
    renderer.state.resources.gpu.ui_texture_work.uploads += 1;
    renderer.state.resources.gpu.ui_texture_work.uploaded_bytes += required;
    Ok(())
}

/// Terminal UI-owner retirement. These keys were installed only by this
/// renderer's admitted UI raster path; unrelated scene textures stay resident.
pub fn retire(resources: &mut crate::render_resources::RenderResources) -> usize {
    let retired=std::mem::take(&mut resources.content.ui_texture_sources)
        .into_keys()
        .filter(|key| resources.gpu.texture_cache.remove(key).is_some())
        .count();
    resources.gpu.glyph_atlas.clear();
    retired
}
