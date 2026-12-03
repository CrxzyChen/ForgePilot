//! Device-free text values and explicitly injected measurement operations.
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum MissingGlyph {
    Replacement,
    Reject,
}

pub const DISPLAY_BYTES_LIMIT: usize = 3 * 65_536;

#[derive(Debug, Clone, Copy, Deserialize, Serialize, PartialEq, Eq)]
pub enum FlowVersion {
    #[serde(rename = "native-ui-text-flow/1")]
    V1,
}
#[derive(Debug, Clone, Copy, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Wrap {
    None,
    Word,
    Grapheme,
}
#[derive(Debug, Clone, Copy, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Overflow {
    Clip,
    Ellipsis,
}
#[derive(Debug, Clone, Copy, Deserialize, Serialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Flow {
    pub version: FlowVersion,
    pub wrap: Wrap,
    pub overflow: Overflow,
    pub max_lines: u16,
}
impl Flow {
    pub fn valid(self) -> bool {
        (1..=256).contains(&self.max_lines)
    }
}
/// Missing source field is handled by serde(default); explicit null is invalid.
pub fn deserialize_choice<'de, D: serde::Deserializer<'de>>(
    d: D,
) -> Result<Option<Flow>, D::Error> {
    Flow::deserialize(d).map(Some)
}
#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
pub enum LayoutVersion {
    #[serde(rename = "native-ui-text-layout/1")]
    V1,
    #[serde(rename = "native-ui-text-layout/2")]
    V2,
}
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct DisplayLayout {
    pub version: LayoutVersion,
    pub text: String,
    pub lines: u16,
    pub truncated: bool,
    #[serde(skip)]
    pub shaped: Option<std::sync::Arc<crate::text_project::Shaped>>,
}
#[derive(Debug)]
pub struct Glyph {
    pub texture_key: String,
    pub advance: f32,
    pub offset: [f32; 2],
    pub width: u32,
    pub height: u32,
    pub alpha: Box<[u8]>,
}

/// Stateless cold/invalidated-node measurement. No global service lookup or cache owner.
#[derive(Clone, Debug)]
pub struct Metrics {
    pub context: Option<std::sync::Arc<dyn Measurement>>,
    pub prepare: fn(&str, Flow, f32, f64, f64, MissingGlyph) -> Result<DisplayLayout, String>,
    pub measure_height:
        fn(&str, Flow, f32, f64, MissingGlyph) -> Result<(DisplayLayout, f64), String>,
}
pub trait Measurement: std::fmt::Debug + Send + Sync {
    fn layout(
        &self,
        text: &str,
        flow: Flow,
        size: f32,
        width: f64,
        height: Option<f64>,
        policy: MissingGlyph,
    ) -> Result<(DisplayLayout, f64), String>;
}
impl Metrics {
    pub fn layout(
        &self,
        text: &str,
        flow: Flow,
        size: f32,
        width: f64,
        height: f64,
        policy: MissingGlyph,
    ) -> Result<DisplayLayout, String> {
        match &self.context {
            Some(c) => c
                .layout(text, flow, size, width, Some(height), policy)
                .map(|r| r.0),
            None => (self.prepare)(text, flow, size, width, height, policy),
        }
    }
    pub fn height(
        &self,
        text: &str,
        flow: Flow,
        size: f32,
        width: f64,
        policy: MissingGlyph,
    ) -> Result<(DisplayLayout, f64), String> {
        match &self.context {
            Some(c) => c.layout(text, flow, size, width, None, policy),
            None => (self.measure_height)(text, flow, size, width, policy),
        }
    }
}
