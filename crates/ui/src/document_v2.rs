//! R16 document admission and viewport-specific, indexed layout.
//!
//! This internal API does not register project/catalog/session protocol versions.
//! Source and viewport changes compile all geometry once. Scrolling visits only
//! selected row subtrees; source order, including invisible row slots, is stable.
use crate::{Rect, anchored, document::DocumentError, interaction::Control, list_range};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
mod container;
mod geometry;
pub mod retained;
pub mod style;

#[derive(Debug, Clone, Copy, Deserialize, PartialEq, Eq)]
enum Version {
    #[serde(rename = "native-ui-document/2")]
    V2,
}

// A nullable field is still required. Plain Option<T> would admit omitted fields.
#[derive(Debug, Clone, Deserialize)]
#[serde(transparent)]
struct Required<T>(Option<T>);

fn required<'de, D: serde::Deserializer<'de>, T: Deserialize<'de>>(
    deserializer: D,
) -> Result<Required<T>, D::Error> {
    Required::deserialize(deserializer)
}

#[derive(Debug, Clone, Copy, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Kind {
    Panel,
    Button,
    Label,
    Image,
}

#[derive(Debug, Clone, Copy, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Align {
    Left,
    Center,
    Right,
}

#[derive(Debug, Clone, Copy, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct TextStyle {
    pub size: f64,
    pub align: Align,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "crate::text::deserialize_choice"
    )]
    pub flow: Option<crate::text::Flow>,
}

#[derive(Debug, Clone, Copy, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ImageFit {
    Contain,
    Stretch,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Image {
    pub resource: String,
    pub fit: ImageFit,
}

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(deny_unknown_fields)]
struct FixedList {
    row_height: f64,
}

#[derive(Debug, Clone, Copy, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum MissingFace {
    BundledDefault,
    Reject,
}

pub use ai_game_core::text::MissingGlyph;

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Font {
    pub face: String,
    pub missing_face: MissingFace,
    pub missing_glyph: MissingGlyph,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
struct Node {
    id: String,
    #[serde(deserialize_with = "required")]
    parent: Required<String>,
    kind: Kind,
    anchors_min: [f64; 2],
    anchors_max: [f64; 2],
    offsets: [f64; 4],
    visible: bool,
    enabled: bool,
    clip_children: bool,
    text: String,
    #[serde(deserialize_with = "required")]
    text_style: Required<TextStyle>,
    #[serde(deserialize_with = "required")]
    image: Required<Image>,
    #[serde(deserialize_with = "required")]
    fixed_list: Required<FixedList>,
    #[serde(default)]
    style: Option<String>,
    #[serde(default, deserialize_with = "container::choice")]
    layout: Option<container::Container>,
    #[serde(default, deserialize_with = "container::choice")]
    layout_item: Option<container::Item>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
struct Source {
    version: Version,
    font: Font,
    #[serde(default)]
    theme: Option<Theme>,
    #[serde(default)]
    styles: Option<style::Sheet>,
    nodes: Vec<Node>,
}

/// Optional, versioned document-owned linear RGBA palette. No shell theme leaks into games.
#[derive(Debug, Clone, Copy, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Theme {
    version: ThemeVersion,
    pub panel: [f32; 4],
    pub button: [f32; 4],
    pub focused: [f32; 4],
    pub text: [f32; 4],
}
#[derive(Debug, Clone, Copy, Deserialize, Serialize)]
enum ThemeVersion {
    #[serde(rename = "native-ui-theme/1")]
    V1,
}
impl Default for Theme {
    fn default() -> Self {
        Self {
            version: ThemeVersion::V1,
            panel: [0.09, 0.14, 0.17, 1.],
            button: [0.2, 0.29, 0.35, 1.],
            focused: [0.42, 0.51, 0.3, 1.],
            text: [1.; 4],
        }
    }
}

/// Validated, owned source. Indices and row slots never cross the public protocol.
#[derive(Debug, Clone)]
pub struct Document {
    metrics: Result<ai_game_core::text::Metrics, String>,
    source: Source,
    index: BTreeMap<String, usize>,
    parents: Vec<Option<usize>>,
    children: Vec<Vec<usize>>,
    roots: Vec<usize>,
    list_owner: Vec<Option<usize>>,
    row_slot: Vec<Option<usize>>,
    row_root: Vec<Option<usize>>,
}

/// Borrowed cold admission view: semantic source values only, never storage
/// indices, renderer handles or mutable source access.
#[derive(Debug, Clone, Copy)]
pub struct SourceNode<'a> {
    pub id: &'a str,
    pub kind: Kind,
    pub text: &'a str,
    pub text_style: Option<TextStyle>,
    pub image: Option<&'a Image>,
}

fn semantic(value: &str) -> bool {
    let Some((namespace, local)) = value.split_once(':') else {
        return false;
    };
    value.len() <= 256
        && namespace
            .bytes()
            .next()
            .is_some_and(|b| b.is_ascii_lowercase())
        && namespace
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_' || b == b'-')
        && local
            .bytes()
            .next()
            .is_some_and(|b| b.is_ascii_lowercase() || b.is_ascii_digit())
        && local
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b"_./-".contains(&b))
}

impl Document {
    /// # Errors
    /// Rejects unknown/omitted fields, bad topology, kinds, source budgets and
    /// list slot declarations. Font availability is selected by the injected provider;
    /// resource admission remains a delivery responsibility.
    #[allow(clippy::float_cmp)] // Frozen row grammar requires exact [0,0]/[1,0]/zero offsets.
    pub fn parse(
        bytes: &[u8],
        select_metrics: impl FnOnce(&str, bool) -> Result<ai_game_core::text::Metrics, String>,
    ) -> Result<Self, DocumentError> {
        if bytes.len() > 4 * 1024 * 1024 {
            return Err(DocumentError::InvalidSource);
        }
        let source: Source =
            serde_json::from_slice(bytes).map_err(|_| DocumentError::InvalidSource)?;
        let Version::V2 = source.version;
        if source.styles.as_ref().is_some_and(|s| !s.valid()) {
            return Err(DocumentError::InvalidSource);
        }
        for node in &source.nodes {
            if let Some(id) = &node.style {
                if !semantic(id)
                    || source
                        .styles
                        .as_ref()
                        .is_none_or(|s| !s.rules.contains_key(id))
                {
                    return Err(DocumentError::InvalidNode(node.id.clone()));
                }
            }
        }
        if let Some(theme) = source.theme {
            let ThemeVersion::V1 = theme.version;
            if [theme.panel, theme.button, theme.focused, theme.text]
                .iter()
                .flatten()
                .any(|n| !n.is_finite() || *n < 0. || *n > 1.)
            {
                return Err(DocumentError::InvalidSource);
            }
        }
        if source.nodes.len() > 4096 || !semantic(&source.font.face) {
            return Err(DocumentError::InvalidSource);
        }
        let mut result = Self {
            metrics: select_metrics(
                &source.font.face,
                source.font.missing_face == MissingFace::Reject,
            ),
            children: vec![Vec::new(); source.nodes.len()],
            source,
            index: BTreeMap::new(),
            parents: Vec::new(),
            roots: Vec::new(),
            list_owner: Vec::new(),
            row_slot: Vec::new(),
            row_root: Vec::new(),
        };
        let mut text_bytes = 0_usize;
        for (i, node) in result.source.nodes.iter().enumerate() {
            let invalid = || DocumentError::InvalidNode(node.id.clone());
            let parent = node
                .parent
                .0
                .as_ref()
                .map(|id| result.index.get(id).copied().ok_or_else(invalid))
                .transpose()?;
            text_bytes = text_bytes.saturating_add(node.text.len());
            node.validate_fields()?;
            if result.index.contains_key(&node.id) || text_bytes > 65536 {
                return Err(invalid());
            }
            let owner = parent.and_then(|p| {
                if result.source.nodes[p].fixed_list.0.is_some() {
                    Some(p)
                } else {
                    result.list_owner[p]
                }
            });
            let managed = parent.is_some_and(|p| result.source.nodes[p].layout.is_some());
            if managed != node.layout_item.is_some()
                || node.layout_item.is_some_and(|item| {
                    !item.valid()
                        || node.anchors_min != [0.0; 2]
                        || node.anchors_max != [0.0; 2]
                        || node.offsets != [0.0; 4]
                })
                || node.layout.as_ref().is_some_and(|layout| {
                    !layout.valid()
                        || node.kind != Kind::Panel
                        || !node.clip_children
                        || node.fixed_list.0.is_some()
                        || owner.is_some()
                })
            {
                return Err(invalid());
            }
            if node.fixed_list.0.is_some_and(|list| {
                !node.clip_children
                    || owner.is_some()
                    || !list.row_height.is_finite()
                    || list.row_height <= 0.0
                    || list.row_height > super::LIMIT
            }) {
                return Err(invalid());
            }
            let mut slot = None;
            if let Some(p) = parent {
                if result.source.nodes[p].fixed_list.0.is_some() {
                    if node.anchors_min != [0.0, 0.0]
                        || node.anchors_max != [1.0, 0.0]
                        || node.offsets != [0.0; 4]
                    {
                        return Err(invalid());
                    }
                    slot = Some(result.children[p].len());
                }
                result.children[p].push(i);
            } else {
                result.roots.push(i);
            }
            result.index.insert(node.id.clone(), i);
            result.parents.push(parent);
            result.list_owner.push(owner);
            result.row_slot.push(slot);
            result.row_root.push(if slot.is_some() {
                Some(i)
            } else {
                parent.and_then(|p| result.row_root[p])
            });
        }
        for (i, node) in result.source.nodes.iter().enumerate() {
            if node
                .layout_item
                .is_some_and(container::Item::content_height)
                && (!matches!(node.kind, Kind::Label | Kind::Button)
                    || !result.children[i].is_empty()
                    || node.text_style.0.is_none_or(|style| style.flow.is_none())
                    || result.parents[i]
                        .and_then(|p| result.source.nodes[p].layout.as_ref())
                        .is_none_or(|parent| !parent.supports_content_height()))
            {
                return Err(DocumentError::InvalidNode(node.id.clone()));
            }
            if let Some(list) = node.fixed_list.0 {
                list_range(result.children[i].len(), list.row_height, 0.0, 0.0)
                    .map_err(|_| DocumentError::InvalidNode(node.id.clone()))?;
            }
        }
        Ok(result)
    }

    #[must_use]
    pub fn font(&self) -> &Font {
        &self.source.font
    }
    pub fn theme(&self) -> Theme {
        self.source.theme.unwrap_or_default()
    }
    /// Optional authored thumb art for analog buttons, in source paint order.
    pub fn button_image_children(&self) -> impl Iterator<Item = (&str, &str)> {
        self.source.nodes.iter().enumerate().filter_map(|(i, node)| {
            if node.kind != Kind::Button {
                return None;
            }
            let image = self.children[i].iter().map(|&child| &self.source.nodes[child])
                .find(|child| child.kind == Kind::Image)?;
            Some((node.id.as_str(), image.id.as_str()))
        })
    }
    #[must_use]
    pub fn source_nodes(&self) -> impl ExactSizeIterator<Item = SourceNode<'_>> {
        self.source.nodes.iter().map(|node| SourceNode {
            id: &node.id,
            kind: node.kind,
            text: &node.text,
            text_style: node.text_style.0,
            image: node.image.0.as_ref(),
        })
    }

    /// Cold/viewport-change admission validates *all* geometry, including rows
    /// outside the initial window and both ends of each legal scroll interval.
    /// # Errors
    /// Rejects invalid viewport or any out-of-budget derived rectangle.
    pub fn prepare(self, viewport: Rect) -> Result<Layout, DocumentError> {
        self.prepare_reusing(viewport, None)
    }

    // Called only with the same admitted document on viewport invalidation.
    fn prepare_reusing(
        self,
        viewport: Rect,
        previous: Option<&Layout>,
    ) -> Result<Layout, DocumentError> {
        Rect::new(viewport.x, viewport.y, viewport.width, viewport.height)
            .map_err(|_| DocumentError::InvalidLayout("viewport".into()))?;
        let count = self.source.nodes.len();
        let containers: Vec<_> = self
            .source
            .nodes
            .iter()
            .map(|node| node.layout.as_ref().map(|c| c.select(viewport.width)))
            .collect();
        let mut bounds = Vec::with_capacity(count);
        let mut clips = Vec::with_capacity(count);
        let mut assigned = vec![None; count];
        let mut heights = vec![None; count];
        let mut measured = vec![None; count];
        let mut max_scroll = BTreeMap::new();
        for (i, node) in self.source.nodes.iter().enumerate() {
            let invalid = || DocumentError::InvalidLayout(node.id.clone());
            let parent = self.parents[i].map_or(viewport, |p| bounds[p]);
            let rect = self.node_rect(i, parent, assigned[i])?;
            for (child, allocated) in self.child_rects(i, rect, containers[i], |child, width| {
                if let Some(old) = previous.filter(|old| old.bounds[child].width == width) {
                    measured[child] = old.text_layouts[child].clone();
                    heights[child] = old.intrinsic_heights[child];
                } else {
                    let (display, height) =
                        self.measure_content_height(child, &self.source.nodes[child].text, width)?;
                    measured[child] = Some(display);
                    heights[child] = Some(height);
                }
                heights[child].ok_or_else(invalid)
            })? {
                assigned[child] = Some(allocated);
            }
            if let Some(limit) = self.scroll_limit(i, rect)? {
                max_scroll.insert(i, limit);
            }
            if let Some(owner) = self.list_owner[i] {
                Rect::new(rect.x, rect.y - max_scroll[&owner], rect.width, rect.height)
                    .map_err(|_| invalid())?;
            }
            clips.push(self.clip(i, rect, viewport, self.parents[i].map(|p| clips[p]))?);
            bounds.push(rect);
        }
        let mut layout = Layout {
            document: self,
            viewport,
            bounds,
            clips,
            containers,
            intrinsic_heights: heights,
            max_scroll,
            text_layouts: measured,
            display_bytes: 0,
        };
        for (i, node) in layout.document.source.nodes.iter().enumerate() {
            if layout.text_layouts[i].is_none() {
                layout.text_layouts[i] = if previous.is_some_and(|old| {
                    old.bounds[i].width == layout.bounds[i].width
                        && old.bounds[i].height == layout.bounds[i].height
                }) {
                    previous.unwrap().text_layouts[i].clone()
                } else {
                    layout.prepare_text(i, &node.text)?
                };
            }
            layout.display_bytes += layout.text_layouts[i].as_ref().map_or(0, |p| p.text.len());
        }
        if layout.display_bytes > crate::text::DISPLAY_BYTES_LIMIT {
            return Err(DocumentError::InvalidSource);
        }
        Ok(layout)
    }

    fn flow_padding(&self, i: usize) -> [f64; 4] {
        self.source.nodes[i]
            .style
            .as_ref()
            .and_then(|id| self.source.styles.as_ref()?.rules.get(id))
            .map_or([0.; 4], |style| style.padding)
    }
    fn text_metrics(&self, i: usize) -> Result<&ai_game_core::text::Metrics, DocumentError> {
        self.metrics
            .as_ref()
            .map_err(|_| DocumentError::InvalidLayout(self.source.nodes[i].id.clone()))
    }
    fn measure_content_height(
        &self,
        i: usize,
        text: &str,
        width: f64,
    ) -> Result<(std::sync::Arc<crate::text::DisplayLayout>, f64), DocumentError> {
        let node = &self.source.nodes[i];
        let invalid = || DocumentError::InvalidLayout(node.id.clone());
        let metrics = self.text_metrics(i)?;
        let style = node.text_style.0.ok_or_else(invalid)?;
        let flow = style.flow.ok_or_else(invalid)?;
        let [top, right, bottom, left] = self.flow_padding(i);
        let (display, height) = metrics.height(
            text,
            flow,
            style.size as f32,
            (width - left - right).max(0.),
            self.font().missing_glyph,
        )
        .map_err(|_| invalid())?;
        let minimum = node.layout_item.ok_or_else(invalid)?.minimum_height();
        Ok((
            std::sync::Arc::new(display),
            minimum.max(height + top + bottom),
        ))
    }
    fn prepare_text_at(
        &self,
        i: usize,
        text: &str,
        bounds: Rect,
    ) -> Result<Option<std::sync::Arc<crate::text::DisplayLayout>>, DocumentError> {
        let node = &self.source.nodes[i];
        let Some(style) = node.text_style.0 else {
            return Ok(None);
        };
        let Some(flow) = style.flow else {
            return Ok(None);
        };
        let metrics = self.text_metrics(i)?;
        let [top, right, bottom, left] = self.flow_padding(i);
        metrics.layout(
            text,
            flow,
            style.size as f32,
            (bounds.width - left - right).max(0.),
            (bounds.height - top - bottom).max(0.),
            self.font().missing_glyph,
        )
        .map(|display| Some(std::sync::Arc::new(display)))
        .map_err(|_| DocumentError::InvalidLayout(node.id.clone()))
    }
}

// Source admission limits slots to4096, so this integer conversion is exact.
#[allow(clippy::cast_precision_loss)]
fn row_offset(slot: usize, height: f64) -> f64 {
    slot as f64 * height
}

#[derive(Debug)]
pub struct Layout {
    document: Document,
    viewport: Rect,
    bounds: Vec<Rect>,
    clips: Vec<geometry::Clip>,
    containers: Vec<Option<container::Allocation>>,
    intrinsic_heights: Vec<Option<f64>>,
    max_scroll: BTreeMap<usize, f64>,
    text_layouts: Vec<Option<std::sync::Arc<crate::text::DisplayLayout>>>,
    display_bytes: usize,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct ResolvedNode {
    pub id: String,
    pub kind: Kind,
    pub bounds: Rect,
    pub clipped: Rect,
    pub visible: bool,
    pub enabled: bool,
    pub text: String,
    pub text_style: Option<TextStyle>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text_layout: Option<std::sync::Arc<crate::text::DisplayLayout>>,
    pub image: Option<Image>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub style: Option<style::Style>,
}

impl ResolvedNode {
    #[must_use]
    pub fn control(&self) -> Option<Control> {
        (self.kind == Kind::Button).then(|| Control {
            id: self.id.clone(),
            bounds: self.clipped,
            visible: self.visible,
            enabled: self.enabled,
        })
    }
}

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LayoutWork {
    pub layout_nodes: u64,
    pub range_selections: u64,
}

#[derive(Debug)]
pub struct Projection {
    pub nodes: Vec<ResolvedNode>,
    pub scroll: BTreeMap<String, f64>,
    pub work: LayoutWork,
}

impl Layout {
    fn prepare_text(
        &self,
        i: usize,
        text: &str,
    ) -> Result<Option<std::sync::Arc<crate::text::DisplayLayout>>, DocumentError> {
        self.document.prepare_text_at(i, text, self.bounds[i])
    }

    #[must_use]
    pub fn font(&self) -> &Font {
        self.document.font()
    }

    /// O(visible row subtrees + non-list nodes), plus ordered publication. Cold
    /// validated source/index/rectangles are reused; no invisible row scan.
    /// # Errors
    /// Rejects unknown/non-list IDs and invalid offsets before returning a view.
    pub fn project(&self, requested: &BTreeMap<String, f64>) -> Result<Projection, DocumentError> {
        let mut offsets = BTreeMap::new();
        let mut scroll = BTreeMap::new();
        for (id, offset) in requested {
            let invalid = || DocumentError::InvalidNode(id.clone());
            let i = *self.document.index.get(id).ok_or_else(invalid)?;
            let limit = self.max_scroll.get(&i).ok_or_else(invalid)?;
            if !offset.is_finite() || *offset < 0.0 || *offset > super::LIMIT {
                return Err(invalid());
            }
            let actual = offset.min(*limit);
            if actual > 0.0 {
                offsets.insert(i, actual);
                scroll.insert(id.clone(), actual);
            }
        }
        // Explicit stack avoids stack overflow on a valid4096-deep authored tree.
        let pending: Vec<_> = self
            .document
            .roots
            .iter()
            .rev()
            .map(|&i| (i, self.viewport, true, true))
            .collect();
        self.project_pending(pending, &offsets, scroll)
    }

    fn project_list(
        &self,
        i: usize,
        clip: Rect,
        state: [bool; 2],
        offset: f64,
    ) -> Result<Projection, DocumentError> {
        self.project_pending(
            vec![(i, clip, state[0], state[1])],
            &BTreeMap::from([(i, offset)]),
            BTreeMap::new(),
        )
    }

    fn project_pending(
        &self,
        mut pending: Vec<(usize, Rect, bool, bool)>,
        offsets: &BTreeMap<usize, f64>,
        scroll: BTreeMap<String, f64>,
    ) -> Result<Projection, DocumentError> {
        let mut nodes = BTreeMap::new();
        let mut work = LayoutWork::default();
        while let Some((i, parent_clip, visible, enabled)) = pending.pop() {
            let node = &self.document.source.nodes[i];
            let mut bounds = self.bounds[i];
            if let Some(owner) = self.document.list_owner[i] {
                bounds.y -= offsets.get(&owner).copied().unwrap_or(0.0);
            }
            let clipped = bounds
                .intersect(parent_clip)
                .map_err(|_| DocumentError::InvalidLayout(node.id.clone()))?;
            let visible = visible && node.visible;
            let enabled = enabled && node.enabled;
            let child_clip = if node.clip_children {
                clipped
            } else {
                parent_clip
            };
            work.layout_nodes += 1;
            nodes.insert(
                i,
                ResolvedNode {
                    id: node.id.clone(),
                    kind: node.kind,
                    bounds,
                    clipped,
                    visible,
                    enabled,
                    text: node.text.clone(),
                    text_style: node.text_style.0,
                    text_layout: self.text_layouts[i].clone(),
                    image: node.image.0.clone(),
                    style: node
                        .style
                        .as_ref()
                        .and_then(|id| self.document.source.styles.as_ref()?.rules.get(id))
                        .copied(),
                },
            );
            let children = &self.document.children[i];
            let selected = if let Some(list) = node.fixed_list.0 {
                work.range_selections += 1;
                if !visible || clipped.width == 0.0 || clipped.height == 0.0 {
                    &children[0..0]
                } else {
                    let offset = offsets.get(&i).copied().unwrap_or(0.0);
                    let window = clipped_rows(
                        children.len(),
                        list.row_height,
                        offset + clipped.y - bounds.y,
                        clipped.height,
                    );
                    &children[window]
                }
            } else {
                children.as_slice()
            };
            pending.extend(
                selected
                    .iter()
                    .rev()
                    .map(|&child| (child, child_clip, visible, enabled)),
            );
        }
        Ok(Projection {
            nodes: nodes.into_values().collect(),
            scroll,
            work,
        })
    }
}

#[cfg(test)]
mod tests;

impl Node {
    fn validate_fields(&self) -> Result<(), DocumentError> {
        let unit = Rect {
            x: 0.0,
            y: 0.0,
            width: 1.0,
            height: 1.0,
        };
        let kind_valid = match self.kind {
            Kind::Panel => {
                self.text.is_empty() && self.text_style.0.is_none() && self.image.0.is_none()
            }
            Kind::Button | Kind::Label => {
                self.text_style.0.is_some_and(|s| {
                    s.size.is_finite()
                        && (8.0..=96.0).contains(&s.size)
                        && s.flow.is_none_or(crate::text::Flow::valid)
                }) && self.image.0.is_none()
                    && self.fixed_list.0.is_none()
            }
            Kind::Image => {
                self.text.is_empty()
                    && self.text_style.0.is_none()
                    && self.fixed_list.0.is_none()
                    && self
                        .image
                        .0
                        .as_ref()
                        .is_some_and(|image| semantic(&image.resource))
            }
        };
        if !kind_valid
            || self.id.is_empty()
            || self.id.len() > 256
            || self.id.chars().any(char::is_control)
            || anchored(unit, self.anchors_min, self.anchors_max, [0.0; 4]).is_err()
            || self
                .offsets
                .iter()
                .any(|v| !v.is_finite() || v.abs() > super::LIMIT)
        {
            return Err(DocumentError::InvalidNode(self.id.clone()));
        }
        Ok(())
    }
}

// The parent scroll is already clamped. Clipping moves the visible interval;
// clamping it again would incorrectly pull short, fully clipped content back in.
// Inputs are finite validated geometry, and conversion is bounded by4096 rows.
#[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
fn clipped_rows(
    count: usize,
    height: f64,
    start: f64,
    visible_height: f64,
) -> std::ops::Range<usize> {
    let first = (start / height).floor() as usize;
    let end = ((start + visible_height) / height).ceil() as usize;
    first.min(count)..end.min(count)
}
