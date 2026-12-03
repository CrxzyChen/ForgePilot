//! Device-owned cold skinning pipelines. Ordinary frame preparation never compiles.
use crate::{
    animation_skinning::{GpuSkinner, PIPELINE_PREPARATION_STEPS, PipelinePreparation},
    content::ReadLane,
};
use ai_game_platform_drivers::graphics::Health;
use std::sync::Arc;

#[derive(Clone, Debug, PartialEq, Eq)]
struct Identity {
    device: wgpu::Device,
    generation: u64,
}
#[derive(Debug)]
struct Prepared {
    identity: Identity,
    epoch: u64,
    skinner: GpuSkinner,
}
#[derive(Debug)]
enum State {
    Idle,
    Pending { key: String, submitted: bool },
    Ready(GpuSkinner),
    Failed(String),
}
#[derive(Debug)]
pub struct Slot {
    asynchronous: bool,
    identity: Option<Identity>,
    epoch: u64,
    state: State,
    jobs: ReadLane<Prepared>,
    installed: u64,
}
impl Slot {
    pub fn new(asynchronous: bool) -> Self {
        Self {
            asynchronous,
            identity: None,
            epoch: 0,
            state: State::Idle,
            jobs: ReadLane::default(),
            installed: 0,
        }
    }
    pub fn set_wake(&mut self, wake: Arc<dyn Fn() + Send + Sync>) {
        self.jobs.wake = Some(wake);
    }
    pub fn prepare(
        &mut self,
        device: &wgpu::Device,
        generation: u64,
        health: &Health,
        required: bool,
    ) -> Result<bool, String> {
        if self
            .identity
            .as_ref()
            .is_none_or(|owner| owner.device != *device || owner.generation != generation)
        {
            self.retire();
            self.identity = Some(Identity {
                device: device.clone(),
                generation,
            });
        }
        if health.lost() {
            return self.fail("RENDER_DEVICE_LOST".into());
        }
        if !required {
            if matches!(self.state, State::Pending { .. }) {
                self.cancel_pending();
                self.state = State::Idle;
            }
            // Reap completed cancellations while preserving the lane's occupied
            // slot until the captured candidate and device have actually dropped.
            self.jobs.take_ready()?;
            return Ok(true);
        }
        match &self.state {
            State::Ready(_) => return Ok(true),
            State::Failed(error) => return Err(error.clone()),
            State::Pending {
                key,
                submitted: true,
            } => {
                let key = key.clone();
                let result = self.jobs.take_ready();
                return match result {
                    Ok(Some((received, prepared))) if received == key => {
                        self.install(prepared, health)
                    }
                    Ok(Some(_)) => self.fail("ANIMATION_PIPELINE_RESULT_KEY_MISMATCH".into()),
                    Ok(None) => Ok(false),
                    Err(error) => self.fail(error),
                };
            }
            State::Idle
            | State::Pending {
                submitted: false, ..
            } => {}
        }
        let identity = self.identity.as_ref().unwrap().clone();
        let epoch = self.epoch;
        let key = format!("animation-pipeline:{}:{epoch}", identity.generation);
        let observed_health = health.clone();
        let mut preparation = PipelinePreparation::default();
        let mut compile = move || {
            checked_step(&identity.device, &observed_health, || {
                preparation.step(&identity.device)
            })
            .map(|value| {
                value.map(|skinner| Prepared {
                    identity: identity.clone(),
                    epoch,
                    skinner,
                })
            })
        };
        if !self.asynchronous {
            // Explicit complete/offscreen callers retain their existing contract.
            let result = loop {
                match compile() {
                    Ok(Some(prepared)) => break Ok(prepared),
                    Ok(None) => {}
                    Err(error) => break Err(error),
                }
            };
            return match result {
                Ok(prepared) => self.install(prepared, health),
                Err(error) => self.fail(error),
            };
        }
        let submitted_before = self.jobs.work.submitted;
        match self
            .jobs
            .poll_steps(&key, PIPELINE_PREPARATION_STEPS, compile)
        {
            Ok(Some(prepared)) => self.install(prepared, health),
            Ok(None) => {
                // A cancelled, still-running candidate keeps the only slot. Only
                // retry submission when it was not admitted; do not rebuild the
                // closure or clone the device on every pending frame.
                self.state = State::Pending {
                    key,
                    submitted: self.jobs.work.submitted != submitted_before,
                };
                self.jobs.wake_if_idle();
                Ok(false)
            }
            Err(error) => self.fail(error),
        }
    }
    fn install(&mut self, prepared: Prepared, health: &Health) -> Result<bool, String> {
        if health.lost() {
            return self.fail("RENDER_DEVICE_LOST".into());
        }
        if self.identity.as_ref() != Some(&prepared.identity) || self.epoch != prepared.epoch {
            return self.fail("ANIMATION_PIPELINE_STALE_RESULT".into());
        }
        self.state = State::Ready(prepared.skinner);
        self.installed += 1;
        Ok(true)
    }
    fn fail(&mut self, error: String) -> Result<bool, String> {
        self.cancel_pending();
        self.state = State::Failed(error.clone());
        Err(error)
    }
    fn cancel_pending(&mut self) {
        self.jobs.cancel();
        self.epoch = self.epoch.wrapping_add(1);
    }
    pub fn ready(&self) -> Result<&GpuSkinner, String> {
        match &self.state {
            State::Ready(skinner) => Ok(skinner),
            State::Failed(error) => Err(error.clone()),
            _ => Err("ANIMATION_PIPELINE_NOT_READY".into()),
        }
    }
    pub fn retire(&mut self) {
        self.cancel_pending();
        self.state = State::Idle;
        self.identity = None;
    }
    /// A new scene cannot consume an old pending result. Complete pipelines are
    /// immutable device resources and do not need rebuilding after load/restore.
    pub fn fence_pending(&mut self) {
        self.cancel_pending();
        if !matches!(self.state, State::Ready(_)) {
            self.state = State::Idle;
        }
    }
    pub fn observation(&self) -> serde_json::Value {
        serde_json::json!({
            "state": match self.state { State::Idle => "idle", State::Pending { .. } => "pending", State::Ready(_) => "ready", State::Failed(_) => "failed" },
            "generation": self.identity.as_ref().map(|owner| owner.generation),
            "epoch": self.epoch,
            "installed": self.installed,
            "jobs": self.jobs.work,
            "pipeline_limit": 6,
            "shader_limit": 3,
            "step_limit": PIPELINE_PREPARATION_STEPS,
        })
    }
}

fn checked_step<T>(
    device: &wgpu::Device,
    health: &Health,
    operation: impl FnOnce() -> Result<T, String>,
) -> Result<T, String> {
    if health.lost() {
        return Err("RENDER_DEVICE_LOST".into());
    }
    // WGPU 30 error-scope guards are thread-local and !Send. Create and pop all
    // scopes inside this invocation, before the executor may yield to a worker.
    let oom = device.push_error_scope(wgpu::ErrorFilter::OutOfMemory);
    let internal = device.push_error_scope(wgpu::ErrorFilter::Internal);
    let validation = device.push_error_scope(wgpu::ErrorFilter::Validation);
    let result = operation();
    let error_check = crate::render_timeline::resource_scope("animation.pipeline.error-check");
    let errors = [
        pollster::block_on(validation.pop()),
        pollster::block_on(internal.pop()),
        pollster::block_on(oom.pop()),
    ];
    drop(error_check);
    if health.lost() {
        return Err("RENDER_DEVICE_LOST".into());
    }
    if let Some(error) = errors.into_iter().flatten().next() {
        return Err(format!("ANIMATION_PIPELINE_GPU_ERROR: {error}"));
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{Duration, Instant};

    fn device(adapter: &wgpu::Adapter) -> (wgpu::Device, Health) {
        let (device, _) = pollster::block_on(adapter.request_device(&Default::default())).unwrap();
        let health = Health::attach(&device);
        (device, health)
    }
    fn finish(slot: &mut Slot, device: &wgpu::Device, health: &Health, generation: u64) {
        let deadline = Instant::now() + Duration::from_secs(20);
        while !slot.prepare(device, generation, health, true).unwrap() {
            assert!(
                Instant::now() < deadline,
                "pipeline preparation did not finish"
            );
            std::thread::sleep(Duration::from_millis(2));
        }
    }

    #[test]
    #[ignore = "actual GPU; device-owned stepped cold pipelines and cancellation"]
    fn background_pipeline_demand_device_fence_and_retirement() {
        fn send_sync<T: Send + Sync>() {}
        send_sync::<wgpu::Device>();
        send_sync::<GpuSkinner>();
        let instance = wgpu::Instance::default();
        let adapter = pollster::block_on(instance.request_adapter(&Default::default())).unwrap();
        let (first, first_health) = device(&adapter);
        let mut slot = Slot::new(true);
        assert!(slot.prepare(&first, 1, &first_health, false).unwrap());
        assert_eq!(slot.jobs.work.submitted, 0);
        assert!(!slot.prepare(&first, 1, &first_health, true).unwrap());
        assert!(slot.ready().is_err());
        assert_eq!(slot.jobs.work.submitted, 1);
        finish(&mut slot, &first, &first_health, 1);
        let installed = slot.installed;
        let address = slot.ready().unwrap() as *const GpuSkinner;
        slot.fence_pending();
        for _ in 0..4 {
            assert!(slot.prepare(&first, 1, &first_health, false).unwrap());
            assert!(slot.prepare(&first, 1, &first_health, true).unwrap());
            assert_eq!(slot.ready().unwrap() as *const GpuSkinner, address);
        }
        assert_eq!(slot.installed, installed);
        assert_eq!(slot.jobs.work.submitted, 1);

        // Distinct devices can have the same numeric generation. Identity still
        // fences the previous ready result and never returns its GPU objects.
        let (second, second_health) = device(&adapter);
        assert!(!slot.prepare(&second, 1, &second_health, true).unwrap());
        assert!(slot.ready().is_err());
        finish(&mut slot, &second, &second_health, 1);
        assert_eq!(slot.installed, installed + 1);
        assert_eq!(slot.identity.as_ref().unwrap().device, second);

        // Cancel before consumption, including when the worker finished early.
        assert!(!slot.prepare(&second, 2, &second_health, true).unwrap());
        slot.fence_pending();
        assert!(slot.ready().is_err());
        assert!(slot.prepare(&second, 2, &second_health, false).unwrap());
        finish(&mut slot, &second, &second_health, 2);
        assert!(slot.jobs.work.cancelled >= 1);
        assert!(slot.jobs.work.discarded >= 1);
        assert_eq!(slot.jobs.work.peak_in_flight, 1);

        let old_identity = slot.identity.clone().unwrap();
        let old_epoch = slot.epoch;
        let State::Ready(old_skinner) = std::mem::replace(&mut slot.state, State::Idle) else {
            panic!("expected complete candidate");
        };
        slot.fence_pending();
        let stale = Prepared {
            identity: old_identity,
            epoch: old_epoch,
            skinner: old_skinner,
        };
        assert_eq!(
            slot.install(stale, &second_health).unwrap_err(),
            "ANIMATION_PIPELINE_STALE_RESULT"
        );
        let submitted = slot.jobs.work.submitted;
        assert_eq!(
            slot.prepare(&second, 2, &second_health, true).unwrap_err(),
            "ANIMATION_PIPELINE_STALE_RESULT"
        );
        assert_eq!(slot.jobs.work.submitted, submitted);
        slot.retire();
        assert!(slot.identity.is_none());
        assert!(slot.ready().is_err());
        assert_eq!(slot.observation()["state"], "idle");
    }

    #[test]
    #[ignore = "actual GPU; background validation failure is sticky and device loss propagates"]
    fn background_pipeline_gpu_failure_is_sticky() {
        let instance = wgpu::Instance::default();
        let adapter = pollster::block_on(instance.request_adapter(&Default::default())).unwrap();
        let (device, health) = device(&adapter);
        let mut slot = Slot::new(true);
        assert!(slot.prepare(&device, 1, &health, false).unwrap());
        let invalid_device = device.clone();
        let invalid_health = health.clone();
        let key = "invalid-animation-pipeline";
        assert!(
            slot.jobs
                .poll_steps(key, 1, move || {
                    checked_step(&invalid_device, &invalid_health, || {
                        invalid_device.create_shader_module(wgpu::ShaderModuleDescriptor {
                            label: Some("animation-pipeline-invalid-fixture"),
                            source: wgpu::ShaderSource::Wgsl("not valid WGSL".into()),
                        });
                        Ok(None::<Prepared>)
                    })
                })
                .unwrap()
                .is_none()
        );
        slot.state = State::Pending {
            key: key.into(),
            submitted: true,
        };
        let deadline = Instant::now() + Duration::from_secs(20);
        let error = loop {
            match slot.prepare(&device, 1, &health, true) {
                Ok(false) => {
                    assert!(Instant::now() < deadline);
                    std::thread::sleep(Duration::from_millis(2));
                }
                Ok(true) => panic!("invalid shader was installed"),
                Err(error) => break error,
            }
        };
        assert!(
            error.starts_with("ANIMATION_PIPELINE_GPU_ERROR:"),
            "{error}"
        );
        let submitted = slot.jobs.work.submitted;
        assert_eq!(slot.prepare(&device, 1, &health, true).unwrap_err(), error);
        assert_eq!(slot.jobs.work.submitted, submitted);

        // Error scopes were popped on the worker and did not contaminate a
        // subsequent complete/offscreen preparation on the calling thread.
        let mut complete = Slot::new(false);
        assert!(complete.prepare(&device, 1, &health, true).unwrap());
        assert_eq!(complete.jobs.work.submitted, 0);
        health.destroy(&device);
        assert_eq!(
            complete.prepare(&device, 1, &health, true).unwrap_err(),
            "RENDER_DEVICE_LOST"
        );
        assert!(complete.ready().is_err());
        assert_eq!(complete.observation()["state"], "failed");
    }
}
