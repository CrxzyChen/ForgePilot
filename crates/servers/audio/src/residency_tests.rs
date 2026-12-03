use super::*;
type AudioResidency = super::AudioResidency<crate::context::TestContext>;
use rodio::Source;
use serde_json::json;
use sha2::{Digest, Sha256};
use std::time::{Instant, SystemTime, UNIX_EPOCH};

struct Fixture {
    root: PathBuf,
    entry: Value,
}
impl Fixture {
    fn new() -> Self {
        let root = std::env::temp_dir().join(format!(
            "native-pcm-{}-{}",
            std::process::id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(root.join("assets")).unwrap();
        let mut bytes = Vec::new();
        bytes.extend_from_slice(b"RIFF");
        bytes.extend_from_slice(&44u32.to_le_bytes());
        bytes.extend_from_slice(b"WAVEfmt ");
        bytes.extend_from_slice(&16u32.to_le_bytes());
        bytes.extend_from_slice(&1u16.to_le_bytes());
        bytes.extend_from_slice(&2u16.to_le_bytes());
        bytes.extend_from_slice(&8000u32.to_le_bytes());
        bytes.extend_from_slice(&32000u32.to_le_bytes());
        bytes.extend_from_slice(&4u16.to_le_bytes());
        bytes.extend_from_slice(&16u16.to_le_bytes());
        bytes.extend_from_slice(b"data");
        bytes.extend_from_slice(&8u32.to_le_bytes());
        for sample in [-32768i16, 0, 16384, 32767] {
            bytes.extend_from_slice(&sample.to_le_bytes());
        }
        std::fs::write(root.join("assets/tone.wav"), &bytes).unwrap();
        let entry = json!({"id":"clip:a","kind":"audio","projectPath":"assets/tone.wav","sourceHash":format!("{:x}",Sha256::digest(&bytes))});
        Self { root, entry }
    }
    fn cache(&self) -> AudioResidency {
        AudioResidency::new(&self.root, &[self.entry.clone()]).unwrap()
    }
}
impl Drop for Fixture {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.root);
    }
}
fn loaded(cache: &mut AudioResidency, id: &str) -> Result<Arc<PcmClip>, String> {
    let end = Instant::now() + Duration::from_secs(10);
    loop {
        if let Some(value) = cache.poll(id)? {
            return Ok(value);
        }
        assert!(Instant::now() < end, "audio background load did not finish");
        std::thread::sleep(Duration::from_millis(1));
    }
}

#[test]
fn native_audio_residency_aliases_share_decode_and_voice_samples() {
    let fixture = Fixture::new();
    let mut cache = fixture.cache();
    let mut alias = fixture.entry.clone();
    alias["id"] = json!("clip:b");
    cache
        .replace_catalog(&[fixture.entry.clone(), alias])
        .unwrap();
    let clip = loaded(&mut cache, "clip:a").unwrap();
    assert_eq!(clip.samples(), &[-1., 0., 0.5, 32767. / 32768.]);
    assert_eq!(
        (clip.frames(), clip.channels, clip.sample_rate),
        (2, 2, 8000)
    );
    // A stable admitted resource uses resident content even if the disk becomes
    // unavailable. Re-reading belongs to explicit source invalidation below.
    std::fs::remove_file(fixture.root.join("assets/tone.wav")).unwrap();
    for _ in 0..100 {
        assert!(Arc::ptr_eq(&clip, &cache.poll("clip:b").unwrap().unwrap()));
    }
    let a = clip.source(0, false).unwrap();
    let b = a.clone();
    assert!(Arc::ptr_eq(&a.clip, &b.clip));
    assert_eq!(a.collect::<Vec<_>>(), b.collect::<Vec<_>>());
    assert_eq!(
        (cache.work.loads, cache.lane.work.submitted, cache.work.hits),
        (1, 1, 100)
    );
    assert_eq!(cache.resident_bytes(), 16);
}

#[test]
fn native_audio_residency_pcm_source_seek_loop_and_end() {
    let fixture = Fixture::new();
    let mut cache = fixture.cache();
    let clip = loaded(&mut cache, "clip:a").unwrap();
    assert_eq!(
        clip.source(1, false).unwrap().collect::<Vec<_>>(),
        [0.5, 32767. / 32768.]
    );
    assert_eq!(clip.source(2, false).unwrap().next(), None);
    assert!(clip.source(3, true).is_err());
    let mut looping = clip.source(2, true).unwrap();
    assert_eq!(looping.total_duration(), None);
    assert_eq!(
        looping.by_ref().take(8).collect::<Vec<_>>(),
        clip.samples().repeat(2)
    );
    looping.try_seek(Duration::from_micros(125)).unwrap();
    assert_eq!(looping.next(), Some(0.5));
    let mut once = clip.source(0, false).unwrap();
    assert_eq!(once.total_duration(), Some(Duration::from_micros(250)));
    once.try_seek(Duration::MAX).unwrap();
    assert_eq!(once.next(), None);
}

#[test]
fn native_audio_residency_budget_tracks_live_sources_after_eviction() {
    let fixture = Fixture::new();
    let mut cache = fixture.cache();
    cache.limit = 16;
    let clip = loaded(&mut cache, "clip:a").unwrap();
    let voice = clip.source(0, true).unwrap();
    drop(clip);
    cache.invalidate();
    assert_eq!(cache.resident_bytes(), 16);
    assert_eq!(
        loaded(&mut cache, "clip:a").err().unwrap(),
        "AUDIO_RESIDENT_BUDGET_EXCEEDED"
    );
    assert_eq!(cache.resident_bytes(), 16);
    drop(voice);
    assert_eq!(cache.resident_bytes(), 0);
    cache.invalidate();
    let clip = loaded(&mut cache, "clip:a").unwrap();
    assert_eq!(cache.resident_bytes(), 16);
    cache.replace_catalog(&[]).unwrap();
    assert_eq!(cache.resident_bytes(), 16);
    drop(clip);
    assert_eq!(cache.resident_bytes(), 0);
}

#[test]
fn native_audio_residency_revision_invalidates_and_failures_do_not_retry() {
    let fixture = Fixture::new();
    let mut cache = fixture.cache();
    let clip = loaded(&mut cache, "clip:a").unwrap();
    let mut bytes = std::fs::read(fixture.root.join("assets/tone.wav")).unwrap();
    bytes[44] = 1;
    std::fs::write(fixture.root.join("assets/tone.wav"), &bytes).unwrap();
    cache.invalidate();
    let error = loaded(&mut cache, "clip:a").err().unwrap();
    assert!(error.starts_with("RESOURCE_CONTENT_HASH_MISMATCH"));
    let submitted = cache.lane.work.submitted;
    for _ in 0..100 {
        assert_eq!(cache.poll("clip:a").err().unwrap(), error);
    }
    assert_eq!(cache.lane.work.submitted, submitted);
    let mut replacement = fixture.entry.clone();
    replacement["sourceHash"] = json!(format!("{:x}", Sha256::digest(&bytes)));
    cache.replace_catalog(&[replacement]).unwrap();
    let new = loaded(&mut cache, "clip:a").unwrap();
    assert!(!Arc::ptr_eq(&clip, &new));
    assert_ne!(clip.samples(), new.samples());
    assert_eq!(cache.resident_bytes(), 32);
    drop(clip);
    assert_eq!(cache.resident_bytes(), 16);
}

#[test]
fn native_audio_residency_reordered_requests_and_atomic_catalog() {
    let fixture = Fixture::new();
    let mut cache = fixture.cache();
    let mut second = fixture.entry.clone();
    second["id"] = json!("clip:b");
    second["projectPath"] = json!("assets/second.wav");
    std::fs::copy(
        fixture.root.join("assets/tone.wav"),
        fixture.root.join("assets/second.wav"),
    )
    .unwrap();
    cache
        .replace_catalog(&[fixture.entry.clone(), second])
        .unwrap();
    assert!(cache.poll("clip:a").unwrap().is_none());
    // Do not poll the first ID again. The lane must still drain and allow B.
    let _ = loaded(&mut cache, "clip:b").unwrap();
    assert_eq!((cache.work.loads, cache.lane.work.submitted), (2, 2));
    let before = cache.resident_bytes();
    let mut conflict = fixture.entry.clone();
    conflict["id"] = json!("clip:c");
    conflict["sourceHash"] = json!("a".repeat(64));
    assert!(
        cache
            .replace_catalog(&[fixture.entry.clone(), conflict])
            .is_err()
    );
    assert!(cache.poll("clip:b").unwrap().is_some());
    assert_eq!(cache.resident_bytes(), before);
}

#[test]
fn native_audio_residency_cancelled_job_cannot_publish_to_new_catalog() {
    use std::sync::mpsc;
    let fixture = Fixture::new();
    let mut cache = fixture.cache();
    let binding = cache.bindings["clip:a"].clone();
    let (entered, arrived) = mpsc::channel();
    let (release, resume) = mpsc::channel();
    assert!(
        cache
            .lane
            .poll(&binding.key, move || {
                entered.send(()).unwrap();
                resume.recv().unwrap();
                Err("STALE_ERROR".into())
            })
            .unwrap()
            .is_none()
    );
    cache.loading = Some(binding);
    arrived.recv_timeout(Duration::from_secs(10)).unwrap();
    cache.replace_catalog(&[]).unwrap();
    cache.replace_catalog(&[fixture.entry.clone()]).unwrap();
    // This poll returns while the old worker is deliberately blocked, proving
    // no window-thread join/read/decode and no second job before cancellation exits.
    assert!(cache.poll("clip:a").unwrap().is_none());
    assert_eq!(cache.lane.work.submitted, 1);
    release.send(()).unwrap();
    let clip = loaded(&mut cache, "clip:a").unwrap();
    assert_eq!(clip.frames(), 2);
    assert_eq!(
        (cache.lane.work.cancelled, cache.lane.work.discarded),
        (1, 1)
    );
    assert_eq!(cache.work.failures, 0);
}
