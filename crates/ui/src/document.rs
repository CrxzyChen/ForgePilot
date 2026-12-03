//! Versioned source contract for the UI kernel. Not yet admitted by project manifests.
use crate::{Rect, anchored, interaction::Control};
use serde::Deserialize;
use std::collections::{BTreeMap, BTreeSet};

#[derive(Debug, Clone, Copy, Deserialize, PartialEq, Eq, serde::Serialize)]
pub enum Version {
    #[serde(rename = "native-ui-document/1")]
    V1,
}

#[derive(Debug, Clone, Copy, Deserialize, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Kind {
    Panel,
    Button,
    Label,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Node {
    pub id: String,
    pub parent: Option<String>,
    pub kind: Kind,
    pub anchors_min: [f64; 2],
    pub anchors_max: [f64; 2],
    pub offsets: [f64; 4],
    pub visible: bool,
    pub enabled: bool,
    pub clip_children: bool,
    pub text: String,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Document {
    pub version: Version,
    pub nodes: Vec<Node>,
}

#[derive(Debug, PartialEq, Eq)]
pub enum DocumentError {
    InvalidSource,
    InvalidNode(String),
    InvalidLayout(String),
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct ResolvedNode {
    pub id: String,
    pub kind: Kind,
    pub bounds: Rect,
    pub clipped: Rect,
    pub visible: bool,
    pub enabled: bool,
    pub text: String,
    #[serde(skip_serializing)]
    child_clip: Rect,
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

impl Document {
    /// # Errors
    /// Rejects oversized/unknown source format and invalid node declarations.
    /// Nodes are in paint order; parents must precede their children.
    pub fn parse(bytes: &[u8]) -> Result<Self, DocumentError> {
        if bytes.len() > 4 * 1024 * 1024 {
            return Err(DocumentError::InvalidSource);
        }
        let document: Self =
            serde_json::from_slice(bytes).map_err(|_| DocumentError::InvalidSource)?;
        document.validate()?;
        Ok(document)
    }

    fn validate(&self) -> Result<(), DocumentError> {
        if self.nodes.len() > 4096 {
            return Err(DocumentError::InvalidSource);
        }
        let mut ids = BTreeSet::new();
        let mut text_bytes = 0_usize;
        let unit = Rect::new(0.0, 0.0, 1.0, 1.0).expect("valid unit rectangle");
        for node in &self.nodes {
            text_bytes = text_bytes.saturating_add(node.text.len());
            if node.id.is_empty()
                || node.id.len() > 256
                || node.id.chars().any(char::is_control)
                || ids.contains(&node.id)
                || node
                    .parent
                    .as_ref()
                    .is_some_and(|parent| !ids.contains(parent))
                || text_bytes > 65536
                || (node.kind == Kind::Panel && !node.text.is_empty())
                || anchored(unit, node.anchors_min, node.anchors_max, [0.0; 4]).is_err()
                || node
                    .offsets
                    .iter()
                    .any(|v| !v.is_finite() || v.abs() > super::LIMIT)
            {
                return Err(DocumentError::InvalidNode(node.id.clone()));
            }
            ids.insert(node.id.clone());
        }
        Ok(())
    }

    /// Derive presentation state from source and logical viewport. The caller
    /// caches this result by source/viewport revision; do not invoke per Tick.
    /// # Errors
    /// Rejects invalid source, viewport or negative/out-of-budget resolved sizes.
    pub fn resolve(&self, viewport: Rect) -> Result<Vec<ResolvedNode>, DocumentError> {
        self.resolve_offsets(viewport, &BTreeMap::new())
    }

    pub(crate) fn resolve_scrolled(
        &self,
        viewport: Rect,
        requested: &BTreeMap<String, f64>,
    ) -> Result<(Vec<ResolvedNode>, BTreeMap<String, f64>), DocumentError> {
        let base = self.resolve(viewport)?;
        let mut limits = BTreeMap::new();
        for (node, bounds) in self.nodes.iter().zip(&base) {
            if let Some(offset) = requested.get(&node.id) {
                if node.kind != Kind::Panel
                    || !node.clip_children
                    || !offset.is_finite()
                    || *offset < 0.0
                    || *offset > super::LIMIT
                {
                    return Err(DocumentError::InvalidNode(node.id.clone()));
                }
                limits.insert(
                    node.id.clone(),
                    (bounds.bounds.y + bounds.bounds.height, 0.0_f64),
                );
            }
        }
        if limits.len() != requested.len() {
            return Err(DocumentError::InvalidSource);
        }
        for (node, resolved) in self.nodes.iter().zip(&base) {
            if let Some(limit) = node.parent.as_ref().and_then(|p| limits.get_mut(p)) {
                limit.1 = limit
                    .1
                    .max(resolved.bounds.y + resolved.bounds.height - limit.0);
            }
        }
        let actual: BTreeMap<_, _> = requested
            .iter()
            .filter_map(|(id, offset)| {
                let value = offset.min(limits[id].1);
                (value > 0.0).then(|| (id.clone(), value))
            })
            .collect();
        Ok((self.resolve_offsets(viewport, &actual)?, actual))
    }

    fn resolve_offsets(
        &self,
        viewport: Rect,
        scroll: &BTreeMap<String, f64>,
    ) -> Result<Vec<ResolvedNode>, DocumentError> {
        self.validate()?;
        Rect::new(viewport.x, viewport.y, viewport.width, viewport.height)
            .map_err(|_| DocumentError::InvalidLayout("viewport".into()))?;
        let mut indices = BTreeMap::new();
        let mut resolved: Vec<ResolvedNode> = Vec::with_capacity(self.nodes.len());
        for node in &self.nodes {
            let parent = node.parent.as_ref().map(|id| &resolved[indices[id]]);
            let (mut parent_bounds, parent_clip, visible, enabled) = parent
                .map_or((viewport, viewport, true, true), |p: &ResolvedNode| {
                    (p.bounds, p.child_clip, p.visible, p.enabled)
                });
            if let Some(offset) = node.parent.as_ref().and_then(|id| scroll.get(id)) {
                parent_bounds.y -= offset;
            }
            let bounds = anchored(
                parent_bounds,
                node.anchors_min,
                node.anchors_max,
                node.offsets,
            )
            .map_err(|_| DocumentError::InvalidLayout(node.id.clone()))?;
            let clipped = bounds
                .intersect(parent_clip)
                .map_err(|_| DocumentError::InvalidLayout(node.id.clone()))?;
            indices.insert(node.id.clone(), resolved.len());
            resolved.push(ResolvedNode {
                id: node.id.clone(),
                kind: node.kind,
                bounds,
                clipped,
                visible: visible && node.visible,
                enabled: enabled && node.enabled,
                text: node.text.clone(),
                child_clip: if node.clip_children {
                    clipped
                } else {
                    parent_clip
                },
            });
        }
        Ok(resolved)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::interaction::{Input, Interaction};
    use serde_json::{Value, json};

    fn menu() -> Value {
        json!({"version":"native-ui-document/1","nodes":[
            {"id":"menu:root","parent":null,"kind":"panel","anchors_min":[0,0],"anchors_max":[1,1],"offsets":[20,20,-20,-20],"visible":true,"enabled":true,"clip_children":true,"text":""},
            {"id":"menu:start","parent":"menu:root","kind":"button","anchors_min":[1,1],"anchors_max":[1,1],"offsets":[-120,-40,10,-10],"visible":true,"enabled":true,"clip_children":false,"text":"开始游戏"}
        ]})
    }
    fn parse(value: &Value) -> Result<Document, DocumentError> {
        Document::parse(&serde_json::to_vec(value).unwrap())
    }

    #[test]
    fn source_menu_resolves_and_routes_at_two_sizes() {
        let doc = parse(&menu()).unwrap();
        for (w, h) in [(1280.0, 720.0), (1920.0, 1080.0)] {
            let nodes = doc.resolve(Rect::new(0.0, 0.0, w, h).unwrap()).unwrap();
            assert_eq!(
                nodes[1].clipped,
                Rect::new(w - 140.0, h - 60.0, 120.0, 30.0).unwrap()
            );
            assert_eq!(nodes[1].text, "开始游戏");
            let mut ui = Interaction::default();
            ui.replace(nodes.iter().filter_map(ResolvedNode::control).collect())
                .unwrap();
            let point = [w - 30.0, h - 50.0];
            assert!(ui.route(Input::PointerDown(point)).consumed);
            assert_eq!(
                ui.route(Input::PointerUp(point)).activated.as_deref(),
                Some("menu:start")
            );
            assert!(!ui.route(Input::PointerDown([w - 15.0, h - 50.0])).consumed);
        }
    }

    #[test]
    fn parent_state_suppresses_descendant_interaction() {
        for field in ["visible", "enabled"] {
            let mut source = menu();
            source["nodes"][0][field] = json!(false);
            let nodes = parse(&source)
                .unwrap()
                .resolve(Rect::new(0.0, 0.0, 1280.0, 720.0).unwrap())
                .unwrap();
            let mut ui = Interaction::default();
            ui.replace(nodes.iter().filter_map(ResolvedNode::control).collect())
                .unwrap();
            assert!(!ui.route(Input::PointerDown([1250.0, 670.0])).consumed);
        }
    }

    #[test]
    fn malformed_source_and_order_reject() {
        let mut values = Vec::new();
        let mut v = menu();
        v["version"] = json!("native-ui-document/2");
        values.push(v);
        let mut v = menu();
        v["extra"] = json!(true);
        values.push(v);
        let mut v = menu();
        v["nodes"][1]["id"] = json!("menu:root");
        values.push(v);
        let mut v = menu();
        v["nodes"][0]["parent"] = json!("menu:start");
        values.push(v);
        let mut v = menu();
        v["nodes"][1]["anchors_min"] = json!([2, 0]);
        values.push(v);
        let mut v = menu();
        v["nodes"][1]["text"] = json!("a".repeat(65537));
        values.push(v);
        for value in values {
            assert!(parse(&value).is_err());
        }
    }
}
