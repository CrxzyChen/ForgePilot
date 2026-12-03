use super::*;
use crate::residency::PcmClip;
type AudioResidency = crate::residency::AudioResidency<crate::context::TestContext>;
use base64::Engine;
use serde_json::Value;
use std::{
    path::PathBuf,
    time::{Instant, SystemTime, UNIX_EPOCH},
};
struct Fixture {
    root: PathBuf,
    cache: AudioResidency,
    clip: Arc<PcmClip>,
}
impl Fixture {
    fn new() -> Self {
        let root = std::env::temp_dir().join(format!(
            "r16-voice-batch-{}-{}",
            std::process::id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(root.join("assets")).unwrap();
        let f: Value = serde_json::from_str(include_str!(
            "../../../../fixtures/engine/runtime/audio2-player-reference.json"
        ))
        .unwrap();
        for (path, bytes) in f["waves"].as_object().unwrap() {
            assert!(path.starts_with("assets/") && !path.contains(".."));
            std::fs::write(
                root.join(path),
                base64::engine::general_purpose::STANDARD
                    .decode(bytes.as_str().unwrap())
                    .unwrap(),
            )
            .unwrap();
        }
        let mut cache = AudioResidency::new(&root, &[]).unwrap();
        cache
            .replace_audio2_catalog(f["resources"].as_array().unwrap())
            .unwrap();
        let id = f["resources"][0]["id"].as_str().unwrap();
        let until = Instant::now() + Duration::from_secs(10);
        let clip = loop {
            if let Some(c) = cache.poll(id).unwrap() {
                break c;
            }
            assert!(Instant::now() < until);
            std::thread::sleep(Duration::from_millis(1));
        };
        Self {
            root: root.canonicalize().unwrap(),
            cache,
            clip,
        }
    }
}
impl Drop for Fixture {
    fn drop(&mut self) {
        let tmp = std::env::temp_dir().canonicalize().unwrap();
        assert!(self.root.starts_with(&tmp) && self.root != tmp);
        std::fs::remove_dir_all(&self.root).unwrap();
    }
}
#[test]
fn player_audio_batch_same_content_starts_coherently_and_gain_preserves_phase() {
    let f = Fixture::new();
    let mut voices = Voices::default();
    for i in 0..8 {
        voices.start(
            &format!("voice:{i}"),
            f.clip.source(0, true).unwrap(),
            0.125,
        );
        std::thread::yield_now();
    }
    let mut batch = voices.take(2, 44100).unwrap();
    assert!(voices.take(2, 44100).is_none());
    let mut reference = UniformSourceIterator::new(
        crate::backend::rodio_cpu::Pcm(f.clip.source(0, true).unwrap()),
        2,
        44100,
    );
    for _ in 0..10000 {
        assert!((batch.next().unwrap() - reference.next().unwrap()).abs() < 1e-6);
    }
    for i in 0..4 {
        voices.gain(&format!("voice:{i}"), 0.0);
    }
    for _ in 0..10000 {
        assert!((batch.next().unwrap() - reference.next().unwrap() * 0.5).abs() < 1e-6);
    }
    voices.clear();
    assert!(batch.next().is_none());
    assert_eq!(f.cache.work.loads, 1);
}
#[test]
fn player_audio_batch_stopped_generation_and_prefetched_samples_cannot_revive() {
    let f = Fixture::new();
    let mut voices = Voices::default();
    let permit = Arc::new(AtomicBool::new(true));
    voices.start(
        "voice:a",
        f.clip
            .source(0, true)
            .unwrap()
            .with_playback_permit(permit.clone()),
        1.0,
    );
    let mut old = voices.take(2, 44100).unwrap();
    assert!(old.next().is_some());
    permit.store(false, Ordering::Release);
    assert!(old.next().is_none());
    voices.start("voice:a", f.clip.source(120, true).unwrap(), 1.0);
    let mut next = voices.take(2, 44100).unwrap();
    assert!(old.next().is_none());
    assert!(next.next().is_some());
    voices.stop("voice:a");
    assert!(next.next().is_none());
}

#[test]
fn player_audio_batch_delivery_cancellation_rejects_prefetched_samples_independently_of_device() {
    let f = Fixture::new();
    let mut voices = Voices::default();
    let delivery = Arc::new(AtomicBool::new(true));
    let device = Arc::new(AtomicBool::new(true));
    voices.start(
        "voice:a",
        f.clip
            .source(0, true)
            .unwrap()
            .with_delivery_permit(delivery.clone())
            .with_permit(device.clone()),
        1.0,
    );
    let mut batch = voices.take(2, 44100).unwrap();
    assert!(batch.next().is_some());
    delivery.store(false, Ordering::Release);
    assert!(device.load(Ordering::Acquire));
    assert!(batch.next().is_none());
    voices.start(
        "voice:a",
        f.clip.source(0, true).unwrap().with_permit(device),
        1.0,
    );
    assert!(voices.take(2, 44100).unwrap().next().is_some());
    assert!(batch.next().is_none());
}
