//! Neutral behavior boundaries for optional visual-component admission.
use super::cache::{ObjectInput, ObjectView, ProjectionCache};
use ai_game_core::{Affine3D, ComponentData};
use serde_json::{Value, json};
use std::{collections::BTreeMap, sync::Arc};

type Values = BTreeMap<String, ComponentData>;
const IDENTITY: Affine3D = [1., 0., 0., 0., 1., 0., 0., 0., 1., 0., 0., 0.];
fn component(kind: &str, value: Value) -> ComponentData {
    ComponentData {
        enabled: true,
        component_type: Some(kind.into()),
        value,
    }
}
fn defaults(text: &str) -> Value {
    let schema: Value = serde_json::from_str(text).unwrap();
    Value::Object(
        schema["fields"]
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
fn mesh() -> Values {
    [(
        "instance:mesh".into(),
        component("render:mesh3d", json!({"primitive":"cube"})),
    )]
    .into()
}
fn scene() -> ProjectionCache {
    ProjectionCache::new(Arc::default(), true, true, false, false)
}
fn apply(scene: &mut ProjectionCache, id: &str, values: &Values) -> Result<(), String> {
    let metadata = json!({"enabled":true,"visible":true,"order":0});
    scene.apply_borrowed(
        id,
        ObjectView {
            metadata: Some(&metadata),
            values,
            matrix2d: None,
            matrix3d: Some(&IDENTITY),
            animation: Ok(None),
        },
        &mut Default::default(),
    )
}
fn point(intensity: f64) -> ComponentData {
    component(
        ai_game_rendering::native_point_lights::TYPE,
        json!({"color":"#ffffff","radius":10,"intensity":intensity}),
    )
}
fn sun() -> Values {
    [(
        "instance:sun".into(),
        component(
            ai_game_rendering::native_directional_lights::TYPE,
            defaults(include_str!(
                "../../../../schemas/native-directional-light-component.json"
            )),
        ),
    )]
    .into()
}
fn invalid_mesh(values: &mut Values) {
    values.get_mut("instance:mesh").unwrap().value["primitive"] = json!("unsupported");
}

#[test]
fn removed_features_retire_effect_rows_lod_and_environment_companions() {
    let id = "neutral:mesh";
    let plain = mesh();
    let mut values = plain.clone();
    let mut burst = defaults(include_str!(
        "../../../../schemas/native-burst3d-component.json"
    ));
    burst["surface"] = json!("alpha");
    burst["facing"] = json!("billboard");
    values.insert(
        "instance:burst".into(),
        component(super::burst::TYPE, burst),
    );
    values.insert("instance:medium".into(), component(super::particle_medium::TYPE,
        json!({"version":"native-particle-medium/1","softDistance":0.2,"density":1,"lighting":"smoke","scattering":0.2})));
    values.insert("instance:water".into(), component(super::water_interaction::TYPE,
        json!({"version":"native-water-interaction/1","startTick":-1,"durationTicks":60,"radius":1,"speed":3,"strength":0.4,"foam":0.8,"surfaceY":0,"maxImpulses":4})));
    let mut changed = scene();
    apply(&mut changed, id, &values).unwrap();
    let old = changed.parts[id].clone();
    for key in [
        "burst",
        "particleMedium",
        "waterInteraction",
        "waterImpulses",
    ] {
        assert!(old.1[0].get(key).is_some(), "{key}");
    }
    apply(&mut changed, id, &plain).unwrap();
    let mut fresh = scene();
    apply(&mut fresh, id, &plain).unwrap();
    assert_eq!(changed.parts[id].1, fresh.parts[id].1);
    assert_eq!(changed.admit_seed().unwrap(), fresh.admit_seed().unwrap());
    assert!(
        old.1[0].get("waterInteraction").is_some(),
        "published immutable row remains independent"
    );

    let refs: BTreeMap<String, Value> = ["near", "far"].into_iter().map(|name| {
        let id = format!("mesh:{name}");
        (id.clone(), json!({"id":id,"kind":"mesh","projectPath":format!("assets/{name}.obj"),"sourceHash":"a".repeat(64)}))
    }).collect();
    let mut lod_scene = ProjectionCache::new(Arc::new(refs), true, true, false, false);
    let mut lod = plain.clone();
    lod.get_mut("instance:mesh").unwrap().value["mesh"] = json!("mesh:near");
    lod.insert(
        "instance:lod".into(),
        component(
            ai_game_rendering::native_mesh_lod::TYPE,
            json!({"version":"native-static-mesh-lod/1","distance":10,"farMesh":"mesh:far"}),
        ),
    );
    apply(&mut lod_scene, id, &lod).unwrap();
    assert!(lod_scene.mesh_lod.retained_bytes() > 0);
    lod.remove("instance:lod");
    apply(&mut lod_scene, id, &lod).unwrap();
    assert_eq!(lod_scene.mesh_lod.retained_bytes(), 0);

    let mut lit = scene();
    let mut environment = sun();
    environment.insert(
        "instance:day".into(),
        component(
            ai_game_rendering::native_day_night::TYPE,
            defaults(include_str!(
                "../../../../schemas/native-day-night-component.json"
            )),
        ),
    );
    environment.insert(
        "instance:weather".into(),
        component(
            ai_game_rendering::native_weather::TYPE,
            defaults(include_str!(
                "../../../../schemas/native-weather-component.json"
            )),
        ),
    );
    apply(&mut lit, "neutral:sun", &environment).unwrap();
    assert!(lit.lights["neutral:sun"][0].get("weather").is_some());
    apply(&mut lit, "neutral:sun", &sun()).unwrap();
    assert!(lit.lights["neutral:sun"][0].get("weather").is_none());
    assert!(lit.lights["neutral:sun"][0].get("dayNight").is_none());
    apply(&mut lit, "neutral:sun", &Values::new()).unwrap();
    assert!(lit.lights.is_empty());
    lit.clear();
    assert!(lit.parts.is_empty());
    assert_eq!(lit.reuse_bytes, 0);
}

#[test]
fn absent_helpers_keep_primitive_and_camera_defaults() {
    let mut s = scene();
    let mut values = mesh();
    values.insert(
        "private:state".into(),
        component("custom:state", json!({"roughness":-100,"color":false})),
    );
    apply(&mut s, "neutral:mesh", &values).unwrap();
    let draw = &s.parts["neutral:mesh"].1[0];
    assert_eq!(draw["roughness"], 0.7);
    assert_eq!(draw["tint"], json!([0.55, 0.65, 0.72, 1.]));
    for key in [
        "materialBinding",
        "terrain",
        "meshVariants",
        "resourceLod",
        "burst",
        "waterInteraction",
    ] {
        assert!(draw.get(key).is_none(), "{key}");
    }
    let camera: Values = [("instance:camera".into(), component("render:camera3d",
        json!({"fieldOfView":60,"primary":true,"near":0.1,"far":100,"clearColor":"#08121f","projection":"perspective","orthographicHeight":30})))].into();
    apply(&mut s, "neutral:camera", &camera).unwrap();
    s.finish().unwrap();
    let snapshot = json!({"payload":{"cameras":s.parts["neutral:camera"].0}});
    assert_eq!(
        ai_game_rendering::native_camera_imaging::snapshot(Some(&snapshot)).unwrap(),
        [1., 0., 0., 0.]
    );
    assert_eq!(
        ai_game_rendering::native_spatial_lighting::snapshot(Some(&snapshot)).unwrap(),
        [0.; 4]
    );
    assert!(s.lights.is_empty());
}

#[test]
fn light_catalog_limits_and_failed_replacement_keep_original_mutation_boundaries() {
    let mut catalog = scene();
    apply(&mut catalog, "neutral:sun", &sun()).unwrap();
    for n in 0..4 {
        apply(
            &mut catalog,
            &format!("neutral:lamp-{n}"),
            &[("instance:lamp".into(), point(1.))].into(),
        )
        .unwrap();
    }
    let before = catalog.lights.clone();
    let mut fifth = mesh();
    fifth.insert("instance:lamp".into(), point(1.));
    invalid_mesh(&mut fifth);
    assert_eq!(
        apply(&mut catalog, "neutral:fifth", &fifth).unwrap_err(),
        "NATIVE_RENDER_LIGHT_BUDGET: at most4 points"
    );
    assert_eq!(catalog.lights, before);
    assert_eq!(
        apply(&mut catalog, "neutral:second-sun", &sun()).unwrap_err(),
        "NATIVE_RENDER_LIGHT_BUDGET: at most one directional"
    );
    assert_eq!(catalog.lights, before);
    apply(&mut catalog, "neutral:ordinary-mesh", &mesh()).unwrap();
    assert_eq!(
        catalog.lights, before,
        "unrelated geometry does not change the admitted catalog"
    );

    let id = "neutral:lit-mesh";
    let mut original = mesh();
    original.insert("instance:lamp".into(), point(1.));
    for (kind, expected) in [
        (
            ai_game_rendering::data::environment::TYPE,
            "NATIVE_ENVIRONMENT_OWNER_INVALID",
        ),
        (ai_game_rendering::native_day_night::NIGHT, "NATIVE_DAY_NIGHT_INVALID"),
        (ai_game_rendering::native_weather::TYPE, "NATIVE_WEATHER_INVALID"),
    ] {
        let mut s = scene();
        apply(&mut s, id, &original).unwrap();
        let lights = s.lights.clone();
        let part = s.parts[id].clone();
        let mut invalid = original.clone();
        invalid.insert("instance:lamp".into(), point(2.));
        invalid.insert("instance:companion".into(), component(kind, json!({})));
        assert_eq!(apply(&mut s, id, &invalid).unwrap_err(), expected);
        assert_eq!(
            s.lights, lights,
            "pre-install failure must retain old lights: {kind}"
        );
        assert!(Arc::ptr_eq(&s.parts[id], &part));
    }
    let mut s = scene();
    apply(&mut s, id, &original).unwrap();
    let part = s.parts[id].clone();
    let mut late = original.clone();
    late.insert("instance:lamp".into(), point(2.));
    invalid_mesh(&mut late);
    let error = "NATIVE_PLAYER_RENDER_UNSUPPORTED: mesh resources or non-cube primitive";
    assert_eq!(apply(&mut s, id, &late).unwrap_err(), error);
    assert_eq!(s.lights[id][0]["intensity"], 2.);
    assert!(
        Arc::ptr_eq(&s.parts[id], &part),
        "late failure retains the previously published Part"
    );
    late.remove("instance:lamp");
    assert_eq!(apply(&mut s, id, &late).unwrap_err(), error);
    assert!(
        !s.lights.contains_key(id),
        "old light removal precedes later geometry failure"
    );
    assert!(Arc::ptr_eq(&s.parts[id], &part));
}

#[test]
fn disabled_missing_unknown_and_compound_errors_keep_admission_order() {
    let id = "neutral:mesh";
    let mut bad = mesh();
    let mut missing = component("custom:state", json!({}));
    missing.component_type = None;
    missing.enabled = false;
    bad.insert("instance:missing".into(), missing);
    assert_eq!(
        apply(&mut scene(), id, &bad).unwrap_err(),
        "NATIVE_PLAYER_COMPONENT_TYPE_MISSING"
    );
    let mut unknown = component("render:unsupported", json!({}));
    unknown.enabled = false;
    bad.remove("instance:missing");
    bad.insert("instance:unknown".into(), unknown);
    assert_eq!(
        apply(&mut scene(), id, &bad).unwrap_err(),
        "NATIVE_PLAYER_RENDER_UNSUPPORTED: render:unsupported"
    );
    bad.remove("instance:unknown");
    let mut material = component(ai_game_rendering::native_material_selected::TYPE, json!({}));
    material.enabled = false;
    bad.insert("instance:material".into(), material);
    assert_eq!(
        apply(&mut scene(), id, &bad).unwrap_err(),
        "NATIVE_RENDER_MATERIAL_INVALID: ten source fields"
    );
    bad = mesh();
    bad.insert(
        "instance:water".into(),
        component(super::water_interaction::TYPE, json!({})),
    );
    let mut burst = component(super::burst::TYPE, json!({}));
    burst.enabled = false;
    bad.insert("instance:burst".into(), burst);
    assert_eq!(
        apply(&mut scene(), id, &bad).unwrap_err(),
        "NATIVE_BURST3D_INVALID"
    );
    bad.insert(
        "instance:cell".into(),
        component(super::stream_cells::TYPE, json!({})),
    );
    assert_eq!(
        apply(&mut scene(), id, &bad).unwrap_err(),
        "NATIVE_STREAM_CELL_INVALID"
    );
    bad.remove("instance:cell");
    let disabled = json!({"enabled":false});
    assert_eq!(
        scene()
            .apply_borrowed(
                id,
                ObjectView {
                    metadata: Some(&disabled),
                    values: &bad,
                    matrix2d: None,
                    matrix3d: Some(&IDENTITY),
                    animation: Ok(None)
                },
                &mut Default::default()
            )
            .unwrap_err(),
        "NATIVE_BURST3D_INVALID"
    );
    let mut s = scene();
    apply(&mut s, id, &mesh()).unwrap();
    s.apply_borrowed(
        id,
        ObjectView {
            metadata: None,
            values: &bad,
            matrix2d: None,
            matrix3d: None,
            animation: Err("unreachable-animation-error".into()),
        },
        &mut Default::default(),
    )
    .unwrap();
    assert!(s.parts.is_empty());
    assert!(s.orders.is_empty());
}

#[test]
fn failed_preparation_latches_until_owner_release() {
    use crate::projection::packet::Packet;
    use ai_game_runtime::commit::CommitIdentity;
    let identity = CommitIdentity {
        sequence: 1,
        tick: 1,
        ..CommitIdentity::initial("session:admission", "revision:admission", 0)
    };
    let seed = scene();
    let resources = Arc::downgrade(&seed.resources);
    let mut values = mesh();
    values.insert("instance:lamp".into(), point(2.));
    invalid_mesh(&mut values);
    let input = ObjectInput {
        id: "neutral:mesh".into(),
        metadata: Some(json!({"enabled":true,"visible":true})),
        values: values.into(),
        matrix2d: None,
        matrix3d: Some(IDENTITY),
        animation: Ok(None),
    };
    let mut job = super::prepare::Job {
        identity: identity.clone(),
        serial: 1,
        seed: Some(Box::new(seed)),
        inputs: vec![input],
        profile: false,
        bytes: Ok(0),
    };
    job.bytes = job.measure();
    let mut owner = super::prepare::Owner::default();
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
    assert_eq!(
        owner
            .prepare(Box::new(job), &identity, &mut header, &mut packet)
            .unwrap_err(),
        "NATIVE_PLAYER_RENDER_UNSUPPORTED: mesh resources or non-cube primitive"
    );
    assert!(packet.parts.is_empty());
    assert!(resources.upgrade().is_some());
    let retry = super::prepare::Job {
        identity: identity.clone(),
        serial: 2,
        seed: None,
        inputs: vec![],
        profile: false,
        bytes: Ok(0),
    };
    assert_eq!(
        owner
            .prepare(Box::new(retry), &identity, &mut header, &mut packet)
            .unwrap_err(),
        "NATIVE_DISPLAY_PREPARATION_REOPEN_REQUIRED"
    );
    drop(owner);
    assert!(resources.upgrade().is_none());
}

#[test]
fn burst_capacity_and_absence_cleanup_preserve_owned_and_borrowed_admission() {
    for count in [1, 16] {
        let mut s = scene();
        let mut values = mesh();
        let mut burst = defaults(include_str!(
            "../../../../schemas/native-burst3d-component.json"
        ));
        burst["count"] = json!(count);
        burst["maxBursts"] = json!(1);
        values.insert(
            "instance:burst".into(),
            component(super::burst::TYPE, burst),
        );
        let install = |s: &mut ProjectionCache, id: &str, values: &Values| {
            if count == 1 {
                apply(s, id, values)
            } else {
                s.apply(
                    ObjectInput {
                        id: id.into(),
                        metadata: Some(json!({"enabled":true,"visible":true,"order":0})),
                        values: values.clone().into(),
                        matrix2d: None,
                        matrix3d: Some(IDENTITY),
                        animation: Ok(None),
                    },
                    &mut Default::default(),
                )
            }
        };
        for index in 0..16 {
            install(&mut s, &format!("neutral:burst-{index}"), &values).unwrap();
        }
        assert_eq!(s.parts.len(), 16);
        assert_eq!(
            install(&mut s, "neutral:overflow", &values).unwrap_err(),
            "NATIVE_BURST3D_BUDGET"
        );
        assert!(!s.parts.contains_key("neutral:overflow"));
        // Failed admission already installed the attempted reservation. Removing
        // that feature must retire it without parsing or reviving old settings.
        install(&mut s, "neutral:overflow", &mesh()).unwrap();
        install(&mut s, "neutral:burst-0", &mesh()).unwrap();
        install(&mut s, "neutral:overflow", &values).unwrap();
        assert!(s.parts["neutral:burst-0"].1[0].get("burst").is_none());
        assert!(s.parts["neutral:overflow"].1[0].get("burst").is_some());
        s.clear();
        assert!(s.parts.is_empty());
        install(&mut s, "neutral:after-clear", &values).unwrap();
        assert_eq!(s.parts.len(), 1);
    }
}
