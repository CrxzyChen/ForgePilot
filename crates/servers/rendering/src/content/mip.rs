//! Immutable, device-free texture preparation. Owned by the decoded content version.
use image::RgbaImage;
use std::collections::BTreeSet;

const BUDGET: &str = "MODEL_TEXTURE_PREPARATION_BUDGET_EXCEEDED";
#[derive(Debug)]
pub(super) struct Chain {
    pub(super) image: usize,
    pub(super) srgb: bool,
    pub(super) dimensions: (u32, u32),
    pub(super) levels: Vec<RgbaImage>,
}
#[derive(Debug, Default)]
pub struct Prepared {
    pub(super) chains: Vec<Chain>,
    pub(super) identities: Vec<Identity>,
    pub(super) identities_pinned: bool,
}
#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Identity {
    image: usize,
    srgb: bool,
    levels: u32,
    hash: [u8; 32],
    bytes: u64,
}
impl Prepared {
    /// Content identity is prepared with immutable CPU pixels, never per frame.
    pub fn identify(
        &mut self,
        parts: &[crate::static_glb::StaticPart],
        images: &[RgbaImage],
        budget: usize,
    ) -> Result<(), String> {
        use sha2::{Digest, Sha256};
        let _cost = crate::render_timeline::resource_scope("image.full-chain-identity");
        let mut keys = BTreeSet::new();
        for part in parts {
            for (settings, srgb) in [
                (part.texture.as_ref(), !part.distance_band.is_some_and(|b| b.surface)),
                (part.emissive_texture.as_ref(), true),
                (part.normal_texture.as_ref(), false),
                (part.metallic_roughness_texture.as_ref(), false),
                (part.occlusion_texture.as_ref(), false),
                (part.auxiliary_texture.as_ref(), true),
            ] {
                if let Some(s) = settings {
                    let image = images.get(s.image).ok_or("GLB texture image missing")?;
                    if image.width() == 0 || image.height() == 0 {
                        return Err("GLB texture is empty".into());
                    }
                    let levels = if matches!(
                        s.min_filter,
                        Some(gltf::texture::MinFilter::Nearest | gltf::texture::MinFilter::Linear)
                    ) {
                        1
                    } else {
                        image.width().max(image.height()).ilog2() + 1
                    };
                    keys.insert((s.image, srgb, levels));
                }
            }
        }
        self.identities = Vec::new();
        if images.iter().map(|i| i.as_raw().capacity()).sum::<usize>()
            + self.allocation_bytes()
            + keys.len() * std::mem::size_of::<Identity>()
            > budget
        {
            return Err(BUDGET.into());
        }
        let mut identities = Vec::with_capacity(keys.len());
        for (index, srgb, count) in keys {
            let base = &images[index];
            let mut digest = Sha256::new();
            digest.update(b"rgba8-complete-chain/1");
            digest.update([u8::from(srgb)]);
            digest.update(count.to_le_bytes());
            let mut bytes = 0;
            for image in std::iter::once(base).chain(self.levels(index, srgb, base, count)?) {
                digest.update(image.width().to_le_bytes());
                digest.update(image.height().to_le_bytes());
                digest.update(image.as_raw());
                bytes += image.as_raw().len() as u64;
            }
            identities.push(Identity {
                image: index,
                srgb,
                levels: count,
                hash: digest.finalize().into(),
                bytes,
            });
        }
        self.identities = identities;
        Ok(())
    }
    pub fn identity(&self, image: usize, srgb: bool, levels: u32) -> Option<([u8; 32], u64)> {
        self.identities
            .iter()
            .find(|i| i.image == image && i.srgb == srgb && i.levels == levels)
            .map(|i| (i.hash, i.bytes))
    }
    /// Descriptors may only enter through a fully hash-verified delivery index
    /// and payload. Their content digest was computed by the build-time writer.
    pub fn identify_missing(
        &mut self,
        parts: &[crate::static_glb::StaticPart],
        images: &[RgbaImage],
        budget: usize,
    ) -> Result<(), String> {
        if !self.identities_pinned {
            return self.identify(parts, images, budget);
        }
        let _cost = crate::render_timeline::resource_scope("image.pinned-identity-validation");
        self.validate(parts, images, budget)?;
        let mut keys = BTreeSet::new();
        for part in parts {
            for (s, srgb) in [
                (part.texture.as_ref(), !part.distance_band.is_some_and(|b| b.surface)),
                (part.emissive_texture.as_ref(), true),
                (part.normal_texture.as_ref(), false),
                (part.metallic_roughness_texture.as_ref(), false),
                (part.occlusion_texture.as_ref(), false),
                (part.auxiliary_texture.as_ref(), true),
            ] {
                if let Some(s) = s {
                    let image = images
                        .get(s.image)
                        .ok_or("MODEL_TEXTURE_IDENTITY_MISMATCH")?;
                    if image.width() == 0 || image.height() == 0 {
                        return Err("MODEL_TEXTURE_IDENTITY_MISMATCH".into());
                    }
                    let count = if matches!(
                        s.min_filter,
                        Some(gltf::texture::MinFilter::Nearest | gltf::texture::MinFilter::Linear)
                    ) {
                        1
                    } else {
                        image.width().max(image.height()).ilog2() + 1
                    };
                    keys.insert((s.image, srgb, count));
                }
            }
        }
        if keys.len() != self.identities.len() {
            return Err("MODEL_TEXTURE_IDENTITY_MISMATCH".into());
        }
        for ((image, srgb, count), identity) in keys.into_iter().zip(&self.identities) {
            let base = &images[image];
            let bytes = std::iter::once(base)
                .chain(self.levels(image, srgb, base, count)?)
                .map(|i| i.as_raw().len() as u64)
                .sum::<u64>();
            if (
                identity.image,
                identity.srgb,
                identity.levels,
                identity.bytes,
            ) != (image, srgb, count, bytes)
            {
                return Err("MODEL_TEXTURE_IDENTITY_MISMATCH".into());
            }
        }
        Ok(())
    }
    pub fn for_model(
        parts: &[crate::static_glb::StaticPart],
        images: &[RgbaImage],
        budget: usize,
    ) -> Result<Self, String> {
        Self::build(images, Self::required(parts, images)?, budget)
    }
    fn required(
        parts: &[crate::static_glb::StaticPart],
        images: &[RgbaImage],
    ) -> Result<BTreeSet<(usize, bool)>, String> {
        let mut keys = BTreeSet::new();
        for part in parts {
            for (settings, srgb) in [
                (part.texture.as_ref(), !part.distance_band.is_some_and(|b| b.surface)),
                (part.emissive_texture.as_ref(), true),
                (part.normal_texture.as_ref(), false),
                (part.metallic_roughness_texture.as_ref(), false),
                (part.occlusion_texture.as_ref(), false),
                (part.auxiliary_texture.as_ref(), true),
            ] {
                if let Some(settings) = settings {
                    let image = images
                        .get(settings.image)
                        .ok_or("GLB texture image missing")?;
                    if !matches!(
                        settings.min_filter,
                        Some(gltf::texture::MinFilter::Nearest | gltf::texture::MinFilter::Linear)
                    ) && image.width().max(image.height()) > 1
                    {
                        keys.insert((settings.image, srgb));
                    }
                }
            }
        }
        Ok(keys)
    }
    pub fn validate(
        &self,
        parts: &[crate::static_glb::StaticPart],
        images: &[RgbaImage],
        budget: usize,
    ) -> Result<(), String> {
        let keys = Self::required(parts, images)?;
        if keys.len() != self.chains.len()
            || !keys
                .iter()
                .copied()
                .eq(self.chains.iter().map(|c| (c.image, c.srgb)))
        {
            return Err("MODEL_TEXTURE_MIPS_MISMATCH".into());
        }
        if images.iter().map(|i| i.as_raw().capacity()).sum::<usize>() + self.allocation_bytes()
            > budget
        {
            return Err(BUDGET.into());
        }
        for (index, srgb) in keys {
            let base = &images[index];
            self.levels(
                index,
                srgb,
                base,
                base.width().max(base.height()).ilog2() + 1,
            )?;
        }
        Ok(())
    }
    fn build(
        images: &[RgbaImage],
        keys: BTreeSet<(usize, bool)>,
        budget: usize,
    ) -> Result<Self, String> {
        let _cost = crate::render_timeline::resource_scope("image.mip-preparation");
        // Charge the entire immutable result before allocating any derived pixels.
        let mut bytes = images
            .iter()
            .try_fold(0usize, |n, image| n.checked_add(image.as_raw().capacity()))
            .ok_or(BUDGET)?;
        bytes = bytes
            .checked_add(
                keys.len()
                    .checked_mul(std::mem::size_of::<Chain>())
                    .ok_or(BUDGET)?,
            )
            .ok_or(BUDGET)?;
        for (index, _) in &keys {
            let image = images.get(*index).ok_or("GLB texture image missing")?;
            let (mut w, mut h) = image.dimensions();
            if w == 0 || h == 0 {
                return Err("GLB texture is empty".into());
            }
            while w > 1 || h > 1 {
                w = (w / 2).max(1);
                h = (h / 2).max(1);
                let pixels = (w as usize)
                    .checked_mul(h as usize)
                    .and_then(|n| n.checked_mul(4))
                    .ok_or(BUDGET)?;
                bytes = bytes
                    .checked_add(pixels)
                    .and_then(|n| n.checked_add(std::mem::size_of::<RgbaImage>()))
                    .ok_or(BUDGET)?;
            }
        }
        if bytes > budget {
            return Err(BUDGET.into());
        }
        let mut chains = Vec::with_capacity(keys.len());
        for (index, srgb) in keys {
            let image = &images[index];
            let mut levels = Vec::with_capacity(image.width().max(image.height()).ilog2() as usize);
            let mut source = image;
            while source.width() > 1 || source.height() > 1 {
                levels.push(next_mip(source, srgb));
                source = levels.last().expect("level just prepared");
            }
            chains.push(Chain {
                image: index,
                srgb,
                dimensions: image.dimensions(),
                levels,
            });
        }
        Ok(Self {
            chains,
            ..Default::default()
        })
    }
    pub fn allocation_bytes(&self) -> usize {
        self.identities.capacity() * std::mem::size_of::<Identity>()
            + self.chains.capacity() * std::mem::size_of::<Chain>()
            + self
                .chains
                .iter()
                .map(|c| {
                    c.levels.capacity() * std::mem::size_of::<RgbaImage>()
                        + c.levels
                            .iter()
                            .map(|i| i.as_raw().capacity())
                            .sum::<usize>()
                })
                .sum::<usize>()
    }
    pub fn levels(
        &self,
        image: usize,
        srgb: bool,
        base: &RgbaImage,
        count: u32,
    ) -> Result<&[RgbaImage], String> {
        if count == 1 {
            return Ok(&[]);
        }
        let chain = self
            .chains
            .iter()
            .find(|c| c.image == image && c.srgb == srgb)
            .ok_or("MODEL_TEXTURE_MIPS_NOT_PREPARED")?;
        if chain.dimensions != base.dimensions() || chain.levels.len() + 1 != count as usize {
            return Err("MODEL_TEXTURE_MIPS_MISMATCH".into());
        }
        let (mut w, mut h) = base.dimensions();
        for level in &chain.levels {
            w = (w / 2).max(1);
            h = (h / 2).max(1);
            if level.dimensions() != (w, h) {
                return Err("MODEL_TEXTURE_MIPS_MISMATCH".into());
            }
        }
        Ok(&chain.levels)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn full_chain_identity_covers_mips_color_dimensions_and_budget() {
        let mut model =
            crate::static_glb::decode(&crate::static_upload_events::tests::glb()).unwrap();
        model.images[0] = RgbaImage::from_pixel(4, 4, image::Rgba([80, 120, 160, 255]));
        for part in &mut model.parts {
            if let Some(t) = &mut part.texture {
                t.min_filter = Some(gltf::texture::MinFilter::LinearMipmapLinear);
            }
        }
        model.parts[0].normal_texture = model.parts[0].texture.clone();
        model.texture_mips = Prepared::for_model(&model.parts, &model.images, 4096).unwrap();
        model
            .texture_mips
            .identify(&model.parts, &model.images, 4096)
            .unwrap();
        let first = model.texture_mips.identity(0, true, 3).unwrap();
        assert_eq!(first.1, 84);
        assert!(model.texture_mips.identity(0, true, 1).is_none());
        assert_ne!(first.0, model.texture_mips.identity(0, false, 3).unwrap().0);
        model
            .texture_mips
            .chains
            .iter_mut()
            .find(|chain| chain.srgb)
            .unwrap()
            .levels[0]
            .put_pixel(0, 0, image::Rgba([81, 120, 160, 255]));
        model
            .texture_mips
            .identify(&model.parts, &model.images, 4096)
            .unwrap();
        assert_ne!(
            first.0,
            model.texture_mips.identity(0, true, 3).unwrap().0,
            "base pixels alone cannot identify a full chain"
        );
        assert_eq!(
            model
                .texture_mips
                .identify(&model.parts, &model.images, 64)
                .unwrap_err(),
            BUDGET
        );
        assert!(
            model.texture_mips.identity(0, true, 3).is_none(),
            "failed identity preparation cannot leave a stale key"
        );
        model.images[0] = RgbaImage::new(2, 2);
        assert!(
            model
                .texture_mips
                .identify(&model.parts, &model.images, 4096)
                .unwrap_err()
                .contains("MISMATCH")
        );
    }
    #[test]
    fn immutable_chains_share_color_usage_and_charge_before_allocation() {
        let images = vec![RgbaImage::from_fn(4, 4, |x, y| {
            image::Rgba([if (x + y) % 2 == 0 { 0 } else { 255 }, 128, 64, 128])
        })];
        let keys: BTreeSet<_> = [(0, true), (0, false), (0, true)].into_iter().collect();
        let p = Prepared::build(&images, keys.clone(), 4096).unwrap();
        let budget = images[0].as_raw().capacity() + p.allocation_bytes();
        assert_eq!(p.chains.len(), 2);
        assert!(Prepared::build(&images, keys.clone(), budget).is_ok());
        assert_eq!(
            Prepared::build(&images, keys, budget - 1).unwrap_err(),
            BUDGET
        );
        let color = p.levels(0, true, &images[0], 3).unwrap();
        let data = p.levels(0, false, &images[0], 3).unwrap();
        assert_eq!(color[0].get_pixel(0, 0).0, [188, 128, 64, 128]);
        assert_eq!(data[0].get_pixel(0, 0).0, [128, 128, 64, 128]);
        assert!(std::ptr::eq(
            color,
            p.levels(0, true, &images[0], 3).unwrap()
        ));
        assert!(Prepared::default().levels(0, true, &images[0], 3).is_err());
        assert!(p.levels(0, true, &RgbaImage::new(2, 2), 2).is_err());
        assert!(p.levels(0, true, &images[0], 1).unwrap().is_empty());
    }
}

// The transfer curve is monotone. Reuse a byte only when both ends of the
// containing interval round to that same byte. Ambiguous intervals retain the
// exact original f32 formula, including its rounding near byte boundaries.
// This bounded 8 KiB process table is independent of model count and versions.
struct SrgbOutput([[u8; 2]; 4096]);
impl SrgbOutput {
    fn exact(value: f32) -> u8 {
        let encoded = if value <= 0.0031308 {
            12.92 * value
        } else {
            1.055 * value.powf(1.0 / 2.4) - 0.055
        };
        (encoded * 255.0).round().clamp(0.0, 255.0) as u8
    }
    fn new() -> Self {
        Self(std::array::from_fn(|i| {
            // Include adjacent representable values at both edges. Indexing
            // uses an exact power-of-two scale, with the final bucket clamped.
            let low = ((i as f32) / 4096.0).to_bits().saturating_sub(1);
            let high = (((i + 1) as f32) / 4096.0).to_bits() + 1;
            [
                Self::exact(f32::from_bits(low)),
                Self::exact(f32::from_bits(high).min(1.0)),
            ]
        }))
    }
    #[inline]
    fn encode(&self, value: f32) -> u8 {
        let [low, high] = self.0[((value * 4096.0) as usize).min(4095)];
        if low == high { low } else { Self::exact(value) }
    }
}

#[cfg(test)]
#[test]
fn srgb_mip_output_preserves_boundaries_and_dense_values() {
    let output = SrgbOutput::new();
    let check =
        |value: f32| assert_eq!(output.encode(value), SrgbOutput::exact(value), "{value:?}");
    check(0.0);
    check(1.0);
    for i in 0..=4096 {
        let bits = (i as f32 / 4096.0).to_bits();
        for delta in -8i64..=8 {
            check(f32::from_bits(
                (bits as i64 + delta).clamp(0, 1.0f32.to_bits() as i64) as u32,
            ));
        }
    }
    for i in 0..255 {
        let encoded = (i as f64 + 0.5) / 255.0;
        let linear = if encoded <= 0.04045 {
            encoded / 12.92
        } else {
            ((encoded + 0.055) / 1.055).powf(2.4)
        };
        let bits = (linear as f32).to_bits();
        for delta in -32i64..=32 {
            check(f32::from_bits((bits as i64 + delta) as u32));
        }
    }
    let mut seed = 0x91e10da5u32;
    for _ in 0..2_000_000 {
        seed ^= seed << 13;
        seed ^= seed >> 17;
        seed ^= seed << 5;
        check((seed >> 8) as f32 / 16_777_215.0);
    }
    assert!(output.0.iter().filter(|v| v[0] == v[1]).count() > 3800);
}

// Filter color channels in linear space: averaging encoded sRGB makes distant textures too dark.
pub fn next_mip(source: &RgbaImage, srgb: bool) -> RgbaImage {
    // Resolve color policy once per level so the linear-data loop does not pay
    // for the sRGB lookup or carry its branch through every pixel/channel.
    if srgb {
        filtered_mip::<true>(source)
    } else {
        filtered_mip::<false>(source)
    }
}
fn filtered_mip<const SRGB: bool>(source: &RgbaImage) -> RgbaImage {
    let srgb = SRGB;
    let _cost = crate::render_timeline::sum_scope("resource.texture-mip-level");
    // Eight-bit inputs have only 256 possible transfer values. Preserve the
    // original f32 operations once per value rather than millions of powf calls.
    static TRANSFER: std::sync::OnceLock<[[f32; 256]; 2]> = std::sync::OnceLock::new();
    let transfer = TRANSFER.get_or_init(|| {
        let unit = std::array::from_fn(|i| i as f32 / 255.0);
        let linear = unit.map(|v| {
            if v <= 0.04045 {
                v / 12.92
            } else {
                ((v + 0.055) / 1.055).powf(2.4)
            }
        });
        [unit, linear]
    });
    let color = &transfer[usize::from(srgb)];
    let alpha = &transfer[0];
    static OUTPUT: std::sync::OnceLock<SrgbOutput> = std::sync::OnceLock::new();
    let output = srgb.then(|| OUTPUT.get_or_init(SrgbOutput::new));
    let encode = |value: f32, channel: usize| {
        if channel != 3 {
            if let Some(output) = output {
                return output.encode(value);
            }
        }
        (value * 255.0).round().clamp(0.0, 255.0) as u8
    };
    let width = (source.width() / 2).max(1);
    let height = (source.height() / 2).max(1);
    // Even dimensions are exact 2x2 footprints. Read adjacent rows directly,
    // preserving top-left/top-right/bottom-left/bottom-right f32 addition order.
    // Odd sizes retain the full area-coverage path below.
    if source.width() >= 2
        && source.height() >= 2
        && source.width().is_multiple_of(2)
        && source.height().is_multiple_of(2)
    {
        let row_bytes = source.width() as usize * 4;
        let mut output = vec![0; width as usize * height as usize * 4];
        for (rows, destination) in source
            .as_raw()
            .chunks_exact(row_bytes * 2)
            .zip(output.chunks_exact_mut(width as usize * 4))
        {
            let (top, bottom) = rows.split_at(row_bytes);
            for ((a, b), pixel) in top
                .chunks_exact(8)
                .zip(bottom.chunks_exact(8))
                .zip(destination.chunks_exact_mut(4))
            {
                for channel in 0..4 {
                    let transfer = if channel == 3 { alpha } else { color };
                    let mut sum = 0.0_f32;
                    for value in [a[channel], a[channel + 4], b[channel], b[channel + 4]] {
                        sum += transfer[value as usize];
                    }
                    let value = sum / 4.0;
                    pixel[channel] = encode(value, channel);
                }
            }
        }
        return RgbaImage::from_raw(width, height, output).expect("checked mip dimensions");
    }
    RgbaImage::from_fn(width, height, |x, y| {
        let mut sum = [0.0_f32; 4];
        let mut count = 0.0;
        for sy in y * source.height() / height..(y + 1) * source.height() / height {
            for sx in x * source.width() / width..(x + 1) * source.width() / width {
                for (index, channel) in source.get_pixel(sx, sy).0.iter().enumerate() {
                    sum[index] += if index == 3 {
                        alpha[*channel as usize]
                    } else {
                        color[*channel as usize]
                    };
                }
                count += 1.0;
            }
        }
        image::Rgba(std::array::from_fn(|i| {
            let value = sum[i] / count;
            encode(value, i)
        }))
    })
}
