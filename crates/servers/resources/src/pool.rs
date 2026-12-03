//! Process-resident bounded CPU resource executor. No worker holds the queue
//! lock during I/O, decoding, result delivery, or completion callbacks.
use std::{
    collections::VecDeque,
    sync::{
        Arc, Condvar, Mutex, OnceLock,
        atomic::{AtomicBool, AtomicUsize, Ordering},
    },
};

pub const WORKERS: usize = 2;
pub const QUEUE_CAPACITY: usize = 8;

pub struct Task {
    pub cancelled: Arc<AtomicBool>,
    pub finished: Arc<AtomicBool>,
    pub wake: Option<Arc<dyn Fn() + Send + Sync>>,
    /// true completes the logical task; false yields at a bounded step boundary.
    pub run: Option<Box<dyn FnMut() -> bool + Send>>,
}
impl Drop for Task {
    fn drop(&mut self) {
        // Drop the result sender and captured inputs before announcing completion.
        self.run.take();
        self.finished.store(true, Ordering::Release);
        if let Some(wake) = self.wake.take() {
            let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| wake()));
        }
    }
}

#[derive(Default)]
struct Stats {
    live: AtomicUsize,
    active: AtomicUsize,
    peak: AtomicUsize,
    completed: AtomicUsize,
    steps: AtomicUsize,
    yielded: AtomicUsize,
    rejected: AtomicUsize,
    pruned: AtomicUsize,
}
#[derive(Default)]
struct State {
    queue: VecDeque<Task>,
    stopping: bool,
}
#[derive(Default)]
struct Shared {
    state: Mutex<State>,
    available: Condvar,
    stats: Stats,
}

pub struct Pool {
    shared: Arc<Shared>,
}
#[derive(serde::Serialize)]
pub struct Snapshot {
    pub worker_limit: usize,
    pub queue_capacity: usize,
    pub live_workers: usize,
    pub active: usize,
    pub queued: usize,
    pub peak_active: usize,
    pub completed: usize,
    pub steps: usize,
    pub yielded: usize,
    pub rejected: usize,
    pub pruned_cancelled: usize,
}

impl Pool {
    fn prune_cancelled(&self) -> Result<(), String> {
        let mut state = self
            .shared
            .state
            .lock()
            .map_err(|_| "STATIC_RESOURCE_QUEUE_POISONED")?;
        let mut removed = Vec::new();
        let mut retained = VecDeque::with_capacity(QUEUE_CAPACITY);
        while let Some(task) = state.queue.pop_front() {
            if task.cancelled.load(Ordering::Acquire) {
                removed.push(task);
            } else {
                retained.push_back(task);
            }
        }
        state.queue = retained;
        self.shared
            .stats
            .pruned
            .fetch_add(removed.len(), Ordering::Relaxed);
        drop(state);
        // Captured owners and wake callbacks may reenter the pool.
        drop(removed);
        Ok(())
    }
    fn new() -> Result<Self, String> {
        let pool = Self {
            shared: Arc::new(Shared::default()),
        };
        for index in 0..WORKERS {
            let shared = pool.shared.clone();
            std::thread::Builder::new()
                .name(format!("static-resource-worker-{index}"))
                .spawn(move || worker(shared))
                .map_err(|e| format!("STATIC_RESOURCE_WORKER_START: {e}"))?;
        }
        Ok(pool)
    }

    pub fn submit(&self, task: Task) -> Result<(), String> {
        let mut removed = Vec::new();
        let mut state = self
            .shared
            .state
            .lock()
            .map_err(|_| "STATIC_RESOURCE_QUEUE_POISONED")?;
        // Cancelled closures can retain a window and project paths. Reclaim them
        // before capacity admission, but run their destructors outside this lock.
        let mut retained = VecDeque::with_capacity(QUEUE_CAPACITY);
        while let Some(queued) = state.queue.pop_front() {
            if queued.cancelled.load(Ordering::Acquire) {
                removed.push(queued);
            } else {
                retained.push_back(queued);
            }
        }
        state.queue = retained;
        self.shared
            .stats
            .pruned
            .fetch_add(removed.len(), Ordering::Relaxed);
        let failure = if state.stopping {
            Some("STATIC_RESOURCE_POOL_STOPPED")
        } else if state.queue.len() == QUEUE_CAPACITY {
            Some("STATIC_RESOURCE_QUEUE_FULL")
        } else {
            None
        };
        if let Some(error) = failure {
            self.shared.stats.rejected.fetch_add(1, Ordering::Relaxed);
            drop(state);
            drop(removed);
            return Err(error.into());
        }
        state.queue.push_back(task);
        drop(state);
        drop(removed);
        self.shared.available.notify_one();
        Ok(())
    }

    pub fn snapshot(&self) -> Snapshot {
        let stats = &self.shared.stats;
        Snapshot {
            worker_limit: WORKERS,
            queue_capacity: QUEUE_CAPACITY,
            live_workers: stats.live.load(Ordering::Acquire),
            active: stats.active.load(Ordering::Acquire),
            queued: self.shared.state.lock().map(|s| s.queue.len()).unwrap_or(0),
            peak_active: stats.peak.load(Ordering::Acquire),
            completed: stats.completed.load(Ordering::Acquire),
            steps: stats.steps.load(Ordering::Acquire),
            yielded: stats.yielded.load(Ordering::Acquire),
            rejected: stats.rejected.load(Ordering::Acquire),
            pruned_cancelled: stats.pruned.load(Ordering::Acquire),
        }
    }
}
impl Drop for Pool {
    fn drop(&mut self) {
        let removed = if let Ok(mut state) = self.shared.state.lock() {
            state.stopping = true;
            std::mem::take(&mut state.queue)
        } else {
            VecDeque::new()
        };
        self.shared.available.notify_all();
        drop(removed);
    }
}

fn worker(shared: Arc<Shared>) {
    shared.stats.live.fetch_add(1, Ordering::AcqRel);
    // At most one assigned task per worker. A continuation swaps with the FIFO
    // head even when all eight queued slots are occupied; no extra queue or thread.
    let mut assigned = None;
    loop {
        let task = {
            let Ok(mut state) = shared.state.lock() else {
                break;
            };
            while assigned.is_none() && state.queue.is_empty() && !state.stopping {
                let Ok(next) = shared.available.wait(state) else {
                    shared.stats.live.fetch_sub(1, Ordering::AcqRel);
                    return;
                };
                state = next;
            }
            if state.stopping {
                break;
            }
            assigned.take().or_else(|| state.queue.pop_front())
        };
        if let Some(mut task) = task {
            let active = shared.stats.active.fetch_add(1, Ordering::AcqRel) + 1;
            shared.stats.peak.fetch_max(active, Ordering::AcqRel);
            let complete = if !task.cancelled.load(Ordering::Acquire)
                && let Some(run) = task.run.as_mut()
            {
                shared.stats.steps.fetch_add(1, Ordering::AcqRel);
                std::panic::catch_unwind(std::panic::AssertUnwindSafe(run)).unwrap_or(true)
            } else {
                true
            };
            shared.stats.active.fetch_sub(1, Ordering::AcqRel);
            if !complete
                && !task.cancelled.load(Ordering::Acquire)
                && let Ok(mut state) = shared.state.lock()
                && !state.stopping
            {
                shared.stats.yielded.fetch_add(1, Ordering::AcqRel);
                if let Some(next) = state.queue.pop_front() {
                    state.queue.push_back(task);
                    assigned = Some(next);
                } else {
                    assigned = Some(task);
                }
                drop(state);
                shared.available.notify_one();
                continue;
            }
            shared.stats.completed.fetch_add(1, Ordering::AcqRel);
            drop(task); // only final completion/cancellation releases its owners and wake
        }
    }
    drop(assigned);
    shared.stats.live.fetch_sub(1, Ordering::AcqRel);
}

static POOL: OnceLock<Result<Pool, String>> = OnceLock::new();
pub fn shared() -> Result<&'static Pool, String> {
    POOL.get_or_init(Pool::new).as_ref().map_err(Clone::clone)
}
pub fn snapshot() -> Option<Snapshot> {
    POOL.get().and_then(|p| p.as_ref().ok()).map(Pool::snapshot)
}

pub fn cancel(token: &AtomicBool) {
    token.store(true, Ordering::Release);
    // Cancellation never starts a pool. A poisoned pool already rejects work;
    // its queued tasks cannot execute, and cancellation remains best-effort there.
    if let Some(Ok(pool)) = POOL.get() {
        let _ = pool.prune_cancelled();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        sync::mpsc,
        time::{Duration, Instant},
    };

    fn task(run: impl FnOnce() + Send + 'static) -> Task {
        let mut run = Some(run);
        Task {
            cancelled: Arc::new(AtomicBool::new(false)),
            finished: Arc::new(AtomicBool::new(false)),
            wake: None,
            run: Some(Box::new(move || {
                run.take().unwrap()();
                true
            })),
        }
    }
    #[test]
    fn resource_pool_full_queue_yields_without_releasing_logical_owner() {
        let pool = Pool::new().unwrap();
        let short = Arc::new(AtomicUsize::new(0));
        let (entered, steps) = mpsc::channel();
        let (wake, woken) = mpsc::channel();
        let mut release_first = Vec::new();
        let mut release_second = Vec::new();
        let mut flags = Vec::new();
        for id in 0..WORKERS {
            let (a, first) = mpsc::channel();
            let (b, second) = mpsc::channel();
            release_first.push(a);
            release_second.push(b);
            let entered = entered.clone();
            let wake = wake.clone();
            let cancelled = Arc::new(AtomicBool::new(false));
            let finished = Arc::new(AtomicBool::new(false));
            flags.push((cancelled.clone(), finished.clone()));
            let mut step = 0;
            pool.submit(Task {
                cancelled,
                finished,
                wake: Some(Arc::new(move || {
                    let _ = wake.send(id);
                })),
                run: Some(Box::new(move || {
                    step += 1;
                    entered.send((id, step)).unwrap();
                    match step {
                        1 => {
                            first.recv().unwrap();
                            false
                        }
                        2 => {
                            second.recv().unwrap();
                            id != 0
                        }
                        _ => panic!("cancelled continuation ran"),
                    }
                })),
            })
            .unwrap();
        }
        for _ in 0..WORKERS {
            assert_eq!(steps.recv_timeout(Duration::from_secs(5)).unwrap().1, 1);
        }
        for _ in 0..QUEUE_CAPACITY {
            let short = short.clone();
            pool.submit(task(move || {
                short.fetch_add(1, Ordering::AcqRel);
            }))
            .unwrap();
        }
        assert_eq!(pool.snapshot().queued, QUEUE_CAPACITY);
        for sent in release_first {
            sent.send(()).unwrap();
        }
        for _ in 0..WORKERS {
            assert_eq!(steps.recv_timeout(Duration::from_secs(5)).unwrap().1, 2);
        }
        assert_eq!(
            short.load(Ordering::Acquire),
            QUEUE_CAPACITY,
            "queued resource work runs between long-task steps"
        );
        assert!(flags.iter().all(|(_, f)| !f.load(Ordering::Acquire)));
        assert!(woken.try_recv().is_err());
        flags[0].0.store(true, Ordering::Release);
        for sent in release_second {
            sent.send(()).unwrap();
        }
        for _ in 0..WORKERS {
            woken.recv_timeout(Duration::from_secs(5)).unwrap();
        }
        assert!(flags.iter().all(|(_, f)| f.load(Ordering::Acquire)));
        assert!(woken.try_recv().is_err());
        let deadline = Instant::now() + Duration::from_secs(5);
        while pool.snapshot().active != 0 {
            assert!(Instant::now() < deadline);
            std::thread::yield_now();
        }
        let snapshot = pool.snapshot();
        assert_eq!(snapshot.queued, 0);
        assert_eq!(snapshot.peak_active, WORKERS);
        assert_eq!(snapshot.yielded, WORKERS);
        assert_eq!(snapshot.completed, WORKERS + QUEUE_CAPACITY);
        assert_eq!(snapshot.steps, WORKERS * 2 + QUEUE_CAPACITY);
    }
    #[test]
    fn resource_pool_dropped_lanes_share_process_workers() {
        let pool = shared().unwrap();
        let (started, ready) = mpsc::channel();
        let mut owners = Vec::new();
        let mut releases = Vec::new();
        for index in 0..WORKERS {
            let (release, held) = mpsc::channel();
            let started = started.clone();
            let mut lane = crate::read::ReadLane::<u32>::default();
            assert!(
                lane.poll(&format!("old-{index}"), move || {
                    started.send(()).unwrap();
                    held.recv().unwrap();
                    Ok(0)
                })
                .unwrap()
                .is_none()
            );
            owners.push(lane);
            releases.push(release);
        }
        for _ in 0..WORKERS {
            ready.recv_timeout(Duration::from_secs(5)).unwrap();
        }
        drop(owners);
        for generation in 0..100 {
            let mut lane = crate::read::ReadLane::<u32>::default();
            let owner = Arc::new(());
            let released = Arc::downgrade(&owner);
            let (wake, woken) = mpsc::channel();
            lane.wake = Some(Arc::new(move || {
                // Reentering snapshot proves callbacks run outside the queue lock.
                assert_eq!(snapshot().unwrap().queued, 0);
                wake.send(()).unwrap();
            }));
            assert!(
                lane.poll("obsolete", move || {
                    let _owner = owner;
                    panic!("obsolete loader ran")
                })
                .unwrap()
                .is_none()
            );
            assert!(released.upgrade().is_some());
            if generation % 2 == 0 {
                lane.cancel();
                lane.cancel();
                assert_eq!(lane.work.cancelled, 1);
                assert!(released.upgrade().is_none());
            }
            drop(lane);
            assert!(released.upgrade().is_none());
            woken.recv_timeout(Duration::from_secs(5)).unwrap();
            assert_eq!(pool.snapshot().active, WORKERS);
            assert_eq!(pool.snapshot().live_workers, WORKERS);
            assert_eq!(pool.snapshot().queued, 0);
        }
        let (wake, ready) = mpsc::channel();
        let mut current = crate::read::ReadLane::<u32>::default();
        current.wake = Some(Arc::new(move || {
            let _ = wake.send(());
        }));
        assert!(current.poll("current", || Ok(42)).unwrap().is_none());
        for release in releases {
            release.send(()).unwrap();
        }
        ready.recv_timeout(Duration::from_secs(5)).unwrap();
        assert_eq!(
            current.poll("current", || panic!("duplicate")).unwrap(),
            Some(42)
        );
        // The other cancelled worker may still be leaving its load callback.
        // Observe actual drain rather than assuming both threads ran in order.
        let deadline = Instant::now() + Duration::from_secs(5);
        while pool.snapshot().active != 0 {
            assert!(Instant::now() < deadline);
            std::thread::yield_now();
        }
        let report = pool.snapshot();
        assert_eq!(report.active, 0);
        assert_eq!(report.queued, 0);
        assert_eq!(report.peak_active, WORKERS);
        assert_eq!(report.pruned_cancelled, 100);
        assert_eq!(report.rejected, 0);
        if let Ok(root) = std::env::var("AIGAME_STATIC_RESOURCE_ARTIFACTS") {
            std::fs::create_dir_all(&root).unwrap();
            std::fs::write(
                std::path::Path::new(&root).join("lane-generations.json"),
                serde_json::to_vec_pretty(&report).unwrap(),
            )
            .unwrap();
        }
    }
    #[test]
    fn resource_pool_bounds_prunes_and_drains_across_generations() {
        let pool = Pool::new().unwrap();
        let (started, ready) = mpsc::channel();
        let mut releases = Vec::new();
        for _ in 0..WORKERS {
            let (release, held) = mpsc::channel();
            releases.push(release);
            let started = started.clone();
            pool.submit(task(move || {
                started.send(()).unwrap();
                held.recv().unwrap();
            }))
            .unwrap();
        }
        for _ in 0..WORKERS {
            ready.recv_timeout(Duration::from_secs(5)).unwrap();
        }
        let executed = Arc::new(AtomicUsize::new(0));
        let mut cancellations = Vec::new();
        let mut completions = Vec::new();
        for _ in 0..QUEUE_CAPACITY {
            let executed = executed.clone();
            let job = task(move || {
                executed.fetch_add(1, Ordering::AcqRel);
            });
            cancellations.push(job.cancelled.clone());
            completions.push(job.finished.clone());
            pool.submit(job).unwrap();
        }
        assert_eq!(
            pool.submit(task(|| panic!("rejected job ran")))
                .unwrap_err(),
            "STATIC_RESOURCE_QUEUE_FULL"
        );
        for cancelled in &cancellations {
            cancelled.store(true, Ordering::Release);
        }
        // Repeated owner destruction only changes bounded queue entries, never threads.
        for _ in 0..100 {
            let job = task(|| panic!("cancelled generation ran"));
            let cancelled = job.cancelled.clone();
            pool.submit(job).unwrap();
            cancelled.store(true, Ordering::Release);
            assert!(pool.snapshot().queued <= QUEUE_CAPACITY);
            assert_eq!(pool.snapshot().active, WORKERS);
        }
        assert!(completions.iter().all(|done| done.load(Ordering::Acquire)));
        assert_eq!(executed.load(Ordering::Acquire), 0);
        let (sent, done) = mpsc::channel();
        pool.submit(task(move || {
            sent.send(()).unwrap();
        }))
        .unwrap();
        assert_eq!(pool.snapshot().queued, 1);
        for release in releases {
            release.send(()).unwrap();
        }
        done.recv_timeout(Duration::from_secs(5)).unwrap();
        let deadline = Instant::now() + Duration::from_secs(5);
        while pool.snapshot().active != 0 {
            assert!(Instant::now() < deadline);
            std::thread::yield_now();
        }
        let report = pool.snapshot();
        assert_eq!(report.peak_active, WORKERS);
        assert_eq!(report.rejected, 1);
        assert_eq!(report.pruned_cancelled, QUEUE_CAPACITY + 100);
        assert_eq!(report.queued, 0);
        if let Ok(root) = std::env::var("AIGAME_STATIC_RESOURCE_ARTIFACTS") {
            std::fs::create_dir_all(&root).unwrap();
            std::fs::write(
                std::path::Path::new(&root).join("pool.json"),
                serde_json::to_vec_pretty(&report).unwrap(),
            )
            .unwrap();
        }
        let shared = pool.shared.clone();
        drop(pool);
        while shared.stats.live.load(Ordering::Acquire) != 0 {
            assert!(Instant::now() < deadline);
            std::thread::yield_now();
        }
    }
}
