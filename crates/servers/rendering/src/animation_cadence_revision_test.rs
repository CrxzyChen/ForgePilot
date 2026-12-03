use super::*;
use crate::{
    animation_draw::AnimationDraw,
    visual::draw::{MeshDraw, RenderItem},
};
use serde_json::json;
use std::sync::Arc;

fn mesh(part: &str) -> Arc<MeshDraw> {
    Arc::new(MeshDraw {
        stream_cell: None,
        terrain: None,
        sprite_surface: None,
        lod_coverage: 0,
        lod_mesh_keys: vec![],
        variant_meshes: vec![],
        semantic_id: None,
        material: None,
        texture_expected_hash: None,
        expected_hash: None,
        animation: Some(AnimationDraw {
            binding: json!({"schemaVersion":"1.9.0","sourcePath":"animations/neutral.animation.json","sourceHash":"0".repeat(64),"skinId":"skin:neutral",
                "state":{"schemaVersion":"1.0.0","instanceId":"animation-instance:neutral","animationId":"animation:neutral",
                "clipId":"clip:idle","simulationTicksPerSecond":60,"anchorTick":0,"positionTick":0,"speed":{"numerator":1,"denominator":1},"playing":true,"loop":true}}).into(),
            root_motion: None,
            constraints: None,
            morph: None,
            lod: None,
            bone_lod: None,
            mesh_id: "mesh:neutral".into(),
            mesh_hash: "1".repeat(64),
            tick: 10,
        }),
        gpu: bytemuck::Zeroable::zeroed(),
        project_path: Some("模型/quote\"\\part.glb".into()),
        cache_key: part.into(),
        texture_project_path: None,
        texture_cache_key: None,
    })
}
#[test]
fn exact_revision_identity_order_budget_and_failure_fence() {
    let root = Path::new("content/模型");
    let a = mesh("part:a");
    let mut b = mesh("part:b");
    Arc::make_mut(&mut b).project_path = None;
    let items = vec![RenderItem::Mesh3D(a.clone()), RenderItem::Mesh3D(b.clone())];
    let input = a.animation.as_ref().unwrap();
    // Frozen old encoding is an oracle only; production no longer materializes these trees.
    let control = serde_json::to_string(&json!([
        input.binding["sourcePath"],
        input.binding["sourceHash"],
        input.binding["state"]
    ]))
    .unwrap();
    let parts: BTreeMap<_, _> = [a.clone(), b.clone()]
        .into_iter()
        .map(|draw| {
            let input = draw.animation.as_ref().unwrap();
            (
                draw.cache_key.clone(),
                json!([
                    draw.project_path,
                    input.mesh_id,
                    input.mesh_hash,
                    input.binding["skinId"]
                ]),
            )
        })
        .collect();
    let reference = serde_json::to_string(&json!([root, control, parts])).unwrap();
    let mut c = Cadence::default();
    c.begin_draws(&items, root, [0.; 4]).unwrap();
    let id = "animation-instance:neutral";
    assert_eq!(c.pending.as_ref().unwrap().rows[id].revision, reference);
    c.commit().unwrap();
    c.begin_draws(&[items[1].clone(), items[0].clone()], root, [0.; 4])
        .unwrap();
    assert!(!c.decision(id).unwrap().refresh);
    c.commit().unwrap();
    Arc::make_mut(&mut b).animation.as_mut().unwrap().mesh_hash = "2".repeat(64);
    c.begin_draws(
        &[RenderItem::Mesh3D(a.clone()), RenderItem::Mesh3D(b.clone())],
        root,
        [0.; 4],
    )
    .unwrap();
    assert!(c.decision(id).unwrap().refresh);
    c.abort();
    c.begin_draws(&items, root, [0.; 4]).unwrap();
    assert!(
        c.begin_draws(&[items[0].clone(), items[0].clone()], root, [0.; 4])
            .is_err()
    );
    assert!(c.commit().is_err());
    Arc::make_mut(&mut b).animation.as_mut().unwrap().tick += 1;
    assert!(
        c.begin_draws(&[items[0].clone(), RenderItem::Mesh3D(b)], root, [0.; 4])
            .is_err()
    );
    assert!(c.commit().is_err());
    let mut huge = mesh("part:large");
    Arc::make_mut(&mut huge).project_path = Some("a".repeat(32769));
    assert!(
        c.begin_draws(&[RenderItem::Mesh3D(huge)], root, [0.; 4])
            .is_err()
    );
    assert!(c.commit().is_err());
    c.clear();
    assert_eq!(c.resident_actors(), 0);
}

#[test]
fn fast_clock_refreshes_all_parts_and_invalid_speed_cannot_commit() {
    let root = Path::new("content/neutral");
    let mut c = Cadence::default();
    for frame in 0..9 {
        let items = ["part:a", "part:b"].map(|id| {
            let mut draw = mesh(id);
            let input = Arc::make_mut(&mut draw).animation.as_mut().unwrap();
            input.tick = 10 + frame;
            let mut wire = (*input.binding).clone();
            wire["state"]["speed"] = json!({"numerator":313,"denominator":100});
            input.binding = wire.into();
            RenderItem::Mesh3D(draw)
        });
        c.begin_draws(&items, root, [0., 0., 24., 1.]).unwrap();
        let d = c.decision("animation-instance:neutral").unwrap();
        assert_eq!(d.cadence, 1);
        assert!(d.refresh);
        assert_eq!(d.sampled_tick, 10 + frame);
        if frame == 2 {
            c.abort();
            c.begin_draws(&items, root, [0., 0., 24., 1.]).unwrap();
            assert!(c.decision("animation-instance:neutral").unwrap().refresh);
        }
        c.commit().unwrap();
    }
    assert_eq!(c.work.actor_refreshes, 9);
    assert_eq!(c.resident_actors(), 1);
    for speed in [
        json!({"numerator":1,"denominator":0}),
        json!({"numerator":16001,"denominator":1000}),
    ] {
        let mut draw = mesh("part:a");
        let input = Arc::make_mut(&mut draw).animation.as_mut().unwrap();
        input.tick = 19;
        let mut wire = (*input.binding).clone();
        wire["state"]["speed"] = speed;
        input.binding = wire.into();
        assert!(
            c.begin_draws(&[RenderItem::Mesh3D(draw)], root, [0., 0., 24., 1.])
                .is_err()
        );
        assert!(c.commit().is_err());
    }
}

#[test]
fn playback_rate_policy_retains_normal_lod_and_rejects_invalid_candidate() {
    for (distance, rate, expected) in [
        (10., 1., 1),
        (24., 1., 2),
        (40., 1., 4),
        (40., 0.5, 4),
        (40., 0., 4),
        (40., 2., 2),
        (40., 2.01, 1),
        (24., 1.01, 1),
        (40., 16., 1),
    ] {
        assert_eq!(playback_cadence(distance, rate).unwrap(), expected);
    }
    for rate in [-1., f64::NAN, f64::INFINITY, 16.01] {
        let mut c = Cadence::default();
        let good = Input {
            actor: "animation-instance:neutral".into(),
            revision: "source".into(),
            distance: 24.,
            playback_rate: 1.,
            playing: true,
            tick: 0,
        };
        c.begin(0, &[good.clone()]).unwrap();
        let invalid = Input {
            playback_rate: rate,
            ..good
        };
        assert!(c.begin(0, &[invalid]).is_err());
        assert!(c.commit().is_err());
        assert_eq!(c.resident_actors(), 0);
    }
}
