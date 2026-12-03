use ai_game_resources::resource_decode_cost::*;
use image::{ExtendedColorType, ImageEncoder};
use serde_json::Value;
use serde_json::json;
use sha2::{Digest, Sha256};
fn reference() -> Resource {
    Resource {
        id: "r:a".into(),
        path: "a".into(),
        sha256: "0".repeat(64),
    }
}
fn png() -> Vec<u8> {
    let mut data = Vec::new();
    image::codecs::png::PngEncoder::new(&mut data)
        .write_image(
            &[255, 0, 0, 255, 0, 255, 0, 255],
            2,
            1,
            ExtendedColorType::Rgba8,
        )
        .unwrap();
    data
}
fn wave() -> Vec<u8> {
    let mut data = b"RIFF".to_vec();
    data.extend(52u32.to_le_bytes());
    data.extend(b"WAVEfmt ");
    data.extend(16u32.to_le_bytes());
    data.extend(3u16.to_le_bytes());
    data.extend(2u16.to_le_bytes());
    data.extend(48000u32.to_le_bytes());
    data.extend(384000u32.to_le_bytes());
    data.extend(8u16.to_le_bytes());
    data.extend(32u16.to_le_bytes());
    data.extend(b"data");
    data.extend(16u32.to_le_bytes());
    for n in [0.0f32, 0.25, -0.25, 0.5] {
        data.extend(n.to_le_bytes());
    }
    data
}
fn glb() -> Vec<u8> {
    let mut bin = Vec::new();
    for n in [
        0.0f32, 0., 0., 1., 0., 0., 0., 1., 0., 0., 0., 1., 0., 0., 1., 0., 0., 1.,
    ] {
        bin.extend(n.to_le_bytes());
    }
    for i in [0u16, 1, 2] {
        bin.extend(i.to_le_bytes());
    }
    bin.extend([0u8; 2]);
    let image = png();
    bin.extend(&image);
    let doc = json!({"asset":{"version":"2.0"},"scene":0,"scenes":[{"nodes":[0]}],"nodes":[{"mesh":0}],"buffers":[{"byteLength":bin.len()}],
        "bufferViews":[{"buffer":0,"byteOffset":0,"byteLength":36},{"buffer":0,"byteOffset":36,"byteLength":36},{"buffer":0,"byteOffset":72,"byteLength":6},{"buffer":0,"byteOffset":80,"byteLength":image.len()}],
        "accessors":[{"bufferView":0,"componentType":5126,"count":3,"type":"VEC3","min":[0,0,0],"max":[1,1,0]},{"bufferView":1,"componentType":5126,"count":3,"type":"VEC3"},{"bufferView":2,"componentType":5123,"count":3,"type":"SCALAR"}],
        "materials":[{"pbrMetallicRoughness":{"metallicFactor":0,"roughnessFactor":1,"baseColorFactor":[0.2,0.4,0.6,1]}}],"meshes":[{"primitives":[{"attributes":{"POSITION":0,"NORMAL":1},"indices":2,"material":0}]}],"images":[{"bufferView":3,"mimeType":"image/png"}]});
    let mut js = serde_json::to_vec(&doc).unwrap();
    while js.len() % 4 != 0 {
        js.push(b' ');
    }
    while bin.len() % 4 != 0 {
        bin.push(0);
    }
    let mut bytes = b"glTF".to_vec();
    bytes.extend(2u32.to_le_bytes());
    bytes.extend(((28 + js.len() + bin.len()) as u32).to_le_bytes());
    bytes.extend((js.len() as u32).to_le_bytes());
    bytes.extend(b"JSON");
    bytes.extend(js);
    bytes.extend((bin.len() as u32).to_le_bytes());
    bytes.extend(b"BIN\0");
    bytes.extend(bin);
    bytes
}
#[test]
fn actual_decoders_preserve_outputs_and_report_nested_costs() {
    let owner = Observer::default();
    let image = png();
    let data = wave();
    let mesh = glb();
    let normal = crate::audio_inspection::inspect_audio(data.clone()).unwrap();
    let actual = owner
        .with_resource(&reference(), || {
            crate::audio_inspection::inspect_audio(data)
        })
        .unwrap();
    assert_eq!(
        serde_json::to_value(normal).unwrap(),
        serde_json::to_value(actual).unwrap()
    );
    let normal = crate::model_image_inspection::decode_model_image(&image).unwrap();
    let actual = owner
        .with_resource(&reference(), || {
            crate::model_image_inspection::decode_model_image(&image)
        })
        .unwrap();
    assert_eq!(normal, actual);
    assert_eq!(
        normal,
        owner
            .with_resource(&reference(), || {
                crate::model_image_inspection::decode_ui_image_v2(&image, 8)
            })
            .unwrap()
    );
    let normal = crate::static_glb::decode(&mesh).unwrap();
    let actual = owner
        .with_resource(&reference(), || crate::static_glb::decode(&mesh))
        .unwrap();
    assert_eq!(normal.images, actual.images);
    assert_eq!(
        bytemuck::cast_slice::<_, u8>(&normal.parts[0].vertices),
        bytemuck::cast_slice::<_, u8>(&actual.parts[0].vertices)
    );
    let obj = "v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3";
    let normal = crate::projection::mesh::parse_obj_mesh(obj).unwrap();
    let actual = owner
        .with_resource(&reference(), || crate::projection::mesh::parse_obj_mesh(obj))
        .unwrap();
    assert_eq!(
        bytemuck::cast_slice::<_, u8>(&normal),
        bytemuck::cast_slice::<_, u8>(&actual)
    );
    let path = std::path::Path::new("a.png");
    let normal = ai_game_rendering::content::image::decode_sprite_image(&image, path).unwrap();
    let actual = owner
        .with_resource(&reference(), || {
            ai_game_rendering::content::image::decode_sprite_image(&image, path)
        })
        .unwrap();
    assert_eq!(normal, actual);
    let report = owner.snapshot();
    assert!(report.complete);
    assert_eq!(report.records.len(), 7);
    assert!(
        report
            .records
            .iter()
            .all(|r| r.succeeded && !r.panicked && r.output_payload_bytes.unwrap() > 0)
    );
    let child = &report.records[3];
    let parent = &report.records[4];
    assert_eq!(
        (child.phase, child.nesting_depth),
        ("model-image-decode", 1)
    );
    assert_eq!((parent.phase, parent.nesting_depth), ("glb-decode", 0));
    assert!(parent.elapsed_ms >= child.elapsed_ms);
    assert_eq!(
        parent.output_payload_bytes,
        Some((3 * std::mem::size_of::<ai_game_rendering::draw_types::Vertex3D>() + 8) as u64)
    );
    let mut detached = owner.snapshot();
    detached.records[0].resource.id = "mutated".into();
    assert_eq!(owner.snapshot().records[0].resource.id, "r:a");
}
#[test]
fn decode_failures_preserve_original_error_and_unknown_partial_output() {
    let owner = Observer::default();
    let mut data = wave();
    data[44..48].copy_from_slice(&f32::NAN.to_le_bytes());
    let expected = crate::audio_inspection::inspect_audio(data.clone()).unwrap_err();
    let actual = owner
        .with_resource(&reference(), || {
            crate::audio_inspection::inspect_audio(data)
        })
        .unwrap_err();
    assert_eq!(expected, actual);
    let image = png();
    let expected = crate::model_image_inspection::decode_ui_image_v2(&image, 7).unwrap_err();
    let actual = owner
        .with_resource(&reference(), || {
            crate::model_image_inspection::decode_ui_image_v2(&image, 7)
        })
        .unwrap_err();
    assert_eq!(expected, actual);
    let expected = crate::static_glb::decode(b"bad").unwrap_err();
    let actual = owner
        .with_resource(&reference(), || crate::static_glb::decode(b"bad"))
        .unwrap_err();
    assert_eq!(expected, actual);
    let report = owner.snapshot();
    assert_eq!(report.records.len(), 3);
    assert!(report.records.iter().all(|r| !r.succeeded
        && !r.panicked
        && r.output_payload_bytes.is_none()
        && r.element_count.is_none()));
}
#[test]
fn count_and_metadata_limits_continue_authoritative_calls() {
    let owner = Observer::default();
    let mut calls = 0;
    owner.with_resource(&reference(), || {
        for _ in 0..300 {
            measure(
                "obj-decode",
                1,
                || {
                    calls += 1;
                    Ok(())
                },
                |_| (0, 0),
            )
            .unwrap();
        }
    });
    let report = owner.snapshot();
    assert_eq!(calls, 300);
    assert_eq!(report.records.len(), 256);
    assert_eq!(report.dropped_records, 44);
    assert!(!report.complete);
    assert!(serde_json::to_vec(&report).unwrap().len() <= MAX_BYTES);
    let owner = Observer::default();
    let oversized = Resource {
        id: "\"\\\n".repeat(4096),
        ..reference()
    };
    let mut calls = 0;
    owner
        .with_resource(&oversized, || {
            measure(
                "obj-decode",
                1,
                || {
                    calls += 1;
                    Ok(())
                },
                |_| (0, 0),
            )
        })
        .unwrap();
    owner
        .with_resource(&reference(), || {
            measure(
                "obj-decode",
                1,
                || {
                    calls += 1;
                    Ok(())
                },
                |_| (0, 0),
            )
        })
        .unwrap();
    let report = owner.snapshot();
    assert_eq!(calls, 2);
    assert!(report.records.is_empty());
    assert_eq!(report.dropped_records, 2);
}
#[test]
fn nested_reservations_bound_inflight_and_report_incomplete_snapshots() {
    fn recurse(owner: &Observer, remaining: usize, calls: &mut usize) -> Result<(), String> {
        measure(
            "glb-decode",
            1,
            || {
                *calls += 1;
                let report = owner.snapshot();
                assert!(!report.complete);
                assert!(report.in_flight_records <= 256);
                if remaining > 0 {
                    recurse(owner, remaining - 1, calls)?;
                }
                Ok(())
            },
            |_| (0, 0),
        )
    }
    let owner = Observer::default();
    let mut calls = 0;
    owner
        .with_resource(&reference(), || recurse(&owner, 279, &mut calls))
        .unwrap();
    let report = owner.snapshot();
    assert_eq!(calls, 280);
    assert_eq!(report.records.len(), 256);
    assert_eq!(report.dropped_records, 24);
    assert_eq!(report.in_flight_records, 0);
    assert!(serde_json::to_vec(&report).unwrap().len() <= MAX_BYTES);
}
#[test]
fn unwind_restores_scope_and_marks_unknown_output() {
    let owner = Observer::default();
    let panicked = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        owner.with_resource(&reference(), || {
            measure::<()>("audio-decode", 1, || panic!("decoder sentinel"), |_| (0, 0))
        })
    }));
    assert!(panicked.is_err());
    measure(
        "audio-decode",
        1,
        || Ok(()),
        |_| panic!("No scope means no observation summarization"),
    )
    .unwrap();
    let report = owner.snapshot();
    assert_eq!(report.records.len(), 1);
    assert!(report.records[0].panicked);
    assert!(!report.records[0].succeeded);
    assert_eq!(report.in_flight_records, 0);
    assert!(report.records[0].output_payload_bytes.is_none());
}
#[test]
fn scopes_do_not_leak_to_child_threads_or_replace_other_owners() {
    let first = Observer::default();
    let second = Observer::default();
    first.with_resource(&reference(), || {
        std::thread::spawn(|| {
            measure(
                "audio-decode",
                1,
                || Ok(()),
                |_| panic!("parent scope crossed thread"),
            )
        })
        .join()
        .unwrap()
        .unwrap();
        second
            .with_resource(&reference(), || {
                measure("audio-decode", 1, || Ok(()), |_| (0, 0))
            })
            .unwrap();
        measure("obj-decode", 1, || Ok(()), |_| (0, 0)).unwrap();
    });
    assert_eq!(first.snapshot().records.len(), 1);
    assert_eq!(first.snapshot().records[0].phase, "obj-decode");
    assert_eq!(second.snapshot().records.len(), 1);
    assert_eq!(second.snapshot().records[0].phase, "audio-decode");
}
#[test]
fn actual_model_cache_hit_does_not_repeat_decode_observation() {
    let bytes = glb();
    let hash = format!("{:x}", Sha256::digest(&bytes));
    let source = Resource {
        sha256: hash.clone(),
        ..reference()
    };
    let owner = Observer::default();
    let mut cache = ai_game_resources::model_cache::ModelCache::<
        ai_game_rendering::content::static_glb::StaticModel,
    >::default();
    let first = owner
        .with_resource(&source, || cache.model(&bytes, &hash))
        .unwrap();
    let cold = owner.snapshot();
    assert_eq!(cold.records.len(), 2);
    let second = owner
        .with_resource(&source, || cache.model(&bytes, &hash))
        .unwrap();
    assert!(std::sync::Arc::ptr_eq(&first, &second));
    assert_eq!(cache.decodes, 1);
    assert_eq!(cache.hits, 1);
    assert_eq!(
        serde_json::to_value(owner.snapshot()).unwrap(),
        serde_json::to_value(cold).unwrap()
    );
}

#[test]
fn byte_budget_saturates_before_row_limit_and_error_allocation_is_preserved() {
    let owner = Observer::default();
    let source = Resource {
        path: "\"\\".repeat(400),
        ..reference()
    };
    let mut calls = 0;
    owner.with_resource(&source, || {
        for _ in 0..120 {
            measure(
                "obj-decode",
                1,
                || {
                    calls += 1;
                    Ok(())
                },
                |_| (0, 0),
            )
            .unwrap();
        }
    });
    let report = owner.snapshot();
    assert_eq!(calls, 120);
    assert!(!report.records.is_empty());
    assert!(report.records.len() < 120);
    assert_eq!(report.dropped_records, 120 - report.records.len() as u64);
    assert!(serde_json::to_vec(&report).unwrap().len() <= MAX_BYTES);
    let owner = Observer::default();
    let error = String::from("ORIGINAL_DECODER_ERROR: exact allocation");
    let pointer = error.as_ptr();
    let actual = owner
        .with_resource(&reference(), || {
            measure::<()>("obj-decode", 1, || Err(error), |_| (0, 0))
        })
        .unwrap_err();
    assert_eq!(actual.as_ptr(), pointer);
    assert_eq!(
        owner.snapshot().records[0].error_code.as_deref(),
        Some("ORIGINAL_DECODER_ERROR")
    );
}
