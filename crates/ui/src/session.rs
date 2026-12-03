//! Retained presentation state, separate from deterministic game simulation.
use crate::{
    Rect,
    document::{Document, DocumentError, ResolvedNode},
    interaction::{Input, Interaction, Routed},
};
use std::collections::BTreeMap;
mod focus;
mod patch;
mod scroll;
pub use patch::{PatchResult, StatePatch};

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, serde::Serialize)]
pub struct Work {
    pub parse_attempts: u64,
    pub layout_attempts: u64,
    pub resolved_nodes: u64,
    pub control_replacements: u64,
    pub patch_visited_nodes: u64,
    pub patched_nodes: u64,
}

#[derive(Debug)]
pub struct Session {
    document: Document,
    viewport: Rect,
    nodes: Vec<ResolvedNode>,
    interaction: Interaction,
    deferred_controls: bool,
    pending_focus: Option<String>,
    work: Work,
    index: BTreeMap<String, usize>,
    children: Vec<Vec<usize>>,
    text_bytes: usize,
    scroll: BTreeMap<String, f64>,
}

impl Session {
    /// # Errors
    /// Rejects invalid source or layout before creating a usable session.
    pub fn new(source: &[u8], viewport: Rect) -> Result<Self, DocumentError> {
        let document = Document::parse(source)?;
        let nodes = document.resolve(viewport)?;
        let mut interaction = Interaction::default();
        interaction
            .replace(nodes.iter().filter_map(ResolvedNode::control).collect())
            .map_err(|_| DocumentError::InvalidSource)?;
        let work = Work {
            parse_attempts: 1,
            layout_attempts: 1,
            resolved_nodes: nodes.len() as u64,
            control_replacements: 1,
            ..Work::default()
        };
        let (index, children, text_bytes) = source_index(&document);
        Ok(Self {
            document,
            viewport,
            nodes,
            interaction,
            deferred_controls: false, pending_focus: None,
            work,
            index,
            children,
            text_bytes,
            scroll: BTreeMap::new(),
        })
    }

    #[must_use]
    pub fn work(&self) -> Work {
        self.work
    }
    #[must_use]
    pub fn nodes(&self) -> &[ResolvedNode] {
        &self.nodes
    }
    /// O(K log N + K log K) read of committed presentation nodes in request order.
    /// # Errors
    /// Rejects more than 256 IDs, duplicates and unknown IDs without side effects.
    pub fn observe(&self, ids: &[String]) -> Result<Vec<&ResolvedNode>, DocumentError> {
        if ids.len() > 256 {
            return Err(DocumentError::InvalidSource);
        }
        let mut seen = std::collections::BTreeSet::new();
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
    /// The presenter owns visibility; prepared geometry does not replace hit targets.
    pub fn defer_controls(&mut self) {
        self.deferred_controls=true;
        self.interaction.replace(vec![]).expect("empty controls");
    }
    pub fn present_controls(&mut self, controls:Vec<crate::interaction::Control>) -> Result<(),DocumentError> {
        self.interaction.replace(controls).map_err(|_|DocumentError::InvalidSource)?;
        if let Some(id)=self.pending_focus.take(){self.interaction.focus_control(&id);}
        Ok(())
    }
    #[must_use]
    pub fn focused(&self) -> Option<&str> {
        self.interaction.focused()
    }
    pub fn route(&mut self, input: Input) -> Routed {
        self.interaction.route(input)
    }

    /// Call only for a new source revision. Failed attempts affect diagnostics,
    /// not the committed document, geometry, focus or held input.
    /// # Errors
    /// Rejects malformed source and invalid resolved geometry atomically.
    pub fn replace_source(&mut self, source: &[u8]) -> Result<(), DocumentError> {
        self.work.parse_attempts += 1;
        let document = Document::parse(source)?;
        self.work.layout_attempts += 1;
        let nodes = document.resolve(self.viewport)?;
        self.commit(nodes)?;
        (self.index, self.children, self.text_bytes) = source_index(&document);
        self.document = document;
        self.scroll.clear();
        Ok(())
    }

    /// O(1) for unchanged viewport; source parsing is never part of resize.
    /// # Errors
    /// Rejects invalid viewport or geometry, keeping committed state unchanged.
    pub fn resize(&mut self, viewport: Rect) -> Result<bool, DocumentError> {
        if viewport == self.viewport {
            return Ok(false);
        }
        self.work.layout_attempts += 1;
        let (nodes, scroll) = if self.scroll.is_empty() {
            (self.document.resolve(viewport)?, BTreeMap::new())
        } else {
            self.work.layout_attempts += 1;
            let result = self.document.resolve_scrolled(viewport, &self.scroll)?;
            self.work.resolved_nodes += result.0.len() as u64;
            result
        };
        self.commit(nodes)?;
        self.scroll = scroll;
        self.viewport = viewport;
        Ok(true)
    }

    fn commit(&mut self, nodes: Vec<ResolvedNode>) -> Result<(), DocumentError> {
        if !self.deferred_controls {
        self.interaction
            .replace(nodes.iter().filter_map(ResolvedNode::control).collect())
            .map_err(|_| DocumentError::InvalidSource)?;
        }
        self.work.control_replacements += 1;
        self.work.resolved_nodes += nodes.len() as u64;
        self.nodes = nodes;
        Ok(())
    }
}

fn source_index(document: &Document) -> (BTreeMap<String, usize>, Vec<Vec<usize>>, usize) {
    let index: BTreeMap<_, _> = document
        .nodes
        .iter()
        .enumerate()
        .map(|(i, n)| (n.id.clone(), i))
        .collect();
    let mut children = vec![Vec::new(); document.nodes.len()];
    for (i, node) in document.nodes.iter().enumerate() {
        if let Some(parent) = &node.parent {
            children[index[parent]].push(i);
        }
    }
    (
        index,
        children,
        document.nodes.iter().map(|n| n.text.len()).sum(),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    const SOURCE: &[u8] = br#"{"version":"native-ui-document/1","nodes":[{"id":"menu:button","parent":null,"kind":"button","anchors_min":[0,0],"anchors_max":[1,1],"offsets":[20,20,-20,-20],"visible":true,"enabled":true,"clip_children":true,"text":"Start"}]}"#;
    fn viewport(w: f64) -> Rect {
        Rect::new(0.0, 0.0, w, 720.0).unwrap()
    }

    #[test]
    fn idle_reuses_layout_and_resize_preserves_focus_without_parsing() {
        let mut ui = Session::new(SOURCE, viewport(1280.0)).unwrap();
        let work = ui.work();
        let storage = ui.nodes().as_ptr();
        for _ in 0..1000 {
            assert!(!ui.resize(viewport(1280.0)).unwrap());
        }
        assert_eq!(ui.work(), work);
        assert_eq!(ui.nodes().as_ptr(), storage);
        ui.route(Input::PointerDown([30.0, 30.0]));
        assert!(ui.resize(viewport(1920.0)).unwrap());
        assert_eq!(
            ui.work(),
            Work {
                parse_attempts: 1,
                layout_attempts: 2,
                resolved_nodes: 2,
                control_replacements: 2,
                ..Work::default()
            }
        );
        assert_eq!(ui.focused(), Some("menu:button"));
        assert_eq!(
            ui.route(Input::PointerUp([30.0, 30.0]))
                .activated
                .as_deref(),
            Some("menu:button")
        );
    }

    #[test]
    fn rejected_source_and_resize_preserve_live_menu() {
        let mut ui = Session::new(SOURCE, viewport(1280.0)).unwrap();
        ui.route(Input::PointerDown([30.0, 30.0]));
        let storage = ui.nodes().as_ptr();
        assert!(ui.replace_source(b"{}").is_err());
        assert!(ui.resize(viewport(10.0)).is_err()); // Margins exceed available width.
        assert_eq!(ui.nodes().as_ptr(), storage);
        assert_eq!(ui.work().control_replacements, 1);
        assert_eq!(ui.focused(), Some("menu:button"));
        assert_eq!(
            ui.route(Input::PointerUp([30.0, 30.0]))
                .activated
                .as_deref(),
            Some("menu:button")
        );
        assert!(!ui.resize(viewport(1280.0)).unwrap());
    }

    #[test]
    fn new_source_removes_capture_without_leaking_release() {
        let mut ui = Session::new(SOURCE, viewport(1280.0)).unwrap();
        ui.route(Input::PointerDown([30.0, 30.0]));
        ui.replace_source(br#"{"version":"native-ui-document/1","nodes":[]}"#)
            .unwrap();
        assert!(ui.nodes().is_empty());
        assert_eq!(ui.focused(), None);
        assert_eq!(
            ui.route(Input::PointerUp([30.0, 30.0])),
            Routed {
                consumed: true,
                activated: None
            }
        );
    }
}
