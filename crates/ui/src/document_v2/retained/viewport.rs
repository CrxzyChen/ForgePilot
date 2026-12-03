use super::{Delta, DocumentError, Rect, RetainedLayout, navigation};

impl RetainedLayout {
    /// Explicit viewport invalidation revalidates every authored rectangle,
    /// rebuilds navigation geometry, then atomically replaces the retained view.
    /// An identical viewport preserves storage, source, counters and held input.
    /// # Errors
    /// Bad viewport/geometry or exhausted counters preserve all live state.
    pub fn resize(&mut self, viewport: Rect) -> Result<Delta, DocumentError> {
        if viewport == self.layout.viewport {
            return Ok(Delta::default());
        }
        let layout = self.layout.document.clone().prepare_reusing(viewport, Some(&self.layout))?;
        let reveal = navigation::geometry(&layout)?;
        let navigation = reveal
            .iter()
            .enumerate()
            .filter_map(|(i, item)| {
                (item.is_some() && self.effective[i] == [true, true]).then_some(i)
            })
            .collect();
        let mut projection = layout.project(&self.scroll)?;
        projection.work.layout_nodes += 2 * layout.document.source.nodes.len() as u64;
        let delta = self.commit(projection)?;
        self.layout = layout;
        self.reveal = reveal;
        self.navigation = navigation;
        Ok(delta)
    }

    /// Route wheel units through the topmost hit node's ancestry. Fixed lists
    /// own logical-pixel scroll; 1=line(40px),2=page. A list consumes at its end.
    /// # Errors
    /// Rejects invalid point/delta/unit before changing geometry or capture.
    pub fn wheel(
        &mut self,
        point: [f64; 2],
        delta: f64,
        unit: u8,
    ) -> Result<(bool, Delta), DocumentError> {
        if point
            .into_iter()
            .any(|v| !v.is_finite() || v.abs() > crate::LIMIT)
            || !delta.is_finite()
            || delta.abs() > crate::LIMIT
            || unit > 2
        {
            return Err(DocumentError::InvalidSource);
        }
        let target = self
            .nodes
            .iter()
            .rfind(|n| n.visible && n.enabled && n.clipped.contains(point))
            .map(|n| self.layout.document.index[&n.id]);
        return match target {Some(i)=>{let id=self.layout.document.source.nodes[i].id.clone();self.wheel_target(&id,delta,unit)},None=>Ok((false,Delta::default()))};
    }
    pub fn wheel_target(&mut self,node:&str,delta:f64,unit:u8)->Result<(bool,Delta),DocumentError>{
        if !delta.is_finite()||delta.abs()>crate::LIMIT||unit>2{return Err(DocumentError::InvalidSource);}
        let mut target=self.layout.document.index.get(node).copied();
        while let Some(i) = target {
            if let Some(&limit) = self.layout.max_scroll.get(&i).filter(|limit| **limit > 0.0) {
                let id = self.layout.document.source.nodes[i].id.clone();
                let scale = match unit {
                    1 => 40.0,
                    2 => self.layout.bounds[i].height,
                    _ => 1.0,
                };
                let requested = (self.scroll.get(&id).copied().unwrap_or(0.0) + delta * scale)
                    .clamp(0.0, limit);
                return self.scroll(&id, requested).map(|change| (true, change));
            }
            target = self.layout.document.parents[i];
        }
        Ok((false, Delta::default()))
    }
}
