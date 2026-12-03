use super::{DocumentError, Session};
use crate::{
    document::Kind,
    interaction::{Input, Key, Routed},
};

impl Session {
    /// Keyboard traversal visits source-order buttons including vertically
    /// clipped rows. Reveal the selected row before committing semantic focus.
    /// # Errors
    /// Invalid derived geometry rejects without committing a new layout.
    pub fn route_visible(&mut self, input: Input) -> Result<(Routed, bool), DocumentError> {
        let Input::KeyDown {
            key: Key::Tab,
            shift,
        } = input
        else {
            return Ok((self.route(input), false));
        };
        if self.interaction.tab_held() {
            return Ok((self.route(input), false));
        }
        let current = self.focused().map(str::to_owned);
        let Some((id, changed)) = self.reveal_next(current.as_deref(), shift)? else {
            return Ok((self.route(input), false));
        };
        let routed = self.route(input);
        self.interaction.focus_control(&id);
        if self.deferred_controls && changed {
            self.pending_focus = Some(id);
        }
        Ok((routed, changed))
    }

    /// Geometry-only focus reveal for an external interaction owner.
    pub fn reveal_next(
        &mut self,
        current: Option<&str>,
        shift: bool,
    ) -> Result<Option<(String, bool)>, DocumentError> {
        let n = self.nodes.len();
        let current = current.and_then(|id| self.index.get(id)).copied();
        let target = (1..=n)
            .map(|step| {
                if shift {
                    (current.unwrap_or(0) + n - step) % n
                } else {
                    (current.map_or(n - 1, |i| i) + step) % n
                }
            })
            .find(|&i| {
                let node = &self.nodes[i];
                node.kind == Kind::Button
                    && node.visible
                    && node.enabled
                    && node.clipped.width > 0.0
                    && node.bounds.height > 0.0
            });
        let Some(target) = target else {
            return Ok(None);
        };
        let changed = self.reveal_y(target)?;
        let id = self.nodes[target].id.clone();
        Ok(Some((id, changed)))
    }

    fn reveal_y(&mut self, target: usize) -> Result<bool, DocumentError> {
        let mut requested = self.scroll.clone();
        let mut bounds = self.nodes[target].bounds;
        let mut parent = self.document.nodes[target]
            .parent
            .as_ref()
            .map(|id| self.index[id]);
        while let Some(i) = parent {
            let node = &self.nodes[i];
            let source = &self.document.nodes[i];
            if source.kind == Kind::Panel && source.clip_children {
                let previous = self.scroll.get(&source.id).copied().unwrap_or(0.0);
                let bottom = node.bounds.y + node.bounds.height;
                let limit = self.children[i]
                    .iter()
                    .map(|&child| {
                        let b = self.nodes[child].bounds;
                        (b.y + b.height + previous - bottom).max(0.0)
                    })
                    .fold(0.0_f64, f64::max);
                let delta = if bounds.y < node.bounds.y {
                    bounds.y - node.bounds.y
                } else {
                    (bounds.y + bounds.height - bottom).max(0.0)
                };
                let offset = (previous + delta).clamp(0.0, limit);
                bounds.y -= offset - previous;
                if offset > 0.0 {
                    requested.insert(source.id.clone(), offset);
                } else {
                    requested.remove(&source.id);
                }
            }
            parent = source.parent.as_ref().map(|id| self.index[id]);
        }
        if requested == self.scroll {
            return Ok(false);
        }
        self.work.layout_attempts += 2;
        let (nodes, actual) = self.document.resolve_scrolled(self.viewport, &requested)?;
        self.work.resolved_nodes += nodes.len() as u64;
        self.commit(nodes)?;
        self.scroll = actual;
        Ok(true)
    }
}
