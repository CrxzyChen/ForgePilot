//! Immutable project font ownership, explicit fallback and reusable shaping plans.
use ab_glyph::{Font as _, FontRef, VariableFont};
use ai_game_core::text::{Measurement, Metrics, MissingGlyph};
pub use ai_game_core::text_project::{Direction, FaceSource, FontSet as Specification};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
};
pub(crate) struct Face {
    pub(crate) key: [u8; 32],
    pub(crate) identity: String,
    bytes: Arc<[u8]>,
    source: FaceSource,
    pub(crate) font: harfrust::Font,
    plans: Mutex<HashMap<(bool, harfrust::Script), Arc<harfrust::ShapePlan>>>,
}
impl Face {
    pub(crate) fn raster(&self) -> Result<FontRef<'_>, String> {
        let mut face = FontRef::try_from_slice_and_index(&self.bytes, self.source.index)
            .map_err(|_| "TEXT_FONT_INVALID")?;
        for (tag, value) in &self.source.variations {
            if !face.set_variation(tag.as_bytes().try_into().unwrap(), *value) {
                return Err("TEXT_FONT_VARIATION".into());
            }
        }
        Ok(face)
    }
    pub(crate) fn supports(&self, c: char) -> bool {
        self.font
            .charmap()
            .map_unicode(c)
            .is_some_and(|g| g.to_u32() != 0)
    }
    pub(crate) fn plan(
        &self,
        rtl: bool,
        script: harfrust::Script,
        language: &harfrust::Language,
        features: &[harfrust::Feature],
    ) -> Arc<harfrust::ShapePlan> {
        let mut plans = self.plans.lock().unwrap();
        let key = (rtl, script);
        if let Some(plan) = plans.get(&key) {
            return Arc::clone(plan);
        }
        let plan = Arc::new(harfrust::ShapePlan::new(
            &self.font,
            if rtl {
                harfrust::Direction::RightToLeft
            } else {
                harfrust::Direction::LeftToRight
            },
            Some(script),
            Some(language),
            features,
        ));
        if plans.len() < 64 {
            plans.insert(key, Arc::clone(&plan));
        }
        plan
    }
}
pub struct Fonts {
    pub(crate) faces: Vec<Face>,
    pub(crate) order: Vec<usize>,
    pub(crate) specification: Specification,
    pub(crate) identity: String,
    pub(crate) language: harfrust::Language,
    pub(crate) features: Vec<harfrust::Feature>,
    pub(crate) ascent: f32,
    pub(crate) line_height: f32,
}
impl std::fmt::Debug for Fonts {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Fonts")
            .field("identity", &self.identity)
            .field("faces", &self.faces.len())
            .finish()
    }
}
impl Fonts {
    /// Admission is atomic. Cancellation/errors drop candidates and leave any old Arc intact.
    pub fn load(
        spec: Specification,
        bytes: Vec<Arc<[u8]>>,
        mut cancelled: impl FnMut() -> bool,
    ) -> Result<Arc<Self>, String> {
        spec.validate()?;
        if bytes.len() != spec.fonts.len() {
            return Err("TEXT_FONT_BYTES_MISSING".into());
        }
        let mut faces = Vec::new();
        let mut ascent = 0f32;
        let mut line_height = 0f32;
        let mut family = Sha256::new();
        for (source, bytes) in spec.fonts.iter().zip(bytes) {
            if cancelled() {
                return Err("TEXT_FONT_CANCELLED".into());
            }
            if bytes.len() != source.bytes
                || format!("{:x}", Sha256::digest(&bytes)) != source.sha256
            {
                return Err("TEXT_FONT_CHANGED".into());
            }
            let mut raster = FontRef::try_from_slice_and_index(&bytes, source.index)
                .map_err(|_| "TEXT_FONT_INVALID")?;
            let axes = raster.variations();
            for (tag, value) in &source.variations {
                let key: [u8; 4] = tag.as_bytes().try_into().unwrap();
                if !axes
                    .iter()
                    .any(|a| a.tag == key && *value >= a.min_value && *value <= a.max_value)
                    || !raster.set_variation(&key, *value)
                {
                    return Err("TEXT_FONT_VARIATION".into());
                }
            }
            let upem = raster
                .units_per_em()
                .filter(|v| *v > 0.)
                .ok_or("TEXT_FONT_INVALID")?;
            ascent = ascent.max(raster.ascent_unscaled() / upem);
            line_height =
                line_height.max((raster.height_unscaled() + raster.line_gap_unscaled()) / upem);
            if !ascent.is_finite() || !line_height.is_finite() || line_height <= 0. {
                return Err("TEXT_FONT_INVALID".into());
            }
            let shared: Arc<dyn AsRef<[u8]> + Send + Sync> = Arc::new(Arc::clone(&bytes));
            let font = harfrust::Font::new(shared, source.index).ok_or("TEXT_FONT_INVALID")?;
            let font = font
                .instance_builder()
                .variations(source.variations.iter().map(|(tag, v)| {
                    harfrust::font::Variation::new(
                        harfrust::Tag::new(tag.as_bytes().try_into().unwrap()),
                        *v,
                    )
                }))
                .build();
            let mut hash = Sha256::new();
            hash.update(source.sha256.as_bytes());
            hash.update(source.index.to_le_bytes());
            for (tag, value) in &source.variations {
                hash.update(tag.as_bytes());
                hash.update(value.to_bits().to_le_bytes());
            }
            let key: [u8; 32] = hash.finalize().into();
            let identity = key.iter().map(|b| format!("{b:02x}")).collect::<String>();
            family.update(key);
            family.update((source.id.len() as u64).to_le_bytes());
            family.update(source.id.as_bytes());
            faces.push(Face {
                key,
                identity,
                bytes,
                source: source.clone(),
                font,
                plans: Mutex::new(HashMap::new()),
            });
        }
        let order = spec
            .fallback
            .iter()
            .map(|id| spec.fonts.iter().position(|f| &f.id == id).unwrap())
            .collect::<Vec<_>>();
        for i in &order {
            family.update((*i as u64).to_le_bytes());
        }
        family.update(spec.language.as_bytes());
        family.update([match spec.direction {
            Direction::Auto => 0,
            Direction::Ltr => 1,
            Direction::Rtl => 2,
        }]);
        for (tag, value) in &spec.features {
            family.update(tag.as_bytes());
            family.update(value.to_le_bytes());
        }
        let features = spec
            .features
            .iter()
            .map(|(tag, v)| {
                harfrust::Feature::new(
                    harfrust::Tag::new(tag.as_bytes().try_into().unwrap()),
                    *v,
                    ..,
                )
            })
            .collect();
        let language = harfrust::Language::new(&spec.language).ok_or("TEXT_LANGUAGE_INVALID")?;
        if cancelled() {
            return Err("TEXT_FONT_CANCELLED".into());
        }
        Ok(Arc::new(Self {
            faces,
            order,
            specification: spec,
            identity: format!("{:x}", family.finalize()),
            language,
            features,
            ascent,
            line_height,
        }))
    }
    pub fn identity(&self) -> &str {
        &self.identity
    }
    pub fn bytes(&self) -> usize {
        self.faces.iter().map(|f| f.bytes.len()).sum()
    }
    pub fn metrics(self: &Arc<Self>, face: &str, _reject: bool) -> Result<Metrics, String> {
        if face != self.specification.id {
            return Err("TEXT_FONT_SET_UNAVAILABLE".into());
        }
        Ok(Metrics {
            context: Some(Arc::clone(self) as Arc<dyn Measurement>),
            ..crate::metrics()
        })
    }
    pub fn missing(&self, text: &str, policy: MissingGlyph) -> Result<Vec<u32>, String> {
        use unicode_segmentation::UnicodeSegmentation;
        let mut missing = Vec::new();
        for cluster in text.graphemes(true) {
            if cluster.chars().all(|c| matches!(c, '\r' | '\n'))
                || self.order.iter().any(|i| {
                    cluster
                        .chars()
                        .all(|c| format_control(c) || self.faces[*i].supports(c))
                })
            {
                continue;
            }
            if policy == MissingGlyph::Reject {
                return Err("NATIVE_UI_GLYPH_UNAVAILABLE".into());
            }
            for c in cluster.chars() {
                if !missing.contains(&(c as u32)) {
                    missing.push(c as u32);
                }
            }
            if missing.len() > 256 {
                return Err("NATIVE_UI_DIAGNOSTIC_CAPACITY".into());
            }
        }
        Ok(missing)
    }
    pub(crate) fn face(&self, key: &str) -> Result<&Face, String> {
        self.faces
            .iter()
            .find(|f| f.identity == key)
            .ok_or_else(|| "TEXT_FONT_SET_STALE".into())
    }
}
pub(crate) fn format_control(c: char) -> bool {
    matches!(c,'\u{200b}'..='\u{200f}'|'\u{202a}'..='\u{202e}'|'\u{2060}'..='\u{206f}'|'\u{fe00}'..='\u{fe0f}'|'\u{e0100}'..='\u{e01ef}'|'\u{061c}'|'\u{00ad}')
}
