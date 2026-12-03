use super::*;
use crate::audio::assembly::LegacyDevice as RodioDevice;
use crate::{
    ai_game_audio::device_port::Device, ai_game_audio::residency::PcmSource,
    ai_game_audio::state::State, audio::assembly::Server as Output,
};
use serde_json::json;
use sha2::{Digest, Sha256};
use std::{
    path::Path,
    sync::{Mutex, mpsc},
    time::{Instant, SystemTime, UNIX_EPOCH},
};

struct Fixture {
    root: PathBuf,
    resources: Vec<Value>,
    packet: Value,
}
impl Fixture {
    fn new() -> Self {
        let root = std::env::temp_dir().join(format!(
            "native-audio-output-{}-{}",
            std::process::id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(root.join("assets")).unwrap();
        let mut bytes = vec![0u8; 2044];
        bytes[..4].copy_from_slice(b"RIFF");
        bytes[4..8].copy_from_slice(&2036u32.to_le_bytes());
        bytes[8..16].copy_from_slice(b"WAVEfmt ");
        bytes[16..20].copy_from_slice(&16u32.to_le_bytes());
        bytes[20..22].copy_from_slice(&1u16.to_le_bytes());
        bytes[22..24].copy_from_slice(&1u16.to_le_bytes());
        bytes[24..28].copy_from_slice(&8000u32.to_le_bytes());
        bytes[28..32].copy_from_slice(&16000u32.to_le_bytes());
        bytes[32..34].copy_from_slice(&2u16.to_le_bytes());
        bytes[34..36].copy_from_slice(&16u16.to_le_bytes());
        bytes[36..40].copy_from_slice(b"data");
        bytes[40..44].copy_from_slice(&2000u32.to_le_bytes());
        for i in 0..1000 {
            bytes[44 + i * 2..46 + i * 2]
                .copy_from_slice(&((i % 64) as i16 * 512 - 16384).to_le_bytes());
        }
        std::fs::write(root.join("assets/tone.wav"), &bytes).unwrap();
        let resources = vec![
            json!({"id":"clip:tone","kind":"audio","projectPath":"assets/tone.wav","sourceHash":format!("{:x}",Sha256::digest(&bytes))}),
        ];
        let fixture: Value = serde_json::from_str(include_str!(
            "../../../fixtures/engine/runtime/audio-control-source.json"
        ))
        .unwrap();
        let mut voice = fixture["components"][0][1]["value"].clone();
        voice["playing"] = json!(true);
        voice["loop"] = json!(true);
        voice["playSequence"] = json!(1);
        let packet = json!({"version":"native-audio-presentation/1","session":"session:audio","execution":"fixture-revision","tick":0,"revision":0,"reset":true,"source":fixture["audio"],"voices":[{"id":"voice:a","active":true,"state":voice}]});
        Self {
            root,
            resources,
            packet,
        }
    }
    fn state(&self) -> State {
        State::admit(None, self.packet.clone(), Some(self.resources.clone())).unwrap()
    }
    fn delta(&self, revision: u64, tick: u64, volume: f64) -> Value {
        let mut row = self.packet["voices"][0].clone();
        row["state"]["volume"] = json!(volume);
        row["state"]["anchorTick"] = json!(tick);
        row["state"]["positionUnits"] = json!((tick * 8000) % 60000);
        json!({"version":"native-audio-presentation/1","session":"session:audio","execution":"fixture-revision","tick":tick,"revision":revision,"baseRevision":revision-1,"reset":false,"voices":[row]})
    }
}
impl Drop for Fixture {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.root);
    }
}
#[derive(Default)]
struct Metrics {
    starts: usize,
    stops: usize,
    gains: Vec<f32>,
    first: Vec<f32>,
}
#[derive(Default)]
struct Mock {
    metrics: Arc<Mutex<Metrics>>,
    voices: BTreeMap<String, PcmSource>,
    block: Option<(mpsc::Sender<()>, mpsc::Receiver<()>)>,
}
impl Device for Mock {
    fn prepare(&mut self) -> Result<(), String> {
        if let Some((entered, release)) = self.block.take() {
            entered.send(()).unwrap();
            release.recv().unwrap();
        }
        Ok(())
    }
    fn start(&mut self, id: &str, mut source: PcmSource, volume: f32) -> Result<(), String> {
        let mut m = self.metrics.lock().unwrap();
        m.starts += 1;
        m.first.push(source.next().unwrap());
        m.gains.push(volume);
        self.voices.insert(id.into(), source);
        Ok(())
    }
    fn stop(&mut self, id: &str) {
        if self.voices.remove(id).is_some() {
            self.metrics.lock().unwrap().stops += 1;
        }
    }
    fn gain(&mut self, _: &str, volume: f32) {
        self.metrics.lock().unwrap().gains.push(volume);
    }
}
fn wait(mut check: impl FnMut() -> bool) {
    let deadline = Instant::now() + Duration::from_secs(10);
    while !check() {
        assert!(Instant::now() < deadline, "audio progress timed out");
        thread::sleep(Duration::from_millis(1));
    }
}
fn output(root: &Path) -> Output<Mock> {
    Output::new(
        root,
        Mock::default(),
        BTreeMap::from([("bus:effects".into(), 0.5)]),
    )
    .unwrap()
}

#[test]
fn native_audio_output_admission_rejects_stale_or_invalid_atomically() {
    let f = Fixture::new();
    let state = f.state();
    let mut bad = f.delta(2, 1, 0.5);
    assert!(State::admit(Some(&state), bad.clone(), None).is_err());
    bad["baseRevision"] = json!(0);
    bad["revision"] = json!(1);
    bad["voices"][0]["state"]["volume"] = json!(2);
    assert!(State::admit(Some(&state), bad, None).is_err());
    assert_eq!(state.clock.tick.load(Ordering::Acquire), 0);
    let next = State::admit(Some(&state), f.delta(1, 1, 0.5), None).unwrap();
    assert!(State::admit(Some(&next), f.delta(1, 1, 0.5), None).is_err());
    assert!(
        State::admit(None, f.packet.clone(), Some(vec![]))
            .err()
            .unwrap()
            .contains("RESOURCE_MISSING")
    );
}

#[test]
fn native_audio_output_gain_bus_and_idle_reuse_without_restart() {
    let f = Fixture::new();
    let mut out = output(&f.root);
    let initial = Arc::new(f.state());
    initial.clock.paused.store(false, Ordering::Release);
    out.replace(initial.clone()).unwrap();
    wait(|| {
        out.poll().unwrap();
        out.device.metrics.lock().unwrap().starts == 1
    });
    let mut gain = f.delta(1, 3, 0.5);
    gain["voices"][0]["state"]["busId"] = json!("bus:effects");
    let next = Arc::new(State::admit(Some(&initial), gain, None).unwrap());
    out.replace(next).unwrap();
    out.poll().unwrap();
    std::fs::remove_file(f.root.join("assets/tone.wav")).unwrap();
    for _ in 0..128 {
        out.poll().unwrap();
    }
    let m = out.device.metrics.lock().unwrap();
    assert_eq!(m.starts, 1);
    assert_eq!(m.gains, vec![1., 0.25]);
    assert_eq!(out.cache.work.loads, 1);
}

#[test]
fn native_audio_output_pause_seek_completion_and_scene_clear() {
    let f = Fixture::new();
    let mut out = output(&f.root);
    let initial = Arc::new(f.state());
    initial.clock.paused.store(false, Ordering::Release);
    out.replace(initial.clone()).unwrap();
    wait(|| {
        out.poll().unwrap();
        out.device.metrics.lock().unwrap().starts == 1
    });
    initial.clock.paused.store(true, Ordering::Release);
    out.poll().unwrap();
    initial.clock.tick.store(1, Ordering::Release);
    out.poll().unwrap();
    assert_eq!(out.device.metrics.lock().unwrap().starts, 1);
    initial.clock.paused.store(false, Ordering::Release);
    out.poll().unwrap();
    assert_eq!(
        out.device.metrics.lock().unwrap().first[1],
        -13824. / 32768.
    );
    let mut seek = f.delta(1, 1, 1.);
    seek["voices"][0]["state"]["positionUnits"] = json!(30000);
    seek["voices"][0]["state"]["loop"] = json!(false);
    let next = Arc::new(State::admit(Some(&initial), seek, None).unwrap());
    out.replace(next.clone()).unwrap();
    out.poll().unwrap();
    assert_eq!(out.device.metrics.lock().unwrap().starts, 3);
    next.clock.tick.store(6, Ordering::Release);
    for _ in 0..32 {
        out.poll().unwrap();
    }
    assert_eq!(out.device.metrics.lock().unwrap().stops, 3);
    let reset = json!({"version":"native-audio-presentation/1","session":"session:empty","execution":"other","tick":0,"revision":0,"reset":true,"source":null,"voices":[]});
    out.replace(Arc::new(
        State::admit(Some(&next), reset, Some(vec![])).unwrap(),
    ))
    .unwrap();
    out.poll().unwrap();
    assert_eq!(out.cache.resident_bytes(), 0);
}

#[test]
fn native_audio_output_pcm_metadata_mismatch_never_starts_device() {
    let mut f = Fixture::new();
    f.packet["source"]["clips"][0]["frames"] = json!(1001);
    let state = Arc::new(f.state());
    state.clock.paused.store(false, Ordering::Release);
    let mut out = output(&f.root);
    out.replace(state).unwrap();
    let mut failure = None;
    wait(|| {
        if let Err(e) = out.poll() {
            failure = Some(e);
        }
        failure.is_some()
    });
    assert!(
        failure
            .unwrap()
            .starts_with("NATIVE_AUDIO_METADATA_MISMATCH")
    );
    assert_eq!(out.device.metrics.lock().unwrap().starts, 0);
}

#[test]
fn native_audio_output_revision_content_reset_reuses_or_replaces_pcm() {
    let mut f = Fixture::new();
    let mut out = output(&f.root);
    let first = Arc::new(f.state());
    first.clock.paused.store(false, Ordering::Release);
    out.replace(first).unwrap();
    wait(|| {
        out.poll().unwrap();
        out.active_count() == 1
    });
    assert_eq!(out.cache.work.loads, 1);
    let same = Arc::new(f.state());
    same.clock.paused.store(false, Ordering::Release);
    out.replace(same).unwrap();
    assert_eq!(out.active_count(), 0);
    out.poll().unwrap();
    assert_eq!(out.cache.work.loads, 1);
    assert_eq!(out.device.metrics.lock().unwrap().starts, 2);
    let path = f.root.join("assets/tone.wav");
    let mut bytes = std::fs::read(&path).unwrap();
    bytes[44..46].copy_from_slice(&8192i16.to_le_bytes());
    std::fs::write(path, &bytes).unwrap();
    f.resources[0]["sourceHash"] = json!(format!("{:x}", Sha256::digest(&bytes)));
    let changed = Arc::new(f.state());
    changed.clock.paused.store(false, Ordering::Release);
    out.replace(changed).unwrap();
    assert_eq!(out.active_count(), 0);
    wait(|| {
        out.poll().unwrap();
        out.active_count() == 1
    });
    assert_eq!(out.cache.work.loads, 2);
    let m = out.device.metrics.lock().unwrap();
    assert_eq!(m.starts, 3);
    assert_eq!(m.stops, 2);
    assert_eq!(m.first, vec![-0.5, -0.5, 0.25]);
}

#[test]
fn native_audio_output_revision_metadata_reset_rejects_and_recovers() {
    let mut f = Fixture::new();
    let mut out = output(&f.root);
    let first = Arc::new(f.state());
    first.clock.paused.store(false, Ordering::Release);
    out.replace(first).unwrap();
    wait(|| {
        out.poll().unwrap();
        out.active_count() == 1
    });
    f.packet["source"]["clips"][0]["frames"] = json!(1001);
    let bad = Arc::new(f.state());
    bad.clock.paused.store(false, Ordering::Release);
    out.replace(bad).unwrap();
    assert_eq!(out.active_count(), 0);
    assert!(
        out.poll()
            .unwrap_err()
            .starts_with("NATIVE_AUDIO_METADATA_MISMATCH")
    );
    assert_eq!(out.device.metrics.lock().unwrap().starts, 1);
    f.packet["source"]["clips"][0]["frames"] = json!(1000);
    let corrected = Arc::new(f.state());
    corrected.clock.paused.store(false, Ordering::Release);
    out.replace(corrected).unwrap();
    out.poll().unwrap();
    assert_eq!(out.active_count(), 1);
    assert_eq!(out.cache.work.loads, 1);
    assert_eq!(out.device.metrics.lock().unwrap().starts, 2);
}

#[test]
fn native_audio_output_mailbox_coalesces_while_device_is_blocked() {
    let f = Fixture::new();
    let (entered, arrived) = mpsc::channel();
    let (release, resume) = mpsc::channel();
    let metrics = Arc::new(Mutex::new(Metrics::default()));
    let observed = metrics.clone();
    let mut host = AudioService::with_device(
        f.root.clone(),
        BTreeMap::new(),
        Arc::new(|| {}),
        move || Mock {
            metrics,
            block: Some((entered, resume)),
            ..Default::default()
        },
    )
    .unwrap();
    host.apply(f.packet.clone(), Some(f.resources.clone()))
        .unwrap();
    let before_clock = host.notifications.load(Ordering::Acquire);
    host.clock(0, false);
    assert!(host.notifications.load(Ordering::Acquire) > before_clock);
    arrived.recv_timeout(Duration::from_secs(10)).unwrap();
    for revision in 1..=512 {
        host.apply(
            f.delta(revision, 1, if revision == 512 { 0.25 } else { 0.5 }),
            None,
        )
        .unwrap();
    }
    assert!(host.pending.is_some());
    assert_eq!(host.state.as_ref().unwrap().revision, 512);
    assert_eq!(observed.lock().unwrap().starts, 0);
    release.send(()).unwrap();
    wait(|| {
        host.flush().unwrap();
        observed.lock().unwrap().gains.last() == Some(&0.25)
    });
    assert_eq!(observed.lock().unwrap().starts, 1);
    host.join_after_window().unwrap();
    assert!(host.is_finished());
    assert_eq!(observed.lock().unwrap().stops, 1);
}

#[test]
fn native_audio_output_close_does_not_join_blocked_device_on_window_thread() {
    let f = Fixture::new();
    let (entered, arrived) = mpsc::channel();
    let (release, resume) = mpsc::channel();
    let mut host = AudioService::with_device(
        f.root.clone(),
        BTreeMap::new(),
        Arc::new(|| {}),
        move || Mock {
            block: Some((entered, resume)),
            ..Default::default()
        },
    )
    .unwrap();
    host.apply(f.packet.clone(), Some(f.resources.clone()))
        .unwrap();
    let before_clock = host.notifications.load(Ordering::Acquire);
    host.clock(0, false);
    assert!(host.notifications.load(Ordering::Acquire) > before_clock);
    arrived.recv_timeout(Duration::from_secs(10)).unwrap();
    host.request_close();
    assert!(!host.is_finished());
    assert_eq!(host.finish().unwrap_err(), "NATIVE_AUDIO_CLOSE_PENDING");
    assert_eq!(
        host.apply(f.packet.clone(), Some(f.resources.clone()))
            .unwrap_err(),
        "NATIVE_AUDIO_CLOSED"
    );
    release.send(()).unwrap();
    wait(|| host.is_finished());
    host.finish().unwrap();
}

#[test]
fn native_audio_output_host_projects_images_only_for_image_capable_packages() {
    let fixture = Fixture::new();
    let mut resources = fixture.resources.clone();
    resources.push(json!({
        "id": "image:atlas", "kind": "image", "projectPath": "assets/atlas.png",
        "sourceHash": "a".repeat(64)
    }));
    for (version, images_allowed) in [
        ("native-player/8", false),
        ("native-player/9", true),
        ("native-player/13", true),
        ("native-player/14", true),
    ] {
        let package = serde_json::from_value(json!({
            "schemaVersion": "3.0.0", "sdkVersion": "game-sdk/2", "kind": "ai-game-studio/player-package",
            "project": {"id": "fixture:game", "name": "Audio", "version": "1"}, "scene": {},
            "runtime": {"tickRate": 60, "memoryBytes": 67108864, "stackBytes": 1048576,
                        "native": {"version": version}}
        }))
        .unwrap();
        let mut app = crate::GameHost::new(package, fixture.root.clone());
        let metrics = Arc::new(Mutex::new(Metrics::default()));
        let observed = metrics.clone();
        app.audio.device = Some(
            AudioService::with_device(
                fixture.root.clone(),
                BTreeMap::new(),
                Arc::new(|| {}),
                move || Mock { metrics, ..Default::default() },
            )
            .unwrap(),
        );
        app.accept_native_audio(fixture.packet.clone(), Some(resources.clone()));
        let service = app.audio.device.as_mut().unwrap();
        if images_allowed {
            assert_eq!(app.audio.failure, None, "{version}");
            assert_eq!(
                *service.state.as_ref().unwrap().resources, fixture.resources,
                "{version}"
            );
            service.clock(0, false);
            wait(|| {
                service.flush().unwrap();
                observed.lock().unwrap().starts == 1
            });
            assert_eq!(observed.lock().unwrap().first, [-0.5], "{version}");
        } else {
            assert!(
                app.audio.failure.as_deref().unwrap().contains("NATIVE_RESOURCE_ENTRY"),
                "{version}"
            );
            assert!(service.state.is_none(), "{version}");
        }
        service.join_after_window().unwrap();
    }
}

#[test]
fn native_audio_output_player_app_commit_pause_restore_and_close() {
    let f = Fixture::new();
    let mut program: Value = serde_json::from_str(include_str!(
        "../../../fixtures/engine/runtime/audio-control-source.json"
    ))
    .unwrap();
    program["modules"][0]["code"] = json!(
        "exports.run={onFixedUpdate(ctx){if(ctx.tick===0)ctx.controlAudio({voice:'voice:a',control:{op:'play',clip:'clip:tone',looping:true}});}};"
    );
    let scene = json!({"id":"scene:audio","space":"2d","objects":[{"id":"actor:a","name":"Audio","parentId":null,"enabled":true,"order":0,"components":[{"id":"instance:audio","type":"audio:voice","enabled":true,"data":program["components"][0][1]["value"]}]}]});
    let bundle = json!({"version":"native-player/5","program":program,"resources":f.resources});
    let package:crate::package::PlayerPackage=serde_json::from_value(json!({"schemaVersion":"3.0.0","sdkVersion":"game-sdk/2","kind":"ai-game-studio/player-package","project":{"id":"fixture:game","name":"Audio","version":"1"},"scene":scene,"runtime":{"tickRate":60,"manifest":{},"modules":[],"memoryBytes":67108864,"stackBytes":1048576,"native":bundle}})).unwrap();
    let save_root = f.root.join("saves");
    std::fs::create_dir_all(&save_root).unwrap();
    let mut worker = crate::execution_host::SimulationRunner::open_with_persistence(
        bundle,
        scene,
        None,
        None,
        Some(crate::execution_host::SaveConfiguration {
            root: save_root,
            game_id: "fixture:game".into(),
        }),
    )
    .unwrap();
    let mut app = crate::GameHost::new(package, f.root.clone());
    let metrics = Arc::new(Mutex::new(Metrics::default()));
    let observed = metrics.clone();
    app.audio.device = Some(
        AudioService::with_device(
            f.root.clone(),
            BTreeMap::new(),
            Arc::new(|| {}),
            move || Mock {
                metrics,
                ..Default::default()
            },
        )
        .unwrap(),
    );
    app.view.snapshot = worker.take_initial().map(Into::into);
    app.accept_native_audio(
        worker.take_initial_audio().unwrap(),
        Some(f.resources.clone()),
    );
    app.native_worker = Some(worker);
    app.native_worker.as_mut().unwrap().submit(&[]).unwrap();
    wait(|| {
        app.poll_native_commits().unwrap();
        app.sync_native_audio();
        app.tick == 1 && observed.lock().unwrap().starts == 1
    });
    app.application.schedule.pause(Instant::now());
    app.sync_native_audio();
    wait(|| observed.lock().unwrap().stops == 1);
    app.application.schedule
        .resume(Instant::now(), &mut app.last_tick)
        .unwrap();
    app.sync_native_audio();
    wait(|| observed.lock().unwrap().starts == 2);
    app.native_worker
        .as_mut()
        .unwrap()
        .submit_persistence("save:audio", "slot", false)
        .unwrap();
    wait(|| {
        app.poll_native_commits().unwrap();
        !app.native_worker.as_ref().unwrap().in_flight()
    });
    app.native_worker.as_mut().unwrap().submit(&[]).unwrap();
    wait(|| {
        app.poll_native_commits().unwrap();
        app.tick == 2
    });
    app.native_worker
        .as_mut()
        .unwrap()
        .submit_persistence("load:audio", "slot", true)
        .unwrap();
    wait(|| {
        app.poll_native_commits().unwrap();
        app.sync_native_audio();
        app.tick == 1 && observed.lock().unwrap().starts == 3
    });
    assert!(app.audio.failure.is_none());
    app.request_native_cancel().unwrap();
    // An already committed receipt may arrive while cancellation drains. Its
    // simulation state is accepted, but it must not reopen a closing device.
    app.accept_native_audio(json!({}), None);
    assert!(app.audio.device.is_some());
    assert!(app.audio.failure.is_none());
    wait(|| app.poll_native_cancel().unwrap());
    assert!(app.audio.device.is_none());
    assert!(app.application.is_closed());
    assert_eq!(observed.lock().unwrap().stops, 3);
}

#[test]
#[ignore = "Explicit default-device probe; does not establish captured signal or listening quality"]
fn native_audio_output_device_probe() {
    let mut f = Fixture::new();
    f.packet["voices"][0]["state"]["volume"] = json!(0.01);
    f.packet["voices"][0]["state"]["loop"] = json!(false);
    let state = Arc::new(f.state());
    state.clock.paused.store(false, Ordering::Release);
    let mut out = Output::new(&f.root, RodioDevice::default(), BTreeMap::new()).unwrap();
    out.replace(state.clone()).unwrap();
    wait(|| {
        out.poll().unwrap();
        out.active_count() == 1
    });
    thread::sleep(Duration::from_millis(200));
    state.clock.tick.store(12, Ordering::Release);
    out.poll().unwrap();
    assert_eq!(out.active_count(), 0);
    assert_eq!(out.cache.work.loads, 1);
    println!(
        "{}",
        json!({"kind":"native-audio-device-probe/1","defaultDeviceOpened":true,"sourceFrames":1000,"sampleRate":8000,"volume":0.01,"decodeLoads":1,"signalCaptured":false,"listeningQualified":false})
    );
}
