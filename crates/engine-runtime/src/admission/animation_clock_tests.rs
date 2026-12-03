use super::*;
use serde_json::json;
fn source() -> Value {
    serde_json::from_str(include_str!(
        "../../../../fixtures/engine/runtime/animation-clock-source.json"
    ))
    .unwrap()
}
fn program(value: Value) -> NativeProgram {
    serde_json::from_value(value).unwrap()
}
const TIMEOUT: Duration = Duration::from_secs(1);

#[test]
fn animation_clock_static_skins_are_source_owned_and_restore_is_fail_closed() {
    let original = source();
    let parsed: crate::native_execution::AnimationClockSource =
        serde_json::from_value(original["animation"].clone()).unwrap();
    let mut expected = original["animation"].clone();
    for catalog in expected["catalog"].as_array_mut().unwrap() {
        for clip in catalog["clips"].as_array_mut().unwrap() {
            clip["duration_ticks"] = json!(clip["duration_ticks"].as_f64().unwrap());
        }
    }
    assert_eq!(
        serde_json::to_value(parsed).unwrap(),
        expected,
        "v1 source serialization changed"
    );
    let mut value = original.clone();
    let skin = json!({"key":{"object":"actor:a","component":"instance:skin"},"value":{
        "clockObject":"actor:a","clockComponent":"instance:clock","sourcePath":"animations/source.animation.json","sourceHash":"b".repeat(64),"skinId":"skin:actor"
    }});
    value["animation"]["version"] = json!("native-animation-clocks/2");
    value["animation"]["skins"] = json!([skin.clone()]);
    value["components"]
        .as_array_mut()
        .unwrap()
        .push(json!([skin["key"],{"component_type":"render:animation","value":skin["value"]}]));
    value["registry"]["components"].as_array_mut().unwrap().push(json!({"type":"render:animation","label":"Static binding","fields":
        skin["value"].as_object().unwrap().keys().map(|name|json!({"name":name,"type":"string","default":""})).collect::<Vec<_>>()
    }));
    value["systems"][0]["writable"]
        .as_array_mut()
        .unwrap()
        .push(skin["key"].clone());
    value["modules"][0]["code"] = json!(
        "exports.run={onFixedUpdate(ctx){try{ctx.writeField('actor:a','instance:skin','/sourceHash','c'.repeat(64));}catch(e){if(e.code==='SDK_ENGINE_WRITE_DENIED')return;throw e;}throw Error('binding write bypass');}};"
    );
    let mut execution = program(value.clone()).open(TIMEOUT).unwrap();
    execution.step(0).unwrap();
    let saved = execution.checkpoint();
    let mut restored = program(value.clone())
        .restore(saved.clone(), TIMEOUT)
        .unwrap();
    assert_eq!(execution.step(1).unwrap(), restored.step(1).unwrap());
    for mutation in ["value", "disabled", "missing", "extra"] {
        let mut invalid = saved.clone();
        let index = invalid
            .components
            .iter()
            .position(|(k, _)| k.component == "instance:skin")
            .unwrap();
        match mutation {
            "value" => invalid.components[index].1.value["sourceHash"] = json!("c".repeat(64)),
            "disabled" => invalid.components[index].1.enabled = false,
            "missing" => {
                invalid.components.remove(index);
            }
            _ => {
                let mut extra = invalid.components[index].clone();
                extra.0.component = "instance:extra".into();
                invalid.components.push(extra);
            }
        }
        assert!(
            program(value.clone()).restore(invalid, TIMEOUT).is_err(),
            "{mutation}"
        );
    }
    let mut changed = value.clone();
    changed["animation"]["skins"][0]["value"]["sourceHash"] = json!("c".repeat(64));
    assert_eq!(
        program(changed).restore(saved, TIMEOUT).unwrap_err().code,
        "SDK_REVISION_CONFLICT"
    );
    for mutation in ["v1", "null", "clock", "path", "duplicate"] {
        let mut invalid = value.clone();
        match mutation {
            "v1" => invalid["animation"]["version"] = json!("native-animation-clocks/1"),
            "null" => invalid["animation"]["skins"] = Value::Null,
            "clock" => {
                invalid["animation"]["skins"][0]["value"]["clockObject"] = json!("actor:missing")
            }
            "path" => {
                invalid["animation"]["skins"][0]["value"]["sourcePath"] =
                    json!("animations/../bad.animation.json")
            }
            _ => invalid["animation"]["skins"]
                .as_array_mut()
                .unwrap()
                .push(skin.clone()),
        }
        match serde_json::from_value::<NativeProgram>(invalid) {
            Ok(p) => assert!(p.open(TIMEOUT).is_err(), "{mutation}"),
            Err(_) => {}
        }
    }
}

#[test]
fn animation_clock_controls_checkpoint_continuation_and_source_identity() {
    let source = source();
    let mut reference = program(source.clone()).open(TIMEOUT).unwrap();
    for tick in 0..25 {
        reference.step(tick).unwrap();
        if [1, 4, 5, 10, 20].contains(&(tick + 1)) {
            let saved = reference.checkpoint();
            let mut restored = program(source.clone())
                .restore(saved.clone(), TIMEOUT)
                .unwrap();
            let mut expected = program(source.clone()).open(TIMEOUT).unwrap();
            for t in 0..tick + 1 {
                expected.step(t).unwrap();
            }
            assert_eq!(expected.checkpoint(), saved);
            for t in tick + 1..tick + 6 {
                assert_eq!(restored.step(t).unwrap(), expected.step(t).unwrap());
            }
            assert_eq!(restored.checkpoint(), expected.checkpoint());
            let mut invalid = saved.clone();
            invalid.components[0].1.value["speedDenominator"] = 0.into();
            assert_eq!(
                program(source.clone())
                    .restore(invalid, TIMEOUT)
                    .unwrap_err()
                    .code,
                "SDK_ANIMATION_STATE_INVALID"
            );
            let mut changed = source.clone();
            changed["animation"]["catalog"][0]["clips"][0]["duration_ticks"] = 61.into();
            assert_eq!(
                program(changed).restore(saved, TIMEOUT).unwrap_err().code,
                "SDK_REVISION_CONFLICT"
            );
        }
    }
}
#[test]
fn animation_clock_failed_tick_discards_commands_and_state() {
    let mut source = source();
    source["modules"][0]["code"] = json!(
        "exports.run={onFixedUpdate(ctx){ctx.controlAnimation({instance:'animation-instance:a',control:{op:'seek',position_tick:40}});ctx.setState({changed:true});throw Error('injected');}};"
    );
    let mut execution = program(source).open(TIMEOUT).unwrap();
    let saved = execution.checkpoint();
    assert!(execution.step(0).is_err());
    assert_eq!(execution.checkpoint(), saved);
}
#[test]
fn animation_clock_permissions_scope_budget_and_invalid_commands() {
    let mut source = source();
    source["modules"][0]["code"] = json!(
        r#"
let old;
function denied(run,code){try{run()}catch(e){if(e.code===code)return;throw e;}throw Error('missing denial '+code)}
exports.a={onFixedUpdate(ctx){old=ctx.controlAnimation;
 denied(()=>ctx.controlAnimation({instance:'animation-instance:a',control:{op:'speed',numerator:1,denominator:0}}),'SDK_ANIMATION_STATE_INVALID');
 denied(()=>ctx.controlAnimation({instance:'animation-instance:a',control:{op:'play',clip:'clip:missing',looping:true}}),'SDK_ANIMATION_CLIP_UNKNOWN');
 denied(()=>ctx.controlAnimation({instance:'animation-instance:a',control:{op:'seek',position_tick:1,extra:1}}),'SDK_ANIMATION_COMMAND_INVALID');
 for(let i=0;i<256;i++)ctx.controlAnimation({instance:'animation-instance:a',control:{op:'seek',position_tick:i}});
 denied(()=>ctx.controlAnimation({instance:'animation-instance:a',control:{op:'pause'}}),'SDK_ANIMATION_COMMAND_LIMIT');
}};
exports.b={onFixedUpdate(ctx){let touched=false;
 denied(()=>old({get instance(){touched=true;return 'animation-instance:a'}}),'SDK_VIEW_EXPIRED');if(touched)throw Error('expired getter');
 denied(()=>ctx.controlAnimation({instance:'animation-instance:a',control:{op:'pause'}}),'SDK_ANIMATION_WRITE_DENIED');
 if(ctx.readAnimation('animation-instance:a').absoluteTick!==ctx.tick+ (ctx.tick?254:0))throw Error('unexpected visibility');
}};"#
    );
    source["systems"][0]["export"] = json!("a");
    let mut second = source["systems"][0].clone();
    second["id"] = json!("fixture:second");
    second["export"] = json!("b");
    second["writable"] = json!([]);
    source["systems"].as_array_mut().unwrap().push(second);
    let mut execution = program(source).open(TIMEOUT).unwrap();
    execution.step(0).unwrap();
    assert_eq!(
        execution.checkpoint().components[0].1.value["positionTick"].as_f64(),
        Some(255.0)
    );
}
#[test]
fn animation_clock_source_requires_exact_binding_and_valid_project_revision() {
    for change in 0..4 {
        let mut value = source();
        match change {
            0 => value["animation"]["bindings"][1] = value["animation"]["bindings"][0].clone(),
            1 => {
                value["components"][0][1]["value"]["instanceId"] = json!("animation-instance:other")
            }
            2 => value["project_revision"] = json!("invalid"),
            _ => value["animation"]["catalog"][0]["clips"][0]["duration_ticks"] = json!(0),
        }
        assert!(program(value).open(TIMEOUT).is_err());
    }
}
