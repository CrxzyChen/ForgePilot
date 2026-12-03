use super::{BTreeMap, BTreeSet, Delta, DocumentError, Kind, RetainedLayout};
use crate::{interaction::ControlPatch, session::StatePatch};

#[derive(Debug)]
struct Staged {
    patches: BTreeMap<usize, StatePatch>,
    effective: BTreeMap<usize, [bool; 2]>,
    affected: BTreeSet<usize>,
    lists: BTreeSet<usize>,
    text_bytes: usize,
    text_layouts: BTreeMap<usize, Option<std::sync::Arc<crate::text::DisplayLayout>>>,
    display_bytes: usize,
    geometry: super::super::geometry::Changes,
}

impl RetainedLayout {
    /// Apply an atomic batch of at most256 addressed source state records.
    /// Text visits only its node; visibility/enabled propagate through the union
    /// of dependent subtrees. Only changed list visibility resolves membership.
    /// # Errors
    /// Rejects duplicate/unknown IDs, invalid text or final aggregate overflow;
    /// no source, presentation, focus, held input or counters change on failure.
    pub fn patch_states<'a>(
        &mut self,
        patches: impl IntoIterator<Item = (&'a str, StatePatch)>,
    ) -> Result<Delta, DocumentError> {
        self.patch_limit(patches, 256)
    }

    /// # Errors
    /// Full committed-document projection admits at most4096 unique state rows
    /// and applies the same atomic validation as the ordinary small batch.
    pub fn patch_document_states<'a>(
        &mut self,
        patches: impl IntoIterator<Item = (&'a str, StatePatch)>,
    ) -> Result<Delta, DocumentError> {
        self.patch_limit(patches, 4096)
    }

    fn stage<'a>(
        &self,
        patches: impl IntoIterator<Item = (&'a str, StatePatch)>,
        limit: usize,
    ) -> Result<Staged, DocumentError> {
        let mut result = Staged {
            patches: BTreeMap::new(),
            effective: BTreeMap::new(),
            affected: BTreeSet::new(),
            lists: BTreeSet::new(),
            text_bytes: self.text_bytes,
            text_layouts: BTreeMap::new(),
            display_bytes: self.layout.display_bytes,
            geometry: super::super::geometry::Changes::default(),
        };
        let mut pending = Vec::new();
        for (count, (id, patch)) in patches.into_iter().enumerate() {
            if count >= limit {
                return Err(DocumentError::InvalidSource);
            }
            let i = *self
                .layout
                .document
                .index
                .get(id)
                .ok_or_else(|| DocumentError::InvalidNode(id.into()))?;
            if result.patches.contains_key(&i) {
                return Err(DocumentError::InvalidNode(id.into()));
            }
            let node = &self.layout.document.source.nodes[i];
            if let Some(text) = &patch.text {
                if text.len() > 65536
                    || (!matches!(node.kind, Kind::Button | Kind::Label) && !text.is_empty())
                {
                    return Err(DocumentError::InvalidNode(id.into()));
                }
                result.text_bytes = result.text_bytes - node.text.len() + text.len();
            }
            if patch.visible.is_some_and(|value| value != node.visible)
                || patch.enabled.is_some_and(|value| value != node.enabled)
            {
                pending.push(i);
            }
            result.patches.insert(i, patch);
        }
        if result.text_bytes > 65536 {
            return Err(DocumentError::InvalidSource);
        }
        let reflow = super::reflow::Reflow::prepare(&self.layout, &result.patches)?;
        result.geometry = reflow.changes;
        result.text_layouts = reflow.text;
        for (&i, prepared) in &result.text_layouts {
            result.display_bytes -= self.layout.text_layouts[i]
                .as_ref()
                .map_or(0, |p| p.text.len());
            result.display_bytes += prepared.as_ref().map_or(0, |p| p.text.len());
        }
        if result.display_bytes > crate::text::DISPLAY_BYTES_LIMIT {
            return Err(DocumentError::InvalidSource);
        }
        result.lists.extend(&result.geometry.lists);
        // Collect state subtrees first. A separately patched descendant must not
        // stop propagation from a changed ancestor or cause duplicate visits.
        while let Some(i) = pending.pop() {
            if result.affected.insert(i) {
                pending.extend(&self.layout.document.children[i]);
            }
        }
        result.affected.extend(result.patches.keys().copied());
        result.affected.extend(&result.geometry.visited);
        for &i in &result.affected {
            let node = &self.layout.document.source.nodes[i];
            let parent = self.layout.document.parents[i].map_or([true, true], |p| {
                result
                    .effective
                    .get(&p)
                    .copied()
                    .unwrap_or(self.effective[p])
            });
            let patch = result.patches.get(&i);
            let value = [
                parent[0] && patch.and_then(|p| p.visible).unwrap_or(node.visible),
                parent[1] && patch.and_then(|p| p.enabled).unwrap_or(node.enabled),
            ];
            if node.fixed_list.0.is_some() && value[0] != self.effective[i][0] {
                result.lists.insert(i);
            }
            result.effective.insert(i, value);
        }
        Ok(result)
    }

    fn patch_limit<'a>(
        &mut self,
        patches: impl IntoIterator<Item = (&'a str, StatePatch)>,
        limit: usize,
    ) -> Result<Delta, DocumentError> {
        let staged = self.stage(patches, limit)?;
        // Mutations remain private under &mut self. Keep only addressed source
        // records in a bounded journal until presentation validation commits.
        let mut journal = Vec::with_capacity(staged.patches.len());
        let mut layout_journal = Vec::with_capacity(staged.text_layouts.len());
        let geometry_journal = staged.geometry.install(&mut self.layout);
        for (&i, prepared) in &staged.text_layouts {
            layout_journal.push((
                i,
                std::mem::replace(&mut self.layout.text_layouts[i], prepared.clone()),
            ));
        }
        for (&i, patch) in &staged.patches {
            let node = &mut self.layout.document.source.nodes[i];
            journal.push((i, node.text.clone(), node.visible, node.enabled));
            if let Some(text) = &patch.text {
                node.text.clone_from(text);
            }
            if let Some(value) = patch.visible {
                node.visible = value;
            }
            if let Some(value) = patch.enabled {
                node.enabled = value;
            }
        }
        let result = self.apply_staged(&staged);
        if result.is_err() {
            geometry_journal.install(&mut self.layout);
            for (i, old) in layout_journal {
                self.layout.text_layouts[i] = old;
            }
            for (i, text, visible, enabled) in journal {
                let node = &mut self.layout.document.source.nodes[i];
                node.text = text;
                node.visible = visible;
                node.enabled = enabled;
            }
            return result;
        }
        self.text_bytes = staged.text_bytes;
        self.layout.display_bytes = staged.display_bytes;
        for &i in &staged.geometry.visited {
            self.reveal[i] = super::navigation::geometry_at(&self.layout, i);
        }
        for (i, state) in staged.effective {
            self.effective[i] = state;
            if self.reveal[i].is_some() && state == [true, true] {
                self.navigation.insert(i);
            } else {
                self.navigation.remove(&i);
            }
        }
        result
    }

    fn apply_staged(&mut self, staged: &Staged) -> Result<Delta, DocumentError> {
        let mut updates = BTreeMap::new();
        for &i in &staged.affected {
            let source = &self.layout.document.source.nodes[i];
            if let Some(&position) = self.index.get(&source.id) {
                let old = &self.nodes[position];
                let state = staged.effective[&i];
                if old.visible != state[0]
                    || old.enabled != state[1]
                    || old.text != source.text
                    || staged.text_layouts.contains_key(&i)
                    || staged.geometry.bounds.contains_key(&i)
                    || staged.geometry.clips.contains_key(&i)
                {
                    let mut next = old.clone();
                    next.visible = state[0];
                    next.enabled = state[1];
                    next.text.clone_from(&source.text);
                    next.text_layout = self.layout.text_layouts[i].clone();
                    if self.layout.document.list_owner[i].is_none() {
                        next.bounds = self.layout.bounds[i];
                        next.clipped = self.layout.clips[i].clipped;
                    }
                    updates.insert(i, next);
                }
            }
        }
        if !staged.lists.is_empty() {
            return self.apply_membership(staged, updates);
        }
        let work = self.next_work(
            staged.geometry.visited.len() as u64,
            staged.affected.len() as u64,
            0,
            self.nodes.len(),
        )?;
        let controls: Vec<_> = updates
            .values()
            .filter(|n| n.kind == Kind::Button)
            .filter(|n| {
                let old = &self.nodes[self.index[&n.id]];
                old.visible != n.visible || old.enabled != n.enabled || old.clipped != n.clipped
            })
            .map(|n| ControlPatch {
                id: n.id.clone(),
                bounds: (self.nodes[self.index[&n.id]].clipped != n.clipped).then_some(n.clipped),
                visible: Some(n.visible),
                enabled: Some(n.enabled),
            })
            .collect();
        if !self.deferred_controls {
            self.interaction
                .patch(&controls)
                .map_err(|_| DocumentError::InvalidSource)?;
        }
        let updates: Vec<_> = updates.into_values().collect();
        for node in &updates {
            self.nodes[self.index[&node.id]].clone_from(node);
        }
        self.work = work;
        Ok(Delta {
            updates,
            ..Delta::default()
        })
    }

    fn apply_membership(
        &mut self,
        staged: &Staged,
        updates: BTreeMap<usize, super::ResolvedNode>,
    ) -> Result<Delta, DocumentError> {
        let mut next: BTreeMap<_, _> = self
            .nodes
            .iter()
            .filter_map(|node| {
                let i = self.layout.document.index[&node.id];
                (!self.layout.document.list_owner[i]
                    .is_some_and(|owner| staged.lists.contains(&owner)))
                .then(|| (i, node.clone()))
            })
            .collect();
        for (i, node) in updates {
            if !self.layout.document.list_owner[i]
                .is_some_and(|owner| staged.lists.contains(&owner))
            {
                next.insert(i, node);
            }
        }
        let mut layout_nodes = staged.geometry.visited.len() as u64;
        let mut range_selections = 0;
        let mut scroll = self.scroll.clone();
        for &i in &staged.lists {
            let id = &self.layout.document.source.nodes[i].id;
            let offset = scroll
                .get(id)
                .copied()
                .unwrap_or(0.)
                .min(self.layout.max_scroll[&i]);
            if offset > 0. {
                scroll.insert(id.clone(), offset);
            } else {
                scroll.remove(id);
            }
            let projection = self.layout.project_list(
                i,
                self.layout.clips[i].clipped,
                staged.effective[&i],
                offset,
            )?;
            layout_nodes += projection.work.layout_nodes;
            range_selections += projection.work.range_selections;
            for node in projection.nodes {
                next.insert(self.layout.document.index[&node.id], node);
            }
        }
        // commit counts actual layout work and publishes the necessary whole
        // retained order. Unrelated nodes are not re-laid out or re-parsed.
        let work = self.next_work(
            layout_nodes,
            staged.affected.len() as u64,
            range_selections,
            next.len(),
        )?;
        let delta = self.commit(super::Projection {
            nodes: next.into_values().collect(),
            scroll,
            work: super::super::LayoutWork {
                layout_nodes,
                range_selections,
            },
        })?;
        self.work = work;
        Ok(delta)
    }
}
