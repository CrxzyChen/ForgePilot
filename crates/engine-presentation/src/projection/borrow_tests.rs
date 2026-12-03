//! The synchronous read view and detached job must admit the same scene.
use super::*;
use crate::projection::packet::Packet;
use crate::projection::cache::ProjectionCache;
use ai_game_runtime::commit::CommitIdentity;
use std::sync::Arc;

fn component(kind: &str, value: Value) -> ComponentData {
    ComponentData {
        enabled: true,
        component_type: Some(kind.into()),
        value,
    }
}
fn version(tick: u64) -> Version<'static> {
    Version {
        session: "session:borrow",
        revision: "revision:borrow",
        tick,
    }
}
fn source_model(space3d: bool, mixed: bool) -> ReadModel {
    let mut components: BTreeMap<String, BTreeMap<String, ComponentData>> = BTreeMap::new();
    if space3d || mixed {
        components.insert(
            "camera3d".into(),
            [(
                "camera".into(),
                component(
                    "render:camera3d",
                    json!({
                        "fieldOfView":60,"primary":true,"near":0.1,"far":100,"clearColor":"#08121f",
                        "projection":"perspective","orthographicHeight":30
                    }),
                ),
            )]
            .into(),
        );
        components.insert(
            "mesh".into(),
            [(
                "mesh".into(),
                component("render:mesh3d", json!({"primitive":"cube"})),
            )]
            .into(),
        );
    }
    if !space3d {
        components.insert(
            "camera2d".into(),
            [(
                "camera".into(),
                component(
                    "render:camera2d",
                    json!({"zoom":1,"primary":true,"clearColor":"#08121f"}),
                ),
            )]
            .into(),
        );
        components.insert(
            "shape".into(),
            [(
                "shape".into(),
                component(
                    "render:shape2d",
                    json!({"shape":"rectangle","size":{"x":2,"y":3},"color":"#a0b0c0","layer":2}),
                ),
            )]
            .into(),
        );
    }
    for values in components.values_mut() {
        values.insert("private".into(), component("custom:state", json!({"padding":"x".repeat(64 * 1024),"unrelated":[{"large":1e100}],"roughness":-999,"sourceHash":"not-a-render-source"})));
    }
    let ids = components.keys().cloned().collect::<Vec<_>>();
    ReadModel {
        game_pause: None,
            failed: false,
        metadata: ids.iter().map(|id| (id.clone(), json!({"id":id,"name":"not exported","enabled":true,"visible":true,"order":7,"private":{"x":1}}))).collect(),
        components,
        transforms: (!space3d).then(|| ids.iter().map(|id| (id.clone(), [1.,0.,0.,1.,2.,3.])).collect()),
        transforms3d: (space3d || mixed).then(|| ids.iter().map(|id| (id.clone(), [1.,0.,0.,0.,1.,0.,0.,0.,1.,2.,3.,4.])).collect()),
    }
}
fn projection(source: &ReadModel, selected: bool, space3d: bool, mixed: bool) -> Projection {
    Projection::new(
        source,
        BTreeMap::new(),
        None,
        selected,
        space3d,
        mixed,
        "scene:borrow".into(),
    )
    .unwrap()
}
fn owned_apply(
    source: &ReadModel,
    p: &Projection,
    scene: &mut ProjectionCache,
    id: &str,
    tick: u64,
) -> Result<(), String> {
    scene.tick = tick;
    let mut cache = super::capture::Cache::default();
    let input = cache.capture(source, &p.animation, id.into()).0;
    scene.apply(input, &mut Default::default())
}
fn owned_initialize(
    source: &ReadModel,
    p: &Projection,
    scene: &mut ProjectionCache,
    tick: u64,
) -> Result<(), String> {
    for id in source.metadata.keys() {
        owned_apply(source, p, scene, id, tick)?;
    }
    scene.finish()
}
fn observation(scene: &ProjectionCache) -> Value {
    json!({
        "parts":scene.parts.iter().map(|(id,p)| (id,json!([p.0,p.1]))).collect::<BTreeMap<_,_>>(),
        "lights":scene.lights,"orders":scene.orders,"cameras2d":scene.cameras2d,
        "cameras3d":scene.cameras3d,"active2d":scene.active2d,
        "streaming":scene.stream_cells.report(),"converted":scene.converted
    })
}

#[test]
fn borrowed_initialization_matches_owned_2d_3d_mixed_and_seed_accounting() {
    for (space3d, mixed) in [(false, false), (true, false), (false, true)] {
        let source = source_model(space3d, mixed);
        let mut p = projection(&source, true, space3d, mixed);
        let mut owned = ProjectionCache::new(
            Arc::default(),
            true,
            space3d,
            mixed,
            source.transforms.is_some(),
        );
        owned_initialize(&source, &p, &mut owned, 10).unwrap();
        p.initialize(&source, version(10)).unwrap();
        assert_eq!(observation(&p.scene), observation(&owned));
        assert_eq!(p.scene.admit_seed().unwrap(), owned.admit_seed().unwrap());
        assert_eq!(
            p.scene.reuse_bytes, 0,
            "immediate reads retain only their outputs"
        );
        let output = observation(&p.scene).to_string();
        assert!(!output.contains("not-a-render-source"));
        assert!(!output.contains("not exported"));
    }
}

#[test]
fn borrowed_initialization_preserves_owned_type_material_and_partition_failures() {
    for kind in [
        "missing-type",
        "duplicate",
        "material",
        "partition",
        "camera",
        "partition-before-burst-and-type",
        "disabled-burst",
    ] {
        let mut source = source_model(true, false);
        match kind {
            "missing-type" => {
                source
                    .components
                    .get_mut("mesh")
                    .unwrap()
                    .get_mut("private")
                    .unwrap()
                    .component_type = None
            }
            "duplicate" => {
                source
                    .components
                    .get_mut("mesh")
                    .unwrap()
                    .insert("other".into(), component("render:mesh3d", json!({})));
            }
            "material" => {
                source.components.get_mut("mesh").unwrap().insert(
                    "material".into(),
                    component("render:material", json!({"roughness":-1})),
                );
            }
            "partition" => {
                let mut c = component(super::stream_cells::TYPE, json!({"version":"wrong"}));
                c.enabled = false;
                source
                    .components
                    .get_mut("mesh")
                    .unwrap()
                    .insert("cell".into(), c);
            }
            "camera" => {
                source
                    .components
                    .get_mut("camera3d")
                    .unwrap()
                    .get_mut("camera")
                    .unwrap()
                    .value["primary"] = json!(false);
            }
            "partition-before-burst-and-type" => {
                let values = source.components.get_mut("mesh").unwrap();
                values.get_mut("private").unwrap().component_type = None;
                values.insert(
                    "burst".into(),
                    component(super::burst::TYPE, json!({"version":"wrong"})),
                );
                values.insert(
                    "cell".into(),
                    component(super::stream_cells::TYPE, json!({"version":"wrong"})),
                );
            }
            "disabled-burst" => {
                source.metadata.get_mut("mesh").unwrap()["enabled"] = json!(false);
                source.components.get_mut("mesh").unwrap().insert(
                    "burst".into(),
                    component(super::burst::TYPE, json!({"version":"wrong"})),
                );
            }
            _ => unreachable!(),
        }
        let mut p = projection(&source, true, true, false);
        let mut owned = ProjectionCache::new(Arc::default(), true, true, false, false);
        let expected = owned_initialize(&source, &p, &mut owned, 0).unwrap_err();
        if kind == "partition-before-burst-and-type" {
            assert_eq!(
                expected, "NATIVE_STREAM_CELL_INVALID",
                "partition admission precedes burst and converter type checks"
            );
        }
        if kind == "disabled-burst" {
            assert!(
                expected.starts_with("NATIVE_BURST3D_INVALID"),
                "disabled objects still admit effect definitions"
            );
        }
        assert_eq!(
            p.initialize(&source, version(0)).unwrap_err(),
            expected,
            "{kind}"
        );
    }
}

#[test]
fn borrowed_updates_keep_animation_and_removal_independent_of_captured_frames() {
    let mut source = source_model(true, false);
    source
        .metadata
        .insert("clock".into(), json!({"enabled":true}));
    source.components.insert(
        "clock".into(),
        [(
            "clock".into(),
            component("animation:clock", json!({"positionTick":3})),
        )]
        .into(),
    );
    source.components.get_mut("mesh").unwrap().insert("animation".into(),component("render:animation",json!({"clockObject":"clock","clockComponent":"clock","sourcePath":"asset.glb","sourceHash":"a".repeat(64),"skinId":"skin:neutral"})));
    let mut p = projection(&source, false, true, false);
    let mut owned = ProjectionCache::new(Arc::default(), false, true, false, false);
    p.initialize(&source, version(3)).unwrap();
    owned_initialize(&source, &p, &mut owned, 3).unwrap();
    let old = p.scene.parts["mesh"].clone();
    assert_eq!(old.1[0]["animation"]["state"]["positionTick"], 3);
    source
        .components
        .get_mut("clock")
        .unwrap()
        .get_mut("clock")
        .unwrap()
        .value["positionTick"] = json!(8);
    source
        .transforms3d
        .as_mut()
        .unwrap()
        .get_mut("mesh")
        .unwrap()[9] = 9.;
    p.convert(&source, version(8), "mesh").unwrap();
    owned_apply(&source, &p, &mut owned, "mesh", 8).unwrap();
    assert_eq!(observation(&p.scene), observation(&owned));
    assert_eq!(
        p.scene.parts["mesh"].1[0]["animation"]["state"]["positionTick"],
        8
    );
    assert_eq!(old.1[0]["animation"]["state"]["positionTick"], 3);
    assert_eq!(old.1[0]["worldMatrix"][12], 2.);
    source
        .components
        .get_mut("clock")
        .unwrap()
        .get_mut("clock")
        .unwrap()
        .enabled = false;
    let expected = owned_apply(&source, &p, &mut owned, "mesh", 9).unwrap_err();
    assert_eq!(
        p.convert(&source, version(9), "mesh").unwrap_err(),
        expected
    );
    source.metadata.get_mut("mesh").unwrap()["enabled"] = json!(false);
    p.convert(&source, version(9), "mesh").unwrap();
    owned_apply(&source, &p, &mut owned, "mesh", 9).unwrap();
    assert_eq!(
        observation(&p.scene),
        observation(&owned),
        "disabled objects must not eagerly propagate captured animation errors"
    );
    source.metadata.remove("mesh");
    p.convert(&source, version(10), "mesh").unwrap();
    owned_apply(&source, &p, &mut owned, "mesh", 10).unwrap();
    assert_eq!(observation(&p.scene), observation(&owned));
    assert!(!p.scene.parts.contains_key("mesh"));
    assert_eq!(old.1[0]["animation"]["state"]["positionTick"], 3);
}

#[test]
fn borrowed_seed_keeps_streaming_owned_job_versions_budget_and_release() {
    let mut source = source_model(true, false);
    source.components.get_mut("mesh").unwrap().insert("cell".into(),component(super::stream_cells::TYPE,json!({
        "version":"native-static-stream-cell/1","cell":"cell:neutral","min":{"x":0,"y":-10,"z":0},
        "max":{"x":100,"y":100,"z":100},"loadDistance":20,"unloadDistance":40
    })));
    let mut p = projection(&source, true, true, false);
    let mut owned = ProjectionCache::new(Arc::default(), true, true, false, false);
    p.initialize(&source, version(0)).unwrap();
    owned_initialize(&source, &p, &mut owned, 0).unwrap();
    assert_eq!(observation(&p.scene), observation(&owned));
    assert!(p.scene.stream_cells.includes("mesh"));
    let resources = Arc::downgrade(&p.scene.resources);
    p.begin_prepared(&source, version(0)).unwrap();
    p.capture_display(&source, version(1), ["mesh".into()].into(), false);
    let mut job = p.display_job.take().unwrap();
    assert!(job.bytes.is_ok());
    assert_eq!(job.inputs[0].matrix3d.unwrap()[9], 2.);
    source
        .transforms3d
        .as_mut()
        .unwrap()
        .get_mut("mesh")
        .unwrap()[9] = 90.;
    source
        .components
        .get_mut("mesh")
        .unwrap()
        .get_mut("mesh")
        .unwrap()
        .value["primitive"] = json!("unsupported");
    assert_eq!(job.inputs[0].values["mesh"].value["primitive"], "cube");
    let identity = CommitIdentity {
        sequence: 1,
        tick: 1,
        ..CommitIdentity::initial("session:borrow", "revision:borrow", 0)
    };
    job.identity = identity.clone();
    let mut header = json!({"payload":{}});
    crate::frame::stamp(&mut header, &identity);
    let mut packet = Packet {
        prepared: None,
        display: None,
        parts: vec![],
        order: None,
        selected: false,
        attachments: None,
        observer: None,
    };
    let mut owner = super::prepare::Owner::default();
    owner
        .prepare(job, &identity, &mut header, &mut packet)
        .unwrap();
    let draw = packet
        .parts
        .iter()
        .flat_map(|part| part.1.iter())
        .find(|draw| draw["objectId"] == "mesh")
        .unwrap();
    assert_eq!(draw["worldMatrix"][12], 2.);
    assert_eq!(draw["streamCell"]["cell"], "cell:neutral");
    p.capture_display(&source, version(2), ["mesh".into()].into(), false);
    let bad = p.display_job.take().unwrap();
    assert_eq!(
        owner
            .prepare(bad, &identity, &mut header, &mut packet)
            .unwrap_err(),
        "NATIVE_DISPLAY_PREPARATION_IDENTITY"
    );
    drop(owner);
    drop(packet);
    drop(p);
    assert!(
        resources.upgrade().is_none(),
        "neither borrowed input nor detached owner leaks the catalog"
    );

    let source = source_model(true, false);
    let mut p = projection(&source, true, true, false);
    p.scene.resources = Arc::new(
        [(
            "large".into(),
            json!({"unused":"x".repeat(crate::budget::OUTPUT_BYTES)}),
        )]
        .into(),
    );
    p.initialize(&source, version(0)).unwrap();
    p.begin_prepared(&source, version(0)).unwrap();
    p.capture_display(&source, version(1), BTreeSet::new(), false);
    assert!(
        p.display_job.as_ref().unwrap().bytes.is_err(),
        "borrowed initialization must not bypass seed admission"
    );
}

fn stream_pair() -> (ReadModel, Projection, Projection, super::prepare::Owner) {
    let mut source = source_model(true, false);
    source.components.get_mut("mesh").unwrap().insert("cell".into(), component(super::stream_cells::TYPE, json!({
        "version":"native-static-stream-cell/1","cell":"cell:neutral","min":{"x":0,"y":-10,"z":0},
        "max":{"x":100,"y":100,"z":100},"loadDistance":20,"unloadDistance":40
    })));
    let mut local = projection(&source, true, true, false);
    let mut prepared = projection(&source, true, true, false);
    local.initialize(&source, version(0)).unwrap();
    prepared.initialize(&source, version(0)).unwrap();
    prepared.begin_prepared(&source, version(0)).unwrap();
    (source, local, prepared, Default::default())
}
fn stream_identity(tick: u64) -> CommitIdentity {
    CommitIdentity {
        tick,
        sequence: tick,
        ..CommitIdentity::initial("session:borrow", "revision:borrow", 0)
    }
}
fn refresh(
    p: &Projection,
    source: &ReadModel,
    request: u64,
    identity: CommitIdentity,
) -> crate::frame::ProjectionRefresh {
    let (mut snapshot, packet) = p
        .refresh_snapshot(source, false)
        .unwrap()
        .expect("prepared scene owner");
    crate::frame::stamp(&mut snapshot, &identity);
    crate::frame::ProjectionRefresh {
        request,
        identity,
        snapshot,
        pending_scene: Some(packet),
        controller: None,
    }
}
fn apply_stream_pair(
    source: &ReadModel,
    local: &mut Projection,
    prepared: &mut Projection,
    owner: &mut super::prepare::Owner,
    tick: u64,
    dirty: BTreeSet<String>,
) -> Value {
    local
        .apply(
            source,
            version(tick),
            dirty.clone(),
            Mode::Immediate,
            &mut Default::default(),
        )
        .unwrap();
    prepared
        .apply(
            source,
            version(tick),
            dirty,
            Mode::Prepared {
                capture_pose: false,
            },
            &mut Default::default(),
        )
        .unwrap();
    let identity = stream_identity(tick);
    let (mut header, packet) = prepared.shared_display_snapshot(source, false);
    let mut packet = packet.unwrap();
    let mut job = packet.display.take().unwrap();
    job.identity = identity.clone();
    crate::frame::stamp(&mut header, &identity);
    owner
        .prepare(job, &identity, &mut header, &mut packet)
        .unwrap();
    let complete = packet.expand(header).unwrap();
    let mut expected = local.snapshot(source);
    crate::frame::stamp(&mut expected, &identity);
    assert_eq!(complete, expected);
    assert_eq!(
        serde_json::to_vec(&complete).unwrap(),
        serde_json::to_vec(&expected).unwrap()
    );
    expected
}
#[test]
fn prepared_refresh_exports_same_residency_history_as_synchronous_and_shared_frames() {
    let (mut source, mut local, mut prepared, mut owner) = stream_pair();
    let mut last = Value::Null;
    for (tick, x, entered, left, resident) in [
        (1, 130., 1, 0, true),
        (2, 350., 1, 1, false),
        (3, 130., 1, 1, false),
        (4, 115., 2, 1, true),
    ] {
        source
            .transforms3d
            .as_mut()
            .unwrap()
            .get_mut("camera3d")
            .unwrap()[9] = x;
        let expected = apply_stream_pair(
            &source,
            &mut local,
            &mut prepared,
            &mut owner,
            tick,
            ["camera3d".into()].into(),
        );
        assert_eq!(expected["payload"]["streaming"]["entered"], entered);
        assert_eq!(expected["payload"]["streaming"]["left"], left);
        assert_eq!(
            expected["payload"]["drawables"].as_array().unwrap().len(),
            usize::from(resident)
        );
        let mut refresh = refresh(&prepared, &source, tick, stream_identity(tick));
        assert_eq!(
            crate::budget::refresh_bytes(
                &refresh,
                crate::budget::OUTPUT_BYTES
            )
            .unwrap(),
            crate::budget::OUTPUT_BYTES
        );
        assert!(
            crate::budget::refresh_bytes(
                &refresh,
                crate::budget::OUTPUT_BYTES - 1
            )
            .is_err()
        );
        let charged = owner
            .complete_refresh(&mut refresh, crate::budget::OUTPUT_BYTES)
            .unwrap();
        assert!(refresh.pending_scene.is_none());
        assert_eq!(
            charged,
            crate::budget::refresh_bytes(
                &refresh,
                crate::budget::OUTPUT_BYTES
            )
            .unwrap()
        );
        assert_eq!(refresh.snapshot, expected);
        assert_eq!(
            serde_json::to_vec(&refresh.snapshot).unwrap(),
            serde_json::to_vec(&expected).unwrap()
        );
        last = expected;
    }
    // No-change Tick has no ProjectionCache job; the reliable frontier still covers it.
    local
        .apply(
            &source,
            version(5),
            Default::default(),
            Mode::Immediate,
            &mut Default::default(),
        )
        .unwrap();
    prepared
        .apply(
            &source,
            version(5),
            Default::default(),
            Mode::Prepared {
                capture_pose: false,
            },
            &mut Default::default(),
        )
        .unwrap();
    assert!(prepared.display_job.is_none());
    let mut idle = refresh(&prepared, &source, 5, stream_identity(5));
    owner
        .complete_refresh(&mut idle, crate::budget::OUTPUT_BYTES)
        .unwrap();
    let mut expected = local.snapshot(&source);
    crate::frame::stamp(&mut expected, &stream_identity(5));
    assert_eq!(idle.snapshot, expected);
    assert_eq!(
        idle.snapshot["payload"]["streaming"],
        last["payload"]["streaming"]
    );
    source.components.get_mut("mesh").unwrap().remove("cell");
    let expected = apply_stream_pair(
        &source,
        &mut local,
        &mut prepared,
        &mut owner,
        6,
        ["mesh".into()].into(),
    );
    assert_eq!(expected["payload"]["streaming"]["left"], 2);
    assert_eq!(expected["payload"]["streaming"]["members"], 0);
    let mut empty = refresh(&prepared, &source, 6, stream_identity(6));
    owner
        .complete_refresh(&mut empty, crate::budget::OUTPUT_BYTES)
        .unwrap();
    assert_eq!(empty.snapshot, expected);
}
#[test]
fn prepared_refresh_rejects_foreign_old_duplicate_and_final_payload_over_budget() {
    for fault in 0..7 {
        let (source, mut local, mut prepared, mut owner) = stream_pair();
        let expected = apply_stream_pair(
            &source,
            &mut local,
            &mut prepared,
            &mut owner,
            1,
            ["mesh".into()].into(),
        );
        let mut r = refresh(&prepared, &source, 1, stream_identity(1));
        let mut limit = crate::budget::OUTPUT_BYTES;
        match fault {
            0 => r.identity.session = "session:foreign".into(),
            1 => r.identity.execution_revision = "revision:foreign".into(),
            2 => r.identity.generation += 1,
            3 => r.identity.sequence = 0,
            4 => r.identity.tick = 0,
            5 => {
                owner.complete_refresh(&mut r, limit).unwrap();
                r = refresh(&prepared, &source, 1, stream_identity(1));
            }
            _ => {
                let mut completed = crate::frame::ProjectionRefresh {
                    request: 1,
                    identity: stream_identity(1),
                    snapshot: expected,
                    controller: None,
                    pending_scene: None,
                };
                let all_fields =
                    crate::budget::refresh_bytes(&completed, limit).unwrap();
                completed.snapshot["payload"]
                    .as_object_mut()
                    .unwrap()
                    .remove("streaming");
                limit = crate::budget::refresh_bytes(&completed, limit).unwrap();
                assert!(
                    limit < all_fields,
                    "streaming must participate in final output accounting"
                );
            }
        }
        crate::frame::stamp(&mut r.snapshot, &r.identity);
        assert!(
            owner.complete_refresh(&mut r, limit).is_err(),
            "fault {fault}"
        );
        let mut valid = refresh(&prepared, &source, 2, stream_identity(1));
        assert_eq!(
            owner
                .complete_refresh(&mut valid, crate::budget::OUTPUT_BYTES)
                .unwrap_err(),
            "NATIVE_DISPLAY_PREPARATION_REOPEN_REQUIRED"
        );
    }
}
