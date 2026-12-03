use super::{mesh_variants, water_interaction as water};
use serde_json::{Value, json};
fn settings(start: i64) -> Value {
    json!({"version":"native-water-interaction/1","startTick":start,"durationTicks":60,"radius":1,"speed":3,"strength":0.4,"foam":0.8,"surfaceY":0,"maxImpulses":4})
}
fn draw(start: i64, x: f64) -> Value {
    json!({"id":"neutral:owner","space":"3d","primitive":"mesh3d","waterInteraction":settings(start),"worldMatrix":[1,0,0,0,0,1,0,0,0,0,1,0,x,0,0,1]})
}
fn data(draw: Value, tick: u64) -> Value {
    json!({"tick":tick,"payload":{"drawables":[draw]}})
}
#[test]
fn water_uses_shared_rows_without_serializing_the_frame() {
    struct Shared {
        header: Value,
        rows: Vec<Value>,
    }
    impl crate::projection::packet::DrawSource for Shared {
        fn header(&self) -> &Value {
            &self.header
        }
        fn draws(&self) -> crate::projection::packet::DrawIter<'_> {
            crate::projection::packet::DrawIter::Plain(self.rows.iter())
        }
    }
    let mut row = draw(10, 5.);
    water::capture(&mut row, None, 10).unwrap();
    let shared = Shared {
        header: json!({"tick":20,"payload":{"drawables":[]}}),
        rows: vec![row.clone()],
    };
    assert_eq!(
        water::snapshot(Some(&shared)).unwrap(),
        water::snapshot(Some(&data(row, 20))).unwrap()
    );
    assert_eq!(water::snapshot(Some(&shared)).unwrap().header[0], 1.);
}
#[test]
fn water_capture_origin_overlap_pause_cancel_expire_and_cold_restore() {
    let mut a = draw(10, 2.);
    water::capture(&mut a, None, 10).unwrap();
    let mut b = draw(10, 20.);
    water::capture(&mut b, Some(&a), 11).unwrap();
    assert_eq!(b["waterImpulses"][0]["origin"][0], 2.);
    let mut c = draw(20, 4.);
    water::capture(&mut c, Some(&b), 20).unwrap();
    let live = water::snapshot(Some(&data(c.clone(), 30))).unwrap();
    assert_eq!(live.header[0], 2.);
    assert_eq!(water::snapshot(Some(&data(c.clone(), 30))).unwrap(), live);
    assert_eq!(
        water::snapshot(Some(&data(c.clone(), 70))).unwrap().header[0],
        1.
    );
    assert_eq!(
        water::snapshot(Some(&data(c.clone(), 80))).unwrap().header[0],
        0.
    );
    let mut canceled = draw(-1, 8.);
    water::capture(&mut canceled, Some(&c), 31).unwrap();
    assert_eq!(canceled["waterImpulses"], json!([]));
    let mut restored = draw(20, 8.);
    water::capture(&mut restored, None, 31).unwrap();
    assert_eq!(restored["waterImpulses"], json!([]));
    let mut replaced = draw(20, 8.);
    replaced["asset"] = json!({"id":"neutral:replacement"});
    water::capture(&mut replaced, Some(&c), 31).unwrap();
    assert_eq!(replaced["waterImpulses"], json!([]));
}
#[test]
fn water_versions_bounds_capacity_and_detached_records_reject() {
    for (k, v) in [
        ("version", json!("/2")),
        ("radius", json!(0)),
        ("durationTicks", json!(601)),
        ("startTick", json!(1.5)),
        ("maxImpulses", json!(5)),
        ("extra", json!(0)),
    ] {
        let mut s = settings(1);
        s[k] = v;
        assert!(water::Settings::parse(&s).is_err(), "{k}");
    }
    let mut d = draw(10, 0.);
    water::capture(&mut d, None, 10).unwrap();
    let mut bad = d.clone();
    bad["waterImpulses"][0]["settings"]["foam"] = json!(0.1);
    assert!(water::snapshot(Some(&data(bad, 10))).is_err());
    let mut bad = d.clone();
    bad["waterImpulses"][0]["origin"] = json!([1e10, 0]);
    assert!(water::snapshot(Some(&data(bad, 10))).is_err());
    let full = json!({"tick":10,"payload":{"drawables":vec![d.clone();8]}});
    assert_eq!(water::snapshot(Some(&full)).unwrap().header[0], 8.);
    let over = json!({"tick":10,"payload":{"drawables":vec![d;9]}});
    assert!(water::snapshot(Some(&over)).is_err());
}
fn variant() -> Value {
    let refs:Vec<_>=(0..3).map(|i|json!({"id":format!("neutral:mesh-{i}"),"kind":"mesh","projectPath":format!("assets/mesh-{i}.glb"),"sourceHash":format!("{i}").repeat(64)})).collect();
    json!({"space":"3d","primitive":"mesh3d","asset":refs[0],"meshVariants":{"version":"native-mesh-variants/1","resources":refs}})
}
#[test]
fn variants_retain_all_versions_and_prepare_inactive_dependencies() {
    let mut v = variant();
    let keys: Vec<_> = mesh_variants::leases(&v)
        .unwrap()
        .into_iter()
        .map(|l| l.key)
        .collect();
    for state in 0..3 {
        v["asset"] = v["meshVariants"]["resources"][state].clone();
        let d = std::sync::Arc::new(super::snapshot::snapshot_mesh_draw(&v, 0).unwrap());
        let mut items = vec![];
        mesh_variants::dependencies(&d, &mut items);
        assert_eq!(items.len(), 2);
        assert!(items.iter().all(|i|matches!(i,super::draw::RenderItem::MeshResource(r) if r.variant_meshes.is_empty()&&r.cache_key!=d.cache_key)));
        assert_eq!(
            mesh_variants::leases(&v)
                .unwrap()
                .into_iter()
                .map(|l| l.key)
                .collect::<Vec<_>>(),
            keys
        );
    }
}
#[test]
fn variants_reject_unlisted_assets_conflicts_paths_hashes_and_versions() {
    for pointer in [
        "/asset/id",
        "/meshVariants/version",
        "/meshVariants/resources/1/sourceHash",
        "/meshVariants/resources/1/projectPath",
    ] {
        let mut v = variant();
        *v.pointer_mut(pointer).unwrap() = json!("invalid");
        assert!(mesh_variants::leases(&v).is_err(), "{pointer}");
    }
    for conflict in ["animation", "burst", "resourceLod"] {
        let mut v = variant();
        v[conflict] = json!({});
        assert!(mesh_variants::leases(&v).is_err());
    }
    let mut v = variant();
    v["meshVariants"]["resources"][1] = v["meshVariants"]["resources"][0].clone();
    assert!(mesh_variants::leases(&v).is_err());
}
