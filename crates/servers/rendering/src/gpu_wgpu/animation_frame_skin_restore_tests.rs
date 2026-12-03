//! Neutral real-GPU coverage for the restore boundary, not a game fixture.
use super::*;
use crate::{animation_gpu_batch::Batch, animation_mesh::BoundMesh};
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};

struct Fixture {
    root: PathBuf,
    name: String,
    doc: serde_json::Value,
    binary: Vec<u8>,
}
impl Fixture {
    fn new(label: &str) -> Self {
        let name = format!(
            "aigame-static-skin-{label}-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        );
        let root = std::env::temp_dir().join(&name);
        std::fs::create_dir(&root).unwrap();
        let (doc, binary) = crate::static_glb::tests::fixture();
        Self {
            root,
            name,
            doc,
            binary,
        }
    }
    fn write(&self, root: &Path, changed: bool) -> String {
        std::fs::create_dir_all(root).unwrap();
        let mut doc = self.doc.clone();
        if changed {
            doc["materials"][0]["pbrMetallicRoughness"]["baseColorFactor"] =
                serde_json::json!([0.7, 0.3, 0.2, 1.]);
        }
        let bytes = crate::static_glb::tests::glb(&doc, &self.binary);
        std::fs::write(root.join("mesh.glb"), &bytes).unwrap();
        format!("{:x}", Sha256::digest(bytes))
    }
    fn cleanup(self) {
        let temp = std::env::temp_dir().canonicalize().unwrap();
        let root = self.root.canonicalize().unwrap();
        assert_eq!(root.parent(), Some(temp.as_path()));
        assert_eq!(root.file_name().unwrap().to_str().unwrap(), self.name);
        assert!(self.name.starts_with("aigame-static-skin-"));
        std::fs::remove_dir_all(root).unwrap();
    }
}

fn renderer() -> crate::Renderer {
    let mut r = pollster::block_on(crate::Renderer::offscreen(32, 32)).unwrap();
    assert_ne!(r.graphics.adapter_info.device_type, wgpu::DeviceType::Cpu);
    assert!(
        r.scene
            .animation_skinner
            .prepare(
                &r.graphics.device,
                r.graphics.device_generation,
                &r.graphics.health,
                true,
            )
            .unwrap()
    );
    r
}
fn pose(model: &Arc<crate::animation_selected_resources::Model>, x: f32) -> Arc<BoundMesh> {
    Arc::new(BoundMesh {
        vertices: Arc::new(
            model.resource().parts[0]
                .vertices
                .iter()
                .map(|v| SkinVertex {
                    position: [v.position[0], v.position[1], v.position[2], 1.],
                    normal: [0., 1., 0., 0.],
                    tangent: [1., 0., 0., 1.],
                    outline_normal: [0., 1., 0., 0.],
                    joints0: [0; 4],
                    joints1: [0; 4],
                    weights0: [1., 0., 0., 0.],
                    weights1: [0.; 4],
                })
                .collect(),
        ),
        palette: vec![glam::Mat4::from_translation(glam::vec3(x, 0., 0.)).to_cols_array()],
        bone_ids: Arc::new(vec!["bone:root".into()]),
        source_bounds: None,
    })
}
fn changed_pose(old: &BoundMesh, x: f32) -> Arc<BoundMesh> {
    Arc::new(BoundMesh {
        vertices: Arc::clone(&old.vertices),
        palette: vec![glam::Mat4::from_translation(glam::vec3(x, 0., 0.)).to_cols_array()],
        bone_ids: Arc::clone(&old.bone_ids),
        source_bounds: old.source_bounds,
    })
}
fn encode(
    r: &mut crate::Renderer,
    commands: &mut Batch,
    bound: &Arc<BoundMesh>,
    model: &Arc<crate::animation_selected_resources::Model>,
) -> Result<wgpu::Buffer, String> {
    let result = r.scene.animation_skin_cache.encode_selected(
        r.scene.animation_skinner.ready()?,
        &r.graphics.device,
        commands,
        bound,
        model,
        0,
        false,
    );
    r.scene.animation_input_charge = r.scene.animation_skin_cache.input_gpu_bytes();
    result.map(|v| v.0)
}
fn read(r: &crate::Renderer, source: &wgpu::Buffer) -> Vec<u8> {
    let staging = r.graphics.device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("restore-static-skin-readback"),
        size: source.size(),
        usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    });
    let mut encoder = r
        .graphics
        .device
        .create_command_encoder(&Default::default());
    encoder.copy_buffer_to_buffer(source, 0, &staging, 0, source.size());
    r.graphics.queue.submit([encoder.finish()]);
    let (sender, receiver) = std::sync::mpsc::channel();
    staging
        .slice(..)
        .map_async(wgpu::MapMode::Read, move |v| sender.send(v).unwrap());
    r.graphics
        .device
        .poll(wgpu::PollType::wait_indefinitely())
        .unwrap();
    receiver
        .recv_timeout(std::time::Duration::from_secs(10))
        .unwrap()
        .unwrap();
    let bytes = staging.slice(..).get_mapped_range().unwrap().to_vec();
    staging.unmap();
    bytes
}
fn reference(
    r: &crate::Renderer,
    bound: &BoundMesh,
    model: &crate::animation_selected_resources::Model,
) -> Vec<u8> {
    let mut cache = FrameSkinCache::default();
    let mut encoder = r
        .graphics
        .device
        .create_command_encoder(&Default::default());
    let buffers = cache
        .encode(
            r.scene.animation_skinner.ready().unwrap(),
            &r.graphics.device,
            &mut encoder,
            &bound.vertices,
            &bound.palette,
            &model.resource().parts[0].vertices,
            false,
        )
        .unwrap();
    r.graphics.queue.submit([encoder.finish()]);
    read(r, &buffers.0)
}

#[test]
#[ignore = "actual GPU; neutral scene restore input ownership, exact budget, pose and cancellation"]
fn restore_keeps_static_inputs_discards_pose_and_preserves_budget_failure_retirement() {
    let f = Fixture::new("restore");
    let hash = f.write(&f.root, false);
    let mut r = renderer();
    let model = r
        .scene
        .resources
        .content
        .selected_animation_resources
        .model(&f.root, "mesh.glb", &hash)
        .unwrap();
    let first = pose(&model, 0.25);
    let second = changed_pose(&first, 0.75);
    let first_weak = Arc::downgrade(&first);
    let mut commands = Batch::default();
    r.scene.animation_skin_cache.input_budget(64 * 1024 * 1024);
    let first_output = encode(&mut r, &mut commands, &first, &model).unwrap();
    commands.submit(&r.graphics.queue);
    let first_bytes = read(&r, &first_output);
    assert_eq!(r.scene.animation_skin_cache.input_uploads, 1);
    let charge = r.scene.animation_input_charge;
    assert!(charge > 0);
    let owner = Arc::downgrade(r.scene.animation_skinner.ready().unwrap().input_owner());
    drop(first);
    assert!(
        first_weak.upgrade().is_some(),
        "the old frame owns its pose before replacement"
    );

    r.scene.begin_native_scene_restore(&[]);
    assert!(
        first_weak.upgrade().is_none(),
        "restore must release the old pose"
    );
    assert!(r.scene.animation_skin_cache.selected_values.is_empty());
    assert!(r.scene.animation_skin_cache.values.is_empty());
    assert_eq!(r.scene.animation_skin_cache.inputs.len(), 1);
    assert_eq!(
        r.scene.animation_skin_cache.input_limit,
        Some(64 * 1024 * 1024)
    );
    assert_eq!(r.scene.animation_input_charge, charge);
    assert_eq!(r.scene.derived_gpu_payload_bytes().unwrap(), charge);
    assert_eq!(
        owner.as_ptr(),
        Arc::as_ptr(r.scene.animation_skinner.ready().unwrap().input_owner()),
        "the actual restore fence preserves a completed pipeline owner"
    );

    let budget = r.scene.resources.gpu.static_mesh_budget;
    r.scene.resources.gpu.static_mesh_budget = charge;
    assert_eq!(r.scene.replacement_budget(0).unwrap(), 0);
    assert_eq!(r.scene.replacement_budget(charge).unwrap(), charge);
    r.scene.resources.gpu.static_mesh_budget = charge - 1;
    assert_eq!(
        r.scene.replacement_budget(0).unwrap_err(),
        "STATIC_RESOURCE_GPU_BUDGET_EXCEEDED"
    );
    assert_eq!(
        r.scene.animation_input_charge, charge,
        "failure must not erase the resident charge"
    );
    r.scene.resources.gpu.static_mesh_budget = budget;

    r.scene.animation_skin_cache.begin_frame();
    let second_output = encode(&mut r, &mut commands, &second, &model).unwrap();
    commands.submit(&r.graphics.queue);
    let second_bytes = read(&r, &second_output);
    assert_ne!(first_bytes, second_bytes);
    assert_eq!(second_bytes, reference(&r, &second, &model));
    assert_eq!(
        r.scene.animation_skin_cache.input_uploads, 1,
        "same immutable inputs must not upload after restore"
    );
    r.scene.animation_skin_cache.finish_frame(true);
    assert_eq!(r.scene.animation_skin_cache.input_gpu_bytes(), charge);

    let bad = Arc::new(BoundMesh {
        vertices: Arc::clone(&second.vertices),
        palette: Vec::new(),
        bone_ids: Arc::clone(&second.bone_ids),
        source_bounds: second.source_bounds,
    });
    let before_encoded = r.scene.animation_skin_cache.encoded;
    assert!(encode(&mut r, &mut commands, &bad, &model).is_err());
    assert_eq!(r.scene.animation_skin_cache.encoded, before_encoded);
    assert_eq!(r.scene.animation_skin_cache.input_uploads, 1);
    r.scene.animation_skin_cache.finish_frame(false);
    r.scene.animation_input_charge = r.scene.animation_skin_cache.input_gpu_bytes();
    assert_eq!(r.scene.animation_input_charge, 0);
    assert!(r.scene.animation_skin_cache.inputs.is_empty());

    // Reducing the quota still forbids residency; uncached computation remains valid.
    r.scene.animation_skin_cache.input_budget(0);
    let uncached = encode(&mut r, &mut commands, &second, &model).unwrap();
    commands.submit(&r.graphics.queue);
    assert_eq!(read(&r, &uncached), second_bytes);
    assert_eq!(r.scene.animation_skin_cache.input_limit, Some(0));
    assert_eq!(r.scene.animation_skin_cache.input_gpu_bytes(), 0);
    r.scene.animation_skin_cache.discard_frame();
    r.scene.animation_skin_cache.input_budget(charge);

    // A cancelled, unsubmitted dynamic batch must not acquire an implicit submit.
    let before_submit = crate::animation_draw::ANIMATION_SUBMISSIONS.with(|v| v.get());
    let mut cancelled = Batch::default();
    let cancelled_output = encode(&mut r, &mut cancelled, &second, &model).unwrap();
    drop(cancelled);
    assert_eq!(
        crate::animation_draw::ANIMATION_SUBMISSIONS.with(|v| v.get()),
        before_submit
    );
    drop(cancelled_output);
    r.scene.begin_native_scene_restore(&[]);
    assert_eq!(r.scene.animation_input_charge, charge);
    assert!(r.scene.animation_skin_cache.selected_values.is_empty());
    r.scene.retire(); // No new context/frame arrives after the final restore.
    assert_eq!(r.scene.animation_input_charge, 0);
    assert_eq!(r.scene.animation_skin_cache.bytes, 0);
    assert!(r.scene.animation_skin_cache.inputs.is_empty());
    assert!(r.scene.animation_skin_cache.input_owner.upgrade().is_none());
    assert!(
        owner.upgrade().is_none(),
        "cache weak identity must not retain the pipeline"
    );
    drop(r);
    f.cleanup();
}

#[test]
#[ignore = "actual GPU; neutral root/version/vertex/pipeline/device invalidation"]
fn immutable_input_misses_versions_roots_vertices_and_pipeline_device_owners() {
    let f = Fixture::new("identity");
    let hash = f.write(&f.root, false);
    let mut r = renderer();
    let model = r
        .scene
        .resources
        .content
        .selected_animation_resources
        .model(&f.root, "mesh.glb", &hash)
        .unwrap();
    let bound = pose(&model, 0.25);
    let mut commands = Batch::default();
    r.scene.animation_skin_cache.input_budget(1024 * 1024);
    encode(&mut r, &mut commands, &bound, &model).unwrap();
    commands.submit(&r.graphics.queue);
    r.scene.begin_native_scene_restore(&[]);

    let root_b = f.root.join("another-root");
    assert_eq!(f.write(&root_b, false), hash);
    let other_root = r
        .scene
        .resources
        .content
        .selected_animation_resources
        .model(&root_b, "mesh.glb", &hash)
        .unwrap();
    assert!(!Arc::ptr_eq(&model, &other_root));
    encode(&mut r, &mut commands, &bound, &other_root).unwrap();
    commands.submit(&r.graphics.queue);
    assert_eq!(r.scene.animation_skin_cache.input_uploads, 2);
    r.scene.begin_native_scene_restore(&[]);

    let new_hash = f.write(&f.root, true);
    assert_ne!(hash, new_hash);
    let new_model = r
        .scene
        .resources
        .content
        .selected_animation_resources
        .model(&f.root, "mesh.glb", &new_hash)
        .unwrap();
    assert!(!Arc::ptr_eq(&model, &new_model));
    let changed_output = encode(&mut r, &mut commands, &bound, &new_model).unwrap();
    commands.submit(&r.graphics.queue);
    assert_eq!(read(&r, &changed_output), reference(&r, &bound, &new_model));
    assert_eq!(r.scene.animation_skin_cache.input_uploads, 3);
    r.scene.begin_native_scene_restore(&[]);
    let repacked = pose(&new_model, 0.25);
    assert!(!Arc::ptr_eq(&bound.vertices, &repacked.vertices));
    encode(&mut r, &mut commands, &repacked, &new_model).unwrap();
    commands.submit(&r.graphics.queue);
    assert_eq!(r.scene.animation_skin_cache.input_uploads, 4);
    r.scene.begin_native_scene_restore(&[]);

    let old_owner = Arc::downgrade(r.scene.animation_skinner.ready().unwrap().input_owner());
    r.scene.animation_skinner.retire();
    assert!(
        old_owner.upgrade().is_none(),
        "retained GPU inputs must not retain the skinner"
    );
    assert!(
        r.scene
            .animation_skinner
            .prepare(
                &r.graphics.device,
                r.graphics.device_generation,
                &r.graphics.health,
                true
            )
            .unwrap()
    );
    assert_ne!(
        old_owner.as_ptr(),
        Arc::as_ptr(r.scene.animation_skinner.ready().unwrap().input_owner())
    );
    encode(&mut r, &mut commands, &repacked, &new_model).unwrap();
    commands.submit(&r.graphics.queue);
    assert_eq!(r.scene.animation_skin_cache.input_uploads, 5);
    assert_eq!(
        r.scene.animation_skin_cache.inputs.len(),
        1,
        "new pipeline must release incompatible old inputs"
    );

    let mut other_device = renderer(); // Independent real Graphics/Instance and pipeline owner.
    let mut moved = std::mem::take(&mut r.scene.animation_skin_cache);
    r.scene.animation_input_charge = 0;
    moved.discard_frame();
    let old_owner = moved.input_owner.clone();
    other_device.scene.animation_skin_cache = moved;
    let mut other_commands = Batch::default();
    let result = encode(
        &mut other_device,
        &mut other_commands,
        &repacked,
        &new_model,
    )
    .unwrap();
    other_commands.submit(&other_device.graphics.queue);
    assert_ne!(
        old_owner.as_ptr(),
        other_device.scene.animation_skin_cache.input_owner.as_ptr()
    );
    assert_eq!(
        other_device.scene.animation_skin_cache.input_limit,
        Some(1024 * 1024)
    );
    assert_eq!(other_device.scene.animation_skin_cache.input_uploads, 6);
    assert_eq!(other_device.scene.animation_skin_cache.inputs.len(), 1);
    assert_eq!(
        read(&other_device, &result),
        reference(&other_device, &repacked, &new_model)
    );
    assert_eq!(
        other_device.scene.animation_input_charge,
        other_device.scene.animation_skin_cache.input_gpu_bytes()
    );
    other_device.scene.animation_skin_cache.finish_frame(true);
    drop((model, other_root, new_model));
    r.scene
        .resources
        .content
        .selected_animation_resources
        .clear();
    other_device.scene.begin_native_scene_restore(&[]);
    assert!(
        other_device.scene.animation_skin_cache.inputs.is_empty(),
        "expired model owners cannot survive restore"
    );
    assert_eq!(other_device.scene.animation_input_charge, 0);
    other_device.scene.retire();
    r.scene.retire();
    assert_eq!(other_device.scene.animation_skin_cache.bytes, 0);
    drop((r, other_device));
    f.cleanup();
}
