//! Geometry rules and indexed clip context shared by cold and local preparation.
use super::{Document, DocumentError, Layout, Rect, anchored, list_range, row_offset};
use std::collections::{BTreeMap, BTreeSet};

#[derive(Debug, Clone, Copy, PartialEq)]
pub(super) struct Clip {
    pub clipped: Rect,
    pub children: Rect,
    pub content: Rect,
    pub content_children: Option<Rect>,
}

impl Document {
    pub(super) fn node_rect(
        &self,
        i: usize,
        parent: Rect,
        assigned: Option<Rect>,
    ) -> Result<Rect, DocumentError> {
        let node = &self.source.nodes[i];
        if let Some(rect) = assigned {
            return Ok(rect);
        }
        let rect = if let Some(slot) = self.row_slot[i] {
            let height = self.source.nodes[self.parents[i].ok_or(DocumentError::InvalidSource)?]
                .fixed_list
                .0
                .ok_or(DocumentError::InvalidSource)?
                .row_height;
            Rect::new(
                parent.x,
                parent.y + row_offset(slot, height),
                parent.width,
                height,
            )
        } else {
            anchored(parent, node.anchors_min, node.anchors_max, node.offsets)
        };
        rect.map_err(|_| DocumentError::InvalidLayout(node.id.clone()))
    }
    pub(super) fn child_rects(
        &self,
        i: usize,
        rect: Rect,
        container: Option<super::container::Allocation>,
        mut measure: impl FnMut(usize, f64) -> Result<f64, DocumentError>,
    ) -> Result<Vec<(usize, Rect)>, DocumentError> {
        let Some(container) = container else {
            return Ok(Vec::new());
        };
        let invalid = || DocumentError::InvalidLayout(self.source.nodes[i].id.clone());
        let mut items = Vec::with_capacity(self.children[i].len());
        for &child in &self.children[i] {
            let mut item = self.source.nodes[child].layout_item.ok_or_else(invalid)?;
            if container.is_column() && item.content_height() {
                item = item.with_height(measure(child, container.column_width(rect, item))?);
            }
            items.push(item);
        }
        let allocated = container
            .allocate(rect, items.iter().copied())
            .map_err(|_| invalid())?;
        self.children[i]
            .iter()
            .copied()
            .zip(allocated)
            .map(|(child, mut allocated)| {
                if !container.is_column()
                    && self.source.nodes[child]
                        .layout_item
                        .is_some_and(super::container::Item::content_height)
                {
                    allocated = container
                        .fit_content_height(rect, allocated, measure(child, allocated.width)?)
                        .map_err(|_| invalid())?;
                }
                Ok((child, allocated))
            })
            .collect()
    }
    pub(super) fn clip(
        &self,
        i: usize,
        bounds: Rect,
        viewport: Rect,
        parent: Option<Clip>,
    ) -> Result<Clip, DocumentError> {
        let node = &self.source.nodes[i];
        let invalid = || DocumentError::InvalidLayout(node.id.clone());
        let inherited = parent.map_or(viewport, |p| p.children);
        let clipped = bounds.intersect(inherited).map_err(|_| invalid())?;
        let owner = self.list_owner[i];
        let content_parent = if self.parents[i] == owner {
            None
        } else {
            parent.and_then(|p| p.content_children)
        };
        let content = content_parent
            .map_or(Ok(bounds), |p| bounds.intersect(p))
            .map_err(|_| invalid())?;
        Ok(Clip {
            clipped,
            children: if node.clip_children {
                clipped
            } else {
                inherited
            },
            content,
            content_children: if owner.is_some() && node.clip_children {
                Some(content)
            } else {
                content_parent
            },
        })
    }
    pub(super) fn scroll_limit(&self, i: usize, rect: Rect) -> Result<Option<f64>, DocumentError> {
        self.source.nodes[i]
            .fixed_list
            .0
            .map(|list| {
                list_range(
                    self.children[i].len(),
                    list.row_height,
                    rect.height,
                    crate::LIMIT,
                )
                .map(|r| r.scroll)
                .map_err(|_| DocumentError::InvalidLayout(self.source.nodes[i].id.clone()))
            })
            .transpose()
    }
}

/// Sparse, bounded overlay. Installing returns the exact inverse journal; a
/// rejected publication restores the same cache Arcs and geometry without a clone
/// of the document or unrelated subtrees.
#[derive(Debug, Default)]
pub(super) struct Changes {
    pub bounds: BTreeMap<usize, Rect>,
    pub clips: BTreeMap<usize, Clip>,
    pub heights: BTreeMap<usize, Option<f64>>,
    pub scroll: BTreeMap<usize, f64>,
    pub visited: BTreeSet<usize>,
    pub lists: BTreeSet<usize>,
}
impl Changes {
    pub fn bounds(&self, layout: &Layout, i: usize) -> Rect {
        self.bounds.get(&i).copied().unwrap_or(layout.bounds[i])
    }
    pub fn clip(&self, layout: &Layout, i: usize) -> Clip {
        self.clips.get(&i).copied().unwrap_or(layout.clips[i])
    }
    pub fn height(&self, layout: &Layout, i: usize) -> Option<f64> {
        self.heights
            .get(&i)
            .copied()
            .unwrap_or(layout.intrinsic_heights[i])
    }
    pub fn install(&self, layout: &mut Layout) -> Self {
        let mut old = Self::default();
        for (&i, &v) in &self.bounds {
            old.bounds
                .insert(i, std::mem::replace(&mut layout.bounds[i], v));
        }
        for (&i, &v) in &self.clips {
            old.clips
                .insert(i, std::mem::replace(&mut layout.clips[i], v));
        }
        for (&i, &v) in &self.heights {
            old.heights
                .insert(i, std::mem::replace(&mut layout.intrinsic_heights[i], v));
        }
        for (&i, &v) in &self.scroll {
            old.scroll
                .insert(i, layout.max_scroll.insert(i, v).expect("admitted list"));
        }
        old
    }
}
