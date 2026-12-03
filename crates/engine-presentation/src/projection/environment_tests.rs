use super::*;
use crate::projection::packet::Packet;
use crate::read_model::ReadModel;
use crate::projection::prepare::Owner;
use ai_game_runtime::commit::CommitIdentity;
use std::sync::Arc;

fn defaults(text: &str) -> Value {
    let descriptor: Value = serde_json::from_str(text).unwrap();
    Value::Object(
        descriptor["fields"]
            .as_array()
            .unwrap()
            .iter()
            .map(|field| {
                (
                    field["name"].as_str().unwrap().to_owned(),
                    field["default"].clone(),
                )
            })
            .collect(),
    )
}
fn source() -> ReadModel {
    let component = |kind: &str, value: Value| ComponentData {
        enabled: true,
        component_type: Some(kind.into()),
        value,
    };
    ReadModel {
        game_pause: None,
            failed: false,
        metadata: ["neutral:camera", "neutral:sun", "neutral:cube"].into_iter().map(|id|
            (id.into(), json!({"enabled":true,"visible":true,"order":0}))).collect(),
        components: [
            ("neutral:camera".into(), [("neutral:camera".into(), component("render:camera3d", json!({"fieldOfView":60,"primary":true,"near":0.1,"far":100,"clearColor":"#08121f","projection":"perspective","orthographicHeight":30})))].into()),
            ("neutral:cube".into(), [("mesh".into(), component("render:mesh3d", json!({"primitive":"cube"})))].into()),
            ("neutral:sun".into(), [
                ("c:light".into(), component(ai_game_rendering::native_directional_lights::TYPE, defaults(include_str!("../../../../schemas/native-directional-light-component.json")))),
                ("c:day".into(), component(ai_game_rendering::native_day_night::TYPE, defaults(include_str!("../../../../schemas/native-day-night-component.json")))),
                ("c:weather".into(), component(ai_game_rendering::native_weather::TYPE, defaults(include_str!("../../../../schemas/native-weather-component.json")))),
            ].into()),
        ].into(),
        transforms: None,
        transforms3d: Some(["neutral:camera", "neutral:sun", "neutral:cube"].into_iter().map(|id|
            (id.into(), [1.,0.,0.,0.,1.,0.,0.,0.,1.,0.,0.,0.])).collect()),
    }
}
fn version(tick: u64) -> Version<'static> {
    Version {
        session: "session:environment",
        revision: "revision:environment",
        tick,
    }
}

#[test]
fn environment_time_only_commits_resample_sky_and_weather_without_geometry_capture() {
    let source = source();
    let mut projection = Projection::new(
        &source,
        BTreeMap::new(),
        None,
        true,
        true,
        false,
        "scene:neutral".into(),
    )
    .unwrap();
    projection.initialize(&source, version(0)).unwrap();
    projection.begin_prepared(&source, version(0)).unwrap();
    let mut owner = Owner::default();
    let mut previous_part = None;
    let mut previous_sun = None;
    for tick in 1..=4 {
        let before = projection.render_revision;
        projection.capture_display(&source, version(tick), BTreeSet::new(), false);
        assert!(projection.render_revision > before);
        let mut job = projection.display_job.take().unwrap();
        assert!(
            job.inputs.is_empty(),
            "time must not recapture unchanged objects"
        );
        assert_eq!(job.seed.is_some(), tick == 1);
        let identity = CommitIdentity {
            sequence: tick,
            tick,
            ..CommitIdentity::initial("session:environment", "revision:environment", 0)
        };
        job.identity = identity.clone();
        let mut header = json!({"payload":{}});
        crate::frame::stamp(&mut header, &identity);
        let mut packet = Packet {
            prepared: None,
            display: None,
            parts: vec![],
            order: None,
            selected: false,
            attachments: None,
            observer: None,
        };
        owner
            .prepare(job, &identity, &mut header, &mut packet)
            .unwrap();
        assert!(
            ai_game_rendering::native_day_night::snapshot(Some(&header))
                .unwrap()
                .is_some()
        );
        let sky = &header["payload"]["lights"][0]["sky"];
        assert_eq!(sky["tick"], tick);
        assert_eq!(sky["weather"]["tick"], tick);
        let sun = sky.clone();
        if let Some(old) = previous_sun {
            assert_ne!(old, sun);
        }
        previous_sun = Some(sun);
        let part = packet
            .parts
            .iter()
            .find(|p| p.1.iter().any(|v| v["objectId"] == "neutral:cube"))
            .unwrap()
            .clone();
        if let Some(old) = previous_part {
            assert!(Arc::ptr_eq(&old, &part));
        }
        previous_part = Some(part);
        let mut stale = header;
        stale["tick"] = json!(tick + 1);
        assert!(
            ai_game_rendering::native_day_night::snapshot(Some(&stale)).is_err(),
            "stale version rejection remains"
        );
    }
}

#[test]
fn environment_membership_tracks_disabled_hidden_deleted_and_readded_owners() {
    let mut source = source();
    let saved = source.components["neutral:sun"].clone();
    let mut p = Projection::new(
        &source,
        BTreeMap::new(),
        None,
        true,
        true,
        false,
        "scene:neutral".into(),
    )
    .unwrap();
    p.initialize(&source, version(0)).unwrap();
    for (tick, mode, active) in [
        (1, "disabled", false),
        (2, "enabled", true),
        (3, "hidden", false),
        (4, "visible", true),
        (5, "deleted", false),
        (6, "readded", true),
    ] {
        match mode {
            "disabled" => {
                source
                    .components
                    .get_mut("neutral:sun")
                    .unwrap()
                    .get_mut("c:day")
                    .unwrap()
                    .enabled = false
            }
            "enabled" => {
                source
                    .components
                    .get_mut("neutral:sun")
                    .unwrap()
                    .get_mut("c:day")
                    .unwrap()
                    .enabled = true
            }
            "hidden" => source.metadata.get_mut("neutral:sun").unwrap()["visible"] = json!(false),
            "visible" => source.metadata.get_mut("neutral:sun").unwrap()["visible"] = json!(true),
            "deleted" => {
                source.components.remove("neutral:sun");
            }
            _ => {
                source
                    .components
                    .insert("neutral:sun".into(), saved.clone());
            }
        }
        p.capture.invalidate("neutral:sun");
        p.capture_display(
            &source,
            version(tick * 2),
            ["neutral:sun".into()].into(),
            false,
        );
        assert_eq!(
            p.timed_environment.contains("neutral:sun"),
            active,
            "{mode}"
        );
        p.display_job.take();
        p.capture_display(&source, version(tick * 2 + 1), BTreeSet::new(), false);
        assert_eq!(p.display_job.take().is_some(), active, "{mode}");
    }
}
