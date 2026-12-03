// GPU allocations are device-scoped and remain separate from the CPU service's
// admitted asset closure, which survives device replacement. No World is held.
use crate::{
    animation_bone_lod, animation_gpu_cache, gpu_wgpu::drawing::StaticResourceWork,
    gpu_wgpu::drawing::TextureBinding, native_material_images, static_glb, static_mesh_gpu,
    static_texture_source, static_upload_events, ui_raster_v2, visual::draw::RenderItem,
};
use std::{
    collections::{BTreeMap, BTreeSet},
    path::Path,
    sync::Arc,
};

/// Borrowed renderer-derived allocations. Computed only at resource admission,
/// so a cache hit does not add a recurring residency walk.
pub struct DerivedUsage<'a> {
    pub meshes: &'a crate::native_mesh_instances::Instances,
    pub sprites: &'a crate::native_sprite_instances::Instances,
    pub primitives: &'a crate::native_primitive_instances::Instances,
    pub materials: &'a crate::native_material_images::Bindings,
    pub controller_bytes: u64,
    pub skin_input_bytes: u64,
    pub probe_bytes: u64,
    pub reflection_bytes: u64,
    pub reflection_pending_bytes: u64,
    pub probe_pending_bytes: u64,
}

#[cfg(test)]
mod budget_tests {
    use super::*;
    use crate::gpu_wgpu::drawing::MeshBinding;

    #[test]
    #[ignore = "requires actual GPU and explicit artifact directory"]
    fn mesh_batch_installs_ready_version_without_waiting_for_other_cell() {
        use sha2::Digest;
        let root = std::path::PathBuf::from(
            std::env::var_os("AIGAME_STATIC_RESOURCE_ARTIFACTS").expect("artifact root"),
        );
        std::fs::create_dir_all(&root).unwrap();
        let source = "v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n";
        let second = "v 0 0 0\nv 2 0 0\nv 0 2 0\nf 1 2 3\n";
        std::fs::write(root.join("slow.obj"), source).unwrap();
        std::fs::write(root.join("ready.obj"), second).unwrap();
        let hash = format!("{:x}", sha2::Sha256::digest(source));
        let hash2 = format!("{:x}", sha2::Sha256::digest(second));
        let key = static_mesh_gpu::versioned_key("slow.obj", &hash).unwrap();
        let key2 = static_mesh_gpu::versioned_key("ready.obj", &hash2).unwrap();
        let mut renderer = pollster::block_on(crate::Renderer::offscreen(64, 64)).unwrap();
        let mut lane = crate::content::ReadLane::mesh_batch();
        let (release, held) = std::sync::mpsc::channel();
        let (started, running) = std::sync::mpsc::channel();
        let slow_root = root.clone();
        let slow_hash = hash.clone();
        lane.poll(&key, move || {
            started.send(()).unwrap();
            held.recv().unwrap();
            static_mesh_gpu::read_upload_model("slow.obj", &slow_root, Some(&slow_hash))
        })
        .unwrap();
        running
            .recv_timeout(std::time::Duration::from_secs(5))
            .unwrap();
        renderer.scene.resources.content.mesh_reads = Some(lane);
        renderer.scene.resources.gpu.mesh_requests.insert(
            key.clone(),
            MeshRequest {
                key: key.clone(),
                path: "slow.obj".into(),
                hash: Some(hash.clone()),
                template: None,
            },
        );
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
        while !renderer
            .preparation()
            .load_mesh(&key2, "ready.obj", &root, Some(&hash2))
            .unwrap()
        {
            assert!(std::time::Instant::now() < deadline);
            std::thread::yield_now();
        }
        assert!(renderer.scene.resources.gpu.mesh_cache.contains_key(&key2));
        assert!(!renderer.scene.resources.gpu.mesh_cache.contains_key(&key));
        assert_eq!(renderer.scene.resources.gpu.mesh_requests.len(), 1);
        release.send(()).unwrap();
        while !renderer
            .preparation()
            .load_mesh(&key, "slow.obj", &root, Some(&hash))
            .unwrap()
        {
            assert!(std::time::Instant::now() < deadline);
            std::thread::yield_now();
        }
        assert!(renderer.scene.resources.gpu.mesh_requests.is_empty());
        assert_eq!(
            renderer
                .scene
                .resources
                .gpu
                .static_resource_work
                .gpu_uploads,
            2
        );
        assert_eq!(
            renderer
                .scene
                .resources
                .content
                .mesh_reads
                .as_ref()
                .unwrap()
                .work
                .peak_in_flight,
            2
        );
        let bytes = renderer.scene.owned_resource_gpu_payload_bytes().unwrap();
        assert!(bytes > 0);
        renderer.release_presentation_resources();
        assert_eq!(
            renderer.scene.owned_resource_gpu_payload_bytes().unwrap(),
            0
        );
        std::fs::write(root.join("mesh-batch-gpu.json"),serde_json::to_vec_pretty(&serde_json::json!({"status":"PASS","readyInstalledWhileOtherCellHeld":true,"uploads":2,"peakInFlight":2,"payloadBytes":bytes,"releasedBytes":0})).unwrap()).unwrap();
    }

    #[test]
    fn streamed_versioned_request_is_cancelled_and_late_failure_is_discarded() {
        let mut resources = RenderResources::new(None, None);
        let key = "neutral:versioned";
        let (release, wait) = std::sync::mpsc::channel();
        let (started, entered) = std::sync::mpsc::channel();
        let mut lane = crate::content::ReadLane::default();
        assert!(
            lane.poll(key, move || {
                started.send(()).unwrap();
                wait.recv().unwrap();
                Err("OLD_CELL_FAILED".into())
            })
            .unwrap()
            .is_none()
        );
        entered
            .recv_timeout(std::time::Duration::from_secs(5))
            .unwrap();
        resources.content.mesh_reads = Some(lane);
        resources.gpu.mesh_requests.insert(
            key.into(),
            MeshRequest {
                key: key.into(),
                path: "cell.obj".into(),
                hash: Some("a".repeat(64)),
                template: None,
            },
        );
        resources.gpu.streamed_meshes.insert(key.into());
        resources.retain_static_resources(&[]);
        assert!(resources.gpu.mesh_requests.is_empty());
        assert_eq!(
            resources
                .content
                .mesh_reads
                .as_ref()
                .unwrap()
                .work
                .cancelled,
            1
        );
        release.send(()).unwrap();
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
        let lane = resources.content.mesh_reads.as_mut().unwrap();
        while lane.work.discarded == 0 {
            assert!(std::time::Instant::now() < deadline);
            assert!(lane.take_ready().unwrap().is_none());
            std::thread::yield_now();
        }
        assert_eq!(lane.work.delivered, 0);
        assert_eq!(lane.work.discarded, 1);
    }

    #[test]
    fn streamed_exit_cancels_only_departing_key_in_mesh_batch() {
        let mut resources = RenderResources::new(None, None);
        let mut lane = crate::content::ReadLane::<static_glb::StaticModel>::mesh_batch();
        let mut releases = Vec::new();
        for key in ["departing:version", "global:version"] {
            let (release, held) = std::sync::mpsc::channel();
            let (started, running) = std::sync::mpsc::channel();
            lane.poll(key, move || {
                started.send(()).unwrap();
                held.recv().unwrap();
                Err("CONTROLLED_LATE_FAILURE".into())
            })
            .unwrap();
            running
                .recv_timeout(std::time::Duration::from_secs(5))
                .unwrap();
            releases.push(release);
            resources.gpu.mesh_requests.insert(
                key.into(),
                MeshRequest {
                    key: key.into(),
                    path: "neutral.obj".into(),
                    hash: Some("a".repeat(64)),
                    template: None,
                },
            );
        }
        resources.content.mesh_reads = Some(lane);
        resources
            .gpu
            .streamed_meshes
            .insert("departing:version".into());
        resources.retain_static_resources(&[]);
        assert!(
            !resources
                .gpu
                .mesh_requests
                .contains_key("departing:version")
        );
        assert!(resources.gpu.mesh_requests.contains_key("global:version"));
        assert_eq!(
            resources
                .content
                .mesh_reads
                .as_ref()
                .unwrap()
                .work
                .cancelled,
            1
        );
        // Closing the owner cancels the remaining global job, exactly once.
        assert_eq!(resources.cancel_reads(), (1, 0));
        assert_eq!(resources.cancel_reads(), (0, 0));
        for release in releases {
            release.send(()).unwrap();
        }
        let lane = resources.content.mesh_reads.as_mut().unwrap();
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
        while lane.work.discarded < 2 {
            assert!(lane.take_ready().unwrap().is_none());
            assert!(std::time::Instant::now() < deadline);
            std::thread::yield_now();
        }
        assert!(resources.gpu.mesh_requests.is_empty());
        assert_eq!(lane.work.delivered, 0);
    }

    #[test]
    fn terrain_shared_material_payload_survives_parent_retirement_without_duplicate_charge() {
        let mut resources = RenderResources::new(None, None);
        let material = Arc::new(());
        let weak = Arc::downgrade(&material);
        let binding = |own, shared| MeshBinding {
            gpu_bytes: own,
            static_allocation: Arc::new(()),
            shared_allocations: shared,
            parts: vec![],
            textures: vec![],
        };
        resources.gpu.mesh_cache.insert(
            "source".into(),
            MeshBinding {
                gpu_bytes: 100,
                static_allocation: material.clone(),
                shared_allocations: vec![],
                parts: vec![],
                textures: vec![],
            },
        );
        for i in 0..16 {
            resources.gpu.mesh_cache.insert(
                format!("surface:{i}"),
                binding(20, vec![(material.clone(), 100)]),
            );
        }
        drop(material);
        assert_eq!(resources.owned_bytes(true, 0).unwrap(), 420);
        resources.gpu.static_mesh_budget = 420;
        assert!(resources.reserve(0, 0).is_ok());
        assert_eq!(
            resources.reserve(1, 0),
            Err("STATIC_RESOURCE_GPU_BUDGET_EXCEEDED".into())
        );
        resources.gpu.mesh_cache.remove("source");
        assert_eq!(resources.owned_bytes(true, 0).unwrap(), 420);
        assert!(weak.upgrade().is_some());
        resources.gpu.mesh_cache.clear();
        assert_eq!(resources.owned_bytes(true, 0).unwrap(), 0);
        assert!(weak.upgrade().is_none());
    }

    #[test]
    fn native_default_budget_keeps_aggregate_boundary_and_overflow_rejection() {
        let mut resources = RenderResources::new(None, None);
        let budget = resources.gpu.static_mesh_budget;
        assert_eq!(budget, 768 * 1024 * 1024);
        // Admission accounting only: this does not allocate the budget in a test.
        assert!(resources.reserve(budget, 0).is_ok());
        assert!(resources.reserve(budget - 64, 64).is_ok());
        assert_eq!(
            resources.reserve(budget - 63, 64),
            Err("STATIC_RESOURCE_GPU_BUDGET_EXCEEDED".into())
        );
        assert_eq!(
            resources.reserve(budget + 1, 0),
            Err("STATIC_RESOURCE_GPU_BUDGET_EXCEEDED".into())
        );
        assert_eq!(
            resources.reserve(u64::MAX, 1),
            Err("STATIC_RESOURCE_GPU_BUDGET_EXCEEDED".into())
        );
        assert_eq!(resources.owned_bytes(true, 0).unwrap(), 0);
    }
    #[test]
    #[ignore = "requires actual GPU and explicit artifact directory"]
    fn resident_input_pending_completion_camera_budget_and_invalid_version_are_exact() {
        use crate::gpu_wgpu::renderer::FrameOutcome;
        use crate::visual::draw::ResidentDraws;
        use sha2::{Digest, Sha256};
        let root = std::path::PathBuf::from(
            std::env::var_os("AIGAME_STATIC_RESOURCE_ARTIFACTS").expect("artifact root"),
        )
        .join("resident-input");
        std::fs::create_dir_all(&root).unwrap();
        let source = "v -0.5 -0.5 0\nv 0.5 -0.5 0\nv 0 0.5 0\nf 1 2 3\n";
        std::fs::write(root.join("late.obj"), source).unwrap();
        let hash = format!("{:x}", Sha256::digest(source));
        let snapshot = serde_json::json!({"tick":1,"payload":{"drawables":[{"id":"neutral:draw","objectId":"neutral:actor","primitive":"mesh3d","space":"3d","visible":true,"transform3d":{"position":[0,0,0],"rotation":[0,0,0,1],"scale":[1,1,1]},"tint":[1,0.3,0.2,1],"asset":{"id":"neutral:mesh","kind":"mesh","projectPath":"late.obj","sourceHash":hash}}],"lights":[],"cameras":[]}});
        let mut raw = crate::visual::snapshot::snapshot_render_items(&snapshot).unwrap();
        raw.push(RenderItem::UiPrimitive(
            crate::gpu_wgpu::drawing::GpuPrimitive {
                position: [0., 0.],
                size: [24., 12.],
                basis: [1., 0., 0., 1.],
                layer: 1.,
                color: [0.2, 1., 0.3, 1.],
            },
        ));
        let resident = ResidentDraws::new(raw.clone(), &[]);
        let camera = crate::visual::snapshot::snapshot_camera(&snapshot, 96, 96);
        let mut scene = crate::visual::snapshot::snapshot_scene3d(&snapshot, 96, 96).unwrap();
        let key = static_mesh_gpu::versioned_key("late.obj", &hash).unwrap();
        let mut renderer = pollster::block_on(crate::Renderer::offscreen(96, 96)).unwrap();
        let mut lane = crate::content::ReadLane::mesh_batch();
        let (release, held) = std::sync::mpsc::channel();
        let (entered, started) = std::sync::mpsc::channel();
        let read_root = root.clone();
        let read_hash = hash.clone();
        lane.poll(&key, move || {
            entered.send(()).unwrap();
            held.recv_timeout(std::time::Duration::from_secs(15))
                .map_err(|e| e.to_string())?;
            static_mesh_gpu::read_upload_model("late.obj", &read_root, Some(&read_hash))
        })
        .unwrap();
        started
            .recv_timeout(std::time::Duration::from_secs(5))
            .unwrap();
        renderer.scene.resources.content.mesh_reads = Some(lane);
        renderer.scene.resources.gpu.mesh_requests.insert(
            key.clone(),
            MeshRequest {
                key: key.clone(),
                path: "late.obj".into(),
                hash: Some(hash.clone()),
                template: None,
            },
        );
        for _ in 0..3 {
            assert_eq!(
                renderer
                    .render_with_publication(
                        &resident,
                        camera,
                        scene,
                        &root,
                        None,
                        true,
                        |_| Ok(())
                    )
                    .unwrap(),
                FrameOutcome::ResourcesPending
            );
        }
        assert_eq!(
            renderer.scene.resources.gpu.demand.work.compared_rows,
            raw.len() as u64
        );
        assert_eq!(
            renderer
                .scene
                .resources
                .content
                .mesh_reads
                .as_ref()
                .unwrap()
                .work
                .submitted,
            1
        );
        assert_eq!(
            renderer
                .render_with_publication(
                    &resident,
                    camera,
                    scene,
                    &root,
                    Some(&root.join("partial.png")),
                    false,
                    |_| Ok(())
                )
                .unwrap(),
            FrameOutcome::Submitted
        );
        assert!(!renderer.scene.deferred_objects.is_empty());
        assert!(!renderer.scene.resources.gpu.mesh_cache.contains_key(&key));
        release.send(()).unwrap();
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(20);
        while renderer
            .render_with_publication(&resident, camera, scene, &root, None, true, |_| Ok(()))
            .unwrap()
            != FrameOutcome::Submitted
        {
            assert!(std::time::Instant::now() < deadline);
            std::thread::sleep(std::time::Duration::from_millis(1));
        }
        assert!(renderer.scene.resources.gpu.mesh_cache.contains_key(&key));
        assert_eq!(
            renderer
                .scene
                .resources
                .gpu
                .static_resource_work
                .gpu_uploads,
            1
        );
        let load_rows = renderer.scene.resources.gpu.demand.work.load_rows;
        let compared = renderer.scene.resources.gpu.demand.work.compared_rows;
        let hits = renderer.scene.resources.gpu.static_resource_work.cache_hits;
        let payload = renderer.scene.owned_resource_gpu_payload_bytes().unwrap();
        for _ in 0..4 {
            assert_eq!(
                renderer
                    .render_with_publication(
                        &resident,
                        camera,
                        scene,
                        &root,
                        None,
                        true,
                        |_| Ok(())
                    )
                    .unwrap(),
                FrameOutcome::Submitted
            );
        }
        assert_eq!(
            renderer.scene.resources.gpu.demand.work.compared_rows,
            compared
        );
        assert_eq!(
            renderer.scene.resources.gpu.demand.work.load_rows,
            load_rows
        );
        assert_eq!(
            renderer.scene.resources.gpu.static_resource_work.cache_hits,
            hits
        );
        let provenance = renderer
            .scene
            .resources
            .gpu
            .demand
            .work
            .static_provenance_reuses;
        let planned = renderer.scene.resources.gpu.demand.work.planned_rows;
        for tick in 0..4 {
            let next_tick = ResidentDraws::new(raw.clone(), &[]);
            assert_eq!(
                renderer
                    .render_with_publication(&next_tick, camera, scene, &root, None, true, |_| Ok(
                        ()
                    ))
                    .unwrap(),
                FrameOutcome::Submitted
            );
            assert_eq!(
                renderer.scene.resources.gpu.demand.work.load_rows,
                load_rows
            );
            assert_eq!(
                renderer.scene.resources.gpu.static_resource_work.cache_hits,
                hits
            );
            assert_eq!(
                renderer
                    .scene
                    .resources
                    .gpu
                    .demand
                    .work
                    .static_provenance_reuses,
                provenance + tick + 1
            );
            assert_eq!(
                renderer.scene.resources.gpu.demand.work.planned_rows,
                planned + (tick + 1) * raw.len() as u64
            );
            assert_eq!(
                renderer.scene.resources.gpu.demand.work.compared_rows,
                compared + (tick + 1) * (raw.len() as u64 - 1)
            );
        }
        // Camera changes do not alter resource identity, but still affect actual rendering.
        scene.view_projection[3][0] += 0.2;
        let resident_png = root.join("resident-camera.png");
        let raw_png = root.join("raw-camera.png");
        assert_eq!(
            renderer
                .render_with_publication(
                    &resident,
                    camera,
                    scene,
                    &root,
                    Some(&resident_png),
                    true,
                    |_| Ok(())
                )
                .unwrap(),
            FrameOutcome::Submitted
        );
        assert_eq!(
            renderer.scene.resources.gpu.demand.work.load_rows,
            load_rows
        );
        assert!(
            renderer
                .render(&raw, camera, scene, &root, Some(&raw_png))
                .unwrap()
        );
        assert_eq!(
            std::fs::read(&resident_png).unwrap(),
            std::fs::read(&raw_png).unwrap()
        );
        assert_eq!(
            renderer
                .render_with_publication(&resident, camera, scene, &root, None, true, |_| Ok(()))
                .unwrap(),
            FrameOutcome::Submitted
        );
        // The real budget evictor may retire old unselected content, never the
        // full installed demand whose ready rows no longer call load_mesh.
        let unused_source = source.replace("0.5", "0.4");
        std::fs::write(root.join("unused.obj"), &unused_source).unwrap();
        let unused_hash = format!("{:x}", Sha256::digest(&unused_source));
        let unused_key = static_mesh_gpu::versioned_key("unused.obj", &unused_hash).unwrap();
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(20);
        while !renderer
            .preparation()
            .load_mesh(&unused_key, "unused.obj", &root, Some(&unused_hash))
            .unwrap()
        {
            assert!(std::time::Instant::now() < deadline);
            std::thread::sleep(std::time::Duration::from_millis(1));
        }
        renderer.scene.resources.retain_static_resources(&resident);
        let original_budget = renderer.scene.resources.gpu.static_mesh_budget;
        renderer.scene.resources.gpu.static_mesh_budget = payload;
        renderer
            .preparation()
            .reserve_static_gpu_payload(0)
            .unwrap();
        assert!(renderer.scene.resources.gpu.mesh_cache.contains_key(&key));
        assert!(
            !renderer
                .scene
                .resources
                .gpu
                .mesh_cache
                .contains_key(&unused_key)
        );
        renderer.scene.resources.gpu.static_mesh_budget = original_budget;
        let mut selected_unused = snapshot.clone();
        selected_unused["payload"]["drawables"][0]["asset"]["projectPath"] =
            serde_json::json!("unused.obj");
        selected_unused["payload"]["drawables"][0]["asset"]["sourceHash"] =
            serde_json::json!(unused_hash);
        let selected_unused = ResidentDraws::new(
            crate::visual::snapshot::snapshot_render_items(&selected_unused).unwrap(),
            &[],
        );
        let uploads = renderer
            .scene
            .resources
            .gpu
            .static_resource_work
            .gpu_uploads;
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(20);
        while renderer
            .render_with_publication(&selected_unused, camera, scene, &root, None, true, |_| {
                Ok(())
            })
            .unwrap()
            != FrameOutcome::Submitted
        {
            assert!(std::time::Instant::now() < deadline);
            std::thread::sleep(std::time::Duration::from_millis(1));
        }
        assert_eq!(
            renderer
                .scene
                .resources
                .gpu
                .static_resource_work
                .gpu_uploads,
            uploads + 1
        );
        assert_eq!(
            renderer
                .render_with_publication(&resident, camera, scene, &root, None, true, |_| Ok(()))
                .unwrap(),
            FrameOutcome::Submitted
        );
        renderer.scene.resources.retire_unused_static();
        // The selected cached resource cannot be silently evicted to hide a budget failure.
        let load_rows_before_pressure = renderer.scene.resources.gpu.demand.work.load_rows;
        renderer.scene.resources.gpu.static_mesh_budget = payload - 1;
        assert_eq!(
            renderer
                .render_with_publication(&resident, camera, scene, &root, None, true, |_| Ok(()))
                .unwrap_err(),
            "STATIC_RESOURCE_GPU_BUDGET_EXCEEDED"
        );
        assert_eq!(
            renderer.scene.resources.gpu.demand.work.load_rows,
            load_rows_before_pressure
        );
        assert!(renderer.scene.resources.gpu.mesh_cache.contains_key(&key));
        renderer.scene.resources.gpu.static_mesh_budget = original_budget;
        let compared = renderer.scene.resources.gpu.demand.work.compared_rows;
        assert_eq!(
            renderer
                .render_with_publication(&resident, camera, scene, &root, None, true, |_| Ok(()))
                .unwrap(),
            FrameOutcome::Submitted
        );
        assert!(renderer.scene.resources.gpu.demand.work.compared_rows > compared);
        // Root change must invalidate the installed plan even if immutable bytes match.
        let other = root.join("other-root");
        std::fs::create_dir_all(&other).unwrap();
        std::fs::write(other.join("late.obj"), source).unwrap();
        let compared = renderer.scene.resources.gpu.demand.work.compared_rows;
        assert_eq!(
            renderer
                .render_with_publication(&resident, camera, scene, &other, None, true, |_| Ok(()))
                .unwrap(),
            FrameOutcome::Submitted
        );
        assert!(renderer.scene.resources.gpu.demand.work.compared_rows > compared);
        let mut invalid = raw.clone();
        if let RenderItem::Mesh3D(mesh) = &mut invalid[0] {
            Arc::make_mut(mesh).expected_hash = Some("b".repeat(64));
        }
        let invalid = ResidentDraws::new(invalid, &[]);
        assert_eq!(
            renderer
                .render_with_publication(&invalid, camera, scene, &root, None, true, |_| Ok(()))
                .unwrap_err(),
            "RESOURCE_CACHE_IDENTITY_MISMATCH"
        );
        assert_eq!(
            renderer
                .render_with_publication(&resident, camera, scene, &root, None, true, |_| Ok(()))
                .unwrap(),
            FrameOutcome::Submitted
        );
        // A pending lane is drained even after every static row was admitted.
        let (wake, ready) = std::sync::mpsc::channel();
        let mut failing = crate::content::ReadLane::<static_glb::StaticModel>::default();
        failing.wake = Some(Arc::new(move || {
            let _ = wake.send(());
        }));
        failing
            .poll("neutral:late-failure", || {
                Err("NEUTRAL_LATE_RESOURCE_FAILURE".into())
            })
            .unwrap();
        ready
            .recv_timeout(std::time::Duration::from_secs(5))
            .unwrap();
        renderer.scene.resources.content.mesh_reads = Some(failing);
        assert_eq!(
            renderer
                .render_with_publication(&resident, camera, scene, &root, None, true, |_| Ok(()))
                .unwrap_err(),
            "NEUTRAL_LATE_RESOURCE_FAILURE"
        );
        renderer.release_presentation_resources();
        assert_eq!(
            renderer.scene.owned_resource_gpu_payload_bytes().unwrap(),
            0
        );
        drop(renderer);
        let mut replacement_device =
            pollster::block_on(crate::Renderer::offscreen(96, 96)).unwrap();
        assert_eq!(
            replacement_device
                .render_with_publication(&resident, camera, scene, &root, None, true, |_| Ok(()))
                .unwrap(),
            FrameOutcome::Submitted
        );
        assert_eq!(
            replacement_device
                .scene
                .resources
                .gpu
                .demand
                .work
                .compared_rows,
            raw.len() as u64
        );
        assert_eq!(
            replacement_device
                .scene
                .resources
                .gpu
                .static_resource_work
                .gpu_uploads,
            1
        );
        replacement_device.release_presentation_resources();
        assert_eq!(
            replacement_device
                .scene
                .owned_resource_gpu_payload_bytes()
                .unwrap(),
            0
        );
        std::fs::write(root.join("resident-input-result.json"),serde_json::to_vec_pretty(&serde_json::json!({"status":"PASS","pendingWithoutNewIdentity":true,"residentRowsCompared":compared,"residentReadyLoadRows":load_rows,"payloadBytes":payload,"releasedBytes":0,"sameCameraPngBytesEqual":true,"scope":"typed input admission/static resource CPU traversal and actual GPU parity; not 240Hz qualification"})).unwrap()).unwrap();
    }
}
impl DerivedUsage<'_> {
    pub fn bytes(&self) -> Result<u64, String> {
        [
            self.meshes.payload_bytes(),
            self.sprites.payload_bytes(),
            self.primitives.payload_bytes(),
            self.materials.payload_bytes(),
            self.controller_bytes,
            self.skin_input_bytes,
            self.probe_bytes,
            self.reflection_bytes,
            self.reflection_pending_bytes,
            self.probe_pending_bytes,
        ]
        .into_iter()
        .try_fold(0u64, |total, bytes| total.checked_add(bytes))
        .ok_or_else(|| "STATIC_RESOURCE_GPU_BUDGET_OVERFLOW".into())
    }
}
pub struct UploadContext<'a> {
    pub device: &'a wgpu::Device,
    pub queue: &'a wgpu::Queue,
    pub sprite_bind_group_layout: &'a wgpu::BindGroupLayout,
    pub material_data_layout: &'a wgpu::BindGroupLayout,
    pub white_texture: &'a TextureBinding,
    pub observation: Option<&'a mut static_upload_events::Capture>,
    pub derived: DerivedUsage<'a>,
}
mod uploads;
#[derive(Debug)]
struct MeshRequest {
    key: String,
    path: String,
    hash: Option<String>,
    template: Option<String>,
}
#[derive(Debug)]
struct TextureRequest {
    resource: MeshRequest,
    filter: wgpu::FilterMode,
    linear: bool,
}
mod gpu;
#[derive(Debug)]
pub struct RenderResources {
    pub(crate) prepare_waterlines: bool,
    pub content: crate::content::CpuContent,
    pub gpu: gpu::DeviceResources,
}
impl RenderResources {
    pub fn cancel_reads(&mut self) -> (u64, u64) {
        self.content
            .selected_animation_resources
            .cancel_preparation();
        self.cancel_device_requests()
    }
    /// Cancel CPU requests whose result would target old GPU uploads/templates.
    /// Cancelled in-flight jobs still occupy their original bounded lane slots.
    pub fn cancel_device_requests(&mut self) -> (u64, u64) {
        self.gpu.pending_meshes.clear();
        self.gpu.pending_texture = None;
        self.gpu.animation_gpu.pending.clear();
        self.gpu.mesh_requests.clear();
        self.gpu.texture_request = None;
        let mesh_before = self
            .content
            .mesh_reads
            .as_ref()
            .map_or(0, |lane| lane.work.cancelled);
        let texture_before = self
            .content
            .texture_reads
            .as_ref()
            .map_or(0, |lane| lane.work.cancelled);
        if let Some(lane) = &mut self.content.mesh_reads {
            lane.cancel();
        }
        if let Some(lane) = &mut self.content.texture_reads {
            lane.cancel();
        }
        (
            self.content
                .mesh_reads
                .as_ref()
                .map_or(0, |lane| lane.work.cancelled)
                - mesh_before,
            self.content
                .texture_reads
                .as_ref()
                .map_or(0, |lane| lane.work.cancelled)
                - texture_before,
        )
    }
    pub fn clear_static(&mut self) {
        self.gpu.demand.clear();
        self.gpu.previous_scene_texture_keys.clear();
        self.cancel_reads();
        self.gpu.texture_cache.clear();
        self.gpu.glyph_atlas.clear();
        self.gpu.mesh_cache.clear();
        self.gpu.shared_textures.clear();
        self.gpu.residency.clear();
        self.gpu.streamed_meshes.clear();
        self.gpu.streamed_textures.clear();
    }
    pub fn clear_animation(&mut self) {
        self.gpu.demand.invalidate();
        self.gpu.bone_lod_cache = animation_bone_lod::DrawCache::default();
        self.content.animation_sources.clear();
        self.content.animation_models.clear();
        self.content.selected_animation_resources.clear();
        self.gpu.mesh_cache.clear_selected();
        self.content.animation_content_version = None;
        self.gpu.animation_gpu.clear();
    }
    pub fn new(
        mesh_reads: Option<crate::content::ReadLane<static_glb::StaticModel>>,
        texture_reads: Option<crate::content::ReadLane<static_texture_source::Decoded>>,
    ) -> Self {
        Self {
            prepare_waterlines: true,
            content: crate::content::CpuContent::new(mesh_reads, texture_reads),
            gpu: gpu::DeviceResources::default(),
        }
    }
    pub fn reserve(&mut self, required: u64, derived_bytes: u64) -> Result<(), String> {
        let _cost = crate::render_timeline::sum_scope("budget.reserve");
        loop {
            if self
                .owned_bytes(true, derived_bytes)?
                .checked_add(required)
                .is_some_and(|total| total <= self.gpu.static_mesh_budget)
            {
                return Ok(());
            }
            if !self.evict_unused_static() && !self.gpu.animation_gpu.evict_unused() {
                return Err("STATIC_RESOURCE_GPU_BUDGET_EXCEEDED".into());
            }
        }
    }
    fn evict_unused_static(&mut self) -> bool {
        let Some((mesh, key)) = self.gpu.residency.evict() else {
            return false;
        };
        if mesh {
            self.gpu.mesh_cache.remove(&key);
        } else {
            self.gpu.texture_cache.remove(&key);
        }
        true
    }
    // Keep a small, charged LRU behind a changing camera. Scene replacement still
    // retires all unused leases; normal admission can evict these entries immediately.
    pub(crate) fn trim_camera_cache(&mut self) -> Result<(), String> {
        let selected = self.static_asset_gpu_payload_bytes(false)?;
        let limit = selected.saturating_add((self.gpu.static_mesh_budget/8).min(64*1024*1024));
        while self.static_asset_gpu_payload_bytes(true)? > limit && self.evict_unused_static() {}
        Ok(())
    }

    pub fn retire_unused_static(&mut self) {
        while self.evict_unused_static() {}
    }
    fn admit_static_entry(&mut self) -> Result<(), String> {
        while self.gpu.residency.full_with_pending(
            self.gpu.pending_meshes.len() + usize::from(self.gpu.pending_texture.is_some()),
        ) {
            if !self.evict_unused_static() {
                return Err("STATIC_RESOURCE_CACHE_ENTRY_BUDGET_EXCEEDED".into());
            }
        }
        Ok(())
    }
    pub fn owned_bytes(&self, include_unused: bool, derived_bytes: u64) -> Result<u64, String> {
        self.static_asset_gpu_payload_bytes(include_unused)?
            .checked_add(self.selected_animation_output_bytes()?)
            .and_then(|bytes| bytes.checked_add(derived_bytes))
            .ok_or_else(|| "STATIC_RESOURCE_GPU_BUDGET_OVERFLOW".into())
    }
    pub fn retain_static_resources<'a>(
        &mut self,
        input: impl Into<crate::visual::draw::DrawInput<'a>>,
    ) -> crate::gpu_wgpu::resource_demand::Changes {
        let input = input.into();
        let items = input.items();
        let changes = self.gpu.demand.update(input, &self.gpu.scene_texture_keys);
        if changes.statics {
            for item in items {
                if let RenderItem::Sprite(sprite) = item
                    && let Some(source) = &sprite.ui_raster
                    && source.key() == sprite.cache_key
                {
                    self.content
                        .ui_texture_sources
                        .insert(sprite.cache_key.clone(), source.weak());
                }
            }
        }
        let textures = &self.gpu.demand.textures;
        let meshes = &self.gpu.demand.meshes;
        self.content
            .ui_texture_sources
            .retain(|_, source| source.alive());
        self.gpu.texture_cache.retain(|key, _| {
            textures.contains(key.as_str())
                || self.content.ui_texture_sources.contains_key(key)
                || self.gpu.residency.contains(false, key)
        });
        self.gpu.glyph_atlas.prune(&self.gpu.texture_cache);
        if changes.statics {
            self.gpu.glyph_atlas.select(&self.gpu.demand.textures);
        }
        if let Some(lane) = &mut self.content.texture_reads
            && !self
                .gpu
                .texture_request
                .as_ref()
                .is_some_and(|r| r.resource.hash.is_some())
        {
            lane.retain(&textures);
        }
        self.gpu.residency.select(&meshes, &textures);
        for (key, p) in &mut self.gpu.pending_meshes {
            p.protect = meshes.contains(key.as_str());
        }
        if let Some(p) = &mut self.gpu.pending_texture {
            p.protect = textures.contains(p.request.resource.key.as_str());
        }
        self.gpu
            .pending_meshes
            .retain(|key, p| p.request.hash.is_some() || meshes.contains(key.as_str()));
        if self.gpu.pending_texture.as_ref().is_some_and(|p| {
            p.request.resource.hash.is_none() && !textures.contains(p.request.resource.key.as_str())
        }) {
            self.gpu.pending_texture = None;
        }
        if self.gpu.previous_scene_texture_keys != self.gpu.scene_texture_keys {
            for key in self
                .gpu
                .previous_scene_texture_keys
                .difference(&self.gpu.scene_texture_keys)
            {
                if textures.contains(key.as_str())
                    || self.content.ui_texture_sources.contains_key(key)
                {
                    continue;
                }
                if self
                    .gpu
                    .texture_request
                    .as_ref()
                    .is_some_and(|r| &r.resource.key == key)
                {
                    if let Some(lane) = &mut self.content.texture_reads {
                        lane.cancel();
                    }
                    self.gpu.texture_request = None;
                }
                if self
                    .gpu
                    .pending_texture
                    .as_ref()
                    .is_some_and(|p| &p.request.resource.key == key)
                {
                    self.gpu.pending_texture = None;
                }
                self.gpu.residency.remove_unselected(false, key);
                self.gpu.texture_cache.remove(key);
            }
            self.gpu
                .previous_scene_texture_keys
                .clone_from(&self.gpu.scene_texture_keys);
        }
        self.gpu.mesh_cache.retain(|key, _| {
            meshes.contains(key.as_str()) || self.gpu.residency.contains(true, key)
        });
        if let Some(lane) = &mut self.content.mesh_reads {
            let retired: Vec<_> = self
                .gpu
                .mesh_requests
                .iter()
                .filter(|(key, request)| request.hash.is_none() && !meshes.contains(key.as_str()))
                .map(|(key, _)| key.clone())
                .collect();
            for key in retired {
                lane.cancel_key(&key);
                self.gpu.mesh_requests.remove(&key);
            }
        }
        // Streamed resources leave residency when their final selected owner leaves.
        // Global draws and other cells protect the same immutable content key.
        let streamed_meshes = &self.gpu.demand.streamed_meshes;
        let streamed_textures = &self.gpu.demand.streamed_textures;
        for key in self.gpu.streamed_meshes.difference(&streamed_meshes) {
            if self.gpu.residency.selected(true, key) {
                continue;
            }
            self.gpu.pending_meshes.remove(key);
            if self.gpu.mesh_requests.remove(key).is_some() {
                if let Some(lane) = &mut self.content.mesh_reads {
                    lane.cancel_key(key);
                }
            }
            if self.gpu.residency.remove_unselected(true, key) {
                self.gpu.mesh_cache.remove(key);
                self.gpu.static_resource_work.streamed_meshes_released += 1;
            }
        }
        for key in self.gpu.streamed_textures.difference(&streamed_textures) {
            if self.gpu.residency.selected(false, key) {
                continue;
            }
            if self
                .gpu
                .pending_texture
                .as_ref()
                .is_some_and(|p| &p.request.resource.key == key)
            {
                self.gpu.pending_texture = None;
            }
            if self
                .gpu
                .texture_request
                .as_ref()
                .is_some_and(|r| &r.resource.key == key)
            {
                if let Some(lane) = &mut self.content.texture_reads {
                    lane.cancel();
                }
                self.gpu.texture_request = None;
            }
            if self.gpu.residency.remove_unselected(false, key) {
                self.gpu.texture_cache.remove(key);
                self.gpu.static_resource_work.streamed_textures_released += 1;
            }
        }
        if self.gpu.streamed_meshes != *streamed_meshes {
            self.gpu.streamed_meshes.clone_from(streamed_meshes);
        }
        if self.gpu.streamed_textures != *streamed_textures {
            self.gpu.streamed_textures.clone_from(streamed_textures);
        }
        changes
    }
    pub fn load_texture_in_space(
        &mut self,
        context: &mut UploadContext<'_>,
        cache_key: &str,
        project_path: &str,
        filter: wgpu::FilterMode,
        asset_root: &Path,
        expected_hash: Option<&str>,
        linear_data: bool,
    ) -> Result<bool, String> {
        if let Some(hash) = expected_hash {
            static_mesh_gpu::validate_hash(hash)?;
            let expected = if linear_data {
                native_material_images::image_key(project_path, hash)
            } else {
                static_texture_source::key(project_path, hash, filter)?
            };
            if expected != cache_key {
                return Err("RESOURCE_CACHE_IDENTITY_MISMATCH".into());
            }
        }
        self.finish_texture_read(context)?;
        if self.gpu.texture_cache.contains_key(cache_key) {
            self.gpu.residency.touch(false, cache_key);
            self.gpu.static_texture_work.cache_hits += 1;
            return Ok(true);
        }
        if self.gpu.pending_texture.is_some() {
            return Ok(false);
        }
        let available = self
            .gpu
            .static_mesh_budget
            .checked_sub(self.owned_bytes(false, context.derived.bytes()?)?)
            .ok_or("STATIC_RESOURCE_GPU_BUDGET_EXCEEDED")?;
        let max_dimension = context.device.limits().max_texture_dimension_2d;
        let image = if let Some(lane) = &mut self.content.texture_reads {
            let path = project_path.to_owned();
            let root = asset_root.to_path_buf();
            let hash = expected_hash.map(str::to_owned);
            let submitted = lane.work.submitted;
            let result = lane.poll(cache_key, move || {
                static_texture_source::decode(
                    &path,
                    &root,
                    hash.as_deref(),
                    available,
                    max_dimension,
                )
            });
            self.gpu.static_texture_work.read_attempts += lane.work.submitted - submitted;
            if lane.work.submitted != submitted {
                self.gpu.texture_request = Some(TextureRequest {
                    resource: MeshRequest {
                        key: cache_key.into(),
                        path: project_path.into(),
                        hash: expected_hash.map(str::to_owned),
                        template: None,
                    },
                    filter,
                    linear: linear_data,
                });
            }
            let Some(image) = result? else {
                return Ok(false);
            };
            self.gpu.texture_request = None;
            image
        } else {
            self.gpu.static_texture_work.read_attempts += 1;
            static_texture_source::decode(
                project_path,
                asset_root,
                expected_hash,
                available,
                max_dimension,
            )?
        };
        self.upload_texture(
            context,
            cache_key,
            project_path,
            expected_hash,
            filter,
            linear_data,
            image,
        )?;
        Ok(self.gpu.texture_cache.contains_key(cache_key))
    }
    fn upload_texture(
        &mut self,
        context: &mut UploadContext<'_>,
        cache_key: &str,
        project_path: &str,
        expected_hash: Option<&str>,
        filter: wgpu::FilterMode,
        linear_data: bool,
        image: static_texture_source::Decoded,
    ) -> Result<(), String> {
        self.gpu.static_texture_work.decoded_images += 1;
        let static_texture_source::Decoded {
            pixels: decoded,
            dimensions,
        } = image;
        // Meshes may have uploaded while CPU decoding was in flight. Re-admit
        // against live residency before creating any GPU texture or binding.
        let required = u64::from(dimensions[0]) * u64::from(dimensions[1]) * 4;
        if expected_hash.is_some() {
            self.admit_static_entry()?;
        }
        self.reserve(required, context.derived.bytes()?)?;
        if dimensions[0] == 0 || dimensions[1] == 0 {
            return Err(format!("sprite has zero dimensions: {project_path}"));
        }
        let image = image::RgbaImage::from_raw(dimensions[0], dimensions[1], decoded)
            .ok_or("STATIC_TEXTURE_PIXELS_INVALID")?;
        self.gpu.pending_texture = Some(uploads::Texture {
            admitted_at: crate::render_timeline::clock(),
            protect: true,
            request: TextureRequest {
                resource: MeshRequest {
                    key: cache_key.into(),
                    path: project_path.into(),
                    hash: expected_hash.map(str::to_owned),
                    template: None,
                },
                filter,
                linear: linear_data,
            },
            image,
            upload: Default::default(),
        });
        self.advance_uploads(context, self.content.texture_reads.is_none())
    }
    pub fn load_mesh(
        &mut self,
        context: &mut UploadContext<'_>,
        cache_key: &str,
        project_path: &str,
        asset_root: &Path,
        expected_hash: Option<&str>,
    ) -> Result<bool, String> {
        if let Some(hash) = expected_hash {
            if static_mesh_gpu::versioned_key(project_path, hash)? != cache_key {
                return Err("RESOURCE_CACHE_IDENTITY_MISMATCH".into());
            }
        }
        self.finish_mesh_read(context)?;
        if self.gpu.mesh_cache.contains_key(cache_key) {
            self.gpu.residency.touch(true, cache_key);
            self.gpu.static_resource_work.cache_hits += 1;
            return Ok(true);
        }
        if self.gpu.pending_meshes.contains_key(cache_key) {
            return Ok(false);
        }
        let mobile = cfg!(target_os = "android") && !self.prepare_waterlines;
        let ray = context.device.features().contains(wgpu::Features::EXPERIMENTAL_RAY_QUERY);
        let model = if let Some(lane) = &mut self.content.mesh_reads {
            let path = project_path.to_owned();
            let root = asset_root.to_path_buf();
            let hash = expected_hash.map(str::to_owned);
            let submitted = lane.work.submitted;
            let result = lane.request(cache_key, move || {
                static_mesh_gpu::read_upload_model_for_device(&path, &root, hash.as_deref(), mobile, ray)
            });
            self.gpu.static_resource_work.read_attempts += lane.work.submitted - submitted;
            if lane.work.submitted != submitted {
                self.gpu.mesh_requests.insert(
                    cache_key.into(),
                    MeshRequest {
                        key: cache_key.into(),
                        path: project_path.into(),
                        hash: expected_hash.map(str::to_owned),
                        template: None,
                    },
                );
            }
            result?;
            self.record_staging();
            return Ok(false);
        } else {
            // Noninteractive offscreen observations explicitly wait for complete output.
            self.gpu.static_resource_work.read_attempts += 1;
            static_mesh_gpu::read_upload_model_for_device(project_path, asset_root, expected_hash, mobile, ray)?
        };
        self.upload_mesh(context, cache_key, project_path, expected_hash, model)?;
        Ok(self.gpu.mesh_cache.contains_key(cache_key))
    }
    fn upload_mesh(
        &mut self,
        context: &mut UploadContext<'_>,
        cache_key: &str,
        project_path: &str,
        expected_hash: Option<&str>,
        model: static_glb::StaticModel,
    ) -> Result<(), String> {
        let _install = crate::render_timeline::scope("static-mesh.install");
        self.gpu.static_resource_work.decoded_models += 1;
        let admission = crate::render_timeline::scope("static-mesh.admission");
        let required = static_mesh_gpu::estimated_gpu_bytes(&model)?;
        self.gpu.upload_work.textures(cache_key, &model);
        if expected_hash.is_some() {
            self.admit_static_entry()?;
        }
        self.reserve(required, context.derived.bytes()?)?;
        drop(admission);
        let request = MeshRequest {
            key: cache_key.into(),
            path: project_path.into(),
            hash: expected_hash.map(str::to_owned),
            template: None,
        };
        self.gpu.pending_meshes.insert(
            cache_key.into(),
            uploads::Mesh {
                admitted_at: crate::render_timeline::clock(),
                protect: true,
                request,
                model,
                required,
                template: None,
                upload: static_mesh_gpu::upload::Upload::with_waterlines(self.prepare_waterlines),
                geometry: Default::default(),
            },
        );
        self.record_staging();
        self.advance_uploads(context, self.content.mesh_reads.is_none())
    }
    fn finish_mesh_read(&mut self, context: &mut UploadContext<'_>) -> Result<(), String> {
        self.advance_uploads(context, false)?;
        if self.gpu.pending_meshes.len() >= 2 {
            return Ok(());
        }
        if let Some(lane) = &mut self.content.mesh_reads
            && let Some((key, model)) = lane.take_ready()?
        {
            let request = self
                .gpu
                .mesh_requests
                .remove(&key)
                .ok_or("STATIC_RESOURCE_REQUEST_MISSING")?;
            if key != request.key {
                return Err("RESOURCE_CACHE_IDENTITY_MISMATCH".into());
            }
            let selected = self.gpu.residency.selected(true, &key);
            if let Some(base) = request.template {
                self.upload_surface(context, &key, &base, model)?;
            } else {
                self.upload_mesh(context, &key, &request.path, request.hash.as_deref(), model)?;
            }
            if !selected {
                if let Some(p) = self.gpu.pending_meshes.get_mut(&key) {
                    p.protect = false;
                }
                self.gpu.residency.unprotect(true, &key);
            }
        }
        Ok(())
    }
    fn finish_texture_read(&mut self, context: &mut UploadContext<'_>) -> Result<(), String> {
        self.advance_uploads(context, false)?;
        if let Some(lane) = &mut self.content.texture_reads
            && let Some((key, image)) = lane.take_ready()?
        {
            let request = self
                .gpu
                .texture_request
                .take()
                .ok_or("STATIC_RESOURCE_REQUEST_MISSING")?;
            if key != request.resource.key {
                return Err("RESOURCE_CACHE_IDENTITY_MISMATCH".into());
            }
            let selected = self.gpu.residency.selected(false, &key);
            self.upload_texture(
                context,
                &key,
                &request.resource.path,
                request.resource.hash.as_deref(),
                request.filter,
                request.linear,
                image,
            )?;
            if !selected {
                if let Some(p) = &mut self.gpu.pending_texture {
                    p.protect = false;
                }
                self.gpu.residency.unprotect(false, &key);
            }
        }
        Ok(())
    }
    pub fn finish_static_reads(&mut self, context: &mut UploadContext<'_>) -> Result<(), String> {
        self.finish_upload_turn();
        self.gpu.upload_budget = Default::default();
        self.finish_mesh_read(context)?;
        self.finish_texture_read(context)
    }
    pub fn load_surface(
        &mut self,
        context: &mut UploadContext<'_>,
        draw: &crate::visual::draw::MeshDraw,
        root: &Path,
    ) -> Result<bool, String> {
        let surface = draw.terrain.as_ref().ok_or("TERRAIN_SOURCE_MISSING")?;
        let path = draw
            .project_path
            .as_deref()
            .ok_or("TERRAIN_MATERIAL_UNSUPPORTED")?;
        if !self.load_mesh(
            context,
            &surface.base_key,
            path,
            root,
            draw.expected_hash.as_deref(),
        )? {
            return Ok(false);
        }
        if self.gpu.mesh_cache.contains_key(&surface.key) {
            self.gpu.residency.touch(true, &surface.key);
            return Ok(true);
        }
        if self.gpu.pending_meshes.contains_key(&surface.key) {
            return Ok(false);
        }
        let model = if let Some(lane) = &mut self.content.mesh_reads {
            let input = surface.clone();
            let submitted = lane.work.submitted;
            let result = lane.request(&surface.key, move || crate::visual::terrain::model(&input));
            if lane.work.submitted != submitted {
                self.gpu.mesh_requests.insert(
                    surface.key.clone(),
                    MeshRequest {
                        key: surface.key.clone(),
                        path: path.into(),
                        hash: Some(surface.hash.clone()),
                        template: Some(surface.base_key.clone()),
                    },
                );
            }
            result?;
            self.record_staging();
            return Ok(false);
        } else {
            crate::visual::terrain::model(surface)?
        };
        self.upload_surface(context, &surface.key, &surface.base_key, model)?;
        Ok(self.gpu.mesh_cache.contains_key(&surface.key))
    }
    fn upload_surface(
        &mut self,
        context: &mut UploadContext<'_>,
        key: &str,
        base: &str,
        model: static_glb::StaticModel,
    ) -> Result<(), String> {
        let template = self
            .gpu
            .mesh_cache
            .get(base)
            .ok_or("TERRAIN_TEMPLATE_RETIRED")?
            .clone();
        static_mesh_gpu::validate_surface(&template, &model)?;
        let required = static_mesh_gpu::surface_gpu_bytes(&model)?;
        // Admission may evict unused entries. Keep the shared payload charged
        // while installing an in-flight surface whose selection has changed.
        let selected = self.gpu.residency.selected(true, base);
        self.gpu.residency.touch(true, base);
        let admitted = self
            .admit_static_entry()
            .and_then(|_| self.reserve(required, context.derived.bytes()?));
        if !selected {
            self.gpu.residency.unprotect(true, base);
        }
        admitted?;
        self.gpu.pending_meshes.insert(
            key.into(),
            uploads::Mesh {
                admitted_at: crate::render_timeline::clock(),
                protect: true,
                request: MeshRequest {
                    key: key.into(),
                    path: base.into(),
                    hash: Some(key.into()),
                    template: Some(base.into()),
                },
                model,
                required,
                template: Some(template),
                upload: static_mesh_gpu::upload::Upload::with_waterlines(self.prepare_waterlines),
                geometry: Default::default(),
            },
        );
        self.record_staging();
        self.advance_uploads(context, self.content.mesh_reads.is_none())
    }
    pub fn selected_animation_output_bytes(&self) -> Result<u64, String> {
        let _cost = crate::render_timeline::sum_scope("budget.animation-outputs");
        self.gpu.mesh_cache.selected_bytes()
    }
    pub fn static_asset_gpu_payload_bytes(&self, include_unused: bool) -> Result<u64, String> {
        self.static_asset_gpu_payload_bytes_with_atlas(include_unused, self.gpu.glyph_atlas.payload_bytes())
    }
    /// Existing owner observations exclude queue-owned staging/retiring leases.
    /// Admission continues to use the complete tracked payload above.
    pub(crate) fn observed_owned_bytes(&self, derived_bytes:u64)->Result<u64,String> {
        self.static_asset_gpu_payload_bytes_with_atlas(true,self.gpu.glyph_atlas.owned_page_bytes())?
            .checked_add(self.selected_animation_output_bytes()?)
            .and_then(|bytes|bytes.checked_add(derived_bytes))
            .ok_or_else(||"STATIC_RESOURCE_GPU_BUDGET_OVERFLOW".into())
    }
    fn static_asset_gpu_payload_bytes_with_atlas(&self, include_unused:bool, atlas_bytes:u64)->Result<u64,String> {
        let _cost = crate::render_timeline::sum_scope("budget.static-assets");
        let mut allocations = BTreeSet::new();
        self.gpu
            .mesh_cache
            .iter()
            .filter(|(key, _)| {
                include_unused
                    || !self.gpu.residency.contains(true, key)
                    || self.gpu.residency.selected(true, key)
            })
            .map(|(_, value)| value)
            .chain(
                self.gpu
                    .animation_gpu
                    .bindings
                    .iter()
                    .filter(|(key, _)| include_unused || self.gpu.animation_gpu.is_used(key))
                    .map(|(_, binding)| binding),
            )
            .chain(
                self.gpu
                    .pending_meshes
                    .values()
                    .filter_map(|p| p.template.as_ref()),
            )
            .flat_map(|binding| binding.payload_allocations())
            .filter(|(id, _)| allocations.insert(Arc::as_ptr(id)))
            .map(|(_, bytes)| bytes)
            .chain(
                self.gpu
                    .texture_cache
                    .iter()
                    .filter(|(key, _)| !self.gpu.glyph_atlas.contains(key))
                    .filter(|(key, _)| {
                        include_unused
                            || !self.gpu.residency.contains(false, key)
                            || self.gpu.residency.selected(false, key)
                    })
                    .map(|(_, binding)| {
                        u64::from(binding.dimensions[0]) * u64::from(binding.dimensions[1]) * 4
                    }),
            )
            .chain(self.gpu.pending_meshes.values().map(|p| p.required))
            .chain(std::iter::once(atlas_bytes))
            .chain(self.gpu.animation_gpu.pending.values().map(|p| p.required))
            .chain(
                self.gpu
                    .pending_texture
                    .iter()
                    .map(|p| p.image.as_raw().len() as u64),
            )
            .try_fold(0u64, |total, bytes| total.checked_add(bytes))
            .ok_or_else(|| "STATIC_RESOURCE_GPU_BUDGET_OVERFLOW".into())
    }
}
