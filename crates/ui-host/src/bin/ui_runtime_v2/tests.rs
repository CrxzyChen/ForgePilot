use super::{FRAME_LIMIT, protocol::Process, serve};
use serde_json::{Value, json};
use std::io::Cursor;

pub(super) fn source() -> Value {
    let mut nodes = vec![
        json!({"id":"list","parent":null,"kind":"panel","anchors_min":[0,0],"anchors_max":[0,0],
        "offsets":[10,20,410,500],"visible":true,"enabled":true,"clip_children":true,"text":"",
        "text_style":null,"image":null,"fixed_list":{"row_height":24}}),
    ];
    for i in 0..200 {
        nodes.push(json!({"id":format!("row:{i}"),"parent":"list","kind":"button","anchors_min":[0,0],"anchors_max":[1,0],
            "offsets":[0,0,0,0],"visible":true,"enabled":true,"clip_children":true,"text":format!("项目 {i}"),
            "text_style":{"size":16,"align":"left"},"image":null,"fixed_list":null}));
    }
    json!({"version":"native-ui-document/2","font":{"face":"font:noto-sans-sc","missingFace":"reject","missingGlyph":"replacement"},"nodes":nodes})
}

fn request(process: &mut Process, command: Value) -> Result<Value, String> {
    let mut envelope = json!({"protocol":"native-ui-session/2"});
    envelope["command"] = command;
    process.request(&serde_json::to_vec(&envelope).unwrap())
}
fn open(process: &mut Process, id: &str, observed: bool) -> Value {
    request(process, json!({"op":"open","session":id,"document":source(),"viewport":[1280,720],"observe_work":observed})).unwrap()
}

#[test]
fn selected_paint_state_is_native_owned_and_legacy_reply_stays_exact() {
    let mut legacy = Process::default();
    let old = open(&mut legacy, "ui-session:legacy", true);
    assert_eq!(old.as_object().unwrap().len(), 5);
    assert!(old.get("paint").is_none());
    let mut document = source();
    document["theme"] = json!({"version":"native-ui-theme/1","panel":[0.25,0.0,0.5,1.0],
        "button":[0.0,0.25,0.5,1.0],"focused":[0.5,0.0,0.0,1.0],"text":[1.0,1.0,0.5,1.0]});
    let command = json!({"op":"open","session":"ui-session:test","document":document,
        "viewport":[1280,720],"observe_work":true,"presentation":"native-ui-paint-state/1"});
    for invalid in [Value::Null, json!("native-ui-paint-state/2"), json!(false)] {
        let mut bad = command.clone();
        bad["presentation"] = invalid;
        assert!(request(&mut Process::default(), bad).is_err());
    }
    let mut process = Process::default();
    let initial = request(&mut process, command).unwrap();
    assert_eq!(initial["paint"]["theme"], document["theme"]);
    assert_eq!(initial["paint"]["pressed"], Value::Null);
    let down = at(
        &mut process,
        0,
        json!({"op":"input","event":{"type":"pointer_down","point":[20,30]}}),
    )
    .unwrap();
    assert_eq!(down["paint"]["pressed"], "row:0");
    assert!(down["delta"]["updates"].as_array().unwrap().is_empty());
    let snapshot = at(&mut process, 1, json!({"op":"snapshot"})).unwrap();
    assert_eq!(snapshot["paint"], down["paint"]);
    let blur = at(
        &mut process,
        1,
        json!({"op":"input","event":{"type":"blur"}}),
    )
    .unwrap();
    assert_eq!(blur["paint"]["pressed"], Value::Null);
    let _ = at(
        &mut process,
        2,
        json!({"op":"input","event":{"type":"pointer_down","point":[20,30]}}),
    )
    .unwrap();
    let disabled = at(
        &mut process,
        3,
        json!({"op":"patch","id":"row:0","enabled":false}),
    )
    .unwrap();
    assert_eq!(disabled["paint"]["pressed"], Value::Null);
    assert_eq!(disabled["paint"]["theme"], initial["paint"]["theme"]);
}
fn at(process: &mut Process, revision: u64, mut command: Value) -> Result<Value, String> {
    command["session"] = json!("ui-session:test");
    command["revision"] = json!(revision);
    request(process, command)
}

#[test]
fn exact_protocol_source_and_request_rejections_leave_session_unopened() {
    let valid = json!({"protocol":"native-ui-session/2","command":{"op":"open","session":"ui-session:test","document":source(),"viewport":[1280,720],"observe_work":true}});
    for (pointer, value) in [
        ("/protocol", json!("native-ui-session/1")),
        ("/command/observe_work", Value::Null),
        ("/command/session", json!("bad")),
        ("/command/viewport", json!([-1, 720])),
        ("/command/document/version", json!("native-ui-document/1")),
    ] {
        let mut bad = valid.clone();
        *bad.pointer_mut(pointer).unwrap() = value;
        let mut process = Process::default();
        assert!(process.request(&serde_json::to_vec(&bad).unwrap()).is_err());
        open(&mut process, "ui-session:test", true);
    }
    for field in ["observe_work", "document", "viewport", "session"] {
        let mut bad = valid.clone();
        bad["command"].as_object_mut().unwrap().remove(field);
        assert!(
            Process::default()
                .request(&serde_json::to_vec(&bad).unwrap())
                .is_err()
        );
    }
    let original = serde_json::to_string(&valid).unwrap();
    for bad in [
        original.replace(
            "\"kind\":\"button\"",
            "\"kind\":\"button\",\"kind\":\"button\"",
        ),
        original.replace(
            "\"observe_work\":true",
            "\"observe_work\":true,\"observe_work\":true",
        ),
        original.replace("\"op\":\"open\"", "\"extra\":1,\"op\":\"open\""),
    ] {
        assert!(Process::default().request(bad.as_bytes()).is_err());
    }
}

#[test]
fn ordered_mutations_observation_and_offscreen_state_are_atomic() {
    let mut process = Process::default();
    let initial = open(&mut process, "ui-session:test", true);
    assert_eq!(initial["nodes"].as_array().unwrap().len(), 21);
    let updated = at(
        &mut process,
        0,
        json!({"op":"patch","id":"row:199","text":"屏幕外更新"}),
    )
    .unwrap();
    assert_eq!(updated["revision"], 1);
    assert_eq!(updated["delta"]["updates"], json!([]));
    assert_eq!(updated["work"]["stateNodes"], 1);
    assert_eq!(
        updated["work"]["layoutNodes"],
        initial["work"]["layoutNodes"]
    );
    let snapshot = at(&mut process, 1, json!({"op":"snapshot"})).unwrap();
    for bad in [
        json!({"op":"patch_batch","patches":[{"id":"row:0","text":"must rollback"},{"id":"unknown","text":"bad"}]}),
        json!({"op":"observe","ids":["row:0","row:0"]}),
        json!({"op":"observe","ids":["row:199"]}),
        json!({"op":"scroll","id":"list","offset":-1}),
        json!({"op":"resize","viewport":[1e10,720]}),
        json!({"op":"wheel","point":[20,30],"delta":1,"unit":3}),
    ] {
        assert!(at(&mut process, 1, bad).is_err());
        assert_eq!(
            at(&mut process, 1, json!({"op":"snapshot"})).unwrap(),
            snapshot
        );
    }
    assert!(at(&mut process, 0, json!({"op":"snapshot"})).is_err());
    assert!(
        at(
            &mut process,
            9_007_199_254_740_992,
            json!({"op":"snapshot"})
        )
        .is_err()
    );
    let scrolled = at(
        &mut process,
        1,
        json!({"op":"scroll","id":"list","offset":4320}),
    )
    .unwrap();
    assert_eq!(scrolled["revision"], 2);
    assert_eq!(scrolled["delta"]["removed"].as_array().unwrap().len(), 20);
    let last = at(&mut process, 2, json!({"op":"observe","ids":["row:199"]})).unwrap();
    assert_eq!(last["nodes"][0]["text"], "屏幕外更新");
}

#[test]
fn input_capture_invalid_points_blur_close_and_fresh_tokens() {
    let mut process = Process::default();
    open(&mut process, "ui-session:test", true);
    let down = at(
        &mut process,
        0,
        json!({"op":"input","event":{"type":"pointer_down","point":[20,30]}}),
    )
    .unwrap();
    assert_eq!(down["routed"]["consumed"], true);
    assert!(
        at(
            &mut process,
            1,
            json!({"op":"input","event":{"type":"pointer_up","point":[1e10,30]}})
        )
        .is_err()
    );
    let up = at(
        &mut process,
        1,
        json!({"op":"input","event":{"type":"pointer_up","point":[20,30]}}),
    )
    .unwrap();
    assert_eq!(up["routed"]["activated"], "row:0");
    at(
        &mut process,
        2,
        json!({"op":"input","event":{"type":"key_down","key":"enter","shift":false}}),
    )
    .unwrap();
    at(
        &mut process,
        3,
        json!({"op":"input","event":{"type":"blur"}}),
    )
    .unwrap();
    let release = at(
        &mut process,
        4,
        json!({"op":"input","event":{"type":"key_up","key":"enter"}}),
    )
    .unwrap();
    assert_eq!(release["routed"]["activated"], Value::Null);
    assert_eq!(
        at(&mut process, 5, json!({"op":"close"})).unwrap(),
        json!({"closed":true})
    );
    assert!(at(&mut process, 5, json!({"op":"snapshot"})).is_err());
    assert!(request(&mut process,json!({"op":"open","session":"ui-session:test","document":source(),"viewport":[1280,720],"observe_work":true})).is_err());
    let next = open(&mut process, "ui-session:next", false);
    assert_eq!(next["revision"], 0);
    assert_eq!(next["focus"], Value::Null);
    assert_eq!(next["work"], Value::Null);
    let release = request(&mut process,json!({"op":"input","session":"ui-session:next","revision":0,"event":{"type":"pointer_up","point":[20,30]}})).unwrap();
    assert_eq!(
        release["routed"],
        json!({"consumed":false,"activated":null})
    );
}

#[test]
fn semantic_tab_two_hundred_rows_and_observation_modes_match() {
    let mut observed = Process::default();
    let mut plain = Process::default();
    open(&mut observed, "ui-session:test", true);
    open(&mut plain, "ui-session:test", false);
    for i in 0..200 {
        for (up, event) in [
            (false, json!({"type":"key_down","key":"tab","shift":false})),
            (true, json!({"type":"key_up","key":"tab"})),
        ] {
            let command = json!({"op":"input","event":event});
            let mut a = at(&mut observed, i * 2 + u64::from(up), command.clone()).unwrap();
            let b = at(&mut plain, i * 2 + u64::from(up), command).unwrap();
            assert_eq!(a["focus"], format!("row:{i}"));
            assert!(a["work"].is_object());
            a["work"] = Value::Null;
            assert_eq!(a, b);
        }
    }
}

#[test]
fn byte_framing_is_bounded_and_oversized_suffix_never_dispatches() {
    let mut input = vec![b' '; FRAME_LIMIT + 1];
    input.extend_from_slice(b"\n{\"protocol\":\"native-ui-session/2\",\"command\":{\"op\":\"snapshot\",\"session\":\"ui-session:test\",\"revision\":0}}\n");
    let mut output = Vec::new();
    serve(&mut Cursor::new(input), &mut output).unwrap();
    assert_eq!(String::from_utf8(output).unwrap().lines().count(), 1);
    let mut frames = super::BoundedFrame(Vec::new());
    std::io::Write::write_all(&mut frames, &vec![b' '; FRAME_LIMIT]).unwrap();
    assert!(std::io::Write::write_all(&mut frames, b"x").is_err());
    assert_eq!(frames.0.len(), FRAME_LIMIT);
}
