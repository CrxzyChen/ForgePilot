//! Bounded, version-keyed background CPU resources; polling never waits for I/O.
use crate::context::{JobContext, NoContext, ReadTiming};
use std::collections::{BTreeMap, BTreeSet};
use std::sync::{
    Arc,
    atomic::{AtomicBool, Ordering},
    mpsc::{self, Receiver, TryRecvError},
};

struct Job<T, R> {
    key: String,
    sequence: u64,
    ready: Option<(Result<T, String>, Option<R>)>,
    cancelled: Arc<AtomicBool>,
    receiver: Option<Receiver<(Result<T, String>, Option<R>)>>,
    finished: Arc<AtomicBool>,
}
#[derive(Debug, Default, serde::Serialize)]
pub struct Work {
    pub submitted: u64,
    pub delivered: u64,
    pub cancelled: u64,
    pub discarded: u64,
    pub peak_in_flight: usize,
}
pub struct ReadLane<T, C: JobContext = NoContext> {
    active: BTreeMap<String, Job<T, C::Timing>>,
    capacity: usize,
    capacity_wait: bool,
    pub work: Work,
    pub wake: Option<Arc<dyn Fn() + Send + Sync>>,
}
impl<T, C: JobContext> std::fmt::Debug for ReadLane<T, C> {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("ReadLane")
            .field("active", &self.active.keys().collect::<Vec<_>>())
            .field("capacity", &self.capacity)
            .field("work", &self.work)
            .finish_non_exhaustive()
    }
}
impl<T, C: JobContext> Default for ReadLane<T, C> {
    fn default() -> Self {
        Self {
            active: BTreeMap::new(),
            capacity: 1,
            capacity_wait: false,
            work: Work::default(),
            wake: None,
        }
    }
}
impl<T: Send + 'static, C: JobContext> ReadLane<T, C> {
    /// Mesh reads reuse both existing pool workers. Other consumers retain the
    /// single-slot contract; cancelled but unfinished jobs still occupy a slot.
    pub fn mesh_batch() -> Self {
        let mut lane = Self::default();
        lane.capacity = super::pool::WORKERS;
        lane
    }
    pub fn wake_if_idle(&mut self) {
        // A later draw may have consumed a result after an earlier draw missed
        // a full batch. Retry that demand once, not every frame with a free slot.
        let retry = std::mem::take(&mut self.capacity_wait) || self.active.is_empty();
        if retry
            && self.active.len() < self.capacity
            && let Some(wake) = &self.wake
        {
            wake();
        }
    }
    pub fn retain<S: std::borrow::Borrow<str> + Ord>(&mut self, keys: &BTreeSet<S>) {
        let retired: Vec<_> = self
            .active
            .keys()
            .filter(|key| !keys.contains(key.as_str()))
            .cloned()
            .collect();
        for key in retired {
            self.cancel_key(&key);
        }
    }
    pub fn cancel(&mut self) {
        for key in self.active.keys().cloned().collect::<Vec<_>>() {
            self.cancel_key(&key);
        }
    }
    pub fn cancel_key(&mut self, key: &str) {
        if let Some(job) = self.active.get_mut(key) {
            if !job.cancelled.swap(true, Ordering::AcqRel) {
                self.work.cancelled += 1;
            }
            // Release already queued CPU payloads immediately. Keep only completion
            // state until the worker exits so cancellation cannot open another slot.
            job.receiver.take();
            job.ready.take();
            crate::pool::cancel(&job.cancelled);
        }
    }
    pub fn poll(
        &mut self,
        key: &str,
        load: impl FnOnce() -> Result<T, String> + Send + 'static,
    ) -> Result<Option<T>, String> {
        if let Some((_, value)) = self.take_key(key)? {
            return Ok(Some(value));
        }
        self.request(key, load)?;
        Ok(None)
    }
    /// Start/deduplicate preparation without consuming its result. Downstream
    /// upload capacity is independent; completed payloads remain in bounded slots.
    pub fn request(
        &mut self,
        key: &str,
        load: impl FnOnce() -> Result<T, String> + Send + 'static,
    ) -> Result<(), String> {
        let mut load = Some(load);
        self.request_steps(key, 1, move || {
            load.take().expect("one-shot resource step")().map(Some)
        })
    }
    /// A logical job yields internally; polling is still only for final results.
    pub fn poll_steps(
        &mut self,
        key: &str,
        max_steps: usize,
        load: impl FnMut() -> Result<Option<T>, String> + Send + 'static,
    ) -> Result<Option<T>, String> {
        if let Some((_, value)) = self.take_key(key)? {
            return Ok(Some(value));
        }
        self.request_steps(key, max_steps, load)?;
        Ok(None)
    }
    fn request_steps(
        &mut self,
        key: &str,
        max_steps: usize,
        load: impl FnMut() -> Result<Option<T>, String> + Send + 'static,
    ) -> Result<(), String> {
        if max_steps == 0 || max_steps > 64 {
            return Err("RESOURCE_PREPARATION_STEP_BUDGET".into());
        }
        self.discard_cancelled();
        if self.active.contains_key(key) {
            return Ok(());
        }
        if self.active.len() >= self.capacity {
            self.capacity_wait = true;
            if let Some(job) = self.active.values().next() {
                C::dependency_wait(key, &job.key);
            }
            return Ok(());
        }
        self.submit(key, max_steps, load)
    }
    fn discard_cancelled(&mut self) {
        let before = self.active.len();
        self.active.retain(|_, job| {
            !(job.cancelled.load(Ordering::Acquire) && job.finished.load(Ordering::Acquire))
        });
        self.work.discarded += (before - self.active.len()) as u64;
    }
    /// Immutable resource owners may finish caching a version after it becomes
    /// invisible. The returned key identifies that result, never the new demand.
    pub fn take_ready(&mut self) -> Result<Option<(String, T)>, String> {
        self.discard_cancelled();
        let mut keys: Vec<_> = self
            .active
            .iter()
            .map(|(key, job)| (job.sequence, key.clone()))
            .collect();
        keys.sort_unstable();
        for (_, key) in keys {
            if let Some(result) = self.take_key(&key)? {
                return Ok(Some(result));
            }
        }
        Ok(None)
    }
    /// Observe validated immutable data without opening another preparation slot.
    /// Result ownership and consume timing stay here until downstream admission.
    pub fn peek_ready(&mut self, key: &str) -> Result<Option<&T>, String> {
        self.receive_key(key)?;
        match self.active.get(key).and_then(|job| job.ready.as_ref()) {
            Some((Ok(value), _)) => Ok(Some(value)),
            Some((Err(error), _)) => Err(error.clone()),
            None => Ok(None),
        }
    }
    fn take_key(&mut self, key: &str) -> Result<Option<(String, T)>, String> {
        self.receive_key(key)?;
        if let Some(job) = self.active.get_mut(key)
            && let Some((result, timing)) = job.ready.take()
        {
            let key = job.key.clone();
            self.active.remove(&key);
            self.work.delivered += 1;
            if let Some(timing) = timing {
                timing.consume();
            }
            return result.map(|value| Some((key, value)));
        }
        Ok(None)
    }
    fn receive_key(&mut self, key: &str) -> Result<(), String> {
        if let Some(job) = self.active.get_mut(key) {
            if job.cancelled.load(Ordering::Acquire) || job.ready.is_some() {
                return Ok(());
            }
            match job
                .receiver
                .as_ref()
                .ok_or("STATIC_RESOURCE_RECEIVER_MISSING")?
                .try_recv()
            {
                Ok(result) => job.ready = Some(result),
                Err(TryRecvError::Empty) => {}
                Err(TryRecvError::Disconnected) => {
                    let cancelled = job.cancelled.load(Ordering::Acquire);
                    self.active.remove(key);
                    if !cancelled {
                        return Err("STATIC_RESOURCE_WORKER_LOST".into());
                    }
                    self.work.discarded += 1;
                }
            }
        }
        Ok(())
    }
    fn submit(
        &mut self,
        key: &str,
        max_steps: usize,
        mut load: impl FnMut() -> Result<Option<T>, String> + Send + 'static,
    ) -> Result<(), String> {
        let (sender, receiver) = mpsc::sync_channel(1);
        let cancelled = Arc::new(AtomicBool::new(false));
        let token = cancelled.clone();
        let finished = Arc::new(AtomicBool::new(false));
        let (context, mut timing) = C::capture(key);
        let mut steps = 0;
        crate::pool::shared()?.submit(crate::pool::Task {
            cancelled: cancelled.clone(),
            finished: finished.clone(),
            wake: self.wake.clone(),
            run: Some(Box::new(move || {
                let _scope = context.enter();
                if token.load(Ordering::Acquire) {
                    return true;
                }
                if let Some(timing) = &mut timing {
                    timing.start();
                }
                steps += 1;
                let mut result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(&mut load))
                    .unwrap_or_else(|_| Err("STATIC_RESOURCE_WORKER_PANIC".into()));
                if matches!(result, Ok(None)) && steps >= max_steps {
                    result = Err("RESOURCE_PREPARATION_STEP_LIMIT".into());
                }
                if let Some(timing) = &mut timing {
                    timing.finish(result.is_err());
                }
                let result = match result {
                    Ok(None) => return false,
                    Ok(Some(value)) => Ok(value),
                    Err(error) => Err(error),
                };
                if !token.load(Ordering::Acquire) {
                    let _ = sender.send((result, timing.take()));
                }
                true
            })),
        })?;
        self.work.submitted += 1;
        self.active.insert(
            key.to_owned(),
            Job {
                key: key.to_owned(),
                sequence: self.work.submitted,
                ready: None,
                cancelled,
                receiver: Some(receiver),
                finished,
            },
        );
        self.work.peak_in_flight = self.work.peak_in_flight.max(self.active.len());
        Ok(())
    }
}
impl<T, C: JobContext> Drop for ReadLane<T, C> {
    fn drop(&mut self) {
        for job in self.active.values() {
            crate::pool::cancel(&job.cancelled);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    type ReadLane<T> = super::ReadLane<T, NoContext>;
    #[test]
    fn stepped_read_finishes_without_frame_poll_and_bounds_failures() {
        let (wake, done) = mpsc::channel();
        let mut lane = ReadLane::default();
        lane.wake = Some(Arc::new(move || {
            let _ = wake.send(());
        }));
        let mut steps = 0;
        assert!(
            lane.poll_steps("steps", 3, move || {
                steps += 1;
                Ok((steps == 3).then_some(7))
            })
            .unwrap()
            .is_none()
        );
        done.recv_timeout(std::time::Duration::from_secs(5))
            .unwrap();
        assert_eq!(lane.work.submitted, 1);
        assert_eq!(lane.work.delivered, 0);
        assert_eq!(
            lane.poll_steps("steps", 3, || panic!("duplicate")).unwrap(),
            Some(7)
        );
        assert!(
            lane.poll_steps("unbounded", 2, || Ok(None))
                .unwrap()
                .is_none()
        );
        done.recv_timeout(std::time::Duration::from_secs(5))
            .unwrap();
        assert_eq!(
            lane.take_ready().unwrap_err(),
            "RESOURCE_PREPARATION_STEP_LIMIT"
        );
        let mut calls = 0;
        assert!(
            lane.poll_steps("panic", 3, move || {
                calls += 1;
                if calls == 2 {
                    panic!("step failed");
                }
                Ok(None)
            })
            .unwrap()
            .is_none()
        );
        done.recv_timeout(std::time::Duration::from_secs(5))
            .unwrap();
        assert_eq!(
            lane.take_ready().unwrap_err(),
            "STATIC_RESOURCE_WORKER_PANIC"
        );
        assert_eq!(lane.work.submitted, 3);
        assert_eq!(lane.work.delivered, 3);
        assert_eq!(
            lane.poll_steps("bad-budget", 65, || Ok(Some(1)))
                .unwrap_err(),
            "RESOURCE_PREPARATION_STEP_BUDGET"
        );
    }
    #[test]
    fn ready_inspection_is_bounded_fair_and_cancelled() {
        let (wake, done) = mpsc::channel();
        let mut lane = ReadLane::mesh_batch();
        lane.wake = Some(Arc::new(move || {
            let _ = wake.send(());
        }));
        lane.request("z-older", || Ok(Arc::new(7))).unwrap();
        lane.request("a-newer", || Ok(Arc::new(8))).unwrap();
        for _ in 0..2 {
            done.recv_timeout(std::time::Duration::from_secs(5))
                .unwrap();
        }
        let older = lane.peek_ready("z-older").unwrap().unwrap().clone();
        assert_eq!(**lane.peek_ready("a-newer").unwrap().unwrap(), 8);
        lane.request("third", || panic!("inspection cannot open a slot"))
            .unwrap();
        assert_eq!(lane.work.submitted, 2);
        assert_eq!(lane.work.delivered, 0);
        assert_eq!(
            lane.take_ready().unwrap().unwrap().0,
            "z-older",
            "consume the oldest ready request, not lexicographic content hash"
        );
        assert_eq!(lane.work.delivered, 1);
        assert_eq!(Arc::strong_count(&older), 1);
        lane.cancel();
        assert!(lane.peek_ready("a-newer").unwrap().is_none());
        assert!(lane.take_ready().unwrap().is_none());
        assert_eq!(lane.work.discarded, 1);
        lane.request("failed", || Err("RESOURCE_CONTENT_HASH_MISMATCH".into()))
            .unwrap();
        done.recv_timeout(std::time::Duration::from_secs(5))
            .unwrap();
        assert_eq!(
            lane.peek_ready("failed").unwrap_err(),
            "RESOURCE_CONTENT_HASH_MISMATCH"
        );
        lane.cancel();
        assert!(lane.peek_ready("failed").unwrap().is_none());
    }
    #[test]
    fn mesh_batch_out_of_order_completion_dedup_and_hard_bound() {
        let mut lane = ReadLane::<u32>::mesh_batch();
        let (release, held) = mpsc::channel();
        let (started, running) = mpsc::channel();
        lane.poll("slow:v1", move || {
            started.send(()).unwrap();
            held.recv().unwrap();
            Ok(1)
        })
        .unwrap();
        running
            .recv_timeout(std::time::Duration::from_secs(5))
            .unwrap();
        let (done, ready) = mpsc::channel();
        lane.wake = Some(Arc::new(move || {
            let _ = done.send(());
        }));
        lane.poll("fast:v2", || Ok(2)).unwrap();
        ready
            .recv_timeout(std::time::Duration::from_secs(5))
            .unwrap();
        assert!(
            lane.poll("third", || panic!("capacity exceeded"))
                .unwrap()
                .is_none()
        );
        assert!(
            lane.poll("slow:v1", || panic!("duplicate read"))
                .unwrap()
                .is_none()
        );
        assert_eq!(lane.work.submitted, 2);
        assert_eq!(lane.take_ready().unwrap(), Some(("fast:v2".into(), 2)));
        lane.wake_if_idle();
        ready
            .recv_timeout(std::time::Duration::from_secs(5))
            .unwrap();
        lane.wake_if_idle();
        assert!(matches!(ready.try_recv(), Err(mpsc::TryRecvError::Empty)));
        assert_eq!(lane.work.peak_in_flight, 2);
        // The ready version is consumed without waiting for the earlier key.
        assert_eq!(lane.active.len(), 1);
        release.send(()).unwrap();
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
        while lane.work.delivered < 2 {
            if let Some(value) = lane.take_ready().unwrap() {
                assert_eq!(value, ("slow:v1".into(), 1));
            }
            assert!(std::time::Instant::now() < deadline);
            std::thread::yield_now();
        }
    }
    #[test]
    fn mesh_batch_cancel_does_not_release_busy_slot_or_cancel_other_version() {
        let mut lane = ReadLane::<u32>::mesh_batch();
        let (release, held) = mpsc::channel();
        let (started, running) = mpsc::channel();
        lane.poll("old", move || {
            started.send(()).unwrap();
            held.recv().unwrap();
            Err("STALE_FAILURE".into())
        })
        .unwrap();
        running
            .recv_timeout(std::time::Duration::from_secs(5))
            .unwrap();
        let (done, ready) = mpsc::channel();
        lane.wake = Some(Arc::new(move || {
            let _ = done.send(());
        }));
        lane.poll("kept", || Ok(3)).unwrap();
        ready
            .recv_timeout(std::time::Duration::from_secs(5))
            .unwrap();
        lane.retain(&BTreeSet::from(["kept"]));
        assert_eq!(lane.work.cancelled, 1);
        assert!(
            lane.poll("new", || panic!("cancelled slot still busy"))
                .unwrap()
                .is_none()
        );
        assert_eq!(lane.take_ready().unwrap(), Some(("kept".into(), 3)));
        release.send(()).unwrap();
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
        while lane.work.discarded == 0 {
            assert!(lane.take_ready().unwrap().is_none());
            assert!(std::time::Instant::now() < deadline);
            std::thread::yield_now();
        }
        assert_eq!(lane.work.submitted, 2);
        assert_eq!(lane.work.delivered, 1);
        assert!(lane.active.is_empty());
        lane.poll("bad-version", || {
            Err("RESOURCE_CONTENT_HASH_MISMATCH".into())
        })
        .unwrap();
        ready
            .recv_timeout(std::time::Duration::from_secs(5))
            .unwrap();
        assert_eq!(
            lane.take_ready().unwrap_err(),
            "RESOURCE_CONTENT_HASH_MISMATCH"
        );
    }
    #[test]
    fn resource_lane_cancel_releases_queued_payload() {
        struct Payload(Arc<std::sync::atomic::AtomicUsize>);
        impl Drop for Payload {
            fn drop(&mut self) {
                self.0.fetch_add(1, Ordering::AcqRel);
            }
        }
        let drops = Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let payload = Payload(drops.clone());
        let (wake, ready) = mpsc::channel();
        let mut lane = ReadLane::default();
        lane.wake = Some(Arc::new(move || {
            let _ = wake.send(());
        }));
        assert!(lane.poll("old", move || Ok(payload)).unwrap().is_none());
        ready
            .recv_timeout(std::time::Duration::from_secs(2))
            .unwrap();
        assert_eq!(drops.load(Ordering::Acquire), 0);
        lane.cancel();
        assert_eq!(drops.load(Ordering::Acquire), 1);
        assert_eq!(lane.work.cancelled, 1);
    }
    #[test]
    fn resource_lane_completion_wake_and_reordered_results() {
        let mut lane = ReadLane::<u32>::default();
        let (sent, ready) = mpsc::channel();
        lane.wake = Some(Arc::new(move || {
            sent.send(()).unwrap();
        }));
        assert_eq!(lane.poll("first", || Ok(7)).unwrap(), None);
        ready
            .recv_timeout(std::time::Duration::from_secs(2))
            .unwrap();
        assert_eq!(lane.poll("second", || panic!("duplicate")).unwrap(), None);
        assert_eq!(lane.poll("first", || panic!("duplicate")).unwrap(), Some(7));
        assert_eq!(lane.work.submitted, 1);
        assert_eq!(lane.work.discarded, 0);
        assert_eq!(
            lane.poll("failed", || Err("decode rejected".into()))
                .unwrap(),
            None
        );
        ready
            .recv_timeout(std::time::Duration::from_secs(2))
            .unwrap();
        assert_eq!(
            lane.poll("failed", || panic!("duplicate")).unwrap_err(),
            "decode rejected"
        );
    }
    #[test]
    fn resource_lane_nonblocking_cancel_and_replacement() {
        let mut lane = ReadLane::<u32>::default();
        let (wake, completion) = mpsc::channel();
        lane.wake = Some(Arc::new(move || {
            let _ = wake.send(());
        }));
        let (release, held) = mpsc::channel();
        let (started, ready) = mpsc::channel();
        assert_eq!(
            lane.poll("old", move || {
                started.send(()).unwrap();
                held.recv().unwrap();
                Ok(1)
            })
            .unwrap(),
            None
        );
        ready
            .recv_timeout(std::time::Duration::from_secs(2))
            .unwrap();
        for _ in 0..100 {
            assert_eq!(lane.poll("old", || panic!("duplicate job")).unwrap(), None);
        }
        lane.retain(&std::collections::BTreeSet::from(["new"]));
        assert_eq!(lane.poll("new", || panic!("concurrent job")).unwrap(), None);
        release.send(()).unwrap();
        completion
            .recv_timeout(std::time::Duration::from_secs(2))
            .unwrap();
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(2);
        let received = loop {
            if let Some(value) = lane.poll("new", || Ok(2)).unwrap() {
                break value;
            }
            assert!(std::time::Instant::now() < deadline);
            std::thread::sleep(std::time::Duration::from_millis(1));
        };
        assert_eq!(received, 2);
        assert_eq!(lane.work.submitted, 2);
        assert_eq!(lane.work.cancelled, 1);
        assert_eq!(lane.work.discarded, 1);
        assert_eq!(lane.work.delivered, 1);
    }
}
