//! Frozen pre-change snapshot oracle from sKhNdR inputs/3 (7a1ea69d726a6ee69ad2c1c269aa3d68eacf4e9c608a5565286ee8cad93a1c53).
//! Test only; not a production SDK or compatibility path.
use super::*;
use crate::projection::snapshot::number;

// The historical oracle deliberately stays frozen. Its neutral fixture has no
// stream-cell declarations; extend the current contract independently of the
// production report implementation, including every zero-valued field.
fn current_zero_cell_fixture(mut frozen: Value) -> Value {
    if let Some(payload) = frozen.get_mut("payload") {
        payload["streaming"] = json!({
            "version":"native-static-stream-observation/1", "members":0,
            "residentCells":[], "residentMembers":0, "entered":0, "left":0,
            "metadataBytes":0,
            "scope":"static-visual-resources only; authoritative activity and physics residency have independent owners"
        });
    }
    frozen
}
#[test]
fn consumer_order_matches_frozen_oracle_and_detaches_order_before_later_changes() {
    let (program, scene) = super::tests::fixture();
    let mut player = ExecutionOwner::open(&program, &scene).unwrap();
    for (id, order) in [
        ("fixture:z", -0.0),
        ("fixture:a", 0.0),
        ("fixture:b", -1.0),
        ("fixture:c", 0.0),
    ] {
        player
            .source
            .metadata
            .insert(id.into(), json!({"order":order}));
        player.visual.scene.parts.insert(
            id.into(),
            crate::projection_packet::Part::new((
                vec![json!({"id":id})],
                vec![json!({"id":id,"layer":0})],
            )),
        );
    }
    for selected in [false, true] {
        player.visual.scene.selected = selected;
        let expected = current_zero_cell_fixture(player.frozen_snapshot_before());
        let (header, packet) = player.visual.shared_display_snapshot(&player.source, false);
        let packet = packet.unwrap();
        assert_eq!(packet.order.as_ref().unwrap().len(), packet.parts.len());
        // Sorting must be delayed: these captures still follow semantic ID order.
        let order = packet.order.as_ref().unwrap();
        assert!(order.windows(2).any(|p| p[0].total_cmp(&p[1]).is_gt()));
        player
            .source
            .metadata
            .insert("fixture:b".into(), json!({"order":100.0}));
        let actual = packet.expand(header).unwrap();
        assert_eq!(
            serde_json::to_vec(&actual).unwrap(),
            serde_json::to_vec(&expected).unwrap()
        );
        player
            .source
            .metadata
            .insert("fixture:b".into(), json!({"order":-1.0}));
        let (header, packet) = player.visual.shared_display_snapshot(&player.source, false);
        let mut packet = packet.unwrap();
        packet.order.as_mut().unwrap().pop();
        assert_eq!(
            packet.expand(header).unwrap_err(),
            "NATIVE_COMMIT_PROJECTION_ORDER"
        );
    }
}
#[test]
fn shared_presentation_preserves_old_frame_across_actual_ticks_and_parts_replacement() {
    let (program, scene) = super::tests::fixture();
    let mut player = ExecutionOwner::open(&program, &scene).unwrap();
    for tick in 0..32 {
        let expected = player.visual.display_snapshot(&player.source);
        let (header, packet) = player.visual.shared_display_snapshot(&player.source, false);
        assert_eq!(header["payload"]["drawables"], json!([]));
        let packet = packet.unwrap();
        let previous_parts = packet.parts.clone();
        player
            .step(&[json!({"action":"input:move","value":if tick%2==0{1.}else{0.}})])
            .unwrap();
        let after = player.visual.display_snapshot(&player.source);
        assert!(
            previous_parts.iter().any(|old| player
                .visual
                .scene
                .parts
                .values()
                .any(|now| std::sync::Arc::ptr_eq(old, now))),
            "unchanged parts should remain shared"
        );
        let mut expanded = packet.expand(header).unwrap();
        assert_eq!(expanded, expected);
        assert_eq!(
            serde_json::to_vec(&expanded).unwrap(),
            serde_json::to_vec(&expected).unwrap()
        );
        expanded["payload"]["drawables"][0]["id"] = json!("mutated:consumer");
        assert_eq!(player.visual.display_snapshot(&player.source), after);
    }
    let expected = player.visual.display_snapshot(&player.source);
    let (header, packet) = player.visual.shared_display_snapshot(&player.source, false);
    player.visual.scene.parts.clear();
    assert_eq!(packet.unwrap().expand(header).unwrap(), expected);
}
trait FrozenSnapshot { fn frozen_snapshot_before(&self) -> Value; }
impl FrozenSnapshot for ExecutionOwner {
    fn frozen_snapshot_before(&self) -> Value {
        if self.source.ensure_ready().is_err() {
            return json!({"status":"failed","code":"NATIVE_PLAYER_RENDER_FAILED","tick":self.tick()});
        }
        let mut ids = self.visual.scene.parts.keys().collect::<Vec<_>>();
        ids.sort_by(|a, b| {
            number(self.source.metadata[*a].get("order"), 0.)
                .total_cmp(&number(self.source.metadata[*b].get("order"), 0.))
                .then_with(|| a.cmp(b))
        });
        let cameras = ids
            .iter()
            .flat_map(|id| self.visual.scene.parts[*id].0.iter().cloned())
            .collect::<Vec<_>>();
        let mut drawables = ids
            .iter()
            .flat_map(|id| self.visual.scene.parts[*id].1.iter().cloned())
            .collect::<Vec<_>>();
        if let Some(controller) = &self.visual.controller {
            if let Err(code) = controller.project_attachments(&mut drawables) {
                return json!({"status":"failed","code":code,"tick":self.tick()});
            }
        }
        if self.visual.scene.selected {
            drawables.sort_by(|a, b| {
                number(a.get("layer"), 0.)
                    .total_cmp(&number(b.get("layer"), 0.))
                    .then_with(|| a["id"].as_str().cmp(&b["id"].as_str()))
            });
        }
        let mut lights = self
            .visual
            .scene
            .lights
            .values()
            .flat_map(|part| part.iter().cloned())
            .collect::<Vec<_>>();
        lights.sort_by(|a, b| a["id"].as_str().cmp(&b["id"].as_str()));
        let mut result = json!({"protocolVersion":"3.0.0-preview.1","kind":"render.snapshot","sessionId":self.session.id(),"generation":1,"sequence":self.tick(),"tick":self.tick(),"payload":{"activeSceneId":self.scene_id,"cameras":cameras,"drawables":drawables,"lights":lights,"resources":self.visual.scene.resources.values().collect::<Vec<_>>()}});
        if let Some(packet) = self
            .visual
            .controller
            .as_ref()
            .and_then(crate::native_controller_projection::Projection::packet)
        {
            result["payload"]["controller"] = packet.clone();
        }
        result
    }
}

#[test]
fn frozen_snapshot_values_bytes_order_and_detachment_preserved() {
    let (program, scene) = super::tests::fixture();
    let mut player = ExecutionOwner::open(&program, &scene).unwrap();
    for i in 0..32 {
        if i > 0 {
            player.step(&[]).unwrap();
        }
        // Extra nested presentation rows exercise direct Value ownership and sorting,
        // independent of the fixture's actual simulation/component layout.
        player.visual.scene.parts.insert("fixture:extra".into(),crate::projection_packet::Part::new((vec![json!({"id":"camera:extra","matrix":[1.,0.,0.,1.],"settings":{"clear":[0.,0.,0.,1.]}})],vec![json!({"id":"render:z","layer":i%3,"children":[{"numbers":[0.,-0.,1e-300,1e100],"null":null}] }),json!({"id":"render:a","layer":-1})])));
        player
            .source
            .metadata
            .insert("fixture:extra".into(), json!({"order":31-i}));
        player.visual.scene.lights.insert(
            "fixture:extra".into(),
            vec![
                json!({"id":"light:z","nested":{"value":i}}),
                json!({"id":"light:a"}),
            ],
        );
        std::sync::Arc::make_mut(&mut player.visual.scene.resources).insert(
            "resource:extra".into(),
            json!({"id":"resource:extra","payload":{"array":[true,false,null,"Unicode 游戏"]}}),
        );
        for selected in [false, true] {
            player.visual.scene.selected = selected;
            let before = current_zero_cell_fixture(player.frozen_snapshot_before());
            let current = player.visual.snapshot(&player.source);
            assert_eq!(current, before);
            let (header, packet) = player.visual.shared_display_snapshot(&player.source, false);
            let shared = packet.unwrap().expand(header).unwrap();
            assert_eq!(shared, current);
            assert_eq!(
                serde_json::to_vec(&shared).unwrap(),
                serde_json::to_vec(&current).unwrap()
            );
            assert_eq!(
                serde_json::to_vec(&current).unwrap(),
                serde_json::to_vec(&before).unwrap()
            );
            let mut detached = current;
            detached["payload"]["drawables"][0]["id"] = json!("mutated");
            detached["payload"]["resources"][0]["id"] = json!("mutated-resource");
            assert_eq!(player.visual.snapshot(&player.source), before);
        }
        // Admission remains generic for subsequent real steps; selected sort above
        // does not manufacture a selected runtime/camera capability.
        player.visual.scene.selected = false;
    }
    player.source.reject();
    assert_eq!(
        player.visual.snapshot(&player.source),
        player.frozen_snapshot_before()
    );
}

#[test]
fn malformed_committed_read_model_rejects_following_ticks_and_partial_snapshots() {
    for missing in ["type", "enabled"] {
        let (mut program, scene) = tests::fixture();
        program["program"]["systems"][0]["writable"]
            .as_array_mut()
            .unwrap()
            .push(json!({"object":"fixture:camera","component":"instance:camera"}));
        program["program"]["modules"][0]["code"] = json!(
            "exports.movement={onFixedUpdate(ctx){const n=ctx.readInput('input:move')||0;ctx.writeField('fixture:actor','instance:transform','/position/x',ctx.readField('fixture:actor','instance:transform','/position/x')+n);ctx.writeField('fixture:camera','instance:camera','/zoom',2);}};"
        );
        let mut player = ExecutionOwner::open(&program, &scene).unwrap();
        // Exercise the real committed DTO boundary with an actually advanced
        // runtime. Only its second changed row loses required admission data.
        let good = player
            .session
            .advance(&[json!({"action":"input:move","value":3})])
            .unwrap();
        assert_eq!(player.tick(), 1);
        assert_eq!(good.world.components.len(), 2);
        let (first_key, first_value) = &good.world.components[0];
        let (last_key, last_value) = &good.world.components[1];
        let expected_first = first_value.as_ref().unwrap().clone();
        let before_first = player.source.components[&first_key.object][&first_key.component]
            .value
            .clone();
        let before_last = player.source.components[&last_key.object][&last_key.component]
            .value
            .clone();
        assert_ne!(expected_first, before_first);
        assert_ne!(last_value.as_ref().unwrap(), &before_last);
        let mut malformed = good.clone();
        if missing == "type" {
            malformed.world.types.retain(|(key, _)| key != last_key);
        } else {
            malformed.world.enabled.retain(|(key, _)| key != last_key);
        }
        assert_eq!(
            player.source.apply(malformed).unwrap_err(),
            "NATIVE_PLAYER_DELTA_INVALID",
            "{missing}"
        );
        assert_eq!(
            player.source.components[&first_key.object][&first_key.component].value, expected_first,
            "the first valid row was installed before the failure"
        );
        assert_eq!(
            player.source.components[&last_key.object][&last_key.component].value, before_last,
            "the malformed row was rejected"
        );
        let partial = player.source.components.clone();
        assert_eq!(
            player.source.apply(good.clone()).unwrap_err(),
            "SDK_SESSION_FAILED: selected presentation requires rebuild"
        );
        assert_eq!(
            player.source.components, partial,
            "a valid retry cannot revive a partial owner"
        );
        let system_calls = player.runtime().work().system_calls;
        assert_eq!(
            player.step(&[]).unwrap_err(),
            "SDK_SESSION_FAILED: selected presentation requires rebuild"
        );
        assert_eq!(
            player
                .step_prepared(&[], &mut Default::default(), true)
                .unwrap_err(),
            "SDK_SESSION_FAILED: selected presentation requires rebuild"
        );
        assert_eq!(
            player.tick(),
            1,
            "authority remains at the actual committed Tick"
        );
        assert_eq!(player.runtime().work().system_calls, system_calls);
        for full in [false, true] {
            let snapshot = if full {
                player.visual.snapshot(&player.source)
            } else {
                player.visual.display_snapshot(&player.source)
            };
            assert_eq!(snapshot["code"], "NATIVE_PLAYER_RENDER_FAILED");
            assert!(snapshot.get("payload").is_none());
            let (snapshot, packet) = player.visual.shared_display_snapshot(&player.source, full);
            assert_eq!(snapshot["code"], "NATIVE_PLAYER_RENDER_FAILED");
            assert!(snapshot.get("payload").is_none());
            assert!(
                packet.is_none(),
                "{missing}: no partial packet may be published"
            );
        }
    }
}

fn static_stream_fixture() -> (ai_game_presentation::read_model::ReadModel, crate::projection::Projection) {
    use ai_game_core::ComponentData;
    let component = |kind: &str, value| ComponentData {
        enabled: true,
        component_type: Some(kind.into()),
        value,
    };
    let mut components: BTreeMap<String, BTreeMap<String, ComponentData>> = BTreeMap::new();
    components.insert(
        "camera".into(),
        [(
            "camera".into(),
            component(
                "render:camera3d",
                json!({
                    "fieldOfView":60,"primary":true,"near":0.1,"far":1000,
                    "clearColor":"#08121f","projection":"perspective","orthographicHeight":30
                }),
            ),
        )]
        .into(),
    );
    for (id, x) in [("global", None), ("near", Some(0.)), ("far", Some(300.))] {
        let mut values = BTreeMap::from([(
            "mesh".into(),
            component("render:mesh3d", json!({"primitive":"cube"})),
        )]);
        if let Some(x) = x {
            values.insert(
                "cell".into(),
                component(
                    "render:stream-cell",
                    json!({
                        "version":"native-static-stream-cell/1", "cell":format!("cell:{id}"),
                        "min":{"x":x,"y":-10,"z":-10}, "max":{"x":x+100.,"y":10,"z":10},
                        "loadDistance":20, "unloadDistance":40
                    }),
                ),
            );
        }
        components.insert(id.into(), values);
    }
    let source = ai_game_presentation::read_model::ReadModel {
        game_pause: None,
            failed: false,
        metadata: components
            .keys()
            .enumerate()
            .map(|(order, id)| {
                (
                    id.clone(),
                    json!({"id":id,"enabled":true,"visible":true,"order":order}),
                )
            })
            .collect(),
        transforms3d: Some(
            components
                .keys()
                .map(|id| (id.clone(), [1., 0., 0., 0., 1., 0., 0., 0., 1., 0., 0., 0.]))
                .collect(),
        ),
        transforms: None,
        components,
    };
    let mut projection = crate::projection::Projection::new(
        &source,
        BTreeMap::new(),
        None,
        true,
        true,
        false,
        "scene:neutralstream".into(),
    )
    .unwrap();
    projection.initialize(&source, stream_version(0)).unwrap();
    (source, projection)
}
fn stream_version(tick: u64) -> crate::projection::Version<'static> {
    crate::projection::Version {
        session: "session:neutralstream",
        revision: "revision:neutralstream",
        tick,
    }
}
fn local_stream_snapshot(
    projection: &mut crate::projection::Projection,
    source: &ai_game_presentation::read_model::ReadModel,
    expected_objects: &[&str],
) -> Value {
    let expected_ids = expected_objects
        .iter()
        .copied()
        .collect::<std::collections::BTreeSet<_>>();
    let mut observed = None;
    for full in [false, true] {
        let snapshot = if full {
            projection.snapshot(source)
        } else {
            projection.display_snapshot(source)
        };
        let ids = snapshot["payload"]["drawables"]
            .as_array()
            .unwrap()
            .iter()
            .map(|row| row["objectId"].as_str().unwrap())
            .collect::<std::collections::BTreeSet<_>>();
        assert_eq!(
            ids, expected_ids,
            "only resident static members and global objects draw"
        );
        let (header, packet) = projection.shared_display_snapshot(source, full);
        let shared = packet.unwrap().expand(header).unwrap();
        assert_eq!(shared, snapshot);
        assert_eq!(
            serde_json::to_vec(&shared).unwrap(),
            serde_json::to_vec(&snapshot).unwrap()
        );
        observed = Some(snapshot);
    }
    observed.unwrap()
}

#[test]
fn local_streaming_full_shared_filter_and_retained_packet_preserve_history() {
    let (mut source, mut projection) = static_stream_fixture();
    let initial = local_stream_snapshot(&mut projection, &source, &["global", "near"]);
    assert_eq!(initial["payload"]["streaming"]["members"], 2);
    assert_eq!(initial["payload"]["streaming"]["residentMembers"], 1);
    assert_eq!(
        initial["payload"]["streaming"]["residentCells"],
        json!(["cell:near"])
    );
    assert_eq!(initial["payload"]["streaming"]["entered"], 1);
    assert_eq!(initial["payload"]["streaming"]["left"], 0);
    assert!(
        initial["payload"]["streaming"]["metadataBytes"]
            .as_u64()
            .unwrap()
            > 0
    );
    let (old_header, old_packet) = projection.shared_display_snapshot(&source, true);
    let old_packet = old_packet.unwrap();
    let retained = std::sync::Arc::downgrade(
        old_packet
            .parts
            .iter()
            .find(|part| part.1.iter().any(|row| row["objectId"] == "near"))
            .unwrap(),
    );

    let converted = projection.converted();
    projection
        .apply(
            &source,
            stream_version(1),
            Default::default(),
            crate::projection::Mode::Immediate,
            &mut Default::default(),
        )
        .unwrap();
    let idle = local_stream_snapshot(&mut projection, &source, &["global", "near"]);
    assert_eq!(
        projection.converted(),
        converted,
        "idle does not reconvert the scene"
    );
    assert_eq!(
        idle["payload"]["streaming"],
        initial["payload"]["streaming"]
    );

    for (tick, camera_x, objects, resident, entered, left) in [
        (2, 130., vec!["global", "near"], "cell:near", 1, 0),
        (3, 350., vec!["far", "global"], "cell:far", 2, 1),
        (4, 130., vec!["global"], "", 2, 2),
        (5, 115., vec!["global", "near"], "cell:near", 3, 2),
    ] {
        source
            .transforms3d
            .as_mut()
            .unwrap()
            .get_mut("camera")
            .unwrap()[9] = camera_x;
        let before = projection.converted();
        projection
            .apply(
                &source,
                stream_version(tick),
                ["camera".into()].into(),
                crate::projection::Mode::Immediate,
                &mut Default::default(),
            )
            .unwrap();
        let snapshot = local_stream_snapshot(&mut projection, &source, &objects);
        assert_eq!(
            projection.converted(),
            before + 1,
            "camera movement does not reconvert static members"
        );
        let report = &snapshot["payload"]["streaming"];
        assert_eq!(
            report["residentCells"],
            if resident.is_empty() {
                json!([])
            } else {
                json!([resident])
            }
        );
        assert_eq!(report["residentMembers"], objects.len() - 1);
        assert_eq!(report["entered"], entered);
        assert_eq!(report["left"], left);
    }
    drop(projection);
    drop(source);
    assert!(
        retained.upgrade().is_some(),
        "the old packet owns its original members"
    );
    let mut historical = old_packet.expand(old_header).unwrap();
    assert_eq!(historical, initial);
    assert_eq!(
        serde_json::to_vec(&historical).unwrap(),
        serde_json::to_vec(&initial).unwrap()
    );
    assert!(
        retained.upgrade().is_none(),
        "materialization releases the original shared parts"
    );
    historical["payload"]["streaming"]["residentCells"] = json!(["mutated:consumer"]);
    assert_eq!(
        initial["payload"]["streaming"]["residentCells"],
        json!(["cell:near"])
    );
}
