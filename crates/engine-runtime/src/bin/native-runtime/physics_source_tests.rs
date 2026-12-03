use super::*;
fn execute(connection: &mut Connection, command: Value) -> Result<Value, ExecutionError> {
    connection
        .execute(serde_json::from_value(json!({"protocol":PROTOCOL,"command":command})).unwrap())
}
fn connection() -> Connection {
    Connection {
        schedule: Default::default(),
        input_actions: Default::default(),
        session: None,
        identity: None,
        pose_trace_remaining: 0,
            compound_trace_remaining: 0,
            compound_trace_after_tick: 0,
    }
}

#[test]
fn physics_source_process_open_replace_and_restore_admission() {
    for component_pose in [false, true] {
        let mut source: Value = serde_json::from_str(include_str!(
            "../../../../../fixtures/engine/runtime/physics-source.json"
        ))
        .unwrap();
        source["physics"]["version"] = json!("native-physics/2");
        source["physics"]["world"]["bodies"][0]["dynamics"] =
            json!({"gravity_scale":2,"linear_damping":0.5});
        source["physics"]["world"]["bodies"][0]["collider"] = json!({"offset":[0.3,0],"mass":2});
        if component_pose {
            source["physics"]["version"] = json!("native-physics/3");
            for body in source["physics"]["world"]["bodies"].as_array_mut().unwrap() {
                body.as_object_mut().unwrap().remove("position");
                body.as_object_mut().unwrap().remove("orientation");
            }
            source["components"][0][1]["value"]["position"]["x"] = json!(0.1);
            source["components"][0][1]["value"]["rotation"] = json!(45.7);
        }
        let mut plain = source.clone();
        plain.as_object_mut().unwrap().remove("physics");
        plain["persistence"] = json!("native-persistence-mailbox/2");
        plain["modules"][0]["code"] = json!(
            "exports.run={onFixedUpdate(ctx){if(ctx.tick===0)ctx.requestScene('fixture:target');}};"
        );
        let mut host = connection();
        let old = execute(&mut host, plain.clone()).unwrap();
        execute(&mut host,json!({"op":"advance","request":{"protocol":PROTOCOL,"session":old["session"],"revision":old["revision"],"sequence":0,"expected_tick":0,"ticks":1,"inputs":[[]]}})).unwrap();
        let request_id = host
            .session
            .as_ref()
            .unwrap()
            .pending_persistence_requests()
            .unwrap()[0]
            .id
            .clone();
        let saved = host
            .checkpoint(
                old["session"].as_str().unwrap(),
                old["revision"].as_str().unwrap(),
            )
            .unwrap();
        let mut bad = source.clone();
        bad["physics"]["world"]["gravity"] = json!([0, 1001]);
        assert_eq!(execute(&mut host,json!({"op":"replace_scene","expected_session":old["session"],"expected_revision":old["revision"],"request_id":request_id,"program":bad})).unwrap_err().code,"PHYSICS_CONFIG_INVALID");
        assert_eq!(
            host.checkpoint(
                old["session"].as_str().unwrap(),
                old["revision"].as_str().unwrap()
            )
            .unwrap(),
            saved
        );
        let mut bad = source.clone();
        bad["physics"]["world"]["bodies"][0]["collider"]["mass"] = json!(0);
        assert_eq!(execute(&mut host,json!({"op":"replace_scene","expected_session":old["session"],"expected_revision":old["revision"],"request_id":request_id,"program":bad})).unwrap_err().code,"PHYSICS_COLLIDER_CONFIG_INVALID");
        assert_eq!(
            host.checkpoint(
                old["session"].as_str().unwrap(),
                old["revision"].as_str().unwrap()
            )
            .unwrap(),
            saved
        );
        let restore = json!({"op":"restore","physics":source["physics"],"engine_write_policy":source["engine_write_policy"],
        "expected_session":old["session"],"expected_revision":old["revision"],"input_actions":{},
        "project_revision":source["project_revision"],"registry":source["registry"],"modules":source["modules"],"systems":source["systems"],"checkpoint":saved,"object_state_model":true});
        assert_eq!(
            execute(&mut host, restore).unwrap_err().code,
            "SDK_PHYSICS_SAVE_UNAVAILABLE"
        );
        assert_eq!(
            host.checkpoint(
                old["session"].as_str().unwrap(),
                old["revision"].as_str().unwrap()
            )
            .unwrap(),
            saved
        );
        let swapped=execute(&mut host,json!({"op":"replace_scene","expected_session":old["session"],"expected_revision":old["revision"],"request_id":request_id,"program":source,"observe_sdk_access":true})).unwrap();
        // Replacement returns the installed source and a new runtime identity.
        let (id, revision) = host.identity.clone().unwrap();
        assert_ne!(id, old["session"].as_str().unwrap());
        assert!(swapped.is_object());
        let mut fresh = connection();
        let opened = execute(&mut fresh, source.clone()).unwrap();
        let mut embedded = serde_json::from_value::<NativeProgram>(source.clone())
            .unwrap()
            .open(Duration::from_secs(1))
            .unwrap();
        assert_eq!(revision, embedded.revision());
        let advance = |session: &str, tick: u64| json!({"op":"advance","request":{"protocol":PROTOCOL,"session":session,"revision":revision,"sequence":tick,"expected_tick":tick,"ticks":1,"inputs":[[]]}});
        for tick in 0..120 {
            let a = execute(&mut host, advance(&id, tick)).unwrap();
            let b = execute(
                &mut fresh,
                advance(opened["session"].as_str().unwrap(), tick),
            )
            .unwrap();
            assert_eq!(a["failure"], Value::Null);
            assert_eq!(b["failure"], Value::Null);
            assert_eq!(a["ticks"], b["ticks"]);
            assert_eq!(
                a["sdk_access_work"]["version"],
                "native-sdk-access-counters/1"
            );
            assert_eq!(a["sdk_access_work"]["write_field"], tick + 1);
            assert!(b.get("sdk_access_work").is_none());
            embedded.step(tick).unwrap();
            let observed=execute(&mut host,json!({"op":"observe_components","request":{"version":"native-component-observation/1","session":id,"revision":revision,"expected_tick":tick+1,"components":[{"object":"fixture:body","component":"fixture:transform"}]}})).unwrap();
            let snapshot = embedded.checkpoint();
            let expected = &snapshot
                .components
                .iter()
                .find(|(k, _)| k.object == "fixture:body")
                .unwrap()
                .1
                .value;
            assert_eq!(&observed["components"][0]["component"]["value"], expected);
        }
        assert_eq!(
            host.checkpoint(&id, &revision).unwrap_err().code,
            "SDK_PHYSICS_SAVE_UNAVAILABLE"
        );
    }
}
