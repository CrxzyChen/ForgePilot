use super::super::*;
use super::{bindings, execution, solver2, solver3};

#[test]
fn selected_contact_work_receipts_are_optional_exact_retry_stable_and_not_saved() {
    use crate::native_session::{AdvanceRequest, NativeSession, PROTOCOL};
    let positions = [(Motion::Dynamic, [0., 1., 0.]), (Motion::Fixed, [0.; 3])];
    for dimension3 in [false, true] {
        let open = |selected| {
            let host = execution(
                dimension3,
                &positions,
                true,
                -100.,
                "exports.run={onFixedUpdate(){}};",
            );
            let host = if dimension3 {
                host.with_physics3d(solver3(&positions), bindings(2))
                    .unwrap()
            } else {
                host.with_physics2d(solver2(&positions), bindings(2))
                    .unwrap()
            };
            host.with_physics_contact_stay(selected).unwrap()
        };
        let revision = open(true).revision().to_owned();
        let mut plain = NativeSession::new("session:fixture".into(), open(true)).unwrap();
        let mut observed = NativeSession::new("session:fixture".into(), open(true))
            .unwrap()
            .with_sdk_access_work(true);
        let request = AdvanceRequest {
            protocol: PROTOCOL.into(),
            session: "session:fixture".into(),
            revision,
            sequence: 0,
            expected_tick: 0,
            ticks: 8,
            inputs: vec![vec![]; 8],
            persistence_boundary: None,
            persistence_inputs: vec![],
        };
        let a = plain.advance(request.clone()).unwrap();
        let b = observed.advance(request.clone()).unwrap();
        assert!(a.failure.is_none() && b.failure.is_none());
        assert!(a.contact_work.is_none());
        assert!(
            serde_json::to_value(a.as_ref())
                .unwrap()
                .get("contact_work")
                .is_none()
        );
        assert_eq!(a.ticks, b.ticks);
        let work = b.contact_work.unwrap();
        assert_eq!(work.version, "native-contact-work/1");
        assert_eq!(work.active_contact_scans, 8);
        assert!(work.contact_pair_candidates >= work.active_contacts_returned);
        assert_eq!(work.intersection_pair_candidates, 0);
        assert!(work.active_contacts_returned > 0 && work.continued_events_emitted > 0);
        let events = b
            .ticks
            .iter()
            .flat_map(|tick| tick.state.pending_events.iter());
        assert_eq!(
            work.changed_events_emitted,
            events
                .clone()
                .filter(
                    |event| event.source_system == SYSTEM && event.kind == "core:physics-contact"
                )
                .count() as u64
        );
        assert_eq!(
            work.continued_events_emitted,
            events
                .filter(|event| event.source_system == SYSTEM
                    && event.kind == "core:physics-contact-stay")
                .count() as u64
        );
        assert_eq!(work.changed_events_returned, work.changed_events_emitted);
        assert_eq!(
            plain
                .physics_checkpoint()
                .unwrap()
                .encode_untrusted()
                .unwrap(),
            observed
                .physics_checkpoint()
                .unwrap()
                .encode_untrusted()
                .unwrap()
        );
        let retry = observed.advance(request).unwrap();
        assert!(Rc::ptr_eq(&retry, &b));
        assert_eq!(retry.contact_work, b.contact_work);
        let saved = observed.physics_checkpoint().unwrap();
        let resumed = open(true).restore_physics_checkpoint(&saved).unwrap();
        let restored_work = resumed.physics_contact_work().unwrap();
        assert_eq!(restored_work.changed_events_emitted, 0);
        assert_eq!(restored_work.continued_events_emitted, 0);
        assert_eq!(restored_work.changed_events_returned, 0);
        assert_eq!(
            restored_work.active_contact_scans, 1,
            "the real cold stay-admission scan is counted"
        );
        let unselected = open(false);
        assert!(unselected.physics_contact_work().is_none());
    }
}

#[test]
fn selected_contact_stay_restore_rejects_ghost_pairs_wrong_sensor_and_duplicates() {
    #[derive(Serialize, Deserialize)]
    struct Metadata {
        components: NativeCheckpoint,
        driver: super::super::checkpoint::SystemMetadata,
    }
    let positions = [(Motion::Dynamic, [0., 1., 0.]), (Motion::Fixed, [0.; 3])];
    for dimension3 in [false, true] {
        let open = || {
            let host = execution(
                dimension3,
                &positions,
                true,
                -100.,
                "exports.run={onFixedUpdate(){}};",
            );
            let host = if dimension3 {
                host.with_physics3d(solver3(&positions), bindings(2))
                    .unwrap()
            } else {
                host.with_physics2d(solver2(&positions), bindings(2))
                    .unwrap()
            };
            host.with_physics_contact_stay(true).unwrap()
        };
        let mut host = open();
        for tick in 0..3 {
            host.step(tick).unwrap();
        }
        for mode in ["ghost", "sensor", "duplicate"] {
            let bytes = host
                .capture_physics_checkpoint()
                .unwrap()
                .encode_untrusted()
                .unwrap();
            assert_eq!(&bytes[..8], b"AIGEXEC1");
            let metadata_len = u32::from_le_bytes(bytes[8..12].try_into().unwrap()) as usize;
            let mut saved: Metadata =
                serde_json::from_slice(&bytes[48..48 + metadata_len]).unwrap();
            let index = saved
                .components
                .state
                .pending_events
                .iter()
                .position(|e| e.kind == "core:physics-contact-stay")
                .unwrap();
            match mode {
                "ghost" => {
                    saved.components.state.pending_events[index].payload["a"] =
                        serde_json::json!("fixture:absent")
                }
                "sensor" => {
                    saved.components.state.pending_events[index].payload["sensor"] =
                        serde_json::json!(true)
                }
                _ => {
                    let event = saved.components.state.pending_events[index].clone();
                    saved.components.state.pending_events.push(event);
                }
            }
            let metadata = serde_json::to_vec(&saved).unwrap();
            let solver = &bytes[48 + metadata_len..];
            let mut hash = Sha256::new();
            hash.update(b"native-physics-execution-save/1");
            hash.update((metadata.len() as u32).to_le_bytes());
            hash.update((solver.len() as u32).to_le_bytes());
            hash.update(&metadata);
            hash.update(solver);
            let mut resealed = bytes[..8].to_vec();
            resealed.extend_from_slice(&(metadata.len() as u32).to_le_bytes());
            resealed.extend_from_slice(&(solver.len() as u32).to_le_bytes());
            resealed.extend_from_slice(&hash.finalize());
            resealed.extend_from_slice(&metadata);
            resealed.extend_from_slice(solver);
            let external = UntrustedNativePhysicsCheckpoint::read(resealed.as_slice()).unwrap();
            assert_eq!(
                open().restore_untrusted_physics(external).unwrap_err().code,
                "SDK_PHYSICS_CHECKPOINT_INVALID",
                "dimension3={dimension3} mode={mode}"
            );
        }
        let saved = host.capture_physics_checkpoint().unwrap();
        let mut resumed = open().restore_physics_checkpoint(&saved).unwrap();
        assert_eq!(host.step(3).unwrap(), resumed.step(3).unwrap());
    }
}

#[test]
fn selected_contact_stay_order_guest_delivery_restore_and_mode_rejection() {
    let positions = [
        (Motion::Dynamic, [0., 1., 0.]),
        (Motion::Fixed, [0., 0., 0.]),
    ];
    let code = "exports.run={onEvent(e,ctx){if(e.type==='core:physics-contact-stay'){if(e.sourceSystem!=='engine:physics'||Object.keys(e.payload).sort().join(',')!=='a,b,sensor')throw Error('stay');ctx.setState({received:true});}}};";
    for dimension3 in [false, true] {
        let open = |stay| {
            let host = execution(dimension3, &positions, true, -100., code);
            let host = if dimension3 {
                host.with_physics3d(solver3(&positions), bindings(2))
                    .unwrap()
            } else {
                host.with_physics2d(solver2(&positions), bindings(2))
                    .unwrap()
            };
            host.with_physics_contact_stay(stay).unwrap()
        };
        let mut original = open(true);
        let mut unselected = open(false);
        let cold = original.physics_work().unwrap().cold_checkpoint_captures;
        let first = original.step(0).unwrap();
        assert!(
            first
                .state
                .pending_events
                .iter()
                .all(|event| event.kind == "core:physics-contact")
        );
        for tick in 1..90 {
            original.step(tick).unwrap();
            unselected.step(tick - 1).unwrap();
            assert!(
                unselected
                    .state_snapshot()
                    .pending_events
                    .iter()
                    .all(|event| event.kind != "core:physics-contact-stay")
            );
        }
        assert!(
            original
                .state_snapshot()
                .pending_events
                .iter()
                .any(|event| event.kind == "core:physics-contact-stay")
        );
        assert_eq!(
            original.state_snapshot().systems["fixture:run"]["received"],
            true
        );
        assert_eq!(
            original.physics_work().unwrap().cold_checkpoint_captures,
            cold
        );
        let saved = original.capture_physics_checkpoint().unwrap();
        assert_eq!(
            open(false)
                .restore_physics_checkpoint(&saved)
                .unwrap_err()
                .code,
            "SDK_REVISION_CONFLICT"
        );
        let mut resumed = open(true).restore_physics_checkpoint(&saved).unwrap();
        assert_eq!(resumed.state_snapshot(), original.state_snapshot());
        for tick in 90..110 {
            original.step(tick).unwrap();
            resumed.step(tick).unwrap();
            assert_eq!(original.checkpoint(), resumed.checkpoint());
            assert!(
                resumed
                    .state_snapshot()
                    .pending_events
                    .iter()
                    .all(|event| event.kind == "core:physics-contact-stay")
            );
        }
    }
}

#[test]
fn selected_contact_stay_shared_event_overflow_quarantines_without_truncation() {
    let positions = [
        (Motion::Dynamic, [0., 1., 0.]),
        (Motion::Fixed, [0., 0., 0.]),
    ];
    let code = "exports.run={onFixedUpdate(ctx){if(ctx.tick>=5)for(let i=0;i<256;i++)ctx.emit('fixture:event',{});}};";
    let mut host = execution(false, &positions, true, -100., code)
        .with_physics2d(solver2(&positions), bindings(2))
        .unwrap()
        .with_physics_contact_stay(true)
        .unwrap();
    for tick in 0..5 {
        host.step(tick).unwrap();
    }
    assert!(
        host.state_snapshot()
            .pending_events
            .iter()
            .any(|event| event.kind == "core:physics-contact-stay")
    );
    let before = host.checkpoint();
    let steps = host.physics_work().unwrap().steps;
    assert_eq!(host.step(5).unwrap_err().code, "SDK_EVENT_LIMIT");
    assert_eq!(host.physics_work().unwrap().steps, steps + 1);
    assert_eq!(host.checkpoint(), before);
    assert_eq!(
        host.capture_physics_checkpoint().unwrap_err().code,
        "SDK_SESSION_FAILED"
    );
    assert_eq!(host.step(5).unwrap_err().code, "SDK_SESSION_FAILED");
}
