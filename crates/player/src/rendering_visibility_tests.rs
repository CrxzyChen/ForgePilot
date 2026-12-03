//! Original integration test for the Rendering visibility field adapter.
use ai_game_rendering::visibility::*;
use glam::{Mat4, Vec3};
    #[test]
    fn auxiliary_visibility_uses_current_bounds_without_touching_cached_views() {
        let mut items = crate::projection::snapshot::snapshot_render_items(&serde_json::json!({"payload":{"drawables":[{
            "id":"render:auxiliary","space":"3d","primitive":"mesh3d","visible":true,"tint":[1,1,1,1],
            "transform3d":{"position":[0,0,0.5],"rotation":[0,0,0,1],"scale":[0.2,0.2,0.2]}
        }]}})).unwrap();
        let crate::projection::draw::RenderItem::Mesh3D(m) = &mut items[0] else {
            unreachable!()
        };
        let m = std::sync::Arc::make_mut(m);
        let cache = Cache::default();
        let main = Mat4::IDENTITY;
        let light = Mat4::from_translation(Vec3::new(4., 0., 0.));
        assert_eq!(cache.mesh(false, m, None, main, 0.).unwrap(), (true, false));
        assert_eq!(
            cache.mesh(true, m, None, light, 0.).unwrap(),
            (false, false)
        );
        assert!(!mesh_visible(m, None, light, 0.).unwrap());
        assert!(mesh_visible(m, None, main, 0.).unwrap());
        assert_eq!(cache.mesh(false, m, None, main, 0.).unwrap(), (true, true));
        assert_eq!(cache.mesh(true, m, None, light, 0.).unwrap(), (false, true));
        m.gpu.model = (Mat4::from_translation(Vec3::new(4., 0., 0.5))
            * Mat4::from_scale(Vec3::splat(0.2)))
        .to_cols_array_2d();
        assert!(!mesh_visible(m, None, main, 0.).unwrap());
        m.animation = Some(crate::animation_draw::AnimationDraw {
            binding:
                serde_json::json!({"schemaVersion":crate::native_controller_presentation::BINDING})
                    .into(),
            root_motion: None,
            constraints: None,
            morph: None,
            lod: None,
            bone_lod: None,
            mesh_id: "neutral".into(),
            mesh_hash: "neutral".into(),
            tick: 1,
        });
        assert!(
            mesh_visible(m, None, main, 0.).unwrap(),
            "unknown current pose remains visible"
        );
        m.animation = None;
        assert!(!mesh_visible(m, None, main, 0.).unwrap());
        assert_eq!(
            mesh_visible(m, None, main, f32::NAN).unwrap_err(),
            "RENDER_VISIBILITY_INVALID_BOUNDS_OR_MATRIX"
        );
    }
