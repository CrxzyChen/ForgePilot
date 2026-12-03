//! Neutral actual-device admission and publication regression. No gameplay fixture.
use super::*;
use crate::gpu_wgpu::drawing::{MeshGeometry, Scene3DUniform};
use crate::gpu_wgpu::mesh_resources::MeshBindings;
use crate::gpu_wgpu::renderer::FrameOutcome;
use crate::visual::draw::{DrawInput, MeshDraw, ResidentDraws};
use serde_json::json;
use sha2::{Digest, Sha256};
use std::{
    path::{Path, PathBuf},
    sync::Arc,
};
use wgpu::util::DeviceExt;

fn output(name: &str) -> PathBuf {
    let root = PathBuf::from(
        std::env::var_os("AIGAME_INSTANCE_RESIDENCY_OUTPUT").expect("artifact directory"),
    )
    .join(name);
    std::fs::create_dir_all(&root).unwrap();
    root
}
fn renderer() -> crate::Renderer {
    let r = pollster::block_on(crate::Renderer::offscreen(64, 64)).unwrap();
    assert_ne!(r.graphics.adapter_info.device_type, wgpu::DeviceType::Cpu);
    r
}

#[test]
#[ignore = "compares sparse and full instance admission on an actual GPU"]
fn sparse_actor_change_keeps_static_rows_and_matches_full_admission() {
    let mut renderer = renderer();
    let mut items = raw(&["neutral:house", "neutral:actor", "neutral:tree"]);
    let original = ResidentDraws::new(items.clone(), &[]);
    prepare(&mut renderer, (&original).into(), 65536).unwrap();
    let before = renderer.scene.mesh_instances.preparation_work;
    change(&mut items, 1).gpu.color[0] = 0.38;
    let changed = ResidentDraws::new(items.clone(), &[]);
    prepare(&mut renderer, (&changed).into(), 65536).unwrap();
    let after = renderer.scene.mesh_instances.preparation_work;
    assert_eq!(before.candidate_sorts, after.candidate_sorts);
    assert_eq!(
        before.candidate_rows_validated + 1,
        after.candidate_rows_validated
    );
    let sparse: Vec<_> = (0..items.len())
        .map(|slot| gpu_bytes(&renderer, draw(&items, slot), slot, 0))
        .collect();
    prepare(&mut renderer, items.as_slice().into(), 65536).unwrap();
    for (slot, bytes) in sparse.into_iter().enumerate() {
        assert_eq!(gpu_bytes(&renderer, draw(&items, slot), slot, 0), bytes);
    }
}
fn raw(ids: &[&str]) -> Vec<RenderItem> {
    crate::visual::snapshot::snapshot_render_items(
        &json!({"payload":{"drawables":ids.iter().map(|id|json!({
        "id":id,"objectId":id,"space":"3d","primitive":"mesh3d","visible":true,"tint":[1,1,1,1],
        "transform3d":{"position":[0,0,0.5],"rotation":[0,0,0,1],"scale":[0.5,0.5,0.5]}
    })).collect::<Vec<_>>()}}),
    )
    .unwrap()
}
fn draw(items: &[RenderItem], slot: usize) -> &Arc<MeshDraw> {
    let RenderItem::Mesh3D(mesh) = &items[slot] else {
        panic!("expected mesh")
    };
    mesh
}
fn change(items: &mut [RenderItem], slot: usize) -> &mut MeshDraw {
    let RenderItem::Mesh3D(mesh) = &mut items[slot] else {
        panic!("expected mesh")
    };
    Arc::make_mut(mesh)
}
fn prepare(r: &mut crate::Renderer, input: DrawInput<'_>, budget: u64) -> Result<(), String> {
    r.scene.mesh_instances.prepare_resident(
        input,
        &r.scene.resources.gpu.mesh_cache,
        &r.graphics.device,
        &r.graphics.queue,
        budget,
        None,
    )
}
fn gpu_bytes(r: &crate::Renderer, mesh: &MeshDraw, slot: usize, part: usize) -> Vec<u8> {
    bytemuck::bytes_of(&r.scene.mesh_instances.get(mesh, slot, part).unwrap().gpu).to_vec()
}
fn scene() -> Scene3DUniform {
    let mut s = crate::gpu_wgpu::drawing::default_scene3d_uniform();
    // The renderer's handedness contract expects an ordinary RH projection.
    // Identity has positive determinant and intentionally selects the reflected
    // CW raster variant, which culls this source's normal CCW triangle.
    let eye = glam::Vec3::new(0., 0., 1.);
    s.view_projection = (glam::Mat4::orthographic_rh(-1., 1., -1., 1., 0., 1.)
        * glam::Mat4::look_at_rh(eye, glam::Vec3::ZERO, glam::Vec3::Y))
    .to_cols_array_2d();
    s.camera_position = eye.extend(1.).to_array();
    s
}
fn camera() -> crate::gpu_wgpu::drawing::CameraUniform {
    crate::visual::snapshot::snapshot_camera(&json!({"payload":{}}), 64, 64)
}
fn picture(
    r: &mut crate::Renderer,
    input: DrawInput<'_>,
    view: Scene3DUniform,
    root: &Path,
    name: &str,
) -> Vec<u8> {
    let path = root.join(format!("{name}.png"));
    assert_eq!(
        r.render_with_publication(input, camera(), view, root, Some(&path), true, |_| Ok(()))
            .unwrap(),
        FrameOutcome::Submitted
    );
    image::open(path).unwrap().to_rgba8().into_raw()
}
fn static_fixture(r: &mut crate::Renderer, root: &Path) -> (Vec<RenderItem>, String) {
    let source = "v -0.6 -0.6 0.5\nv 0.6 -0.6 0.5\nv 0 0.6 0.5\nf 1 2 3\n";
    std::fs::write(root.join("neutral.obj"), source).unwrap();
    let hash = format!("{:x}", Sha256::digest(source));
    let key = crate::static_mesh_gpu::versioned_key("neutral.obj", &hash).unwrap();
    let items = crate::visual::snapshot::snapshot_render_items(&json!({"tick":1,"payload":{"drawables":[{
        "id":"neutral:published","objectId":"neutral:owner","space":"3d","primitive":"mesh3d","visible":true,
        "tint":[1,1,1,1],"transform3d":{"position":[0,0,0],"rotation":[0,0,0,1],"scale":[1,1,1]},
        "asset":{"id":"neutral:mesh","kind":"mesh","projectPath":"neutral.obj","sourceHash":hash}
    }],"lights":[],"cameras":[]}})).unwrap();
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(10);
    while !r
        .preparation()
        .load_mesh(&key, "neutral.obj", root, Some(&hash))
        .unwrap()
    {
        assert!(std::time::Instant::now() < deadline);
        std::thread::yield_now();
    }
    (items, key)
}

#[test]
#[ignore = "actual GPU; resident preparation, exact pictures and real late-publication barrier"]
fn resident_repeat_pixels_and_late_static_geometry_publication_are_exact() {
    let root = output("publication");
    let mut r = renderer();
    let (items, key) = static_fixture(&mut r, &root);
    let resident = ResidentDraws::new(items.clone(), &[]);
    let first = picture(&mut r, (&resident).into(), scene(), &root, "cold");
    assert!(r.scene.visibility_work.main_submissions > 0);
    assert!(
        first.chunks_exact(4).any(|pixel| pixel != &first[..4]),
        "image must contain visible geometry"
    );
    let prep = r.scene.mesh_instances.preparation_work;
    let work = r.scene.mesh_instances.work;
    let buffer = r
        .scene
        .mesh_instances
        .get(draw(&resident, 0), 0, 0)
        .unwrap()
        .buffer
        .clone();
    for i in 0..3 {
        assert_eq!(
            picture(
                &mut r,
                (&resident).into(),
                scene(),
                &root,
                &format!("repeat-{i}")
            ),
            first
        );
        let direct = r
            .scene
            .mesh_instances
            .prepared_parts(0, draw(&resident, 0))
            .unwrap();
        assert_eq!(direct.get(0).unwrap().buffer, buffer);
        assert_eq!(
            bytemuck::bytes_of(&direct.get(0).unwrap().gpu),
            gpu_bytes(&r, draw(&resident, 0), 0, 0)
        );
    }
    let hot = r.scene.mesh_instances.preparation_work;
    assert_eq!(hot.admission_rebuilds, prep.admission_rebuilds);
    assert_eq!(hot.candidate_rows_validated, prep.candidate_rows_validated);
    assert_eq!(hot.candidate_sorts, prep.candidate_sorts);
    assert_eq!(hot.unchanged_input_reuses, prep.unchanged_input_reuses + 3);
    assert_eq!(
        serde_json::to_value(r.scene.mesh_instances.work).unwrap(),
        serde_json::to_value(work).unwrap()
    );
    assert_eq!(
        picture(
            &mut r,
            items.as_slice().into(),
            scene(),
            &root,
            "borrowed-reference"
        ),
        first
    );
    picture(
        &mut r,
        (&resident).into(),
        scene(),
        &root,
        "resident-readmit",
    );

    let mut moved_camera = scene();
    moved_camera.view_projection[3][0] = 0.3;
    let count = r.scene.mesh_instances.preparation_work.admission_rebuilds;
    let moved = picture(&mut r, (&resident).into(), moved_camera, &root, "camera");
    assert_ne!(moved, first);
    assert_eq!(
        r.scene.mesh_instances.preparation_work.admission_rebuilds,
        count
    );
    assert_eq!(
        moved,
        picture(
            &mut r,
            items.as_slice().into(),
            moved_camera,
            &root,
            "camera-reference"
        )
    );
    picture(&mut r, (&resident).into(), scene(), &root, "before-late");

    // Real hook runs after the first instance preparation. A cold replacement
    // must re-admit constants even though input identity and resource key match.
    let rebuilds = r.scene.mesh_instances.preparation_work.admission_rebuilds;
    let late_path = root.join("late-cold.png");
    assert_eq!(
        r.render_with_publication(
            &resident,
            camera(),
            scene(),
            &root,
            Some(&late_path),
            true,
            |r| {
                let mut binding = r.scene.resources.gpu.mesh_cache.get(&key).unwrap().clone();
                binding.static_allocation = Arc::new(());
                binding.parts[0].color = [0.1, 0.8, 0.3, 1.];
                r.scene
                    .resources
                    .gpu
                    .mesh_cache
                    .insert(key.clone(), binding);
                Ok(())
            }
        )
        .unwrap(),
        FrameOutcome::Submitted
    );
    assert_eq!(
        r.scene.mesh_instances.preparation_work.admission_rebuilds,
        rebuilds + 1
    );
    let late = image::open(&late_path).unwrap().to_rgba8().into_raw();
    assert_ne!(late, first);
    assert_eq!(
        late,
        picture(
            &mut r,
            items.as_slice().into(),
            scene(),
            &root,
            "late-cold-reference"
        )
    );
    picture(
        &mut r,
        (&resident).into(),
        scene(),
        &root,
        "before-late-invalid",
    );
    let valid = r.scene.resources.gpu.mesh_cache.get(&key).unwrap().clone();
    let bytes = gpu_bytes(&r, draw(&resident, 0), 0, 0);
    let uploads = r.scene.mesh_instances.work.output_uploads;
    let submitted = r.scene.visibility_work.main_submissions;
    let invalid_path = root.join("invalid-must-not-exist.png");
    assert!(!invalid_path.exists());
    assert_eq!(
        r.render_with_publication(
            &resident,
            camera(),
            scene(),
            &root,
            Some(&invalid_path),
            true,
            |r| {
                let mut bad = valid.clone();
                bad.parts[0].color[0] = f32::NAN;
                r.scene.resources.gpu.mesh_cache.insert(key.clone(), bad);
                Ok(())
            }
        )
        .unwrap_err(),
        "NATIVE_MESH_INSTANCE_INVALID"
    );
    assert!(!invalid_path.exists());
    assert_eq!(r.scene.visibility_work.main_submissions, submitted);
    assert_eq!(r.scene.mesh_instances.work.output_uploads, uploads);
    assert_eq!(gpu_bytes(&r, draw(&resident, 0), 0, 0), bytes);
    r.scene.resources.gpu.mesh_cache.insert(key.clone(), valid);

    // The neutral controller seam owns an already admitted cold binding. No
    // fake VM/SDK execution is claimed; the real render hook changes GPU geometry.
    let mut animated = items.clone();
    change(&mut animated, 0).animation = Some(crate::animation_draw::AnimationDraw {
        binding: json!({"schemaVersion":crate::native_controller_presentation::BINDING}).into(),
        root_motion: None,
        constraints: None,
        morph: None,
        lod: None,
        bone_lod: None,
        mesh_id: "neutral:mesh".into(),
        mesh_hash: "neutral".into(),
        tick: 1,
    });
    r.scene.controller_output_keys.insert(key.clone());
    let old_geometry = r.scene.resources.gpu.mesh_cache.get(&key).unwrap().parts[0]
        .geometry
        .clone();
    r.scene
        .resources
        .gpu
        .mesh_cache
        .update_geometry(
            &key,
            0,
            old_geometry.clone(),
            [[-0.6, -0.6, 0.5], [0.6, 0.6, 0.5]],
            [0., 0., 0.5],
        )
        .unwrap();
    let animated_resident = ResidentDraws::new(animated.clone(), &[]);
    let visible = picture(
        &mut r,
        (&animated_resident).into(),
        scene(),
        &root,
        "geometry-before",
    );
    let model = crate::static_mesh_gpu::read_upload_model(
        "neutral.obj",
        &root,
        draw(&items, 0).expected_hash.as_deref(),
    )
    .unwrap();
    let mut vertices = model.parts[0].vertices.clone();
    for v in &mut vertices {
        v.position[0] += 3.;
    }
    let shifted = r
        .graphics
        .device
        .create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("neutral-late-geometry"),
            contents: bytemuck::cast_slice(&vertices),
            usage: wgpu::BufferUsages::VERTEX,
        });
    let epoch = r.scene.resources.gpu.mesh_cache.instance_stamp().unwrap();
    let before = r.scene.mesh_instances.preparation_work;
    let culls = r.scene.visibility_work.main_culled;
    let geometry_path = root.join("geometry-after.png");
    assert_eq!(
        r.render_with_publication(
            &animated_resident,
            camera(),
            scene(),
            &root,
            Some(&geometry_path),
            true,
            |r| {
                r.scene.resources.gpu.mesh_cache.update_geometry(
                    &key,
                    0,
                    MeshGeometry::whole(shifted),
                    [[2.4, -0.6, 0.5], [3.6, 0.6, 0.5]],
                    [3., 0., 0.5],
                )
            }
        )
        .unwrap(),
        FrameOutcome::Submitted
    );
    assert!(epoch.matches(&r.scene.resources.gpu.mesh_cache.instance_stamp().unwrap()));
    assert_eq!(
        r.scene.mesh_instances.preparation_work.admission_rebuilds,
        before.admission_rebuilds
    );
    assert_eq!(
        r.scene
            .mesh_instances
            .preparation_work
            .candidate_rows_validated,
        before.candidate_rows_validated
    );
    assert_eq!(
        r.scene
            .mesh_instances
            .get(draw(&animated_resident, 0), 0, 0)
            .unwrap()
            .buffer,
        buffer
    );
    assert_eq!(r.scene.visibility_work.main_culled, culls + 1);
    let hidden = image::open(geometry_path).unwrap().to_rgba8().into_raw();
    assert_ne!(visible, hidden);
    assert_eq!(
        hidden,
        picture(
            &mut r,
            animated.as_slice().into(),
            scene(),
            &root,
            "geometry-reference"
        )
    );
    let mut moved_view = scene();
    moved_view.view_projection[3][0] = -3.;
    assert_ne!(
        picture(
            &mut r,
            (&animated_resident).into(),
            moved_view,
            &root,
            "geometry-current-camera"
        ),
        hidden
    );
    r.release_presentation_resources();
    assert_eq!(r.scene.mesh_instances.payload_bytes(), 0);
    assert_eq!(r.scene.owned_resource_gpu_payload_bytes().unwrap(), 0);
    std::fs::write(root.join("result.json"), serde_json::to_vec_pretty(&json!({"status":"PASS","scope":"Neutral actual GPU images and real late-publication callback; not guest animation acceptance","repeatRebuilds":0,"repeatCandidateRows":0,"repeatSorts":0,"lateColdRebuilds":1,"geometryOnlyRebuilds":0,"retiredPayload":0})).unwrap()).unwrap();
}

#[test]
#[ignore = "actual GPU; resident invalidation, private partial slots, budgets and geometry accounting"]
fn resident_mutations_partial_slots_and_atomic_failures_preserve_exact_ownership() {
    let root = output("mutation");
    let mut r = renderer();
    let mut items = raw(&["neutral:a", "neutral:b"]);
    change(&mut items, 1).semantic_id = None;
    let resident = ResidentDraws::new(items.clone(), &[]);
    prepare(&mut r, (&resident).into(), 65536).unwrap();
    let original = gpu_bytes(&r, draw(&resident, 0), 0, 0);
    let original_buffer = r
        .scene
        .mesh_instances
        .get(draw(&resident, 0), 0, 0)
        .unwrap()
        .buffer
        .clone();
    let rebuild = r.scene.mesh_instances.preparation_work.admission_rebuilds;
    prepare(&mut r, (&resident).into(), 65536).unwrap();
    assert_eq!(
        r.scene.mesh_instances.preparation_work.admission_rebuilds,
        rebuild
    );
    let charge = r.scene.mesh_instances.payload_bytes();
    let work = r.scene.mesh_instances.work;
    assert_eq!(
        prepare(&mut r, (&resident).into(), charge - 1).unwrap_err(),
        "STATIC_RESOURCE_GPU_BUDGET_EXCEEDED"
    );
    assert_eq!(r.scene.mesh_instances.payload_bytes(), charge);
    assert_eq!(
        serde_json::to_value(r.scene.mesh_instances.work).unwrap(),
        serde_json::to_value(work).unwrap()
    );
    prepare(&mut r, (&resident).into(), 65536).unwrap();
    assert!(
        r.scene.mesh_instances.preparation_work.admission_rebuilds > rebuild,
        "failed fast admission invalidates the stamp"
    );

    // No raw owner address leaves this private test. A changed legal input must
    // retain the canonical Vec and Row allocations when its key set is equal.
    let canonical = r.scene.mesh_instances.rows.as_ptr();
    let capacity = r.scene.mesh_instances.rows.capacity();
    let row_addresses = |r: &crate::Renderer| {
        r.scene
            .mesh_instances
            .rows
            .iter()
            .map(|(_, row)| row as *const Row)
            .collect::<Vec<_>>()
    };
    let buffer_identities = |r: &crate::Renderer| {
        r.scene
            .mesh_instances
            .rows
            .iter()
            .map(|(_, row)| row.buffer.clone())
            .collect::<Vec<_>>()
    };
    let addresses = row_addresses(&r);
    let buffers = buffer_identities(&r);

    let mut changed = items.clone();
    change(&mut changed, 0).gpu.model[3][0] = 0.25;
    change(&mut changed, 0).sprite_surface = Some(crate::visual::sprite_surface::SpriteSurface {
        uv: [0., 0., 0.5, 1.],
        next_uv: [0.5, 0., 0.5, 1.],
        blend: 0.25,
        lit: true,
        additive: false,
        medium: [0.; 4],
    });
    let changed_resident = ResidentDraws::new(changed.clone(), &[]);
    prepare(&mut r, (&changed_resident).into(), 65536).unwrap();
    assert_eq!(r.scene.mesh_instances.rows.as_ptr(), canonical);
    assert_eq!(r.scene.mesh_instances.rows.capacity(), capacity);
    assert_eq!(row_addresses(&r), addresses);
    assert_eq!(buffer_identities(&r), buffers);
    assert_ne!(gpu_bytes(&r, draw(&changed_resident, 0), 0, 0), original);
    assert_eq!(
        r.scene
            .mesh_instances
            .get(draw(&changed_resident, 0), 0, 0)
            .unwrap()
            .buffer,
        original_buffer
    );
    assert_eq!(
        r.scene
            .mesh_instances
            .get(draw(&changed_resident, 0), 0, 0)
            .unwrap()
            .sprite_buffer
            .as_ref()
            .unwrap()
            .1,
        draw(&changed_resident, 0)
            .sprite_surface
            .unwrap()
            .instance()
    );
    let phase_uploads = r.scene.mesh_instances.work.output_uploads;
    let phase_gpu = gpu_bytes(&r, draw(&changed_resident, 0), 0, 0);
    let sprite_identity = r
        .scene
        .mesh_instances
        .get(draw(&changed_resident, 0), 0, 0)
        .unwrap()
        .sprite_buffer
        .as_ref()
        .unwrap()
        .0
        .clone();
    change(&mut changed, 0)
        .sprite_surface
        .as_mut()
        .unwrap()
        .blend = 0.75;
    let phase = ResidentDraws::new(changed.clone(), &[]);
    prepare(&mut r, (&phase).into(), 65536).unwrap();
    assert_eq!(r.scene.mesh_instances.rows.as_ptr(), canonical);
    assert_eq!(r.scene.mesh_instances.rows.capacity(), capacity);
    assert_eq!(row_addresses(&r), addresses);
    assert_eq!(buffer_identities(&r), buffers);
    assert_eq!(gpu_bytes(&r, draw(&phase, 0), 0, 0), phase_gpu);
    assert_eq!(
        r.scene
            .mesh_instances
            .get(draw(&phase, 0), 0, 0)
            .unwrap()
            .sprite_buffer
            .as_ref()
            .unwrap()
            .0,
        sprite_identity
    );
    assert_eq!(
        r.scene.mesh_instances.work.output_uploads,
        phase_uploads + 1
    );
    assert_eq!(
        r.scene
            .mesh_instances
            .get(draw(&phase, 0), 0, 0)
            .unwrap()
            .sprite_buffer
            .as_ref()
            .unwrap()
            .1[8],
        0.75
    );

    // Actual compacted partial input is Borrowed; never carry complete identity.
    let partial = vec![items[1].clone()];
    prepare(&mut r, partial.as_slice().into(), 65536).unwrap();
    assert!(r.scene.mesh_instances.get(draw(&partial, 0), 0, 0).is_ok());
    assert!(r.scene.mesh_instances.get(draw(&partial, 0), 1, 0).is_err());
    assert!(
        r.scene
            .mesh_instances
            .prepared_parts(1, draw(&resident, 1))
            .is_err()
    );
    let partial_rebuild = r.scene.mesh_instances.preparation_work.admission_rebuilds;
    prepare(&mut r, partial.as_slice().into(), 65536).unwrap();
    assert_eq!(
        r.scene.mesh_instances.preparation_work.admission_rebuilds,
        partial_rebuild + 1
    );
    prepare(&mut r, (&resident).into(), 65536).unwrap();
    assert!(r.scene.mesh_instances.get(draw(&resident, 1), 1, 0).is_ok());

    let before = gpu_bytes(&r, draw(&resident, 0), 0, 0);
    let work = r.scene.mesh_instances.work;
    let mut invalid = items.clone();
    change(&mut invalid, 0).gpu.color[0] = 0.1;
    change(&mut invalid, 1).gpu.color[0] = f32::NAN;
    let invalid = ResidentDraws::new(invalid, &[]);
    assert_eq!(
        prepare(&mut r, (&invalid).into(), 65536).unwrap_err(),
        "NATIVE_MESH_INSTANCE_INVALID"
    );
    assert_eq!(gpu_bytes(&r, draw(&resident, 0), 0, 0), before);
    assert_eq!(
        serde_json::to_value(r.scene.mesh_instances.work).unwrap(),
        serde_json::to_value(work).unwrap()
    );
    assert!(
        r.scene
            .mesh_instances
            .prepared_parts(0, draw(&resident, 0))
            .is_err(),
        "failed attempt cannot reuse prior direct admission"
    );

    let (static_items, key) = static_fixture(&mut r, &root);
    let static_input = ResidentDraws::new(static_items.clone(), &[]);
    prepare(&mut r, (&static_input).into(), 65536).unwrap();
    let mut binding = r.scene.resources.gpu.mesh_cache.get(&key).unwrap().clone();
    binding.parts[0].color = [0.2, 0.4, 0.6, 1.];
    let extra = binding.parts[0].clone();
    binding.parts.push(extra);
    r.scene
        .resources
        .gpu
        .mesh_cache
        .insert(key.clone(), binding.clone());
    assert!(
        r.scene
            .mesh_instances
            .needs_resource_refresh(&r.scene.resources.gpu.mesh_cache)
    );
    prepare(&mut r, (&static_input).into(), 65536).unwrap();
    assert!(
        r.scene
            .mesh_instances
            .prepared_parts(0, draw(&static_input, 0))
            .unwrap()
            .get(1)
            .is_ok()
    );
    assert_eq!(r.scene.mesh_instances.live_outputs(), 2);
    let absent = r.scene.resources.gpu.mesh_cache.remove(&key).unwrap();
    let before = r.scene.mesh_instances.work;
    assert_eq!(
        prepare(&mut r, (&static_input).into(), 65536).unwrap_err(),
        "NATIVE_MESH_INSTANCE_RESOURCE_MISSING"
    );
    assert_eq!(
        serde_json::to_value(r.scene.mesh_instances.work).unwrap(),
        serde_json::to_value(before).unwrap()
    );
    r.scene.resources.gpu.mesh_cache.insert(key.clone(), absent);
    prepare(&mut r, (&static_input).into(), 65536).unwrap(); // Same-token late availability.
    let mut version_items = static_items.clone();
    change(&mut version_items, 0).cache_key = "neutral:replacement-version".into();
    r.scene
        .resources
        .gpu
        .mesh_cache
        .insert("neutral:replacement-version".into(), binding.clone());
    let version = ResidentDraws::new(version_items, &[]);
    assert!(r.scene.mesh_instances.get(draw(&version, 0), 0, 0).is_err());
    prepare(&mut r, (&version).into(), 65536).unwrap();
    assert!(r.scene.mesh_instances.get(draw(&version, 0), 0, 1).is_ok());

    // Exact selected-byte ownership must stay correct under the narrow port.
    let buffer = |size| {
        r.graphics.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("neutral-geometry-accounting"),
            size,
            usage: wgpu::BufferUsages::VERTEX,
            mapped_at_creation: false,
        })
    };
    let a = buffer(64);
    let b = buffer(128);
    let mut meshes = MeshBindings::default();
    let mut one = binding.clone();
    one.parts.truncate(1);
    one.parts[0].geometry = MeshGeometry::whole(a.clone());
    one.parts[0].animated_bounds = Some([[0.; 3], [1.; 3]]);
    meshes.insert("a".into(), one.clone());
    meshes.select("a");
    meshes.insert("b".into(), one);
    meshes.select("b");
    assert_eq!(meshes.selected_bytes().unwrap(), 64);
    let stamp = meshes.instance_stamp().unwrap();
    meshes
        .update_geometry(
            "a",
            0,
            MeshGeometry::whole(b.clone()),
            [[0.; 3], [2.; 3]],
            [1.; 3],
        )
        .unwrap();
    assert_eq!(meshes.selected_bytes().unwrap(), 192);
    assert!(stamp.matches(&meshes.instance_stamp().unwrap()));
    meshes
        .update_geometry("b", 0, MeshGeometry::whole(b), [[0.; 3], [2.; 3]], [1.; 3])
        .unwrap();
    assert_eq!(meshes.selected_bytes().unwrap(), 128);
    assert!(stamp.matches(&meshes.instance_stamp().unwrap()));
    assert!(
        meshes
            .update_geometry(
                "missing",
                0,
                MeshGeometry::whole(a.clone()),
                [[0.; 3], [1.; 3]],
                [0.; 3]
            )
            .is_err()
    );
    assert!(
        meshes
            .update_geometry("a", 9, MeshGeometry::whole(a), [[0.; 3], [1.; 3]], [0.; 3])
            .is_err()
    );
    assert_eq!(meshes.selected_bytes().unwrap(), 128);
    assert!(stamp.matches(&meshes.instance_stamp().unwrap()));
    meshes.get_mut("a").unwrap().parts[0].color[0] = 0.5;
    assert!(!stamp.matches(&meshes.instance_stamp().unwrap()));
    meshes.clear();
    assert_eq!(meshes.selected_bytes().unwrap(), 0);
    r.release_presentation_resources();
    assert_eq!(r.scene.mesh_instances.payload_bytes(), 0);
    assert_eq!(r.scene.owned_resource_gpu_payload_bytes().unwrap(), 0);
    std::fs::write(root.join("result.json"),serde_json::to_vec_pretty(&json!({"status":"PASS","scope":"Neutral real GPU owner allocations and admission; no display/guest claim","selectedBytesSequence":[64,192,128,0],"retiredPayload":0})).unwrap()).unwrap();
}
