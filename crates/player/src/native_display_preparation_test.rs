use super::*;
use crate::projection::snapshot::component;
use crate::delivery_budget as budget;
use ai_game_presentation::frame::CommittedFrame;
use crate::projection::prepare::Owner;
use ai_game_runtime::commit::{CommitIdentity, CommitKind};
use std::collections::BTreeSet;

fn observed(frame: &CommittedFrame) -> Value {
    let rows = frame
        .shared_snapshot
        .as_ref()
        .and_then(|p| p.prepared.clone());
    ai_game_presentation::snapshot::Snapshot::with_drawables(
        frame.snapshot.as_ref().unwrap().clone(),
        rows,
    )
    .observe()
}
fn frame(player: &mut ExecutionOwner, previous: &CommitIdentity, n: f64) -> CommittedFrame {
    player
        .step_prepared(
            &[json!({"action":"input:move","value":n})],
            &mut Default::default(),
            false,
        )
        .unwrap();
    let (mut snapshot, mut packet) = {
        let ports = player.output_ports();
        ports.visual.shared_display_snapshot(ports.source, false)
    };
    let identity = previous
        .next(
            player.session_identity(),
            player.committed_revision(),
            player.tick(),
            CommitKind::Tick,
        )
        .unwrap();
    ai_game_presentation::frame::stamp(&mut snapshot, &identity);
    packet.as_mut().unwrap().display.as_mut().unwrap().identity = identity.clone();
    CommittedFrame {
        reliable: ai_game_presentation::frame::ReliableOutput {
                game_pause: None,
            input_rejections: vec![],
            ui: Default::default(),
            persistence_requests: vec![],
            persistence_inputs: vec![],
        },
        visual: None,
        preparation: None,
        render_versions: None,
        shared_snapshot: packet,
        identity,
        render_base: None,
        controller: None,
        audio: None,
        snapshot: Some(snapshot),
    }
}
#[test]
fn display_preparation_owned_capture_matches_synchronous_after_later_world_mutations() {
    let (program, scene) = tests::fixture();
    let mut player = ExecutionOwner::open(&program, &scene).unwrap();
    let mut reference = ExecutionOwner::open(&program, &scene).unwrap();
    let mut previous = CommitIdentity::initial(
        player.session_identity(),
        player.committed_revision(),
        player.tick(),
    );
    let mut owner = Owner::default();
    let mut pending = None;
    for tick in 1..=32 {
        let mut f = frame(&mut player, &previous, tick as f64);
        previous = f.identity.clone();
        assert!(
            player.visual.scene.parts.is_empty()
                || player.visual.display_local_tick < player.tick()
        );
        assert_eq!(
            player.visual.snapshot(player.source())["code"],
            "NATIVE_DISPLAY_OBSERVATION_REFRESH_REQUIRED"
        );
        assert_eq!(
            budget::frame_bytes(&f, budget::OUTPUT_BYTES).unwrap(),
            budget::OUTPUT_BYTES
        );
        assert!(f.materialize().unwrap_err().contains("OWNER_REQUIRED"));
        reference
            .step(&[json!({"action":"input:move","value":tick as f64})])
            .unwrap();
        let mut expected = reference.visual.display_snapshot(reference.source());
        ai_game_presentation::frame::stamp(&mut expected, &previous);
        if let Some((mut old, expected)) = pending.take() {
            CommittedFrame::materialize_in(&mut old, Some(&mut owner)).unwrap();
            assert_eq!(observed(&old), expected);
        }
        pending = Some((f, expected));
    }
    drop(player);
    let (mut f, expected) = pending.take().unwrap();
    f.materialize_in(Some(&mut owner)).unwrap();
    assert_eq!(observed(&f), expected);
    assert!(budget::frame_bytes(&f, budget::OUTPUT_BYTES).unwrap() < budget::OUTPUT_BYTES);
}
#[test]
fn display_preparation_identity_sequence_replay_and_terminal_failure_reject() {
    for mode in 0..7 {
        let (program, scene) = tests::fixture();
        let mut p = ExecutionOwner::open(&program, &scene).unwrap();
        let initial =
            CommitIdentity::initial(p.session_identity(), p.committed_revision(), p.tick());
        let mut first = frame(&mut p, &initial, 1.);
        let next = first.identity.clone();
        let mut owner = Owner::default();
        first.materialize_in(Some(&mut owner)).unwrap();
        let mut second = frame(&mut p, &next, 1.);
        let job = second
            .shared_snapshot
            .as_mut()
            .unwrap()
            .display
            .as_mut()
            .unwrap();
        match mode {
            0 => job.identity.session = "session:foreign".into(),
            1 => job.identity.execution_revision = "other".into(),
            2 => job.identity.tick += 1,
            3 => job.identity.sequence += 1,
            4 => job.identity.generation += 1,
            5 => job.serial += 1,
            _ => job.serial -= 1,
        }
        assert!(second.materialize_in(Some(&mut owner)).is_err(), "{mode}");
        let mut third = frame(&mut p, &second.identity, 1.);
        assert_eq!(
            third.materialize_in(Some(&mut owner)).unwrap_err(),
            "NATIVE_DISPLAY_PREPARATION_REOPEN_REQUIRED"
        );
    }
}
#[test]
fn display_preparation_deletion_camera_validation_and_capture_budget_are_owned() {
    let (program, scene) = tests::fixture();
    let mut p = ExecutionOwner::open(&program, &scene).unwrap();
    let initial = CommitIdentity::initial(p.session_identity(), p.committed_revision(), p.tick());
    let mut first = frame(&mut p, &initial, 1.);
    let mut owner = Owner::default();
    first.materialize_in(Some(&mut owner)).unwrap();
    // Exercise the same owned deletion emitted by the runtime DTO adapter.
    p.source.metadata.remove("fixture:actor");
    p.source.components.remove("fixture:actor");
    p.visual.capture_display(
        &p.source,
        super::visual_version(&p.session),
        BTreeSet::from(["fixture:actor".into()]),
        false,
    );
    let mut deletion = p.visual.display_job.take().unwrap();
    deletion.identity = first
        .identity
        .next(
            p.session_identity(),
            p.committed_revision(),
            p.tick() + 1,
            CommitKind::Tick,
        )
        .unwrap();
    let mut header = first.snapshot.take().unwrap();
    ai_game_presentation::frame::stamp(&mut header, &deletion.identity);
    let identity = deletion.identity.clone();
    let mut packet = crate::projection_packet::Packet {
        prepared: None,
        display: None,
        parts: vec![],
        order: None,
        selected: false,
        attachments: None,
        observer: None,
    };
    owner
        .prepare(deletion, &identity, &mut header, &mut packet)
        .unwrap();
    assert!(
        packet.expand(header).unwrap()["payload"]["drawables"]
            .as_array()
            .unwrap()
            .iter()
            .all(|d| d["objectId"] != "fixture:actor")
    );
    assert!(
        crate::projection::cache::validate_camera(
            true,
            false,
            false,
            &Default::default(),
            &Default::default(),
            &Default::default()
        )
        .is_err()
    );
    let mut large = String::with_capacity(budget::OUTPUT_BYTES + 1);
    large.push('x');
    p.source.metadata.insert(
        "fixture:actor".into(),
        json!({"order":Value::String(large)}),
    );
    p.visual.capture_display(
        &p.source,
        super::visual_version(&p.session),
        BTreeSet::from(["fixture:actor".into()]),
        false,
    );
    // JSON clone may reduce capacity; use a genuinely oversized value too.
    let job = p.visual.display_job.as_mut().unwrap();
    job.inputs[0].metadata = Some(json!({"order":"x".repeat(budget::OUTPUT_BYTES+1)}));
    assert!(job.measure().is_err());
}
#[test]
fn display_preparation_new_world_seed_advances_generation_and_rejects_old_output() {
    let (program, scene) = tests::fixture();
    let mut p = ExecutionOwner::open(&program, &scene).unwrap();
    let initial = CommitIdentity::initial(p.session_identity(), p.committed_revision(), p.tick());
    let mut owner = Owner::default();
    let mut old = frame(&mut p, &initial, 1.);
    old.materialize_in(Some(&mut owner)).unwrap();
    let mut late = frame(&mut p, &old.identity, 1.);
    let mut replacement = ExecutionOwner::open(&program, &scene).unwrap();
    let frontier = late
        .identity
        .next(
            replacement.session_identity(),
            replacement.committed_revision(),
            0,
            CommitKind::Replacement,
        )
        .unwrap();
    let mut new = frame(&mut replacement, &frontier, 2.);
    new.materialize_in(Some(&mut owner)).unwrap();
    assert_eq!(
        observed(&new)["payload"]["drawables"][0]["transform2d"]["position"][0],
        2.
    );
    assert!(late.materialize_in(Some(&mut owner)).is_err());
}
#[test]
fn display_preparation_camera_only_change_updates_visual_lod_and_reuses_unchanged_mesh() {
    use crate::projection::{
        prepare::Job,
        cache::{ObjectInput, ProjectionCache as Scene},
    };
    let near = json!({"id":"mesh:near","kind":"mesh","projectPath":"assets/near.obj","sourceHash":"a".repeat(64)});
    let far = json!({"id":"mesh:far","kind":"mesh","projectPath":"assets/far.obj","sourceHash":"b".repeat(64)});
    let mut seed = Some(Box::new(Scene::new(
        std::sync::Arc::new(BTreeMap::from([
            ("mesh:near".into(), near),
            ("mesh:far".into(), far),
        ])),
        true,
        true,
        false,
        false,
    )));
    let component = |kind: &str, value: Value| ComponentData {
        enabled: true,
        component_type: Some(kind.into()),
        value,
    };
    let camera = |x: f64| {
        ObjectInput{id:"camera".into(),metadata:Some(json!({"order":0})),
        values:BTreeMap::from([("camera".into(),component("render:camera3d",json!({"fieldOfView":60,"primary":true,"near":0.1,"far":100,"clearColor":"#08121f","projection":"perspective","orthographicHeight":30})))]).into(),
        matrix2d:None,matrix3d:Some([1.,0.,0.,0.,1.,0.,0.,0.,1.,x,0.,0.]),animation:Ok(None)}
    };
    let mesh=ObjectInput{id:"mesh".into(),metadata:Some(json!({"order":1})),
        values:BTreeMap::from([("mesh".into(),component("render:mesh3d",json!({"mesh":"mesh:near","primitive":"cube"}))),
            ("lod".into(),component("render:mesh-lod",json!({"version":"native-static-mesh-lod/1","farMesh":"mesh:far","distance":10})))]).into(),
        matrix2d:None,matrix3d:Some([1.,0.,0.,0.,1.,0.,0.,0.,1.,0.,0.,0.]),animation:Ok(None)};
    let mut inputs = vec![camera(0.), mesh];
    let mut owner = Owner::default();
    let mut previous_part = None;
    for tick in 1..=3 {
        let identity = CommitIdentity {
            sequence: tick,
            tick,
            ..CommitIdentity::initial("session:lod", "revision:lod", 0)
        };
        let mut job = Box::new(Job {
            identity: identity.clone(),
            serial: tick,
            seed: seed.take(),
            inputs: std::mem::take(&mut inputs),
            profile: false,
            bytes: Ok(0),
        });
        job.bytes = job.measure();
        let mut header = json!({"payload":{}});
        ai_game_presentation::frame::stamp(&mut header, &identity);
        let mut packet = crate::projection_packet::Packet {
            prepared: None,
            display: None,
            parts: vec![],
            order: None,
            selected: false,
            attachments: None,
            observer: None,
        };
        owner
            .prepare(job, &identity, &mut header, &mut packet)
            .unwrap();
        let part = packet
            .parts
            .iter()
            .find(|p| !p.1.is_empty())
            .unwrap()
            .clone();
        assert_eq!(
            part.1[0]["asset"]["id"],
            if tick == 1 { "mesh:near" } else { "mesh:far" }
        );
        if tick == 3 {
            assert!(std::sync::Arc::ptr_eq(
                previous_part.as_ref().unwrap(),
                &part
            ));
        }
        previous_part = Some(part);
        if tick == 1 {
            inputs.push(camera(20.));
        }
    }
}
#[test]
#[ignore = "explicit source-bound ordinary mixed package; N08_DISPLAY_PACKAGE"]
fn display_preparation_ordinary_mixed_snapshot_palette_and_versioned_resources() {
    let path =
        std::path::PathBuf::from(std::env::var("N08_DISPLAY_PACKAGE").expect("explicit fixture"));
    let package = crate::package::load_package(&path).unwrap();
    let program = package.runtime.native.as_ref().unwrap();
    let cold = std::sync::Arc::new(
        crate::native_controller_resources::verify_bundle(
            path.parent().unwrap(),
            program,
            || {
                ai_game_application::source::scenes::admit(program, &package.scene)
                    .map(|(active, _)| active)
            },
            package.runtime.resource_limits(),
        )
        .unwrap()
        .unwrap(),
    );
    let mut p = ExecutionOwner::open(program, &package.scene).unwrap();
    let mut reference = ExecutionOwner::open(program, &package.scene).unwrap();
    let mut owner = Owner::default();
    let mut identity = CommitIdentity::initial(p.session_identity(), p.committed_revision(), 0);
    let mut held = None;
    for _ in 0..12 {
        p.step_prepared(&[], &mut Default::default(), true).unwrap();
        identity = identity
            .next(
                p.session_identity(),
                p.committed_revision(),
                p.tick(),
                CommitKind::Tick,
            )
            .unwrap();
        let (mut header, mut packet) = {
            let ports = p.output_ports();
            ports.visual.shared_display_snapshot(ports.source, false)
        };
        ai_game_presentation::frame::stamp(&mut header, &identity);
        packet.as_mut().unwrap().display.as_mut().unwrap().identity = identity.clone();
        let (input, projection, bytes) = p.visual.take_pose_preparation().unwrap().unwrap();
        assert_eq!(input.len(), 32);
        let preparation = crate::projection::pose::Preparation {
            identity: identity.clone(),
            input,
            projection,
            bytes,
            cold: cold.clone(),
            profile: false,
            full_observation: false,
            runtime_work: crate::worker_cost_profile::presentation_work(p.runtime(), &p.visual),
        };
        let f = CommittedFrame {
            reliable: ai_game_presentation::frame::ReliableOutput {
                game_pause: None,
                input_rejections: vec![],
                ui: Default::default(),
                persistence_inputs: vec![],
                persistence_requests: vec![],
            },
            visual: None,
            preparation: Some(preparation),
            render_versions: None,
            shared_snapshot: packet,
            identity: identity.clone(),
            render_base: None,
            controller: None,
            audio: None,
            snapshot: Some(header),
        };
        if p.tick() == 1 {
            let job = f
                .shared_snapshot
                .as_ref()
                .unwrap()
                .display
                .as_ref()
                .unwrap();
            eprintln!(
                "{}",
                json!({"version":"display-projection-capture-observation/1","tick":p.tick(),"displayBytes":job.bytes.as_ref().unwrap(),"capturedObjects":job.inputs.len(),"retainedSeedParts":job.seed.as_ref().unwrap().parts.len(),"poseReservationBytes":f.preparation.as_ref().unwrap().bytes})
            );
        }
        assert_eq!(
            budget::frame_bytes(&f, budget::OUTPUT_BYTES).unwrap_or_else(|e| panic!(
                "{e}: tick={}, actual={:?}, pose={}, display={:?}",
                p.tick(),
                budget::frame_bytes(&f, usize::MAX),
                f.preparation.as_ref().unwrap().bytes,
                f.shared_snapshot
                    .as_ref()
                    .unwrap()
                    .display
                    .as_ref()
                    .unwrap()
                    .bytes
            )),
            budget::OUTPUT_BYTES
        );
        reference.step(&[]).unwrap();
        let mut expected = reference.visual.display_snapshot(reference.source());
        // Session IDs are distinct: only identity is intentionally restamped;
        // geometry, residency, light, resource and pose values stay independent.
        if let Some(controller) = expected["payload"].get_mut("controller") {
            controller["observation"]["session"] = json!(identity.session);
        }
        ai_game_presentation::frame::stamp(&mut expected, &identity);
        let mut full = reference.visual.snapshot(reference.source());
        if let Some(controller) = full["payload"].get_mut("controller") {
            controller["observation"]["session"] = json!(identity.session);
        }
        ai_game_presentation::frame::stamp(&mut full, &identity);
        let palette = cold
            .palette_observation(&full, p.committed_revision())
            .unwrap()
            .unwrap();
        if let Some((mut old, snapshot, palette)) = held.take() {
            CommittedFrame::materialize_in(&mut old, Some(&mut owner)).unwrap();
            assert_eq!(observed(&old), snapshot);
            let c = old.controller.unwrap();
            assert_eq!(
                cold.version(&c.catalog)
                    .unwrap()
                    .palette
                    .observation(&c.frame),
                palette
            );
        }
        held = Some((f, expected, palette));
    }
    drop(p);
    let (mut f, expected, palette) = held.take().unwrap();
    f.materialize_in(Some(&mut owner)).unwrap();
    assert_eq!(observed(&f), expected);
    let c = f.controller.unwrap();
    assert_eq!(
        cold.version(&c.catalog)
            .unwrap()
            .palette
            .observation(&c.frame),
        palette
    );
}
#[test]
fn display_preparation_transfers_one_resource_catalog_and_releases_it_with_owner() {
    let (program, scene) = tests::fixture();
    let mut p = ExecutionOwner::open(&program, &scene).unwrap();
    let catalog = std::sync::Arc::downgrade(&p.visual.scene.resources);
    let initial = CommitIdentity::initial(p.session_identity(), p.committed_revision(), p.tick());
    let mut f = frame(&mut p, &initial, 1.);
    let seed = f
        .shared_snapshot
        .as_ref()
        .unwrap()
        .display
        .as_ref()
        .unwrap()
        .seed
        .as_ref()
        .unwrap();
    assert!(std::sync::Arc::ptr_eq(
        &p.visual.scene.resources,
        &seed.resources
    ));
    drop(p);
    assert!(catalog.upgrade().is_some());
    let mut owner = Owner::default();
    f.materialize_in(Some(&mut owner)).unwrap();
    assert!(catalog.upgrade().is_some());
    drop(owner);
    assert!(catalog.upgrade().is_none());
    // The published detached result remains usable after its preparation owner retired.
    assert!(
        observed(&f)["payload"]["drawables"]
            .as_array()
            .unwrap()
            .len()
            > 0
    );
}

#[test]
fn display_preparation_returns_final_charge_and_rejects_oversized_output() {
    let (program, scene) = tests::fixture();
    let mut player = ExecutionOwner::open(&program, &scene).unwrap();
    let initial = CommitIdentity::initial(
        player.session_identity(),
        player.committed_revision(),
        player.tick(),
    );
    let mut owner = Owner::default();
    let mut first = frame(&mut player, &initial, 1.);
    let bytes = first
        .materialize_in(Some(&mut owner))
        .unwrap()
        .expect("completed display charge");
    assert_eq!(
        bytes,
        budget::frame_bytes(&first, budget::OUTPUT_BYTES).unwrap()
    );
    assert!(bytes < budget::OUTPUT_BYTES);
    let identity = first.identity.clone();
    assert!(
        first.materialize_in(Some(&mut owner)).unwrap().is_none(),
        "no stale cached charge"
    );
    let mut oversized = frame(&mut player, &identity, 1.);
    oversized.audio = Some(Value::String("x".repeat(budget::OUTPUT_BYTES)));
    assert_eq!(
        oversized.materialize_in(Some(&mut owner)).unwrap_err(),
        "NATIVE_DELIVERY_MESSAGE_BYTES"
    );
}

#[test]
fn prepared_to_immediate_requires_owner_before_authoritative_tick() {
    let (program, scene) = tests::fixture();
    let mut player = ExecutionOwner::open(&program, &scene).unwrap();
    player
        .step_prepared(&[], &mut Default::default(), false)
        .unwrap();
    let tick = player.tick();
    let calls = player.runtime().work().system_calls;
    assert_eq!(
        player.step(&[]).unwrap_err(),
        "NATIVE_DISPLAY_OBSERVATION_OWNER_REQUIRED"
    );
    assert_eq!(
        player
            .step_deferred(&[], &mut Default::default())
            .unwrap_err(),
        "NATIVE_DISPLAY_OBSERVATION_OWNER_REQUIRED"
    );
    assert_eq!(player.tick(), tick);
    assert_eq!(player.runtime().work().system_calls, calls);
    assert!(
        player.visual.display_job.is_some(),
        "the original pending owner job is retained"
    );
}
