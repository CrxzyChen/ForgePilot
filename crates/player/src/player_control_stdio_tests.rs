use super::*;
use crate::resource_decode_live::Owner;
use std::{io::Cursor, sync::mpsc, time::Duration};
fn setup() -> (Arc<Owner>, Reader, Completion) {
    let owner = Owner::new(|| {
        ai_game_runtime::admission::session_id().map_err(|_| "PLAYER_DECODE_OWNER_ID".into())
    })
    .unwrap();
    let reader = Reader::new(&owner);
    let completion = Completion::new(reader.owner());
    (owner, reader, completion)
}
fn req(c: &Completion, op: Value) -> Value {
    json!({"protocol":PROTOCOL,"requestId":"control:one","owner":c.owner,"operation":op})
}
fn wire(v: &Value) -> Vec<u8> {
    let mut b = serde_json::to_vec(v).unwrap();
    b.push(b'\n');
    b
}
fn values(bytes: &[u8]) -> Vec<Value> {
    bytes
        .split(|b| *b == b'\n')
        .filter(|b| !b.is_empty())
        .map(|b| serde_json::from_slice(b).unwrap())
        .collect()
}
#[test]
fn close_requires_actual_witness_and_success_and_replies_once() {
    let (_, _, c) = setup();
    c.reserve_close("close:one").unwrap();
    assert_eq!(c.reserve_close("close:two"), Err("PLAYER_CONTROL_CLOSING"));
    let failed = c.finish(true).unwrap();
    assert_eq!(failed["status"], "FAILED");
    assert_eq!(failed["data"], Value::Null);
    assert!(c.finish(true).is_none());
    assert_eq!(c.reserve_close("late"), Err("PLAYER_CONTROL_CLOSED"));
    for succeeded in [false, true] {
        let (_, _, c) = setup();
        c.reserve_close("close:one").unwrap();
        c.witness(7, true, true, true, false);
        assert!(c.state.lock().unwrap().witness.is_none());
        c.witness(7, true, true, true, true);
        let reply = c.finish(succeeded).unwrap();
        assert_eq!(reply["status"], if succeeded { "CLOSED" } else { "FAILED" });
        assert_eq!(reply["data"].is_null(), !succeeded);
    }
}
#[test]
fn typed_envelope_rejects_duplicates_unknown_fields_and_nested_audio_schema() {
    let (_, _, c) = setup();
    let original = req(&c, json!({"op":"read-resource-decode"}));
    assert!(request(&serde_json::to_vec(&original).unwrap()).is_ok());
    for value in [
        Value::Null,
        json!([]),
        json!({}),
        json!({"protocol":PROTOCOL}),
    ] {
        assert!(request(&serde_json::to_vec(&value).unwrap()).is_err());
    }
    for field in ["protocol", "requestId", "owner", "operation"] {
        let mut v = original.clone();
        v[field] = json!(1);
        assert!(request(&serde_json::to_vec(&v).unwrap()).is_err());
        let mut v = original.clone();
        v.as_object_mut().unwrap().remove(field);
        assert!(request(&serde_json::to_vec(&v).unwrap()).is_err());
    }
    for op in [
        json!({"op":"unknown"}),
        json!({"op":"request-close","force":true}),
        json!({"op":"audio-device","request":{}}),
    ] {
        assert!(request(&serde_json::to_vec(&req(&c, op)).unwrap()).is_err());
    }
    let text =
        serde_json::to_string(&original)
            .unwrap()
            .replacen('{', "{\"owner\":\"duplicate\",", 1);
    assert!(request(text.as_bytes()).is_err());
    let audio = json!({"protocol":"native-audio-device/1","requestId":"audio:one","hostSession":"host:one","inventoryRevision":0,"operation":{"op":"inventory"}});
    let value = req(&c, json!({"op":"audio-device","request":audio}));
    let Operation::AudioDevice { request: parsed } = request(&serde_json::to_vec(&value).unwrap())
        .unwrap()
        .operation
    else {
        panic!("audio");
    };
    assert_eq!(serde_json::to_value(parsed).unwrap(), audio);
    let duplicated = serde_json::to_string(&value).unwrap().replace(
        "\"hostSession\":",
        "\"hostSession\":\"duplicate\",\"hostSession\":",
    );
    assert!(request(duplicated.as_bytes()).is_err());
    assert!(request(&[0xff]).is_err());
    assert!(request(&vec![b' '; MAX_INPUT + 1]).is_err());
}
#[test]
fn malformed_stale_and_audio_unavailable_recover_without_closing_game() {
    let (owner, reader, c) = setup();
    let mut stale = req(&c, json!({"op":"request-close"}));
    stale["owner"] = json!("session:old");
    let audio = req(
        &c,
        json!({"op":"audio-device","request":{"protocol":"native-audio-device/1","requestId":"audio:one","hostSession":"host:one","inventoryRevision":0,"operation":{"op":"inventory"}}}),
    );
    let input = [
        b"{\n".to_vec(),
        wire(&stale),
        wire(&audio),
        wire(&req(&c, json!({"op":"read-resource-decode"}))),
    ]
    .concat();
    let mut output = vec![];
    serve(
        &reader,
        None,
        &c,
        || panic!("must not close"),
        Cursor::new(input),
        &mut output,
    )
    .unwrap();
    let replies = values(&output);
    assert_eq!(replies.len(), 5);
    assert_eq!(replies[0]["data"]["audio"], Value::Null);
    assert_eq!(
        replies[1]["error"]["code"],
        "PLAYER_CONTROL_REQUEST_INVALID"
    );
    assert_eq!(replies[2]["error"]["code"], "PLAYER_CONTROL_OWNER_STALE");
    assert_eq!(
        replies[3]["error"]["code"],
        "PLAYER_CONTROL_AUDIO_UNAVAILABLE"
    );
    assert_eq!(replies[4]["status"], "OBSERVED");
    assert!(replies[4].get("succeeded").is_none());
    assert_eq!(Owner::report(&owner, &Ok(()))["outstandingContexts"], 0);
}
#[test]
fn close_stops_reading_and_has_no_optimistic_ack_or_duplicate_failure_reply() {
    for dispatch in [false, true] {
        let (_, reader, c) = setup();
        let close = wire(&req(&c, json!({"op":"request-close"})));
        let mut input = Cursor::new([close.clone(), close.clone()].concat());
        let mut output = vec![];
        let mut called = 0;
        serve(
            &reader,
            None,
            &c,
            || {
                called += 1;
                if dispatch { Ok(()) } else { Err(()) }
            },
            &mut input,
            &mut output,
        )
        .unwrap();
        assert_eq!(called, 1);
        assert_eq!(input.position(), close.len() as u64);
        let replies = values(&output);
        assert_eq!(replies.len(), if dispatch { 1 } else { 2 });
        if dispatch {
            c.witness(5, true, true, true, true);
            assert_eq!(c.finish(true).unwrap()["status"], "CLOSED");
        } else {
            assert_eq!(
                replies[1]["error"]["code"],
                "PLAYER_CONTROL_EVENT_LOOP_CLOSED"
            );
            assert!(c.finish(true).is_none());
        }
    }
}
#[test]
fn framing_and_output_budget_are_bounded_and_eof_only_detaches() {
    let (_, reader, c) = setup();
    let good = serde_json::to_vec(&req(&c, json!({"op":"read-resource-decode"}))).unwrap();
    let mut exact = good.clone();
    exact.resize(MAX_INPUT, b' ');
    exact.push(b'\n');
    let mut output = vec![];
    serve(
        &reader,
        None,
        &c,
        || panic!(),
        Cursor::new(exact),
        &mut output,
    )
    .unwrap();
    assert_eq!(values(&output)[1]["status"], "OBSERVED");
    for (input, code) in [
        (vec![b' '; MAX_INPUT + 2], "PLAYER_CONTROL_FRAME_LIMIT"),
        (good, "PLAYER_CONTROL_FRAME_INCOMPLETE"),
    ] {
        let mut output = vec![];
        assert_eq!(
            serve(
                &reader,
                None,
                &c,
                || panic!(),
                Cursor::new(input),
                &mut output
            )
            .unwrap_err(),
            code
        );
        assert_eq!(values(&output).len(), 2);
    }
    let mut output = vec![];
    assert_eq!(
        write(&mut output, &json!({"huge":"x".repeat(MAX_REPLY)})).unwrap_err(),
        "PLAYER_CONTROL_REPLY_LIMIT"
    );
    assert!(output.is_empty());
    assert!(c.state.lock().unwrap().pending.is_none());
}
struct Blocked {
    entered: mpsc::SyncSender<()>,
    release: mpsc::Receiver<()>,
}
impl Write for Blocked {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        self.entered.send(()).unwrap();
        self.release.recv().unwrap();
        Ok(bytes.len())
    }
    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}
#[test]
fn blocked_output_holds_no_lifecycle_or_decoder_lock() {
    let (_, reader, c) = setup();
    let (entered, receive) = mpsc::sync_channel(1);
    let (release, wait) = mpsc::sync_channel(1);
    let other = c.clone();
    let r = reader.clone();
    let handle = thread::spawn(move || {
        serve(
            &r,
            None,
            &other,
            || Ok(()),
            Cursor::new(Vec::<u8>::new()),
            Blocked {
                entered,
                release: wait,
            },
        )
    });
    receive.recv_timeout(Duration::from_secs(2)).unwrap();
    c.reserve_close("external:close").unwrap();
    c.witness(1, true, true, true, true);
    assert_eq!(c.finish(true).unwrap()["status"], "CLOSED");
    reader.close();
    release.send(()).unwrap();
    handle.join().unwrap().unwrap();
}
#[test]
fn selection_is_explicit_and_never_races_old_stdin_owners() {
    let args = |v: &[&str]| v.iter().map(OsString::from).collect::<Vec<_>>();
    assert!(!selected(&[], false).unwrap());
    let good = args(&["--player-control-stdio", PROTOCOL]);
    assert!(selected(&good, true).unwrap());
    assert!(selected(&good, false).is_err());
    for v in [
        vec!["--player-control-stdio"],
        vec!["--player-control-stdio", "bad"],
        vec![
            "--player-control-stdio",
            PROTOCOL,
            "--player-control-stdio",
            PROTOCOL,
        ],
        vec!["--player-control-stdio", PROTOCOL, "--audio-device-stdio"],
        vec![
            "--player-control-stdio",
            PROTOCOL,
            "--player-diagnostics-stdio",
            "native-player-diagnostics/1",
        ],
    ] {
        assert!(selected(&args(&v), true).is_err());
    }
}

#[test]
fn renderer_request_requires_v2_and_matching_owner_before_dispatch() {
    let (_, reader, old) = setup();
    assert!(
        request(&serde_json::to_vec(&req(&old, json!({"op":"read-renderer-resources"}))).unwrap())
            .is_err()
    );
    let args = vec![
        OsString::from("--player-control-stdio"),
        OsString::from(PROTOCOL_V2),
    ];
    assert!(selected(&args, true).unwrap());
    let calls = Arc::new(std::sync::atomic::AtomicUsize::new(0));
    let counted = calls.clone();
    let current = Completion::for_arguments(reader.owner(), &args).with_renderer(move || {
        counted.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        Ok(json!({"measured":9}))
    });
    let good = json!({"protocol":PROTOCOL_V2,"requestId":"read:renderer","owner":reader.owner(),"operation":{"op":"read-renderer-resources"}});
    let mut stale = good.clone();
    stale["owner"] = json!("session:stale");
    let wrong_version = req(&old, json!({"op":"read-resource-decode"}));
    let mut output = Vec::new();
    serve(
        &reader,
        None,
        &current,
        || panic!(),
        Cursor::new([wire(&stale), wire(&wrong_version), wire(&good)].concat()),
        &mut output,
    )
    .unwrap();
    let replies = values(&output);
    assert_eq!(replies[0]["protocol"], PROTOCOL_V2);
    assert_eq!(replies[1]["error"]["code"], "PLAYER_CONTROL_OWNER_STALE");
    assert_eq!(replies[2]["error"]["code"], "PLAYER_CONTROL_VERSION_STALE");
    assert_eq!(replies[3]["status"], "RENDERER_OBSERVED");
    assert_eq!(replies[3]["data"], json!({"measured":9}));
    assert_eq!(calls.load(std::sync::atomic::Ordering::SeqCst), 1);
    let current = Completion::for_arguments(reader.owner(), &args);
    let mut output = Vec::new();
    serve(
        &reader,
        None,
        &current,
        || panic!(),
        Cursor::new(wire(&good)),
        &mut output,
    )
    .unwrap();
    assert_eq!(
        values(&output)[1]["error"]["code"],
        "PLAYER_CONTROL_RENDERER_UNAVAILABLE"
    );
}

#[test]
fn gpu_request_is_v3_only_owned_bounded_and_profile_selection_is_exclusive() {
    let (_, reader, old) = setup();
    let args = vec![
        OsString::from("--player-control-stdio"),
        OsString::from(PROTOCOL_V3),
    ];
    assert!(selected(&args, true).unwrap());
    let mut conflict = args.clone();
    conflict.extend([OsString::from("--profile-frames"), OsString::from("30")]);
    assert!(selected(&conflict, true).is_err());
    let good = json!({"protocol":PROTOCOL_V3,"requestId":"gpu:one","owner":reader.owner(),"operation":{"op":"read-renderer-gpu"}});
    for version in [PROTOCOL, PROTOCOL_V2] {
        let mut v = good.clone();
        v["protocol"] = json!(version);
        assert!(request(&serde_json::to_vec(&v).unwrap()).is_err());
    }
    let mut unknown = good.clone();
    unknown["operation"]["extra"] = json!(true);
    assert!(request(&serde_json::to_vec(&unknown).unwrap()).is_err());
    let calls = Arc::new(std::sync::atomic::AtomicUsize::new(0));
    let counted = calls.clone();
    let current = Completion::for_arguments(reader.owner(), &args).with_gpu(move || {
        counted.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        Ok(json!({"sample":1}))
    });
    let mut stale = good.clone();
    stale["owner"] = json!("session:old");
    let wrong = req(&old, json!({"op":"read-resource-decode"}));
    let mut output = Vec::new();
    serve(
        &reader,
        None,
        &current,
        || panic!(),
        Cursor::new([wire(&stale), wire(&wrong), wire(&good)].concat()),
        &mut output,
    )
    .unwrap();
    let replies = values(&output);
    assert_eq!(replies[0]["protocol"], PROTOCOL_V3);
    assert_eq!(replies[1]["error"]["code"], "PLAYER_CONTROL_OWNER_STALE");
    assert_eq!(replies[2]["error"]["code"], "PLAYER_CONTROL_VERSION_STALE");
    assert_eq!(replies[3]["status"], "GPU_OBSERVED");
    assert_eq!(calls.load(std::sync::atomic::Ordering::SeqCst), 1);
    for (value, code) in [
        (None, "PLAYER_CONTROL_GPU_UNAVAILABLE"),
        (
            Some(json!({"large":"x".repeat(16384)})),
            "PLAYER_CONTROL_GPU_REPLY_LIMIT",
        ),
    ] {
        let mut c = Completion::for_arguments(reader.owner(), &args);
        if let Some(v) = value {
            c = c.with_gpu(move || Ok(v.clone()));
        }
        let mut out = Vec::new();
        serve(
            &reader,
            None,
            &c,
            || panic!(),
            Cursor::new(wire(&good)),
            &mut out,
        )
        .unwrap();
        assert_eq!(values(&out)[1]["error"]["code"], code);
    }
}

#[test]
fn gpu_shadow_request_is_v4_owned_bounded_and_profile_selection_is_exclusive() {
    let (_, reader, old) = setup();
    let args = vec![
        OsString::from("--player-control-stdio"),
        OsString::from(PROTOCOL_V4),
    ];
    assert!(selected(&args, true).unwrap());
    let mut conflict = args.clone();
    conflict.extend([OsString::from("--profile-frames"), OsString::from("30")]);
    assert!(selected(&conflict, true).is_err());
    let good = json!({"protocol":PROTOCOL_V4,"requestId":"gpu:one","owner":reader.owner(),"operation":{"op":"read-renderer-gpu"}});
    for version in [PROTOCOL, PROTOCOL_V2] {
        let mut v = good.clone();
        v["protocol"] = json!(version);
        assert!(request(&serde_json::to_vec(&v).unwrap()).is_err());
    }
    let mut unknown = good.clone();
    unknown["operation"]["extra"] = json!(true);
    assert!(request(&serde_json::to_vec(&unknown).unwrap()).is_err());
    let calls = Arc::new(std::sync::atomic::AtomicUsize::new(0));
    let counted = calls.clone();
    let current = Completion::for_arguments(reader.owner(), &args).with_gpu(move || {
        counted.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        Ok(json!({"sample":1}))
    });
    let mut stale = good.clone();
    stale["owner"] = json!("session:old");
    let wrong = req(&old, json!({"op":"read-resource-decode"}));
    let mut output = Vec::new();
    serve(
        &reader,
        None,
        &current,
        || panic!(),
        Cursor::new([wire(&stale), wire(&wrong), wire(&good)].concat()),
        &mut output,
    )
    .unwrap();
    let replies = values(&output);
    assert_eq!(replies[0]["protocol"], PROTOCOL_V4);
    assert_eq!(replies[1]["error"]["code"], "PLAYER_CONTROL_OWNER_STALE");
    assert_eq!(replies[2]["error"]["code"], "PLAYER_CONTROL_VERSION_STALE");
    assert_eq!(replies[3]["status"], "GPU_OBSERVED");
    assert_eq!(calls.load(std::sync::atomic::Ordering::SeqCst), 1);
    for (value, code) in [
        (None, "PLAYER_CONTROL_GPU_UNAVAILABLE"),
        (
            Some(json!({"large":"x".repeat(16384)})),
            "PLAYER_CONTROL_GPU_REPLY_LIMIT",
        ),
    ] {
        let mut c = Completion::for_arguments(reader.owner(), &args);
        if let Some(v) = value {
            c = c.with_gpu(move || Ok(v.clone()));
        }
        let mut out = Vec::new();
        serve(
            &reader,
            None,
            &c,
            || panic!(),
            Cursor::new(wire(&good)),
            &mut out,
        )
        .unwrap();
        assert_eq!(values(&out)[1]["error"]["code"], code);
    }
}

#[test]
fn sprite_resource_v5_keeps_owned_bounded_gpu_and_exclusive_profile() {
    let (_, reader, old) = setup();
    let args = vec![
        OsString::from("--player-control-stdio"),
        OsString::from(PROTOCOL_V5),
    ];
    assert!(selected(&args, true).unwrap());
    let mut conflict = args.clone();
    conflict.extend([OsString::from("--profile-frames"), OsString::from("30")]);
    assert!(selected(&conflict, true).is_err());
    let good = json!({"protocol":PROTOCOL_V5,"requestId":"gpu:one","owner":reader.owner(),"operation":{"op":"read-renderer-gpu"}});
    for version in [PROTOCOL, PROTOCOL_V2] {
        let mut v = good.clone();
        v["protocol"] = json!(version);
        assert!(request(&serde_json::to_vec(&v).unwrap()).is_err());
    }
    let mut unknown = good.clone();
    unknown["operation"]["extra"] = json!(true);
    assert!(request(&serde_json::to_vec(&unknown).unwrap()).is_err());
    let calls = Arc::new(std::sync::atomic::AtomicUsize::new(0));
    let counted = calls.clone();
    let current = Completion::for_arguments(reader.owner(), &args).with_gpu(move || {
        counted.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        Ok(json!({"sample":1}))
    });
    let mut stale = good.clone();
    stale["owner"] = json!("session:old");
    let wrong = req(&old, json!({"op":"read-resource-decode"}));
    let mut output = Vec::new();
    serve(
        &reader,
        None,
        &current,
        || panic!(),
        Cursor::new([wire(&stale), wire(&wrong), wire(&good)].concat()),
        &mut output,
    )
    .unwrap();
    let replies = values(&output);
    assert_eq!(replies[0]["protocol"], PROTOCOL_V5);
    assert_eq!(replies[1]["error"]["code"], "PLAYER_CONTROL_OWNER_STALE");
    assert_eq!(replies[2]["error"]["code"], "PLAYER_CONTROL_VERSION_STALE");
    assert_eq!(replies[3]["status"], "GPU_OBSERVED");
    assert_eq!(calls.load(std::sync::atomic::Ordering::SeqCst), 1);
    for (value, code) in [
        (None, "PLAYER_CONTROL_GPU_UNAVAILABLE"),
        (
            Some(json!({"large":"x".repeat(16384)})),
            "PLAYER_CONTROL_GPU_REPLY_LIMIT",
        ),
    ] {
        let mut c = Completion::for_arguments(reader.owner(), &args);
        if let Some(v) = value {
            c = c.with_gpu(move || Ok(v.clone()));
        }
        let mut out = Vec::new();
        serve(
            &reader,
            None,
            &c,
            || panic!(),
            Cursor::new(wire(&good)),
            &mut out,
        )
        .unwrap();
        assert_eq!(values(&out)[1]["error"]["code"], code);
    }
}

#[test]
fn controller_compute_v6_is_owned_bounded_and_rejected_by_older_versions() {
    let (_, reader, _) = setup();
    let args = vec![
        OsString::from("--player-control-stdio"),
        OsString::from(PROTOCOL_V6),
    ];
    assert!(selected(&args, true).unwrap());
    assert!(gpu_selected(&args));
    assert!(gpu_shadow_selected(&args));
    assert!(renderer_sprites_selected(&args));
    let mut conflict = args.clone();
    conflict.extend([OsString::from("--profile-frames"), OsString::from("30")]);
    assert!(selected(&conflict, true).is_err());
    let good = json!({"protocol":PROTOCOL_V6,"requestId":"controller:one","owner":reader.owner(),"operation":{"op":"read-controller-gpu"}});
    for version in [PROTOCOL, PROTOCOL_V2, PROTOCOL_V3, PROTOCOL_V4, PROTOCOL_V5] {
        let mut value = good.clone();
        value["protocol"] = json!(version);
        assert!(request(&serde_json::to_vec(&value).unwrap()).is_err());
    }
    let mut unknown = good.clone();
    unknown["operation"]["extra"] = json!(true);
    assert!(request(&serde_json::to_vec(&unknown).unwrap()).is_err());
    let calls = Arc::new(std::sync::atomic::AtomicUsize::new(0));
    let counted = calls.clone();
    let current = Completion::for_arguments(reader.owner(), &args).with_controller(move || {
        counted.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        Ok(json!({"sample":1}))
    });
    let mut stale = good.clone();
    stale["owner"] = json!("session:old");
    let mut output = Vec::new();
    serve(
        &reader,
        None,
        &current,
        || panic!(),
        Cursor::new([wire(&stale), wire(&good)].concat()),
        &mut output,
    )
    .unwrap();
    let replies = values(&output);
    assert_eq!(replies[0]["protocol"], PROTOCOL_V6);
    assert_eq!(replies[1]["error"]["code"], "PLAYER_CONTROL_OWNER_STALE");
    assert_eq!(replies[2]["status"], "CONTROLLER_GPU_OBSERVED");
    assert_eq!(calls.load(std::sync::atomic::Ordering::SeqCst), 1);
    for (value, code) in [
        (None, "PLAYER_CONTROL_CONTROLLER_UNAVAILABLE"),
        (
            Some(json!({"large":"x".repeat(16384)})),
            "PLAYER_CONTROL_CONTROLLER_REPLY_LIMIT",
        ),
    ] {
        let mut current = Completion::for_arguments(reader.owner(), &args);
        if let Some(value) = value {
            current = current.with_controller(move || Ok(value.clone()));
        }
        let mut output = Vec::new();
        serve(
            &reader,
            None,
            &current,
            || panic!(),
            Cursor::new(wire(&good)),
            &mut output,
        )
        .unwrap();
        assert_eq!(values(&output)[1]["error"]["code"], code);
    }
}

#[test]
fn target_resources_v7_inherits_operations_and_preserves_explicit_versions() {
    let (_, reader, _) = setup();
    for protocol in [
        PROTOCOL_V2,
        PROTOCOL_V3,
        PROTOCOL_V4,
        PROTOCOL_V5,
        PROTOCOL_V6,
        PROTOCOL_V7,
    ] {
        let args = vec![
            OsString::from("--player-control-stdio"),
            OsString::from(protocol),
        ];
        assert!(selected(&args, true).unwrap());
        assert_eq!(renderer_targets_selected(&args), protocol == PROTOCOL_V7);
        let completion = Completion::for_arguments(reader.owner(), &args)
            .with_renderer(|| Ok(json!({"targetTest":true})))
            .with_gpu(|| Ok(json!({"gpuTest":true})))
            .with_controller(|| Ok(json!({"controllerTest":true})));
        assert_eq!(completion.protocol, protocol);
        let good = json!({"protocol":protocol,"requestId":"targets:one","owner":reader.owner(),"operation":{"op":"read-renderer-resources"}});
        let mut stale = good.clone();
        stale["owner"] = json!("session:obsolete");
        let mut output = Vec::new();
        serve(
            &reader,
            None,
            &completion,
            || panic!(),
            Cursor::new([wire(&stale), wire(&good)].concat()),
            &mut output,
        )
        .unwrap();
        let replies = values(&output);
        assert_eq!(replies[0]["protocol"], protocol);
        assert_eq!(replies[1]["error"]["code"], "PLAYER_CONTROL_OWNER_STALE");
        assert_eq!(replies[2]["status"], "RENDERER_OBSERVED");
        assert_eq!(replies[2]["data"]["targetTest"], true);
        if protocol == PROTOCOL_V7 {
            assert!(
                gpu_selected(&args)
                    && gpu_shadow_selected(&args)
                    && renderer_sprites_selected(&args)
                    && controller_gpu_selected(&args)
            );
            let mut conflict = args.clone();
            conflict.extend([OsString::from("--profile-frames"), OsString::from("30")]);
            assert!(selected(&conflict, true).is_err());
            for (op, status) in [
                ("read-renderer-gpu", "GPU_OBSERVED"),
                ("read-controller-gpu", "CONTROLLER_GPU_OBSERVED"),
            ] {
                let mut request = good.clone();
                request["operation"] = json!({"op":op});
                let mut output = Vec::new();
                serve(
                    &reader,
                    None,
                    &completion,
                    || panic!(),
                    Cursor::new(wire(&request)),
                    &mut output,
                )
                .unwrap();
                assert_eq!(values(&output)[1]["status"], status);
            }
        }
    }
}

#[test]
fn upload_control_selection_delivery_and_old_version_rejection() {
    let (_, reader, _) = setup();
    let arguments = vec![
        OsString::from("--player-control-stdio"),
        OsString::from(PROTOCOL_V8),
    ];
    assert!(selected(&arguments, true).unwrap());
    assert!(uploads_selected(&arguments));
    let completion = Completion::for_arguments(reader.owner(), &arguments)
        .with_uploads(|| Ok(json!({"format":"native-player-sprite-upload-events/1","events":[]})));
    let request_value = json!({"protocol":PROTOCOL_V8,"requestId":"upload:one","owner":reader.owner(),"operation":{"op":"read-renderer-uploads"}});
    for protocol in [
        PROTOCOL,
        PROTOCOL_V2,
        PROTOCOL_V3,
        PROTOCOL_V4,
        PROTOCOL_V5,
        PROTOCOL_V6,
        PROTOCOL_V7,
    ] {
        let mut old = request_value.clone();
        old["protocol"] = json!(protocol);
        assert!(request(&serde_json::to_vec(&old).unwrap()).is_err());
    }
    let mut output = Vec::new();
    serve(
        &reader,
        None,
        &completion,
        || panic!("no close requested"),
        Cursor::new(wire(&request_value)),
        &mut output,
    )
    .unwrap();
    let rows = values(&output);
    assert_eq!(rows[1]["status"], "UPLOADS_OBSERVED");
    assert_eq!(
        rows[1]["data"]["format"],
        "native-player-sprite-upload-events/1"
    );
    let unavailable = Completion::for_arguments(reader.owner(), &arguments);
    let mut output = Vec::new();
    serve(
        &reader,
        None,
        &unavailable,
        || panic!(),
        Cursor::new(wire(&request_value)),
        &mut output,
    )
    .unwrap();
    assert_eq!(
        values(&output)[1]["error"]["code"],
        "PLAYER_CONTROL_UPLOADS_UNAVAILABLE"
    );
}
