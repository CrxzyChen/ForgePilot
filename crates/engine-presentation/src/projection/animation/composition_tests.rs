use super::*;
#[test]
fn pause_composition_basic_projection_preserves_control_clock_at_paused_restore(){
    let raw:Value=serde_json::from_str(include_str!("../../../../../fixtures/engine/runtime/animation-clock-source.json")).unwrap();
    let mut components=Components::new();
    for row in raw["components"].as_array().unwrap(){components.entry(row[0]["object"].as_str().unwrap().into()).or_default().insert(row[0]["component"].as_str().unwrap().into(),serde_json::from_value(row[1].clone()).unwrap());}
    let clock=components.get_mut("actor:a").unwrap().get_mut("instance:clock").unwrap();clock.value["anchorTick"]=json!(90);clock.value["positionTick"]=json!(3);clock.value["playing"]=json!(true);
    components.entry("render:menu".into()).or_default().insert("instance:skin".into(),ComponentData{enabled:true,component_type:Some("render:animation".into()),value:json!({"clockObject":"actor:a","clockComponent":"instance:clock","sourcePath":"character.json","sourceHash":"a".repeat(64),"skinId":"skin:test"})});
    let mut projection=AnimationProjection::new(&components).unwrap();projection.install_time_catalog(Some(&raw["animation"])).unwrap();
    projection.select_domains(Some(&json!({"version":"native-game-pause/2","owner":"game:menu","systems":{"game:menu":"control","game:play":"gameplay"},"actions":{},"events":{},"outputs":{"animations":{"animation-instance:a":"control"},"audio":{}}}))).unwrap();
    let original=projection.capture("render:menu",&components).unwrap().unwrap().prepare();
    let mapped=projection.capture_at("render:menu",&components,Some((100,ai_game_runtime::native_execution::game_pause::Clock{paused:true,gameplay_tick:2,route_revision:2,..Default::default()}))).unwrap().unwrap().prepare();
    assert_eq!(mapped,original);assert_eq!(mapped["state"]["anchorTick"],90);assert_eq!(mapped["state"]["playing"],true);
}

#[test]
fn pause_composition_controller_projection_separates_menu_and_keeps_original_source(){
    let source=json!({"version":"native-animation-clocks/7","bindings":[{"id":"animation-instance:actor","key":{"object":"game:actor","component":"clock:main"}},{"id":"animation-instance:menu","key":{"object":"ui:menu","component":"clock:main"}}],"skins":[{"value":{"clockObject":"game:actor","clockComponent":"clock:main"}},{"value":{"clockObject":"ui:menu","clockComponent":"clock:main"}}],"roots":{"definition":{"unchanged":true}}});
    let mut pause=json!({"version":"native-game-pause/2","owner":"game:menu","systems":{"game:menu":"control","game:play":"gameplay"},"actions":{},"events":{},"outputs":{"animations":{"animation-instance:actor":"gameplay","animation-instance:menu":"control"},"audio":{}}});
    let original=source.clone();let selected=controller_source(Some(&source),Some(&pause)).unwrap().unwrap();
    assert_eq!(selected["bindings"],json!([source["bindings"][0]]));assert_eq!(selected["skins"],json!([source["skins"][0]]));assert_eq!(selected["roots"],source["roots"]);assert_eq!(source,original);
    assert!(matches!(controller_source(Some(&source),None).unwrap().unwrap(),std::borrow::Cow::Borrowed(_)));
    pause["outputs"]["animations"].as_object_mut().unwrap().remove("animation-instance:menu");assert_eq!(controller_source(Some(&source),Some(&pause)).unwrap_err(),"SDK_GAME_PAUSE_SOURCE");
}
