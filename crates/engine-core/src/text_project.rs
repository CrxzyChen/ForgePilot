//! Versioned, device-free project font and positioned text contracts.
use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, ops::Range};
#[derive(Debug, Clone, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct FaceSource {
    pub id: String,
    pub path: String,
    pub sha256: String,
    pub bytes: usize,
    pub index: u32,
    pub variations: BTreeMap<String, f32>,
}
#[derive(Debug, Clone, Copy, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Direction {
    Auto,
    Ltr,
    Rtl,
}
#[derive(Debug, Clone, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct FontSet {
    pub version: String,
    pub id: String,
    pub fonts: Vec<FaceSource>,
    pub fallback: Vec<String>,
    pub language: String,
    pub direction: Direction,
    pub features: BTreeMap<String, u32>,
}
impl FontSet {
    pub fn validate(&self) -> Result<(), String> {
        let bad = || "TEXT_FONT_SET_INVALID".to_owned();
        if self.version != "text-font-set/1"
            || !crate::semantic_id(&self.id)
            || self.fonts.is_empty()
            || self.fonts.len() > 16
            || self.fallback.is_empty()
            || self.fallback.len() > 16
            || self.language.is_empty()
            || self.language.len() > 63
            || !self
                .language
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'-')
            || self.features.len() > 32
            || self.features.keys().any(|k| !tag(k))
        {
            return Err(bad());
        }
        let mut ids = std::collections::BTreeSet::new();
        let mut total = 0usize;
        for f in &self.fonts {
            if !crate::semantic_id(&f.id)
                || !ids.insert(&f.id)
                || f.bytes == 0
                || f.bytes > 32 * 1024 * 1024
                || f.sha256.len() != 64
                || !f
                    .sha256
                    .bytes()
                    .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
                || f.path.len() > 1024
                || f.path
                    .chars()
                    .any(|c| c.is_control() || c == '\\' || c == ':')
                || f.path.split('/').any(|s| matches!(s, "" | "." | ".."))
                || f.variations.len() > 16
                || f.variations.iter().any(|(k, v)| !tag(k) || !v.is_finite())
            {
                return Err(bad());
            }
            total = total.checked_add(f.bytes).ok_or_else(bad)?;
        }
        if total > 64 * 1024 * 1024
            || self
                .fallback
                .iter()
                .collect::<std::collections::BTreeSet<_>>()
                .len()
                != self.fallback.len()
            || self.fallback.iter().any(|id| !ids.contains(id))
        {
            return Err(bad());
        }
        Ok(())
    }
}
fn tag(s: &str) -> bool {
    s.len() == 4 && s.bytes().all(|b| b.is_ascii_alphanumeric())
}
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Positioned {
    pub line: u16,
    pub face: String,
    pub glyph: u16,
    pub cluster: Range<usize>,
    pub x: f32,
    pub y: f32,
    pub advance: f32,
    pub rtl: bool,
}
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Cluster {
    pub source: Range<usize>,
    pub line: u16,
    pub left: f32,
    pub right: f32,
    pub rtl: bool,
    pub synthetic: bool,
}
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Shaped {
    pub font_set: String,
    pub glyphs: Vec<Positioned>,
    pub clusters: Vec<Cluster>,
    pub widths: Vec<f32>,
    pub baseline: f32,
    pub line_height: f32,
    pub size: f32,
}
impl Shaped {
    /// Logical UTF-8 offsets at shaped cluster boundaries; never a byte inside a scalar.
    pub fn caret(&self, line: u16, x: f32) -> Option<usize> {
        if !x.is_finite() {
            return None;
        }
        self.clusters
            .iter()
            .filter(|c| c.line == line && !c.synthetic)
            .flat_map(|c| {
                [
                    (c.left, if c.rtl { c.source.end } else { c.source.start }),
                    (c.right, if c.rtl { c.source.start } else { c.source.end }),
                ]
            })
            .min_by(|a, b| (a.0 - x).abs().total_cmp(&(b.0 - x).abs()))
            .map(|(_, offset)| offset)
    }
}
