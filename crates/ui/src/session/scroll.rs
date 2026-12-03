use super::{DocumentError, Session};

impl Session {
    /// Route a vertical wheel through the topmost hit node's ancestry.
    /// Units: 0 = logical pixels, 1 = 40-pixel lines, 2 = panel-height pages.
    /// The first scrollable ancestor consumes even at its boundary.
    /// # Errors
    /// Rejects invalid coordinates, delta or unit without mutation.
    pub fn wheel(
        &mut self,
        point: [f64; 2],
        delta: f64,
        unit: u8,
    ) -> Result<(bool, bool), DocumentError> {
        if point
            .iter()
            .any(|n| !n.is_finite() || n.abs() > crate::LIMIT)
            || !delta.is_finite()
            || delta.abs() > crate::LIMIT
            || unit > 2
        {
            return Err(DocumentError::InvalidSource);
        }
        let target = self
            .nodes
            .iter()
            .rposition(|n| n.visible && n.enabled && n.clipped.contains(point));
        return match target {Some(i)=>{let id=self.nodes[i].id.clone();self.wheel_target(&id,delta,unit)},None=>Ok((false,false))};
    }
    pub fn wheel_target(&mut self,node:&str,delta:f64,unit:u8)->Result<(bool,bool),DocumentError>{
        if !delta.is_finite()||delta.abs()>crate::LIMIT||unit>2{return Err(DocumentError::InvalidSource);}
        let mut target=self.index.get(node).copied();
        while let Some(i) = target {
            let source = &self.document.nodes[i];
            let node = &self.nodes[i];
            if source.kind == crate::document::Kind::Panel && source.clip_children {
                let offset = self.scroll.get(&source.id).copied().unwrap_or(0.0);
                let bottom = node.bounds.y + node.bounds.height;
                let limit = self.children[i]
                    .iter()
                    .map(|&child| {
                        let bounds = self.nodes[child].bounds;
                        (bounds.y + bounds.height + offset - bottom).max(0.0)
                    })
                    .fold(0.0_f64, f64::max);
                if limit > 0.0 {
                    let scale = match unit {
                        1 => 40.0,
                        2 => node.bounds.height,
                        _ => 1.0,
                    };
                    let requested = (offset + delta * scale).clamp(0.0, limit);
                    let id = source.id.clone();
                    return self.scroll_y(&id, requested).map(|changed| (true, changed));
                }
            }
            target = source.parent.as_ref().map(|parent| self.index[parent]);
        }
        Ok((false, false))
    }
    /// Scroll a clipping panel vertically. Content extent is determined by its
    /// direct children's unscrolled bottom edges. Nested panels own their range.
    /// # Errors
    /// Unknown/non-clipping panels or invalid offsets reject atomically.
    #[allow(clippy::float_cmp)] // Request identity is exact; epsilon would discard valid small scrolls.
    pub fn scroll_y(&mut self, id: &str, offset: f64) -> Result<bool, DocumentError> {
        let node = self
            .index
            .get(id)
            .map(|&i| &self.document.nodes[i])
            .ok_or_else(|| DocumentError::InvalidNode(id.into()))?;
        if node.kind != crate::document::Kind::Panel
            || !node.clip_children
            || !offset.is_finite()
            || !(0.0..=crate::LIMIT).contains(&offset)
        {
            return Err(DocumentError::InvalidNode(id.into()));
        }
        if self.scroll.get(id).copied().unwrap_or(0.0) == offset {
            return Ok(false);
        }
        let mut requested = self.scroll.clone();
        requested.insert(id.into(), offset);
        self.work.layout_attempts += 2;
        let (nodes, actual) = self.document.resolve_scrolled(self.viewport, &requested)?;
        self.work.resolved_nodes += nodes.len() as u64;
        if actual == self.scroll {
            self.work.resolved_nodes += nodes.len() as u64;
            return Ok(false);
        }
        self.commit(nodes)?;
        self.scroll = actual;
        Ok(true)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Rect, interaction::Input};
    use serde_json::json;
    fn list() -> Session {
        list_with_inner(false)
    }
    fn list_with_inner(nested: bool) -> Session {
        let mut nodes = vec![
            json!({"id":"list:root","parent":null,"kind":"panel","anchors_min":[0,0],"anchors_max":[1,1],"offsets":[0,0,0,0],"visible":true,"enabled":true,"clip_children":true,"text":""}),
        ];
        if nested {
            nodes.push(json!({"id":"list:inner","parent":"list:root","kind":"panel","anchors_min":[0,0],"anchors_max":[0,0],"offsets":[0,0,300,300],"visible":true,"enabled":true,"clip_children":true,"text":""}));
        }
        for i in 0..100 {
            nodes.push(json!({"id":format!("row:{i}"),"parent":if nested { "list:inner" } else { "list:root" },"kind":"button","anchors_min":[0,0],"anchors_max":[1,0],"offsets":[0,i*40,0,(i+1)*40],"visible":true,"enabled":true,"clip_children":false,"text":format!("条目 {i}")}));
        }
        Session::new(
            &serde_json::to_vec(&json!({"version":"native-ui-document/1","nodes":nodes})).unwrap(),
            Rect::new(0.0, 0.0, 300.0, 200.0).unwrap(),
        )
        .unwrap()
    }
    fn click(ui: &mut Session, y: f64) -> Option<String> {
        ui.route(Input::PointerDown([10.0, y]));
        ui.route(Input::PointerUp([10.0, y])).activated
    }
    #[test]
    fn hundred_rows_scroll_hit_clip_resize_and_no_parse() {
        let mut ui = list();
        assert_eq!(click(&mut ui, 20.0).as_deref(), Some("row:0"));
        assert!(ui.scroll_y("list:root", 9999.0).unwrap());
        assert_eq!(ui.scroll["list:root"].to_bits(), 3800.0_f64.to_bits());
        assert_eq!(click(&mut ui, 180.0).as_deref(), Some("row:99"));
        assert_eq!(click(&mut ui, 210.0), None);
        assert!(
            ui.resize(Rect::new(0.0, 0.0, 300.0, 400.0).unwrap())
                .unwrap()
        );
        assert_eq!(ui.scroll["list:root"].to_bits(), 3600.0_f64.to_bits());
        assert_eq!(click(&mut ui, 380.0).as_deref(), Some("row:99"));
        assert!(ui.scroll_y("list:root", 0.0).unwrap());
        assert_eq!(click(&mut ui, 20.0).as_deref(), Some("row:0"));
        assert_eq!(ui.work().parse_attempts, 1);
        let work = ui.work();
        assert!(!ui.scroll_y("list:root", 0.0).unwrap());
        assert_eq!(ui.work(), work);
    }
    #[test]
    fn rejected_scroll_preserves_capture_and_geometry() {
        let mut ui = list();
        ui.route(Input::PointerDown([10.0, 20.0]));
        let before = serde_json::to_value(ui.nodes()).unwrap();
        for (id, offset) in [
            ("missing", 1.0),
            ("row:0", 1.0),
            ("list:root", -1.0),
            ("list:root", f64::NAN),
        ] {
            assert!(ui.scroll_y(id, offset).is_err());
            assert_eq!(serde_json::to_value(ui.nodes()).unwrap(), before);
        }
        assert_eq!(
            ui.route(Input::PointerUp([10.0, 20.0]))
                .activated
                .as_deref(),
            Some("row:0")
        );
        ui.route(Input::PointerDown([10.0, 20.0]));
        ui.scroll_y("list:root", 3800.0).unwrap();
        let release = ui.route(Input::PointerUp([10.0, 180.0]));
        assert!(release.consumed);
        assert_eq!(release.activated, None);
    }
    #[test]
    fn nested_scroll_ranges_remain_independent() {
        let mut ui = list_with_inner(true);
        ui.scroll_y("list:inner", 9999.0).unwrap();
        ui.scroll_y("list:root", 9999.0).unwrap();
        assert_eq!(ui.scroll["list:inner"].to_bits(), 3700.0_f64.to_bits());
        assert_eq!(ui.scroll["list:root"].to_bits(), 100.0_f64.to_bits());
        assert_eq!(click(&mut ui, 180.0).as_deref(), Some("row:99"));
        ui.resize(Rect::new(0.0, 0.0, 300.0, 400.0).unwrap())
            .unwrap();
        assert!(!ui.scroll.contains_key("list:root"));
        assert_eq!(ui.scroll["list:inner"].to_bits(), 3700.0_f64.to_bits());
        assert_eq!(click(&mut ui, 280.0).as_deref(), Some("row:99"));
        assert_eq!(click(&mut ui, 310.0), None);
    }
    #[test]
    fn wheel_routes_units_boundaries_and_outside() {
        let mut ui = list();
        assert_eq!(ui.wheel([10.0, 20.0], 1.0, 1).unwrap(), (true, true));
        assert_eq!(click(&mut ui, 20.0).as_deref(), Some("row:1"));
        ui.wheel([10.0, 20.0], 1.0, 2).unwrap();
        assert_eq!(click(&mut ui, 20.0).as_deref(), Some("row:6"));
        ui.wheel([10.0, 20.0], 99999.0, 0).unwrap();
        let work = ui.work();
        assert_eq!(ui.wheel([10.0, 20.0], 99999.0, 0).unwrap(), (true, false));
        assert_eq!(ui.work(), work);
        assert_eq!(ui.wheel([310.0, 20.0], 1.0, 0).unwrap(), (false, false));
        assert!(ui.wheel([10.0, 20.0], 1.0, 3).is_err());
        ui.wheel([10.0, 20.0], -99999.0, 0).unwrap();
        assert_eq!(click(&mut ui, 20.0).as_deref(), Some("row:0"));
    }
    #[test]
    fn nested_wheel_consumes_inner_boundary_without_bubbling() {
        let mut ui = list_with_inner(true);
        assert_eq!(ui.wheel([10.0, 20.0], 99999.0, 0).unwrap(), (true, true));
        assert!(!ui.scroll.contains_key("list:root"));
        let work = ui.work();
        assert_eq!(ui.wheel([10.0, 20.0], 99999.0, 0).unwrap(), (true, false));
        assert_eq!(ui.work(), work);
    }
    #[test]
    fn tab_reveals_every_row_and_reverse_wraps() {
        use crate::interaction::Key;
        let mut ui = list();
        for i in 0..100 {
            let (_, changed) = ui
                .route_visible(Input::KeyDown {
                    key: Key::Tab,
                    shift: false,
                })
                .unwrap();
            assert_eq!(ui.focused(), Some(format!("row:{i}").as_str()));
            assert_eq!(changed, i >= 5);
            let node = &ui.nodes[ui.index[&format!("row:{i}")]];
            assert!(node.clipped.height >= 40.0);
            let work = ui.work();
            ui.route_visible(Input::KeyDown {
                key: Key::Tab,
                shift: false,
            })
            .unwrap();
            assert_eq!(ui.focused(), Some(format!("row:{i}").as_str()));
            assert_eq!(ui.work(), work);
            ui.route_visible(Input::KeyUp(Key::Tab)).unwrap();
        }
        ui.route_visible(Input::KeyDown {
            key: Key::Tab,
            shift: false,
        })
        .unwrap();
        ui.route_visible(Input::KeyUp(Key::Tab)).unwrap();
        assert_eq!(ui.focused(), Some("row:0"));
        ui.route_visible(Input::KeyDown {
            key: Key::Tab,
            shift: true,
        })
        .unwrap();
        ui.route_visible(Input::KeyUp(Key::Tab)).unwrap();
        assert_eq!(ui.focused(), Some("row:99"));
        assert_eq!(ui.work().parse_attempts, 1);
        ui.route_visible(Input::KeyDown {
            key: Key::Enter,
            shift: false,
        })
        .unwrap();
        assert_eq!(
            ui.route_visible(Input::KeyUp(Key::Enter))
                .unwrap()
                .0
                .activated
                .as_deref(),
            Some("row:99")
        );
    }
}
