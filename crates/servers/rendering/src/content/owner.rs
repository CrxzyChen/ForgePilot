//! CPU leases outlive a GPU generation; content replacement and final release own retirement.
use crate::{animation_selected_resources, static_glb, static_texture_source, ui_raster_v2};
use std::collections::BTreeMap;
#[derive(Debug)]
pub struct CpuContent {
    pub ui_texture_sources: BTreeMap<String, ui_raster_v2::WeakSource>,
    pub mesh_reads: Option<crate::content::ReadLane<static_glb::StaticModel>>,
    pub texture_reads: Option<crate::content::ReadLane<static_texture_source::Decoded>>,
    pub animation_sources: ai_game_resources::source_cache::SourceCache<
        crate::content::animation_resource::AnimationResource,
    >,
    pub animation_models:
        ai_game_resources::model_cache::ModelCache<crate::content::static_glb::StaticModel>,
    pub selected_animation_resources: animation_selected_resources::Resources,
    pub animation_content_version: Option<String>,
    pub light_probes: super::light_probes::Cache,
    pub reflection_probes: super::reflection_probes::Cache,
}
impl Default for CpuContent {
    fn default() -> Self {
        Self::new(None, None)
    }
}
impl CpuContent {
    pub fn new(
        mesh_reads: Option<super::ReadLane<static_glb::StaticModel>>,
        texture_reads: Option<super::ReadLane<static_texture_source::Decoded>>,
    ) -> Self {
        let asynchronous = mesh_reads.is_some() || texture_reads.is_some();
        let mut selected_animation_resources = animation_selected_resources::Resources::default();
        if mesh_reads.is_some() {
            selected_animation_resources.enable_background();
        }
        Self {
            ui_texture_sources: BTreeMap::new(),
            mesh_reads,
            texture_reads,
            animation_sources: ai_game_resources::source_cache::SourceCache::<
                crate::content::animation_resource::AnimationResource,
            >::default(),
            animation_models: ai_game_resources::model_cache::ModelCache::<
                crate::content::static_glb::StaticModel,
            >::default(),
            selected_animation_resources,
            animation_content_version: None,
            light_probes: super::light_probes::Cache::new(asynchronous),
            reflection_probes: super::reflection_probes::Cache::new(asynchronous),
        }
    }
}

#[cfg(test)]
mod tests {
    use std::sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
        mpsc,
    };
    use std::time::{Duration, Instant};

    #[test]
    fn device_handoff_preserves_cancelled_lane_capacity_until_worker_finishes() {
        let mut resources = crate::render_resources::RenderResources::new(
            Some(super::super::ReadLane::default()),
            None,
        );
        resources.content.animation_content_version = Some("session-content-7".into());
        let (started, ready) = mpsc::channel();
        let (release, done) = mpsc::channel();
        resources
            .content
            .mesh_reads
            .as_mut()
            .unwrap()
            .request("old-device-template", move || {
                started.send(()).unwrap();
                done.recv_timeout(Duration::from_secs(10)).unwrap();
                Err("OLD_GPU_RESULT_MUST_NOT_PUBLISH".into())
            })
            .unwrap();
        ready.recv_timeout(Duration::from_secs(10)).unwrap();
        assert_eq!(resources.cancel_device_requests(), (1, 0));
        let mut content = std::mem::take(&mut resources.content);
        resources.clear_static();
        resources.clear_animation();
        assert_eq!(
            content.animation_content_version.as_deref(),
            Some("session-content-7")
        );
        let lane = content.mesh_reads.as_mut().unwrap();
        let ran = Arc::new(AtomicBool::new(false));
        let marker = ran.clone();
        lane.request("new-device", move || {
            marker.store(true, Ordering::Release);
            Err("NEW_CPU_RESULT".into())
        })
        .unwrap();
        assert!(!ran.load(Ordering::Acquire));
        assert_eq!(lane.work.submitted, 1);
        assert!(lane.take_ready().unwrap().is_none());
        release.send(()).unwrap();
        let deadline = Instant::now() + Duration::from_secs(10);
        loop {
            assert!(Instant::now() < deadline);
            lane.request("new-device", || Err("NEW_CPU_RESULT".into()))
                .unwrap();
            match lane.take_ready() {
                Err(error) => {
                    assert_eq!(error, "NEW_CPU_RESULT");
                    break;
                }
                Ok(None) => std::thread::sleep(Duration::from_millis(1)),
                Ok(Some(_)) => panic!("cancelled old result escaped"),
            }
        }
        assert_eq!(lane.work.cancelled, 1);
        assert_eq!(lane.work.discarded, 1);
        assert_eq!(lane.work.delivered, 1);
        assert_eq!(lane.work.peak_in_flight, 1);
    }
}
