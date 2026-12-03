use super::*;

fn execute(connection: &mut Connection, command: Value) -> Result<Value, ExecutionError> {
    connection
        .execute(serde_json::from_value(json!({"protocol":PROTOCOL,"command":command})).unwrap())
}

#[test]
fn process_source_policy_matches_embedded_and_failed_restore_preserves_session() {
    for typed in [false, true] {
        let mut source: Value = serde_json::from_str(include_str!(
            "../../../../../fixtures/engine/runtime/engine-policy-source.json"
        ))
        .unwrap();
        if typed {
            source["engine_write_policy"]["version"] = json!("native-engine-write-policy/2");
            source["engine_write_policy"]["component_types"] = json!(["fixture:reserved"]);
        }
        let mut connection = Connection {
        schedule: Default::default(),
            input_actions: Default::default(),
            session: None,
            identity: None,
            pose_trace_remaining: 0,
            compound_trace_remaining: 0,
            compound_trace_after_tick: 0,
        };
        let opened = execute(&mut connection, source.clone()).unwrap();
        let mut embedded = serde_json::from_value::<NativeProgram>(source.clone())
            .unwrap()
            .open(Duration::from_secs(1))
            .unwrap();
        let revision = opened["revision"].as_str().unwrap();
        let old_id = opened["session"].as_str().unwrap();
        assert_eq!(revision, embedded.revision());
        let advance = |id: &str, tick: u64, sequence: u64| {
            json!({"op":"advance","request":{
                "protocol":PROTOCOL,"session":id,"revision":revision,"sequence":sequence,
                "expected_tick":tick,"ticks":1,"inputs":[[]]
            }})
        };
        assert_eq!(
            execute(&mut connection, advance(old_id, 0, 0)).unwrap()["failure"],
            Value::Null
        );
        embedded.step(0).unwrap();
        let saved = connection.checkpoint(old_id, revision).unwrap();
        assert_eq!(saved, serde_json::to_value(embedded.checkpoint()).unwrap());
        let restore = json!({"op":"restore","engine_write_policy":source["engine_write_policy"],
        "expected_session":old_id,"expected_revision":revision,"input_actions":{},
        "project_revision":source["project_revision"],"registry":source["registry"],
        "modules":source["modules"],"systems":source["systems"],"checkpoint":saved});
        for policy in [
            Value::Null,
            json!({"version":"native-engine-write-policy/1","components":[]}),
        ] {
            let mut bad = restore.clone();
            bad["engine_write_policy"] = policy;
            assert_eq!(
                execute(&mut connection, bad).unwrap_err().code,
                "SDK_REVISION_CONFLICT"
            );
            assert_eq!(connection.checkpoint(old_id, revision).unwrap(), saved);
        }
        let mut duplicate = restore.clone();
        let key = source["engine_write_policy"]["components"][0].clone();
        duplicate["engine_write_policy"]["components"] = json!([key, key]);
        assert_eq!(
            execute(&mut connection, duplicate).unwrap_err().code,
            "SDK_ENGINE_OWNERSHIP_INVALID"
        );
        assert_eq!(connection.checkpoint(old_id, revision).unwrap(), saved);
        for version in ["unknown/1", "native-engine-write-policy/999"] {
            let mut bad = restore.clone();
            bad["engine_write_policy"]["version"] = json!(version);
            assert!(
                serde_json::from_value::<Request>(json!({"protocol":PROTOCOL,"command":bad}))
                    .is_err()
            );
        }
        let restored = execute(&mut connection, restore).unwrap();
        let new_id = restored["session"].as_str().unwrap();
        assert_ne!(new_id, old_id);
        assert_eq!(
            execute(&mut connection, advance(old_id, 1, 0))
                .unwrap_err()
                .code,
            "SDK_SESSION_IDENTITY_CONFLICT"
        );
        for tick in 1..5 {
            assert_eq!(
                execute(&mut connection, advance(new_id, tick, tick - 1)).unwrap()["failure"],
                Value::Null
            );
            embedded.step(tick).unwrap();
            assert_eq!(
                connection.checkpoint(new_id, revision).unwrap(),
                serde_json::to_value(embedded.checkpoint()).unwrap()
            );
        }
    }
}
