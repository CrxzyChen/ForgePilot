use super::{Delta, DocumentError, Input, Kind, Layout, Rect, RetainedLayout, Routed};
use crate::interaction::Key;
use std::ops::Bound::{Excluded, Unbounded};

/// Cold geometry of one reachable semantic button. Clipping below a list moves
/// with its content; clipping at/above the list stays in viewport coordinates.
#[derive(Debug, Clone, Copy)]
pub(super) struct Reveal {
    list: Option<usize>,
    bounds: Rect,
    row: Option<Rect>,
    window: Rect,
    limit: f64,
}

impl Reveal {
    fn visible_at(self, scroll: f64) -> bool {
        let intersects = |b: Rect| {
            b.x < self.window.x + self.window.width
                && b.x + b.width > self.window.x
                && b.y - scroll < self.window.y + self.window.height
                && b.y + b.height - scroll > self.window.y
        };
        intersects(self.bounds) && self.row.is_none_or(intersects)
    }

    fn offset(self, current: f64) -> Option<f64> {
        if self.bounds.width <= 0.0
            || self.bounds.height <= 0.0
            || self.window.width <= 0.0
            || self.window.height <= 0.0
        {
            return None;
        }
        if self.list.is_none() {
            return self.visible_at(0.0).then_some(0.0);
        }
        let top = self.bounds.y - current;
        let bottom = top + self.bounds.height;
        let preferred = if top < self.window.y {
            self.bounds.y - self.window.y
        } else if bottom > self.window.y + self.window.height {
            self.bounds.y + self.bounds.height - self.window.y - self.window.height
        } else {
            current
        }
        .clamp(0.0, self.limit);
        if self.visible_at(preferred) {
            return Some(preferred);
        }
        // An overflowing child can be visible only while its authored row slot
        // also intersects the list. Intersect both open scroll intervals.
        let mut lower = (self.bounds.y - self.window.y - self.window.height).max(0.0);
        let mut upper = (self.bounds.y + self.bounds.height - self.window.y).min(self.limit);
        if let Some(row) = self.row {
            lower = lower.max(row.y - self.window.y - self.window.height);
            upper = upper.min(row.y + row.height - self.window.y);
        }
        let candidate = lower + (upper - lower) * 0.5;
        (lower <= upper && self.visible_at(candidate)).then_some(candidate)
    }
}

pub(super) fn geometry(layout:&Layout)->Result<Vec<Option<Reveal>>,DocumentError> {
    Ok((0..layout.document.source.nodes.len()).map(|i|geometry_at(layout,i)).collect())
}
pub(super) fn geometry_at(layout:&Layout,i:usize)->Option<Reveal> {
    let doc=&layout.document;let clip=layout.clips[i];
    let candidate=if let Some(list)=doc.list_owner[i] {
        Reveal {list:Some(list),bounds:clip.content,row:doc.row_root[i].map(|r|layout.bounds[r]),window:layout.clips[list].children,limit:layout.max_scroll[&list]}
    } else {Reveal{list:None,bounds:clip.clipped,row:None,window:layout.viewport,limit:0.}};
    (doc.source.nodes[i].kind==Kind::Button && candidate.offset(0.).is_some()).then_some(candidate)
}

impl RetainedLayout {
    /// Navigate cold-indexed eligible semantic buttons in source paint order,
    /// revealing an offscreen row before transferring focus. Held/repeated Tab
    /// and activation ownership reuse the ordinary interaction state machine.
    /// # Errors
    /// A rejected projection leaves focus/capture and the retained view unchanged.
    pub fn route(&mut self, input: Input) -> Result<(Routed, Delta), DocumentError> {
        let Input::KeyDown {
            key: Key::Tab,
            shift,
        } = input
        else {
            return Ok((self.interaction.route(input), Delta::default()));
        };
        if self.interaction.tab_held() || self.navigation.is_empty() {
            return Ok((self.interaction.route(input), Delta::default()));
        }
        let current = self.focused().map(str::to_owned);
        let Some((id, delta)) = self.reveal_next(current.as_deref(), shift)? else {
            return Ok((self.interaction.route(input), Delta::default()));
        };
        let routed = self.interaction.route(input);
        self.interaction.focus_control(&id);
        if self.deferred_controls && (!delta.updates.is_empty() || delta.order.is_some()) {
            self.pending_focus = Some(id);
        }
        Ok((routed, delta))
    }
    /// Geometry-only reveal; focus, capture and visible controls remain external.
    pub fn reveal_next(
        &mut self,
        current: Option<&str>,
        shift: bool,
    ) -> Result<Option<(String, Delta)>, DocumentError> {
        if self.navigation.is_empty() {
            return Ok(None);
        }
        let current = current
            .and_then(|id| self.layout.document.index.get(id))
            .copied();
        let target = if shift {
            current
                .and_then(|i| {
                    self.navigation
                        .range((Unbounded, Excluded(i)))
                        .next_back()
                        .copied()
                })
                .or_else(|| self.navigation.last().copied())
        } else {
            current
                .and_then(|i| {
                    self.navigation
                        .range((Excluded(i), Unbounded))
                        .next()
                        .copied()
                })
                .or_else(|| self.navigation.first().copied())
        }
        .ok_or(DocumentError::InvalidSource)?;
        let reveal = self.reveal[target].ok_or(DocumentError::InvalidSource)?;
        let delta = if let Some(list) = reveal.list {
            let id = self.layout.document.source.nodes[list].id.clone();
            let current = self.scroll.get(&id).copied().unwrap_or(0.0);
            self.scroll(
                &id,
                reveal.offset(current).ok_or(DocumentError::InvalidSource)?,
            )?
        } else {
            Delta::default()
        };
        Ok(Some((
            self.layout.document.source.nodes[target].id.clone(),
            delta,
        )))
    }
}
