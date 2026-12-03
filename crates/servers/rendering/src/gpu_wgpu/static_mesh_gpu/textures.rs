//! Device-local weak lookup of complete immutable texture bindings. Models own
//! the strong references and allocation identities; this index owns no GPU bytes.
use crate::{gpu_wgpu::drawing::TextureBinding, static_glb};
use std::{
    collections::BTreeMap,
    ops::Deref,
    sync::{Arc, Weak},
};

#[derive(Debug)]
pub struct Binding {
    pub texture: TextureBinding,
    pub allocation: Arc<()>,
    pub bytes: u64,
}
impl Deref for Binding {
    type Target = TextureBinding;
    fn deref(&self) -> &TextureBinding {
        &self.texture
    }
}
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct Key {
    content: [u8; 32],
    sampler: String,
}
pub fn key(
    model: &static_glb::StaticModel,
    s: &static_glb::StaticTexture,
    srgb: bool,
) -> Option<Key> {
    let image = model.images.get(s.image)?;
    let levels = if matches!(
        s.min_filter,
        Some(gltf::texture::MinFilter::Nearest | gltf::texture::MinFilter::Linear)
    ) {
        1
    } else {
        image.width().max(image.height()).ilog2() + 1
    };
    let (content, _) = model.texture_mips.identity(s.image, srgb, levels)?;
    Some(Key {
        content,
        sampler: format!(
            "{:?}:{:?}:{:?}:{:?}",
            s.wrap_s,
            s.wrap_t,
            s.mag_filter.unwrap_or(gltf::texture::MagFilter::Linear),
            s.min_filter
                .unwrap_or(gltf::texture::MinFilter::LinearMipmapLinear)
        ),
    })
}
const LIMIT: usize = 256;
#[derive(Debug, Default)]
pub struct Pool {
    entries: BTreeMap<Key, Weak<Binding>>,
    hits: u64,
    created: u64,
    avoided_bytes: u64,
    discarded_partial_bytes: u64,
}
impl Pool {
    pub fn get(&mut self, key: &Key, already_written: u64) -> Option<Arc<Binding>> {
        let value = self.entries.get(key)?.upgrade();
        if let Some(value) = value {
            self.hits += 1;
            self.avoided_bytes += value.bytes.saturating_sub(already_written);
            self.discarded_partial_bytes += already_written;
            Some(value)
        } else {
            self.entries.remove(key);
            None
        }
    }
    pub fn insert(&mut self, key: Key, value: &Arc<Binding>) {
        self.created += 1;
        if self.entries.len() >= LIMIT {
            self.entries.retain(|_, v| v.strong_count() > 0);
        }
        if self.entries.len() < LIMIT {
            self.entries.insert(key, Arc::downgrade(value));
        }
    }
    pub fn clear(&mut self) {
        self.entries.clear();
    }
    pub fn observation(&self) -> serde_json::Value {
        serde_json::json!({"entries":self.entries.len(),"live":self.entries.values().filter(|v|v.strong_count()>0).count(),"limit":LIMIT,
            "hits":self.hits,"created":self.created,"avoidedBytes":self.avoided_bytes,"discardedPartialBytes":self.discarded_partial_bytes,"ownership":"weak-index; strong model bindings; device-local"})
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn texture_key_normalizes_defaults_and_separates_sampling_and_content() {
        let mut m = crate::static_glb::decode(&crate::static_upload_events::tests::glb()).unwrap();
        let mut s = m.parts[0].texture.clone().unwrap();
        s.min_filter = None;
        s.mag_filter = None;
        m.parts[0].texture = Some(s.clone());
        m.texture_mips =
            crate::content::mip::Prepared::for_model(&m.parts, &m.images, 4096).unwrap();
        m.texture_mips.identify(&m.parts, &m.images, 4096).unwrap();
        let first = key(&m, &s, true).unwrap();
        let mut explicit = s.clone();
        explicit.min_filter = Some(gltf::texture::MinFilter::LinearMipmapLinear);
        explicit.mag_filter = Some(gltf::texture::MagFilter::Linear);
        assert_eq!(first, key(&m, &explicit, true).unwrap());
        explicit.wrap_s = gltf::texture::WrappingMode::ClampToEdge;
        assert_ne!(first, key(&m, &explicit, true).unwrap());
        assert!(key(&m, &s, false).is_none());
        m.images[0].put_pixel(0, 0, image::Rgba([19, 31, 47, 255]));
        m.texture_mips.identify(&m.parts, &m.images, 4096).unwrap();
        assert_ne!(first, key(&m, &s, true).unwrap());
    }
}
