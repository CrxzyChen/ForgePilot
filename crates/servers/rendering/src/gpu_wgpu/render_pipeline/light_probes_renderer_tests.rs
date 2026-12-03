//! Full Renderer checks: resource read/admission, normal mesh shader, real PNGs.
//! The separate sampler tests cover SH arithmetic and distance-moment edge cases.
use crate::visual::{
    light_probe_bake as bake, light_probe_data as data,
    snapshot::{snapshot_camera, snapshot_render_items, snapshot_scene3d},
};
use glam::{Mat4, Quat, Vec3};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};

fn root(name: &str) -> PathBuf {
    let root = PathBuf::from(std::env::var_os("AIGAME_LIGHT_PROBES_RENDERER_EVIDENCE").unwrap())
        .join(name);
    std::fs::create_dir_all(&root).unwrap();
    root
}
fn scene(eye: Vec3, target: Vec3) -> Value {
    let rotation = Quat::from_mat4(&Mat4::look_at_rh(eye, target, Vec3::Y).inverse()).to_array();
    json!({"payload":{"resources":[],"drawables":[],"cameras":[{"space":"3d","primary":true,
        "transform3d":{"position":eye.to_array(),"rotation":rotation},"near":0.1,"far":50,"verticalFovRadians":1.0}],
        "lights":[{"id":"neutral:sun","kind":"directional","direction":[0,-1,0],"color":[1,1,1,1],"intensity":0,"ambientIntensity":0.4}]}})
}
fn cube(id: &str, p: [f32; 3], s: [f32; 3], color: [f32; 3]) -> Value {
    json!({"id":id,"space":"3d","primitive":"mesh3d","tint":[color[0],color[1],color[2],1],
        "transform3d":{"position":p,"rotation":[0,0,0,1],"scale":s},
        "materialBinding":{"mode":"pbr","alpha":"opaque","cutoff":0.5,"metallic":0,"roughness":1,"doubleSided":true}})
}
fn render(
    r: &mut crate::Renderer,
    s: &Value,
    root: &Path,
    name: &str,
) -> Result<image::RgbaImage, String> {
    r.configure_scene_output(Some(s))?;
    let w = r.graphics.config.width;
    let h = r.graphics.config.height;
    let image = root.join(format!("{name}.png"));
    if !r.render(
        &snapshot_render_items(s)?,
        snapshot_camera(s, w, h),
        snapshot_scene3d(s, w, h)?,
        root,
        Some(&image),
    )? {
        return Err("TEST_UNEXPECTED_PENDING".into());
    }
    image::open(image)
        .map(|v| v.to_rgba8())
        .map_err(|e| e.to_string())
}
fn observe(r: &crate::Renderer) -> Value {
    crate::renderer_diagnostics::snapshot_with_frame_targets(r, &[], 1, 1, None).unwrap()
}
fn attach(
    root: &Path,
    name: &str,
    s: &Value,
    triangles: &[bake::Triangle],
    materials: &[bake::Material],
    grid: data::Grid,
    environment: [f32; 3],
) -> (Value, data::Resource) {
    let source = data::Source {
        contributors: s["payload"]["drawables"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|v| v["id"].as_str().unwrap().starts_with("room:"))
            .map(|v| data::Contributor {
                id: v["id"].as_str().unwrap().into(),
                signature: crate::native_light_probes::signature(v),
            })
            .collect(),
        lighting_hash: crate::native_light_probes::lighting_signature(s).unwrap(),
        dependencies: s["payload"]["resources"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|r| matches!(r["kind"].as_str(), Some("image" | "mesh")))
            .cloned()
            .collect(),
    };
    let sun = &s["payload"]["lights"][0];
    let direction = -Vec3::new(
        sun["direction"][0].as_f64().unwrap() as f32,
        sun["direction"][1].as_f64().unwrap() as f32,
        sun["direction"][2].as_f64().unwrap() as f32,
    )
    .normalize();
    let image = sun.get("environment").map(|env| {
        image::open(root.join(env["image"]["projectPath"].as_str().unwrap()))
            .unwrap()
            .to_rgba8()
    });
    let textures: Vec<_> = image
        .as_ref()
        .map(|image| {
            vec![bake::Texture {
                width: image.width(),
                height: image.height(),
                rgba: image.as_raw(),
            }]
        })
        .unwrap_or_default();
    let environment = if let Some(env) = sun.get("environment") {
        bake::Environment::LatLong {
            texture: bake::Sampler {
                texture: 0,
                wrap_u: bake::Wrap::Repeat,
                wrap_v: bake::Wrap::Clamp,
                filter: bake::Filter::Linear,
            },
            intensity: env["intensity"].as_f64().unwrap() as f32,
            tint: [1.; 3],
            rotation_radians: (env["rotationDegrees"].as_f64().unwrap() as f32).to_radians(),
        }
    } else {
        bake::Environment::Constant(environment)
    };
    let lighting = bake::Lighting {
        environment,
        directional: vec![bake::DirectionalLight {
            direction: direction.to_array(),
            color: [1.; 3],
            intensity: sun["intensity"].as_f64().unwrap() as f32,
        }],
        points: vec![],
    };
    let baked = bake::bake(
        &bake::BakeInput {
            triangles,
            materials,
            textures: &textures,
            lighting: &lighting,
            source: &source,
            grid,
            settings: Default::default(),
        },
        &|| false,
    )
    .unwrap();
    let bytes = serde_json::to_vec_pretty(&baked).unwrap();
    let path = format!("{name}.light-probes.json");
    std::fs::write(root.join(&path), &bytes).unwrap();
    let resource = json!({"id":"lighting:neutral","kind":"light-probes","projectPath":path,"sourceHash":format!("{:x}",Sha256::digest(&bytes))});
    let mut snapshot = s.clone();
    snapshot["payload"]["resources"]
        .as_array_mut()
        .unwrap()
        .push(resource.clone());
    snapshot["payload"]["lights"][0]["lightProbes"] =
        json!({"version":"native-light-probes/1","resource":resource,"intensity":1});
    (snapshot, baked)
}
fn wide_grid() -> data::Grid {
    data::Grid {
        origin: [-5.; 3],
        spacing: [10.; 3],
        counts: [2; 3],
    }
}
fn room_geometry() -> (Vec<Value>, Vec<bake::Triangle>, Vec<bake::Material>) {
    let mut rows = vec![];
    let mut triangles = vec![];
    let mut materials = vec![];
    let mut box_shape = |id: &str, p: [f32; 3], s: [f32; 3], color: [f32; 3]| {
        rows.push(cube(id, p, s, color));
        let material = materials.len();
        materials.push(bake::Material {
            base_color: [color[0], color[1], color[2], 1.],
            double_sided: true,
            ..Default::default()
        });
        let points = [
            [-0.5, -0.5, -0.5],
            [0.5, -0.5, -0.5],
            [0.5, 0.5, -0.5],
            [-0.5, 0.5, -0.5],
            [-0.5, -0.5, 0.5],
            [0.5, -0.5, 0.5],
            [0.5, 0.5, 0.5],
            [-0.5, 0.5, 0.5],
        ]
        .map(|v| Vec3::from_array(p) + Vec3::from_array(v) * Vec3::from_array(s));
        for face in [
            [0, 3, 2, 1],
            [4, 5, 6, 7],
            [0, 4, 7, 3],
            [1, 2, 6, 5],
            [0, 1, 5, 4],
            [3, 7, 6, 2],
        ] {
            for indices in [[face[0], face[1], face[2]], [face[0], face[2], face[3]]] {
                let positions = indices.map(|i| points[i]);
                let normal = (positions[1] - positions[0])
                    .cross(positions[2] - positions[0])
                    .normalize()
                    .to_array();
                triangles.push(bake::Triangle {
                    positions: positions.map(|p| p.to_array()),
                    normals: [normal; 3],
                    uvs: [[0., 0.], [1., 0.], [1., 1.]],
                    material,
                });
            }
        }
    };
    box_shape("room:floor", [-0.5, -0.1, 0.], [6., 0.2, 5.], [0.5; 3]);
    box_shape("room:roof", [-1., 3.1, 0.], [2.2, 0.2, 4.2], [0.6; 3]);
    box_shape(
        "room:red-wall",
        [-2.1, 1.5, 0.],
        [0.2, 3., 4.2],
        [0.8, 0.04, 0.03],
    );
    for (id, z) in [("room:left", -2.1), ("room:right", 2.1)] {
        box_shape(id, [-1., 1.5, z], [2.2, 3., 0.2], [0.6; 3]);
    }
    for (id, z) in [("room:door-left", -1.325), ("room:door-right", 1.325)] {
        box_shape(id, [0.1, 1.5, z], [0.2, 3., 1.35], [0.6; 3]);
    }
    box_shape("room:lintel", [0.1, 2.6, 0.], [0.2, 1., 1.3], [0.6; 3]);
    (rows, triangles, materials)
}
fn pixel_at(s: &Value, image: &image::RgbaImage, p: [f32; 3]) -> [u8; 4] {
    let u = snapshot_scene3d(s, image.width(), image.height()).unwrap();
    let v = Mat4::from_cols_array_2d(&u.view_projection) * Vec3::from_array(p).extend(1.);
    let xy = v.truncate() / v.w;
    let x = ((xy.x * 0.5 + 0.5) * image.width() as f32) as u32;
    let y = ((0.5 - xy.y * 0.5) * image.height() as f32) as u32;
    image
        .get_pixel(x.min(image.width() - 1), y.min(image.height() - 1))
        .0
}

#[test]
#[ignore = "full Renderer: real baked room, moving mesh, source admission, warm reuse and retirement"]
fn renderer_baked_room_moves_receiver_and_reuses_static_uploads() {
    let root = root("room");
    let (rows, triangles, materials) = room_geometry();
    let mut s = scene(Vec3::new(4., 1.4, 0.), Vec3::new(-0.5, 0.9, 0.));
    s["payload"]["drawables"] = json!(rows);
    let receiver = s["payload"]["drawables"].as_array().unwrap().len();
    s["payload"]["drawables"].as_array_mut().unwrap().push(cube(
        "receiver:gray",
        [-1., 0.9, 0.],
        [0.6; 3],
        [0.65; 3],
    ));
    let (mut on, baked) = attach(
        &root,
        "room",
        &s,
        &triangles,
        &materials,
        data::Grid {
            origin: [-1.75, 0.5, -1.5],
            spacing: [0.75, 0.9, 0.75],
            counts: [5, 3, 5],
        },
        [0.4; 3],
    );
    let mut r = pollster::block_on(crate::Renderer::offscreen(192, 144)).unwrap();
    let mut baseline = pollster::block_on(crate::Renderer::offscreen(192, 144)).unwrap();
    let mut results = vec![];
    let mut first = None;
    for (i, x) in [-1., -0.05, 0.8, 1.0, -1.].into_iter().enumerate() {
        let position = [x, 0.9, 0.];
        s["payload"]["drawables"][receiver]["transform3d"]["position"] = json!(position);
        on["payload"]["drawables"][receiver]["transform3d"]["position"] = json!(position);
        let off = render(&mut baseline, &s, &root, &format!("{i}-off")).unwrap();
        let image = render(&mut r, &on, &root, &format!("{i}-on")).unwrap();
        let different = off
            .pixels()
            .zip(image.pixels())
            .filter(|(a, b)| a != b)
            .count();
        assert!(different > 30);
        let dark = pixel_at(&on, &image, position);
        let old = pixel_at(&s, &off, position);
        if i == 0 {
            assert!(
                (dark[0] as u16 + dark[1] as u16 + dark[2] as u16)
                    < (old[0] as u16 + old[1] as u16 + old[2] as u16),
                "gray receiver {old:?}->{dark:?}"
            );
            first = Some(image.clone());
        }
        if i == 4 {
            assert_eq!(
                first.as_ref().unwrap(),
                &image,
                "same camera and receiver position must return identical pixels"
            );
        }
        results.push(json!({"position":position,"offReceiverPixel":old,"probeReceiverPixel":dark,"changedPixels":different}));
    }
    let warm = observe(&r);
    assert_eq!(warm["lightProbes"]["work"]["uploads"], 1);
    assert_eq!(warm["lightProbes"]["work"]["allocations"], 1);
    assert_eq!(
        r.scene_pipeline.light_probe_payload_bytes(),
        baked.gpu_bytes().unwrap() as u64
    );
    assert_eq!(
        render(&mut r, &on, &root, "warm-repeat").unwrap(),
        first.unwrap()
    );
    r.resize(winit::dpi::PhysicalSize::new(256, 144));
    render(&mut r, &on, &root, "resized").unwrap();
    assert_eq!(observe(&r)["lightProbes"]["work"]["uploads"], 1);
    r.resize(winit::dpi::PhysicalSize::new(192, 144));
    let removed = render(&mut r, &s, &root, "removed").unwrap();
    assert_eq!(
        removed,
        render(&mut baseline, &s, &root, "off-repeat").unwrap()
    );
    assert_eq!(r.scene_pipeline.light_probe_payload_bytes(), 0);
    render(&mut r, &on, &root, "reentry").unwrap();
    assert_eq!(observe(&r)["lightProbes"]["work"]["uploads"], 2);
    r.release_presentation_resources();
    assert_eq!(r.scene.owned_resource_gpu_payload_bytes().unwrap(), 0);
    assert_eq!(r.scene_pipeline.light_probe_payload_bytes(), 0);
    let retired = observe(&r);
    assert_eq!(retired["effectBufferPayloadBytes"], 736);
    std::fs::write(root.join("result.json"),serde_json::to_vec_pretty(&json!({"positions":results,"warm":warm,"retired":retired,"scope":"Full ordinary Renderer mesh shader and file read with actual room bake; fixed camera, dynamic receiver, resize/remove/reentry/retire; no frame-rate qualification"})).unwrap()).unwrap();
}

#[test]
#[ignore = "full Renderer: direct-only equality, environment specular and no duplicate probe/screen diffuse"]
fn renderer_probe_diffuse_does_not_double_environment_or_direct_light() {
    let root = root("energy");
    // Same world bounds [-5,5]; keep the original fully covered receiver
    // premise when half-cell geometric boundary blending is enabled.
    let core_grid = || data::Grid {
        origin: [-5.; 3],
        spacing: [5.; 3],
        counts: [3; 3],
    };
    let mut r = pollster::block_on(crate::Renderer::offscreen(128, 128)).unwrap();
    let mut direct = scene(Vec3::new(0., 0., 5.), Vec3::ZERO);
    direct["payload"]["lights"][0]["direction"] = json!([0, 0, -1]);
    direct["payload"]["lights"][0]["intensity"] = json!(1);
    direct["payload"]["lights"][0]["ambientIntensity"] = json!(0);
    direct["payload"]["drawables"] = json!([cube("receiver:gray", [0.; 3], [2.; 3], [0.6; 3])]);
    let (on, _) = attach(&root, "direct", &direct, &[], &[], core_grid(), [0.; 3]);
    let off = render(&mut r, &direct, &root, "direct-off").unwrap();
    assert_eq!(off, render(&mut r, &on, &root, "direct-on").unwrap());
    let mut metal = direct.clone();
    metal["payload"]["lights"][0]["intensity"] = json!(0);
    let path = root.join("sky.png");
    image::RgbaImage::from_fn(128, 64, |x, _| {
        image::Rgba(if x < 64 {
            [235, 85, 40, 255]
        } else {
            [40, 110, 235, 255]
        })
    })
    .save(&path)
    .unwrap();
    let reference = json!({"id":"image:sky","kind":"image","projectPath":"sky.png","sourceHash":format!("{:x}",Sha256::digest(std::fs::read(path).unwrap()))});
    metal["payload"]["resources"] = json!([reference]);
    metal["payload"]["lights"][0]["environment"] = json!({"version":"native-environment/1","image":reference,"intensity":1,"rotationDegrees":0,"tint":[1,1,1]});
    metal["payload"]["drawables"][0]["materialBinding"]["metallic"] = json!(1);
    metal["payload"]["drawables"][0]["materialBinding"]["roughness"] = json!(0.15);
    let (metal_on, _) = attach(&root, "metal", &metal, &[], &[], core_grid(), [0.; 3]);
    let off = render(&mut r, &metal, &root, "metal-off").unwrap();
    assert_eq!(
        off,
        render(&mut r, &metal_on, &root, "metal-probe").unwrap(),
        "probe must not replace or duplicate environment specular"
    );
    let mut legacy = metal.clone();
    legacy["payload"]["drawables"][0]
        .as_object_mut()
        .unwrap()
        .remove("materialBinding");
    let (mut covered, _) = attach(
        &root,
        "black-diffuse",
        &legacy,
        &[],
        &[],
        core_grid(),
        [0.; 3],
    );
    // The same actual environment bake at zero authored diffuse intensity must
    // replace covered IBL rather than add it. Specular was checked separately.
    covered["payload"]["lights"][0]["lightProbes"]["intensity"] = json!(0);
    let lit = render(&mut r, &legacy, &root, "legacy-environment").unwrap();
    let black = render(&mut r, &covered, &root, "legacy-covered-black").unwrap();
    let center = black.get_pixel(64, 64).0;
    assert!(
        center[0] < 3 && center[1] < 3 && center[2] < 3,
        "covered black must not add original IBL {center:?}"
    );
    assert_ne!(lit, black);
    covered["payload"]["cameras"][0]["spatialLighting"] = json!({"version":"native-spatial-lighting/1","radius":2,"occlusionStrength":0.8,"indirectStrength":0.8});
    assert_eq!(
        black,
        render(&mut r, &covered, &root, "legacy-covered-spatial").unwrap(),
        "covered probe diffuse replaces screen-space indirect"
    );
    r.release_presentation_resources();
    assert_eq!(r.scene.owned_resource_gpu_payload_bytes().unwrap(), 0);
    std::fs::write(root.join("result.json"),serde_json::to_vec_pretty(&json!({"directOnlyPixelsEqual":true,"metalSpecularPixelsEqual":true,"coveredDiffuseCenter":center,"coveredScreenIndirectPixelsEqual":true,"retired":observe(&r)})).unwrap()).unwrap();
}

#[test]
#[ignore = "full Renderer: pending probe allocation cannot share its reserved budget with new instances"]
fn renderer_probe_reservation_precedes_instance_growth_and_retires_failures() {
    let root = root("budget");
    let mut small = scene(Vec3::new(0., 0., 5.), Vec3::ZERO);
    small["payload"]["drawables"] =
        json!([cube("receiver:first", [-0.6, 0., 0.], [0.8; 3], [0.6; 3])]);
    let mut large = small.clone();
    large["payload"]["drawables"]
        .as_array_mut()
        .unwrap()
        .push(cube("receiver:second", [0.6, 0., 0.], [0.8; 3], [0.6; 3]));
    let mut calibration = pollster::block_on(crate::Renderer::offscreen(64, 64)).unwrap();
    render(&mut calibration, &small, &root, "calibrate-small").unwrap();
    let existing = calibration
        .scene
        .owned_resource_gpu_payload_bytes()
        .unwrap();
    render(&mut calibration, &large, &root, "calibrate-large").unwrap();
    let grown = calibration
        .scene
        .owned_resource_gpu_payload_bytes()
        .unwrap();
    assert!(grown > existing);
    let (on, data) = attach(&root, "budget", &large, &[], &[], wide_grid(), [0.4; 3]);
    let candidate = data.gpu_bytes().unwrap() as u64;
    let budget = existing + candidate + (grown - existing) / 2;
    assert!(existing + candidate <= budget && budget < grown + candidate);
    let mut r = pollster::block_on(crate::Renderer::offscreen(64, 64)).unwrap();
    render(&mut r, &small, &root, "before-admission").unwrap();
    assert_eq!(
        r.scene.owned_resource_gpu_payload_bytes().unwrap(),
        existing
    );
    r.scene.resources.gpu.static_mesh_budget = budget;
    let error = render(&mut r, &on, &root, "must-not-publish").unwrap_err();
    assert_eq!(error, "STATIC_RESOURCE_GPU_BUDGET_EXCEEDED");
    assert_eq!(
        r.scene_pipeline.light_probe_payload_bytes(),
        0,
        "candidate must not install after another owner consumes its allowance"
    );
    assert!(r.scene.owned_resource_gpu_payload_bytes().unwrap() <= budget);
    let failed = observe(&r);
    r.release_presentation_resources();
    assert_eq!(r.scene.owned_resource_gpu_payload_bytes().unwrap(), 0);
    r.scene.resources.gpu.static_mesh_budget = crate::static_mesh_gpu::STATIC_MESH_GPU_BUDGET;
    render(&mut r, &on, &root, "valid-reentry").unwrap();
    assert_eq!(r.scene_pipeline.light_probe_payload_bytes(), candidate);
    let accepted = observe(&r);
    assert_eq!(
        accepted["ownedResourcePayloadBytes"],
        r.scene.owned_resource_gpu_payload_bytes().unwrap()
    );
    let target = accepted["frameTargetPayloadBytes"].as_u64().unwrap();
    let owned = accepted["ownedResourcePayloadBytes"].as_u64().unwrap();
    assert_eq!(
        accepted["observedResourceAndTargetPayloadBytes"]
            .as_u64()
            .unwrap(),
        owned + target + 736,
        "active probe is counted once; device fallback is separate"
    );
    r.release_presentation_resources();
    assert_eq!(r.scene.owned_resource_gpu_payload_bytes().unwrap(), 0);
    std::fs::write(root.join("result.json"),serde_json::to_vec_pretty(&json!({"existing":existing,"withAdditionalInstance":grown,"candidateProbe":candidate,"budget":budget,"failure":error,"failedObservation":failed,"acceptedObservation":accepted,"retired":observe(&r)})).unwrap()).unwrap();
}

fn boundary_receiver(snapshot: &mut Value, position: Vec3, normal: Vec3, mode: &str) {
    let up = if normal.y.abs() > 0.5 {
        Vec3::Z
    } else {
        Vec3::Y
    };
    let eye = position + normal * 4.;
    let rotation = Quat::from_mat4(&Mat4::look_at_rh(eye, position, up).inverse()).to_array();
    snapshot["payload"]["cameras"][0]["transform3d"] =
        json!({"position":eye.to_array(),"rotation":rotation});
    snapshot["payload"]["cameras"][0]["imaging"] =
        json!({"version":"native-camera-imaging/1","toneMapping":"linear","exposureEV":0});
    let size = Vec3::splat(1.2) - normal.abs() * 1.16;
    let mut receiver = cube(
        "receiver:boundary",
        (position - normal * 0.02).to_array(),
        size.to_array(),
        [0.6; 3],
    );
    match mode {
        "legacy" => {
            receiver.as_object_mut().unwrap().remove("materialBinding");
        }
        "toon" => receiver["materialBinding"]["mode"] = json!("toon"),
        "metal" => {
            receiver["materialBinding"]["metallic"] = json!(1);
            receiver["materialBinding"]["roughness"] = json!(0.15);
        }
        "pbr" => {}
        _ => panic!("unexpected neutral material mode"),
    }
    snapshot["payload"]["drawables"] = json!([receiver]);
}
fn center(image: &image::RgbaImage) -> [u8; 4] {
    image.get_pixel(image.width() / 2, image.height() / 2).0
}
fn srgb_linear(v: u8) -> f32 {
    let c = f32::from(v) / 255.;
    if c <= 0.04045 {
        c / 12.92
    } else {
        ((c + 0.055) / 1.055).powf(2.4)
    }
}
fn srgb_byte(v: f32) -> f32 {
    255. * if v <= 0.0031308 {
        v * 12.92
    } else {
        1.055 * v.powf(1. / 2.4) - 0.055
    }
}

#[test]
#[ignore = "full Renderer: half-cell final-pixel continuity on all six faces and three material modes"]
fn renderer_probe_half_cell_blends_six_faces_for_pbr_legacy_and_toon() {
    let root = root("boundary");
    let mut r = pollster::block_on(crate::Renderer::offscreen(96, 96)).unwrap();
    let mut offscreen = pollster::block_on(crate::Renderer::offscreen(96, 96)).unwrap();
    let mut base = scene(Vec3::new(0., 0., 4.), Vec3::ZERO);
    boundary_receiver(&mut base, Vec3::ZERO, Vec3::Z, "pbr");
    // Exactly two samples per axis: the smallest admitted grid must also blend.
    // No static geometry, constant incident radiance: each probe has the same SH.
    let (template, _) = attach(
        &root,
        "boundary-uniform",
        &base,
        &[],
        &[],
        data::Grid {
            origin: [-2.; 3],
            spacing: [4.; 3],
            counts: [2; 3],
        },
        [0.01; 3],
    );
    let distances = [0.04f32, 0., -0.04, -0.5, -1., -1.5, -2.];
    let mut records = vec![];
    for mode in ["pbr", "legacy", "toon"] {
        for (face, normal) in [Vec3::X, -Vec3::X, Vec3::Y, -Vec3::Y, Vec3::Z, -Vec3::Z]
            .into_iter()
            .enumerate()
        {
            let mut on = template.clone();
            let mut off = base.clone();
            boundary_receiver(&mut off, normal * 2.04, normal, mode);
            let baseline =
                render(&mut offscreen, &off, &root, &format!("{mode}-{face}-off")).unwrap();
            let baseline_pixel = center(&baseline);
            let mut pixels = vec![];
            for (index, distance) in distances.into_iter().enumerate() {
                boundary_receiver(&mut on, normal * (2. + distance), normal, mode);
                let picture =
                    render(&mut r, &on, &root, &format!("{mode}-{face}-{index}")).unwrap();
                pixels.push(center(&picture));
            }
            assert_eq!(pixels[0], baseline_pixel, "outside fallback {mode}/{face}");
            assert_eq!(
                pixels[1], baseline_pixel,
                "exact boundary fallback {mode}/{face}"
            );
            let inner = *pixels.last().unwrap();
            assert!(
                baseline_pixel[0].abs_diff(inner[0]) > 15,
                "fixture must expose a real old step: {mode}/{face} {pixels:?}"
            );
            for c in 0..3 {
                assert!(
                    pixels[1][c].abs_diff(pixels[2][c]) <= 1,
                    "epsilon continuity {mode}/{face} {pixels:?}"
                );
                for i in 1..pixels.len() {
                    assert!(
                        pixels[i][c] <= pixels[i - 1][c] + 1,
                        "monotone fade {mode}/{face} {pixels:?}"
                    );
                }
                for (i, distance) in distances.into_iter().enumerate() {
                    let t = (-distance / 2.).clamp(0., 1.);
                    let weight = t * t * (3. - 2. * t);
                    let expected = srgb_byte(
                        srgb_linear(baseline_pixel[c]) * (1. - weight)
                            + srgb_linear(inner[c]) * weight,
                    );
                    // Endpoint quantization plus the small off-center pixel footprint.
                    assert!(
                        (f32::from(pixels[i][c]) - expected).abs() <= 3.,
                        "half-cell shape {mode}/{face}/{i}: {pixels:?}, expected {expected}"
                    );
                }
            }
            // Removing the feature uses the exact no-selection ordinary output.
            boundary_receiver(&mut off, Vec3::ZERO, normal, mode);
            let removed = render(&mut r, &off, &root, &format!("{mode}-{face}-removed")).unwrap();
            assert_eq!(
                removed,
                render(
                    &mut offscreen,
                    &off,
                    &root,
                    &format!("{mode}-{face}-removed-baseline")
                )
                .unwrap()
            );
            records.push(json!({"mode":mode,"face":face,"normal":normal.to_array(),"signedBoundaryDistances":distances,"baseline":baseline_pixel,"samples":pixels}));
        }
    }
    r.release_presentation_resources();
    offscreen.release_presentation_resources();
    assert_eq!(r.scene_pipeline.light_probe_payload_bytes(), 0);
    assert_eq!(r.scene.owned_resource_gpu_payload_bytes().unwrap(), 0);
    std::fs::write(root.join("result.json"),serde_json::to_vec_pretty(&json!({"cases":records,"scope":"Actual ordinary mesh shader, file resource admission, fixed linear EV0 final pixels on minimum 2x2x2 grid; no research fixture changes"})).unwrap()).unwrap();
}

#[test]
#[ignore = "full Renderer: boundary weights cannot dim specular or brighten invalid/occluded core"]
fn renderer_probe_boundary_keeps_specular_and_unusable_core_independent() {
    let root = root("boundary-energy");
    let mut r = pollster::block_on(crate::Renderer::offscreen(96, 96)).unwrap();
    let mut base = scene(Vec3::new(0., 0., 4.), Vec3::ZERO);
    boundary_receiver(&mut base, Vec3::ZERO, Vec3::Z, "metal");
    let image_path = root.join("neutral-sky.png");
    image::RgbaImage::from_pixel(32, 16, image::Rgba([160, 190, 220, 255]))
        .save(&image_path)
        .unwrap();
    let image_ref = json!({"id":"image:boundary-sky","kind":"image","projectPath":"neutral-sky.png","sourceHash":format!("{:x}",Sha256::digest(std::fs::read(image_path).unwrap()))});
    base["payload"]["resources"] = json!([image_ref]);
    base["payload"]["lights"][0]["environment"] = json!({"version":"native-environment/1","image":image_ref,"intensity":1,"rotationDegrees":0,"tint":[1,1,1]});
    let (mut on, data) = attach(
        &root,
        "specular",
        &base,
        &[],
        &[],
        data::Grid {
            origin: [-2.; 3],
            spacing: [4.; 3],
            counts: [2; 3],
        },
        [0.; 3],
    );
    on["payload"]["lights"][0]["lightProbes"]["intensity"] = json!(0);
    let mut records = vec![];
    for (i, z) in [2.04, 1., 0.].into_iter().enumerate() {
        boundary_receiver(&mut base, Vec3::new(0., 0., z), Vec3::Z, "metal");
        boundary_receiver(&mut on, Vec3::new(0., 0., z), Vec3::Z, "metal");
        let off = render(&mut r, &base, &root, &format!("specular-{i}-off")).unwrap();
        let enabled = render(&mut r, &on, &root, &format!("specular-{i}-on")).unwrap();
        assert_eq!(
            off, enabled,
            "diffuse boundary must not change specular at {z}"
        );
        assert!(center(&off)[2] > 30, "nonblack specular positive control");
        records.push(json!({"z":z,"pixel":center(&off),"pixelsEqual":true}));
    }
    for blocked in [false, true] {
        let mut data = data.clone();
        if blocked {
            for moments in &mut data.visibility.moments {
                moments.fill([0., 0.]);
            }
        } else {
            data.valid.fill(false);
        }
        let name = if blocked { "occluded" } else { "invalid" };
        let bytes = serde_json::to_vec_pretty(&data).unwrap();
        let path = format!("{name}.light-probes.json");
        std::fs::write(root.join(&path), &bytes).unwrap();
        let reference = json!({"id":"lighting:neutral","kind":"light-probes","projectPath":path,"sourceHash":format!("{:x}",Sha256::digest(&bytes))});
        let mut dark = on.clone();
        dark["payload"]["resources"][1] = reference.clone();
        dark["payload"]["lights"][0]["lightProbes"]["resource"] = reference;
        dark["payload"]["lights"][0]["lightProbes"]["intensity"] = json!(1);
        boundary_receiver(&mut dark, Vec3::ZERO, Vec3::Z, "legacy");
        let pixel = center(&render(&mut r, &dark, &root, name).unwrap());
        assert!(
            pixel[..3].iter().all(|c| *c < 3),
            "{name} core must not fall back to sky {pixel:?}"
        );
        records.push(json!({"region":name,"corePixel":pixel}));
    }
    r.release_presentation_resources();
    assert_eq!(r.scene.owned_resource_gpu_payload_bytes().unwrap(), 0);
    assert_eq!(r.scene_pipeline.light_probe_payload_bytes(), 0);
    std::fs::write(root.join("result.json"),serde_json::to_vec_pretty(&json!({"cases":records,"scope":"Actual final pixels: specular independent at outside/half/full diffuse weight, invalid and distance-occluded interior stay dark"})).unwrap()).unwrap();
}
