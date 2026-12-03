use super::*;
use crate::resource_decode_live::Owner;
use std::io::Cursor;

#[test]
fn animation_upload_v14_selection_owner_version_and_inheritance() {
    let owner = Owner::new(|| {
        ai_game_runtime::admission::session_id().map_err(|_| "PLAYER_DECODE_OWNER_ID".into())
    })
    .unwrap();
    let reader = Reader::new(&owner);
    let args = vec!["--player-control-stdio".into(), PROTOCOL_V14.into()];
    assert!(selected(&args, true).unwrap());
    assert!(animation_uploads_selected(&args));
    assert!(
        frame_uploads_selected(&args)
            && controller_materials_selected(&args)
            && uploads_selected(&args)
            && gpu_selected(&args)
    );
    assert!(!animation_uploads_selected(&[
        "--player-control-stdio".into(),
        PROTOCOL_V13.into()
    ]));
    let completion = Completion::for_arguments(reader.owner(), &args)
        .with_frame_uploads(|| Ok(json!({"format":"native-player-frame-upload-events/2"})))
        .with_controller_uploads(|| Ok(json!({})))
        .with_mesh_uploads(|| Ok(json!({})))
        .with_static_uploads(|| Ok(json!({})))
        .with_uploads(|| Ok(json!({})))
        .with_renderer(|| Ok(json!({})))
        .with_gpu(|| Ok(json!({})))
        .with_controller(|| Ok(json!({})));
    for (op, status) in [
        ("read-frame-uploads", "FRAME_UPLOADS_OBSERVED"),
        ("read-controller-uploads", "CONTROLLER_UPLOADS_OBSERVED"),
        ("read-mesh-uploads", "MESH_UPLOADS_OBSERVED"),
        ("read-static-uploads", "STATIC_UPLOADS_OBSERVED"),
        ("read-renderer-uploads", "UPLOADS_OBSERVED"),
        ("read-renderer-resources", "RENDERER_OBSERVED"),
        ("read-renderer-gpu", "GPU_OBSERVED"),
        ("read-controller-gpu", "CONTROLLER_GPU_OBSERVED"),
    ] {
        let good = json!({"protocol":PROTOCOL_V14,"requestId":"animation:read","owner":reader.owner(),"operation":{"op":op}});
        let mut stale = good.clone();
        stale["owner"] = json!("obsolete");
        let mut old = good.clone();
        old["protocol"] = json!(PROTOCOL_V13);
        let wire = [stale, old, good]
            .iter()
            .map(|v| serde_json::to_string(v).unwrap() + "\n")
            .collect::<String>();
        let mut out = Vec::new();
        serve(
            &reader,
            None,
            &completion,
            || panic!("unexpected close"),
            Cursor::new(wire),
            &mut out,
        )
        .unwrap();
        let rows: Vec<Value> = out
            .split(|v| *v == b'\n')
            .filter(|v| !v.is_empty())
            .map(|v| serde_json::from_slice(v).unwrap())
            .collect();
        assert_eq!(rows[0]["protocol"], PROTOCOL_V14);
        assert_eq!(rows[1]["error"]["code"], "PLAYER_CONTROL_OWNER_STALE");
        assert_eq!(rows[2]["error"]["code"], "PLAYER_CONTROL_VERSION_STALE");
        assert_eq!(rows[3]["status"], status);
    }
}

#[test]
fn frame_upload_v13_selection_ownership_limits_and_inherited_operations() {
    let owner = Owner::new(|| {
        ai_game_runtime::admission::session_id().map_err(|_| "PLAYER_DECODE_OWNER_ID".into())
    })
    .unwrap();
    let reader = Reader::new(&owner);
    let args = vec![
        OsString::from("--player-control-stdio"),
        OsString::from(PROTOCOL_V13),
    ];
    assert!(selected(&args, true).unwrap());
    assert!(frame_uploads_selected(&args));
    assert!(!frame_uploads_selected(&[
        "--player-control-stdio".into(),
        PROTOCOL_V11.into()
    ]));
    assert!(
        uploads_selected(&args)
            && renderer_targets_selected(&args)
            && controller_gpu_selected(&args)
            && gpu_shadow_selected(&args)
    );
    let mut conflict = args.clone();
    conflict.extend(["--profile-frames".into(), "30".into()]);
    assert!(selected(&conflict, true).is_err());
    let good = json!({"protocol":PROTOCOL_V13,"requestId":"static:one","owner":reader.owner(),"operation":{"op":"read-frame-uploads"}});
    for version in [
        PROTOCOL,
        PROTOCOL_V2,
        PROTOCOL_V3,
        PROTOCOL_V4,
        PROTOCOL_V5,
        PROTOCOL_V6,
        PROTOCOL_V7,
        PROTOCOL_V8,
        PROTOCOL_V9,
        PROTOCOL_V10,
        PROTOCOL_V11,
        PROTOCOL_V12,
    ] {
        let mut v = good.clone();
        v["protocol"] = json!(version);
        assert!(request(&serde_json::to_vec(&v).unwrap()).is_err());
    }
    let mut extra = good.clone();
    extra["operation"]["extra"] = json!(1);
    assert!(request(&serde_json::to_vec(&extra).unwrap()).is_err());
    let run = |completion: &Completion, inputs: &[Value]| -> Vec<Value> {
        let wire = inputs
            .iter()
            .map(|v| serde_json::to_string(v).unwrap() + "\n")
            .collect::<String>();
        let mut out = Vec::new();
        serve(
            &reader,
            None,
            completion,
            || panic!("unexpected close"),
            Cursor::new(wire),
            &mut out,
        )
        .unwrap();
        out.split(|b| *b == b'\n')
            .filter(|b| !b.is_empty())
            .map(|b| serde_json::from_slice(b).unwrap())
            .collect()
    };
    let calls = Arc::new(std::sync::atomic::AtomicUsize::new(0));
    let counter = calls.clone();
    let current = Completion::for_arguments(reader.owner(), &args)
        .with_frame_uploads(move || {
            counter.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
            Ok(json!({"test":true}))
        })
        .with_controller_uploads(|| Ok(json!({"controllerUploads":true})))
        .with_mesh_uploads(|| Ok(json!({"mesh":true})))
        .with_static_uploads(|| Ok(json!({"static":true})))
        .with_uploads(|| Ok(json!({"sprite":true})))
        .with_renderer(|| Ok(json!({"resource":true})))
        .with_gpu(|| Ok(json!({"gpu":true})))
        .with_controller(|| Ok(json!({"controller":true})));
    let mut stale = good.clone();
    stale["owner"] = json!("obsolete");
    let mut old = good.clone();
    old["protocol"] = json!(PROTOCOL_V8);
    old["operation"] = json!({"op":"read-renderer-uploads"});
    let rows = run(&current, &[stale, old, good.clone()]);
    assert_eq!(rows[0]["protocol"], PROTOCOL_V13);
    assert_eq!(rows[1]["error"]["code"], "PLAYER_CONTROL_OWNER_STALE");
    assert_eq!(rows[2]["error"]["code"], "PLAYER_CONTROL_VERSION_STALE");
    assert_eq!(rows[3]["status"], "FRAME_UPLOADS_OBSERVED");
    assert_eq!(calls.load(std::sync::atomic::Ordering::SeqCst), 1);
    for (op, status) in [
        ("read-controller-uploads", "CONTROLLER_UPLOADS_OBSERVED"),
        ("read-mesh-uploads", "MESH_UPLOADS_OBSERVED"),
        ("read-static-uploads", "STATIC_UPLOADS_OBSERVED"),
        ("read-renderer-uploads", "UPLOADS_OBSERVED"),
        ("read-renderer-resources", "RENDERER_OBSERVED"),
        ("read-renderer-gpu", "GPU_OBSERVED"),
        ("read-controller-gpu", "CONTROLLER_GPU_OBSERVED"),
    ] {
        let mut request = good.clone();
        request["operation"] = json!({"op":op});
        assert_eq!(run(&current, &[request])[1]["status"], status);
    }
    for (data, code) in [
        (None, "PLAYER_CONTROL_FRAME_UPLOADS_UNAVAILABLE"),
        (
            Some(json!({"large":"x".repeat(524288)})),
            "PLAYER_CONTROL_REPLY_LIMIT",
        ),
    ] {
        let mut completion = Completion::for_arguments(reader.owner(), &args);
        if let Some(data) = data {
            completion = completion.with_frame_uploads(move || Ok(data.clone()));
        }
        assert_eq!(run(&completion, &[good.clone()])[1]["error"]["code"], code);
    }
}
