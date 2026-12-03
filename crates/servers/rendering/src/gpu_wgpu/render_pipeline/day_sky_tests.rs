use super::*;
use crate::visual::snapshot::{snapshot_camera, snapshot_render_items, snapshot_scene3d};
use serde_json::{Value, json};
fn fixture(hour: f64) -> Value {
    fixture_with_ambient(hour, 0.035)
}
fn fixture_with_ambient(hour: f64, ambient: f64) -> Value {
    let mut config = crate::native_day_night::tests::settings(hour);
    config["nightAmbient"] = json!(ambient);
    config["azimuthDegrees"] = json!(-90.);
    let mut lights = vec![
        json!({"id":"neutral:sun","objectId":"neutral:owner","kind":"directional","direction":[0,-1,0],"color":[1,1,1,1],"intensity":1,"ambientIntensity":0,"dayNight":config}),
        json!({"id":"neutral:lamp","objectId":"neutral:lamp-owner","kind":"point","position":[0,0,3],"radius":5,"color":[1,0.4,0.1,1],"intensity":6,"ambientIntensity":0,"nightLight":{"version":"native-night-light/1","dayFactor":0}}),
    ];
    crate::native_day_night::resolve(&mut lights, 0).unwrap();
    json!({"tick":0,"payload":{"resources":[],"lights":lights,"cameras":[{"space":"3d","primary":true,"transform3d":{"position":[0,0,5],"rotation":[0,0,0,1]},"near":0.1,"far":100,"verticalFovRadians":1.0}],"drawables":[]}})
}
fn render(
    r: &mut crate::Renderer,
    s: &Value,
    root: &std::path::Path,
    name: &str,
) -> image::RgbaImage {
    r.configure_scene_output(Some(s)).unwrap();
    let path = root.join(format!("{name}.png"));
    assert!(
        r.render(
            &snapshot_render_items(s).unwrap(),
            snapshot_camera(s, 320, 180),
            snapshot_scene3d(s, 320, 180).unwrap(),
            root,
            Some(&path)
        )
        .unwrap()
    );
    image::open(path).unwrap().to_rgba8()
}
#[test]
#[ignore = "actual GPU; explicit day/night evidence directory"]
fn day_night_pixels_reflection_lamps_reuse_and_retirement() {
    let root = std::path::PathBuf::from(std::env::var_os("AIGAME_DAY_NIGHT_EVIDENCE").unwrap());
    std::fs::create_dir_all(&root).unwrap();
    let mut r = pollster::block_on(crate::Renderer::offscreen(320, 180)).unwrap();
    let mut samples = vec![];
    for (name, hour) in [
        ("dawn", 6.),
        ("noon", 12.),
        ("sunset", 18.),
        ("midnight", 0.),
    ] {
        let image = render(&mut r, &fixture(hour), &root, name);
        let top = image.get_pixel(160, 12).0;
        let horizon = image.get_pixel(160, 90).0;
        samples.push(json!({"phase":name,"hour":hour,"top":top,"horizon":horizon}));
        if hour == 6. {
            assert!(
                horizon[0] > horizon[2].saturating_add(20),
                "dawn {horizon:?}"
            );
        }
    }
    assert!(samples[1]["top"][2].as_u64().unwrap() > samples[3]["top"][2].as_u64().unwrap() + 50);
    let mut s = fixture(12.);
    s["payload"]["drawables"] = json!([{"id":"neutral:cube","space":"3d","primitive":"mesh3d","tint":[1,1,1,1],"materialBinding":{"mode":"pbr","alpha":"opaque","cutoff":0.5,"metallic":1,"roughness":0.25,"doubleSided":false},"transform3d":{"position":[0,0,0],"rotation":[0,0,0,1],"scale":[2,2,2]}}]);
    let bright = render(&mut r, &s, &root, "metal-sky").get_pixel(160, 90).0;
    s["payload"]["lights"][0]["sky"]["environmentIntensity"] = json!(0);
    let dark = render(&mut r, &s, &root, "metal-no-sky")
        .get_pixel(160, 90)
        .0;
    assert!(
        bright[..3].iter().map(|v| u32::from(*v)).sum::<u32>()
            > dark[..3].iter().map(|v| u32::from(*v)).sum::<u32>() + 15,
        "reflection {bright:?}/{dark:?}"
    );
    let mut night = fixture(0.);
    night["payload"]["drawables"] = s["payload"]["drawables"].clone();
    night["payload"]["drawables"][0]["materialBinding"]["metallic"] = json!(0);
    let lit = render(&mut r, &night, &root, "night-lamp")
        .get_pixel(160, 90)
        .0;
    night["payload"]["lights"][1]["intensity"] = json!(0);
    let unlit = render(&mut r, &night, &root, "night-no-lamp")
        .get_pixel(160, 90)
        .0;
    assert!(
        lit[0] > unlit[0].saturating_add(30),
        "lamp {lit:?}/{unlit:?}"
    );
    let mut higher = fixture_with_ambient(0., 0.16);
    higher["payload"]["drawables"] = night["payload"]["drawables"].clone();
    higher["payload"]["lights"][1]["intensity"] = json!(0);
    let readable = render(&mut r, &higher, &root, "night-environment-floor")
        .get_pixel(160, 90)
        .0;
    assert!(
        readable[2] > unlit[2].saturating_add(20),
        "night floor {readable:?}/{unlit:?}"
    );
    render(&mut r, &night, &root, "night-restored");
    let count = r.scene_pipeline.environment.work.parameter_updates;
    let updates = r.scene_pipeline.environment.sky.as_ref().unwrap().updates;
    render(&mut r, &night, &root, "paused");
    assert_eq!(r.scene_pipeline.environment.work.parameter_updates, count);
    assert_eq!(
        r.scene_pipeline.environment.sky.as_ref().unwrap().updates,
        updates
    );
    assert_eq!(r.scene_pipeline.environment.work.bakes, 0);
    assert!(r.scene_pipeline.environment.active.is_none());
    let before = r.scene_pipeline.environment.sky_retirements;
    r.configure_scene_output(None).unwrap();
    let empty = json!({"payload":{"lights":[],"drawables":[]}});
    render(&mut r, &empty, &root, "removed");
    assert!(r.scene_pipeline.environment.sky.is_none());
    assert_eq!(r.scene_pipeline.environment.sky_retirements, before + 1);
    render(&mut r, &fixture(6.), &root, "recreated");
    r.scene_pipeline.retire(&r.graphics.queue, true);
    assert!(
        r.scene_pipeline.environment.sky.is_none() && r.scene_pipeline.environment.day.is_none()
    );
    std::fs::write(root.join("result.json"),serde_json::to_vec_pretty(&json!({"status":"PASS","adapter":format!("{:?}",r.graphics.adapter_info),"phases":samples,"metalWithSky":bright,"metalWithoutSky":dark,"nightLamp":lit,"nightWithoutLamp":unlit,"checks":["ordinary scene pipeline sky and sun disk","phase-linked metal reflection","night point illumination","paused uniform reuse","zero recurring cubemap bakes","component removal/recreation","session retirement"]})).unwrap()).unwrap();
}
