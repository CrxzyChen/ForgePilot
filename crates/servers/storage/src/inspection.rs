//! Explicit test-only faults and owned temporary storage; never enabled by production hosts.
use crate::Context;
use serde_json::{Value, json};
use std::{
    cell::RefCell,
    fs,
    path::PathBuf,
    sync::atomic::{AtomicU64, Ordering},
};
static SERIAL: AtomicU64 = AtomicU64::new(0);
thread_local! {
    static FAULTS: RefCell<Vec<&'static str>> = const { RefCell::new(Vec::new()) };
}

pub fn fault(stage: &str) -> bool {
    FAULTS.with(|faults| faults.borrow().contains(&stage))
}

pub fn check(stage: &str) -> std::io::Result<()> {
    if fault(stage) {
        Err(std::io::Error::other(format!("injected {stage}")))
    } else {
        Ok(())
    }
}

pub struct Injection;
impl Injection {
    pub fn start(stages: &[&'static str]) -> Self {
        FAULTS.with(|faults| {
            assert!(faults.borrow().is_empty());
            faults.borrow_mut().extend_from_slice(stages);
        });
        Self
    }
}
impl Drop for Injection {
    fn drop(&mut self) {
        FAULTS.with(|faults| faults.borrow_mut().clear());
    }
}

pub struct Fixture<C: Context<Root = std::path::Path, OwnedRoot = PathBuf>>(
    pub PathBuf,
    std::marker::PhantomData<C>,
);
impl<C: Context<Root = std::path::Path, OwnedRoot = PathBuf>> Fixture<C> {
    pub fn new() -> Self {
        let path = std::env::temp_dir().join(format!(
            "r10-player-save-{}-{}",
            std::process::id(),
            SERIAL.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir(&path).unwrap();
        Self(path, std::marker::PhantomData)
    }
    pub fn temporaries(&self) -> Vec<PathBuf> {
        fs::read_dir(&self.0)
            .unwrap()
            .map(|p| p.unwrap().path())
            .filter(|p| p.extension().is_some_and(|e| e == "tmp"))
            .collect()
    }
    pub fn execute(&self, request: Value) -> Value {
        let receipts =
            crate::container::execute::<C>(Some(&self.0), "fixture:io", &[request.clone()])
                .unwrap();
        assert_eq!(receipts.len(), 1);
        assert_eq!(receipts[0]["requestId"], request["requestId"]);
        assert_eq!(receipts[0]["slot"], request["slot"]);
        receipts.into_iter().next().unwrap()
    }
    pub fn save(&self, state: &str) -> Value {
        self.execute(
            json!({"requestId":"fixture:save","slot":"main","operation":"write",
            "tick":4,"dataVersion":3,"data":{"state":state}}),
        )
    }
    pub fn read(&self) -> Value {
        self.execute(json!({"requestId":"fixture:load","slot":"main","operation":"read","tick":4}))
    }
}
impl<C: Context<Root = std::path::Path, OwnedRoot = PathBuf>> Drop for Fixture<C> {
    fn drop(&mut self) {
        // Only the uniquely created test directory is owned by this guard.
        let _ = fs::remove_dir_all(&self.0);
    }
}
