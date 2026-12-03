//! Full affine camera semantics shared by window and offscreen snapshot rendering.
use glam::{DMat4, DVec3, Mat4, Vec3};
use serde::Deserialize;
use serde_json::Value;

pub fn from_value(value: &Value) -> Result<(Mat4, Vec3), String> {
    let m: [f64; 16] =
        <[f64; 16]>::deserialize(value).map_err(|_| "Invalid 3D camera world matrix")?;
    from_matrix(m)
}
pub fn from_matrix(m: [f64; 16]) -> Result<(Mat4, Vec3), String> {
    let reject = || "Invalid or GPU-unrepresentable affine 3D camera".to_owned();
    if m.iter().any(|v| !v.is_finite()) || m[3] != 0. || m[7] != 0. || m[11] != 0. || m[15] != 1. {
        return Err(reject());
    }
    let world = DMat4::from_cols_array(&m);
    let scale = DVec3::new(m[0], m[1], m[2]).length()
        * DVec3::new(m[4], m[5], m[6]).length()
        * DVec3::new(m[8], m[9], m[10]).length();
    if !scale.is_finite() || scale == 0. || world.determinant().abs() <= scale * 1e-12 {
        return Err(reject());
    }
    let view = world.inverse().as_mat4();
    if !view.is_finite() || !world.as_mat4().is_finite() {
        return Err(reject());
    }
    Ok((view, Vec3::new(m[12] as f32, m[13] as f32, m[14] as f32)))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn affine_camera_preserves_shear_reflection_and_rejects_invalid() {
        let m = [
            -2., 0., 0., 0., 1., 3., 0., 0., 0.5, 0.25, 4., 0., 5., -2., 8., 1.,
        ];
        let (view, eye) = from_matrix(m).unwrap();
        assert_eq!(eye, Vec3::new(5., -2., 8.));
        for point in [[0., 0., 0.], [2., 3., -1.], [-5., 1., 8.]] {
            let [x, y, z] = point;
            let world = Vec3::new(
                -2. * x + y + 0.5 * z + 5.,
                3. * y + 0.25 * z - 2.,
                4. * z + 8.,
            );
            assert!((view.transform_point3(world) - Vec3::from_array(point)).length() < 1e-5);
        }
        for (index, value) in [
            (0, 0.),
            (3, 0.5),
            (15, 0.),
            (0, f64::NAN),
            (12, 1e100),
            (0, 1e-100),
        ] {
            let mut bad = m;
            bad[index] = value;
            assert!(from_matrix(bad).is_err());
        }
        assert!(from_value(&serde_json::json!([1, 2])).is_err());
    }
}

#[cfg(test)]
mod gpu_tests {
    use super::*;
    use serde_json::json;
    #[test]
    #[ignore = "requires an actual GPU and explicit artifact directory"]
    fn affine_camera_gpu_preserves_projected_geometry() {
        let root =
            std::path::PathBuf::from(std::env::var("AIGAME_AFFINE_CAMERA_ARTIFACTS").unwrap());
        std::fs::create_dir_all(&root).unwrap();
        let world = DMat4::from_cols_array(&[
            -2., 0., 0., 0., 1., 3., 0., 0., 0.5, 0.25, 4., 0., 5., -2., 8., 1.,
        ]);
        let local = DMat4::from_translation(DVec3::new(0., 0., -5.));
        let mut snapshot = json!({"payload":{"cameras":[{"id":"fixture:camera","space":"3d","primary":true,
            "transform3d":{"position":[0,0,0],"rotation":[0,0,0,1],"scale":[1,1,1]},
            "verticalFovRadians":1.0,"near":0.1,"far":100.0}],
            "lights":[],"resources":[],"drawables":[{"id":"fixture:cube","objectId":"fixture:object",
                "space":"3d","primitive":"mesh3d","visible":true,"layer":0,
                "worldMatrix":local.to_cols_array(),"tint":[0.8,0.6,0.3,1.]}]}});
        let mut renderer = pollster::block_on(crate::Renderer::offscreen(256, 256)).unwrap();
        let mut masks = Vec::new();
        for name in ["reference", "affine"] {
            if name == "affine" {
                snapshot["payload"]["cameras"][0]["worldMatrix"] = json!(world.to_cols_array());
                snapshot["payload"]["drawables"][0]["worldMatrix"] =
                    json!((world * local).to_cols_array());
            }
            let path = root.join(format!("{name}.png"));
            let items = crate::visual::snapshot::snapshot_render_items(&snapshot).unwrap();
            renderer.clear_color = crate::visual::snapshot::snapshot_3d_clear(&snapshot);
            renderer
                .render(
                    &items,
                    crate::visual::snapshot::snapshot_camera(&snapshot, 256, 256),
                    crate::visual::snapshot::snapshot_scene3d(&snapshot, 256, 256).unwrap(),
                    &root,
                    Some(&path),
                )
                .unwrap();
            let image = image::open(path).unwrap().to_rgba8();
            let background = image.get_pixel(0, 0).0;
            let mask = image
                .pixels()
                .map(|p| {
                    (0..3)
                        .map(|i| i32::from(p[i]).abs_diff(i32::from(background[i])))
                        .sum::<u32>()
                        > 24
                })
                .collect::<Vec<_>>();
            assert!(mask.iter().filter(|v| **v).count() >= 400);
            masks.push(mask);
        }
        let union = masks[0]
            .iter()
            .zip(&masks[1])
            .filter(|(a, b)| **a || **b)
            .count();
        let intersection = masks[0]
            .iter()
            .zip(&masks[1])
            .filter(|(a, b)| **a && **b)
            .count();
        let iou = intersection as f64 / union as f64;
        std::fs::write(root.join("gpu-result.json"),serde_json::to_vec_pretty(&json!({
            "status":if iou>=0.995{"PASS"}else{"FAIL"},"intersection":intersection,"union":union,"iou":iou,
            "qualification":"NOT_RUN","scope":"actual Player offscreen GPU; no Studio or native loading claim"
        })).unwrap()).unwrap();
        assert!(iou >= 0.995, "mask IoU {iou}");
    }
}
