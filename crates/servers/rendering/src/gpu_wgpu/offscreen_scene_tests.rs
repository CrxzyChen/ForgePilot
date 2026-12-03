//! Ordinary offscreen completion, using the same neutral HDR resource and mesh
//! consumer as the specular GPU tests. No Tick, quota override or partial PNG.
use super::{OffscreenScene, Path, PathBuf, Renderer, snapshot_camera, tests};
use crate::gpu_wgpu::renderer::FrameOutcome;
use crate::visual::snapshot::{snapshot_render_items, snapshot_scene3d};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};

fn scene() -> Value {
    json!({"tick":0,"payload":{"resources":[],"drawables":[{
        "id":"neutral:receiver","space":"3d","primitive":"mesh3d","tint":[1,1,1,1],
        "transform3d":{"position":[0,0,0],"rotation":[0,0,0,1],"scale":[1,1,1]},
        "materialBinding":{"mode":"pbr","alpha":"opaque","cutoff":0.5,"metallic":1,
            "roughness":0.2,"doubleSided":true}}],
        "cameras":[{"id":"neutral:camera","space":"3d","primary":true,
            "transform3d":{"position":[0,0,7],"rotation":[0,0,0,1]},
            "near":0.1,"far":50,"verticalFovRadians":1,"clearColor":[0,0,0,1],
            "imaging":{"version":"native-camera-imaging/1","toneMapping":"linear","exposureEV":0}}],
        "lights":[{"id":"neutral:sun","kind":"directional","direction":[0,-1,0],
            "color":[1,1,1,1],"intensity":0,"ambientIntensity":0}]}})
}

fn attach_four(root: &Path, snapshot: &mut Value) {
    use crate::visual::reflection_probe_data as data;
    let rgba: Vec<u16> = [0x4400_u16, 0, 0, 0x3c00]
        .into_iter()
        .cycle()
        .take(data::HALF_VALUES_PER_PROBE)
        .collect();
    let probes: Vec<_> = (0..4)
        .map(|i| {
            json!({"id":format!("neutral:probe-{i}"),"capturePosition":[0,0,0],
            "boxMin":[-3,-3,-3],"boxMax":[3,3,3],"blendDistance":1,"intensity":1,"rgba16":rgba})
        })
        .collect();
    let raw = json!({"version":data::VERSION,"bakerVersion":data::BAKER_VERSION,
        "source":{"contributors":[],
            "lightingHash":crate::native_reflection_probes::lighting_signature(snapshot).unwrap(),
            "dependencies":[]},
        "resolution":64,"mipCount":7,"layout":"mip-face-row-rgba16","probes":probes});
    let resource = data::Resource::parse(&serde_json::to_vec(&raw).unwrap()).unwrap();
    let bytes = serde_json::to_vec(&resource).unwrap();
    let path = "neutral-four.reflection-probes.json";
    std::fs::write(root.join(path), &bytes).unwrap();
    let reference = json!({"id":"neutral:reflection","kind":"reflection-probes",
        "projectPath":path,"sourceHash":format!("{:x}",Sha256::digest(&bytes))});
    snapshot["payload"]["resources"] = json!([reference]);
    snapshot["payload"]["lights"][0]["reflectionProbes"] =
        json!({"version":"native-reflection-probes/1","resource":reference,"intensity":1});
}

fn open(snapshot: &Value, root: &Path) -> OffscreenScene {
    OffscreenScene::from_snapshot(
        snapshot,
        snapshot_render_items(snapshot).unwrap(),
        root,
        64,
        64,
        crate::quality::Tier::High,
    )
    .unwrap()
}

fn targets(scene: &OffscreenScene) -> Value {
    scene.renderer.scene_pipeline.quality_targets().unwrap()
}

fn work(scene: &OffscreenScene) -> Value {
    targets(scene)["effectCounters"]["localReflectionWork"].clone()
}

fn has_texture(observation: &Value, role: &str) -> bool {
    observation["effectTextures"]
        .as_array()
        .unwrap()
        .iter()
        .any(|row| row["role"] == role)
}

fn retire(scene: &mut OffscreenScene) -> Value {
    scene.renderer.release_presentation_resources();
    assert_eq!(scene.renderer.scene_pipeline.reflection_payload_bytes(), 0);
    assert_eq!(scene.renderer.scene.reflection_gpu_bytes, 0);
    assert_eq!(scene.renderer.scene.reflection_pending_bytes, 0);
    assert_eq!(
        scene
            .renderer
            .scene
            .owned_resource_gpu_payload_bytes()
            .unwrap(),
        0
    );
    let observation = targets(scene);
    assert!(!has_texture(&observation, "environment-specular"));
    assert!(!has_texture(&observation, "specular-pending"));
    // The device-owned disabled fallback is not a leaked scene atlas.
    assert!(has_texture(&observation, "specular-disabled"));
    observation
}

#[test]
#[ignore = "real GPU; AIGAME_OFFSCREEN_COMPLETION_EVIDENCE"]
fn four_local_probes_complete_across_upload_quota_without_partial_png() {
    let root = PathBuf::from(
        std::env::var_os("AIGAME_OFFSCREEN_COMPLETION_EVIDENCE")
            .expect("explicit offscreen completion evidence directory"),
    );
    std::fs::create_dir_all(&root).unwrap();
    let mut source = scene();
    attach_four(&root, &mut source);
    let frozen_source = source.clone();
    let quota = crate::static_mesh_gpu::upload::Budget::default();
    assert_eq!(quota.work, 16);
    assert_eq!(quota.bytes, 8 * 1024 * 1024);

    // Reproduce the replaced one-attempt behavior with the real ordinary
    // Renderer. Then obtain the fully prepared comparison using that owner.
    let mut reference = open(&source, &root);
    let reference_path = root.join("sufficiently-prepared.png");
    assert!(!reference_path.exists());
    let camera = snapshot_camera(&source, 64, 64);
    let view = snapshot_scene3d(&source, 64, 64).unwrap();
    let mut reference_turns = Vec::new();
    for attempt in 1..=16 {
        let before = work(&reference)["uploads"].as_u64().unwrap();
        let outcome = reference
            .renderer
            .render_with_publication(
                &reference.items,
                camera,
                view,
                &root,
                Some(&reference_path),
                true,
                |_| Ok(()),
            )
            .unwrap();
        let counters = work(&reference);
        let uploaded = counters["uploads"].as_u64().unwrap() - before;
        let remaining = reference.renderer.scene.resources.gpu.upload_quota().work;
        assert!(remaining <= quota.work);
        assert!(uploaded <= (quota.work - remaining) as u64);
        reference_turns.push(json!({"attempt":attempt,"outcome":format!("{outcome:?}"),
            "uploads":uploaded,"remainingWork":remaining,"counters":counters}));
        if attempt == 1 {
            assert_eq!(outcome, FrameOutcome::ResourcesPending);
            assert!(
                !reference_path.exists(),
                "a pending frame must not produce a PNG"
            );
            assert_eq!(
                remaining, 0,
                "the actual default work quota must be exhausted"
            );
            assert!(counters["quota_deferrals"].as_u64().unwrap() > 0);
            assert!(has_texture(&targets(&reference), "specular-pending"));
            assert!(!has_texture(&targets(&reference), "environment-specular"));
        }
        if outcome == FrameOutcome::Submitted {
            break;
        }
        assert_eq!(outcome, FrameOutcome::ResourcesPending);
        assert!(!reference_path.exists());
    }
    assert!(
        reference_path.exists(),
        "bounded reference preparation must complete"
    );
    assert!(reference_turns.len() >= 2);
    assert_eq!(work(&reference)["uploads"], 28);
    let expected = image::open(&reference_path).unwrap().to_rgba8();
    let center = expected.get_pixel(32, 32).0;
    assert!(
        center[0] > 220 && center[1] < 35 && center[2] < 35,
        "{center:?}"
    );
    let reference_retired = retire(&mut reference);
    drop(reference);

    // A fresh owner must finish the same request without the caller advancing
    // Tick, changing the camera, increasing quota or accepting partial output.
    let mut cold = open(&source, &root);
    let cold_path = root.join("bounded-cold.png");
    assert!(!cold_path.exists());
    cold.render(None, &cold_path).unwrap();
    let cold_completion = cold.completion.clone();
    let attempts = cold_completion["attempts"].as_u64().unwrap();
    assert!((2..=512).contains(&attempts));
    assert_eq!(cold_completion["pendingAttempts"], attempts - 1);
    assert!(cold.frame_view.is_some());
    assert_eq!(image::open(&cold_path).unwrap().to_rgba8(), expected);
    let cold_work = work(&cold);
    assert_eq!(cold_work["uploads"], 28);
    assert_eq!(cold_work["uploaded_bytes"], 4 * 262_128);
    assert_eq!(cold_work["publications"], 1);
    assert!(cold_work["quota_deferrals"].as_u64().unwrap() > 0);
    assert!(has_texture(&targets(&cold), "environment-specular"));
    assert!(!has_texture(&targets(&cold), "specular-pending"));
    let warm_path = root.join("warm.png");
    cold.render(None, &warm_path).unwrap();
    let warm_completion = cold.completion.clone();
    assert_eq!(warm_completion["attempts"], 1);
    assert_eq!(warm_completion["pendingAttempts"], 0);
    assert_eq!(image::open(&warm_path).unwrap().to_rgba8(), expected);
    assert_eq!(
        work(&cold),
        cold_work,
        "warm drawing must not repeat atlas preparation"
    );
    let cold_retired = retire(&mut cold);
    drop(cold);

    // A stale bake is a real validation failure, not a reason to retry or emit
    // the last good frame. The exact admitted file and its hash remain intact.
    let mut stale = source.clone();
    stale["payload"]["lights"][0]["intensity"] = json!(0.1);
    let mut invalid = open(&stale, &root);
    let error_path = root.join("stale-must-not-exist.png");
    let error = invalid.render(None, &error_path).unwrap_err();
    let invalid_completion = invalid.completion.clone();
    assert_eq!(invalid_completion["attempts"], 1);
    assert_eq!(invalid_completion["pendingAttempts"], 0);
    assert!(
        error.starts_with("REFLECTION_PROBE_LIGHTING_VERSION_MISMATCH"),
        "{error}"
    );
    assert!(!error_path.exists());
    assert!(invalid.frame_view.is_none());
    assert_eq!(work(&invalid)["allocations"], 0);
    assert_eq!(work(&invalid)["uploads"], 0);
    let invalid_retired = retire(&mut invalid);
    assert_eq!(source, frozen_source);

    std::fs::write(root.join("result.json"), serde_json::to_vec_pretty(&json!({
        "status":"PASS","sourceUnchanged":true,"defaultQuota":{"work":quota.work,"bytes":quota.bytes},
            "referenceTurns":reference_turns,"coldWork":cold_work,"center":center,
            "coldCompletion":cold_completion,"warmCompletion":warm_completion,
        "coldMatchesSufficientlyPrepared":true,"warmMatchesCold":true,
        "referenceRetired":reference_retired,"coldRetired":cold_retired,
            "invalidSource":{"error":error,"completion":invalid_completion,"pngWritten":false,"retired":invalid_retired},
        "scope":"Real GPU output and bounded resource preparation; not a window performance measurement."
    })).unwrap()).unwrap();
}
