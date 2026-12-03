use super::*;
use serde_json::json;
const TIMEOUT: Duration = Duration::from_secs(1);
fn source() -> Value {
    serde_json::from_str(include_str!(
        "../../../../fixtures/engine/runtime/audio-control-source.json"
    ))
    .unwrap()
}
fn program(value: Value) -> NativeProgram {
    serde_json::from_value(value).unwrap()
}
fn code(value: &mut Value, code: &str) {
    value["modules"][0]["code"] = json!(code);
}
fn value(execution: &NativeExecution<ComponentSchemas>) -> Value {
    execution.checkpoint().components[0].1.value.clone()
}

#[test]
fn native_audio_control_stop_seek_restart_and_absent_selection() {
    let mut source = source();
    code(
        &mut source,
        r#"exports.run={onFixedUpdate(ctx){
      const voice='voice:a';
      if(ctx.tick===0){ctx.controlAudio({voice,control:{op:'play',clip:'clip:tone',looping:false}});ctx.controlAudio({voice,control:{op:'seek',frame:900}})}
      if(ctx.tick===1){if(ctx.readAudio(voice).playing)throw Error('must be finished');ctx.controlAudio({voice,control:{op:'stop'}})}
      if(ctx.tick===2){const s=ctx.readAudio(voice);if(s.frame||s.playing)throw Error('stop');ctx.controlAudio({voice,control:{op:'play',clip:'clip:tone',looping:false}})}
    }};"#,
    );
    let mut execution = program(source.clone()).open(TIMEOUT).unwrap();
    for tick in 0..3 {
        execution.step(tick).unwrap();
    }
    assert_eq!(value(&execution)["playSequence"], 2);
    source.as_object_mut().unwrap().remove("audio");
    code(
        &mut source,
        "exports.run={onFixedUpdate(ctx){if(typeof ctx.controlAudio!=='undefined'||typeof ctx.readAudio!=='undefined')throw Error('selection required')}};",
    );
    program(source).open(TIMEOUT).unwrap().step(0).unwrap();
}

#[test]
fn native_audio_control_physics_save_roundtrip_and_forgery() {
    use crate::native_execution::UntrustedNativePhysicsCheckpoint;
    let mut source = source();
    let physics: Value = serde_json::from_str(include_str!(
        "../../../../fixtures/engine/runtime/physics-source.json"
    ))
    .unwrap();
    source["physics"] = physics["physics"].clone();
    source["engine_write_policy"] = physics["engine_write_policy"].clone();
    source["object_states"] = physics["object_states"].clone();
    source["object_states"]["actor:a"] =
        json!({"name":"Voice","parent":null,"enabled":true,"visible":true,"order":2});
    source["objects"]
        .as_array_mut()
        .unwrap()
        .extend(physics["objects"].as_array().unwrap().iter().cloned());
    source["components"]
        .as_array_mut()
        .unwrap()
        .extend(physics["components"].as_array().unwrap().iter().cloned());
    source["registry"]["components"]
        .as_array_mut()
        .unwrap()
        .extend(
            physics["registry"]["components"]
                .as_array()
                .unwrap()
                .iter()
                .cloned(),
        );
    code(
        &mut source,
        "exports.run={onFixedUpdate(ctx){if(ctx.tick===0)ctx.controlAudio({voice:'voice:a',control:{op:'play',clip:'clip:tone',looping:true}});ctx.setState(ctx.readAudio('voice:a'));}};",
    );
    let mut execution = program(source.clone()).open(TIMEOUT).unwrap();
    for tick in 0..3 {
        execution.step(tick).unwrap();
    }
    let saved = execution
        .capture_physics_checkpoint()
        .unwrap()
        .encode_untrusted()
        .unwrap();
    let mut restored = program(source.clone())
        .restore_untrusted_physics(
            UntrustedNativePhysicsCheckpoint::read(saved.as_slice()).unwrap(),
            TIMEOUT,
        )
        .unwrap();
    for tick in 3..8 {
        assert_eq!(execution.step(tick).unwrap(), restored.step(tick).unwrap());
    }
    assert_eq!(
        execution
            .capture_physics_checkpoint()
            .unwrap()
            .encode_untrusted()
            .unwrap(),
        restored
            .capture_physics_checkpoint()
            .unwrap()
            .encode_untrusted()
            .unwrap()
    );
    let size = u32::from_le_bytes(saved[8..12].try_into().unwrap()) as usize;
    let metadata = std::str::from_utf8(&saved[48..48 + size]).unwrap();
    let forged = metadata.replace("\"voiceId\":\"voice:a\"", "\"voiceId\":\"voice:b\"");
    assert_ne!(forged, metadata);
    let mut bytes = saved[..48].to_vec();
    let solver = &saved[48 + size..];
    bytes[8..12].copy_from_slice(&(forged.len() as u32).to_le_bytes());
    let mut hash = Sha256::new();
    hash.update(if &saved[..8] == b"AIGEXEC2" {
        b"native-physics-execution-save/2"
    } else {
        b"native-physics-execution-save/1"
    });
    hash.update(&bytes[8..16]);
    hash.update(&forged);
    hash.update(solver);
    bytes[16..48].copy_from_slice(&hash.finalize());
    bytes.extend_from_slice(forged.as_bytes());
    bytes.extend_from_slice(solver);
    assert_eq!(
        program(source)
            .restore_untrusted_physics(
                UntrustedNativePhysicsCheckpoint::read(bytes.as_slice()).unwrap(),
                TIMEOUT
            )
            .unwrap_err()
            .code,
        "SDK_AUDIO_STATE_INVALID"
    );
}

#[test]
fn native_audio_control_fixed_tick_phase_commit_and_restore() {
    let mut source = source();
    code(
        &mut source,
        r#"exports.run={onFixedUpdate(ctx){
      const before=ctx.readAudio('voice:a'); ctx.setState(before);
      if(ctx.tick===0) ctx.controlAudio({voice:'voice:a',control:{op:'play',clip:'clip:tone',looping:true}});
      if(ctx.tick===1) {ctx.controlAudio({voice:'voice:a',control:{op:'pause'}});ctx.controlAudio({voice:'voice:a',control:{op:'volume',value:0.5}})}
      if(ctx.tick===2) ctx.controlAudio({voice:'voice:a',control:{op:'resume'}});
      if(ctx.tick===4) ctx.controlAudio({voice:'voice:a',control:{op:'bus',id:'bus:effects'}});
      if(JSON.stringify(ctx.readAudio('voice:a'))!==JSON.stringify(before)) throw Error('uncommitted visibility');
    }}"#,
    );
    let mut execution = program(source.clone()).open(TIMEOUT).unwrap();
    execution.step(0).unwrap();
    assert_eq!(value(&execution)["playSequence"], 1);
    execution.step(1).unwrap();
    assert_eq!(value(&execution)["positionUnits"], 8000);
    assert_eq!(value(&execution)["volume"], 0.5);
    let checkpoint = execution.checkpoint();
    let mut restored = program(source.clone())
        .restore(checkpoint, TIMEOUT)
        .unwrap();
    for tick in 2..16 {
        assert_eq!(execution.step(tick).unwrap(), restored.step(tick).unwrap());
    }
    assert_eq!(execution.checkpoint(), restored.checkpoint());
    assert_eq!(value(&execution)["busId"], "bus:effects");
    // At Tick 15, Tick 1..2 was paused: 14 * 8000 units, modulo 60000.
    let observed = &execution.checkpoint().state.systems["system:audio"];
    assert_eq!(observed["frame"], 866);
    assert_eq!(observed["subFrame"], 40);
}
#[test]
fn native_audio_control_idle_does_not_write_and_one_shot_finishes() {
    let mut source = source();
    source["components"][0][1]["value"]["playing"] = json!(true);
    code(
        &mut source,
        "exports.run={onFixedUpdate(ctx){ctx.setState(ctx.readAudio('voice:a'))}};",
    );
    let mut execution = program(source).open(TIMEOUT).unwrap();
    let original = value(&execution);
    for tick in 0..10 {
        let receipt = execution.step(tick).unwrap();
        assert_eq!(value(&execution), original);
        assert!(receipt.world.components.is_empty());
    }
    let observed = &execution.checkpoint().state.systems["system:audio"];
    assert_eq!(observed["frame"], 1000);
    assert_eq!(observed["subFrame"], 0);
    assert_eq!(observed["playing"], false);
}
#[test]
fn native_audio_control_failure_rolls_back_intents_and_components() {
    let mut source = source();
    code(
        &mut source,
        "exports.run={onFixedUpdate(ctx){ctx.controlAudio({voice:'voice:a',control:{op:'play',clip:'clip:tone',looping:true}});ctx.setState({changed:true});throw Error('fail')}};",
    );
    let mut execution = program(source).open(TIMEOUT).unwrap();
    let saved = execution.checkpoint();
    assert!(execution.step(0).is_err());
    assert_eq!(execution.checkpoint(), saved);
    assert_eq!(execution.step(0).unwrap_err().code, "SDK_SESSION_FAILED");
}
#[test]
fn native_audio_control_permission_scope_and_command_budget() {
    let mut source = source();
    code(
        &mut source,
        r#"let old;
      function denied(fn,code){try{fn()}catch(e){if(e.code===code)return;throw e}throw Error('missing denial '+code)}
      exports.run={onFixedUpdate(ctx){old=ctx.controlAudio;
       denied(()=>ctx.controlAudio({voice:'voice:a',control:{op:'play',clip:'clip:missing',looping:true}}),'SDK_AUDIO_CLIP_UNKNOWN');
       denied(()=>ctx.controlAudio({voice:'voice:a',control:{op:'volume',value:2}}),'SDK_AUDIO_STATE_INVALID');
       denied(()=>ctx.controlAudio({voice:'voice:a',control:{op:'pause',extra:1}}),'SDK_AUDIO_COMMAND_INVALID');
       denied(()=>ctx.writeField('actor:a','instance:audio','/volume',0.3),'SDK_ENGINE_WRITE_DENIED');
       for(let i=0;i<256;i++)ctx.controlAudio({voice:'voice:a',control:{op:'seek',frame:i}});
       denied(()=>ctx.controlAudio({voice:'voice:a',control:{op:'pause'}}),'SDK_AUDIO_COMMAND_LIMIT');
      }};
      exports.other={onFixedUpdate(ctx){let touched=false;
       denied(()=>old({get voice(){touched=true;return 'voice:a'}}),'SDK_VIEW_EXPIRED'); if(touched)throw Error('expired getter');
       denied(()=>ctx.controlAudio({voice:'voice:a',control:{op:'pause'}}),'SDK_AUDIO_WRITE_DENIED');
       if(ctx.readAudio('voice:a').frame!==0)throw Error('pending leaked');
      }};"#,
    );
    let mut other = source["systems"][0].clone();
    other["id"] = json!("system:other");
    other["export"] = json!("other");
    other["writable"] = json!([]);
    source["systems"].as_array_mut().unwrap().push(other);
    let mut execution = program(source).open(TIMEOUT).unwrap();
    execution.step(0).unwrap();
    assert_eq!(value(&execution)["positionUnits"], 255 * 60);
}
#[test]
fn native_audio_control_source_and_forged_checkpoint_reject() {
    let source = source();
    let mut execution = program(source.clone()).open(TIMEOUT).unwrap();
    execution.step(0).unwrap();
    let saved = execution.checkpoint();
    for (field, value) in [
        ("voiceId", json!("voice:forged")),
        ("clipId", json!("clip:missing")),
        ("busId", json!("bus:missing")),
        ("anchorTick", json!(2)),
        ("volume", json!(-1)),
        ("positionUnits", json!(60001)),
        ("playSequence", json!(9007199254740992u64)),
    ] {
        let mut bad = saved.clone();
        bad.components[0].1.value[field] = value;
        assert!(
            program(source.clone()).restore(bad, TIMEOUT).is_err(),
            "{field}"
        );
    }
    for operation in ["missing", "extra", "disabled"] {
        let mut bad = saved.clone();
        match operation {
            "missing" => {
                bad.components.clear();
            }
            "extra" => {
                let mut extra = bad.components[0].clone();
                extra.0.component = "instance:extra".into();
                bad.components.push(extra);
            }
            _ => bad.components[0].1.enabled = false,
        }
        assert!(
            program(source.clone()).restore(bad, TIMEOUT).is_err(),
            "{operation}"
        );
    }
    let mut changed = source.clone();
    changed["audio"]["clips"][0]["frames"] = json!(1001);
    assert_eq!(
        program(changed).restore(saved, TIMEOUT).unwrap_err().code,
        "SDK_REVISION_CONFLICT"
    );
    for edit in ["version", "clips", "voices", "buses", "frame", "rate"] {
        let mut bad = source.clone();
        match edit {
            "version" => bad["audio"]["version"] = json!("native-audio-controls/2"),
            "clips" => bad["audio"]["clips"]
                .as_array_mut()
                .unwrap()
                .push(source["audio"]["clips"][0].clone()),
            "voices" => bad["audio"]["voices"]
                .as_array_mut()
                .unwrap()
                .push(source["audio"]["voices"][0].clone()),
            "buses" => bad["audio"]["buses"]
                .as_array_mut()
                .unwrap()
                .push(json!("bus:master")),
            "frame" => bad["audio"]["clips"][0]["frames"] = json!(0),
            _ => bad["audio"]["clips"][0]["sample_rate"] = json!(0),
        }
        assert!(program(bad).open(TIMEOUT).is_err(), "{edit}");
    }
}
