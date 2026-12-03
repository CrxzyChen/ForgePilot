//! Actual QuickJS Game SDK v2 writes through the shared runtime/world boundary.
//! Registry /4 is internal admission here; this does not admit game-project/9.
use ai_game_runtime::admission::NativeProgram;
use serde_json::{Value, json};
use std::time::Duration;

fn source(code: &str) -> Value {
    json!({"op":"open","project_revision":"a".repeat(64),"input_actions":{},"seed":1501,
        "registry":{"schemaVersion":"native-registry/4","prefabs":{},"components":[{
            "type":"fixture:light","label":"Light values","fields":[
                {"name":"radius","type":"number","default":10,"constraints":{"maximum":100,"positiveNormal":true}},
                {"name":"intensity","type":"number","default":1,"constraints":{"minimum":0,"maximum":16,"gpuFinite":true}},
                {"name":"color","type":"color","default":"#ffffff","constraints":{"opaqueColor":true}}
            ]
        }]},"objects":["fixture:light"],"components":[[
            {"object":"fixture:light","component":"instance:light"},
            {"enabled":true,"component_type":"fixture:light","value":{"radius":10,"intensity":1,"color":"#ffffff"}}
        ]],"modules":[{"id":"fixture:module","source":"scripts/light.ts","code":code}],
        "systems":[{"id":"fixture:system","module":"fixture:module","export":"update",
            "writable":[{"object":"fixture:light","component":"instance:light"}],"object_namespace":null}]
    })
}
fn program(value: Value) -> NativeProgram {
    serde_json::from_value(value).unwrap()
}
const TIMEOUT: Duration = Duration::from_secs(1);

#[test]
fn game_sdk_constrained_writes_reject_before_install_and_allow_caught_failure() {
    let code = r#"
const sdk=require('@aigame/sdk');
exports.update=sdk.defineSystem({onFixedUpdate(ctx){
  const object='fixture:light', component='instance:light';
  const before=JSON.stringify(ctx.readField(object,component,''));
  for(const [field,value] of [['radius',0],['radius',1e-40],['radius',101],['intensity',17],['color','#ffffff80']]){
    let rejected=false;
    try{ctx.writeField(object,component,'/'+field,value);}catch(e){
      if(e.code!=='SDK_SCHEMA_INVALID'||!String(e.message).includes('SDK_COMPONENT_VALUE_CONSTRAINT'))throw e;
      rejected=true;
    }
    if(!rejected||JSON.stringify(ctx.readField(object,component,''))!==before)throw Error('invalid value installed');
  }
  ctx.writeField(object,component,'/intensity',ctx.tick%17);
  ctx.setState({checked:5,tick:ctx.tick});
}});
"#;
    let source = source(code);
    let mut execution = program(source.clone()).open(TIMEOUT).unwrap();
    for tick in 0..32 {
        execution.step(tick).unwrap();
    }
    let checkpoint = execution.checkpoint();
    assert_eq!(checkpoint.tick, 32);
    assert_eq!(checkpoint.components[0].1.value["radius"], 10);
    assert_eq!(checkpoint.components[0].1.value["intensity"], 14);
    let mut restored = program(source).restore(checkpoint, TIMEOUT).unwrap();
    for tick in 32..64 {
        assert_eq!(execution.step(tick).unwrap(), restored.step(tick).unwrap());
    }
    assert_eq!(execution.checkpoint(), restored.checkpoint());
}

#[test]
fn uncaught_constraint_failure_rolls_back_components_and_requires_session_rebuild() {
    let value = source(
        r#"
const sdk=require('@aigame/sdk');
exports.update=sdk.defineSystem({onFixedUpdate(ctx){
 ctx.writeField('fixture:light','instance:light','/intensity',16);
 ctx.setState({changed:true,random:ctx.randomU32()});
 ctx.emit('fixture:event',{changed:true});
 ctx.writeField('fixture:light','instance:light','/radius',0);
}});
"#,
    );
    let mut execution = program(value.clone()).open(TIMEOUT).unwrap();
    let before = execution.checkpoint();
    let error = execution.step(0).unwrap_err();
    assert!(
        error.detail.contains("SDK_COMPONENT_VALUE_CONSTRAINT"),
        "{error:?}"
    );
    assert_eq!(execution.checkpoint(), before);
    assert_eq!(execution.step(0).unwrap_err().code, "SDK_SESSION_FAILED");
    let rebuilt = program(value).restore(before.clone(), TIMEOUT).unwrap();
    assert_eq!(rebuilt.checkpoint(), before);
}

#[test]
fn constraint_admission_and_restore_reject_invalid_values_or_changed_rules() {
    let value = source("exports.update={onFixedUpdate(){}};");
    let execution = program(value.clone()).open(TIMEOUT).unwrap();
    let saved = execution.checkpoint();
    let mut invalid = value.clone();
    invalid["components"][0][1]["value"]["radius"] = json!(0);
    assert!(program(invalid).open(TIMEOUT).is_err());
    let mut tampered = saved.clone();
    tampered.components[0].1.value["color"] = json!("#ffffff00");
    assert!(program(value.clone()).restore(tampered, TIMEOUT).is_err());
    let mut changed = value;
    changed["registry"]["components"][0]["fields"][0]["constraints"]["maximum"] = json!(99);
    assert_eq!(
        program(changed).restore(saved, TIMEOUT).unwrap_err().code,
        "SDK_REVISION_CONFLICT"
    );
}
