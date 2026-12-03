//! Presentation preparation packets. Immutable Rendering input lives in the Server.
pub use ai_game_rendering::draw_source::{
    DrawIter, DrawSource, Drawables, Part, VERSION_BYTES, VERSION_ENTRIES, Versions,
};
use serde_json::Value;
use std::sync::{Arc, Weak};
pub struct Packet {
    pub prepared: Option<Arc<Drawables>>,
    pub display: Option<Box<crate::projection::prepare::Job>>,
    pub parts: Vec<Arc<Part>>,
    // Parallel scalar keys captured in semantic-ID order; no live metadata.
    // None is an already ordered private packet (used by resource unit fixtures).
    pub order: Option<Vec<f64>>,
    pub selected: bool,
    pub attachments: Option<ai_game_rendering::native_controller_attachments::Plan>,
    pub observer: Option<ai_game_rendering::native_controller_projection::Observer>,
}
impl Packet {
    pub fn expand(self, header: Value) -> Result<Value, String> {
        self.expand_versioned(header).map(|(snapshot, _)| snapshot)
    }
    pub fn expand_versioned(
        mut self,
        mut header: Value,
    ) -> Result<(Value, Versions), String> {
        let versions = self.prepare(&mut header)?;
        header["payload"]["drawables"] = self.prepared.take().unwrap().iter().cloned().collect();
        Ok((header, versions))
    }
    pub fn prepare(&mut self, header: &mut Value) -> Result<Versions, String> {
        if self.display.is_some() {
            return Err("NATIVE_DISPLAY_PREPARATION_OWNER_REQUIRED".into());
        }
        if self.prepared.is_some() {
            return Err("NATIVE_DISPLAY_ALREADY_PREPARED".into());
        }
        if let Some(plan) = &self.attachments {
            plan.validate_drawables(self.parts.iter().flat_map(|p| p.1.iter()))?;
        }
        let order_span = ai_game_rendering::render_timeline::scope("preparation.packet-order");
        if let Some(order) = self.order.take() {
            if order.len() != self.parts.len() {
                return Err("NATIVE_COMMIT_PROJECTION_ORDER".into());
            }
            let mut ordered = std::mem::take(&mut self.parts)
                .into_iter()
                .zip(order)
                .collect::<Vec<_>>();
            ordered.sort_by(|a, b| a.1.total_cmp(&b.1));
            self.parts = ordered.into_iter().map(|(part, _)| part).collect();
        }
        drop(order_span);
        let versions_span = ai_game_rendering::render_timeline::scope("preparation.packet-versions");
        let versions = Versions::from_parts(&self.parts, |row| {
            self.attachments.as_ref().is_some_and(|p| p.affects(row))
        });
        drop(versions_span);
        if let Some(observer) = self.observer.take() {
            observer.expand(&mut header["payload"]["controller"]);
        }
        let cameras_span = ai_game_rendering::render_timeline::scope("preparation.cameras-clone");
        header["payload"]["cameras"] = self
            .parts
            .iter()
            .flat_map(|p| p.0.iter().cloned())
            .collect();
        drop(cameras_span);
        let project_span = ai_game_rendering::render_timeline::scope("preparation.packet-project");
        if let Some(plan) = self.attachments.take() {
            // All follower targets passed validation before the first detached write.
            for part in &mut self.parts {
                if part.1.iter().any(|row| plan.affects(row)) {
                    let mut rows = (**part).clone();
                    for row in &mut rows.1 {
                        plan.project_validated(row);
                    }
                    *part = Part::new(rows);
                }
            }
        }
        drop(project_span);
        let share_span = ai_game_rendering::render_timeline::scope("preparation.drawables-share");
        self.prepared = Some(Arc::new(Drawables::new(
            std::mem::take(&mut self.parts),
            self.selected,
        )?));
        header["payload"]["drawables"] = Value::Array(vec![]);
        drop(share_span);
        Ok(versions)
    }
}

#[cfg(test)]
#[test]
fn shared_part_charge_preserves_capacity_and_nested_depth_rejections() {
    let mut large = String::with_capacity(crate::budget::OUTPUT_BYTES + 1);
    large.push('x');
    let part = Part::new((vec![], vec![Value::String(large)]));
    assert!(matches!(part.charge.as_ref(),Err(code) if code=="NATIVE_DELIVERY_MESSAGE_BYTES"));
    let mut nested = Value::Null;
    for _ in 0..126 {
        nested = Value::Array(vec![nested]);
    }
    let part = Part::new((vec![], vec![nested]));
    assert!(matches!(part.charge.as_ref(),Err(code) if code=="NATIVE_DELIVERY_CHARGE_LIMIT"));
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn shared_rows_preserve_order_bytes_rendering_and_independent_lifetime() {
        let rows = vec![
            json!({"id":"z","space":"2d","primitive":"shape2d","layer":2}),
            json!({"id":"a","space":"2d","primitive":"shape2d","layer":1}),
        ];
        let mut packet = packet(rows);
        packet.selected = true;
        let part = packet.parts[0].clone();
        let weak = Arc::downgrade(&part);
        let mut header = json!({"tick":1,"payload":{}});
        packet.prepare(&mut header).unwrap();
        let snapshot =
            crate::snapshot::Snapshot::with_drawables(header, packet.prepared.take());
        assert!(
            std::ptr::eq(snapshot.draws().next().unwrap(), &part.1[1]),
            "borrow the original row, not a copy"
        );
        assert!(
            snapshot.shared_drawables().unwrap().charge.bytes
                >= part.charge.as_ref().unwrap().bytes
        );
        let observed = snapshot.observe();
        assert_eq!(observed["payload"]["drawables"][0]["id"], "a");
        assert_eq!(
            serde_json::to_vec(&snapshot).unwrap(),
            serde_json::to_vec(&observed).unwrap()
        );
        let mut cache = ai_game_rendering::native_mesh_parse_cache::Cache::default();
        let shared =
            crate::projection::snapshot::snapshot_render_items_cached(&snapshot, &mut cache).unwrap();
        let cold = crate::projection::snapshot::snapshot_render_items_inner(&observed).unwrap();
        assert_eq!(format!("{shared:?}"), format!("{cold:?}"));
        let mut next = snapshot.clone();
        next.stamp(&ai_game_runtime::commit::CommitIdentity::initial(
            "session:test",
            "revision",
            2,
        ));
        assert!(std::ptr::eq(
            snapshot.draws().next().unwrap(),
            next.draws().next().unwrap()
        ));
        assert_eq!(snapshot.header()["tick"], 1);
        assert_eq!(next.header()["tick"], 2);
        next.make_mut()["payload"]["drawables"][0]["layer"] = json!(99);
        assert_eq!(snapshot.draws().next().unwrap()["layer"], 1);
        drop(part);
        drop(packet);
        assert!(weak.upgrade().is_some());
        drop(snapshot);
        assert!(weak.upgrade().is_none());
        assert_eq!(next.observe()["payload"]["drawables"][0]["layer"], 99);
    }
    #[test]
    fn shared_attachment_copies_only_affected_parts_and_rejects_missing_targets() {
        let mut plan=ai_game_rendering::native_controller_attachments::Plan::new(&json!({"version":"native-controller-attachments/1","bindings":[{
            "instance":"animation-instance:a","object":"object:follower","component":"component:mesh","socketId":"socket:hand",
            "localMatrix":[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]}]})).unwrap();
        plan.accept(
            [(
                "object:follower".into(),
                [
                    1., 0., 0., 0., 0., 1., 0., 0., 0., 0., 1., 0., 3., 4., 5., 1.,
                ],
            )]
            .into(),
        );
        let untouched = Part::new((
            vec![],
            vec![json!({"id":"a","objectId":"object:static","space":"3d","primitive":"mesh3d"})],
        ));
        let follower = Part::new((
            vec![],
            vec![json!({"id":"b","objectId":"object:follower","space":"3d","primitive":"mesh3d"})],
        ));
        let mut p = packet(vec![]);
        p.parts = vec![untouched.clone(), follower.clone()];
        p.attachments = Some(plan.clone());
        let mut header = json!({"payload":{}});
        let versions = p.prepare(&mut header).unwrap();
        let rows = p.prepared.as_ref().unwrap();
        assert!(Arc::ptr_eq(&rows.inspect_parts()[0], &untouched));
        assert!(!Arc::ptr_eq(&rows.inspect_parts()[1], &follower));
        assert_eq!(rows.inspect_parts()[1].1[0]["worldMatrix"][12], 3.);
        assert!(follower.1[0].get("worldMatrix").is_none());
        assert!(versions.get("a").is_some());
        assert!(versions.get("b").is_none());
        let mut invalid = packet(vec![]);
        invalid.parts = vec![untouched.clone()];
        invalid.attachments = Some(plan);
        assert!(invalid.prepare(&mut header).is_err());
        assert!(invalid.prepared.is_none());
        assert!(Arc::ptr_eq(&invalid.parts[0], &untouched));
    }
    fn packet(rows: Vec<Value>) -> Packet {
        Packet {
            prepared: None,
            display: None,
            parts: vec![Part::new((vec![], rows))],
            order: None,
            selected: false,
            attachments: None,
            observer: None,
        }
    }
    #[test]
    fn provenance_preserves_snapshot_order_eligibility_and_weak_lifetime() {
        let rows = vec![
            json!({"id":"z","primitive":"mesh3d"}),
            json!({"id":"sprite","primitive":"sprite2d"}),
            json!({"id":"animated","primitive":"mesh3d","animation":null}),
            json!({"id":"a","primitive":"mesh3d"}),
        ];
        let p = packet(rows.clone());
        let original = Arc::downgrade(&p.parts[0]);
        let (snapshot, versions) = p.expand_versioned(json!({"payload":{}})).unwrap();
        assert_eq!(snapshot["payload"]["drawables"], json!(rows));
        for id in ["a", "z"] {
            assert!(Weak::ptr_eq(versions.get(id).unwrap(), &original));
        }
        for id in ["sprite", "animated", "missing"] {
            assert!(versions.get(id).is_none());
        }
        assert!(
            original.upgrade().is_none(),
            "provenance never retains row storage"
        );
        assert!(versions.retained_bytes() > 0 && versions.retained_bytes() <= VERSION_BYTES);
    }
    #[test]
    fn duplicate_noncacheable_rows_and_limits_disable_only_provenance() {
        let p = packet(vec![
            json!({"id":"a","primitive":"mesh3d"}),
            json!({"id":"a","primitive":"sprite2d"}),
        ]);
        let (snapshot, v) = p.expand_versioned(json!({"payload":{}})).unwrap();
        assert_eq!(
            snapshot["payload"]["drawables"].as_array().unwrap().len(),
            2
        );
        assert!(v.get("a").is_none());
        assert_eq!(v.retained_bytes(), 0);
        let p = packet(
            (0..=VERSION_ENTRIES)
                .map(|i| json!({"id":i.to_string(),"primitive":"mesh3d"}))
                .collect(),
        );
        assert_eq!(
            Versions::from_parts(&p.parts, |row| p
                .attachments
                .as_ref()
                .is_some_and(|p| p.affects(row)))
            .retained_bytes(),
            0
        );
        let id = "x".repeat(VERSION_BYTES);
        let p = packet(vec![
            json!({"id":id,"primitive":"mesh3d"}),
            json!({"id":"a","primitive":"mesh3d"}),
        ]);
        let v = Versions::from_parts(&p.parts, |row| {
            p.attachments.as_ref().is_some_and(|p| p.affects(row))
        });
        assert!(v.get(&id).is_none());
        assert!(v.get("a").is_some());
        assert!(v.retained_bytes() <= VERSION_BYTES);
    }
}
