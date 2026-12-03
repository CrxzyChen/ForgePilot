//! Versioned local HDR capture residency. Uses the shared immutable read lane
//! and source-check algorithm; no runtime world, capture or device ownership.
use crate::{
    draw_source::{DrawSource, Drawables},
    native_reflection_probes as binding,
    visual::reflection_probe_data::{self as data, Resource},
};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    path::{Path, PathBuf},
    sync::Arc,
};
#[derive(Debug)]
pub struct PreparedProbes {
    pub key: String,
    pub data: Arc<Resource>,
    pub intensity: f32,
}
fn reflection_error(error: String) -> String {
    error.replace("LIGHT_PROBE", "REFLECTION_PROBE")
}
#[derive(Debug)]
pub struct Cache {
    asynchronous: bool,
    lane: super::ReadLane<Arc<Resource>>,
    binding: Option<binding::Binding>,
    latest: Option<(Arc<Value>, Option<Arc<Drawables>>)>,
    prepared: Option<PreparedProbes>,
    checks: super::light_probes::SourceChecks,
    root: Option<PathBuf>,
    failure: Option<String>,
}

impl Cache {
    pub fn new(asynchronous: bool) -> Self {
        Self {
            asynchronous,
            lane: Default::default(),
            binding: None,
            latest: None,
            prepared: None,
            checks: Default::default(),
            root: None,
            failure: None,
        }
    }
    pub fn set_wake(&mut self, wake: Arc<dyn Fn() + Send + Sync>) {
        self.lane.wake = Some(wake);
    }
    pub fn clear(&mut self) {
        // ReadLane retains a cancelled, unfinished slot until its worker exits.
        self.lane.cancel();
        self.binding = None;
        self.latest = None;
        self.prepared = None;
        self.checks = Default::default();
        self.root = None;
        self.failure = None;
    }
    fn fail<T>(&mut self, error: String) -> Result<T, String> {
        self.lane.cancel();
        self.latest = None;
        self.prepared = None;
        self.checks = Default::default();
        self.failure = Some(error.clone());
        Err(error)
    }
    pub fn configure(&mut self, snapshot: Option<&dyn DrawSource>) -> Result<(), String> {
        let next = match binding::snapshot(snapshot.map(|v| v.header())) {
            Ok(Some(next)) => next,
            Ok(None) => {
                self.clear();
                return Ok(());
            }
            Err(e) => return self.fail(e),
        };
        let changed = self
            .binding
            .as_ref()
            .is_none_or(|old| old.key() != next.key());
        if changed {
            self.clear();
        } else if let Some(error) = &self.failure {
            return Err(error.clone());
        }
        self.binding = Some(next);
        self.latest = Some(snapshot.expect("binding requires snapshot").retained());
        if let Some(data) = self.prepared.as_ref().map(|p| p.data.clone()) {
            if let Err(e) = self.validate_latest(&data) {
                return self.fail(e);
            }
            self.prepared.as_mut().unwrap().intensity = self.binding.as_ref().unwrap().intensity;
        }
        Ok(())
    }
    fn validate_latest(&mut self, data: &Resource) -> Result<(), String> {
        let (header, draws) = self
            .latest
            .as_ref()
            .ok_or("REFLECTION_PROBE_SOURCE_NOT_RESIDENT")?;
        match draws {
            Some(draws) => self
                .checks
                .validate_parts(
                    &data.source.contributors,
                    &data.source.lighting_hash,
                    &data.source.dependencies,
                    header,
                    draws.iter(),
                    true,
                )
                .map_err(reflection_error),
            None => self
                .checks
                .validate_parts(
                    &data.source.contributors,
                    &data.source.lighting_hash,
                    &data.source.dependencies,
                    header,
                    header["payload"]["drawables"]
                        .as_array()
                        .into_iter()
                        .flatten(),
                    true,
                )
                .map_err(reflection_error),
        }
    }
    pub fn prepare(&mut self, root: &Path) -> Result<bool, String> {
        if let Some(error) = &self.failure {
            return Err(error.clone());
        }
        let Some(binding) = self.binding.as_ref() else {
            return Ok(true);
        };
        if self.root.as_deref().is_some_and(|prior| prior != root) {
            self.lane.cancel();
            self.prepared = None;
            self.checks = Default::default();
        }
        self.root = Some(root.to_owned());
        if self.prepared.is_some() {
            return Ok(true);
        }
        let key = binding.key();
        let intensity = binding.intensity;
        let path = binding.resource["projectPath"].as_str().unwrap().to_owned();
        let expected = binding.resource["sourceHash"].as_str().unwrap().to_owned();
        let owned_root = root.to_owned();
        let read = move || load(&owned_root, &path, &expected);
        let loaded = if self.asynchronous {
            let job = format!("reflection-probes:{}:{key}", root.display());
            self.lane.poll(&job, read)
        } else {
            read().map(Some)
        };
        let data = match loaded {
            Ok(Some(data)) => data,
            Ok(None) => return Ok(false),
            Err(e) => return self.fail(e),
        };
        if let Err(e) = self.validate_latest(&data) {
            return self.fail(e);
        }
        self.prepared = Some(PreparedProbes {
            key,
            data,
            intensity,
        });
        Ok(true)
    }
    pub fn prepared(&self) -> Option<&PreparedProbes> {
        self.prepared.as_ref()
    }
    pub fn gpu_bytes(&self) -> u64 {
        self.prepared.as_ref().map_or(0, |p| {
            p.data.gpu_bytes().expect("admitted probe bytes") as u64
        })
    }
}

fn load(root: &Path, path: &str, expected: &str) -> Result<Arc<Resource>, String> {
    let bytes = crate::animation_snapshot::read_uncached(root, path, data::MAX_FILE_BYTES)?;
    if format!("{:x}", Sha256::digest(&bytes)) != expected {
        return Err("REFLECTION_PROBE_RESOURCE_HASH_MISMATCH".into());
    }
    Resource::parse(&bytes).map(Arc::new)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::sync::{
        atomic::{AtomicU64, Ordering},
        mpsc,
    };
    use std::time::Duration;
    static NEXT: AtomicU64 = AtomicU64::new(0);
    struct Fixture {
        root: PathBuf,
        snapshot: Value,
        resource: Resource,
    }
    impl Drop for Fixture {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.root);
        }
    }
    fn fixture() -> Fixture {
        let root = std::env::temp_dir().join(format!(
            "aigame-reflection-cache-{}-{}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ));
        std::fs::create_dir(&root).unwrap();
        let gi = json!({"id":"lighting:gi","kind":"light-probes","projectPath":"gi.light-probes.json","sourceHash":"c".repeat(64)});
        let mut snapshot = json!({"payload":{"drawables":[{"id":"object:wall","primitive":"mesh3d","position":[0,0,0]}],"lights":[{"id":"light:sun","kind":"directional","intensity":1,"lightProbes":{"version":crate::native_light_probes::VERSION,"resource":gi,"intensity":1}}],"resources":[gi]}});
        let resource = Resource {
            version: data::VERSION.into(),
            baker_version: data::BAKER_VERSION.into(),
            source: data::Source {
                contributors: vec![data::Contributor {
                    id: "object:wall".into(),
                    signature: binding::signature(&snapshot["payload"]["drawables"][0]),
                }],
                lighting_hash: binding::lighting_signature(&snapshot).unwrap(),
                dependencies: vec![gi],
            },
            resolution: 64,
            mip_count: 7,
            layout: "mip-face-row-rgba16".into(),
            probes: vec![data::Probe {
                id: "probe:room".into(),
                capture_position: [0.; 3],
                box_min: [-2.; 3],
                box_max: [2.; 3],
                blend_distance: 1.,
                intensity: 1.,
                rgba16: vec![0x3c00; data::HALF_VALUES_PER_PROBE],
            }],
        };
        let bytes = serde_json::to_vec(&resource).unwrap();
        std::fs::write(root.join("room.reflection-probes.json"), &bytes).unwrap();
        let reference = json!({"id":"lighting:reflection","kind":"reflection-probes","projectPath":"room.reflection-probes.json","sourceHash":format!("{:x}",Sha256::digest(&bytes))});
        snapshot["payload"]["resources"]
            .as_array_mut()
            .unwrap()
            .push(reference.clone());
        snapshot["payload"]["lights"][0]["reflectionProbes"] =
            json!({"version":binding::VERSION,"resource":reference,"intensity":1});
        Fixture {
            root,
            snapshot,
            resource,
        }
    }
    #[test]
    fn immutable_hdr_cache_reuses_dynamic_receivers_and_fences_indirect_source_changes() {
        let f = fixture();
        let mut cache = Cache::new(false);
        cache.configure(Some(&f.snapshot)).unwrap();
        assert!(cache.prepare(&f.root).unwrap());
        let owned = cache.prepared().unwrap().data.clone();
        assert_eq!(cache.gpu_bytes(), 262128);
        let mut moving = f.snapshot.clone();
        moving["payload"]["drawables"]
            .as_array_mut()
            .unwrap()
            .push(json!({"id":"object:receiver","primitive":"mesh3d","position":[2,0,0]}));
        moving["payload"]["lights"][0]["reflectionProbes"]["intensity"] = json!(2);
        cache.configure(Some(&moving)).unwrap();
        assert!(cache.prepare(&f.root).unwrap());
        assert!(Arc::ptr_eq(&owned, &cache.prepared().unwrap().data));
        assert_eq!(cache.prepared().unwrap().intensity, 2.);
        moving["payload"]["lights"][0]["lightProbes"]["intensity"] = json!(2);
        assert_eq!(
            cache.configure(Some(&moving)).unwrap_err(),
            "REFLECTION_PROBE_LIGHTING_VERSION_MISMATCH"
        );
        assert!(cache.prepared().is_none());
        assert_eq!(cache.gpu_bytes(), 0);
        cache.clear();
        cache.configure(Some(&f.snapshot)).unwrap();
        assert!(cache.prepare(&f.root).unwrap());
        moving = f.snapshot.clone();
        moving["payload"]["resources"][0]["sourceHash"] = json!("d".repeat(64));
        assert_eq!(
            cache.configure(Some(&moving)).unwrap_err(),
            "REFLECTION_PROBE_DEPENDENCY_VERSION_MISMATCH"
        );
        cache.clear();
        cache.configure(Some(&f.snapshot)).unwrap();
        assert!(cache.prepare(&f.root).unwrap());
        moving = f.snapshot.clone();
        moving["payload"]["drawables"] = json!([]);
        assert_eq!(
            cache.configure(Some(&moving)).unwrap_err(),
            "REFLECTION_PROBE_SOURCE_NOT_RESIDENT"
        );
        cache.clear();
        assert!(cache.prepared().is_none());
        assert_eq!(Arc::strong_count(&owned), 1);
    }
    #[test]
    fn pending_hdr_read_validates_latest_source_and_cancelled_slot_stays_bounded() {
        let f = fixture();
        let mut cache = Cache::new(true);
        let (wake, ready) = mpsc::channel();
        cache.set_wake(Arc::new(move || {
            let _ = wake.send(());
        }));
        cache.configure(Some(&f.snapshot)).unwrap();
        let job = format!(
            "reflection-probes:{}:{}",
            f.root.display(),
            cache.binding.as_ref().unwrap().key()
        );
        let (entered, started) = mpsc::channel();
        let (release, held) = mpsc::channel();
        let resource = Arc::new(f.resource.clone());
        cache
            .lane
            .request(&job, move || {
                entered.send(()).unwrap();
                held.recv().unwrap();
                Ok(resource)
            })
            .unwrap();
        started.recv_timeout(Duration::from_secs(5)).unwrap();
        cache.clear();
        cache.configure(Some(&f.snapshot)).unwrap();
        assert!(!cache.prepare(&f.root).unwrap());
        assert_eq!(cache.lane.work.submitted, 1);
        assert_eq!(cache.lane.work.peak_in_flight, 1);
        release.send(()).unwrap();
        ready.recv_timeout(Duration::from_secs(5)).unwrap();
        let deadline = std::time::Instant::now() + Duration::from_secs(5);
        while !cache.prepare(&f.root).unwrap() {
            assert!(std::time::Instant::now() < deadline);
            std::thread::yield_now();
        }
        assert_eq!(cache.lane.work.peak_in_flight, 1);
        assert_eq!(cache.lane.work.submitted, 2);
        assert!(cache.prepared().is_some());
        cache.clear();
        assert_eq!(cache.gpu_bytes(), 0);
    }
    #[test]
    fn warm_capture_cache_reuses_display_exposure_and_rejects_changed_background() {
        let f = fixture();
        let mut current = f.snapshot.clone();
        // Match the fixture's implicit ordinary clear, then vary display only.
        current["payload"]["cameras"] = json!([{"id":"camera:main","space":"3d","primary":true,
            "clearColor":[0.03,0.05,0.075,1.],
            "imaging":{"version":"native-camera-imaging/1","toneMapping":"reinhard","exposureEV":0.}}]);
        let mut cache = Cache::new(false);
        cache.configure(Some(&current)).unwrap();
        assert!(cache.prepare(&f.root).unwrap());
        let owned = cache.prepared().unwrap().data.clone();
        current["payload"]["cameras"][0]["imaging"]["exposureEV"] = json!(2.);
        current["payload"]["cameras"][0]["imaging"]["toneMapping"] = json!("linear");
        cache.configure(Some(&current)).unwrap();
        assert!(cache.prepare(&f.root).unwrap());
        assert!(Arc::ptr_eq(&owned, &cache.prepared().unwrap().data));
        assert_eq!(cache.gpu_bytes(), 262128);
        current["payload"]["cameras"][0]["clearColor"] = json!([0.2, 0.3, 0.4, 1.]);
        assert_eq!(
            cache.configure(Some(&current)).unwrap_err(),
            "REFLECTION_PROBE_LIGHTING_VERSION_MISMATCH"
        );
        assert!(cache.prepared().is_none());
        assert_eq!(cache.gpu_bytes(), 0);
        assert_eq!(Arc::strong_count(&owned), 1);
        assert_eq!(
            cache.prepare(&f.root).unwrap_err(),
            "REFLECTION_PROBE_LIGHTING_VERSION_MISMATCH"
        );
    }
}
