use super::*;
use serde_json::json;
fn definition() -> serde_json::Value {
    json!({"version":"native-animation-events/1","clips":[
        {"id":"clip:idle","durationTicks":60,"markers":[]},
        {"id":"clip:walk","durationTicks":60,"markers":[]},
        {"id":"clip:attack","durationTicks":60,"markers":[
            {"id":"animation-event:hit","tick":45}, {"id":"animation-event:windup","tick":15}
        ]}
    ]})
}
fn program() -> EventProgram {
    EventProgram::parse(&serde_json::to_vec(&definition()).unwrap(), &"a".repeat(64)).unwrap()
}
fn cursor(index: usize) -> Cursor {
    Cursor {
        version: "native-animation-event-cursor/1".into(),
        resource_hash: "a".repeat(64),
        instance_id: format!("animation-instance:actor-{index:02}"),
        clip_id: "clip:attack".into(),
        epoch: 0,
        absolute_tick: 0.0,
        simulation_tick: 0,
    }
}
fn sample(absolute_tick: f64, simulation_tick: u64) -> ClockSample {
    ClockSample {
        absolute_tick,
        simulation_tick,
        looping: true,
    }
}

#[test]
fn thirty_two_independent_timelines_emit_each_marker_once_in_loop_order() {
    let p = program();
    let mut cursors: Vec<_> = (0..32).map(cursor).collect();
    let mut events = vec![];
    for tick in 1..=120 {
        let input: Vec<_> = cursors
            .iter()
            .enumerate()
            .rev()
            .map(|(index, c)| {
                (
                    c,
                    sample(tick as f64 * if index % 2 == 0 { 1.0 } else { 0.5 }, tick),
                )
            })
            .collect();
        let next = p.prepare_tick(&input).unwrap();
        assert_eq!(next.cursors.len(), 32);
        assert!(
            next.events
                .windows(2)
                .all(|pair| pair[0].instance_id <= pair[1].instance_id)
        );
        cursors = next.cursors;
        events.extend(next.events);
    }
    assert_eq!(events.len(), 96);
    let mut identities = BTreeSet::new();
    for e in &events {
        assert!(identities.insert((&e.instance_id, e.epoch, &e.event_id, e.cycle)));
    }
    for index in 0..32 {
        let actor: Vec<_> = events
            .iter()
            .filter(|e| e.instance_id == cursor(index).instance_id)
            .map(|e| (e.event_id.as_str(), e.cycle, e.simulation_tick))
            .collect();
        if index % 2 == 0 {
            assert_eq!(
                actor,
                vec![
                    ("animation-event:windup", 0, 15),
                    ("animation-event:hit", 0, 45),
                    ("animation-event:windup", 1, 75),
                    ("animation-event:hit", 1, 105)
                ]
            );
        } else {
            assert_eq!(
                actor,
                vec![
                    ("animation-event:windup", 0, 30),
                    ("animation-event:hit", 0, 90)
                ]
            );
        }
    }
}

#[test]
fn pause_seek_resume_and_serialized_cursor_do_not_replay_delivered_events() {
    let p = program();
    let first = p.prepare_tick(&[(&cursor(0), sample(45.0, 1))]).unwrap();
    assert_eq!(first.events.len(), 2);
    let paused = p
        .prepare_tick(&[(&first.cursors[0], sample(45.0, 2))])
        .unwrap();
    assert!(paused.events.is_empty());
    let restored: Cursor =
        serde_json::from_slice(&serde_json::to_vec(&paused.cursors[0]).unwrap()).unwrap();
    let reset = p.reset(&restored, "clip:attack", 0.0, 2).unwrap();
    assert_eq!(reset.epoch, 1);
    let resumed = p.prepare_tick(&[(&reset, sample(15.0, 3))]).unwrap();
    assert_eq!(resumed.events.len(), 1);
    assert_eq!(resumed.events[0].event_id, "animation-event:windup");
    assert_eq!(resumed.events[0].epoch, 1);
    let jumped = p
        .reset(&resumed.cursors[0], "clip:attack", 46.0, 3)
        .unwrap();
    assert!(
        p.prepare_tick(&[(&jumped, sample(47.0, 4))])
            .unwrap()
            .events
            .is_empty()
    );
    assert_eq!(jumped.epoch, 2);
    let end = p
        .prepare_tick(&[(
            &cursor(0),
            ClockSample {
                looping: false,
                ..sample(200.0, 1)
            },
        )])
        .unwrap();
    assert_eq!(end.events.len(), 2);
    assert!(
        p.prepare_tick(&[(
            &end.cursors[0],
            ClockSample {
                looping: false,
                ..sample(201.0, 2)
            }
        )])
        .unwrap()
        .events
        .is_empty()
    );
}

#[test]
fn global_budget_and_late_actor_failure_leave_every_supplied_cursor_unchanged() {
    let p = program();
    let mut cursors: Vec<_> = (0..32).map(cursor).collect();
    let before = cursors.clone();
    let inputs: Vec<_> = cursors.iter().map(|c| (c, sample(240.0, 1))).collect();
    assert_eq!(p.prepare_tick(&inputs).unwrap().events.len(), 256);
    let overflow: Vec<_> = cursors.iter().map(|c| (c, sample(300.0, 1))).collect();
    assert!(p.prepare_tick(&overflow).unwrap_err().contains("budget"));
    assert_eq!(cursors, before);
    cursors[31].resource_hash = "b".repeat(64);
    let invalid: Vec<_> = cursors.iter().map(|c| (c, sample(15.0, 1))).collect();
    assert!(p.prepare_tick(&invalid).unwrap_err().contains("revision"));
    assert_eq!(&cursors[..31], &before[..31]);
    assert!(
        p.prepare_tick(&[(&before[0], sample(15.0, 1)), (&before[0], sample(15.0, 1))])
            .is_err()
    );
    assert!(p.prepare_tick(&[(&before[0], sample(15.0, 2))]).is_err());
    let mut ahead = before[0].clone();
    ahead.absolute_tick = 20.0;
    assert!(p.prepare_tick(&[(&ahead, sample(15.0, 1))]).is_err());
    let too_many: Vec<_> = (0..33).map(cursor).collect();
    assert!(
        p.prepare_tick(
            &too_many
                .iter()
                .map(|c| (c, sample(15.0, 1)))
                .collect::<Vec<_>>()
        )
        .is_err()
    );
}

#[test]
fn schema_unknown_clip_revision_epoch_and_precision_fail_closed() {
    let p = program();
    for mutation in ["version", "duplicate", "unknown", "outside", "id"] {
        let mut d = definition();
        match mutation {
            "version" => d["version"] = json!("native-animation-events/2"),
            "duplicate" => d["clips"][2]["markers"][1]["id"] = json!("animation-event:hit"),
            "unknown" => d["success"] = json!(true),
            "outside" => d["clips"][2]["markers"][0]["tick"] = json!(61),
            _ => d["clips"][2]["markers"][0]["id"] = json!("array-index:15"),
        }
        assert!(
            EventProgram::parse(&serde_json::to_vec(&d).unwrap(), &"a".repeat(64)).is_err(),
            "{mutation}"
        );
    }
    assert!(EventProgram::parse(&vec![b' '; 262_145], &"a".repeat(64)).is_err());
    let mut invalid = cursor(0);
    invalid.clip_id = "clip:unknown".into();
    assert!(p.prepare_tick(&[(&invalid, sample(15.0, 1))]).is_err());
    let mut exhausted = cursor(0);
    exhausted.epoch = MAX_SAFE;
    assert!(p.reset(&exhausted, "clip:attack", 0.0, 0).is_err());
    assert!(
        p.prepare_tick(&[(&cursor(0), sample(f64::INFINITY, 1))])
            .is_err()
    );
    let tiny=EventProgram::parse(&serde_json::to_vec(&json!({"version":"native-animation-events/1","clips":[{"id":"clip:attack","durationTicks":1e-300,"markers":[{"id":"animation-event:hit","tick":0}]}]})).unwrap(),&"a".repeat(64)).unwrap();
    assert!(
        tiny.prepare_tick(&[(&cursor(0), sample(1.0, 1))])
            .unwrap_err()
            .contains("precision")
    );
}

#[test]
fn coincident_boundary_markers_have_stable_distinct_semantic_identity() {
    let p=EventProgram::parse(&serde_json::to_vec(&json!({"version":"native-animation-events/1","clips":[{"id":"clip:attack","durationTicks":60,"markers":[{"id":"animation-event:end","tick":60},{"id":"animation-event:start","tick":0}]}]})).unwrap(),&"a".repeat(64)).unwrap();
    let out = p.prepare_tick(&[(&cursor(0), sample(60.0, 1))]).unwrap();
    assert_eq!(
        out.events
            .iter()
            .map(|e| (e.event_id.as_str(), e.cycle))
            .collect::<Vec<_>>(),
        vec![("animation-event:end", 0), ("animation-event:start", 1)]
    );
    assert!(
        p.prepare_tick(&[(&out.cursors[0], sample(61.0, 2))])
            .unwrap()
            .events
            .is_empty()
    );
}

#[test]
fn indexed_intervals_match_exhaustive_marker_enumeration_for_fractional_clocks() {
    for duration in [0.5, 7.25, 60.0] {
        let markers:Vec<_>=(0..=4).map(|i|json!({"id":format!("animation-event:marker-{i}"),"tick":duration*i as f64/4.0})).collect();
        let p=EventProgram::parse(&serde_json::to_vec(&json!({"version":"native-animation-events/1","clips":[{"id":"clip:attack","durationTicks":duration,"markers":markers}]})).unwrap(),&"a".repeat(64)).unwrap();
        for start_index in 0..40 {
            for length in [0.0, 0.125, 0.5, 1.0, 7.0] {
                let start = duration * start_index as f64 / 8.0;
                let end = start + length;
                let mut c = cursor(0);
                c.absolute_tick = start;
                let out = p.prepare_tick(&[(&c, sample(end, 1))]).unwrap();
                let mut expected = vec![];
                for cycle in 0..40 {
                    for index in 0..=4 {
                        let tick = duration * index as f64 / 4.0;
                        let position = cycle as f64 * duration + tick;
                        if position > start && position <= end {
                            expected.push((
                                position,
                                format!("animation-event:marker-{index}"),
                                cycle,
                            ));
                        }
                    }
                }
                expected.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
                assert_eq!(
                    out.events
                        .iter()
                        .map(|e| (e.event_id.clone(), e.cycle))
                        .collect::<Vec<_>>(),
                    expected
                        .iter()
                        .map(|e| (e.1.clone(), e.2))
                        .collect::<Vec<_>>(),
                    "duration={duration}, start={start}, end={end}"
                );
            }
        }
    }
}
