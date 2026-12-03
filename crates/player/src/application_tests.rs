use crate::diagnostics::package::{observe_runtime, verify};
use crate::package::PlayerPackage;
use crate::projection::draw::RenderItem;
use crate::projection::snapshot::{
    color, glyph_rows, snapshot_camera, snapshot_primitives, snapshot_render_items,
    snapshot_scene3d,
};
use ai_game_rendering::inspection::backend::drawing::{
    GpuMesh3D, Scene3DUniform, painter_depth_state, sprite_uv_pixels, sprite_uv_region,
};

use rodio::{Decoder, Source};
#[test]
fn current_animated_snapshot_uses_validated_physical_artifact_hash() {
    let source = "a".repeat(64);
    let derived = "b".repeat(64);
    let mut snapshot = serde_json::json!({"tick": 4, "payload": {"drawables": [{
        "id": "mesh:actor", "primitive": "mesh3d",
        "asset": {"id": "resource:actor", "projectPath": "assets/actor.glb", "sourceHash": source},
        "animation": {"schemaVersion": "1.8.0"}
    }]}});
    let hash = |value: &serde_json::Value| {
        let items = crate::projection::snapshot::snapshot_render_items(value).unwrap();
        let crate::projection::draw::RenderItem::Mesh3D(mesh) = &items[0] else {
            panic!("Expected mesh")
        };
        mesh.animation.as_ref().unwrap().mesh_hash.clone()
    };
    assert_eq!(hash(&snapshot), source);
    snapshot["payload"]["drawables"][0]["asset"]["derivedHash"] = serde_json::json!(derived);
    assert_eq!(hash(&snapshot), derived);
    for invalid in [
        serde_json::Value::Null,
        serde_json::json!("invalid"),
        serde_json::json!("A".repeat(64)),
    ] {
        snapshot["payload"]["drawables"][0]["asset"]["derivedHash"] = invalid;
        assert!(crate::projection::snapshot::snapshot_render_items(&snapshot).is_err());
    }
    snapshot["payload"]["drawables"][0]["asset"]
        .as_object_mut()
        .unwrap()
        .remove("derivedHash");
    snapshot["payload"]["drawables"][0]["asset"]
        .as_object_mut()
        .unwrap()
        .remove("sourceHash");
    assert!(crate::projection::snapshot::snapshot_render_items(&snapshot).is_err());
    // Existing internal binding semantics are preserved; this is not historical SDK admission.
    snapshot["payload"]["drawables"][0]["animation"]["schemaVersion"] = serde_json::json!("1.3.0");
    snapshot["payload"]["drawables"][0]["asset"]["sourceHash"] = serde_json::json!(source);
    assert_eq!(hash(&snapshot), "");
}
#[test]
fn obj_geometry_budgets_and_finite_admission() {
    let points = "v 0 0 0\nv 1 0 0\nv 0 1 0\n";
    assert_eq!(
        crate::projection::mesh::parse_obj_mesh(&format!("{points}f -3 -2 -1"))
            .unwrap()
            .len(),
        3
    );
    for value in ["NaN", "inf", "1e100"] {
        assert!(
            crate::projection::mesh::parse_obj_mesh(&format!(
                "v {value} 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3"
            ))
            .is_err()
        );
    }
    assert!(
        crate::projection::mesh::parse_obj_mesh(&" ".repeat(8 * 1024 * 1024 + 1))
            .unwrap_err()
            .contains("source budget")
    );
    assert!(
        crate::projection::mesh::parse_obj_mesh(&"v 0 0 0\n".repeat(262_145))
            .unwrap_err()
            .contains("record budget")
    );
    assert!(
        crate::projection::mesh::parse_obj_mesh(&format!("{points}{}", "f 1 2 3\n".repeat(349_526)))
            .unwrap_err()
            .contains("vertex budget")
    );
    assert_eq!(
        crate::projection::mesh::parse_obj_mesh(&format!("{points}{}", "f 1 2 3\n".repeat(349_525)))
            .unwrap()
            .len(),
        1_048_575
    );
}
#[test]
fn fixed_clock_catches_up_without_dropping_elapsed_work() {
    let interval = super::TICK_INTERVAL;
    assert_eq!(super::due_fixed_ticks(interval / 2, interval, None), 0);
    assert_eq!(super::due_fixed_ticks(interval * 5, interval, None), 5);
    assert_eq!(super::due_fixed_ticks(interval * 20, interval, None), 8);
    assert_eq!(super::due_fixed_ticks(interval * 5, interval, Some(2)), 2);
    // A bounded batch consumes only its own time; remaining debt survives.
    assert_eq!(super::due_fixed_ticks(interval * 12, interval, None), 8);
    assert_eq!(super::due_fixed_ticks(interval * 4, interval, None), 4);
}
use crate::host::player_window_attributes;
use crate::legacy_scene_oracle::{scene_camera, scene_primitives};
use crate::*;

#[test]
fn affine_camera_snapshot_uses_full_inverse_and_rejects_invalid() {
    let matrix = [
        -2., 0., 0., 0., 1., 3., 0., 0., 0.5, 0.25, 4., 0., 5., -2., 8., 1.,
    ];
    let mut snapshot = json!({"payload":{"cameras":[{"space":"3d","primary":true,
            "worldMatrix":matrix,"transform3d":{"position":[999,999,999],"rotation":[0,0,0,1]},
            "verticalFovRadians":1.0,"near":0.1,"far":100.0}],"lights":[]}});
    let uniform = snapshot_scene3d(&snapshot, 800, 600).unwrap();
    assert_eq!(uniform.camera_position, [5., -2., 8., 1.]);
    let expected = glam::camera::rh::proj::directx::perspective(1.0, 800. / 600., 0.1, 100.)
        * affine_camera3d::from_value(&json!(matrix)).unwrap().0;
    assert_eq!(uniform.view_projection, expected.to_cols_array_2d());
    assert!(expected.determinant() > 0.);
    assert!(
        glam::camera::rh::proj::directx::perspective(1.0, 800. / 600., 0.1, 100.).determinant()
            < 0.
    );
    snapshot["payload"]["cameras"][0]["worldMatrix"] = json!([1, 2]);
    assert!(snapshot_scene3d(&snapshot, 800, 600).is_err());
}
#[test]
fn selected_orthographic_camera_maps_depth_and_retains_full_affine_view() {
    let matrix = [
        1., 0., 0., 0., 0.25, 2., 0., 0., 0., 0., 1., 0., 3., 4., 8., 1.,
    ];
    let mut snapshot = json!({"payload":{"cameras":[{"space":"3d","primary":true,"worldMatrix":matrix,
            "orthographicHeight":30,"near":0.1,"far":100}],"lights":[]}});
    let uniform = snapshot_scene3d(&snapshot, 1280, 720).unwrap();
    let projection = glam::camera::rh::proj::directx::orthographic(
        -30. * (1280. / 720.) / 2.,
        30. * (1280. / 720.) / 2.,
        -15.,
        15.,
        0.1,
        100.,
    );
    let expected = projection * affine_camera3d::from_value(&json!(matrix)).unwrap().0;
    assert_eq!(uniform.view_projection, expected.to_cols_array_2d());
    let near = projection * glam::Vec4::new(0., 0., -0.1, 1.);
    let far = projection * glam::Vec4::new(0., 0., -100., 1.);
    assert!(near.z.abs() < 1e-6);
    assert!((far.z - 1.).abs() < 1e-6);
    for height in [0., -1., 1e100] {
        snapshot["payload"]["cameras"][0]["orthographicHeight"] = json!(height);
        assert!(snapshot_scene3d(&snapshot, 1280, 720).is_err());
    }
}
#[test]
fn material_factor_layout_and_camera_uniform_match_shader_contract() {
    assert_eq!(std::mem::offset_of!(GpuMesh3D, material_factors), 136);
    assert_eq!(size_of::<GpuMesh3D>(), 148);
    assert_eq!(std::mem::offset_of!(Scene3DUniform, camera_position), 112);
    assert_eq!(size_of::<Scene3DUniform>(), 128);
    let snapshot = serde_json::json!({"payload":{"cameras":[{
        "space":"3d","primary":true,"transform3d":{"position":[2,3,4],"rotation":[0,0,0,1]}
    }]}});
    assert_eq!(
        snapshot_scene3d(&snapshot, 512, 512)
            .unwrap()
            .camera_position,
        [2.0, 3.0, 4.0, 1.0]
    );
}

#[test]
fn automated_windows_do_not_request_focus_but_interactive_games_do() {
    let automated = player_window_attributes("Smoke", true);
    assert!(!automated.active);
    assert!(
        automated.visible,
        "GPU capture must still render a real surface"
    );
    assert!(player_window_attributes("Game", false).active);
}

#[test]
fn implicit_light_is_white_and_explicit_light_color_is_preserved() {
    let empty = json!({"payload":{"cameras":[],"lights":[]}});
    assert_eq!(
        snapshot_scene3d(&empty, 800, 600).unwrap().light_color,
        [1.0; 4]
    );
    let explicit = json!({"payload":{"cameras":[],"lights":[{"color":[0.25,0.5,0.75,1.0]}]}});
    assert_eq!(
        snapshot_scene3d(&explicit, 800, 600).unwrap().light_color,
        [0.25, 0.5, 0.75, 1.0]
    );
}

#[test]
fn production_mp3_sound_effect_decodes_without_audio_device() {
    let hex = include_str!("../tests/fixtures/tone.mp3.hex")
        .split_whitespace()
        .collect::<String>();
    let bytes = (0..hex.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&hex[i..i + 2], 16).unwrap())
        .collect::<Vec<_>>();
    let decoder = Decoder::try_from(std::io::Cursor::new(bytes)).unwrap();
    assert_eq!(decoder.sample_rate(), 44_100);
    assert_eq!(decoder.channels(), 1);
    let samples = decoder.collect::<Vec<_>>();
    assert!(samples.len() >= 4_410);
    assert!(samples.iter().any(|sample| sample.abs() > 0.1));
}

#[test]
fn historical_player_packages_cannot_execute() {
    let value = json!({"schemaVersion":"1.0.0", "kind":"ai-game-studio/player-package",
          "project":{"id":"test:old", "name":"Old", "version":"1"},
          "scene":{"id":"test:scene", "space":"2d", "objects":[]},
          "runtime":{"tickRate":60,"manifest":{},"modules":[],"memoryBytes":67108864,"stackBytes":1048576}});
    let package: PlayerPackage = serde_json::from_value(value).unwrap();
    assert!(verify(&package, Path::new(".")).is_err());
    assert!(observe_runtime(&package, Path::new("."), None).is_err());
    assert!(package.runtime.native.is_none());
    assert!(bootstrap::native_program(&package).is_err());
}

#[test]
fn routes_native_game_ui_keys_through_authored_actions() {
    let bindings = [
        (KeyCode::KeyP, "KeyP", "toggle-pause"),
        (KeyCode::KeyH, "KeyH", "toggle-help"),
        (KeyCode::KeyO, "KeyO", "toggle-settings"),
        (KeyCode::KeyM, "KeyM", "toggle-mute"),
        (KeyCode::BracketLeft, "BracketLeft", "volume-down"),
        (KeyCode::BracketRight, "BracketRight", "volume-up"),
        (KeyCode::KeyQ, "KeyQ", "custom-ability"),
        (KeyCode::Digit2, "Digit2", "select-weapon"),
        (KeyCode::Escape, "Escape", "return-to-menu"),
    ];
    let package: PlayerPackage = serde_json::from_value(json!({
        "schemaVersion": "1.0.0",
        "kind": "ai-game-studio/player-package",
        "project": {"id":"test:keyboard", "name":"Keyboard", "version":"1"},
        "scene": {"space":"2d", "objects":[]},
        "runtime": {"tickRate":60, "manifest":{}, "modules":{},
            "memoryBytes":67_108_864, "stackBytes":1_048_576},
        "inputActions": bindings.iter().map(|(_, key, id)|
            json!({"id":id,"keys":[key]})).collect::<Vec<_>>()
    }))
    .expect("valid isolated keyboard package");
    let app = GameHost::new(package, PathBuf::new());
    for (key, _, action) in bindings {
        assert_eq!(
            app.action_for_key(&ai_game_platform_drivers::window::key_code(key))
                .as_deref(),
            Some(action),
            "{key:?}"
        );
    }
}

#[test]
fn mixed_equal_layer_rectangles_follow_semantic_ids() {
    let rectangle = |id: &str, x: f64| json!({"id":id,"space":"2d","primitive":"shape2d","visible":true,"layer":-2000,"size":[2,2],"transform2d":{"position":[x,0],"scale":[1,1]}});
    for drawables in [
        json!([rectangle("render:b", 2.), rectangle("render:a", 1.)]),
        json!([rectangle("render:a", 1.), rectangle("render:b", 2.)]),
    ] {
        let primitives = snapshot_primitives(&json!({"payload":{"drawables":drawables}}));
        assert_eq!(primitives.len(), 2);
        assert_eq!(primitives[0].position, [0., -1.]);
        assert_eq!(primitives[1].position, [1., -1.]);
    }
}

#[test]
fn mixed_camera_selection_ignores_primary_3d_for_2d_projection() {
    let two = json!({"space":"2d","primary":true,"orthographicHeight":18,"transform2d":{"position":[0,0]},"viewBasis2d":[1,0,0,1]});
    let three = json!({"space":"3d","primary":true,"transform3d":{"position":[0,0,10]}});
    for cameras in [json!([three, two]), json!([two, three])] {
        let camera = snapshot_camera(&json!({"payload":{"cameras":cameras}}), 1920, 1080);
        assert_eq!(camera.origin, [-16., -9.]);
        assert_eq!(camera.extent, [32., 18.]);
    }
    let camera = snapshot_camera(&json!({"payload":{"cameras":[three]}}), 1920, 1080);
    assert_eq!(camera.origin, [0., 0.]);
}

#[test]
fn painter_pipelines_match_depth_attachment_without_occluding_ui() {
    let state = painter_depth_state();
    assert_eq!(state.format, wgpu::TextureFormat::Depth32Float);
    assert_eq!(state.depth_write_enabled, Some(false));
    assert_eq!(state.depth_compare, Some(wgpu::CompareFunction::Always));
}

#[test]
fn atlas_regions_keep_both_normalized_and_pixel_coordinates() {
    let normalized = sprite_uv_region([0.25, 0.5, 0.25, 0.5], [128, 256]);
    let pixels = sprite_uv_region([32.0, 128.0, 32.0, 128.0], [128, 256]);
    for (actual, expected) in normalized.into_iter().zip(pixels) {
        assert!((actual - expected).abs() < f32::EPSILON);
    }
}
#[test]
fn explicit_sprite_pixels_do_not_infer_normalized_one_pixel_and_reject_bad_bounds() {
    assert_eq!(
        sprite_uv_pixels([0., 0., 1., 1.], [64, 64]).unwrap(),
        [0., 0., 1. / 64., 1. / 64.]
    );
    assert_eq!(
        sprite_uv_pixels([1., 1., 1., 1.], [64, 64]).unwrap(),
        [1. / 64.; 4]
    );
    for region in [
        [0., 0., 0., 1.],
        [-1., 0., 1., 1.],
        [63., 0., 2., 1.],
        [0.5, 0., 1., 1.],
        [0., 0., 1., f32::INFINITY],
    ] {
        assert!(sprite_uv_pixels(region, [64, 64]).is_err());
    }
    assert!(sprite_uv_pixels([0., 0., 1., 1.], [0, 64]).is_err());
    assert!(sprite_uv_pixels([0., 0., 1., 1.], [8192, 64]).is_err());
}
#[test]
fn sprite_full_affine_overrides_conflicting_trs_without_gpu_handle_or_decomposition() {
    let snapshot = json!({"payload":{"drawables":[{"id":"render:sprite","objectId":"fixture:sprite","primitive":"sprite2d","space":"2d","visible":true,"layer":0,
            "transform2d":{"position":[999,999],"rotation":180,"scale":[50,70],"matrix":[-1,0.25,0.5,2,10,20]},
            "size":[2,3],"atlasRegionUnits":"pixels","atlasRegion":[0,0,1,1],"asset":{"id":"image:atlas","kind":"image","projectPath":"atlas.png"}}]}});
    let items = snapshot_render_items(&snapshot).unwrap();
    let RenderItem::Sprite(sprite) = &items[0] else {
        panic!("missing sprite");
    };
    assert_eq!(sprite.gpu.position, [10., 20.]);
    assert_eq!(sprite.gpu.size, [2., 3.]);
    assert_eq!(sprite.gpu.rotation, 0.);
    assert_eq!(sprite.affine_basis, Some([-1., 0.25, 0.5, 2.]));
    assert!(sprite.atlas_pixels);
    let mut bad = snapshot.clone();
    bad["payload"]["drawables"][0]["transform2d"]["matrix"] = json!([1, 0, 0, 1, 1e100, 0]);
    assert!(snapshot_render_items(&bad).is_err());
}

#[test]
fn audio_controls_render_percent_and_brackets_without_fallback() {
    let expected = [
        ('%', [24, 25, 2, 4, 8, 19, 3]),
        ('[', [14, 8, 8, 8, 8, 8, 14]),
        (']', [14, 2, 2, 2, 2, 2, 14]),
    ];
    for (character, rows) in expected {
        assert_eq!(glyph_rows(character), rows, "missing glyph: {character}");
        assert_ne!(glyph_rows(character), glyph_rows('?'));
        assert!(rows.iter().all(|row| *row < 32));
    }
}

#[test]
fn projects_2d_components_without_game_specific_types() {
    let scene = json!({
      "space": "2d",
      "objects": [{
        "enabled": true,
        "components": [
          {"type":"core:transform2d","data":{"position":{"x":4,"y":5},"scale":{"x":1,"y":1}}},
          {"type":"render:shape2d","data":{"size":{"x":2,"y":3},"color":"#ff0000"}}
        ]
      }]
    });
    let primitives = scene_primitives(&scene);
    assert_eq!(primitives.len(), 1);
    assert!((primitives[0].size[0] - 2.0).abs() < f32::EPSILON);
    assert!((primitives[0].size[1] - 3.0).abs() < f32::EPSILON);
}

#[test]
fn never_uses_the_legacy_isometric_fallback_for_3d() {
    let scene = json!({
      "space": "3d",
      "objects": [{
        "enabled": true,
        "components": [
          {"type":"core:transform3d","data":{"position":{"x":0,"y":0,"z":0},"scale":{"x":1,"y":1,"z":1}}},
          {"type":"render:mesh3d","data":{"primitive":"cube","material":""}},
          {"type":"render:material","data":{"color":"#00ff00","roughness":0.5}}
        ]
      }]
    });
    assert_eq!(scene_primitives(&scene).len(), 0);
}

#[test]
fn projects_text2d_as_builtin_bitmap_primitives() {
    let scene = json!({
      "space": "2d",
      "objects": [{
        "enabled": true,
        "components": [
          {"type":"core:transform2d","data":{"position":{"x":4,"y":5},"scale":{"x":1,"y":1}}},
          {"type":"render:text2d","data":{"text":"SCORE 1","fontSize":1,"color":"#ffffff","align":"left"}}
        ]
      }]
    });
    let primitives = scene_primitives(&scene);
    assert!(primitives.len() > 20);
    assert!(primitives.iter().all(|primitive| primitive.color[3] > 0.0));
}

#[test]
fn centers_the_default_2d_camera_and_preserves_viewport_aspect() {
    let scene = json!({
      "space": "2d",
      "objects": [{
        "components": [
          {"type":"core:transform2d","data":{"position":{"x":0,"y":0}}},
          {"type":"render:camera2d","data":{"zoom":1,"primary":true}}
        ]
      }]
    });
    let camera = scene_camera(&scene, 1280, 720);
    assert_eq!(camera.origin, [-16.0, -9.0]);
    assert_eq!(camera.extent, [32.0, 18.0]);

    let wide = scene_camera(&scene, 1920, 720);
    assert_eq!(wide.origin, [-24.0, -9.0]);
    assert_eq!(wide.extent, [48.0, 18.0]);
}

#[test]
fn applies_primary_camera_position_and_zoom() {
    let scene = json!({
      "space": "2d",
      "objects": [{
        "components": [
          {"type":"core:transform2d","data":{"position":{"x":4,"y":-2}}},
          {"type":"render:camera2d","data":{"zoom":2,"primary":true}}
        ]
      }]
    });
    let camera = scene_camera(&scene, 1280, 720);
    assert_eq!(camera.origin, [-4.0, -6.5]);
    assert_eq!(camera.extent, [16.0, 9.0]);
}

#[test]
fn projects_sprite_snapshot_with_pivot_tint_filter_and_atlas() {
    let snapshot = json!({
      "payload": {"drawables": [{
        "primitive": "sprite2d",
        "visible": true,
        "layer": 7,
        "transform2d": {
          "position": [4, 5],
          "rotation": 90,
          "scale": [2, 3]
        },
        "size": [6, 8],
        "pivot": [0.25, 0.75],
        "tint": [0.2, 0.4, 0.6, 0.8],
        "filter": "nearest",
        "atlasRegion": [8, 16, 32, 24],
        "asset": {
          "projectPath": "assets/generated/sprite.png",
          "sourceHash": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
        }
      }]}
    });
    let items = snapshot_render_items(&snapshot).unwrap();
    assert_eq!(items.len(), 1);
    let RenderItem::Sprite(sprite) = &items[0] else {
        panic!("expected Sprite2D render item");
    };
    assert_eq!(sprite.gpu.position, [4.0, 5.0]);
    assert_eq!(sprite.gpu.size, [12.0, 24.0]);
    assert_eq!(sprite.gpu.pivot, [0.25, 0.75]);
    assert_eq!(sprite.gpu.tint, [0.2, 0.4, 0.6, 0.8]);
    assert!((sprite.gpu.rotation - std::f32::consts::FRAC_PI_2).abs() < f32::EPSILON);
    assert_eq!(sprite.filter, wgpu::FilterMode::Nearest);
    assert_eq!(sprite.atlas_region, Some([8.0, 16.0, 32.0, 24.0]));
}

#[test]
fn resolves_topmost_ui_button_action_from_pointer_position() {
    let snapshot = json!({"payload":{"drawables":[
      {"space":"ui","visible":true,"layer":10000,"inputAction":"menu:start","transform2d":{"position":[640,360]},"size":[200,80],"pivot":[0.5,0.5]},
      {"space":"ui","visible":true,"layer":10001,"inputAction":"menu:confirm","transform2d":{"position":[640,360]},"size":[100,40],"pivot":[0.5,0.5]}
    ]}});
    assert_eq!(
        ai_game_interaction::legacy_snapshot::snapshot_ui_action(
            &snapshot,
            [640.0, 360.0],
            [1280, 720]
        ),
        Some("menu:confirm".to_owned())
    );
    assert_eq!(
        ai_game_interaction::legacy_snapshot::snapshot_ui_action(
            &snapshot,
            [20.0, 20.0],
            [1280, 720]
        ),
        None
    );
}
