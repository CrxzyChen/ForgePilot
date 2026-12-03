use super::*;
use crate::{
    buses::{Bus, LowPass, Send},
    residency::PcmClip,
};
fn bus(id: &str, target: Option<&str>) -> Bus {
    Bus {
        schema_version: "native-audio-bus/2".into(),
        bus_id: id.into(),
        volume: 1.,
        muted: false,
        solo: false,
        bypass: false,
        send: target.map(|s| Send {
            target: s.into(),
            gain: 1.,
        }),
        low_pass: LowPass {
            enabled: false,
            cutoff_hz: 1000.,
        },
    }
}
fn rows() -> Vec<(Bus, bool)> {
    vec![
        (bus("bus:master", None), true),
        (bus("bus:fx", Some("bus:master")), true),
        (bus("bus:child", Some("bus:fx")), true),
    ]
}
fn setup(rows: &[(Bus, bool)], rate: u32, channels: u16) -> (Owner, Output) {
    create(
        &RoutingPlan::compile(rows).unwrap(),
        StreamFormat {
            channels,
            sample_rate: rate,
        },
    )
    .unwrap()
}
fn mix(bus: &str, gain: f32, pan: Option<f32>) -> VoiceMix {
    VoiceMix {
        bus: bus.into(),
        gain,
        pan,
    }
}
fn frame(out: &mut Output) -> [f32; 2] {
    [out.next().unwrap(), out.next().unwrap()]
}
fn close(a: f32, b: f32) {
    assert!((a - b).abs() < 2e-5, "{a} != {b}");
}

#[test]
fn routing_rejects_cycles_unknown_nodes_and_parameter_budgets() {
    let good = rows();
    assert!(RoutingPlan::compile(&good).is_ok());
    let mut bad = good.clone();
    bad[1].0.send.as_mut().unwrap().target = "bus:child".into();
    assert!(RoutingPlan::compile(&bad).is_err());
    bad = good.clone();
    bad[1].0.send.as_mut().unwrap().target = "bus:unknown".into();
    assert!(RoutingPlan::compile(&bad).is_err());
    bad = good.clone();
    bad[0].0.send = Some(Send {
        target: "bus:fx".into(),
        gain: 1.,
    });
    assert!(RoutingPlan::compile(&bad).is_err());
    for value in [f64::NAN, -1., 20001.] {
        bad = good.clone();
        bad[1].0.low_pass.cutoff_hz = value;
        assert!(RoutingPlan::compile(&bad).is_err());
    }
    bad = good.clone();
    bad[1].0.volume = 1.1;
    assert!(RoutingPlan::compile(&bad).is_err());
    bad = good.clone();
    bad[1].0.send.as_mut().unwrap().gain = f64::INFINITY;
    assert!(RoutingPlan::compile(&bad).is_err());
    let many: Vec<_> = (0..33)
        .map(|i| (bus(&format!("bus:{i}"), Some("bus:master")), true))
        .collect();
    assert!(RoutingPlan::compile(&many).is_err());
}
#[test]
fn bus_updates_preserve_pcm_phase_and_sum_before_filtering() {
    let mut rows = rows();
    let (mut owner, mut out) = setup(&rows, 8000, 2);
    let samples: Vec<_> = (0..10000).map(|i| i as f32 / 10000.).collect();
    let clip = PcmClip::test_pcm(samples, 8000, 1);
    for id in ["voice:a", "voice:b"] {
        owner.start(id, clip.source(0, true).unwrap(), 1.).unwrap();
        owner.mix(id, &mix("bus:child", 0.25, None)).unwrap();
    }
    owner.commit();
    for i in 0..150 {
        close(frame(&mut out)[0], i as f32 / 10000. * 0.5);
    }
    rows[1].0.volume = 0.5;
    rows[2].0.send.as_mut().unwrap().gain = 0.5;
    owner
        .configure(&RoutingPlan::compile(&rows).unwrap())
        .unwrap();
    owner.commit();
    for i in 150..300 {
        close(frame(&mut out)[0], i as f32 / 10000. * 0.125);
    }
    assert_eq!(owner.ids.len(), 2);
    assert_eq!(Arc::strong_count(&clip), 3);
    rows[1].0.low_pass.enabled = true;
    owner
        .configure(&RoutingPlan::compile(&rows).unwrap())
        .unwrap();
    owner.commit();
    let alpha = 1. - (-std::f32::consts::TAU * 1000. / 8000.).exp();
    let mut history = 0.;
    for i in 300..500 {
        history += alpha * (i as f32 / 10000. * 0.25 - history);
        close(frame(&mut out)[0], history * 0.5);
    }
    owner.clear();
    owner.commit();
    close(frame(&mut out)[0], 0.);
    owner.commit();
    assert_eq!(Arc::strong_count(&clip), 1);
}
#[test]
fn fixed_pcm_filter_energy_mute_solo_and_bypass_are_audible_semantics() {
    let mut rows = rows();
    rows[1].0.low_pass.enabled = true;
    rows[1].0.low_pass.cutoff_hz = 100.;
    let (mut owner, mut out) = setup(&rows, 8000, 2);
    let clip = PcmClip::test_pcm(vec![1., -1.].repeat(4000), 8000, 1);
    owner
        .start("voice:a", clip.source(0, true).unwrap(), 1.)
        .unwrap();
    owner.mix("voice:a", &mix("bus:child", 1., None)).unwrap();
    owner.commit();
    let energy = (0..2000).map(|_| frame(&mut out)[0].powi(2)).sum::<f32>() / 2000.;
    assert!(energy < 0.01 && energy > 0.0001);
    rows[1].0.bypass = true;
    owner
        .configure(&RoutingPlan::compile(&rows).unwrap())
        .unwrap();
    owner.commit();
    for _ in 0..100 {
        close(frame(&mut out)[0].abs(), 1.);
    }
    rows[1].0.muted = true;
    owner
        .configure(&RoutingPlan::compile(&rows).unwrap())
        .unwrap();
    owner.commit();
    assert_eq!(frame(&mut out), [0., 0.]);
    rows[1].0.muted = false;
    rows[1].0.solo = true;
    owner
        .configure(&RoutingPlan::compile(&rows).unwrap())
        .unwrap();
    owner.commit();
    close(frame(&mut out)[0].abs(), 1.);
    owner.mix("voice:a", &mix("bus:master", 1., None)).unwrap();
    owner.commit();
    assert_eq!(frame(&mut out), [0., 0.]);
    // An unrelated direct master voice must not leak through a solo branch.
    rows.push((bus("bus:other", Some("bus:master")), true));
    owner.clear();
    owner.commit();
    frame(&mut out);
    owner.commit();
    owner
        .configure(&RoutingPlan::compile(&rows).unwrap())
        .unwrap();
    owner
        .start("voice:b", clip.source(0, true).unwrap(), 1.)
        .unwrap();
    owner.mix("voice:b", &mix("bus:other", 1., None)).unwrap();
    owner.commit();
    assert_eq!(frame(&mut out), [0., 0.]);
}
#[test]
fn spatial_pan_and_device_formats_follow_fixed_pcm_oracles() {
    let clip = PcmClip::test_pcm(vec![0.25, 0.75].repeat(800), 8000, 2);
    for pan in [-1., 0., 1.] {
        let (mut owner, mut out) = setup(&rows(), 8000, 2);
        owner
            .start("voice:a", clip.source(0, true).unwrap(), 1.)
            .unwrap();
        owner.mix("voice:a", &mix("bus:fx", 1., Some(pan))).unwrap();
        owner.commit();
        let f = frame(&mut out);
        close(f[0], 0.5 * ((1. - pan) * 0.5).sqrt());
        close(f[1], 0.5 * ((1. + pan) * 0.5).sqrt());
        close(f[0] * f[0] + f[1] * f[1], 0.25);
    }
    for channels in [1, 2, 6] {
        for rate in [8000, 44100, 192000] {
            let (mut owner, mut out) = setup(&rows(), rate, channels);
            owner
                .start("voice:a", clip.source(0, true).unwrap(), 1.)
                .unwrap();
            owner.mix("voice:a", &mix("bus:fx", 1., None)).unwrap();
            owner.commit();
            for _ in 0..100 {
                for c in 0..channels {
                    close(
                        out.next().unwrap(),
                        if channels == 1 {
                            0.5
                        } else if c == 0 {
                            0.25
                        } else if c == 1 {
                            0.75
                        } else {
                            0.
                        },
                    );
                }
            }
        }
    }
    let ramp = PcmClip::test_pcm((0..100).map(|i| i as f32 / 100.).collect(), 8000, 1);
    let (mut owner, mut out) = setup(&rows(), 16000, 2);
    owner
        .start("voice:a", ramp.source(0, false).unwrap(), 1.)
        .unwrap();
    owner.commit();
    for i in 0..198 {
        close(frame(&mut out)[0], i as f32 / 200.);
    }
    close(frame(&mut out)[0], 0.99);
    close(frame(&mut out)[0], 0.99);
    assert_eq!(frame(&mut out), [0., 0.]);
}
#[test]
fn graph_pause_seek_permits_saturation_and_reclamation_are_bounded() {
    let clip = PcmClip::test_pcm((0..1000).map(|i| i as f32 / 1000.).collect(), 8000, 1);
    let (mut owner, mut out) = setup(&rows(), 8000, 2);
    let permit = Arc::new(AtomicBool::new(true));
    owner
        .start(
            "voice:a",
            clip.source(250, true).unwrap().with_permit(permit.clone()),
            1.,
        )
        .unwrap();
    owner.commit();
    close(out.next().unwrap(), 0.25);
    permit.store(false, Ordering::Release);
    assert_eq!(out.next(), Some(0.));
    assert_eq!(frame(&mut out), [0., 0.]);
    owner.stop("voice:a");
    owner.commit();
    frame(&mut out);
    owner.commit();
    assert_eq!(Arc::strong_count(&clip), 1);
    owner
        .start("voice:a", clip.source(500, true).unwrap(), 1.)
        .unwrap();
    owner.commit();
    close(frame(&mut out)[0], 0.5);
    // Holding the mailbox cannot block the callback or consume a partial plan.
    let shared = owner.shared.clone();
    let held = shared.transfer.lock().unwrap();
    close(frame(&mut out)[0], 0.501);
    drop(held);
    owner.clear();
    owner.commit();
    assert_eq!(frame(&mut out), [0., 0.]);
    owner.commit();
    for i in 0..128 {
        owner
            .start(&format!("voice:{i}"), clip.source(0, true).unwrap(), 0.001)
            .unwrap();
    }
    assert_eq!(
        owner
            .start("voice:overflow", clip.source(0, true).unwrap(), 1.)
            .unwrap_err(),
        "NATIVE_AUDIO_GRAPH_VOICE_LIMIT"
    );
    owner.commit();
    frame(&mut out);
    assert_eq!(owner.ids.len(), 128);
    owner.clear();
    owner.commit();
    assert_eq!(frame(&mut out), [0., 0.]);
    owner.commit();
    assert_eq!(Arc::strong_count(&clip), 1);
    drop(owner);
    assert_eq!(frame(&mut out), [0., 0.]);
}
