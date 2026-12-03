use super::*;
#[test]
fn audio4_keeps_intent_authority_checkpoint_and_exact_profile_version() {
    let mut s=selected();s["audio"]["version"]=json!("native-audio-controls/4");
    code(&mut s,"if(ctx.tick===0)ctx.controlAudio({voice:'voice:a',control:{op:'play',clip:'clip:tone',looping:true}});if(ctx.tick===1)ctx.writeField('actor:master','instance:state','/bypass',true);ctx.setState(ctx.readAudio('voice:a')); ");
    let mut e=program(s.clone()).open(TIMEOUT).unwrap();e.step(0).unwrap();e.step(1).unwrap();let saved=e.checkpoint();
    let mut restored=program(s.clone()).restore(saved,TIMEOUT).unwrap();e.step(2).unwrap();restored.step(2).unwrap();assert_eq!(checkpoint(&e),checkpoint(&restored));
    let mut bad=s.clone();bad["audio"]["version"]=json!("native-audio-controls/5");assert!(rejects(bad));
    s["systems"][0]["writable"]=json!([]);let mut denied=program(s).open(TIMEOUT).unwrap();assert!(denied.step(0).is_err());assert_eq!(denied.step(1).unwrap_err().code,"SDK_SESSION_FAILED");
}
fn selected() -> Value {
    let mut s = source();
    s["audio"]["version"] = json!("native-audio-controls/3");
    for c in s["components"].as_array_mut().unwrap() {
        let kind = c[1]["component_type"].as_str().unwrap_or("").to_owned();
        let v = &mut c[1]["value"];
        if kind == "audio:bus" {
            v["schemaVersion"] = json!("native-audio-bus/2");
            v["solo"] = json!(false);
            v["bypass"] = json!(false);
            v["send"] = json!(if v["busId"] == "bus:master" {
                ""
            } else {
                "bus:master"
            });
            v["sendGain"] = json!(1);
            v["filterEnabled"] = json!(false);
            v["cutoffHz"] = json!(1000);
        }
        if kind == "audio:listener" {
            v["schemaVersion"] = json!("native-audio-listener/2");
            v["right"] = json!({"x":1,"y":0,"z":0});
            v["spatialModel"] = json!("equal-power-stereo");
        }
    }
    for c in s["registry"]["components"].as_array_mut().unwrap() {
        if c["type"] == "audio:bus" {
            *c = serde_json::from_str(include_str!(
                "../../../../../../schemas/native-audio-routing-bus-component.json"
            ))
            .unwrap();
        }
        if c["type"] == "audio:listener" {
            *c = serde_json::from_str(include_str!(
                "../../../../../../schemas/native-audio-stereo-listener-component.json"
            ))
            .unwrap();
        }
    }
    s
}
#[test]
fn selected_audio_routes_preserve_timeline_restore_and_scoped_write_authority() {
    let mut s = selected();
    code(
        &mut s,
        "if(ctx.tick===0)ctx.controlAudio({voice:'voice:a',control:{op:'play',clip:'clip:tone',looping:true}});if(ctx.tick===1)ctx.writeField('actor:effects','instance:state','/filterEnabled',true);if(ctx.tick===2)ctx.writeField('actor:effects','instance:state','/volume',0.5);ctx.setState(ctx.readAudio('voice:a'));",
    );
    let mut e = program(s.clone()).open(TIMEOUT).unwrap();
    for i in 0..4 {
        e.step(i).unwrap();
    }
    let saved = e.checkpoint();
    let mut restored = program(s.clone()).restore(saved.clone(), TIMEOUT).unwrap();
    e.step(4).unwrap();
    restored.step(4).unwrap();
    assert_eq!(checkpoint(&e), checkpoint(&restored));
    let voice = &saved
        .components
        .iter()
        .find(|(key, _)| key.object == "actor:a" && key.component == "instance:audio")
        .unwrap()
        .1
        .value;
    assert_eq!(voice["playSequence"], 1);
    assert_eq!(voice["anchorTick"], 0);
    let mut denied = selected();
    denied["systems"][0]["writable"] = json!([]);
    code(
        &mut denied,
        "ctx.writeField('actor:effects','instance:state','/solo',true)",
    );
    let mut e = program(denied).open(TIMEOUT).unwrap();
    let before = checkpoint(&e);
    assert!(e.step(0).is_err());
    assert_eq!(checkpoint(&e), before);
    let mut old = s.clone();
    old["audio"]["version"] = json!("native-audio-controls/2");
    assert!(rejects(old));
    let mut invalid = s;
    invalid["components"]
        .as_array_mut()
        .unwrap()
        .iter_mut()
        .find(|c| c[1]["component_type"] == "audio:listener")
        .unwrap()[1]["value"]["right"] = json!({"x":2,"y":0,"z":0});
    assert!(rejects(invalid));
}
#[test]
fn selected_audio_invalid_graph_rolls_back_all_intent_and_fails_session() {
    for body in [
        "ctx.writeField('actor:effects','instance:state','/send','bus:unknown')",
        "ctx.writeField('actor:effects','instance:state','/send','bus:effects')",
        "ctx.writeField('actor:effects','instance:state','/cutoffHz',0)",
        "ctx.writeField('actor:master','instance:state','/send','bus:effects')",
        "ctx.writeField('actor:listener','instance:state','/spatialModel','hrtf')",
    ] {
        let mut s = selected();
        code(
            &mut s,
            &format!(
                "if(ctx.tick===1){{ctx.controlAudio({{voice:'voice:a',control:{{op:'play',clip:'clip:tone',looping:true}}}});ctx.setState({{changed:true}});{body};}}"
            ),
        );
        let mut e = program(s).open(TIMEOUT).unwrap();
        e.step(0).unwrap();
        let before = checkpoint(&e);
        let error = e.step(1).unwrap_err();
        assert_eq!(error.code, "SDK_AUDIO_STATE_INVALID");
        assert_eq!(checkpoint(&e), before);
        assert!(
            e.systems
                .audio
                .as_ref()
                .unwrap()
                .borrow()
                .pending
                .is_empty()
        );
        assert_eq!(e.step(1).unwrap_err().code, "SDK_SESSION_FAILED");
    }
}
