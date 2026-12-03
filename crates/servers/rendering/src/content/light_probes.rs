//! One bounded immutable probe read, followed by validation against the latest
//! retained display source. No world access and no private worker/thread pool.
use crate::{
    draw_source::{DrawSource, Drawables},
    native_light_probes as binding,
    visual::light_probe_data::{self as data, Resource},
};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, BTreeSet},
    path::{Path, PathBuf},
    sync::Arc,
};

const SOURCE_CACHE_BYTES: usize = 4 * 1024 * 1024;

#[derive(Debug)]
pub struct PreparedProbes {
    pub key: String,
    pub data: Arc<Resource>,
    pub intensity: f32,
}

#[derive(Debug)]
struct SourceRow {
    raw: Value,
    signature: String,
    bytes: usize,
}

#[derive(Debug, Default)]
pub(super) struct SourceChecks {
    rows: BTreeMap<String, SourceRow>,
    lights: Option<(Value, String, usize)>,
    reflection_background: Option<[f64; 4]>,
    bytes: usize,
    signature_computations: u64,
}

impl SourceChecks {
    fn validate<'a>(
        &mut self,
        data: &'a Resource,
        header: &'a Value,
        draws: impl Iterator<Item = &'a Value>,
    ) -> Result<(), String> {
        self.validate_parts(
            &data.source.contributors,
            &data.source.lighting_hash,
            &data.source.dependencies,
            header,
            draws,
            false,
        )
    }
    pub(super) fn validate_parts<'a>(
        &mut self,
        contributors: &[crate::visual::light_probe_data::Contributor],
        lighting_hash: &str,
        source_dependencies: &'a [Value],
        header: &'a Value,
        draws: impl Iterator<Item = &'a Value>,
        reflection: bool,
    ) -> Result<(), String> {
        let lights = &header["payload"]["lights"];
        // Reflection captures include the effective scene clear; exposure is a
        // display-only transform. Compare a fixed key without cloning cameras.
        let background = reflection.then(|| {
            let clear = crate::visual::snapshot::snapshot_3d_clear(header);
            [clear.r, clear.g, clear.b, clear.a]
        });
        if self.reflection_background != background
            || self
                .lights
                .as_ref()
                .is_none_or(|(prior, _, _)| prior != lights)
        {
            let bytes = crate::input_charge::value_bytes(lights, SOURCE_CACHE_BYTES)
                .map_err(|_| "LIGHT_PROBE_SOURCE_CACHE_BUDGET")?
                + 128;
            let next = self.bytes - self.lights.as_ref().map_or(0, |(_, _, bytes)| *bytes) + bytes;
            if next > SOURCE_CACHE_BYTES {
                return Err("LIGHT_PROBE_SOURCE_CACHE_BUDGET".into());
            }
            let hash = if reflection {
                crate::native_reflection_probes::lighting_signature(header)?
            } else {
                binding::lighting_signature(header)?
            };
            self.lights = Some((lights.clone(), hash, bytes));
            self.reflection_background = background;
            self.bytes = next;
        }
        if self.lights.as_ref().unwrap().1 != lighting_hash {
            return Err("LIGHT_PROBE_LIGHTING_VERSION_MISMATCH".into());
        }
        let mut wanted = BTreeMap::new();
        for contributor in contributors {
            wanted.insert(contributor.id.as_str(), contributor.signature.as_str());
        }
        let retired: Vec<_> = self
            .rows
            .keys()
            .filter(|id| !wanted.contains_key(id.as_str()))
            .cloned()
            .collect();
        for id in retired {
            if let Some(row) = self.rows.remove(&id) {
                self.bytes -= row.bytes;
            }
        }
        let mut seen = BTreeSet::new();
        let mut used = BTreeMap::new();
        for row in draws {
            let Some(id) = row["id"].as_str() else {
                continue;
            };
            let Some(expected) = wanted.get(id) else {
                continue;
            };
            if reflection {
                crate::native_reflection_probes::static_contributor(row)?;
            }
            if !seen.insert(id) {
                return Err("LIGHT_PROBE_SOURCE_DUPLICATE".into());
            }
            if self.rows.get(id).is_none_or(|cached| cached.raw != *row) {
                let bytes = crate::input_charge::value_bytes(row, SOURCE_CACHE_BYTES)
                    .map_err(|_| "LIGHT_PROBE_SOURCE_CACHE_BUDGET")?
                    .checked_add(id.len() + 192)
                    .ok_or("LIGHT_PROBE_SOURCE_CACHE_BUDGET")?;
                let next = self.bytes - self.rows.get(id).map_or(0, |v| v.bytes) + bytes;
                if next > SOURCE_CACHE_BYTES {
                    return Err("LIGHT_PROBE_SOURCE_CACHE_BUDGET".into());
                }
                let signature = binding::signature(row);
                self.signature_computations += 1;
                self.rows.insert(
                    id.to_owned(),
                    SourceRow {
                        raw: row.clone(),
                        signature,
                        bytes,
                    },
                );
                self.bytes = next;
            }
            if self.rows[id].signature != *expected {
                return Err("LIGHT_PROBE_SOURCE_VERSION_MISMATCH".into());
            }
            // Exactly the standalone inputs understood by the offline adapter.
            // Embedded material/image bytes are covered by the mesh reference.
            // Do not recursively collect unrelated dynamic objects or arbitrary
            // runtime payload fields as though they contributed to this bake.
            for (field, kind) in [("asset", "mesh"), ("texture", "image")] {
                if let Some(reference) = row.get(field) {
                    used_dependency(&mut used, reference, kind)?;
                }
            }
            if let Some(material) = row.get("materialBinding") {
                for field in ["normalTexture", "metallicRoughnessTexture"] {
                    if let Some(reference) = material.get(field) {
                        used_dependency(&mut used, reference, "image")?;
                    }
                }
            }
        }
        if seen.len() != wanted.len() {
            return Err("LIGHT_PROBE_SOURCE_NOT_RESIDENT".into());
        }
        for light in lights.as_array().into_iter().flatten() {
            if reflection {
                if let Some(probes) = light.get("lightProbes") {
                    let parsed = crate::native_light_probes::Binding::parse(probes)?;
                    let _ = parsed;
                    used_dependency(&mut used, &probes["resource"], "light-probes")?;
                }
            }
            if let Some(environment) = light.get("environment") {
                let image = environment
                    .get("image")
                    .ok_or("LIGHT_PROBE_DEPENDENCY_INVALID")?;
                used_dependency(&mut used, image, "image")?;
            }
        }
        let mut dependencies = BTreeMap::new();
        for dependency in source_dependencies {
            let id = dependency["id"]
                .as_str()
                .ok_or("LIGHT_PROBE_DEPENDENCY_INVALID")?;
            if dependencies.insert(id, dependency).is_some() {
                return Err("LIGHT_PROBE_DEPENDENCY_INVALID".into());
            }
        }
        if used != dependencies {
            return Err("LIGHT_PROBE_DEPENDENCY_CLOSURE_MISMATCH".into());
        }
        let mut found = BTreeSet::new();
        for row in header["payload"]["resources"]
            .as_array()
            .into_iter()
            .flatten()
        {
            let Some(id) = row["id"].as_str() else {
                continue;
            };
            if let Some(expected) = dependencies.get(id) {
                if !found.insert(id) || row != *expected {
                    return Err("LIGHT_PROBE_DEPENDENCY_VERSION_MISMATCH".into());
                }
            }
        }
        if found.len() != dependencies.len() {
            return Err("LIGHT_PROBE_DEPENDENCY_VERSION_MISMATCH".into());
        }
        Ok(())
    }
}

fn used_dependency<'a>(
    used: &mut BTreeMap<&'a str, &'a Value>,
    reference: &'a Value,
    kind: &str,
) -> Result<(), String> {
    let id = reference["id"]
        .as_str()
        .ok_or("LIGHT_PROBE_DEPENDENCY_INVALID")?;
    if reference["kind"] != kind || !ai_game_core::semantic_id(id) {
        return Err("LIGHT_PROBE_DEPENDENCY_INVALID".into());
    }
    if used
        .insert(id, reference)
        .is_some_and(|prior| prior != reference)
    {
        return Err("LIGHT_PROBE_DEPENDENCY_CLOSURE_MISMATCH".into());
    }
    if used.len() > 128 {
        return Err("LIGHT_PROBE_DEPENDENCY_INVALID".into());
    }
    Ok(())
}

#[derive(Debug)]
pub struct Cache {
    asynchronous: bool,
    lane: super::ReadLane<Arc<Resource>>,
    binding: Option<binding::Binding>,
    latest: Option<(Arc<Value>, Option<Arc<Drawables>>)>,
    prepared: Option<PreparedProbes>,
    checks: SourceChecks,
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
            .ok_or("LIGHT_PROBE_SOURCE_NOT_RESIDENT")?;
        match draws {
            Some(draws) => self.checks.validate(data, header, draws.iter()),
            None => self.checks.validate(
                data,
                header,
                header["payload"]["drawables"]
                    .as_array()
                    .into_iter()
                    .flatten(),
            ),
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
            let job = format!("light-probes:{}:{key}", root.display());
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
        return Err("LIGHT_PROBE_RESOURCE_HASH_MISMATCH".into());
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
    use std::time::{Duration, Instant};
    static NEXT: AtomicU64 = AtomicU64::new(0);
    struct Fixture {
        root: PathBuf,
        snapshot: Value,
        data: Resource,
    }
    impl Drop for Fixture {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.root);
        }
    }
    fn fixture() -> Fixture {
        let root = std::env::temp_dir().join(format!(
            "aigame-light-probe-cache-{}-{}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ));
        std::fs::create_dir(&root).unwrap();
        let dependency = json!({"id":"image:wall","kind":"image","projectPath":"wall.png","sourceHash":"c".repeat(64)});
        let row = json!({"id":"object:wall","primitive":"mesh3d","position":[0,0,0],"tint":[0.6,0.6,0.6,1],"texture":dependency});
        let mut snapshot = json!({"payload":{"drawables":[row],"lights":[{"id":"light:sun","kind":"directional","intensity":1}],"resources":[dependency]}});
        let data = Resource {
            version: data::VERSION.into(),
            baker_version: data::BAKER_VERSION.into(),
            source: data::Source {
                contributors: vec![data::Contributor {
                    id: "object:wall".into(),
                    signature: binding::signature(&snapshot["payload"]["drawables"][0]),
                }],
                lighting_hash: binding::lighting_signature(&snapshot).unwrap(),
                dependencies: vec![dependency],
            },
            grid: data::Grid {
                origin: [0.; 3],
                spacing: [1.; 3],
                counts: [2; 3],
            },
            coefficients: vec![[[0.; 3]; 9]; 8],
            visibility: data::Visibility {
                resolution: 8,
                range: 10.,
                moments: vec![vec![[1., 1.]; 64]; 8],
            },
            valid: vec![true; 8],
        };
        let bytes = serde_json::to_vec(&data).unwrap();
        std::fs::write(root.join("room.light-probes.json"), &bytes).unwrap();
        let reference = json!({"id":"lighting:room","kind":"light-probes","projectPath":"room.light-probes.json","sourceHash":format!("{:x}",Sha256::digest(&bytes))});
        snapshot["payload"]["resources"]
            .as_array_mut()
            .unwrap()
            .push(reference.clone());
        snapshot["payload"]["lights"][0]["lightProbes"] =
            json!({"version":binding::VERSION,"resource":reference,"intensity":1});
        Fixture {
            root,
            snapshot,
            data,
        }
    }
    fn wake(cache: &mut Cache) -> mpsc::Receiver<()> {
        let (tx, rx) = mpsc::channel();
        cache.set_wake(Arc::new(move || {
            let _ = tx.send(());
        }));
        rx
    }
    #[test]
    fn immutable_probe_read_reuses_rows_and_intensity_but_rejects_source_versions() {
        let f = fixture();
        let mut cache = Cache::new(false);
        cache.configure(Some(&f.snapshot)).unwrap();
        assert!(cache.prepare(&f.root).unwrap());
        let original = cache.prepared().unwrap().data.clone();
        let bytes = cache.gpu_bytes();
        assert_eq!(bytes, f.data.gpu_bytes().unwrap() as u64);
        assert_eq!(cache.checks.signature_computations, 1);
        let mut moved = f.snapshot.clone();
        moved["payload"]["drawables"]
            .as_array_mut()
            .unwrap()
            .push(json!({"id":"object:dynamic","position":[1,2,3]}));
        moved["payload"]["lights"][0]["lightProbes"]["intensity"] = json!(2);
        for tick in 1..5 {
            moved["tick"] = json!(tick);
            moved["payload"]["drawables"][1]["position"][0] = json!(tick);
            cache.configure(Some(&moved)).unwrap();
            assert!(cache.prepare(&f.root).unwrap());
        }
        assert_eq!(cache.checks.signature_computations, 1);
        assert!(Arc::ptr_eq(&original, &cache.prepared().unwrap().data));
        assert_eq!(cache.prepared().unwrap().intensity, 2.);
        moved["payload"]["drawables"][0]["position"][0] = json!(1);
        assert_eq!(
            cache.configure(Some(&moved)).unwrap_err(),
            "LIGHT_PROBE_SOURCE_VERSION_MISMATCH"
        );
        assert!(cache.prepared().is_none());
        assert_eq!(cache.gpu_bytes(), 0);
        assert_eq!(
            cache.prepare(&f.root).unwrap_err(),
            "LIGHT_PROBE_SOURCE_VERSION_MISMATCH"
        );
        cache.clear();
        cache.configure(Some(&f.snapshot)).unwrap();
        assert!(cache.prepare(&f.root).unwrap());
        cache.clear();
        assert!(cache.prepared().is_none());
        assert_eq!(cache.gpu_bytes(), 0);
        assert_eq!(Arc::strong_count(&original), 1);
    }
    #[test]
    fn probe_missing_lighting_dependencies_and_cache_budget_fail_closed() {
        let f = fixture();
        for (mutation, expected) in [
            (0, "LIGHT_PROBE_SOURCE_NOT_RESIDENT"),
            (1, "LIGHT_PROBE_LIGHTING_VERSION_MISMATCH"),
            (2, "LIGHT_PROBE_DEPENDENCY_VERSION_MISMATCH"),
            (3, "LIGHT_PROBE_SOURCE_DUPLICATE"),
            (4, "LIGHT_PROBE_SOURCE_CACHE_BUDGET"),
        ] {
            let mut snapshot = f.snapshot.clone();
            match mutation {
                0 => snapshot["payload"]["drawables"] = json!([]),
                1 => snapshot["payload"]["lights"][0]["intensity"] = json!(2),
                2 => snapshot["payload"]["resources"][0]["sourceHash"] = json!("d".repeat(64)),
                3 => {
                    let row = snapshot["payload"]["drawables"][0].clone();
                    snapshot["payload"]["drawables"]
                        .as_array_mut()
                        .unwrap()
                        .push(row);
                }
                _ => {
                    snapshot["payload"]["drawables"][0]["oversized"] =
                        json!("x".repeat(SOURCE_CACHE_BYTES))
                }
            }
            let mut cache = Cache::new(false);
            cache.configure(Some(&snapshot)).unwrap();
            assert_eq!(cache.prepare(&f.root).unwrap_err(), expected);
            assert!(cache.prepared().is_none());
            assert_eq!(cache.gpu_bytes(), 0);
        }
        let mut cache = Cache::new(false);
        cache.configure(Some(&f.snapshot)).unwrap();
        std::fs::write(f.root.join("room.light-probes.json"), b"{}").unwrap();
        assert_eq!(
            cache.prepare(&f.root).unwrap_err(),
            "LIGHT_PROBE_RESOURCE_HASH_MISMATCH"
        );
        assert!(cache.prepared().is_none());
        let mut bad = f.data.clone();
        bad.version = "native-light-probes-resource/2".into();
        let bytes = serde_json::to_vec(&bad).unwrap();
        std::fs::write(f.root.join("room.light-probes.json"), &bytes).unwrap();
        let mut next = f.snapshot.clone();
        let hash = json!(format!("{:x}", Sha256::digest(&bytes)));
        next["payload"]["resources"][1]["sourceHash"] = hash.clone();
        next["payload"]["lights"][0]["lightProbes"]["resource"]["sourceHash"] = hash;
        cache.configure(Some(&next)).unwrap();
        assert_eq!(
            cache.prepare(&f.root).unwrap_err(),
            "NATIVE_LIGHT_PROBES_VERSION_UNSUPPORTED"
        );
        assert!(cache.prepared().is_none());
    }
    #[test]
    fn pending_probe_read_validates_latest_source_and_cancel_keeps_bounded_slot() {
        let f = fixture();
        let mut cache = Cache::new(true);
        let ready = wake(&mut cache);
        cache.configure(Some(&f.snapshot)).unwrap();
        let key = cache.binding.as_ref().unwrap().key();
        let job = format!("light-probes:{}:{key}", f.root.display());
        let root = f.root.clone();
        let expected = cache.binding.as_ref().unwrap().resource["sourceHash"]
            .as_str()
            .unwrap()
            .to_owned();
        let (entered, started) = mpsc::channel();
        let (release, held) = mpsc::channel();
        cache
            .lane
            .request(&job, move || {
                entered.send(()).unwrap();
                held.recv().unwrap();
                load(&root, "room.light-probes.json", &expected)
            })
            .unwrap();
        started.recv_timeout(Duration::from_secs(5)).unwrap();
        assert!(!cache.prepare(&f.root).unwrap());
        let mut missing = f.snapshot.clone();
        missing["payload"]["drawables"] = json!([]);
        cache.configure(Some(&missing)).unwrap();
        release.send(()).unwrap();
        ready.recv_timeout(Duration::from_secs(5)).unwrap();
        assert_eq!(
            cache.prepare(&f.root).unwrap_err(),
            "LIGHT_PROBE_SOURCE_NOT_RESIDENT"
        );
        assert!(cache.prepared().is_none());
        cache.clear();
        cache.configure(Some(&f.snapshot)).unwrap();
        let (entered, started) = mpsc::channel();
        let (release, held) = mpsc::channel();
        let data = Arc::new(f.data.clone());
        cache
            .lane
            .request(&job, move || {
                entered.send(()).unwrap();
                held.recv().unwrap();
                Ok(data)
            })
            .unwrap();
        started.recv_timeout(Duration::from_secs(5)).unwrap();
        let submitted = cache.lane.work.submitted;
        cache.configure(None).unwrap();
        cache.configure(Some(&f.snapshot)).unwrap();
        assert!(!cache.prepare(&f.root).unwrap());
        assert_eq!(cache.lane.work.submitted, submitted);
        assert_eq!(cache.lane.work.peak_in_flight, 1);
        release.send(()).unwrap();
        ready.recv_timeout(Duration::from_secs(5)).unwrap();
        let deadline = Instant::now() + Duration::from_secs(5);
        while !cache.prepare(&f.root).unwrap() {
            assert!(Instant::now() < deadline);
            std::thread::yield_now();
        }
        assert_eq!(cache.lane.work.submitted, submitted + 1);
        assert_eq!(cache.lane.work.peak_in_flight, 1);
        assert!(cache.prepared().is_some());
        cache.clear();
        assert_eq!(cache.gpu_bytes(), 0);
        assert!(cache.latest.is_none());
    }

    #[test]
    fn probe_manifest_matches_used_static_references_and_ignores_dynamic_inputs() {
        let f = fixture();
        let rebind = |snapshot: &mut Value, data: &Resource| {
            let bytes = serde_json::to_vec(data).unwrap();
            std::fs::write(f.root.join("room.light-probes.json"), &bytes).unwrap();
            let hash = json!(format!("{:x}", Sha256::digest(&bytes)));
            snapshot["payload"]["resources"][1]["sourceHash"] = hash.clone();
            snapshot["payload"]["lights"][0]["lightProbes"]["resource"]["sourceHash"] = hash;
        };
        // Valid byte hash and unchanged contributor/light signatures cannot
        // compensate for a deleted dependency manifest entry.
        let mut omitted = f.data.clone();
        omitted.source.dependencies.clear();
        let mut snapshot = f.snapshot.clone();
        rebind(&mut snapshot, &omitted);
        let mut cache = Cache::new(false);
        cache.configure(Some(&snapshot)).unwrap();
        assert_eq!(
            cache.prepare(&f.root).unwrap_err(),
            "LIGHT_PROBE_DEPENDENCY_CLOSURE_MISMATCH"
        );
        assert!(cache.prepared().is_none());
        assert_eq!(cache.gpu_bytes(), 0);

        // Only selected static contributors belong to the closure. A separate
        // dynamic object's image and unrelated catalogue resources are excluded.
        let unrelated = json!({"id":"image:dynamic","kind":"image","projectPath":"dynamic.png","sourceHash":"d".repeat(64)});
        let mut dynamic = f.snapshot.clone();
        dynamic["payload"]["drawables"]
            .as_array_mut()
            .unwrap()
            .push(json!({"id":"object:dynamic","texture":unrelated}));
        dynamic["payload"]["resources"]
            .as_array_mut()
            .unwrap()
            .push(unrelated.clone());
        rebind(&mut dynamic, &f.data);
        cache.clear();
        cache.configure(Some(&dynamic)).unwrap();
        assert!(cache.prepare(&f.root).unwrap());
        let mut extra = f.data.clone();
        extra.source.dependencies.push(unrelated);
        rebind(&mut dynamic, &extra);
        cache.configure(Some(&dynamic)).unwrap();
        assert_eq!(
            cache.prepare(&f.root).unwrap_err(),
            "LIGHT_PROBE_DEPENDENCY_CLOSURE_MISMATCH"
        );
        assert!(cache.prepared().is_none());

        // Mesh, material data image and sky image must each be declared, even
        // when the content file and both stored source signatures were updated.
        for slot in ["asset", "material", "environment"] {
            let mut current = f.snapshot.clone();
            let dependency = if slot == "asset" {
                json!({"id":"mesh:wall","kind":"mesh","projectPath":"wall.glb","sourceHash":"e".repeat(64)})
            } else {
                json!({"id":"image:extra","kind":"image","projectPath":"extra.png","sourceHash":"e".repeat(64)})
            };
            match slot {
                "asset" => current["payload"]["drawables"][0]["asset"] = dependency.clone(),
                "material" => {
                    current["payload"]["drawables"][0]["materialBinding"] =
                        json!({"metallicRoughnessTexture":dependency})
                }
                _ => {
                    current["payload"]["lights"][0]["environment"] = json!({"version":"native-environment/1","image":dependency,"intensity":1,"rotationDegrees":0,"tint":[1,1,1]})
                }
            }
            current["payload"]["resources"]
                .as_array_mut()
                .unwrap()
                .push(dependency.clone());
            let mut data = f.data.clone();
            data.source.contributors[0].signature =
                binding::signature(&current["payload"]["drawables"][0]);
            data.source.lighting_hash = binding::lighting_signature(&current).unwrap();
            rebind(&mut current, &data);
            cache.clear();
            cache.configure(Some(&current)).unwrap();
            assert_eq!(
                cache.prepare(&f.root).unwrap_err(),
                "LIGHT_PROBE_DEPENDENCY_CLOSURE_MISMATCH",
                "{slot}"
            );
            data.source.dependencies.push(dependency.clone());
            rebind(&mut current, &data);
            cache.configure(Some(&current)).unwrap();
            assert!(cache.prepare(&f.root).unwrap(), "{slot}");
            // Embedded draw/light ref remains old, but catalogue advances.
            current["payload"]["resources"][2]["sourceHash"] = json!("f".repeat(64));
            assert_eq!(
                cache.configure(Some(&current)).unwrap_err(),
                "LIGHT_PROBE_DEPENDENCY_VERSION_MISMATCH",
                "{slot}"
            );
            assert!(cache.prepared().is_none());
            // Even an identical duplicate catalogue ID is ambiguous admission.
            current["payload"]["resources"][2] = dependency.clone();
            current["payload"]["resources"]
                .as_array_mut()
                .unwrap()
                .push(dependency);
            cache.clear();
            cache.configure(Some(&current)).unwrap();
            assert_eq!(
                cache.prepare(&f.root).unwrap_err(),
                "LIGHT_PROBE_DEPENDENCY_VERSION_MISMATCH",
                "{slot}"
            );
        }
    }
}
