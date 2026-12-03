//! Owned v2 retained layout and semantic membership deltas. Protocol/version
//! stamping and source/resource admission remain the host/session's responsibility.
use super::{Document, DocumentError, Kind, Layout, Projection, ResolvedNode};
use crate::{
    Rect,
    interaction::{Input, Interaction, Routed},
};
use serde::Serialize;
use std::collections::{BTreeMap, BTreeSet};
#[cfg(test)]
mod container_tests;
#[cfg(test)]
mod content_height_tests;
mod navigation;
mod reflow;
mod state;
#[cfg(test)]
mod text_flow_tests;
mod viewport;
use navigation::Reveal;

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Work {
    pub layout_nodes: u64,
    pub state_nodes: u64,
    pub range_selections: u64,
    pub max_visible_nodes: usize,
}

const SAFE_INTEGER: u64 = 9_007_199_254_740_991;

/// Internal delta. The ordered protocol envelope is installed separately.
#[derive(Debug, Default, PartialEq)]
pub struct Delta {
    pub updates: Vec<ResolvedNode>,
    pub removed: Vec<String>,
    pub order: Option<Vec<String>>,
}

#[derive(Debug)]
pub struct RetainedLayout {
    layout: Layout,
    nodes: Vec<ResolvedNode>,
    index: BTreeMap<String, usize>,
    scroll: BTreeMap<String, f64>,
    interaction: Interaction,
    deferred_controls: bool,
    pending_focus: Option<String>,
    text_bytes: usize,
    work: Option<Work>,
    effective: Vec<[bool; 2]>,
    reveal: Vec<Option<Reveal>>,
    navigation: BTreeSet<usize>,
}

impl RetainedLayout {
    /// # Errors
    /// Validates the complete source and geometry before creating live state.
    pub fn new(
        source: &[u8],
        viewport: Rect,
        observe_work: bool,
        select_metrics: impl FnOnce(&str, bool) -> Result<ai_game_core::text::Metrics, String>,
    ) -> Result<Self, DocumentError> {
        let layout = Document::parse(source, select_metrics)?.prepare(viewport)?;
        let text_bytes = layout
            .document
            .source
            .nodes
            .iter()
            .map(|n| n.text.len())
            .sum();
        let mut projection = layout.project(&BTreeMap::new())?;
        let effective = inherited_state(&layout);
        let reveal = navigation::geometry(&layout)?;
        // Geometry admission and focus geometry each visit every source node
        // on this explicit cold path; retained projection is counted separately.
        projection.work.layout_nodes += 2 * layout.document.source.nodes.len() as u64;
        let navigation = reveal
            .iter()
            .enumerate()
            .filter_map(|(i, item)| (item.is_some() && effective[i] == [true, true]).then_some(i))
            .collect();
        let mut result = Self {
            layout,
            nodes: Vec::new(),
            index: BTreeMap::new(),
            scroll: BTreeMap::new(),
            interaction: Interaction::default(),
            deferred_controls: false,
            pending_focus: None,
            text_bytes,
            work: observe_work.then(Work::default),
            effective,
            reveal,
            navigation,
        };
        result.commit(projection)?;
        Ok(result)
    }

    #[must_use]
    pub fn nodes(&self) -> &[ResolvedNode] {
        &self.nodes
    }

    #[must_use]
    pub fn work(&self) -> Option<Work> {
        self.work
    }

    /// The presenter owns visibility; prepared geometry does not replace hit targets.
    pub fn defer_controls(&mut self) {
        self.deferred_controls = true;
        self.interaction.replace(vec![]).expect("empty controls");
    }
    pub fn present_controls(
        &mut self,
        controls: Vec<crate::interaction::Control>,
    ) -> Result<(), DocumentError> {
        self.interaction
            .replace(controls)
            .map_err(|_| DocumentError::InvalidSource)?;
        if let Some(id) = self.pending_focus.take() {
            self.interaction.focus_control(&id);
        }
        Ok(())
    }
    #[must_use]
    pub fn focused(&self) -> Option<&str> {
        self.interaction.focused()
    }

    #[must_use]
    pub fn pressed(&self) -> Option<&str> {
        self.interaction.pressed()
    }

    #[must_use]
    pub fn theme(&self) -> super::Theme {
        self.layout.document.theme()
    }

    /// Bounded observation of retained members in caller order. Offscreen rows
    /// remain source state, but are unavailable as presentation records.
    /// # Errors
    /// Rejects more than256 IDs, duplicates and non-retained/unknown IDs.
    pub fn observe(&self, ids: &[String]) -> Result<Vec<&ResolvedNode>, DocumentError> {
        if ids.len() > 256 {
            return Err(DocumentError::InvalidSource);
        }
        let mut seen = BTreeSet::new();
        ids.iter()
            .map(|id| {
                if !seen.insert(id) {
                    return Err(DocumentError::InvalidNode(id.clone()));
                }
                self.index
                    .get(id)
                    .map(|&i| &self.nodes[i])
                    .ok_or_else(|| DocumentError::InvalidNode(id.clone()))
            })
            .collect()
    }

    /// Lower-level visible-control routing; `route` adds semantic list traversal.
    pub fn route_visible(&mut self, input: Input) -> Routed {
        self.interaction.route(input)
    }

    /// Only explicit scroll changes compute geometry. Clamped repeat requests
    /// are O(log N), returning an empty delta without touching layout or capture.
    /// # Errors
    /// Invalid offsets/IDs reject before any live mutation.
    #[allow(clippy::float_cmp)] // Exact request identity preserves fractional scrolls.
    pub fn scroll(&mut self, id: &str, offset: f64) -> Result<Delta, DocumentError> {
        let invalid = || DocumentError::InvalidNode(id.into());
        let i = self.layout.document.index.get(id).ok_or_else(invalid)?;
        let limit = self.layout.max_scroll.get(i).ok_or_else(invalid)?;
        if !offset.is_finite() || !(0.0..=crate::LIMIT).contains(&offset) {
            return Err(invalid());
        }
        let actual = offset.min(*limit);
        if self.scroll.get(id).copied().unwrap_or(0.0) == actual {
            return Ok(Delta::default());
        }
        let mut requested = self.scroll.clone();
        requested.insert(id.into(), actual);
        let projection = self.layout.project(&requested)?;
        self.commit(projection)
    }

    /// A text-only write changes the addressed source and, if retained, its one
    /// presentation record. Invisible rows retain the text for later admission.
    /// Content-height leaves update their one derived rectangle when required;
    /// other text has no geometry work. No whole-tree walk or control replacement.
    /// # Errors
    /// Rejects unknown IDs, non-text kinds and aggregate UTF-8 overflow atomically.
    pub fn patch_text(&mut self, id: &str, text: String) -> Result<Delta, DocumentError> {
        let i = *self
            .layout
            .document
            .index
            .get(id)
            .ok_or_else(|| DocumentError::InvalidNode(id.into()))?;
        if !matches!(
            self.layout.document.source.nodes[i].kind,
            Kind::Button | Kind::Label
        ) {
            return Err(DocumentError::InvalidNode(id.into()));
        }
        self.patch_states([(
            id,
            crate::session::StatePatch {
                text: Some(text),
                visible: None,
                enabled: None,
            },
        )])
    }

    fn commit(&mut self, projection: Projection) -> Result<Delta, DocumentError> {
        let work = self.next_work(
            projection.work.layout_nodes,
            0,
            projection.work.range_selections,
            projection.nodes.len(),
        )?;
        let index: BTreeMap<_, _> = projection
            .nodes
            .iter()
            .enumerate()
            .map(|(i, n)| (n.id.clone(), i))
            .collect();
        let removed: Vec<_> = self
            .nodes
            .iter()
            .filter(|n| !index.contains_key(&n.id))
            .map(|n| n.id.clone())
            .collect();
        let updates: Vec<_> = projection
            .nodes
            .iter()
            .filter(|n| self.index.get(&n.id).is_none_or(|&i| self.nodes[i] != **n))
            .cloned()
            .collect();
        let membership_changed = !removed.is_empty()
            || projection
                .nodes
                .iter()
                .any(|n| !self.index.contains_key(&n.id));
        let order =
            membership_changed.then(|| projection.nodes.iter().map(|n| n.id.clone()).collect());
        // Interaction validates the entire candidate before mutating capture.
        if !self.deferred_controls {
            self.interaction
                .replace(
                    projection
                        .nodes
                        .iter()
                        .filter_map(ResolvedNode::control)
                        .collect(),
                )
                .map_err(|_| DocumentError::InvalidSource)?;
        }
        self.work = work;
        self.nodes = projection.nodes;
        self.index = index;
        self.scroll = projection.scroll;
        Ok(Delta {
            updates,
            removed,
            order,
        })
    }

    fn next_work(
        &self,
        layout: u64,
        state: u64,
        ranges: u64,
        retained: usize,
    ) -> Result<Option<Work>, DocumentError> {
        self.work
            .map(|work| {
                let add = |a: u64, b: u64| {
                    a.checked_add(b)
                        .filter(|sum| *sum <= SAFE_INTEGER)
                        .ok_or(DocumentError::InvalidSource)
                };
                Ok(Work {
                    layout_nodes: add(work.layout_nodes, layout)?,
                    state_nodes: add(work.state_nodes, state)?,
                    range_selections: add(work.range_selections, ranges)?,
                    max_visible_nodes: work.max_visible_nodes.max(retained),
                })
            })
            .transpose()
    }
}

fn inherited_state(layout: &Layout) -> Vec<[bool; 2]> {
    let mut states: Vec<[bool; 2]> = Vec::with_capacity(layout.document.source.nodes.len());
    for (i, node) in layout.document.source.nodes.iter().enumerate() {
        let parent = layout.document.parents[i].map_or([true, true], |p| states[p]);
        states.push([parent[0] && node.visible, parent[1] && node.enabled]);
    }
    states
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::session::StatePatch;
    #[test]
    fn safe_counter_exhaustion_rejects_without_committing_source_or_capture() {
        let bytes = serde_json::to_vec(&super::super::tests::fixture()).unwrap();
        let mut ui = RetainedLayout::new(
            &bytes,
            Rect::new(0.0, 0.0, 1280.0, 720.0).unwrap(),
            true,
            ai_game_text::select_metrics,
        )
        .unwrap();
        ui.route(Input::PointerDown([35.0, 55.0])).unwrap();
        ui.work.as_mut().unwrap().state_nodes = SAFE_INTEGER;
        let old = ui.nodes.clone();
        let text = ui.layout.document.source.nodes[2].text.clone();
        let work = ui.work;
        assert!(ui.patch_text("row:0", "rejected".into()).is_err());
        assert!(
            ui.patch_states([(
                "row:0",
                StatePatch {
                    text: Some("rejected".into()),
                    ..StatePatch::default()
                }
            )])
            .is_err()
        );
        assert_eq!(ui.nodes, old);
        assert_eq!(ui.layout.document.source.nodes[2].text, text);
        assert_eq!(ui.work, work);
        assert!(
            ui.patch_states([(
                "list",
                StatePatch {
                    visible: Some(false),
                    ..StatePatch::default()
                }
            )])
            .is_err()
        );
        assert!(ui.layout.document.source.nodes[1].visible);
        assert_eq!(ui.nodes, old);
        assert_eq!(ui.work, work);
        assert_eq!(ui.focused(), Some("row:0"));
        ui.work.as_mut().unwrap().layout_nodes = SAFE_INTEGER;
        let work = ui.work;
        assert!(ui.scroll("list", 24.0).is_err());
        assert_eq!(ui.work, work);
        assert_eq!(ui.nodes, old);
        assert_eq!(
            ui.route(Input::PointerUp([35.0, 55.0]))
                .unwrap()
                .0
                .activated
                .as_deref(),
            Some("row:0")
        );
    }
}

#[cfg(test)]
mod column_tests;

#[cfg(test)]
mod responsive_tests;
