//! Content-height invalidation follows compiled parents and children. No source
//! parse, complete layout clone or scan of unrelated roots on text updates.
use super::super::{DocumentError, Layout, Rect, geometry::Changes};
use crate::{session::StatePatch, text::DisplayLayout};
use std::{
    collections::{BTreeMap, BTreeSet},
    sync::Arc,
};

#[derive(Debug, Default)]
pub(super) struct Reflow {
    pub changes: Changes,
    pub text: BTreeMap<usize, Option<Arc<DisplayLayout>>>,
}
impl Reflow {
    fn measure(
        &mut self,
        layout: &Layout,
        patches: &BTreeMap<usize, StatePatch>,
        i: usize,
        width: f64,
    ) -> Result<f64, DocumentError> {
        if width == layout.bounds[i].width {
            if let Some(height) = self.changes.height(layout, i) {
                return Ok(height);
            }
        }
        let text = patches
            .get(&i)
            .and_then(|p| p.text.as_deref())
            .unwrap_or(&layout.document.source.nodes[i].text);
        let (display, height) = layout.document.measure_content_height(i, text, width)?;
        self.text.insert(i, Some(display));
        self.changes.heights.insert(i, Some(height));
        Ok(height)
    }
    pub fn prepare(
        layout: &Layout,
        patches: &BTreeMap<usize, StatePatch>,
    ) -> Result<Self, DocumentError> {
        let mut result = Self::default();
        let doc = &layout.document;
        let mut roots = BTreeSet::new();
        let mut rows = BTreeMap::new();
        for (&i, patch) in patches {
            let Some(text) = patch
                .text
                .as_ref()
                .filter(|t| **t != doc.source.nodes[i].text)
            else {
                continue;
            };
            if doc.source.nodes[i]
                .layout_item
                .is_some_and(super::super::container::Item::content_height)
            {
                let (display, height) =
                    doc.measure_content_height(i, text, layout.bounds[i].width)?;
                result.text.insert(i, Some(display));
                result.changes.heights.insert(i, Some(height));
                if Some(height) != layout.intrinsic_heights[i] {
                    let parent = doc.parents[i].ok_or(DocumentError::InvalidSource)?;
                    let container =
                        layout.containers[parent].ok_or(DocumentError::InvalidSource)?;
                    if container.is_column() {
                        roots.insert(parent);
                    } else {
                        let rect = container
                            .fit_content_height(layout.bounds[parent], layout.bounds[i], height)
                            .map_err(|_| {
                                DocumentError::InvalidLayout(doc.source.nodes[i].id.clone())
                            })?;
                        if rect != layout.bounds[i] {
                            rows.insert(i, rect);
                            roots.insert(i);
                        }
                    }
                }
            }
        }
        for &root in &roots {
            if result.changes.visited.contains(&root) {
                continue;
            }
            let rect = rows
                .get(&root)
                .copied()
                .unwrap_or_else(|| result.changes.bounds(layout, root));
            let mut pending = vec![(root, rect, false)];
            while let Some((i, rect, force)) = pending.pop() {
                result.changes.visited.insert(i);
                let node = &doc.source.nodes[i];
                let parent_clip = doc.parents[i].map(|p| result.changes.clip(layout, p));
                let clip = doc.clip(i, rect, layout.viewport, parent_clip)?;
                let changed = rect != layout.bounds[i] || clip != layout.clips[i];
                if rect != layout.bounds[i] {
                    result.changes.bounds.insert(i, rect);
                }
                if clip != layout.clips[i] {
                    result.changes.clips.insert(i, clip);
                }
                if !changed && !force && !roots.contains(&i) {
                    continue;
                }
                if let Some(limit) = doc.scroll_limit(i, rect)? {
                    if limit != layout.max_scroll[&i] {
                        result.changes.scroll.insert(i, limit);
                    }
                    if changed {
                        result.changes.lists.insert(i);
                    }
                }
                if let Some(owner) = doc.list_owner[i] {
                    let limit = result
                        .changes
                        .scroll
                        .get(&owner)
                        .copied()
                        .unwrap_or(layout.max_scroll[&owner]);
                    Rect::new(rect.x, rect.y - limit, rect.width, rect.height)
                        .map_err(|_| DocumentError::InvalidLayout(node.id.clone()))?;
                }
                let assigned: BTreeMap<_, _> = doc
                    .child_rects(i, rect, layout.containers[i], |child, width| {
                        result.measure(layout, patches, child, width)
                    })?
                    .into_iter()
                    .collect();
                let force = force || (node.fixed_list.0.is_some() && changed);
                for &child in doc.children[i].iter().rev() {
                    pending.push((
                        child,
                        doc.node_rect(child, rect, assigned.get(&child).copied())?,
                        force,
                    ));
                }
            }
        }
        // Fixed-height paragraphs are measured once, at their final allocation.
        // Content-height paragraphs already produced the exact display above.
        let text_nodes: BTreeSet<_> = patches
            .keys()
            .chain(result.changes.bounds.keys())
            .copied()
            .collect();
        for i in text_nodes {
            if doc.source.nodes[i]
                .layout_item
                .is_some_and(super::super::container::Item::content_height)
            {
                continue;
            }
            let node = &doc.source.nodes[i];
            let rect = result.changes.bounds(layout, i);
            let text = patches
                .get(&i)
                .and_then(|p| p.text.as_deref())
                .unwrap_or(&node.text);
            if text != node.text
                || rect.width != layout.bounds[i].width
                || rect.height != layout.bounds[i].height
            {
                result.text.insert(i, doc.prepare_text_at(i, text, rect)?);
            }
        }
        Ok(result)
    }
}
