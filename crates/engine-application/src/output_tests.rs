use super::*;
use ai_game_presentation::budget as budget;

fn frame(identity: CommitIdentity, changed: bool) -> CommittedFrame {
    CommittedFrame {
        identity,
        reliable: Default::default(),
        visual: None,
        preparation: None,
        render_versions: None,
        shared_snapshot: None,
        render_base: None,
        controller: None,
        audio: None,
        snapshot: changed.then(|| json!({"payload": {"drawables": []}})),
    }
}

#[test]
fn publisher_owns_tick_control_replacement_and_refresh_frontiers() {
    let mut publisher = Publisher::new("session:source", "revision:source", 0).unwrap();
    let initial = publisher.identity().clone();
    assert!(
        publisher
            .advance("session:foreign", "revision:source", 1, CommitKind::Tick)
            .is_err()
    );
    assert_eq!(*publisher.identity(), initial);
    let first = publisher
        .advance("session:source", "revision:source", 1, CommitKind::Tick)
        .unwrap();
    let mut full = frame(first.clone(), true);
    publisher.bind_tick(&mut full).unwrap();
    publisher.admit_tick(&full, budget::OUTPUT_BYTES).unwrap();
    let frozen = full.snapshot.clone();
    let second = publisher
        .advance("session:source", "revision:source", 2, CommitKind::Tick)
        .unwrap();
    let mut unchanged = frame(second.clone(), false);
    publisher.bind_tick(&mut unchanged).unwrap();
    assert_eq!(unchanged.render_base, Some(first));
    publisher
        .admit_tick(&unchanged, budget::OUTPUT_BYTES)
        .unwrap();
    let control = publisher
        .advance("session:source", "revision:source", 2, CommitKind::Control)
        .unwrap();
    let mut receipt = PersistenceReceipt {
        game_pause: None,
        identity: control.clone(),
        controller: None,
        ui: None,
        audio: None,
        receipt: json!({"status":"saved"}),
        tick: 2,
        snapshot: None,
        input_actions: None,
    };
    publisher.bind_receipt(&mut receipt).unwrap();
    publisher
        .admit_receipt(&receipt, budget::OUTPUT_BYTES)
        .unwrap();
    let third = publisher
        .advance("session:source", "revision:source", 3, CommitKind::Tick)
        .unwrap();
    let mut unchanged = frame(third.clone(), false);
    publisher.bind_tick(&mut unchanged).unwrap();
    assert_eq!(unchanged.render_base, Some(second)); // A control result is not a visual base.
    publisher
        .admit_tick(&unchanged, budget::OUTPUT_BYTES)
        .unwrap();
    assert_eq!(full.snapshot, frozen); // A later commit cannot rewrite captured output.
    let mut refreshed = json!({"payload": {}});
    stamp(&mut refreshed, &third);
    let refresh = ProjectionRefresh {
        pending_scene: None,
        request: 1,
        identity: third.clone(),
        snapshot: refreshed,
        controller: None,
    };
    publisher
        .admit_refresh(&refresh, budget::OUTPUT_BYTES)
        .unwrap();
    assert_eq!(publisher.identity(), &third);
    let replacement = publisher
        .advance("session:new", "revision:new", 7, CommitKind::Replacement)
        .unwrap();
    receipt.identity = replacement.clone();
    receipt.tick = 7;
    receipt.snapshot = Some(json!({"payload":{}}));
    publisher.bind_receipt(&mut receipt).unwrap();
    publisher
        .admit_receipt(&receipt, budget::OUTPUT_BYTES)
        .unwrap();
    assert_eq!(replacement.generation, 2);
    assert_eq!(replacement.sequence, third.sequence + 1);
    assert!(
        publisher
            .admit_refresh(&refresh, budget::OUTPUT_BYTES)
            .is_err()
    );
    assert!(publisher.bind_tick(&mut full).is_err());
    assert_eq!(publisher.identity(), &replacement);
}

#[test]
fn output_budget_failure_preserves_commit_and_requires_reopen() {
    for kind in 0..3 {
        let mut publisher = Publisher::new("session:source", "revision:source", 0).unwrap();
        let committed = publisher
            .advance("session:source", "revision:source", 1, CommitKind::Tick)
            .unwrap();
        let mut output = frame(committed.clone(), true);
        publisher.bind_tick(&mut output).unwrap();
        let result = match kind {
            0 => publisher.admit_tick(&output, 0),
            1 => publisher.admit_receipt(
                &PersistenceReceipt {
        game_pause: None,
                    identity: committed.clone(),
                    controller: None,
                    ui: None,
                    audio: None,
                    receipt: json!({"status":"saved"}),
                    tick: 1,
                    snapshot: None,
                    input_actions: None,
                },
                0,
            ),
            _ => publisher.admit_refresh(
                &ProjectionRefresh {
                    pending_scene: None,
                    request: 1,
                    identity: committed.clone(),
                    snapshot: output.snapshot.take().unwrap(),
                    controller: None,
                },
                0,
            ),
        };
        let error = result.unwrap_err();
        let rejection = budget::rejection(&error).expect("structured post-commit rejection");
        assert_eq!(rejection["identity"], json!(committed));
        assert_eq!(publisher.identity(), &committed);
        assert_eq!(
            publisher.ensure_open().unwrap_err(),
            "NATIVE_DELIVERY_REOPEN_REQUIRED"
        );
        assert!(
            publisher
                .advance("session:source", "revision:source", 2, CommitKind::Tick)
                .is_err()
        );
    }
}

