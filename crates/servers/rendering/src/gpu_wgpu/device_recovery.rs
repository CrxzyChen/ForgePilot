use super::{Renderer, content::ReadLane};

#[derive(Default)]
pub struct Recovery {
    lane: ReadLane<Renderer>,
    pending: bool,
    attempts: u32,
    closed: bool,
}
impl Recovery {
    pub fn close(&mut self) {
        if self.closed {
            return;
        }
        self.closed = true;
        self.pending = false;
        self.lane.wake = None;
        self.lane.cancel();
    }
    pub fn attempts(&self) -> u32 {
        self.attempts
    }
    pub fn pending(&self) -> bool {
        self.pending
    }
    pub fn begin(&mut self, mut previous: Renderer) -> Result<(), String> {
        if self.closed {
            return Err("RENDER_DEVICE_RECOVERY_CLOSED".into());
        }
        if self.pending {
            return Err("RENDER_DEVICE_RECOVERY_PENDING".into());
        }
        if !previous.graphics.health.lost() {
            return Err("RENDER_DEVICE_NOT_LOST".into());
        }
        if self.attempts >= 3 {
            return Err("RENDER_DEVICE_RECOVERY_LIMIT".into());
        }
        self.attempts += 1;
        let features=previous.feature_selection.as_ref().map(|s|s.requested.clone());
        let instance = previous.graphics.instance.clone();
        let window = previous.graphics.window.clone();
        // The window-owned surface is reusable across devices. Acquiring a new
        // raw window handle on a worker is not supported by winit on Windows.
        let surface = previous.graphics.surface.take();
        let capture = previous
            .graphics
            .config
            .usage
            .contains(wgpu::TextureUsages::COPY_SRC);
        let (width, height) = (
            previous.graphics.config.width,
            previous.graphics.config.height,
        );
        let budget = previous.scene.resources.gpu.static_mesh_budget;
        let live_gpu_diagnostics = previous.live_gpu_diagnostics;
        let gpu_profile_limit = previous.gpu_profile.as_ref().map(|profile| profile.limit);
        let generation = previous
            .graphics
            .device_generation
            .checked_add(1)
            .ok_or("RENDER_DEVICE_GENERATION_EXHAUSTED")?;
        let wake = previous.graphics.wake.clone();
        self.lane.wake = wake.as_ref().map(|w| w.0.clone());
        // Transfer CPU leases independently of the GPU generation. Requests that
        // depend on old GPU templates/uploads are cancelled before the handoff.
        previous.scene.resources.cancel_device_requests();
        let mut content = std::mem::take(&mut previous.scene.resources.content);
        let selected_deformations = previous.scene.selected_animation_deformations;
        let selected_held_parts = previous.scene.selected_animation_held_parts;
        previous.release_presentation_resources();
        // GPU resource bindings are discarded; the presentation surface will
        // be configured with the new device by the creation routine.
        drop(previous);
        self.lane.poll("device-recovery", move || {
            let mut next = pollster::block_on(Renderer::create_selected(
                instance,
                window,
                surface,
                capture,
                width,
                height,
                gpu_profile_limit,
                live_gpu_diagnostics,
                features,
            ))
            .map_err(|error| format!("RENDER_DEVICE_RECOVERY_FAILED: {error}"))?;
            // Reading policy belongs to the new consumer, independently of
            // immutable content lifetime. Offscreen rendering stays synchronous
            // even if a test/previous consumer supplied a temporary read lane.
            // Dropping its cancelled receiver cannot release a running Pool task:
            // the process-wide pool retains that work until actual completion.
            // Ordinary window consumers keep the original bounded lane slots.
            if next.scene.resources.content.mesh_reads.is_none() {
                content.mesh_reads = None;
            } else if content.mesh_reads.is_none() {
                content.mesh_reads = next.scene.resources.content.mesh_reads.take();
            }
            if next.scene.resources.content.texture_reads.is_none() {
                content.texture_reads = None;
            } else if content.texture_reads.is_none() {
                content.texture_reads = next.scene.resources.content.texture_reads.take();
            }
            next.scene.resources.content = content;
            if let Some(wake) = wake {
                next.set_wake(wake);
            }
            next.scene.resources.gpu.static_mesh_budget = budget;
            next.graphics.device_generation = generation;
            next.scene.selected_animation_deformations = selected_deformations;
            next.scene.selected_animation_held_parts = selected_held_parts;
            Ok(next)
        })?;
        self.pending = true;
        Ok(())
    }
    pub fn poll(&mut self) -> Result<Option<Renderer>, String> {
        if self.closed {
            return Err("RENDER_DEVICE_RECOVERY_CLOSED".into());
        }
        if !self.pending {
            return Ok(None);
        }
        match self.lane.poll("device-recovery", || {
            Err("RENDER_DEVICE_RECOVERY_STATE".into())
        }) {
            Ok(Some(renderer)) => {
                self.pending = false;
                Ok(Some(renderer))
            }
            Ok(None) => Ok(None),
            Err(error) => {
                self.pending = false;
                Err(error)
            }
        }
    }
}

impl Drop for Recovery {
    fn drop(&mut self) {
        self.close();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        sync::mpsc,
        time::{Duration, Instant},
    };

    #[test]
    #[ignore = "requires actual GPU and explicit artifact directory"]
    fn device_recovery_close_prunes_pending_creation() {
        let pool = ai_game_resources::pool::shared().unwrap();
        let before = pool.snapshot().pruned_cancelled;
        let (started, ready) = mpsc::channel();
        let mut holders = Vec::new();
        let mut releases = Vec::new();
        for index in 0..ai_game_resources::pool::WORKERS {
            let (release, held) = mpsc::channel();
            let started = started.clone();
            let mut lane = ReadLane::default();
            lane.poll(&format!("held-{index}"), move || {
                started.send(()).unwrap();
                held.recv().unwrap();
                Ok(())
            })
            .unwrap();
            holders.push(lane);
            releases.push(release);
        }
        for _ in 0..ai_game_resources::pool::WORKERS {
            ready.recv_timeout(Duration::from_secs(5)).unwrap();
        }
        let renderer = pollster::block_on(Renderer::offscreen(32, 32)).unwrap();
        renderer.graphics.health.destroy(&renderer.graphics.device);
        let mut recovery = Recovery::default();
        recovery.begin(renderer).unwrap();
        assert_eq!(pool.snapshot().queued, 1);
        assert!(recovery.pending());
        recovery.close();
        recovery.close();
        assert!(!recovery.pending());
        assert_eq!(recovery.attempts(), 1);
        assert_eq!(recovery.lane.work.cancelled, 1);
        assert_eq!(recovery.lane.work.delivered, 0);
        assert_eq!(
            recovery.poll().unwrap_err(),
            "RENDER_DEVICE_RECOVERY_CLOSED"
        );
        assert_eq!(pool.snapshot().queued, 0);
        assert_eq!(pool.snapshot().active, ai_game_resources::pool::WORKERS);
        assert_eq!(pool.snapshot().pruned_cancelled - before, 1);
        let renderer = pollster::block_on(Renderer::offscreen(32, 32)).unwrap();
        assert_eq!(
            recovery.begin(renderer).unwrap_err(),
            "RENDER_DEVICE_RECOVERY_CLOSED"
        );
        assert_eq!(recovery.attempts(), 1);
        drop(holders);
        for release in releases {
            release.send(()).unwrap();
        }
        let deadline = Instant::now() + Duration::from_secs(5);
        while pool.snapshot().active != 0 {
            assert!(Instant::now() < deadline);
            std::thread::yield_now();
        }
        assert_eq!(pool.snapshot().queued, 0);
        if let Ok(root) = std::env::var("AIGAME_STATIC_RESOURCE_ARTIFACTS") {
            std::fs::create_dir_all(&root).unwrap();
            std::fs::write(
                std::path::Path::new(&root).join("recovery-close.json"),
                serde_json::to_vec_pretty(&pool.snapshot()).unwrap(),
            )
            .unwrap();
        }
    }
}
