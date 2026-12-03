use ai_game_presentation::read_model::ReadModel;
use serde_json::{Value,json};
use std::collections::BTreeMap;
use ai_game_core::{ComponentKey, ComponentData};
use ai_game_runtime::{admission::NativeProgram, execution::WorldRuntime};
use std::time::Duration;

#[test]
fn grouped_runtime_observation_matches_flat_reference_and_output_consumers() {
    let (ui, _) = crate::ui_projection_tests::fixture();
    let audio: Value = serde_json::from_str(include_str!(
        "../../../fixtures/engine/runtime/audio-control-source.json"
    ))
    .unwrap();
    let mut animation: Value = serde_json::from_str(include_str!(
        "../../../fixtures/engine/runtime/animation-clock-source.json"
    ))
    .unwrap();
    // A distinct render object consumes actor:b's authoritative clock, so
    // grouping cannot accidentally substitute a same-object lookup.
    let binding = json!({"clockObject":"actor:b","clockComponent":"instance:clock",
        "sourcePath":"animations/neutral.animation.json","sourceHash":"a".repeat(64),"skinId":"skin:neutral"});
    // Runtime owns the static skin binding set; the render component must
    // exactly match a binding declared by the versioned animation source.
    animation["animation"]["version"] = json!("native-animation-clocks/2");
    animation["animation"]["skins"] = json!([{
        "key":{"object":"actor:render","component":"instance:animation"},"value":binding
    }]);
    let fields: Vec<_> = binding
        .as_object()
        .unwrap()
        .iter()
        .map(|(name, value)| json!({"name":name,"type":"string","default":value}))
        .collect();
    animation["registry"]["components"]
        .as_array_mut()
        .unwrap()
        .push(
            json!({"type":"render:animation","label":"Detached animation binding","fields":fields}),
        );
    animation["objects"]
        .as_array_mut()
        .unwrap()
        .push(json!("actor:render"));
    animation["components"].as_array_mut().unwrap().push(json!([
        {"object":"actor:render","component":"instance:animation"},
        {"component_type":"render:animation","enabled":true,"value":binding}
    ]));

    for (kind, raw, ui_source) in [
        ("ui", ui["program"].clone(), Some(ui["ui"].clone())),
        ("audio", audio, None),
        ("animation", animation, None),
    ] {
        let program: NativeProgram = serde_json::from_value(raw.clone()).unwrap();
        let mut session = WorldRuntime::open(program, None, Duration::from_secs(2)).unwrap();
        let defaults: BTreeMap<String, Value> = raw["objects"]
            .as_array()
            .unwrap()
            .iter()
            .map(|id| {
                let id = id.as_str().unwrap();
                (
                    id.to_owned(),
                    json!({"id":id,"enabled":true,"visible":true,"order":0}),
                )
            })
            .collect();
        for tick in 0..3 {
            let flat = session.observe_world();
            let mut reference: BTreeMap<String, BTreeMap<String, ComponentData>> = BTreeMap::new();
            for (key, data) in flat.components {
                reference
                    .entry(key.object)
                    .or_default()
                    .insert(key.component, data);
            }
            let grouped = session.observe_output_world();
            assert_eq!(grouped.objects, flat.objects);
            assert_eq!(grouped.metadata, flat.metadata);
            assert_eq!(grouped.transforms2d, flat.transforms2d);
            assert_eq!(grouped.transforms3d, flat.transforms3d);
            assert_eq!(grouped.components, reference);
            let mut model = ReadModel::from_observation(grouped, defaults.clone(), false).unwrap();
            assert_eq!(model.components, reference);
            if let Some(ui_source) = &ui_source {
                let actual = ai_game_presentation::ui::projection::Projection::new(
                    Some(ui_source),
                    &model.components,
                    &model.metadata,
                )
                .unwrap();
                let expected = ai_game_presentation::ui::projection::Projection::new(
                    Some(ui_source),
                    &reference,
                    &model.metadata,
                )
                .unwrap();
                assert_eq!(actual.snapshot(), expected.snapshot());
                assert_eq!(
                    actual.snapshot().values().next().unwrap().text,
                    if tick == 0 {
                        "初始".to_owned()
                    } else {
                        format!("得分{}", tick - 1)
                    }
                );
            }
            if kind == "audio" {
                let actual = ai_game_presentation::audio::projection::AudioProjection::new(
                    raw.get("audio"),
                    &model.components,
                    &model.metadata,
                )
                .unwrap();
                let expected = ai_game_presentation::audio::projection::AudioProjection::new(
                    raw.get("audio"),
                    &reference,
                    &model.metadata,
                )
                .unwrap();
                let packet = actual
                    .reset(session.id(), session.revision(), session.tick())
                    .unwrap();
                assert_eq!(
                    Some(packet.clone()),
                    expected.reset(session.id(), session.revision(), session.tick())
                );
                assert_eq!(
                    packet["voices"][0]["state"],
                    model.components["actor:a"]["instance:audio"].value
                );
            }
            if kind == "animation" {
                let actual =
                    crate::animation_projection::AnimationProjection::new(&model.components)
                        .unwrap();
                let expected =
                    crate::animation_projection::AnimationProjection::new(&reference)
                        .unwrap();
                let packet = actual
                    .binding("actor:render", &model.components)
                    .unwrap()
                    .unwrap();
                assert_eq!(
                    Some(packet.clone()),
                    expected.binding("actor:render", &reference).unwrap()
                );
                assert_eq!(packet["state"]["instanceId"], "animation-instance:b");
                assert_eq!(
                    packet["state"]["positionTick"],
                    model.components["actor:b"]["instance:clock"].value["positionTick"]
                );
                assert_eq!(
                    actual
                        .affected(&ComponentKey {
                            object: "actor:b".into(),
                            component: "instance:clock".into()
                        })
                        .cloned()
                        .collect::<Vec<_>>(),
                    vec!["actor:render".to_owned()]
                );
            }
            let committed = session.diagnostic_checkpoint();
            model
                .components
                .values_mut()
                .next()
                .unwrap()
                .values_mut()
                .next()
                .unwrap()
                .value = Value::Null;
            assert_eq!(
                session.diagnostic_checkpoint(),
                committed,
                "detached {kind} output cannot alter authority"
            );
            session.advance(&[]).unwrap();
        }
    }
}
