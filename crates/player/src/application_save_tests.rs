//! Explicit embedded-Player persistence. Game SDK requests are routed separately.
use crate::ExecutionOwner;
use ai_game_application::execution_error::diagnostic;
use ai_game_application::persistence::capture::CapturedSave;
use serde_json::{Value, json};
use std::path::Path;
#[cfg(test)]
#[path = "native_player_physics_save_tests.rs"]
mod physics_tests;

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use std::fs;

    pub(super) fn directory() -> std::path::PathBuf {
        static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
        let root = std::env::temp_dir().join(format!(
            "native-player-save-{}-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos(),
            NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed)
        ));
        fs::create_dir(&root).unwrap();
        root
    }

    pub(crate) fn fixture() -> (Value, Value) {
        let (mut program, scene) = crate::application_execution_tests::tests::fixture();
        program["program"]["modules"][0]["code"] = json!(
            r#"
exports.movement={onFixedUpdate(ctx){
const s=ctx.getState()||{count:0};ctx.setState({count:s.count+1,random:ctx.randomU32()});
ctx.emit('fixture:ping',{tick:ctx.tick});
const n=ctx.readInput('input:move')||0;
ctx.writeField('fixture:actor','instance:transform','/position/x',ctx.readField('fixture:actor','instance:transform','/position/x')+n);
if(ctx.tick===0)ctx.spawn('fixture:spawned',{});
}};
exports.receiver={onEvent(e,ctx){const s=ctx.getState()||{count:0};ctx.setState({count:s.count+1,event:e.payload,random:ctx.randomU32()});}};
"#
        );
        program["program"]["systems"].as_array_mut().unwrap().push(json!({"id":"fixture:receiver","module":"fixture:movement","export":"receiver","writable":[],"object_namespace":null}));
        (program, scene)
    }

    #[test]
    fn native_player_save_engine_policy_restores_protection_and_state() {
        let (mut program, scene) = fixture();
        program["program"]["engine_write_policy"] = json!({"version":"native-engine-write-policy/2","components":[{"object":"fixture:actor","component":"instance:transform"}],"component_types":["fixture:reserved"]});
        program["program"]["modules"][0]["code"] = json!(
            r#"
exports.movement={onFixedUpdate(ctx){
let denied=false;
try{ctx.writeField('fixture:actor','instance:transform','/position/x',999);}
catch(e){if(e.code!=='SDK_ENGINE_WRITE_DENIED')throw e;denied=true;}
if(!denied)throw Error('ownership bypass');
let typeDenied=false;
try{ctx.addTypedComponent('fixture:actor','instance:reserved','fixture:reserved',{n:0});}
catch(e){if(e.code!=='SDK_ENGINE_WRITE_DENIED')throw e;typeDenied=true;}
if(!typeDenied)throw Error('type authority bypass');
ctx.setState({tick:ctx.tick,random:ctx.randomU32()});
}};
exports.receiver={onEvent(){}};
"#
        );
        let root = directory();
        let mut live = ExecutionOwner::open(&program, &scene).unwrap();
        live.step(&[]).unwrap();
        live.step(&[]).unwrap();
        assert_eq!(
            live.save_persistent(&root, "fixture:game", "owned", "save:owned")
                .unwrap()["status"],
            "saved"
        );
        let saved = live.session.diagnostic_checkpoint();
        let mut fresh = ExecutionOwner::open(&program, &scene).unwrap();
        let old_id = fresh.session.id().to_owned();
        assert_eq!(
            fresh
                .load_persistent(
                    &root,
                    "fixture:game",
                    "owned",
                    "load:owned",
                    &program,
                    &scene
                )
                .unwrap()["status"],
            "loaded"
        );
        assert_ne!(fresh.session.id(), old_id);
        assert_eq!(fresh.session.diagnostic_checkpoint(), saved);
        for _ in 0..4 {
            live.step(&[]).unwrap();
            fresh.step(&[]).unwrap();
            assert_eq!(
                live.session.diagnostic_checkpoint(),
                fresh.session.diagnostic_checkpoint()
            );
            assert_eq!(
                live.visual.snapshot(&live.source)["payload"],
                fresh.visual.snapshot(&fresh.source)["payload"]
            );
        }
        let before = fresh.session.diagnostic_checkpoint();
        let id = fresh.session.id().to_owned();
        let mut changed = program.clone();
        changed["program"]
            .as_object_mut()
            .unwrap()
            .remove("engine_write_policy");
        assert!(
            fresh
                .load_persistent(
                    &root,
                    "fixture:game",
                    "owned",
                    "load:changed",
                    &changed,
                    &scene
                )
                .is_err()
        );
        assert_eq!(fresh.session.diagnostic_checkpoint(), before);
        assert_eq!(fresh.session.id(), id);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn native_player_save_physics_tick_updates_projection_but_preserves_slot() {
        let (mut program, scene) = crate::application_execution_tests::tests::fixture();
        let key = ai_game_core::ComponentKey {
            object: "fixture:actor".into(),
            component: "instance:transform".into(),
        };
        program["program"]["engine_write_policy"] = json!({"version":"native-engine-write-policy/2","components":[key],"component_types":["physics:collider2d","physics:rigidbody2d"]});
        program["program"]["modules"][0]["code"] = json!(
            "exports.movement={onFixedUpdate(ctx){if(ctx.tick===1)throw Error('fixture failure');}};"
        );
        let root = directory();
        let mut player = ExecutionOwner::open(&program, &scene).unwrap();
        player
            .save_persistent(&root, "fixture:game", "slot", "save:plain")
            .unwrap();
        let path = root.join("slot.json");
        let bytes = fs::read(&path).unwrap();
        let mut entry = program.clone();
        entry["program"]["persistence"] = json!("native-persistence-mailbox/2");
        entry["program"]["modules"][0]["code"] = json!(
            "exports.movement={onFixedUpdate(ctx){if(ctx.tick===0)ctx.requestScene('fixture:physics');}};"
        );
        let fixture: Value = serde_json::from_str(include_str!(
            "../../../fixtures/engine/runtime/physics-source.json"
        ))
        .unwrap();
        let mut physics = fixture["physics"].clone();
        physics["version"] = json!("native-physics/3");
        physics["world"]["bodies"][0]["dynamics"] = json!({"gravity_scale":2,"linear_damping":0.5});
        physics["world"]["bodies"][0]["collider"] = json!({"offset":[0.3,0],"mass":2});
        physics["world"]["capacity"] = json!(1);
        physics["world"]["bodies"]
            .as_array_mut()
            .unwrap()
            .truncate(1);
        physics["world"]["bodies"][0]["transform"] = json!(key);
        physics["world"]["bodies"][0]
            .as_object_mut()
            .unwrap()
            .remove("position");
        physics["world"]["bodies"][0]
            .as_object_mut()
            .unwrap()
            .remove("orientation");
        for row in program["program"]["components"].as_array_mut().unwrap() {
            if row[0]["object"] == "fixture:actor" && row[0]["component"] == "instance:transform" {
                row[1]["value"]["position"]["x"] = json!(0.1);
                row[1]["value"]["rotation"] = json!(45.7);
            }
        }
        program["program"]["physics"] = physics;
        let mut physics_scene = scene.clone();
        for object in physics_scene["objects"].as_array_mut().unwrap() {
            if object["id"] == "fixture:actor" {
                for component in object["components"].as_array_mut().unwrap() {
                    if component["id"] == "instance:transform" {
                        component["data"]["position"]["x"] = json!(0.1);
                        component["data"]["rotation"] = json!(45.7);
                    }
                }
            }
        }
        player = ExecutionOwner::open(&program, &physics_scene).unwrap();
        assert!(player.session.backend_work().physics.is_some());
        assert_eq!(
            player.source.components["fixture:actor"]["instance:transform"].value["position"]["x"]
                .as_f64()
                .unwrap(),
            f64::from(0.1_f32)
        );
        assert_ne!(
            player.source.components["fixture:actor"]["instance:transform"].value["rotation"]
                .as_f64()
                .unwrap(),
            45.7
        );
        entry["version"] = json!("native-player/4");
        entry["scene_catalog"] =
            json!({"fixture:physics":{"native":program,"scene":physics_scene}});
        player = ExecutionOwner::open(&entry, &scene).unwrap();
        player.step(&[]).unwrap();
        let request_id = player.pending_persistence_requests()[0].id.clone();
        player
            .replace_scene("fixture:physics", &request_id)
            .unwrap();
        assert_eq!(player.session.backend_work().physics.unwrap().steps, 0);
        assert_eq!(
            player.source.components["fixture:actor"]["instance:transform"].value["position"]["x"]
                .as_f64()
                .unwrap(),
            f64::from(0.1_f32)
        );
        let before = player.visual.snapshot(&player.source)["payload"].clone();
        player.step(&[]).unwrap();
        assert_ne!(player.visual.snapshot(&player.source)["payload"], before);
        assert_eq!(player.session.backend_work().physics.unwrap().steps, 1);
        assert_eq!(
            player
                .save_persistent(&root, "fixture:game", "slot", "save:physical")
                .unwrap()["status"],
            "saved"
        );
        let physical_bytes = fs::read(&path).unwrap();
        assert_ne!(physical_bytes, bytes);
        let mut restored = ExecutionOwner::open(&entry, &scene).unwrap();
        assert_eq!(
            restored
                .load_persistent(
                    &root,
                    "fixture:game",
                    "slot",
                    "load:physical-scene",
                    &entry,
                    &scene
                )
                .unwrap()["status"],
            "loaded"
        );
        assert_eq!(
            restored.source_scene_key.as_deref(),
            Some("fixture:physics")
        );
        assert_eq!(
            restored.session.diagnostic_checkpoint(),
            player.session.diagnostic_checkpoint()
        );
        assert_eq!(
            restored.visual.snapshot(&restored.source)["payload"],
            player.visual.snapshot(&player.source)["payload"]
        );
        let committed = player.session.diagnostic_checkpoint();
        assert!(player.step(&[]).is_err());
        assert_eq!(player.session.diagnostic_checkpoint(), committed);
        assert!(
            player
                .save_persistent(&root, "fixture:game", "slot", "save:failed")
                .unwrap_err()
                .contains("SDK_SESSION_FAILED")
        );
        assert_eq!(fs::read(&path).unwrap(), physical_bytes);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn native_player_save_rejects_source_model_mismatch() {
        let (program, scene) = fixture();
        let player = ExecutionOwner::open(&program, &scene).unwrap();
        let checkpoint = player.session.diagnostic_checkpoint();
        for (case, code) in [
            ("op", "SDK_PROGRAM_INVALID"),
            ("input", "SDK_INPUT_DECLARATION"),
            ("object", "SDK_OBJECT_MODEL_CONFLICT"),
            ("spatial", "SDK_SPATIAL_MODEL_CONFLICT"),
            ("persistence", "SDK_PERSISTENCE_UNAVAILABLE"),
        ] {
            let mut source: ai_game_runtime::admission::NativeProgram =
                serde_json::from_value(program["program"].clone()).unwrap();
            let mut saved = checkpoint.clone();
            match case {
                "op" => source.op = "restore".into(),
                "input" => {
                    saved
                        .state
                        .inputs
                        .insert("input:undeclared".into(), json!(2));
                }
                "object" => {
                    saved.version = 4;
                    saved.object_metadata = Some(std::collections::BTreeMap::new());
                }
                "spatial" => {
                    saved.version = 5;
                    saved.object_metadata = Some(std::collections::BTreeMap::new());
                }
                "persistence" => saved.state.persistence = Some(Default::default()),
                _ => unreachable!(),
            }
            let result = source.restore(saved, std::time::Duration::from_secs(1));
            assert_eq!(result.err().expect("invalid model rejected").code, code);
            assert_eq!(player.session.diagnostic_checkpoint(), checkpoint);
        }
    }

    #[test]
    fn native_player_save_restores_state_and_presentation() {
        let (program, scene) = fixture();
        let root = directory();
        let mut original = ExecutionOwner::open(&program, &scene).unwrap();
        original
            .step(&[json!({"action":"input:move","value":2})])
            .unwrap();
        original.step(&[]).unwrap();
        original.step(&[]).unwrap();
        let saved = original
            .save_persistent(&root, "fixture:game", "slot", "save:one")
            .unwrap();
        assert_eq!(saved["status"], "saved");
        assert_eq!(saved["tick"], 3);
        let snapshot = original.session.diagnostic_checkpoint();
        let mut restored = ExecutionOwner::open(&program, &scene).unwrap();
        let old_session = restored.session.id().to_owned();
        let receipt = restored
            .load_persistent(&root, "fixture:game", "slot", "load:one", &program, &scene)
            .unwrap();
        assert_eq!(receipt["status"], "loaded");
        assert_eq!(receipt["sha256"], saved["sha256"]);
        assert_ne!(restored.session.id(), old_session);
        assert_eq!(restored.session.diagnostic_checkpoint(), snapshot);
        assert!(restored.source.metadata.contains_key("fixture:spawned"));
        assert_eq!(
            restored.visual.snapshot(&restored.source)["payload"],
            original.visual.snapshot(&original.source)["payload"]
        );
        for _ in 0..3 {
            original.step(&[]).unwrap();
            restored.step(&[]).unwrap();
            assert_eq!(
                restored.session.diagnostic_checkpoint(),
                original.session.diagnostic_checkpoint()
            );
            assert_eq!(
                restored.visual.snapshot(&restored.source)["payload"],
                original.visual.snapshot(&original.source)["payload"]
            );
        }
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn native_player_save_failures_preserve_world_and_slot() {
        let (program, scene) = fixture();
        let root = directory();
        let mut player = ExecutionOwner::open(&program, &scene).unwrap();
        player
            .step(&[json!({"action":"input:move","value":3})])
            .unwrap();
        player
            .save_persistent(&root, "fixture:game", "slot", "save:one")
            .unwrap();
        let path = root.join("slot.json");
        let bytes = fs::read(&path).unwrap();
        let checkpoint = player.session.diagnostic_checkpoint();
        let view = player.visual.snapshot(&player.source);
        assert_eq!(
            player
                .load_persistent(
                    &root,
                    "fixture:game",
                    "absent",
                    "load:absent",
                    &program,
                    &scene
                )
                .unwrap()["status"],
            "missing"
        );
        assert_eq!(
            player
                .load_persistent(
                    &root,
                    "fixture:other",
                    "slot",
                    "load:other",
                    &program,
                    &scene
                )
                .unwrap()["code"],
            "SAVE_GAME_MISMATCH"
        );
        let mut changed_scene = scene.clone();
        changed_scene["name"] = json!("Changed");
        assert_eq!(
            player
                .load_persistent(
                    &root,
                    "fixture:game",
                    "slot",
                    "load:scene",
                    &program,
                    &changed_scene
                )
                .unwrap_err(),
            "NATIVE_SAVE_REVISION_CONFLICT"
        );
        let mut changed_program = program.clone();
        changed_program["resources"] = json!([]);
        assert_eq!(
            player
                .load_persistent(
                    &root,
                    "fixture:game",
                    "slot",
                    "load:resources",
                    &changed_program,
                    &scene
                )
                .unwrap_err(),
            "NATIVE_SAVE_REVISION_CONFLICT"
        );
        assert_eq!(fs::read(&path).unwrap(), bytes);
        let envelope: Value = serde_json::from_slice(&bytes).unwrap();
        let mut data: Value = serde_json::from_str(envelope["payload"].as_str().unwrap()).unwrap();
        let mut invalid = serde_json::to_value(&checkpoint).unwrap();
        invalid["execution_revision"] = json!("0".repeat(64));
        data["checkpointJson"] = json!(serde_json::to_string(&invalid).unwrap());
        let written = ai_game_storage::container::execute::<crate::persistence::Context>(Some(&root),"fixture:game",&[json!({"requestId":"fixture:corrupt","slot":"slot","operation":"write","tick":1,"dataVersion":1,"data":data})]).unwrap();
        assert_eq!(written[0]["status"], "saved");
        let invalid_bytes = fs::read(&path).unwrap();
        assert!(
            player
                .load_persistent(
                    &root,
                    "fixture:game",
                    "slot",
                    "load:invalid",
                    &program,
                    &scene
                )
                .unwrap_err()
                .contains("SDK_REVISION_CONFLICT")
        );
        assert_eq!(fs::read(&path).unwrap(), invalid_bytes);
        fs::write(&path, &bytes[..30]).unwrap();
        assert_eq!(
            player
                .load_persistent(
                    &root,
                    "fixture:game",
                    "slot",
                    "load:truncated",
                    &program,
                    &scene
                )
                .unwrap()["code"],
            "SAVE_CORRUPT"
        );
        assert_eq!(fs::read(&path).unwrap(), &bytes[..30]);
        assert_eq!(player.session.diagnostic_checkpoint(), checkpoint);
        assert_eq!(player.visual.snapshot(&player.source), view);
        fs::remove_dir_all(root).unwrap();
    }
}

